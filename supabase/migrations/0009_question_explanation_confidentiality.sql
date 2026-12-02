-- Restrict pre-submission feedback at the database privilege boundary.
-- Quiz scoring functions retain owner access and return feedback in receipts.
BEGIN;
REVOKE SELECT ON public.questions FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, quiz_id, type, prompt, payload_json, points, position, created_at, updated_at)
  ON public.questions TO anon, authenticated;
COMMIT;
