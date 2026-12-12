create table if not exists public.availability_windows (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  note text,
  created_at timestamptz not null default now()
);
create table if not exists public.booking_links (
  id uuid primary key default gen_random_uuid(),
  token text unique not null default encode(gen_random_bytes(9), 'hex'),
  deal_id uuid references public.deals(id) on delete cascade,
  person_id uuid references public.people(id) on delete set null,
  label text,
  duration_min int not null default 30,
  buffer_min int not null default 60,
  min_notice_hours int not null default 24,
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now()
);
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  link_id uuid references public.booking_links(id) on delete set null,
  deal_id uuid references public.deals(id) on delete set null,
  person_id uuid references public.people(id) on delete set null,
  name text not null, email text not null, phone text, address text, notes text,
  starts_at timestamptz not null, ends_at timestamptz not null,
  gcal_event_id text, status text not null default 'booked' check (status in ('booked','canceled')),
  created_at timestamptz not null default now()
);
do $$ declare t text; begin
  foreach t in array array['availability_windows','booking_links','bookings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy team_all on public.%I for all to authenticated using (public.is_team()) with check (public.is_team())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop; end $$;
create index if not exists avail_starts_idx on public.availability_windows(starts_at);
