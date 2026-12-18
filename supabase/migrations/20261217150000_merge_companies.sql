-- Merges a duplicate company into the one you keep, in one transaction. Team only.
-- Everything on the duplicate moves over: people, deals, notes, tasks, emails, meetings, deliverables, portal logins and files.
-- The two deals become one: the one further along wins (Signed beats Lead), and the other one's notes, tasks and history move onto it.
-- Blank details on the kept company (domain, address, phone, socials, Drive folder) are filled from the duplicate. Then the duplicate is deleted.
create or replace function public.merge_companies(keep uuid, dup uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  k companies%rowtype;
  d companies%rowtype;
  kdeal deals%rowtype;
  ddeal deals%rowtype;
  win uuid;
  lose uuid;
  stages text[] := array['Lost','Lead','First Meeting','Demo / Proposal','Verbal Yes','Signed','Active Client'];
  kplan client_plans%rowtype;
  dplan client_plans%rowtype;
begin
  if not public.is_team() then raise exception 'Team only'; end if;
  if keep = dup then raise exception 'Pick a different company to merge'; end if;
  select * into k from companies where id = keep;
  select * into d from companies where id = dup;
  if k.id is null or d.id is null then raise exception 'Company not found'; end if;

  -- One deal: the one further along wins.
  select * into kdeal from deals where company_id = keep order by updated_at desc limit 1;
  select * into ddeal from deals where company_id = dup order by updated_at desc limit 1;
  if kdeal.id is not null and ddeal.id is not null then
    if coalesce(array_position(stages, ddeal.stage), 0) > coalesce(array_position(stages, kdeal.stage), 0) then
      win := ddeal.id; lose := kdeal.id;
    else
      win := kdeal.id; lose := ddeal.id;
    end if;
    update deals w set value = coalesce(w.value, l.value), package = case when w.package is null or w.package = 'Undecided' then l.package else w.package end,
      lead_source = coalesce(w.lead_source, l.lead_source)
      from deals l where w.id = win and l.id = lose;
    insert into deal_people (deal_id, person_id) select win, person_id from deal_people where deal_id = lose on conflict do nothing;
    delete from deal_people where deal_id = lose;
    update notes set deal_id = win where deal_id = lose;
    update tasks set deal_id = win where deal_id = lose;
    update booking_links set deal_id = win where deal_id = lose;
    update bookings set deal_id = win where deal_id = lose;
    update trips set deal_id = win where deal_id = lose;
    update deliverables set deal_id = win where deal_id = lose;
    update deal_stage_history set deal_id = win where deal_id = lose;
    delete from deals where id = lose;
  end if;

  -- Client plan: keep the one that's billing; otherwise the kept company's.
  select * into kplan from client_plans where company_id = keep;
  select * into dplan from client_plans where company_id = dup;
  if dplan.company_id is not null then
    if kplan.company_id is null or (kplan.stripe_subscription_id is null and dplan.stripe_subscription_id is not null) then
      delete from client_plans where company_id = keep;
      update client_plans set company_id = keep where company_id = dup;
    else
      delete from client_plans where company_id = dup;
    end if;
  end if;
  update client_reports r set company_id = keep where r.company_id = dup
    and not exists (select 1 from client_reports x where x.company_id = keep and x.month = r.month);
  delete from client_reports where company_id = dup;

  update people set company_id = keep where company_id = dup;
  update deals set company_id = keep where company_id = dup;
  update notes set company_id = keep where company_id = dup;
  update tasks set company_id = keep where company_id = dup;
  update emails set company_id = keep where company_id = dup;
  update booking_links set company_id = keep where company_id = dup;
  update bookings set company_id = keep where company_id = dup;
  update trips set company_id = keep where company_id = dup;
  update deliverables set company_id = keep where company_id = dup;
  update deal_stage_history set company_id = keep where company_id = dup;
  update client_users set company_id = keep where company_id = dup;
  update client_requests set company_id = keep where company_id = dup;
  update client_files set company_id = keep where company_id = dup;
  update shoots set company_id = keep where company_id = dup;

  update companies set
    domain = coalesce(nullif(k.domain, ''), d.domain), location = coalesce(nullif(k.location, ''), d.location),
    description = coalesce(nullif(k.description, ''), d.description), address = coalesce(nullif(k.address, ''), d.address),
    phone = coalesce(nullif(k.phone, ''), d.phone), instagram = coalesce(nullif(k.instagram, ''), d.instagram),
    facebook = coalesce(nullif(k.facebook, ''), d.facebook), tiktok = coalesce(nullif(k.tiktok, ''), d.tiktok),
    linkedin = coalesce(nullif(k.linkedin, ''), d.linkedin), youtube = coalesce(nullif(k.youtube, ''), d.youtube),
    client_group = coalesce(nullif(k.client_group, ''), d.client_group),
    tags = (select array(select distinct unnest(coalesce(k.tags, '{}') || coalesce(d.tags, '{}')))),
    drive_folder_id = coalesce(k.drive_folder_id, d.drive_folder_id), drive_folder_url = coalesce(k.drive_folder_url, d.drive_folder_url),
    content_calendar_id = coalesce(k.content_calendar_id, d.content_calendar_id)
  where id = keep;

  insert into notes (company_id, deal_id, created_by, title, body)
    values (keep, win, coalesce(auth.jwt() ->> 'email', 'HQ'), 'Merged companies', format('Merged "%s" into this company. Its people, deal history, notes, tasks and files are here now.', d.name));
  delete from companies where id = dup;
end;
$$;
revoke all on function public.merge_companies(uuid, uuid) from public, anon;
grant execute on function public.merge_companies(uuid, uuid) to authenticated;
