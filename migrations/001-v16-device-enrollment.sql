-- v16 coordinated authentication cutover candidate. NOT applied automatically.
-- Requires the exact v15 name-login function, a tested admin account,
-- a verified backup, and the v16 front end ready to deploy.
-- Running against production invalidates all former name-only sessions.
-- Test in an isolated Supabase project before release.
begin;
do $preflight$
declare current_hash text;
begin
  select pg_catalog.md5(p.prosrc) into current_hash
    from pg_catalog.pg_proc p where p.oid=pg_catalog.to_regprocedure('public.fude_name_access(text,jsonb)');
  if current_hash is distinct from '7eff45e57ab7512bae94cf32c4010596' then
    raise exception 'v15 function differs from reviewed baseline; stop and review current schema before migration.';
  end if;
end;
$preflight$;
-- Serialize with the v15 name-login, save, and session administration transactions.
select pg_catalog.pg_advisory_xact_lock(729046013);
alter table fude_private.name_sessions add column if not exists verified boolean not null default false;
create table if not exists fude_private.name_invites (
  name_key text primary key references fude_private.name_allowlist(name_key) on delete cascade,
  code_hash bytea not null,
  expires_at timestamptz not null
);
alter table fude_private.name_invites enable row level security;
revoke all on fude_private.name_invites from public, anon, authenticated;

