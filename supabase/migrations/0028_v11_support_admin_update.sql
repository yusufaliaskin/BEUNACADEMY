-- V11.8 fix: admin support management updates status/response.
-- RLS still restricts UPDATE to is_admin(); students keep insert/select only.
begin;
grant update on public.support_requests to authenticated;
commit;
