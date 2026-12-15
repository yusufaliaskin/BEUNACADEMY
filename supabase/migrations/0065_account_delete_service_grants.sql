-- 0065_account_delete_service_grants.sql — Additive post-batch grant for account-delete audit logging (A03/A02).
-- Live hosted inspection (2026-12-15) confirmed public.audit_logs grants only REFERENCES/TRIGGER/TRUNCATE
-- to service_role (no INSERT). Canonical Edge Function supabase/functions/account-delete/index.ts
-- records auth.delete_account_request in public.audit_logs via service_role.
--
-- Preserves the 31-step batch (batch-preview-2026-12-15T12-16-39-942Z) or can be applied
-- immediately after 0064 as an additive post-batch step.
--
-- ROLLBACK:
--   REVOKE INSERT ON public.audit_logs FROM service_role;

BEGIN;

GRANT INSERT ON public.audit_logs TO service_role;

COMMIT;
