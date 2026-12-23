-- Prevent duplicate reminders with the same normalised title and calendar date
-- per account and family member scope, including during concurrent saves.
-- Review before applying in the Supabase SQL editor.
-- NOTE: If existing duplicate rows already exist, deduplicate them first before
-- creating the unique indexes (see verification query at bottom).

begin;

-- Separate partial unique indexes treat NULL family_profile_id (personal reminders)
-- distinctly from every family member UUID, matching document_vault_features.sql.
create unique index if not exists reminders_personal_title_date_unique
  on public.reminders (owner_user_id, due_date, lower(regexp_replace(btrim(title), '\s+', ' ', 'g')))
  where family_profile_id is null;

create unique index if not exists reminders_family_title_date_unique
  on public.reminders (owner_user_id, family_profile_id, due_date, lower(regexp_replace(btrim(title), '\s+', ' ', 'g')))
  where family_profile_id is not null;

commit;

-- Optional pre-check to inspect any existing duplicates before running:
-- select owner_user_id, family_profile_id, due_date,
--        lower(regexp_replace(btrim(title), '\s+', ' ', 'g')) as normalized_title,
--        count(*)
-- from public.reminders
-- group by 1, 2, 3, 4
-- having count(*) > 1;
