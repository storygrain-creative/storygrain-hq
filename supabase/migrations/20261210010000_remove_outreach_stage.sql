-- Outreach is no longer a deal stage. Cold outreach lives on the Outreach page and as a tag on the company;
-- a deal starts at Lead (created automatically when someone replies, books or fills out a website form).
-- The six deals that were at Outreach are removed. Their notes and tasks stay on the company.
update public.notes set deal_id = null where deal_id in (select id from public.deals where stage = 'Outreach');
update public.tasks set deal_id = null where deal_id in (select id from public.deals where stage = 'Outreach');
delete from public.deals where stage = 'Outreach';

alter table public.deals drop constraint if exists deals_stage_check;
alter table public.deals add constraint deals_stage_check check (stage in ('Lead','First Meeting','Demo / Proposal','Verbal Yes','Signed','Active Client','Lost'));
