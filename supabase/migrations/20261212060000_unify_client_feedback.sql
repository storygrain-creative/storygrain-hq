-- One place for everything a client asks: questions, add-ons, plan changes and revision requests on deliverables.
alter table public.client_requests add column if not exists deliverable_id uuid references public.deliverables(id) on delete set null;
alter table public.client_requests drop constraint if exists client_requests_kind_check;
alter table public.client_requests add constraint client_requests_kind_check check (kind in ('Question', 'Add-on', 'Change', 'Revision', 'Other'));
create index if not exists client_requests_deliverable on public.client_requests (deliverable_id);

-- When a deliverable goes back to Client review, its open revision request is handled: close it and its task.
create or replace function public.close_revisions_on_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stage = 'Client review' and old.stage is distinct from 'Client review' then
    update public.tasks set done = true
      where id in (select task_id from public.client_requests where deliverable_id = new.id and status = 'Open' and task_id is not null);
    update public.client_requests
      set status = 'Done', done_at = now(), reply = coalesce(nullif(reply, ''), 'Updated and ready for another look.')
      where deliverable_id = new.id and status = 'Open';
  end if;
  return new;
end $$;
drop trigger if exists close_revisions_on_review on public.deliverables;
create trigger close_revisions_on_review after update of stage on public.deliverables
  for each row execute function public.close_revisions_on_review();
