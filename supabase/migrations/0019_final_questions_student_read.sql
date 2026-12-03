-- Answer-key hardening 0019: final questions/explanations are admin-only at table level.
-- Learners receive sanitized final content exclusively through api_final_* SECURITY DEFINER RPCs.

drop policy if exists p_final_questions_read on public.final_questions;
