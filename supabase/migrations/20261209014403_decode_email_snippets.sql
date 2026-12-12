create or replace function public.decode_snippet() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.snippet is not null then
    new.snippet := replace(replace(replace(replace(replace(new.snippet, '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&');
  end if;
  return new;
end $$;
revoke execute on function public.decode_snippet() from anon, authenticated, public;
create trigger emails_decode before insert or update on public.emails for each row execute function public.decode_snippet();
create trigger inbox_decode before insert or update on public.inbox_items for each row execute function public.decode_snippet();
