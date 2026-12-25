-- Smart Work Log — cloud state table (one row per user).
-- Run ONCE in the Supabase SQL Editor of THIS APP'S OWN separate
-- Supabase project (created only for Smart Work Log, shared with no
-- other app). Safe to re-run (idempotent).
--
-- SECURITY MODEL
--   * Each row carries user_id = auth.uid().
--   * Row Level Security is ON; the policies below are the only way the
--     authenticated API role can touch rows, and only its own.
--   * The publishable/anon key in the app is safe ONLY because of RLS.
--   * Table grants are required in addition to policies: PostgREST roles
--     need privileges before RLS is even evaluated; missing grants
--     return 401 even with correct policies.

create table if not exists public.work_log_state (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.work_log_state enable row level security;

-- Own-rows-only policies. `with check` also blocks writing a row that
-- claims to belong to someone else.
drop policy if exists work_log_state_select_own on public.work_log_state;
drop policy if exists work_log_state_insert_own on public.work_log_state;
drop policy if exists work_log_state_update_own on public.work_log_state;
drop policy if exists work_log_state_delete_own on public.work_log_state;

create policy work_log_state_select_own on public.work_log_state
  for select using (user_id = auth.uid());
create policy work_log_state_insert_own on public.work_log_state
  for insert with check (user_id = auth.uid());
create policy work_log_state_update_own on public.work_log_state
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy work_log_state_delete_own on public.work_log_state
  for delete using (user_id = auth.uid());

-- Grants: signed-in users may reach the table; RLS above still restricts
-- them to their own row. No anon access at all.
grant select, insert, update, delete on public.work_log_state to authenticated;
