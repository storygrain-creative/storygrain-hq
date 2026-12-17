# Storygrain HQ

Internal CRM, outreach and delivery app for Storygrain Creative. Live at https://hq.storygrain.co.

## What's where

- `public/` is the app (static files, no build step). Netlify publishes this folder.
  - `index.html`, `app.js`, `styles.css`: the HQ app
  - `book.html`: the public booking page (`/meet/*` routes to it via `_redirects`)
  - `sw.js`: offline shell. Bump `CACHE` when shipping app changes.
- `supabase/functions/` holds the Supabase Edge Functions (deployed to the `storygrain-hq` Supabase project):
  - `mcp`: the HQ connector for Claude and ChatGPT
  - `outreach-run`: sends sequences, syncs Gmail and Calendar, sends reminders (pg_cron, every 5 min)
  - `booking`: public booking API
  - `digest`: weekday 7am email to hello@
  - `intake`: storygrain.co form submissions into HQ
  - `portal`: client portal API (client.storygrain.co); `drive`: client Drive folders; `stripe-webhook`: billing events
  - `content-calendar`: each client's Google Calendar of post dates (pg_cron, every 15 min, plus right after HQ edits)
  - `enrich`, `miles`, `calendar-feed`, `gmail-connect`, `backup`

## Secrets

None live in this repo. The app uses Supabase's publishable key, which is meant to be public.
Data is protected by row-level security: every table requires a signed-in user whose email is in `team_members`.
Server keys (service role, Google client) are Supabase function settings. Tokens live in the `app_secrets` table, which has no public access.

## Deploying

- App: Netlify deploys `public/` only when the latest commit message on `main` includes `[deploy]`. Other pushes skip the build, so small changes can wait for a bigger release.
- Preview: every push to `main` that touches `portal/` or `public/` updates the GitHub Pages preview (portal at https://storygrain-creative.github.io/storygrain-hq/, HQ at /hq/). No Netlify deploy used.
- Client portal: `portal/` is the client.storygrain.co Netlify site (base directory `portal`).
- Database and functions: push to `main`; the Supabase GitHub integration applies new files in `supabase/migrations/` and deploys the functions listed in `supabase/config.toml` (all with JWT verification off).
- Never change the live database or functions by hand without putting the same change in this repo. `supabase/migrations/` mirrors the live migration history exactly (from Dec 9 on; the original tables predate it).

Recovered into Git on Dec 9, 2026 from the live Netlify deploy and the deployed Supabase functions. Functions and migrations re-checked against live and connected to Supabase on Dec 11, 2026.
