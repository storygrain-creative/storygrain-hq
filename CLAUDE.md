# Storygrain HQ: read this first

You are working on Storygrain HQ, a live app in daily use. It is not a new project and it is not on anyone's computer.
Everything lives in this GitHub repo, the `storygrain-hq` Supabase project and Netlify. Do not search the local disk for it.
Read `README.md` next for the file layout and deploy rules.

## What HQ is

The internal CRM, outreach, booking and client delivery system for Storygrain Creative, a two-person content studio
in the Omaha metro run by Eric and Austin.

- HQ app: https://hq.storygrain.co (`public/`, Storygrain's Netlify)
- Client portal: https://client.storygrain.co (`portal/`, its own Netlify site)
- Preview: GitHub Pages, from `.github/workflows/portal-preview.yml` (portal at the root, HQ at `/hq/`)
- Backend: Supabase project `storygrain-hq` (Postgres with row-level security, Edge Functions in `supabase/functions/`, pg_cron)
- Connector: the `mcp` function, used by Eric through Claude and by Austin through ChatGPT. Bump its version and changelog when you change it.

## Already built (don't rebuild it, extend it)

Companies, people, deals and pipeline stages, tasks, notes, cold outreach sequences sent from the shared Gmail,
Gmail and Calendar sync, a public booking page with shared availability, a calendar feed, a weekday digest, website
form intake, mileage, backups, and a client portal with billing through Stripe, a media library, deliverables,
shoot booking and "View as client".

## Product decisions already made

- The company is the hub. Every task, deal, deliverable, meeting, note, email and client login ties to a company, and the company page shows all of it, including its people. New features connect to the company if they can.
- Availability is one shared schedule. Either person's times narrow it to the overlap. The booking page only offers times both are free, shows all future availability, and works around booked meetings.
- Eric and Austin can both see and edit everything, including each other's sequences. Track who did what rather than restricting it.
- Billing always goes through the client portal, never Stripe checkout links. Subscriptions default to autopay and to bank account over card, with the first month invoiced.
- Contacts are never given generic names like "Team". Find the owner or manager, or use "[Company] Team".
- Keep the calendar feed's alerts and event details as they are. Family members use it to plan childcare.
- It must be very mobile friendly and installable to a phone's home screen.
- Any control that expands or reveals something (Show all, open) also gets its inverse (Show less, close).

## How to work here

- Before every push that touches `public/app.js` or `portal/portal.js`, run `node --experimental-vm-modules --no-warnings scripts/check-modules.js public/app.js portal/portal.js` and click through the changed pages (preview or a simulated browser). Plain `node --check` misses errors like a duplicate name, and one of those took the client portal down on Dec 17, 2026.
- Netlify deploys are limited: every deploy uses plan credits, and running out paused all three Storygrain sites on Dec 18, 2026. storygrain.co deploys on every push to its `main`, so batch site changes too. Only put `[deploy]` in the commit message when a batch of app or portal changes is ready to go live. Database and function changes deploy through the Supabase GitHub integration without it.
- Never change the live database or functions by hand without the same change in this repo (`supabase/migrations/`).
- Prefer connectors (GitHub, Supabase, Netlify) over the browser. Push through GitHub and let Netlify deploy from the repo. Never deploy by hand.
- This repo is public. No secrets, client details or internal business notes go in it.
- Keep scope tight. Two people use this and there are few clients. Don't propose infrastructure (staging copies, frameworks, build steps) unless asked. The app has no build step on purpose.
- Explain things in plain language. Eric isn't a database person and wants short, skimmable updates, not jargon.
- Before starting a big plan, check the commit history and this file so you don't treat finished work as new.
