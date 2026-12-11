-- Private official e-invoice PDF/XML artifacts (admin download only).
-- Vercel filesystem (.octo-data) is ephemeral across redeploys.

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'invoice-artifacts',
  'invoice-artifacts',
  false,
  20971520,
  array[
    'application/pdf',
    'application/xml',
    'text/xml',
    'application/json'
  ]::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists invoice_artifacts_admin_read on storage.objects;
create policy invoice_artifacts_admin_read
on storage.objects for select to authenticated
using (
  bucket_id = 'invoice-artifacts'
  and (select public.is_admin())
);

drop policy if exists invoice_artifacts_service on storage.objects;
create policy invoice_artifacts_service
on storage.objects for all to service_role
using (bucket_id = 'invoice-artifacts')
with check (bucket_id = 'invoice-artifacts');
