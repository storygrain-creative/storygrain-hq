// Public booking API for Storygrain meeting links.
// GET  ?t=link            -> open slots for a booking link
// GET  ?m=manage          -> a booked meeting (plus open slots, for rescheduling)
// POST {t, start, ...}    -> book it
// POST {m, action:'cancel', reason?}          -> cancel it
// POST {m, action:'reschedule', start}        -> move it
// POST {staff, id, action:'update'|'cancel'|'delete', ...}  -> the team, signed in to HQ
import { createClient } from "npm:@supabase/supabase-js@2";

const TEAM = "hello@storygrain.co";
const TZ = "America/Chicago";
const SITE = "https://hq.storygrain.co";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "GET,POST,OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
const todayCT = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const manageUrl = (m: string) => `${SITE}/meet/m/${m}`;

async function token() {
  const { data } = await admin.from("app_secrets").select("value").eq("key", "gmail_refresh_token").maybeSingle();
  if (!data) throw new Error("Google not connected");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: data.value, grant_type: "refresh_token" }) }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed");
  return r.access_token as string;
}
async function cal(tok: string, path: string, body?: unknown, method = "POST") {
  const r = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, { method, headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 204 || r.status === 410 || (method === "DELETE" && r.status === 404)) return {};
  const j = await r.json(); if (!r.ok) throw new Error("Calendar: " + JSON.stringify(j.error || j)); return j;
}

async function loadLink(t: string | null, ignoreExpiry = false) {
  if (!t) return null;
  const { data } = await admin.from("booking_links").select("*, deals(id,name,stage,company_id,companies(name)), people(id,name,email)").eq("token", t).maybeSingle();
  if (!data || (!ignoreExpiry && new Date(data.expires_at) < new Date())) return null;
  // shoot links belong to a company directly (clients may have no open deal)
  data.coId = data.company_id || data.deals?.company_id || null;
  if (data.coId && !data.deals?.companies?.name) { const { data: co } = await admin.from("companies").select("name").eq("id", data.coId).maybeSingle(); data.coName = co?.name || null; } else data.coName = data.deals?.companies?.name || null;
  return data;
}
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn|me|mac|protonmail|proton|comcast|cox)\./i;
const keyName = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
async function adoptLead(name: string, email: string, business: string, b: any) {
  const domain = !FREE_MAIL.test(email) ? email.split("@")[1] || "" : "";
  const { data: all } = await admin.from("companies").select("id,name,domain,address");
  let co = (all || []).find((c: any) => (domain && (c.domain || "").toLowerCase().replace(/^www\./, "") === domain) || (business && keyName(c.name) === keyName(business)));
  if (!co) {
    const { data } = await admin.from("companies").insert({ name: business || name, domain: domain || null, address: b.address || null, created_by: "Booking page" }).select("id").single();
    co = data;
  }
  const { data: ex } = await admin.from("deals").select("id,stage").eq("company_id", co.id).neq("stage", "Lost").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (ex) return { companyId: co.id as string, dealId: ex.id as string, stage: ex.stage as string };
  const { data: deal } = await admin.from("deals").insert({ name: business || name, company_id: co.id, stage: "Lead", package: "Undecided", times_contacted: 0, last_contacted: todayCT(), created_by: "Booking page" }).select("id,stage").single();
  return { companyId: co.id as string, dealId: deal!.id as string, stage: "Lead" };
}

async function loadBooking(m: string | null) {
  if (!m) return null;
  const { data } = await admin.from("bookings").select("*, deals(id,name,stage,company_id,companies(name)), booking_links(*)").eq("manage_token", m).maybeSingle();
  return data;
}

// A link can be limited to a range of days (Central time), e.g. the first two weeks of a month.
const ymdCT = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
const inRange = (link: any, ms: number) => { const d = ymdCT(ms); return (!link.range_start || d >= link.range_start) && (!link.range_end || d <= link.range_end); };

