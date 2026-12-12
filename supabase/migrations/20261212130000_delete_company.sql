-- Deletes a company and everything that belongs only to it, in one transaction.
-- Mileage is kept but unlinked. Logged emails are removed here (they stay in Gmail). Team only.
create or replace function public.delete_company(cid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  pids uuid[];
  dids uuid[];
begin
  if not public.is_team() then
    raise exception 'Team only';
  end if;
  select coalesce(array_agg(id), '{}') into pids from people where company_id = cid;
  select coalesce(array_agg(id), '{}') into dids from deals where company_id = cid;

  update trips set company_id = null, deal_id = null, booking_id = null
    where company_id = cid or deal_id = any(dids)
       or booking_id in (select id from bookings where company_id = cid or deal_id = any(dids));
  update inbox_items set person_id = null where person_id = any(pids);
  delete from emails where company_id = cid or person_id = any(pids);

  delete from bookings where company_id = cid or deal_id = any(dids) or person_id = any(pids);
  delete from booking_links where company_id = cid or deal_id = any(dids) or person_id = any(pids);
  delete from client_users where company_id = cid or person_id = any(pids);
  delete from client_requests where company_id = cid;
  delete from deliverables where company_id = cid or deal_id = any(dids);
  delete from deal_stage_history where company_id = cid or deal_id = any(dids);
  delete from deals where id = any(dids);
  delete from people where id = any(pids);
  delete from companies where id = cid;
end;
$$;
revoke all on function public.delete_company(uuid) from public, anon;
grant execute on function public.delete_company(uuid) to authenticated;
