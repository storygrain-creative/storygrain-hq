-- Client portal (client.storygrain.co)
-- Clients never read these tables directly. Every table below is team-only (is_team()).
-- The portal edge function checks who is logged in, finds their company in client_users,
-- and returns only that company's client-safe fields. Notes, emails, deals and outreach are never sent.

alter table public.deliverables
  add column if not exists review_url text,
  add column if not exists qty integer not null default 1,
  add column if not exists client_decision text,
  add column if not exists client_reviewed_at timestamptz;

-- What each client is on: package, price, term and monthly allowances
create table if not exists public.client_plans (
  company_id uuid primary key references public.companies(id) on delete cascade,
  package text not null default 'Starter' check (package in ('Starter', 'Standard', 'Full', 'Custom')),
  monthly_price numeric,
  start_date date,
  min_months integer not null default 3,
  shoot_hours numeric,
  videos_included integer,
  photos_included integer,
  status text not null default 'Active' check (status in ('Active', 'Paused', 'Ending', 'Ended')),
  end_date date,
  is_test boolean not null default false,
  stripe_customer_id text,
  stripe_subscription_id text,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Who can log in to the portal, and for which company
create table if not exists public.client_users (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  person_id uuid references public.people(id) on delete set null,
  email text not null unique check (email = lower(email)),
  name text,
  active boolean not null default true,
  last_link_at timestamptz,
  link_count integer not null default 0,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text
);

-- Questions and add-on requests from the portal
create table if not exists public.client_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null check (kind in ('Question', 'Add-on', 'Change', 'Other')),
  addon text,
  subject text not null,
  body text,
  status text not null default 'Open' check (status in ('Open', 'Done')),
  reply text,
  task_id uuid references public.tasks(id) on delete set null,
  created_by text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);

-- Files clients send us (stored in the private client-files bucket)
create table if not exists public.client_files (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  path text not null unique,
  name text not null,
  size bigint,
  mime text,
  uploaded_by text,
  created_at timestamptz not null default now()
);

-- Shoot days (count toward the plan's shoot hours, show in the client's next two weeks)
create table if not exists public.shoots (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  starts_at timestamptz not null,
  hours numeric not null default 2,
  location text,
  details text,
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Done', 'Cancelled')),
  created_at timestamptz not null default now(),
  created_by text
);

-- Monthly reports clients can read
create table if not exists public.client_reports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  month date not null,
  summary text,
  link text,
  created_at timestamptz not null default now(),
  created_by text,
  unique (company_id, month)
);

do $$
declare t text;
begin
  foreach t in array array['client_plans', 'client_users', 'client_requests', 'client_files', 'shoots', 'client_reports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists team_all on public.%I', t);
    execute format('create policy team_all on public.%I for all using (public.is_team()) with check (public.is_team())', t);
  end loop;
end $$;

create index if not exists client_users_company on public.client_users (company_id);
create index if not exists client_requests_company on public.client_requests (company_id, created_at desc);
create index if not exists client_files_company on public.client_files (company_id, created_at desc);
create index if not exists shoots_company on public.shoots (company_id, starts_at);

-- Private bucket for client uploads. No storage policies: only the portal function (service role) reads or writes it.
insert into storage.buckets (id, name, public, file_size_limit)
values ('client-files', 'client-files', false, 52428800)
on conflict (id) do nothing;
