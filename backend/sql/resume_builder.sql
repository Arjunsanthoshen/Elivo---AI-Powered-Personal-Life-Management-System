-- Apply in Supabase SQL Editor to enable Resume Builder persistence.
begin;

create table if not exists public.resume_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null unique references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  phone text not null default '',
  linkedin_url text not null default '',
  github_url text not null default '',
  location text not null default '',
  photo_storage_path text,
  education jsonb not null default '[]'::jsonb,
  skills jsonb not null default '[]'::jsonb,
  projects jsonb not null default '[]'::jsonb,
  internships jsonb not null default '[]'::jsonb,
  certifications_achievements jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.resume_versions (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  version_label text not null check (char_length(btrim(version_label)) between 1 and 120),
  target_role text not null check (char_length(btrim(target_role)) between 1 and 160),
  job_description text,
  template_id text not null default 'ats_safe' check (template_id in ('ats_safe', 'modern', 'professional')),
  include_photo boolean not null default false,
  selected_item_ids jsonb not null default '[]'::jsonb,
  content jsonb not null default '{}'::jsonb,
  jd_keyword_match jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists resume_versions_owner_updated_idx
  on public.resume_versions (owner_user_id, updated_at desc);

alter table public.resume_profiles enable row level security;
alter table public.resume_versions enable row level security;

revoke all on table public.resume_profiles from public, anon;
revoke all on table public.resume_versions from public, anon;
grant select, insert, update, delete on table public.resume_profiles to authenticated;
grant select, insert, update, delete on table public.resume_versions to authenticated;

drop policy if exists resume_profiles_select_own on public.resume_profiles;
create policy resume_profiles_select_own on public.resume_profiles
  for select to authenticated using (owner_user_id = auth.uid());

drop policy if exists resume_profiles_insert_own on public.resume_profiles;
create policy resume_profiles_insert_own on public.resume_profiles
  for insert to authenticated with check (owner_user_id = auth.uid());

drop policy if exists resume_profiles_update_own on public.resume_profiles;
create policy resume_profiles_update_own on public.resume_profiles
  for update to authenticated using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());

drop policy if exists resume_profiles_delete_own on public.resume_profiles;
create policy resume_profiles_delete_own on public.resume_profiles
  for delete to authenticated using (owner_user_id = auth.uid());

drop policy if exists resume_versions_select_own on public.resume_versions;
create policy resume_versions_select_own on public.resume_versions
  for select to authenticated using (owner_user_id = auth.uid());

drop policy if exists resume_versions_insert_own on public.resume_versions;
create policy resume_versions_insert_own on public.resume_versions
  for insert to authenticated with check (owner_user_id = auth.uid());

drop policy if exists resume_versions_update_own on public.resume_versions;
create policy resume_versions_update_own on public.resume_versions
  for update to authenticated using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());

drop policy if exists resume_versions_delete_own on public.resume_versions;
create policy resume_versions_delete_own on public.resume_versions
  for delete to authenticated using (owner_user_id = auth.uid());

commit;
