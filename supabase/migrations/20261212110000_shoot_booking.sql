-- Shoot booking links: same open times and calendar as meetings, but for a client's shoot day.
alter table public.booking_links add column if not exists kind text not null default 'meeting' check (kind in ('meeting', 'shoot')),
  add column if not exists company_id uuid references public.companies(id) on delete cascade,
  add column if not exists show_in_portal boolean not null default false;
alter table public.bookings add column if not exists kind text not null default 'meeting', add column if not exists shoot_id uuid references public.shoots(id) on delete set null;
alter table public.shoots add column if not exists booking_id uuid;
