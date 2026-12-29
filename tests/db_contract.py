"""Execute the exact migration in an isolated PostgreSQL DB; no production credentials."""
import os, subprocess, json, pathlib, re, tempfile
from concurrent.futures import ThreadPoolExecutor

ROOT=pathlib.Path(__file__).resolve().parents[1]
ADMIN='00000000-0000-4000-8000-000000000001'
UNCONFIRMED='00000000-0000-4000-8000-000000000002'
NONADMIN='00000000-0000-4000-8000-000000000003'
NAMES={'pastor':'測試牧者','deacon':'測試執事','staff':'測試幹事','leader':'測試領袖','member':'測試會友'}

def guard():
    assert os.environ.get('PGHOST') in ('127.0.0.1','localhost'), 'Only loopback fixture DB allowed'
    assert os.environ.get('PGDATABASE')=='fude_ci_fixture', 'Only dedicated fixture DB allowed'
    assert os.environ.get('PGUSER')=='postgres', 'Use synthetic local fixture account'

def psql(sql=None, file=None, expect_error=False):
    guard()
    cmd=['psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1']
    if file is not None: cmd+=['-f',str(file)]
    r=subprocess.run(cmd,input=sql,text=True,capture_output=True,timeout=30)
    if expect_error:
        assert r.returncode!=0, 'Expected rejection but SQL succeeded'
        return r.stderr
    if r.returncode: raise AssertionError(r.stderr)
    return r.stdout.strip()

def literal(value):
    return "'"+value.replace("'","''")+"'"

def rpc(action,payload=None,uid=None,error=False):
    role='authenticated' if uid else 'anon'
    stmt=f"SET ROLE {role}; SET request.jwt.claim.sub = {literal(uid or '')}; SELECT public.fude_name_access({literal(action)}, {literal(json.dumps(payload or {},ensure_ascii=False))}::jsonb);"
    value=psql(stmt,expect_error=error)
    return value if error else json.loads(value)

def allow(name,role):
    assert rpc('save_name',{'name':name,'role':role},ADMIN)['ok']

def issue(name):
    return rpc('issue_invite',{'name':name},ADMIN)['code']

def enroll(name,code=None,remember=False):
    return rpc('open',{'name':name,'invite':code or issue(name),'remember':remember})['token']

def status(token):
    return rpc('status',{'token':token})

def reject(action,payload,uid=None):
    rpc(action,payload,uid,error=True)

