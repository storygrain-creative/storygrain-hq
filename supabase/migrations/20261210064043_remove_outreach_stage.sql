update public.notes set deal_id = null where deal_id in (select id from public.deals where stage = 'Outreach');
update public.tasks set deal_id = null where deal_id in (select id from public.deals where stage = 'Outreach');
delete from public.deals where stage = 'Outreach';
alter table public.deals drop constraint if exists deals_stage_check;
alter table public.deals add constraint deals_stage_check check (stage in ('Lead','First Meeting','Demo / Proposal','Verbal Yes','Signed','Active Client','Lost'));
