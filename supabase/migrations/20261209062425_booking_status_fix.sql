alter table public.bookings drop constraint if exists bookings_status_check;
update public.bookings set status = 'cancelled' where status = 'canceled';
alter table public.bookings add constraint bookings_status_check check (status in ('booked','cancelled','removed'));
