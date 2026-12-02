-- VERIFY_COMPLETE.sql — kurulum SONRASI kapsamlı doğrulama (salt okunur + son NOTIFY).
-- Supabase Dashboard → SQL Editor → yapıştır → Run. Her bölümün çıktısını sakla.

-- 1) Nesne sayıları
select
  (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r') as tables,
  (select count(*) from pg_proc where pronamespace='public'::regnamespace) as functions,
  (select count(*) from pg_policies where schemaname='public') as policies,
  (select count(*) from storage.buckets) as buckets;

-- Beklenen: tables >= 25, functions >= 40, policies >= 30, buckets = 3.

-- 2) Çekirdek tablolar (tümü true)
select 'profiles' as object, to_regclass('public.profiles') is not null as ok
union all select 'categories', to_regclass('public.categories') is not null
union all select 'courses', to_regclass('public.courses') is not null
union all select 'course_modules', to_regclass('public.course_modules') is not null
union all select 'lessons', to_regclass('public.lessons') is not null
union all select 'lesson_blocks', to_regclass('public.lesson_blocks') is not null
union all select 'quizzes', to_regclass('public.quizzes') is not null
union all select 'questions', to_regclass('public.questions') is not null
union all select 'answer_options', to_regclass('public.answer_options') is not null
union all select 'enrollments', to_regclass('public.enrollments') is not null
union all select 'lesson_progress', to_regclass('public.lesson_progress') is not null
union all select 'course_progress', to_regclass('public.course_progress') is not null
union all select 'quiz_attempts', to_regclass('public.quiz_attempts') is not null
union all select 'quiz_receipts', to_regclass('public.quiz_receipts') is not null
union all select 'course_finals', to_regclass('public.course_finals') is not null
union all select 'final_questions', to_regclass('public.final_questions') is not null
union all select 'final_answer_options', to_regclass('public.final_answer_options') is not null
union all select 'practice_attempts', to_regclass('public.practice_attempts') is not null
union all select 'practice_answers', to_regclass('public.practice_answers') is not null
union all select 'mini_projects', to_regclass('public.mini_projects') is not null
union all select 'mini_project_progress', to_regclass('public.mini_project_progress') is not null
union all select 'learning_paths', to_regclass('public.learning_paths') is not null
union all select 'learning_path_courses', to_regclass('public.learning_path_courses') is not null
union all select 'content_reports', to_regclass('public.content_reports') is not null
union all select 'v_course_catalog', to_regclass('public.v_course_catalog') is not null
order by object;

-- 3) RPC imzaları (tümü true)
select 'api_publish_course' as fn, to_regprocedure('public.api_publish_course(text)') is not null as ok
union all select 'api_quiz_intro', to_regprocedure('public.api_quiz_intro(text)') is not null
union all select 'api_quiz_start', to_regprocedure('public.api_quiz_start(text,text)') is not null
union all select 'api_quiz_submit', to_regprocedure('public.api_quiz_submit(uuid,jsonb)') is not null
union all select 'api_quiz_result', to_regprocedure('public.api_quiz_result(uuid)') is not null
union all select 'api_quiz_detail', to_regprocedure('public.api_quiz_detail(text)') is not null
union all select 'api_quiz_receipt_by_client', to_regprocedure('public.api_quiz_receipt_by_client(text)') is not null
union all select 'api_practice_start', to_regprocedure('public.api_practice_start(text,uuid,text)') is not null
union all select 'api_practice_submit', to_regprocedure('public.api_practice_submit(uuid,jsonb)') is not null
union all select 'api_final_intro', to_regprocedure('public.api_final_intro(text)') is not null
union all select 'api_final_start', to_regprocedure('public.api_final_start(text,text)') is not null
union all select 'api_final_submit', to_regprocedure('public.api_final_submit(uuid,jsonb)') is not null
union all select 'api_final_result', to_regprocedure('public.api_final_result(uuid)') is not null
union all select 'api_course_completion', to_regprocedure('public.api_course_completion(text)') is not null
union all select 'api_project_progress', to_regprocedure('public.api_project_progress(text,int[])') is not null
union all select 'api_studio_students', to_regprocedure('public.api_studio_students()') is not null
union all select 'api_studio_quiz_detail', to_regprocedure('public.api_studio_quiz_detail(text)') is not null
union all select 'api_save_quiz_questions', to_regprocedure('public.api_save_quiz_questions(text,jsonb)') is not null
union all select 'api_studio_missing_domains', to_regprocedure('public.api_studio_missing_domains()') is not null
order by fn;

-- 4) anon EXECUTE kapalı mı? (hepsi false olmalı)
select 'api_quiz_start' as fn, has_function_privilege('anon','public.api_quiz_start(text,text)','EXECUTE') as anon_exec
union all select 'api_quiz_submit', has_function_privilege('anon','public.api_quiz_submit(uuid,jsonb)','EXECUTE')
union all select 'api_quiz_detail', has_function_privilege('anon','public.api_quiz_detail(text)','EXECUTE')
union all select 'api_practice_start', has_function_privilege('anon','public.api_practice_start(text,uuid,text)','EXECUTE')
union all select 'api_final_start', has_function_privilege('anon','public.api_final_start(text,text)','EXECUTE')
union all select 'api_course_completion', has_function_privilege('anon','public.api_course_completion(text)','EXECUTE')
union all select 'api_publish_course', has_function_privilege('anon','public.api_publish_course(text)','EXECUTE')
order by fn;

-- 5) Cevap anahtarı tabloları istemciye kapalı mı? (true = kapalı)
select 'answer_options' as table_name, not has_table_privilege('authenticated','public.answer_options','SELECT') as client_sel_denied
union all select 'final_answer_options', not has_table_privilege('authenticated','public.final_answer_options','SELECT');

-- 6) RLS enabled (tümü true)
select relname, relrowsecurity as rls
from pg_class
where relnamespace='public'::regnamespace
  and relname in ('profiles','categories','courses','course_modules','lessons','lesson_blocks',
                  'quizzes','questions','enrollments','lesson_progress','course_progress',
                  'quiz_attempts','quiz_answers','course_finals','final_questions','final_attempts',
                  'practice_attempts','practice_answers','mini_projects','mini_project_progress',
                  'learning_paths','learning_path_courses','content_reports')
order by relname;

-- 7) Politika sayısı (0 olan tablo şüpheli)
select tablename, count(*) as policies
from pg_policies where schemaname='public'
group by tablename order by tablename;

-- 8) Storage bucket'ları
select id, name, public from storage.buckets order by name;

-- 9) Veri durumu (kurulum sonrası boş olması normaldir; seed web sahibinde)
select
  (select count(*) from public.categories) as categories,
  (select count(*) from public.courses) as courses,
  (select count(*) from public.profiles) as profiles;

-- 10) PostgREST schema cache tazele (Data API 404 sürerse)
notify pgrst, 'reload schema';
