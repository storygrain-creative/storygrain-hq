-- socials + tags on companies
alter table public.companies add column if not exists instagram text;
alter table public.companies add column if not exists facebook text;
alter table public.companies add column if not exists tiktok text;
alter table public.companies add column if not exists linkedin text;
alter table public.companies add column if not exists youtube text;
alter table public.companies add column if not exists tags text[] not null default '{}';

-- richer email log
alter table public.emails add column if not exists from_email text;
alter table public.emails add column if not exists to_emails text[];
alter table public.emails add column if not exists source text not null default 'outreach' check (source in ('outreach','gmail'));
create index if not exists emails_person_idx on public.emails(person_id, sent_at desc);
create index if not exists emails_company_idx on public.emails(company_id, sent_at desc);

-- new inbound from unknown senders
create table if not exists public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  gmail_message_id text unique not null,
  gmail_thread_id text,
  from_name text,
  from_email text not null,
  subject text,
  snippet text,
  received_at timestamptz not null,
  status text not null default 'new' check (status in ('new','added','ignored')),
  person_id uuid references public.people(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.inbox_items enable row level security;
drop policy if exists team_all on public.inbox_items;
create policy team_all on public.inbox_items for all to authenticated using (public.is_team()) with check (public.is_team());
grant select, insert, update, delete on public.inbox_items to authenticated;
revoke all on public.inbox_items from anon;

-- emails keep deals current: newer contact bumps last_contacted; a newer sent email counts as a touch
create or replace function public.email_touches_deal() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  cid := coalesce(new.company_id, (select company_id from public.people where id = new.person_id));
  if cid is null then return new; end if;
  update public.deals d set
    times_contacted = d.times_contacted + case when new.direction = 'sent' and (d.last_contacted is null or new.sent_at::date > d.last_contacted) then 1 else 0 end,
    last_contacted = greatest(coalesce(d.last_contacted, new.sent_at::date), new.sent_at::date)
  where d.company_id = cid and d.stage <> 'Lost';
  return new;
end $$;
revoke execute on function public.email_touches_deal() from anon, authenticated, public;
drop trigger if exists emails_touch_deal on public.emails;
create trigger emails_touch_deal after insert on public.emails for each row execute function public.email_touches_deal();

-- per-person contact stats for the app
create or replace view public.person_email_stats with (security_invoker = true) as
  select person_id, count(*) as emails_exchanged, max(sent_at) as last_email_at,
         max(sent_at) filter (where direction = 'received') as last_heard_at
  from public.emails where person_id is not null group by person_id;
grant select on public.person_email_stats to authenticated;
