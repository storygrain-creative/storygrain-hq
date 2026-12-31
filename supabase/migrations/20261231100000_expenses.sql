-- Expense filing: receipts and bills that reach hello@ are saved as PDFs in
-- Drive > Business Documents > Expenses > <year>, logged here, and added to that year's "Expenses <year>" sheet.
-- Stripe's fees are filed once a month as a statement. This table is the log and stops anything being filed twice.
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'email',          -- 'email' or 'stripe'
  source_id text not null unique,                 -- Gmail message id, or 'stripe-fees-YYYY-MM'
  spent_on date,
  vendor text,
  amount numeric,
  description text,
  drive_file_id text,
  drive_url text,
  skipped text,                                   -- why an email was looked at but not filed
  created_at timestamptz not null default now()
);
alter table public.expenses enable row level security;
drop policy if exists team_all on public.expenses;
create policy team_all on public.expenses for all to authenticated using (public.is_team()) with check (public.is_team());

-- Every morning at 8:20 Central (14:20 UTC).
select cron.unschedule('expenses') where exists (select 1 from cron.job where jobname = 'expenses');
select cron.schedule('expenses', '20 14 * * *', $$
  select net.http_post(
    url := 'https://trbophwlffilglnqtgua.supabase.co/functions/v1/expenses',
    headers := jsonb_build_object('content-type','application/json','x-cron-token',(select value from public.app_secrets where key='cron_token')),
    body := '{}'::jsonb, timeout_milliseconds := 120000)
$$);