def main():
    # Mismatch test: migration must fail before any DDL, even if schema is absent.
    psql(file=ROOT/'tests/fixtures/schema.sql')
    result=psql(file=ROOT/'migrations/001-v16-device-enrollment.sql',expect_error=True)
    assert 'differs from reviewed baseline' in result
    assert psql("SELECT to_regclass('fude_private.name_invites') IS NULL;")=='t'
    psql(file=ROOT/'tests/fixtures/v15-name-access.sql')
    for role,name in NAMES.items(): allow(name,role)
    legacy=rpc('open',{'name':NAMES['staff']})['token']
    original=psql('SELECT data::text FROM fude_private.workspace WHERE id;')
    psql(file=ROOT/'migrations/001-v16-device-enrollment.sql')
    assert psql('SELECT data::text FROM fude_private.workspace WHERE id;')==original
    assert psql('SELECT count(*) FROM fude_private.name_sessions;')=='0'
    assert rpc('security_status')=={'version':16,'inviteRequired':True}
    reject('status',{'token':legacy})
    reject('open',{'name':NAMES['staff']})
    reject('issue_invite',{'name':NAMES['staff']})
    for uid in [UNCONFIRMED,NONADMIN]: reject('issue_invite',{'name':NAMES['staff']},uid)
    # Direct anonymous/authenticated access to credential data must be blocked.
    for role in ['anon','authenticated']:
        for table in ['name_invites','name_sessions','name_allowlist','workspace_audit']:
            psql(f'SET ROLE {role}; SELECT * FROM fude_private.{table};',expect_error=True)
    code=issue(NAMES['staff'])
    assert re.fullmatch('[0-9a-f]{32}',code)
    assert psql("SELECT count(*) FROM fude_private.name_invites WHERE encode(code_hash,'hex')="+literal(code)+";")=='0'
    reject('open',{'name':NAMES['member'],'invite':code})
    reject('open',{'name':NAMES['staff'],'invite':'0'*32})
    # Race with the same invite: exactly one successful session.
    def attempt(_):
        try: return enroll(NAMES['staff'],code,True)
        except AssertionError: return None
    with ThreadPoolExecutor(max_workers=2) as pool: tokens=list(pool.map(attempt,range(2)))
    assert sum(t is not None for t in tokens)==1
    staff=next(t for t in tokens if t)
    assert status(staff)['role']=='staff'
    assert psql("SELECT count(*) FROM fude_private.name_sessions WHERE verified AND expires_at-now() BETWEEN interval '29 days' AND interval '30 days';")=='1'
    reject('open',{'name':NAMES['staff'],'invite':code})
    expired=issue(NAMES['member'])
    psql("UPDATE fude_private.name_invites SET expires_at=now()-interval '1 second';")
    reject('open',{'name':NAMES['member'],'invite':expired})
    tokens={role:enroll(name) for role,name in NAMES.items() if role!='staff'}
    tokens['staff']=staff
    for role,token in tokens.items():
        assert status(token)['role']==role
        snap=rpc('read',{'token':token})
        assert snap['version']==1
        if role in ('leader','member'):
            assert snap['shareKey'] is None and 'tasks' not in snap['data'] and 'bulletins' not in snap['data']
            assert all('birthday' not in x for x in snap['data']['people'])
        if role=='member': assert snap['data']['people']==[] and 'absences' not in snap['data']
        if role in ('staff','deacon','pastor'): assert 'birthday' in snap['data']['people'][0]
    member=tokens['member']
    reject('save',{'token':member,'expectedRole':'member','version':1,'data':{'weeks':{}}})
    leader=tokens['leader']
    payload={'token':leader,'expectedRole':'leader','version':1,'data':{'weeks':{'2099-01-04':{'r1':['測試甲']}},'tasks':['should not persist']}}
    assert rpc('save',payload)['version']==2
    now=rpc('read',{'token':staff})
    assert now['data']['tasks']==[] and now['data']['weeks']['2099-01-04']['r1']==['測試甲']
    assert rpc('save',payload)=={'conflict':True}
    reject('save',{'token':staff,'expectedRole':'deacon','version':2,'data':now['data']})
    logs=rpc('audit',{},ADMIN)
    assert logs[0]['version']==2 and logs[0]['name']==NAMES['leader'] and logs[0]['sections']==['weeks']
    # Revocation and role changes must invalidate existing sessions and outstanding invites.
    pending=issue(NAMES['staff'])
    assert rpc('revoke_sessions',{'name':NAMES['staff']},ADMIN)['ok']
    reject('status',{'token':staff});reject('open',{'name':NAMES['staff'],'invite':pending})
    allow(NAMES['deacon'],'member')
    reject('status',{'token':tokens['deacon']})
    allow(NAMES['deacon'],'deacon')
    assert rpc('logout',{'token':tokens['pastor']})['ok']
    reject('status',{'token':tokens['pastor']})
    # Reapplication after migration is intentionally refused, preventing accidental repeated cutover.
    assert 'differs from reviewed baseline' in psql(file=ROOT/'migrations/001-v16-device-enrollment.sql',expect_error=True)
    print('PASS: PostgreSQL migration, legacy invalidation, invitation lifecycle, 5-role read/save scope, conflicts, audit and revocation.')
    # Rehearse a full backup/restore against a second synthetic database on the same isolated server.
    guard()
    with tempfile.TemporaryDirectory(prefix='fude-db-recovery-') as temp:
        dump=pathlib.Path(temp)/'fixture.dump'
        subprocess.run(['pg_dump','--format=custom','--file',str(dump)],check=True,timeout=60,capture_output=True)
        psql('CREATE DATABASE fude_ci_restore;')
        subprocess.run(['pg_restore','--exit-on-error','--dbname=fude_ci_restore',str(dump)],check=True,timeout=60,capture_output=True)
        query='SELECT jsonb_build_object(\'data\',data,\'version\',version,\'audit\',(SELECT count(*) FROM fude_private.workspace_audit))::text FROM fude_private.workspace WHERE id;'
        restored=subprocess.run(['psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d','fude_ci_restore'],input=query,text=True,capture_output=True,check=True,timeout=30).stdout.strip()
        assert json.loads(restored)==json.loads(psql(query))
    print('PASS: synthetic full database dump and restore, workspace version, content and audit count verified.')

if __name__=='__main__': main()
