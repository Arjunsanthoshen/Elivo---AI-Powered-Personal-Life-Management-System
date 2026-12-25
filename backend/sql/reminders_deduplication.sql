-- Prevent duplicate reminders with the same normalised title and calendar date
-- per account and family member scope, including during concurrent saves.
-- Review before applying in the Supabase SQL editor.
-- NOTE: If existing duplicate rows already exist, deduplicate them first before
-- creating the unique indexes (see verification query at bottom).

begin;

-- Use the same Unicode, case and whitespace normalization for every writer.
create or replace function public.normalize_reminder_title(value text)
returns text language sql immutable strict parallel safe
set search_path = '' as $$
  select btrim(lower(regexp_replace(
    regexp_replace(regexp_replace(normalize(value, NFKC), '[-‐‑–—/_]+', ' ', 'g'), '[[:punct:]]+', '', 'g'),
    '[[:space:]]+', ' ', 'g')));
$$;

-- Separate partial unique indexes treat NULL family_profile_id (personal reminders)
-- distinctly from every family member UUID, matching document_vault_features.sql.
drop index if exists public.reminders_personal_title_date_unique;
drop index if exists public.reminders_family_title_date_unique;
create unique index if not exists reminders_personal_title_date_unique
  on public.reminders (owner_user_id, due_date, public.normalize_reminder_title(title))
  where family_profile_id is null;

create unique index if not exists reminders_family_title_date_unique
  on public.reminders (owner_user_id, family_profile_id, due_date, public.normalize_reminder_title(title))
  where family_profile_id is not null;

commit;

-- Optional pre-check to inspect any existing duplicates before running:
select owner_user_id, family_profile_id, due_date,
        public.normalize_reminder_title(title) as normalized_title,
        count(*)
 from public.reminders
 group by 1, 2, 3, 4
 having count(*) > 1;
