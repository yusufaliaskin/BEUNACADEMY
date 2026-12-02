-- PRECHECK.sql — SALT OKUNUR. Hiçbir şeyi değiştirmez.
-- Supabase Dashboard → SQL Editor → New query → yapıştır → Run.
-- Çıktıyı saklayın; uygulama öncesi durumun kanıtıdır.

-- 1) Bağlantı ve sürüm
select current_database() as database, current_user as role, version() as postgres;

-- 2) Ortak (web) nesneleri hazır mı?
select 'categories' as object, to_regclass('public.categories') is not null as exists
union all select 'courses', to_regclass('public.courses') is not null
union all select 'course_modules', to_regclass('public.course_modules') is not null
union all select 'lessons', to_regclass('public.lessons') is not null
union all select 'lesson_blocks', to_regclass('public.lesson_blocks') is not null
union all select 'quizzes', to_regclass('public.quizzes') is not null
union all select 'questions', to_regclass('public.questions') is not null
union all select 'answer_options', to_regclass('public.answer_options') is not null
union all select 'profiles', to_regclass('public.profiles') is not null
union all select 'user_settings', to_regclass('public.user_settings') is not null
union all select 'enrollments', to_regclass('public.enrollments') is not null
union all select 'lesson_progress', to_regclass('public.lesson_progress') is not null
union all select 'course_progress', to_regclass('public.course_progress') is not null
union all select 'v_course_catalog', to_regclass('public.v_course_catalog') is not null
union all select 'audit_logs', to_regclass('public.audit_logs') is not null
union all select 'course_revisions', to_regclass('public.course_revisions') is not null
union all select 'api_score_question', to_regprocedure('public.api_score_question(text,int,jsonb,jsonb)') is not null
union all select 'is_admin', to_regprocedure('public.is_admin()') is not null
order by object;

-- Beklenen: web migration'lardan ÖNCE tümü false; uygulandıktan SONRA tümü true.

-- 3) Mobil ek (0014/0015) nesneleri daha önce kısmen uygulanmış mı?
select 'course_finals' as object, to_regclass('public.course_finals') is not null as exists
union all select 'practice_attempts', to_regclass('public.practice_attempts') is not null
union all select 'mini_projects', to_regclass('public.mini_projects') is not null
union all select 'mini_project_progress', to_regclass('public.mini_project_progress') is not null
union all select 'learning_paths', to_regclass('public.learning_paths') is not null
union all select 'learning_path_courses', to_regclass('public.learning_path_courses') is not null
union all select 'content_reports', to_regclass('public.content_reports') is not null
union all select 'api_quiz_detail', to_regprocedure('public.api_quiz_detail(text)') is not null
union all select 'api_quiz_receipt_by_client', to_regprocedure('public.api_quiz_receipt_by_client(text)') is not null
order by object;

-- 4) Rol ve schema erişimi
select rolname from pg_roles where rolname in ('anon','authenticated','service_role','authenticator') order by rolname;
select nspname, has_schema_privilege('anon', nspname, 'USAGE') as anon_usage,
       has_schema_privilege('authenticated', nspname, 'USAGE') as auth_usage
from pg_namespace where nspname in ('public','auth','storage','app_private') order by nspname;

-- 5) Storage bucket durumu (secret göstermez, yalnız ad/görünürlük)
select id, name, public from storage.buckets order by name;

-- 6) Migration geçmişi tablosu var mı?
select to_regclass('supabase_migrations.schema_migrations') as migration_history_table;

-- 7) Mevcut veri hacmi (yıkıcı işlem yok, yalnız sayım)
select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from storage.buckets) as buckets;

-- 8) Data API görünürlüğü için PostgREST schema ayarı
select rolname, rolconfig from pg_roles where rolname = 'authenticator';
