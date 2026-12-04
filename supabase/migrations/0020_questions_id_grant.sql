-- Admin analytics needs a row count without exposing answer keys.
-- Only the id column is granted; payload_json/explanation stay revoked (0018).
grant select (id) on public.questions to authenticated;
