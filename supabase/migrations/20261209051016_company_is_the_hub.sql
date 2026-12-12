alter table public.bookings add column if not exists company_id uuid references public.companies(id) on delete set null;

-- Anything linked to a deal or a person inherits that company automatically.
create or replace function public.fill_company_id() returns trigger language plpgsql set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  if new.company_id is null and (j->>'deal_id') is not null then
    select company_id into new.company_id from public.deals where id = (j->>'deal_id')::uuid;
  end if;
  if new.company_id is null and (j->>'person_id') is not null then
    select company_id into new.company_id from public.people where id = (j->>'person_id')::uuid;
  end if;
  return new;
end $$;

drop trigger if exists tasks_fill_company on public.tasks;
create trigger tasks_fill_company before insert or update of deal_id, person_id, company_id on public.tasks for each row execute function public.fill_company_id();
drop trigger if exists notes_fill_company on public.notes;
create trigger notes_fill_company before insert or update of deal_id, company_id on public.notes for each row execute function public.fill_company_id();
drop trigger if exists emails_fill_company on public.emails;
create trigger emails_fill_company before insert or update of person_id, company_id on public.emails for each row execute function public.fill_company_id();
drop trigger if exists trips_fill_company on public.trips;
create trigger trips_fill_company before insert or update of deal_id, company_id on public.trips for each row execute function public.fill_company_id();
drop trigger if exists bookings_fill_company on public.bookings;
create trigger bookings_fill_company before insert or update of deal_id, person_id, company_id on public.bookings for each row execute function public.fill_company_id();

update public.tasks set company_id = d.company_id from public.deals d where tasks.company_id is null and tasks.deal_id = d.id;
update public.tasks set company_id = p.company_id from public.people p where tasks.company_id is null and tasks.person_id = p.id;
update public.emails set company_id = p.company_id from public.people p where emails.company_id is null and emails.person_id = p.id;
update public.trips set company_id = d.company_id from public.deals d where trips.company_id is null and trips.deal_id = d.id;
update public.bookings set company_id = d.company_id from public.deals d where bookings.company_id is null and bookings.deal_id = d.id;
