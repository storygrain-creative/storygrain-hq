-- Clicks on links in outreach emails (the quick-tip video pages), so HQ can show who watched.
-- likely_bot marks clicks that look like a company's email security scanner rather than a person.
create table if not exists public.link_clicks (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid references public.enrollments(id) on delete cascade,
  person_id uuid references public.people(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  url text not null,
  clicked_at timestamptz not null default now(),
  user_agent text,
  likely_bot boolean not null default false
);
create index if not exists link_clicks_company_idx on public.link_clicks (company_id, clicked_at desc);
alter table public.link_clicks enable row level security;
drop policy if exists "team reads clicks" on public.link_clicks;
create policy "team reads clicks" on public.link_clicks for select using (public.is_team());
drop policy if exists "team deletes clicks" on public.link_clicks;
create policy "team deletes clicks" on public.link_clicks for delete using (public.is_team());
