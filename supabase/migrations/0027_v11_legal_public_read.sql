-- V11.6 additive: published legal documents must be readable before sign-in so
-- the registration checkbox can point at the real current documents.
begin;

grant select on public.legal_documents to anon;

drop policy if exists legal_documents_published_read on public.legal_documents;
create policy legal_documents_published_read on public.legal_documents
  for select to anon, authenticated
  using (status = 'published');

commit;
