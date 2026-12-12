alter table public.sequence_steps add column if not exists updated_at timestamptz, add column if not exists updated_by text;
alter table public.sequences add column if not exists updated_at timestamptz, add column if not exists updated_by text;
alter table public.enrollments add column if not exists enrolled_by text default public.current_member();
create or replace function public.stamp_edit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(public.current_member(), 'HQ');
  return new;
end $$;
drop trigger if exists stamp_edit on public.sequence_steps;
create trigger stamp_edit before update on public.sequence_steps for each row
  when (old.subject is distinct from new.subject or old.body is distinct from new.body or old.wait_business_days is distinct from new.wait_business_days)
  execute function public.stamp_edit();
drop trigger if exists stamp_edit on public.sequences;
create trigger stamp_edit before update on public.sequences for each row execute function public.stamp_edit();
