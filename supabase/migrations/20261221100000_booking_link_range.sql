-- Booking links can be limited to a range of days. Empty means every open day.
alter table public.booking_links add column if not exists range_start date;
alter table public.booking_links add column if not exists range_end date;
