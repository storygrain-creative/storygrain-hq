-- Health pass (Dec 17, 2026), from Supabase's security and performance report.
-- 1. gmail_status was an unused view that bypassed row-level security. Nothing reads it, so it goes.
drop view if exists public.gmail_status;

-- 2. Trigger-only functions shouldn't be callable from the API. Triggers still run them.
revoke execute on function public.close_revisions_on_review() from public, anon, authenticated;
revoke execute on function public.log_stage() from public, anon, authenticated;
revoke execute on function public.stamp_edit() from public, anon, authenticated;

-- 3. Indexes on the columns HQ looks things up by (company pages, tasks, meetings, mileage).
create index if not exists booking_links_company_id_idx on public.booking_links (company_id);
create index if not exists booking_links_deal_id_idx on public.booking_links (deal_id);
create index if not exists booking_links_person_id_idx on public.booking_links (person_id);
create index if not exists bookings_company_id_idx on public.bookings (company_id);
create index if not exists bookings_deal_id_idx on public.bookings (deal_id);
create index if not exists bookings_link_id_idx on public.bookings (link_id);
create index if not exists bookings_person_id_idx on public.bookings (person_id);
create index if not exists bookings_shoot_id_idx on public.bookings (shoot_id);
create index if not exists client_requests_task_id_idx on public.client_requests (task_id);
create index if not exists client_users_person_id_idx on public.client_users (person_id);
create index if not exists deal_people_person_id_idx on public.deal_people (person_id);
create index if not exists deal_stage_history_company_id_idx on public.deal_stage_history (company_id);
create index if not exists deliverables_deal_id_idx on public.deliverables (deal_id);
create index if not exists emails_enrollment_id_idx on public.emails (enrollment_id);
create index if not exists inbox_items_person_id_idx on public.inbox_items (person_id);
create index if not exists notes_person_id_idx on public.notes (person_id);
create index if not exists tasks_company_id_idx on public.tasks (company_id);
create index if not exists tasks_deal_id_idx on public.tasks (deal_id);
create index if not exists tasks_person_id_idx on public.tasks (person_id);
create index if not exists trips_booking_id_idx on public.trips (booking_id);
create index if not exists trips_company_id_idx on public.trips (company_id);
create index if not exists trips_deal_id_idx on public.trips (deal_id);
