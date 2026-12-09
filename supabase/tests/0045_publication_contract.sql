-- Run against a disposable database after migrations through 0045 are applied.
DO $$
BEGIN
  IF to_regprocedure('public.api_publish_course_revision(text,integer,timestamp with time zone)') IS NULL THEN
    RAISE EXCEPTION 'missing full revision publisher RPC';
  END IF;
  IF NOT has_function_privilege('authenticated',
       'public.api_publish_course_revision(text,integer,timestamp with time zone)','EXECUTE')
     OR has_function_privilege('anon',
       'public.api_publish_course_revision(text,integer,timestamp with time zone)','EXECUTE') THEN
    RAISE EXCEPTION 'revision publisher grants are incorrect';
  END IF;
  IF has_function_privilege('authenticated',
       'public.course_revision_live_quiz_content(text)','EXECUTE')
     OR has_function_privilege('authenticated',
       'public.course_revision_snapshot_quiz_content(jsonb,text)','EXECUTE')
     OR has_function_privilege('authenticated',
       'public.course_revision_live_final_content(text)','EXECUTE')
     OR has_function_privilege('authenticated',
       'public.course_revision_snapshot_final_content(jsonb,text)','EXECUTE') THEN
    RAISE EXCEPTION 'content fingerprints must stay internal';
  END IF;
  IF NOT has_function_privilege('authenticated','public.can_upload_course_cover(text)','EXECUTE')
     OR has_function_privilege('anon','public.can_upload_course_cover(text)','EXECUTE') THEN
    RAISE EXCEPTION 'cover uploader grants are incorrect';
  END IF;
END $$;