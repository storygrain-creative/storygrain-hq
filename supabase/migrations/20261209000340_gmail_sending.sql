create extension if not exists pg_net;
create extension if not exists pg_cron;

-- private key/value store, readable only by the service role (no RLS policies)
create table if not exists public.app_secrets (key text primary key, value text not null, updated_at timestamptz not null default now());
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
insert into public.app_secrets(key, value) values ('cron_token', encode(gen_random_bytes(24), 'hex')) on conflict (key) do nothing;

alter table public.sequences add column if not exists wait_unit text not null default 'business_days' check (wait_unit in ('business_days','minutes'));
alter table public.sequences add column if not exists respect_window boolean not null default true;
alter table public.sequences add column if not exists from_name text;

alter table public.enrollments add column if not exists gmail_thread_id text;
alter table public.enrollments add column if not exists first_message_id text;
alter table public.enrollments add column if not exists last_error text;

update public.sequences set from_name = 'Eric Wendt' where sender = 'Eric' and from_name is null;
update public.sequences set from_name = 'Austin Asay' where sender = 'Austin' and from_name is null;

-- status row the app can read to show whether Gmail is connected
create or replace view public.gmail_status with (security_invoker = false) as
  select exists(select 1 from public.app_secrets where key = 'gmail_refresh_token') as connected,
         (select value from public.app_secrets where key = 'gmail_email') as email;
revoke all on public.gmail_status from anon;
grant select on public.gmail_status to authenticated;
