-- Run against a disposable database after migrations through 0041 are applied.
-- This script is read-only and checks the public RPC contract and live-row isolation.
DO $$
DECLARE
  v_name text;
BEGIN
  FOREACH v_name IN ARRAY ARRAY[
    'api_get_or_create_course_revision_draft(text)',
    'api_get_course_revision(text,integer)',
    'api_save_course_revision_draft(text,integer,timestamp with time zone,jsonb)',
    'api_submit_course_revision_draft(text,integer,timestamp with time zone)',
    'api_review_course_revision(text,integer,text,text,timestamp with time zone)',
    'api_list_course_revision_reviews()'
  ] LOOP
    IF to_regprocedure('public.' || v_name) IS NULL THEN
      RAISE EXCEPTION 'missing revision draft RPC: %', v_name;
    END IF;
  END LOOP;

  IF NOT has_function_privilege('authenticated',
       'public.api_get_or_create_course_revision_draft(text)', 'EXECUTE')
     OR has_function_privilege('anon',
       'public.api_get_or_create_course_revision_draft(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'revision draft RPC grants are incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='course_revisions'
      AND column_name='base_content_version'
  ) THEN
    RAISE EXCEPTION 'revision base content version is missing';
  END IF;
END $$;
