-- EdgeLog: Schwab connection storage
-- Run this once in the Supabase SQL Editor of EACH project (test and production).
-- Safe to run more than once.
--
-- Stores each user's Schwab sign-in tokens. The tokens are ENCRYPTED by the
-- EdgeLog server before they are saved (key: SCHWAB_TOKEN_KEY in Vercel), so
-- the values in this table are unreadable without that key.

create table if not exists public.schwab_connections (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  access_token       text        not null,  -- encrypted
  refresh_token      text        not null,  -- encrypted
  access_expires_at  timestamptz not null,
  refresh_expires_at timestamptz not null,  -- Schwab requires signing in again after 7 days
  connected_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.schwab_connections enable row level security;

grant select, insert, update, delete on public.schwab_connections to authenticated;

drop policy if exists "Users can read their own Schwab connection" on public.schwab_connections;
create policy "Users can read their own Schwab connection"
  on public.schwab_connections for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own Schwab connection" on public.schwab_connections;
create policy "Users can insert their own Schwab connection"
  on public.schwab_connections for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own Schwab connection" on public.schwab_connections;
create policy "Users can update their own Schwab connection"
  on public.schwab_connections for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own Schwab connection" on public.schwab_connections;
create policy "Users can delete their own Schwab connection"
  on public.schwab_connections for delete to authenticated
  using ((select auth.uid()) = user_id);
