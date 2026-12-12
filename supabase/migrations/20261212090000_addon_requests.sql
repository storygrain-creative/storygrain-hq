-- Add-on requests: accept (optionally add to the board and bill), decline, or the client cancels.
alter table public.client_requests drop constraint if exists client_requests_status_check;
alter table public.client_requests add constraint client_requests_status_check check (status in ('Open', 'Done', 'Declined', 'Canceled'));
alter table public.client_requests add column if not exists stripe_item_id text, add column if not exists stripe_invoice_id text, add column if not exists billed_amount numeric;

-- Only revision requests close when their deliverable goes back to review.
create or replace function public.close_revisions_on_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stage = 'Client review' and old.stage is distinct from 'Client review' then
    update public.tasks set done = true
      where id in (select task_id from public.client_requests where deliverable_id = new.id and kind = 'Revision' and status = 'Open' and task_id is not null);
    update public.client_requests
      set status = 'Done', done_at = now(), reply = coalesce(nullif(reply, ''), 'Updated and ready for another look.')
      where deliverable_id = new.id and kind = 'Revision' and status = 'Open';
  end if;
  return new;
end $$;
