alter table public.deals drop constraint if exists deals_stage_check;
alter table public.deals add constraint deals_stage_check check (stage in ('Outreach','Lead','First Meeting','Demo / Proposal','Verbal Yes','Signed','Active Client','Lost'));
