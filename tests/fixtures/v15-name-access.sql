begin;

create table if not exists fude_private.name_allowlist (
  name_key text primary key,
  display_name text not null,
  role text not null check (role in ('pastor','deacon','staff','leader','member'))
);
create table if not exists fude_private.name_sessions (
  token_hash bytea primary key,
  name_key text not null references fude_private.name_allowlist(name_key) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists fude_name_sessions_expiry_idx on fude_private.name_sessions(expires_at);
create index if not exists fude_name_sessions_identity_idx on fude_private.name_sessions(name_key);

create table if not exists fude_private.workspace_audit (
  version integer primary key,
  changed_at timestamptz not null default now(),
  actor_name text not null,
  actor_role text not null,
  login_method text not null check (login_method in ('account','name')),
  sections text[] not null
);
alter table fude_private.name_allowlist enable row level security;
alter table fude_private.name_sessions enable row level security;
alter table fude_private.workspace_audit enable row level security;
revoke all on fude_private.name_allowlist, fude_private.name_sessions, fude_private.workspace_audit from public, anon, authenticated;

create or replace function fude_private.record_workspace_change(
  previous jsonb, current_data jsonb, new_version integer, actor_name text, actor_role text, method text
)
returns void language sql set search_path = '' as $$
  insert into fude_private.workspace_audit (version, actor_name, actor_role, login_method, sections)
  select new_version, actor_name, actor_role, method, array_agg(k order by k)
  from (
    select jsonb_object_keys(coalesce(previous,'{}'::jsonb)) k
    union
    select jsonb_object_keys(coalesce(current_data,'{}'::jsonb)) k
  ) keys
  where (previous->k) is distinct from (current_data->k)
  having count(*) > 0
$$;
revoke all on function fude_private.record_workspace_change(jsonb,jsonb,integer,text,text,text) from public, anon, authenticated;

create or replace function fude_private.audit_account_save()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor fude_private.access%rowtype;
begin
  select a.* into actor from fude_private.access a where a.user_id=auth.uid();
  if found then
    perform fude_private.record_workspace_change(old.data,new.data,new.version,actor.display_name,actor.role,'account');
  end if;
  return new;
end $$;
revoke all on function fude_private.audit_account_save() from public, anon, authenticated;
drop trigger if exists fude_audit_account_save on fude_private.workspace;
create trigger fude_audit_account_save after update of data on fude_private.workspace
for each row when (old.data is distinct from new.data)
execute function fude_private.audit_account_save();

create or replace function public.fude_name_access(action text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  label text := btrim(regexp_replace(coalesce(payload->>'name',''),'[[:space:]]+',' ','g'));
  normalized text := lower(label);
  selected_role text := payload->>'role';
  secret text := coalesce(payload->>'token','');
  secret_hash bytea;
  person fude_private.name_allowlist%rowtype;
  snapshot fude_private.workspace%rowtype;
  previous jsonb;
  received jsonb;
  filtered jsonb;
begin
  if action in ('list_names','save_name','remove_name','audit') then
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
    if action='remove_name' then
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
    if not found or length(label) not between 1 and 80 then
      raise exception '找不到這個姓名。請確認登記的全名，或請管理員新增。' using errcode='42501';
    end if;
    delete from fude_private.name_sessions s where s.expires_at<=now();
    secret := replace(pg_catalog.gen_random_uuid()::text,'-','') || replace(pg_catalog.gen_random_uuid()::text,'-','');
    insert into fude_private.name_sessions (token_hash,name_key,expires_at)
    values (sha256(convert_to(secret,'UTF8')),person.name_key,
      now()+case when payload->'remember'='true'::jsonb then interval '90 days' else interval '12 hours' end);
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
    where s.token_hash=secret_hash and s.expires_at>now();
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
notify pgrst, 'reload schema';
commit;
