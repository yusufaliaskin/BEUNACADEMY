-- V11.8 additive: support lifecycle needs an answered state between review and resolution.
begin;
alter table public.support_requests drop constraint if exists support_requests_status_check;
alter table public.support_requests add constraint support_requests_status_check
  check (status = any (array['open','in_review','answered','resolved','closed']::text[]));
commit;
