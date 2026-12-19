-- EdgeLog: store each trade's exit time (used by trade charts for the exit arrow).
-- Run once in the Supabase SQL Editor of EACH project (test and production).
-- Safe to run more than once. Existing trades keep an empty exit time.

alter table public.trades add column if not exists exit_date timestamptz;
