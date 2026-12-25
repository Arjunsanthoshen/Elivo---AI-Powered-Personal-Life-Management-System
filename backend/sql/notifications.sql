-- Apply in Supabase SQL Editor to enable cross-device persistence for the in-app notification center.
-- The app also caches notifications per user locally, so it degrades safely before deployment.
begin;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null check (char_length(event_key) between 1 and 240),
  type text not null check (type in (
    'document_processing_started',
    'document_ready_for_review',
    'document_analyzed',
    'document_processing_failed'
  )),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  message text not null check (char_length(btrim(message)) between 1 and 500),
  document_id uuid references public.documents(id) on delete set null,
  action_label text check (action_label is null or char_length(btrim(action_label)) between 1 and 60),
  action_route text check (action_route is null or action_route in ('/documents', '/documents/review', '/documents/viewer')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists notifications_owner_event_key_unique
  on public.notifications (owner_user_id, event_key);

create index if not exists notifications_owner_created_at_idx
  on public.notifications (owner_user_id, created_at desc);

alter table public.notifications enable row level security;

revoke all on table public.notifications from public, anon;
grant select, insert, update, delete on table public.notifications to authenticated;

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own
  on public.notifications for select
  to authenticated
  using (owner_user_id = auth.uid());

drop policy if exists notifications_insert_own on public.notifications;
create policy notifications_insert_own
  on public.notifications for insert
  to authenticated
  with check (owner_user_id = auth.uid());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own
  on public.notifications for update
  to authenticated
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid());

drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own
  on public.notifications for delete
  to authenticated
  using (owner_user_id = auth.uid());

commit;
