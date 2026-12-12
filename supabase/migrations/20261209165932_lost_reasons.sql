alter table public.deals add column if not exists lost_reason text, add column if not exists lost_note text, add column if not exists lost_at timestamptz;
alter table public.deal_stage_history add column if not exists note text;
create or replace function public.log_stage() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    insert into public.deal_stage_history (deal_id, company_id, from_stage, to_stage, changed_by, note)
    values (new.id, new.company_id, case when tg_op = 'UPDATE' then old.stage end, new.stage, coalesce(public.current_member(), 'Website'),
      case when new.stage = 'Lost' then nullif(concat_ws(': ', new.lost_reason, nullif(new.lost_note, '')), '') end);
  end if;
  return new;
end $$;
