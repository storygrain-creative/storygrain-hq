create table public.places (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  label text not null,
  person text not null check (person in ('Eric','Austin','Both')),
  address text not null,
  lat double precision, lng double precision,
  sort int default 0
);
insert into public.places (key,label,person,address,sort) values
 ('eric_home','Eric''s house','Eric','104 S 3rd St, Council Bluffs, IA 51503',1),
 ('ccc','CCC','Eric','404 S 108th Ave, Omaha, NE 68154',2),
 ('austin_home','Austin''s house','Austin','19111 Schram Rd, Gretna, NE 68028',3);

create table public.geocache (
  address_key text primary key,
  address text not null,
  lat double precision, lng double precision,
  found boolean not null,
  created_at timestamptz default now()
);

create table public.mileage_rates (start_date date primary key, cents numeric(5,1) not null, source text);
insert into public.mileage_rates values
 ('2025-01-01',70,'IRS IR-2024-312'),
 ('2026-01-01',72.5,'IRS Notice 2026-10'),
 ('2026-07-01',76,'IRS Announcement 2026-11');

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  trip_date date not null,
  driver text not null check (driver in ('Eric','Austin')),
  from_label text, from_address text not null,
  to_label text, to_address text not null,
  back_label text, back_address text,
  miles numeric(7,1) not null check (miles >= 0),
  miles_auto boolean default false,
  purpose text not null,
  deal_id uuid references public.deals(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  booking_id uuid references public.bookings(id) on delete set null,
  note text,
  created_at timestamptz default now()
);
create index on public.trips (trip_date);

alter table public.bookings add column if not exists mileage_done boolean not null default false;

create view public.trips_rated with (security_invoker = on) as
select t.*,
  r.cents as rate_cents,
  round(t.miles * r.cents / 100, 2) as deduction
from public.trips t
left join lateral (select cents from public.mileage_rates m where m.start_date <= t.trip_date order by start_date desc limit 1) r on true;

create table public.deliverables (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  deal_id uuid references public.deals(id) on delete set null,
  title text not null,
  kind text not null default 'Reel' check (kind in ('Reel','Short video','Long video','Photo set','Carousel','Story','Graphic','Website','Other')),
  stage text not null default 'Planned' check (stage in ('Planned','Shooting','Editing','Client review','Approved','Posted')),
  owner text check (owner in ('Eric','Austin','Both')),
  shoot_date date, due date, post_date date,
  notes text, client_feedback text, posted_url text, asset_url text,
  client_visible boolean not null default true,
  sort numeric default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index on public.deliverables (company_id, stage);
create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = public as $$ begin new.updated_at = now(); return new; end $$;
create trigger deliverables_touch before update on public.deliverables for each row execute function public.touch_updated_at();

do $$ declare t text; begin
  foreach t in array array['places','geocache','mileage_rates','trips','deliverables'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy team_all on public.%I for all to authenticated using (public.is_team()) with check (public.is_team())', t);
  end loop;
end $$;
