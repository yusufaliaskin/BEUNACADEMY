#!/usr/bin/env python3
"""Fixture-only local PostgreSQL rehearsal. Never connects to hosted servers."""
import csv, hashlib, io, json, os, re, secrets, socket, subprocess, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BIN = ROOT / 'artifacts/tools/postgresql-17.12-portable/verified-17.12-4/pgsql/bin'
MIGRATIONS = ROOT / 'supabase/migrations'
SHARED = Path(os.environ['BEUN_SHARED_MIGRATIONS']) if os.environ.get('BEUN_SHARED_MIGRATIONS') else ROOT.parent / 'BEUN Academy Web/supabase/migrations'
PREVIEW = Path(os.environ['BEUN_ATOMIC_PREVIEW'])
manifest = json.loads((PREVIEW / 'manifest.json').read_text(encoding='utf-8'))
bundle = (PREVIEW / 'HELD-atomic-rehearsal.sql').read_bytes()
if manifest['status'] != 'HELD' or hashlib.sha256(bundle).hexdigest() != manifest['bundle_sha256']:
    raise SystemExit('FAIL rehearsal bundle integrity')
if not bundle.startswith(b'-- HELD LOCAL REHEARSAL ONLY.'):
    raise SystemExit('FAIL invalid rehearsal marker')