create or replace function public.fude_name_access(action text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  label text := btrim(regexp_replace(coalesce(payload->>'name',''),'[[:space:]]+',' ','g'));
  normalized text := lower(label);
  selected_role text := payload->>'role';
  secret text := coalesce(payload->>'token','');
  secret_hash bytea;
  invite text := lower(btrim(coalesce(payload->>'invite','')));
  person fude_private.name_allowlist%rowtype;
  snapshot fude_private.workspace%rowtype;
  previous jsonb;
  received jsonb;
  filtered jsonb;
begin
  if action='security_status' then
    return jsonb_build_object('inviteRequired',true,'version',16);
  end if;
  if action in ('list_names','save_name','remove_name','audit','issue_invite','revoke_sessions') then
    if not exists (
      select from fude_private.access a join auth.users u on u.id=a.user_id
      where a.user_id=auth.uid() and u.email_confirmed_at is not null
        and a.status='approved' and a.role='admin'
    ) then
      raise exception '需要管理員權限。' using errcode='42501';
    end if;

    if action='list_names' then
      return coalesce((select jsonb_agg(jsonb_build_object('name',a.display_name,'role',a.role) order by a.display_name)
        from fude_private.name_allowlist a),'[]'::jsonb);
    elsif action='audit' then
      return coalesce((select jsonb_agg(jsonb_build_object('version',l.version,'time',l.changed_at,'name',l.actor_name,
        'role',l.actor_role,'method',l.login_method,'sections',l.sections) order by l.version desc)
        from (select * from fude_private.workspace_audit
          where payload->>'before' is null or version<(payload->>'before')::integer
          order by version desc limit 50) l),'[]'::jsonb);
    end if;

    perform pg_catalog.pg_advisory_xact_lock(729046013);
    if not exists (
      select from fude_private.access a where a.user_id=auth.uid() and a.status='approved' and a.role='admin'
    ) then
      raise exception '需要管理員權限。' using errcode='42501';
    end if;
    if length(label) not between 1 and 80 then
      raise exception '請輸入有效姓名。' using errcode='22023';
    end if;
    if action in ('issue_invite','revoke_sessions') then
      select a.* into person from fude_private.name_allowlist a where a.name_key=normalized;
      if not found then
        raise exception '找不到已登記的同工。' using errcode='22023';
      end if;
      if action='revoke_sessions' then
        delete from fude_private.name_sessions s where s.name_key=normalized;
        delete from fude_private.name_invites i where i.name_key=normalized;
        return jsonb_build_object('ok',true);
      end if;
      invite:=replace(pg_catalog.gen_random_uuid()::text,'-','');
      insert into fude_private.name_invites as i (name_key,code_hash,expires_at)
        values(normalized,sha256(convert_to(invite,'UTF8')),now()+interval '24 hours')
        on conflict(name_key) do update set code_hash=excluded.code_hash,expires_at=excluded.expires_at;
      return jsonb_build_object('code',invite,'expiresAt',now()+interval '24 hours');
    elsif action='remove_name' then
      delete from fude_private.name_allowlist a where a.name_key=normalized;
    else
      if selected_role is null or selected_role not in ('pastor','deacon','staff','leader','member') then
        raise exception '請選擇有效的同工權限。' using errcode='22023';
      end if;
      if exists (select from fude_private.access a
          where a.role='admin' and a.status='approved'
          and lower(btrim(regexp_replace(a.display_name,'[[:space:]]+',' ','g')))=normalized) then
        raise exception '這是管理員的姓名，請使用管理員入口。' using errcode='22023';
      end if;
      -- An entitlement change requires freshly verified device enrollment.
      if exists (select from fude_private.name_allowlist a where a.name_key=normalized and a.role<>selected_role) then
        delete from fude_private.name_sessions s where s.name_key=normalized;
        delete from fude_private.name_invites i where i.name_key=normalized;
      end if;
      insert into fude_private.name_allowlist as a (name_key,display_name,role)
      values(normalized,label,selected_role)
      on conflict(name_key) do update set display_name=excluded.display_name,role=excluded.role;
    end if;
    return jsonb_build_object('ok',true);
  end if;

  -- The regular entrance always uses its own session, never a Supabase account JWT.
  if auth.uid() is not null then
    raise exception '請使用同工姓名入口。' using errcode='42501';
  end if;

  if action in ('open','logout','save') then
    perform pg_catalog.pg_advisory_xact_lock(729046013);
  end if;
  if action='open' then
    select a.* into person from fude_private.name_allowlist a where a.name_key=normalized;
    if not found or length(label) not between 1 and 80 or invite !~ '^[0-9a-f]{32}$' then
      raise exception '姓名或個人驗證碼錯誤／已失效。請向管理員取得新驗證碼。' using errcode='42501';
    end if;
    -- Atomic consume under the existing transaction lock. Never retain a raw invite code.
    delete from fude_private.name_invites i
      where i.name_key=normalized and i.expires_at>now()
        and i.code_hash=sha256(convert_to(invite,'UTF8'));
    if not found then
      raise exception '姓名或個人驗證碼錯誤／已失效。請向管理員取得新驗證碼。' using errcode='42501';
    end if;
    delete from fude_private.name_sessions s where s.expires_at<=now();
    secret := replace(pg_catalog.gen_random_uuid()::text,'-','') || replace(pg_catalog.gen_random_uuid()::text,'-','');
    insert into fude_private.name_sessions (token_hash,name_key,expires_at,verified)
    values (sha256(convert_to(secret,'UTF8')),person.name_key,
      now()+case when payload->'remember'='true'::jsonb then interval '30 days' else interval '12 hours' end,true);
    return jsonb_build_object('token',secret,'name',person.display_name);
  end if;

  if secret !~ '^[0-9a-f]{64}$' then raise exception '請重新登入。' using errcode='42501'; end if;
  secret_hash:=sha256(convert_to(secret,'UTF8'));
  if action='logout' then
    delete from fude_private.name_sessions s where s.token_hash=secret_hash;
    return jsonb_build_object('ok',true);
  end if;
  select a.* into person from fude_private.name_sessions s
    join fude_private.name_allowlist a on a.name_key=s.name_key
    where s.token_hash=secret_hash and s.expires_at>now() and s.verified;
  if not found then raise exception '登入已過期或名單已變更，請重新登入。' using errcode='42501'; end if;
  if action='status' then
    return jsonb_build_object('status','approved','role',person.role,'name',person.display_name);
  end if;

  select * into snapshot from fude_private.workspace w where w.id;
  if action='read' then
    filtered:=snapshot.data;
    if person.role in ('leader','member') and filtered is not null then
      filtered:=jsonb_build_object('weeks',filtered->'weeks','roles',filtered->'roles','people',
        coalesce((select jsonb_agg(jsonb_build_object('id',p->'id','name',p->'name','active',p->'active','roles',p->'roles'))
          from jsonb_array_elements(filtered->'people') p),'[]'::jsonb),
        'absences',coalesce((select jsonb_agg(jsonb_build_object('date',p->'date','person',p->'person'))
          from jsonb_array_elements(filtered->'absences') p),'[]'::jsonb));
      if person.role='member' then
        filtered:=filtered-'absences'||jsonb_build_object('people','[]'::jsonb);
      end if;
    end if;
    return jsonb_build_object('data',filtered,'version',snapshot.version,'updatedAt',snapshot.updated_at,
      'role',person.role,'name',person.display_name,
      'shareKey',case when person.role in ('pastor','deacon','staff') then snapshot.share_key end);
  elsif action='save' then
    if person.role='member' or person.role is distinct from (payload->>'expectedRole') or snapshot.data is null then
      raise exception '目前沒有儲存權限。' using errcode='42501';
    end if;
    received:=payload->'data';
    if jsonb_typeof(received) is distinct from 'object' or jsonb_typeof(received->'weeks') is distinct from 'object'
      or length(received::text)>4000000 then
      raise exception '共用資料格式不正確。' using errcode='22023';
    end if;
    if person.role='leader' then
      received:=jsonb_set(snapshot.data,'{weeks}',received->'weeks');
    elsif jsonb_typeof(received->'tasks') is distinct from 'array'
      or jsonb_typeof(received->'people') is distinct from 'array'
      or jsonb_typeof(received->'roles') is distinct from 'array' then
      raise exception '共用資料格式不正確。' using errcode='22023';
    end if;
    previous:=snapshot.data;
    update fude_private.workspace w set data=received,version=w.version+1,updated_at=now()
      where w.id and w.version=(payload->>'version')::integer returning * into snapshot;
    if not found then return jsonb_build_object('conflict',true); end if;
    perform fude_private.record_workspace_change(previous,received,snapshot.version,person.display_name,person.role,'name');
    return jsonb_build_object('version',snapshot.version,'updatedAt',snapshot.updated_at);
  end if;
  raise exception '無法辨識操作。' using errcode='22023';
end $$;


revoke all on function public.fude_name_access(text,jsonb) from public, anon, authenticated;
grant execute on function public.fude_name_access(text,jsonb) to anon, authenticated;
-- Legacy sessions were not verified using a personal invitation.
delete from fude_private.name_sessions;
notify pgrst, 'reload schema';
commit;
