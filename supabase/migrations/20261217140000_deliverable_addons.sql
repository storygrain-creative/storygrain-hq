-- A deliverable can be a paid add-on: HQ bills it through Stripe and the client pays it in their portal.
alter table public.deliverables
  add column if not exists addon_amount numeric,
  add column if not exists addon_invoice_id text,
  add column if not exists addon_item_id text;
-- Meetings can be in person or a Google Meet video call.
alter table public.bookings add column if not exists meet_url text;
