-- Two logins: hello@ is Austin, etwendt@gmail.com is Eric.
create table if not exists public.team_members (email text primary key, name text not null);
insert into public.team_members values ('hello@storygrain.co','Austin'),('etwendt@gmail.com','Eric') on conflict (email) do update set name = excluded.name;
alter table public.team_members enable row level security;

create or replace function public.is_team() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_members where email = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
create or replace function public.current_member() returns text language sql stable security definer set search_path = '' as $$
  select name from public.team_members where email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;
create policy team_read on public.team_members for select to authenticated using (public.is_team());

-- Who did it
do $$ declare t text; begin
  foreach t in array array['notes','tasks','deals','companies','people','deliverables','trips'] loop
    execute format('alter table public.%I add column if not exists created_by text default public.current_member()', t);
  end loop;
end $$;

-- Deal stage history
create table if not exists public.deal_stage_history (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.deals(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  from_stage text, to_stage text not null,
  changed_at timestamptz not null default now(),
  changed_by text default public.current_member()
);
create index if not exists dsh_deal on public.deal_stage_history (deal_id, changed_at);
alter table public.deal_stage_history enable row level security;
create policy team_all on public.deal_stage_history for all to authenticated using (public.is_team()) with check (public.is_team());

create or replace function public.log_stage() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    insert into public.deal_stage_history (deal_id, company_id, from_stage, to_stage, changed_by)
    values (new.id, new.company_id, case when tg_op = 'UPDATE' then old.stage end, new.stage, coalesce(public.current_member(), 'HQ'));
  end if;
  return new;
end $$;
drop trigger if exists deals_stage_log on public.deals;
create trigger deals_stage_log after insert or update of stage on public.deals for each row execute function public.log_stage();
insert into public.deal_stage_history (deal_id, company_id, from_stage, to_stage, changed_at, changed_by)
select d.id, d.company_id, null, d.stage, coalesce(d.created_at, now()), 'Imported'
from public.deals d where not exists (select 1 from public.deal_stage_history h where h.deal_id = d.id);

-- Bookings: manage links, reminders, outside calendar meetings
alter table public.bookings add column if not exists manage_token text not null default encode(gen_random_bytes(12), 'hex');
alter table public.bookings add column if not exists reminder_sent_at timestamptz;
alter table public.bookings add column if not exists source text not null default 'hq';
alter table public.bookings add column if not exists title text;
create unique index if not exists bookings_manage_token on public.bookings (manage_token);
create unique index if not exists bookings_gcal_event on public.bookings (gcal_event_id) where gcal_event_id is not null;

-- System health the app can read (Gmail connection, last backup)
create table if not exists public.system_status (key text primary key, ok boolean not null default true, detail text, updated_at timestamptz not null default now());
alter table public.system_status enable row level security;
create policy team_read on public.system_status for select to authenticated using (public.is_team());

-- Private backup storage
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
