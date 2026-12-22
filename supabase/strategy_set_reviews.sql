-- EdgeLog: written observations for a Strategy Set Review
-- Run this once in the Supabase SQL Editor of EACH project (test and production).
-- Safe to run more than once.
--
-- One row per user and "set" (a period plus a setup, e.g. "2026-12-01_2026-12-31|ORB").

create table if not exists public.strategy_set_reviews (
  user_id      uuid        not null references auth.users (id) on delete cascade,
  set_key      text        not null,
  observations text        not null default '',
  updated_at   timestamptz not null default now(),
  primary key (user_id, set_key)
);

alter table public.strategy_set_reviews enable row level security;

grant select, insert, update, delete on public.strategy_set_reviews to authenticated;

drop policy if exists "Users can read their own set reviews" on public.strategy_set_reviews;
create policy "Users can read their own set reviews"
  on public.strategy_set_reviews for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own set reviews" on public.strategy_set_reviews;
create policy "Users can insert their own set reviews"
  on public.strategy_set_reviews for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own set reviews" on public.strategy_set_reviews;
create policy "Users can update their own set reviews"
  on public.strategy_set_reviews for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own set reviews" on public.strategy_set_reviews;
create policy "Users can delete their own set reviews"
  on public.strategy_set_reviews for delete to authenticated
  using ((select auth.uid()) = user_id);
