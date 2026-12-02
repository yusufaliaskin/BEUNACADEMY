-- VERIFY.sql — uygulama SONRASI doğrulama. Salt okunur (son NOTIFY hariç).
-- Dashboard → SQL Editor → Run. Her bölümün çıktısını saklayın.

-- 1) Tüm beklenen nesneler mevcut mu? (tümü true olmalı)
select 'categories' as object, to_regclass('public.categories') is not null as ok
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
union all select 'course_finals', to_regclass('public.course_finals') is not null
union all select 'final_questions', to_regclass('public.final_questions') is not null
union all select 'final_attempts', to_regclass('public.final_attempts') is not null
union all select 'practice_attempts', to_regclass('public.practice_attempts') is not null
union all select 'practice_answers', to_regclass('public.practice_answers') is not null
union all select 'mini_projects', to_regclass('public.mini_projects') is not null
union all select 'mini_project_progress', to_regclass('public.mini_project_progress') is not null
union all select 'learning_paths', to_regclass('public.learning_paths') is not null
union all select 'learning_path_courses', to_regclass('public.learning_path_courses') is not null
union all select 'content_reports', to_regclass('public.content_reports') is not null
order by object;

-- 2) RPC imzaları
select 'api_publish_course' as fn, to_regprocedure('public.api_publish_course(text)') is not null as ok
union all select 'api_quiz_intro', to_regprocedure('public.api_quiz_intro(text)') is not null
union all select 'api_quiz_start', to_regprocedure('public.api_quiz_start(text,text)') is not null
union all select 'api_quiz_save', to_regprocedure('public.api_quiz_save(uuid,text,jsonb)') is not null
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
union all select 'api_sync_course_completion', to_regprocedure('public.api_sync_course_completion(text)') is not null
union all select 'api_project_progress', to_regprocedure('public.api_project_progress(text,int[])') is not null
union all select 'api_studio_missing_domains', to_regprocedure('public.api_studio_missing_domains()') is not null
union all select 'api_studio_students', to_regprocedure('public.api_studio_students()') is not null
union all select 'api_studio_quiz_detail', to_regprocedure('public.api_studio_quiz_detail(text)') is not null
union all select 'api_save_quiz_questions', to_regprocedure('public.api_save_quiz_questions(text,jsonb)') is not null
order by fn;

-- 3) anon erişimi kapalı mı? (hepsi false olmalı)
select 'api_quiz_detail' as fn, has_function_privilege('anon', 'public.api_quiz_detail(text)', 'EXECUTE') as anon_can_execute
union all select 'api_quiz_start', has_function_privilege('anon', 'public.api_quiz_start(text,text)', 'EXECUTE')
union all select 'api_quiz_submit', has_function_privilege('anon', 'public.api_quiz_submit(uuid,jsonb)', 'EXECUTE')
union all select 'api_final_start', has_function_privilege('anon', 'public.api_final_start(text,text)', 'EXECUTE')
union all select 'api_practice_start', has_function_privilege('anon', 'public.api_practice_start(text,uuid,text)', 'EXECUTE')
union all select 'api_course_completion', has_function_privilege('anon', 'public.api_course_completion(text)', 'EXECUTE')
order by fn;

-- 4) Cevap anahtarı tabloları istemciye kapalı mı? (true olmalı: erişim YOK)
select 'answer_options' as table_name, not has_table_privilege('authenticated', 'public.answer_options', 'SELECT') as authenticated_denied
union all select 'final_answer_options', not has_table_privilege('authenticated', 'public.final_answer_options', 'SELECT');

-- 5) RLS durumu (yeni tablolarda true olmalı)
select relname, relrowsecurity as rls_enabled
from pg_class
where relnamespace = 'public'::regnamespace
  and relname in ('course_finals','final_questions','final_attempts','final_answers',
                  'practice_attempts','practice_answers','mini_projects','mini_project_progress',
                  'learning_paths','learning_path_courses','content_reports','categories','courses')
order by relname;

-- 6) Politika sayısı (0 olan yeni tablo kötü işarettir)
select tablename, count(*) as policies
from pg_policies
where schemaname = 'public'
  and tablename in ('course_finals','final_attempts','practice_attempts','mini_projects',
                    'mini_project_progress','learning_paths','learning_path_courses','content_reports')
group by tablename order by tablename;

-- 7) Katalog görünürlüğü (veri varsa >0)
select count(*) as published_courses from public.v_course_catalog;
select count(*) as categories from public.categories;

-- 8) PostgREST schema cache tazele (tek yazma etkisi: NOTIFY)
notify pgrst, 'reload schema';
