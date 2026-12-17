-- Each client gets a Google Calendar of its post dates (made by the content-calendar function).
alter table public.companies add column if not exists content_calendar_id text;

-- Keep the calendars in step every 15 minutes (HQ also syncs right after a deliverable changes).
select cron.unschedule('content-calendar') where exists (select 1 from cron.job where jobname = 'content-calendar');
select cron.schedule('content-calendar', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://trbophwlffilglnqtgua.supabase.co/functions/v1/content-calendar',
    headers := jsonb_build_object('content-type','application/json','x-cron-token',(select value from public.app_secrets where key='cron_token')),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
$$);
