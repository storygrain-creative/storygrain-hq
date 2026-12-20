-- When a client first watched (or skipped) the portal tour video, so it only pops up once per person.
alter table public.client_users add column if not exists tour_seen_at timestamptz;
