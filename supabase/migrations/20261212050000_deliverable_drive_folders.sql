-- Google Drive folders for deliverable files (Storygrain Clients / company / deliverable)
alter table public.deliverables add column if not exists drive_folder_id text, add column if not exists drive_folder_url text;
alter table public.companies add column if not exists drive_folder_id text;
