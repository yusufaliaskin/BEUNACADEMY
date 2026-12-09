-- Run against a disposable database after migrations through 0044 are applied.
DO $$
BEGIN
  IF to_regprocedure('public.api_publish_course_revision(text,integer,timestamp with time zone)') IS NULL THEN
    RAISE EXCEPTION 'missing atomic revision publisher RPC';
  END IF;
  IF NOT has_function_privilege('authenticated',
       'public.api_publish_course_revision(text,integer,timestamp with time zone)','EXECUTE')
     OR has_function_privilege('anon',
       'public.api_publish_course_revision(text,integer,timestamp with time zone)','EXECUTE') THEN
    RAISE EXCEPTION 'revision publisher grants are incorrect';
  END IF;
  IF has_table_privilege('authenticated','app_private.course_revision_publish_guard','INSERT')
     OR has_table_privilege('authenticated','app_private.course_revision_publish_guard','SELECT') THEN
    RAISE EXCEPTION 'authenticated can manipulate private revision publication guard';
  END IF;
END $$;
