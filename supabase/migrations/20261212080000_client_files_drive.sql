-- Client uploads now go to Google Drive: Clients / <company> / From client / Photos|Videos|Documents|Design files|Other
alter table public.client_files add column if not exists drive_file_id text, add column if not exists drive_url text, add column if not exists folder text;
alter table public.client_files alter column path drop not null;
