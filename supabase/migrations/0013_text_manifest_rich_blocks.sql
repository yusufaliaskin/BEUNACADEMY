-- Text-only manifest: support the additive in-lesson teaching blocks (term, table,
-- expandable, warning, knowledge_check, predict, summary, references, comparison,
-- flashcards, quote, key_concept). Media-bearing blocks still fail closed.
BEGIN;
CREATE OR REPLACE FUNCTION public.get_course_text_download_manifest(p_course_id text, p_scope text, p_scope_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_snapshot jsonb;
  v_text text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required' USING ERRCODE = '28000'; END IF;
  IF p_course_id IS NULL OR p_scope IS NULL OR p_scope_id IS NULL OR length(p_course_id) > 200 OR length(p_scope_id) > 200 OR p_scope NOT IN ('course','module','lesson') THEN
    RAISE EXCEPTION 'invalid_scope' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.courses c JOIN public.enrollments e ON e.course_id = c.id WHERE c.id = p_course_id AND c.published AND e.profile_id = v_uid) THEN
    RAISE EXCEPTION 'not_enrolled_or_unpublished' USING ERRCODE = '42501';
  END IF;
  IF NOT ((p_scope = 'course' AND p_scope_id = p_course_id)
    OR (p_scope = 'module' AND EXISTS (SELECT 1 FROM public.course_modules m WHERE m.course_id = p_course_id AND m.id = p_scope_id))
    OR (p_scope = 'lesson' AND EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course_id AND l.id = p_scope_id))) THEN
    RAISE EXCEPTION 'scope_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id)))
    OR (p_scope <> 'lesson' AND EXISTS (SELECT 1 FROM public.course_modules m WHERE m.course_id = p_course_id AND (p_scope = 'course' OR m.id = p_scope_id) AND NOT EXISTS (SELECT 1 FROM public.lessons l WHERE l.module_id = m.id)))
    OR EXISTS (SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id)) AND NOT EXISTS (SELECT 1 FROM public.lesson_blocks b WHERE b.lesson_id = l.id)) THEN
    RAISE EXCEPTION 'incomplete_content' USING ERRCODE = '0A000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id))
      AND (l.type IN ('video','quiz') OR EXISTS (SELECT 1 FROM public.lesson_assets a WHERE a.lesson_id = l.id)
        OR EXISTS (SELECT 1 FROM public.lesson_blocks b WHERE b.lesson_id = l.id AND b.type NOT IN
          ('heading','paragraph','markdown','callout','key_concept','warning','quote','bullets','steps','flashcards','code','practice','term','table','expandable','knowledge_check','predict','summary','references','comparison')))
  ) THEN RAISE EXCEPTION 'unsupported_content' USING ERRCODE = '0A000'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.lesson_blocks b JOIN public.lessons l ON l.id = b.lesson_id JOIN public.course_modules m ON m.id = l.module_id
    WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id)) AND b.type = 'steps'
      AND (jsonb_typeof(b.payload_json->'steps') IS DISTINCT FROM 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.payload_json->'steps') = 'array' THEN b.payload_json->'steps' ELSE '[]'::jsonb END) x WHERE jsonb_typeof(x) <> 'object' OR jsonb_typeof(x->'title') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'description') IS DISTINCT FROM 'string'))
  ) THEN RAISE EXCEPTION 'unsupported_content' USING ERRCODE = '0A000'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.lesson_blocks b JOIN public.lessons l ON l.id = b.lesson_id JOIN public.course_modules m ON m.id = l.module_id
    CROSS JOIN LATERAL (VALUES (b.payload_json->'text'), (b.payload_json->'title'), (b.payload_json->'language'), (b.payload_json->'code'), (b.payload_json->'filename'),
      (b.payload_json->'objective'), (b.payload_json->'term'), (b.payload_json->'definition'), (b.payload_json->'expectedOutput'), (b.payload_json->'caption'),
      (b.payload_json->'question'), (b.payload_json->'leftTitle'), (b.payload_json->'rightTitle'), (b.payload_json->'author'), (b.payload_json->'front'), (b.payload_json->'back')) AS fields(value)
    WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id)) AND fields.value IS NOT NULL AND jsonb_typeof(fields.value) NOT IN ('string','null')
  ) THEN RAISE EXCEPTION 'unsupported_content' USING ERRCODE = '0A000'; END IF;
  -- Array-valued fields must be arrays; the projection below emits only known keys.
  IF EXISTS (
    SELECT 1 FROM public.lesson_blocks b JOIN public.lessons l ON l.id = b.lesson_id JOIN public.course_modules m ON m.id = l.module_id
    CROSS JOIN LATERAL (VALUES
      (CASE WHEN b.type = 'bullets' THEN b.payload_json->'points' END),
      (CASE WHEN b.type = 'practice' THEN b.payload_json->'requirements' END),
      (CASE WHEN b.type = 'practice' THEN b.payload_json->'deliverables' END),
      (CASE WHEN b.type = 'summary' THEN b.payload_json->'points' END),
      (CASE WHEN b.type = 'references' THEN b.payload_json->'items' END),
      (CASE WHEN b.type = 'table' THEN b.payload_json->'headers' END),
      (CASE WHEN b.type = 'table' THEN b.payload_json->'rows' END),
      (CASE WHEN b.type = 'comparison' THEN b.payload_json->'rows' END),
      (CASE WHEN b.type = 'flashcards' THEN b.payload_json->'cards' END),
      (CASE WHEN b.type = 'knowledge_check' THEN b.payload_json->'options' END)
    ) AS fields(value)
    WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id)) AND fields.value IS NOT NULL
      AND jsonb_typeof(fields.value) <> 'array'
  ) THEN RAISE EXCEPTION 'unsupported_content' USING ERRCODE = '0A000'; END IF;
  IF (SELECT count(*) FROM public.course_modules m WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND EXISTS (SELECT 1 FROM public.lessons l WHERE l.id = p_scope_id AND l.module_id = m.id)))) > 500
    OR (SELECT count(*) FROM public.lessons l JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id))) > 500
    OR (SELECT count(*) FROM public.lesson_blocks b JOIN public.lessons l ON l.id = b.lesson_id JOIN public.course_modules m ON m.id = l.module_id WHERE m.course_id = p_course_id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND l.id = p_scope_id))) > 5000 THEN
    RAISE EXCEPTION 'snapshot_too_large' USING ERRCODE = '54000';
  END IF;
  SELECT jsonb_build_object(
    'schemaVersion', 1, 'accountId', v_uid, 'scope', jsonb_build_object('kind', p_scope, 'id', p_scope_id),
    'limitations', jsonb_build_object('quiz', 'not_included', 'media', 'not_included', 'references', 'text_only_not_fetched'),
    'course', jsonb_build_object('id', c.id, 'slug', c.slug, 'title', c.title, 'content_version', c.content_version),
    'modules', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'course_id', m.course_id, 'name', m.name, 'position', m.position,
      'lessons', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'module_id', l.module_id, 'title', l.title, 'type', l.type, 'position', l.position, 'completion_rule', l.completion_rule,
        'blocks', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'type', b.type, 'position', b.position,
          'payload', CASE b.type
            WHEN 'heading' THEN jsonb_build_object('text', b.payload_json->>'text', 'level', CASE WHEN jsonb_typeof(b.payload_json->'level') = 'number' THEN b.payload_json->'level' ELSE 'null'::jsonb END)
            WHEN 'paragraph' THEN jsonb_build_object('text', b.payload_json->>'text')
            WHEN 'markdown' THEN jsonb_build_object('text', b.payload_json->>'text')
            WHEN 'callout' THEN jsonb_build_object('title', b.payload_json->>'title', 'text', b.payload_json->>'text')
            WHEN 'key_concept' THEN jsonb_build_object('title', b.payload_json->>'title', 'text', b.payload_json->>'text')
            WHEN 'warning' THEN jsonb_build_object('title', b.payload_json->>'title', 'text', b.payload_json->>'text')
            WHEN 'quote' THEN jsonb_build_object('text', b.payload_json->>'text', 'author', b.payload_json->>'author')
            WHEN 'bullets' THEN jsonb_build_object('points', b.payload_json->'points')
            WHEN 'steps' THEN jsonb_build_object('steps', (SELECT COALESCE(jsonb_agg(jsonb_build_object('title', s.value->>'title', 'description', s.value->>'description') ORDER BY s.ordinality), '[]'::jsonb) FROM jsonb_array_elements(b.payload_json->'steps') WITH ORDINALITY AS s(value, ordinality)))
            WHEN 'code' THEN jsonb_build_object('language', b.payload_json->>'language', 'code', b.payload_json->>'code', 'filename', b.payload_json->>'filename')
            WHEN 'practice' THEN jsonb_build_object('objective', b.payload_json->>'objective', 'requirements', b.payload_json->'requirements', 'deliverables', b.payload_json->'deliverables')
            WHEN 'term' THEN jsonb_build_object('term', b.payload_json->>'term', 'definition', b.payload_json->>'definition')
            WHEN 'expandable' THEN jsonb_build_object('title', b.payload_json->>'title', 'text', b.payload_json->>'text')
            WHEN 'table' THEN jsonb_build_object('headers', b.payload_json->'headers', 'rows', b.payload_json->'rows', 'caption', b.payload_json->>'caption')
            WHEN 'knowledge_check' THEN jsonb_build_object('question', b.payload_json->>'question',
              'options', (SELECT COALESCE(jsonb_agg(jsonb_build_object('label', o.value->>'label', 'correct', CASE WHEN jsonb_typeof(o.value->'correct') = 'boolean' THEN o.value->'correct' ELSE 'false'::jsonb END) ORDER BY o.ordinality), '[]'::jsonb)
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.payload_json->'options') = 'array' THEN b.payload_json->'options' ELSE '[]'::jsonb END) WITH ORDINALITY AS o(value, ordinality)))
            WHEN 'predict' THEN jsonb_build_object('code', b.payload_json->>'code', 'language', b.payload_json->>'language', 'expectedOutput', b.payload_json->>'expectedOutput')
            WHEN 'summary' THEN jsonb_build_object('points', b.payload_json->'points')
            WHEN 'references' THEN jsonb_build_object('items', (SELECT COALESCE(jsonb_agg(jsonb_build_object('title', r.value->>'title', 'url', r.value->>'url') ORDER BY r.ordinality), '[]'::jsonb)
              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.payload_json->'items') = 'array' THEN b.payload_json->'items' ELSE '[]'::jsonb END) WITH ORDINALITY AS r(value, ordinality)))
            WHEN 'comparison' THEN jsonb_build_object('leftTitle', b.payload_json->>'leftTitle', 'rightTitle', b.payload_json->>'rightTitle',
              'rows', (SELECT COALESCE(jsonb_agg(jsonb_build_object('label', c.value->>'label', 'left', c.value->>'left', 'right', c.value->>'right') ORDER BY c.ordinality), '[]'::jsonb)
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.payload_json->'rows') = 'array' THEN b.payload_json->'rows' ELSE '[]'::jsonb END) WITH ORDINALITY AS c(value, ordinality)))
            WHEN 'flashcards' THEN jsonb_build_object('cards', (SELECT COALESCE(jsonb_agg(jsonb_build_object('front', f.value->>'front', 'back', f.value->>'back') ORDER BY f.ordinality), '[]'::jsonb)
              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.payload_json->'cards') = 'array' THEN b.payload_json->'cards' ELSE '[]'::jsonb END) WITH ORDINALITY AS f(value, ordinality)))
          END) ORDER BY b.position, b.id) FROM public.lesson_blocks b WHERE b.lesson_id = l.id), '[]'::jsonb)) ORDER BY l.position, l.id)
        FROM public.lessons l WHERE l.module_id = m.id AND (p_scope <> 'lesson' OR l.id = p_scope_id)), '[]'::jsonb)) ORDER BY m.position, m.id)
      FROM public.course_modules m WHERE m.course_id = c.id AND (p_scope = 'course' OR (p_scope = 'module' AND m.id = p_scope_id) OR (p_scope = 'lesson' AND EXISTS (SELECT 1 FROM public.lessons l WHERE l.id = p_scope_id AND l.module_id = m.id)))), '[]'::jsonb))
  INTO v_snapshot FROM public.courses c WHERE c.id = p_course_id;
  v_text := v_snapshot::text;
  IF octet_length(v_text) > 5242880 THEN RAISE EXCEPTION 'snapshot_too_large' USING ERRCODE = '54000'; END IF;
  RETURN jsonb_build_object('snapshot', v_text, 'sha256', encode(sha256(convert_to(v_text, 'UTF8')), 'hex'));
END;
$$;
REVOKE ALL ON FUNCTION public.get_course_text_download_manifest(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_course_text_download_manifest(text, text, text) TO authenticated;
COMMIT;