async function openSlots(link: any, tok: string, ignore?: { start: number; end: number }) {
  const now = Date.now();
  const from = new Date(now + link.min_notice_hours * 3600e3);
  // Show every availability window that's still ahead, however far out.
  const { data: wins } = await admin.from("availability_windows").select("*").gt("ends_at", from.toISOString()).order("starts_at");
  if (!wins?.length) return [];
  const to = new Date(Math.max(...wins.map((w: any) => new Date(w.ends_at).getTime())));
  // Google's free/busy lookup is asked in 30-day pieces so long ranges don't get refused.
  const fbBusy: any[] = [];
  for (let a = from.getTime(); a < to.getTime(); a += 30 * 864e5) {
    const b = Math.min(a + 30 * 864e5, to.getTime());
    const fb = await cal(tok, "freeBusy", { timeMin: new Date(a).toISOString(), timeMax: new Date(b).toISOString(), timeZone: TZ, items: [{ id: "primary" }] });
    fbBusy.push(...(fb.calendars?.primary?.busy || []));
  }
  const buf = link.buffer_min * 60e3, dur = link.duration_min * 60e3;
  const busy = fbBusy
    .map((b: any) => [new Date(b.start).getTime(), new Date(b.end).getTime()])
    .filter(([a, b]: number[]) => !(ignore && a === ignore.start && b === ignore.end)) // the meeting being moved
    .map(([a, b]: number[]) => [a - buf, b + buf]);
  // availability_windows is one shared schedule of times both of us are free (merged when set).
  const slots = new Set<string>();
  for (const w of wins) {
    let s = Math.max(new Date(w.starts_at).getTime(), from.getTime());
    s = Math.ceil(s / (30 * 60e3)) * 30 * 60e3;
    for (; s + dur <= new Date(w.ends_at).getTime(); s += 30 * 60e3) {
      if (s > to.getTime()) break;
      if (busy.some(([a, b]: number[]) => s < b && s + dur > a)) continue;
      if (!inRange(link, s)) continue; // the link's own first and last day, if it has them
      slots.add(new Date(s).toISOString());
    }
  }
  return [...slots].sort();
}

const fmt = (d: Date) => d.toLocaleString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
const description = (name: string, notes: string | null, m: string, shoot = false, hours = 0) =>
  `${shoot ? `Storygrain shoot day (${hours} hours) with Eric Wendt & Austin Asay.` : "Meeting with Storygrain Creative (Eric Wendt & Austin Asay)."}\n\n${notes ? "Notes from " + name + ": " + notes + "\n\n" : ""}Need to reschedule or cancel? ${manageUrl(m)}\n\nQuestions? Reply to this invite or email ${TEAM}.`;

async function teamMember(req: Request) {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const { data } = await admin.auth.getUser(tok);
  const email = (data?.user?.email || "").toLowerCase();
  if (!email) return null;
  const { data: m } = await admin.from("team_members").select("name").eq("email", email).maybeSingle();
  return (m?.name as string) || null;
}

