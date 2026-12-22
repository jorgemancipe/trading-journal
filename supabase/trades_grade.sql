-- EdgeLog: trade grade (A+, A, B, C, D) for trade reviews.
-- Run once in each Supabase project (SQL Editor → New query → Run).
alter table public.trades add column if not exists grade text;