root = Path(tempfile.mkdtemp(prefix='beun-pg-atomic-fixture-'))
data, pwfile = root / 'cluster', root / 'pw.tmp'
flags = subprocess.CREATE_NO_WINDOW
sid = next(csv.reader(io.StringIO(subprocess.check_output(['whoami','/user','/fo','csv','/nh'],creationflags=flags,text=True))))[1]
acl = subprocess.run(['icacls',str(root),'/inheritance:r','/grant:r',f'*{sid}:(OI)(CI)F','*S-1-5-18:(OI)(CI)F'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=flags)
if acl.returncode:
    raise SystemExit('FAIL private fixture directory ACL')
password=secrets.token_urlsafe(32)
pwfile.write_text(password,encoding='ascii')
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
env={k:v for k,v in os.environ.items() if not k.upper().startswith('PG')}; env.update({'PGHOST':'127.0.0.1','PGPORT':str(port),'PGUSER':'beun_fixture','PGPASSWORD':password,'PGSSLMODE':'disable','PGCONNECT_TIMEOUT':'5','PGCLIENTENCODING':'UTF8'})
def run(exe,args,quiet=False,check=True,stdin=None):
    p=subprocess.run([str(BIN/exe),*args],stdout=subprocess.DEVNULL if quiet else subprocess.PIPE,stderr=subprocess.DEVNULL if quiet else subprocess.PIPE,text=True,encoding='utf-8',input=stdin,env=env,creationflags=flags,timeout=180)
    if check and p.returncode:
        raise RuntimeError(f'{exe} exit {p.returncode}: '+(p.stderr or '').replace(str(root),'<fixture>')[:1000])
    return p

def sql(text):
    return run('psql.exe',['-X','-v','ON_ERROR_STOP=1','-A','-t','-d','postgres','-f','-'],stdin=text+';\n').stdout.strip()

def file(path):
    run('psql.exe',['-X','-v','ON_ERROR_STOP=1','-d','postgres','-f',str(path)])

def source(file):
    return file.read_text(encoding='utf-8-sig')

start=time.monotonic(); started=False
try:
    run('initdb.exe',['-D',str(data),'-U','beun_fixture','--auth-host=scram-sha-256','--auth-local=scram-sha-256','--pwfile',str(pwfile),'--locale=C','--encoding=UTF8','--no-instructions']);pwfile.unlink()
    run('pg_ctl.exe',['-D',str(data),'-l',str(root/'server.log'),'-o',f'-h 127.0.0.1 -p {port} -c max_connections=8','-w','start'],quiet=True);started=True
    if sql("select current_database()") != 'postgres' or not sql("select inet_server_addr()::text").startswith('127.0.0.1'):
        raise RuntimeError('fixture target fingerprint mismatch')
    if Path(sql("select current_setting('data_directory')")).resolve() != data.resolve():
        raise RuntimeError('fixture data directory mismatch')
    file(ROOT/'supabase/tests/role-and-content-fixtures.sql')
    shared=sorted(SHARED.glob('????????????_*.sql'))
    if len(shared)!=4: raise RuntimeError('unexpected shared baseline count')
    file(shared[0])
    sql("insert into public.categories(id,slug,name) values ('existing','existing','Existing catalogue'); insert into public.courses(id,slug,category_id,title,published) select id,id,'existing','Existing course',true from unnest(array['course-beun-cybersec-101','course-beun-linux-101','course-beun-network-101']) as courses(id)")
    for f in shared[1:]: file(f)
    bootstrap=source(MIGRATIONS/'0004_rls_grants_views_and_triggers.sql')
    for name in ('is_content_manager','guard_profile_role'):
        body=bootstrap.split('CREATE OR REPLACE FUNCTION public.'+name+'(',1)[1].split('$$;',1)[0]
        sql('CREATE OR REPLACE FUNCTION public.'+name+'('+body+'$$;')
    sql('CREATE TRIGGER trg_profiles_guard_role BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role()')
    early=sorted(p for p in MIGRATIONS.glob('00*.sql') if 12<=int(p.name[:4])<=35)
    for f in early: file(f)
    for prefix,table in [('0001','user_preferences'),('0002','user_levels')]:
        f=next(MIGRATIONS.glob(prefix+'_*.sql')); declaration='CREATE TABLE IF NOT EXISTS public.'+table+' ('
        sql(declaration+source(f).split(declaration,1)[1].split(';',1)[0]+';')
    sql("""CREATE TABLE public.course_likes (user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, course_id text NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,course_id)); ALTER TABLE public.course_likes ENABLE ROW LEVEL SECURITY; CREATE POLICY course_likes_self ON public.course_likes FOR SELECT TO authenticated USING (user_id=auth.uid()); GRANT SELECT ON public.course_likes TO authenticated; CREATE VIEW public.course_like_counts AS SELECT course_id,count(*)::bigint AS like_count FROM public.course_likes GROUP BY course_id; GRANT SELECT ON public.course_like_counts TO anon,authenticated;""")
    named=['v13f_course_catalog_like_count.sql','v14_secure_catalog_views.sql','v14_rate_limits.sql','v14f_rate_limit_atomicity.sql','v14f_advisor_like_totals.sql','v14f_advisor_anon_access.sql','v14f_advisor_rls_initplan.sql','v14f_advisor_policy_consolidation.sql','v14f_advisor_fk_indexes_and_prune.sql','v14f_advisor_anon_admin_and_support_cleanup.sql']
    for n in named: file(MIGRATIONS/n)
    before=sql('select count(*) from public.courses')
    fault=re.sub(rb'\nCOMMIT;\s*$',b'\nSELECT 1 / 0;\nCOMMIT;\n',bundle)
    if fault==bundle: raise RuntimeError('missing terminal COMMIT')
    faultfile=root/'fault.sql';faultfile.write_bytes(fault)
    fail=run('psql.exe',['-X','-v','ON_ERROR_STOP=1','-d','postgres','-f',str(faultfile)],check=False)
    if fail.returncode==0 or sql("select to_regprocedure('public.api_start_lesson(text)') is null")!='t' or sql('select count(*) from public.courses')!=before: raise RuntimeError('fault rollback mismatch')
    print('PASS native PG17 fault rolled back frozen bundle and preserved fixture course count')
    file(PREVIEW/'HELD-atomic-rehearsal.sql')
    assertions=["select to_regprocedure('public.api_start_lesson(text)') is not null", "select to_regclass('public.push_devices') is not null", "select has_schema_privilege('anon','app_private','usage') and has_schema_privilege('authenticated','app_private','usage')", "select not has_function_privilege('anon','public.is_admin_uuid(uuid)','execute')", "select count(*)=2 from pg_policies where schemaname='public' and policyname in ('p_paths_read','p_path_courses_read') and roles=array['authenticated']::name[]"]
    for a in assertions:
        if sql(a)!='t': raise RuntimeError('post-bundle assertion failed')
    print('PASS native PG17 frozen 24-file bundle and 5 schema/privilege assertions')
    print('bundle_sha256',manifest['bundle_sha256'],'commit',manifest['commit'])
    print('shared_baseline_sha256',','.join(hashlib.sha256(f.read_bytes()).hexdigest() for f in shared))
    print('fixture_directory',root,'elapsed_seconds',round(time.monotonic()-start,2))
finally:
    if started:
        run('pg_ctl.exe',['-D',str(data),'-m','fast','-w','stop'],quiet=True)
        print('server_stopped true')
