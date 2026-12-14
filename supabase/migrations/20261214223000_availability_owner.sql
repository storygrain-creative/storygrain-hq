-- Each availability window belongs to whoever added it (their HQ login email).
-- The booking page only offers times when every teammate who has windows is free.
alter table public.availability_windows add column if not exists owner text default lower(auth.jwt() ->> 'email');
comment on column public.availability_windows.owner is 'HQ login email of the teammate this window is for. Booking only offers times inside a window for every owner.';

-- Eric's windows added by Claude on Dec 14, 2026
update public.availability_windows set owner = 'etwendt@gmail.com' where owner is null and note = 'Eric, drive time built in';
