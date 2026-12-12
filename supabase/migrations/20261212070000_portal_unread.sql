-- Unread badges in the client portal: what changed for the client since they last looked.
alter table public.deliverables add column if not exists client_updated_at timestamptz not null default now();
alter table public.client_requests add column if not exists replied_at timestamptz;
alter table public.client_users add column if not exists requests_seen_at timestamptz not null default now(),
  add column if not exists content_seen_at timestamptz not null default now();

-- Bump client_updated_at only for changes the client would notice, and not for their own approvals or feedback.
create or replace function public.deliverable_client_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.client_reviewed_at is distinct from old.client_reviewed_at then return new; end if;
  if (new.stage, new.title, new.post_date, new.due, new.posted_url, new.drive_folder_url, new.review_url, new.client_visible)
     is distinct from (old.stage, old.title, old.post_date, old.due, old.posted_url, old.drive_folder_url, old.review_url, old.client_visible) then
    new.client_updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists deliverable_client_touch on public.deliverables;
create trigger deliverable_client_touch before update on public.deliverables for each row execute function public.deliverable_client_touch();

create or replace function public.request_reply_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.reply is not null and new.reply <> '' and new.reply is distinct from old.reply then new.replied_at := now(); end if;
  return new;
end $$;
drop trigger if exists request_reply_touch on public.client_requests;
create trigger request_reply_touch before update on public.client_requests for each row execute function public.request_reply_touch();