async function dealNote(bk: any, title: string, body: string, patch: Record<string, unknown> = {}, by?: string) {
  const company = bk.deals?.company_id || bk.company_id;
  if (!bk.deal_id && !company) return;
  await admin.from("notes").insert({ deal_id: bk.deal_id, company_id: company, person_id: bk.person_id, title, body, ...(by ? { created_by: by } : { created_by: bk.name || "Client" }) });
  if (bk.deal_id && Object.keys(patch).length) await admin.from("deals").update(patch).eq("id", bk.deal_id);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const url = new URL(req.url);
    if (req.method === "GET") {
      const m = url.searchParams.get("m");
      if (m) {
        const bk = await loadBooking(m);
        if (!bk) return json({ error: "We couldn't find that meeting. Email hello@storygrain.co and we'll sort it out." }, 404);
        const out: any = { company: bk.deals?.companies?.name || null, name: bk.name, email: bk.email, starts_at: bk.starts_at, when: fmt(new Date(bk.starts_at)), address: bk.address, meet_url: bk.meet_url || null, status: bk.status, duration: bk.booking_links?.duration_min || 30, kind: bk.kind || "meeting", tz: TZ };
        if (bk.status === "booked" && new Date(bk.starts_at) > new Date() && bk.booking_links) {
          out.slots = await openSlots(bk.booking_links, await token(), { start: new Date(bk.starts_at).getTime(), end: new Date(bk.ends_at).getTime() });
        }
        return json(out);
      }
      const link = await loadLink(url.searchParams.get("t"));
      if (!link) return json({ error: "This booking link has expired. Reply to our email and we'll send a new one." }, 404);
      const slots = await openSlots(link, await token());
      return json({ company: link.coName, name: link.people?.name || null, email: link.people?.email || null, duration: link.duration_min, kind: link.kind, slots, tz: TZ });
    }

    const b = await req.json();

    // The team editing a meeting from HQ
    if (b.staff) {
      const who = await teamMember(req);
      if (!who) return json({ error: "Sign in to HQ first." }, 401);
      // A shoot added by hand in HQ: put it on the Storygrain calendar so booking links skip that time.
      if (b.action === "shoot_event") {
        const { data: sh } = await admin.from("shoots").select("*, companies(name)").eq("id", b.shoot_id).maybeSingle();
        if (!sh) return json({ error: "That shoot is gone." }, 404);
        const tok = await token();
        const { data: link } = sh.booking_id ? await admin.from("bookings").select("id,gcal_event_id").eq("id", sh.booking_id).maybeSingle() : { data: null };
        const start = new Date(sh.starts_at), end = new Date(start.getTime() + Number(sh.hours) * 3600e3);
        if (sh.status === "Cancelled") {
          if (link?.gcal_event_id) await cal(tok, `calendars/primary/events/${link.gcal_event_id}`, undefined, "DELETE");
          if (link) await admin.from("bookings").update({ status: "cancelled" }).eq("id", link.id);
          return json({ ok: true });
        }
        const body = { summary: `Storygrain shoot: ${sh.companies?.name || ""}`, location: sh.location || undefined, description: sh.details || "", start: { dateTime: start.toISOString(), timeZone: TZ }, end: { dateTime: end.toISOString(), timeZone: TZ } };
        if (link?.gcal_event_id) {
          await cal(tok, `calendars/primary/events/${link.gcal_event_id}`, body, "PATCH");
          await admin.from("bookings").update({ starts_at: start.toISOString(), ends_at: end.toISOString(), address: sh.location }).eq("id", link.id);
        } else {
          const ev = await cal(tok, "calendars/primary/events", body);
          const m = Array.from(crypto.getRandomValues(new Uint8Array(12))).map((x) => x.toString(16).padStart(2, "0")).join("");
          const { data: bkRow } = await admin.from("bookings").insert({ company_id: sh.company_id, name: who, email: TEAM, address: sh.location, notes: sh.details, starts_at: start.toISOString(), ends_at: end.toISOString(), gcal_event_id: ev.id, manage_token: m, source: "hq", kind: "shoot", shoot_id: sh.id, title: body.summary }).select("id").single();
          await admin.from("shoots").update({ booking_id: bkRow?.id || null }).eq("id", sh.id);
        }
        return json({ ok: true });
      }
      const { data: bk } = await admin.from("bookings").select("*, deals(id,name,stage,company_id,companies(name))").eq("id", b.id).maybeSingle();
      if (!bk) return json({ error: "That meeting is already gone." }, 404);
      const future = bk.status === "booked" && new Date(bk.ends_at) > new Date();
      const notify = b.notify === false ? "none" : "all";
      if (b.action === "update") {
        if (bk.source === "calendar") return json({ error: "This one came from Google Calendar. Change it there and HQ follows." }, 400);
        const start = b.start ? new Date(b.start) : new Date(bk.starts_at);
        const mins = Number(b.minutes) || Math.round((new Date(bk.ends_at).getTime() - new Date(bk.starts_at).getTime()) / 60e3);
        const end = new Date(start.getTime() + mins * 60e3);
        const address = b.address === undefined ? bk.address : (String(b.address).trim() || null);
        const moved = start.getTime() !== new Date(bk.starts_at).getTime() || end.getTime() !== new Date(bk.ends_at).getTime();
        if (bk.gcal_event_id && bk.status === "booked") {
          await cal(await token(), `calendars/primary/events/${bk.gcal_event_id}?sendUpdates=${notify}`, { start: { dateTime: start.toISOString(), timeZone: TZ }, end: { dateTime: end.toISOString(), timeZone: TZ }, location: address || "" }, "PATCH");
        }
        const patch: any = { starts_at: start.toISOString(), ends_at: end.toISOString(), address };
        if (moved) Object.assign(patch, { reminder_sent_at: null, mileage_done: false });
        await admin.from("bookings").update(patch).eq("id", bk.id);
        if (moved) await dealNote(bk, `Meeting moved to ${fmt(start)}`, `${who} moved the meeting with ${bk.name} from ${fmt(new Date(bk.starts_at))} to **${fmt(start)}** Central.`, { next_step: `Meeting ${fmt(start)}${address ? " at " + address : ""}` }, who);
        return json({ ok: true, when: fmt(start) });
      }
      if (b.action === "cancel" || b.action === "delete") {
        if (bk.source === "calendar") {
          // Leave their calendar alone; just stop showing it in HQ (sync won't bring it back).
          await admin.from("bookings").update({ status: "removed" }).eq("id", bk.id);
          return json({ ok: true });
        }
        if (future && bk.gcal_event_id) await cal(await token(), `calendars/primary/events/${bk.gcal_event_id}?sendUpdates=${notify}`, undefined, "DELETE");
        if (b.action === "delete") await admin.from("bookings").delete().eq("id", bk.id);
        else await admin.from("bookings").update({ status: "cancelled" }).eq("id", bk.id);
        if (future) {
          const reason = String(b.reason || "").trim();
          await dealNote(bk, `Meeting cancelled by ${who}`, `${who} cancelled the ${fmt(new Date(bk.starts_at))} meeting with ${bk.name}.${notify === "all" ? " Google emailed them the cancellation." : " They were not notified."}${reason ? "\n\n**Why:** " + reason : ""}`, {}, who);
        }
        return json({ ok: true });
      }
      return json({ error: "Unknown action" }, 400);
    }

    // Manage an existing meeting
    if (b.m) {
      const bk = await loadBooking(b.m);
      if (!bk) return json({ error: "We couldn't find that meeting." }, 404);
      if (bk.status !== "booked") return json({ error: "This meeting was already cancelled." }, 409);
      const tok = await token();
      if (b.action === "cancel") {
        if (bk.gcal_event_id) await cal(tok, `calendars/primary/events/${bk.gcal_event_id}?sendUpdates=all`, undefined, "DELETE");
        await admin.from("bookings").update({ status: "cancelled" }).eq("id", bk.id);
        if (bk.shoot_id) await admin.from("shoots").update({ status: "Cancelled" }).eq("id", bk.shoot_id);
        const reason = String(b.reason || "").trim();
        await dealNote(bk, `Meeting cancelled by ${bk.name}`, `They cancelled the ${fmt(new Date(bk.starts_at))} meeting using their link.${reason ? "\n\n**Reason:** " + reason : ""}`,
          { next_step: `They cancelled the ${fmt(new Date(bk.starts_at))} meeting. Follow up to rebook.` });
        return json({ ok: true });
      }
      if (b.action === "reschedule") {
        const link = bk.booking_links;
        if (!link) return json({ error: "Email hello@storygrain.co to move this meeting." }, 400);
        const slots = await openSlots(link, tok, { start: new Date(bk.starts_at).getTime(), end: new Date(bk.ends_at).getTime() });
        if (!slots.includes(b.start)) return json({ error: "That time was just taken. Pick another one." }, 409);
        const start = new Date(b.start), end = new Date(start.getTime() + link.duration_min * 60e3);
        if (bk.gcal_event_id) await cal(tok, `calendars/primary/events/${bk.gcal_event_id}?sendUpdates=all`, { start: { dateTime: start.toISOString(), timeZone: TZ }, end: { dateTime: end.toISOString(), timeZone: TZ } }, "PATCH");
        await admin.from("bookings").update({ starts_at: start.toISOString(), ends_at: end.toISOString(), reminder_sent_at: null, mileage_done: false }).eq("id", bk.id);
        if (bk.shoot_id) await admin.from("shoots").update({ starts_at: start.toISOString() }).eq("id", bk.shoot_id);
        await dealNote(bk, `Meeting moved to ${fmt(start)}`, `${bk.name} moved the meeting from ${fmt(new Date(bk.starts_at))} to **${fmt(start)}** Central.`,
          { next_step: `Meeting ${fmt(start)}${bk.address ? " at " + bk.address : ""}` });
        return json({ ok: true, when: fmt(start) });
      }
      return json({ error: "Unknown action" }, 400);
    }

    // New booking
    const link = await loadLink(b.t);
    if (!link) return json({ error: "This booking link has expired." }, 404);
    const name = String(b.name || "").trim(), email = String(b.email || "").trim().toLowerCase();
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Add your name and a valid email." }, 400);
    const tok = await token();
    const slots = await openSlots(link, tok);
    if (!slots.includes(b.start)) return json({ error: "That time was just taken. Pick another one." }, 409);
    const start = new Date(b.start), end = new Date(start.getTime() + link.duration_min * 60e3);
    const company = link.coName || b.company || name;
    const shoot = link.kind === "shoot", hours = link.duration_min / 60;
    const video = !shoot && b.format === "video";
    if (!video && !String(b.address || "").trim()) return json({ error: "Add where we should meet." }, 400);
    if (video) b.address = null;
    const m = Array.from(crypto.getRandomValues(new Uint8Array(12))).map((x) => x.toString(16).padStart(2, "0")).join("");
    // A video call gets a Google Meet link on the invite.
    const ev = await cal(tok, `calendars/primary/events?sendUpdates=all${video ? "&conferenceDataVersion=1" : ""}`, {
      ...(video ? { conferenceData: { createRequest: { requestId: m, conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
      summary: shoot ? `Storygrain shoot: ${company}` : `Storygrain + ${company}${video ? " (video call)" : ""}`,
      location: b.address || undefined,
      description: description(name, b.notes || null, m, shoot, hours),
      start: { dateTime: start.toISOString(), timeZone: TZ }, end: { dateTime: end.toISOString(), timeZone: TZ },
      attendees: [{ email, displayName: name }],
      reminders: { useDefault: true },
    });
    // A general link from the Schedule page: whoever books lands in HQ as a company, contact and deal.
    if (!link.deal_id && !link.coId && link.kind !== "shoot") {
      const lead = await adoptLead(name, email, String(b.company || "").trim(), b);
      link.coId = lead.companyId; link.deal_id = lead.dealId; link.deals = { company_id: lead.companyId, stage: lead.stage };
      await admin.from("booking_links").update({ deal_id: lead.dealId }).eq("id", link.id);
    }
    let personId = link.person_id;
    if (!personId && link.coId) {
      const { data: p } = await admin.from("people").select("id").eq("email", email).maybeSingle();
      personId = p?.id || (await admin.from("people").insert({ name, email, phone: b.phone || null, company_id: link.coId, created_by: "Booking page" }).select("id").single()).data?.id;
      if (personId && link.deal_id) await admin.from("deal_people").upsert({ deal_id: link.deal_id, person_id: personId }, { onConflict: "deal_id,person_id", ignoreDuplicates: true });
    }
    const { data: bkRow } = await admin.from("bookings").insert({ link_id: link.id, deal_id: link.deal_id, company_id: link.coId, person_id: personId, name, email, phone: b.phone || null, address: b.address || null, meet_url: video ? ev.hangoutLink || null : null, mileage_done: video, notes: b.notes || null, starts_at: start.toISOString(), ends_at: end.toISOString(), gcal_event_id: ev.id, manage_token: m, source: "hq", kind: shoot ? "shoot" : "meeting", title: shoot ? `Storygrain shoot: ${company}` : `Storygrain + ${company}` }).select("id").single();
    if (link.coId && b.address) {
      await admin.from("companies").update({ address: b.address }).eq("id", link.coId).is("address", null);
    }
    if (shoot && link.coId) {
      const { data: sh } = await admin.from("shoots").insert({ company_id: link.coId, starts_at: start.toISOString(), hours, location: b.address || null, details: b.notes || null, status: "Scheduled", booking_id: bkRow?.id || null, created_by: name }).select("id").single();
      if (sh && bkRow) await admin.from("bookings").update({ shoot_id: sh.id }).eq("id", bkRow.id);
      await admin.from("notes").insert({ company_id: link.coId, person_id: personId, created_by: "Booking page", title: `Shoot booked: ${fmt(start)}`, body: `**${name}** booked their shoot day: ${fmt(start)} Central, ${hours} hours${b.address ? ", at " + b.address : ""}.${b.notes ? "\n\n**Their notes:** " + b.notes : ""}` });
      return json({ ok: true, when: fmt(start), duration: link.duration_min, kind: "shoot", manage: manageUrl(m) });
    }
    if (link.deal_id) {
      await admin.from("notes").insert({ deal_id: link.deal_id, company_id: link.deals?.company_id, person_id: personId, created_by: "Booking page", title: `Meeting booked: ${fmt(start)}`, body: `**${name}** (${email}${b.phone ? ", " + b.phone : ""}) booked through the Storygrain link.\n\n- **When:** ${fmt(start)} Central, ${link.duration_min} min\n- **Where:** ${video ? `Video call${ev.hangoutLink ? ` ([Google Meet](${ev.hangoutLink}))` : ""}` : b.address || "not given"}${b.notes ? "\n- **Their notes:** " + b.notes : ""}` });
      const patch: any = { next_step: `Meeting ${fmt(start)}${video ? " (video call)" : b.address ? " at " + b.address : ""}`, last_contacted: todayCT() };
      if (link.deals?.stage === "Lead") patch.stage = "First Meeting";
      await admin.from("deals").update(patch).eq("id", link.deal_id);
    }
    return json({ ok: true, when: fmt(start), duration: link.duration_min, manage: manageUrl(m), meet: video ? ev.hangoutLink || null : null });
  } catch (err) {
    console.error(err);
    return json({ error: "Something went wrong on our end. Email hello@storygrain.co and we'll get you scheduled." }, 500);
  }
});
