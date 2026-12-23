-- Apply before save_document_review.sql. Existing rows remain readable.
begin;
alter table public.documents add column if not exists content_sha256 text;
alter table public.documents add column if not exists reviewed_deadlines jsonb not null default '{}'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.documents'::regclass and conname='documents_content_sha256_check') then
    alter table public.documents add constraint documents_content_sha256_check
      check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.documents'::regclass and conname='documents_reviewed_deadlines_check') then
    alter table public.documents add constraint documents_reviewed_deadlines_check
      check (jsonb_typeof(reviewed_deadlines) = 'object');
  end if;
end;
$$;
-- Separate partial indexes make NULL personal ownership distinct from every
-- possible family UUID, without a sentinel or PostgreSQL-version dependency.
create unique index if not exists documents_content_personal_unique
  on public.documents (owner_user_id, content_sha256)
  where family_profile_id is null and content_sha256 is not null;
create unique index if not exists documents_content_family_unique
  on public.documents (owner_user_id, family_profile_id, content_sha256)
  where family_profile_id is not null and content_sha256 is not null;
commit;
