// Sends due outreach emails from hello@storygrain.co and stops on reply.
// Called every 5 minutes by pg_cron (x-cron-token header). Also serves unsubscribe links (?unsub=<enrollment id>).
import { createClient } from "npm:@supabase/supabase-js@2";
// The first email waits this long after someone is enrolled, so there's time to fix a name or opener.
const FIRST_SEND_DELAY_MIN = 10;

const TEAM = "hello@storygrain.co";
const FN_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/outreach-run`;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const secret = async (k: string) => (await admin.from("app_secrets").select("value").eq("key", k).maybeSingle()).data?.value as string | undefined;

async function accessToken() {
  const refresh = await secret("gmail_refresh_token");
  if (!refresh) throw new Error("Gmail is not connected");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token" }),
  }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed: " + JSON.stringify(r));
  return r.access_token as string;
}

const gmail = (token: string) => async (path: string, init: RequestInit = {}) => {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) } });
  const j = await r.json();
  if (r.status === 429 || (r.status === 403 && /rateLimitExceeded|userRateLimitExceeded|Quota exceeded/i.test(JSON.stringify(j)))) throw new RateLimited();
  if (!r.ok) throw new Error(`Gmail ${path}: ${JSON.stringify(j.error || j)}`);
  return j;
};
class RateLimited extends Error { constructor() { super("Gmail asked us to slow down"); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_SENDS_PER_RUN = 8;
// At most this many outreach emails a day from hello@, spread evenly from 9 AM to 4 PM Central
// (about 7 an hour), so a backlog never goes out in one burst that spam filters would flag.
const DAILY_CAP = 50;
const PACE_START_MIN = 9 * 60, PACE_END_MIN = 16 * 60;

/* ---------- time rules ---------- */
function chicago(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: p.weekday as string, hour: Number(p.hour) % 24 };
}
// Outreach blackout days: no sends from Dec 23 through Jan 3, or on Memorial Day, July 4 or Labor Day.
// Waits are counted in open business days, so a follow-up due in the break keeps its spacing after it.
function isBlackout(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number), md = m * 100 + d;
  if (md >= 1223 || md <= 103) return true;
  if (m === 7 && d === 4) return true;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (m === 5 && dow === 1 && d + 7 > 31) return true; // last Monday in May
  if (m === 9 && dow === 1 && d <= 7) return true; // first Monday in September
  return false;
}
const chicagoYmd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(d);
const inWindow = (d: Date) => { const c = chicago(d); return !["Sat", "Sun"].includes(c.day) && c.hour >= 9 && c.hour < 17 && !isBlackout(chicagoYmd(d)); };
function addBusinessDays(from: Date, n: number) {
  const d = new Date(from); let added = 0;
  while (added < n) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6 && !isBlackout(d.toISOString().slice(0, 10))) added++; }
  return d;
}

/* ---------- message building ---------- */
// "[Company] Team" contacts are greeted as "Hi [Company] team," rather than by the first word.
const firstName = (n: string) => /\sTeam$/i.test((n || "").trim()) ? (n || "").trim().replace(/\sTeam$/i, " team") : (n || "").replace(/^Dr\.\s+/, "").split(/[\s(]/)[0];
function fill(tpl: string, person: any, enr: any) {
  const note = enr.personal_note || person.personal_opener || "";
  return String(tpl)
    .replaceAll("{{first_name}}", firstName(person.name))
    .replaceAll("{{company}}", person.companies?.name || "your business")
    .replaceAll("{{personal_note}}", note)
    .replaceAll("{{unsubscribe_url}}", `https://storygrain.co/unsubscribe/?id=${enr.id}`)
    .replace(/\n{3,}/g, "\n\n");
}
// Links to our own site (the quick-tip video pages) go through this function so HQ can log who clicked.
// The unsubscribe link and anything off storygrain.co are left alone.
const TRACKED = /^https:\/\/(www\.)?storygrain\.co(\/|$)/i;
// Only the link behind the text changes; the email still shows the normal address.
const track = (u: string, enrId?: string) => (enrId && TRACKED.test(u) && !/\/unsubscribe/i.test(u) ? `${FN_URL}?go=${enrId}&amp;u=${encodeURIComponent(u.replace(/&amp;/g, "&"))}` : u);
// Email security scanners open every link in a message within seconds of it arriving, before a person could.
const BOT_UA = /bot|crawl|spider|preview|scan|proofpoint|mimecast|barracuda|safelinks|microsoft office|outlook-ios|python|curl|wget|go-http|headless|java\//i;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
function toHtml(text: string, enrId?: string) {
  return text.split(/\n{2,}/).map((para) => {
    let h = esc(para).replace(/\[(.+?)\]\((https?:[^)\s]+)\)/g, (_m, t, u) => `<a href="${track(u, enrId)}">${t}</a>`);
    h = h.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, (_m, sp, u) => `${sp}<a href="${track(u, enrId)}">${u}</a>`);
    return `<p style="margin:0 0 14px">${h.replace(/\n/g, "<br>")}</p>`;
  }).join("");
}
const toPlain = (text: string) => text.replace(/\[(.+?)\]\((https?:[^)\s]+)\)/g, "$1: $2");
const b64url = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encHeader = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${btoa(unescape(encodeURIComponent(s)))}?=`;

const b64wrap = (s: string) => (btoa(unescape(encodeURIComponent(s))).match(/.{1,76}/g) || []).join("\r\n");
const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");

function mime({ fromName, to, subject, text, html, inReplyTo }: any) {
  const boundary = "sg" + crypto.randomUUID().replace(/-/g, "");
  const htmlDoc = `<!doctype html><html><body><div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">${html}</div></body></html>`;
  const lines = [
    `From: ${encHeader(fromName)} <${TEAM}>`, `To: ${to}`, `Subject: ${encHeader(subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`, "MIME-Version: 1.0",
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`] : []),
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64wrap(crlf(text)),
    `--${boundary}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64wrap(htmlDoc),
    `--${boundary}--`, "",
  ];
  return lines.join("\r\n");
}
const header = (msg: any, name: string) => (msg.payload?.headers || []).find((x: any) => x.name.toLowerCase() === name.toLowerCase())?.value || "";


/* ---------- Gmail sync: log every email with known contacts, queue unknown senders ---------- */
const FREEMAIL = /@(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn|me|cox|proton|protonmail)\./i;
// Mail sent by a system rather than a person: reports, auto-replies, mailing lists.
const machineMail = (m: any) => {
  const auto = (header(m, "Auto-Submitted") || "").toLowerCase();
  return (auto && auto !== "no") || /^(bulk|list|junk)$/i.test(header(m, "Precedence") || "") || !!header(m, "List-Id") || /^Report Domain:/i.test(header(m, "Subject") || "");
};
const AUTOMATED = /(no-?reply|noreply|notifications?|mailer|dmarc|postmaster|bounce|newsletter|digest|support@|billing|receipts?|updates?@|marketing@.*(hubspot|mailchimp)|calendar-notification|accounts\.google|googlemail|attio|netlify|supabase|stripe|github|facebookmail|linkedin\.com|instagram)/i;
const parseAddrs = (v: string) => (v.match(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map((x) => x.toLowerCase());
const parseName = (v: string) => (v.match(/^\s*"?([^"<]+?)"?\s*</) || [])[1] || "";

async function syncGmail(g: any, log: any[]) {
  const last = await secret("gmail_synced_at");
  const since = last ? Math.floor(new Date(last).getTime() / 1000) - 600 : Math.floor(Date.now() / 1000) - 30 * 86400;
  const startedAt = new Date().toISOString();
  const ids: string[] = []; let page: string | undefined;
  do {
    const r = await g(`messages?q=${encodeURIComponent(`after:${since} -in:chats -in:spam -in:trash -in:drafts`)}&maxResults=100${page ? `&pageToken=${page}` : ""}`);
    (r.messages || []).forEach((m: any) => ids.push(m.id)); page = r.nextPageToken;
  } while (page && ids.length < 600);
  if (!ids.length) { await admin.from("app_secrets").upsert({ key: "gmail_synced_at", value: startedAt }); return; }

  const { data: live } = await admin.from("enrollments").select("id,person_id,gmail_thread_id").eq("status", "active").not("gmail_thread_id", "is", null);
  const byThread = new Map((live || []).map((e: any) => [e.gmail_thread_id, e]));
  const [{ data: known }, { data: inbox }, { data: ppl }, { data: comps }] = await Promise.all([
    admin.from("emails").select("gmail_message_id").in("gmail_message_id", ids),
    admin.from("inbox_items").select("gmail_message_id").in("gmail_message_id", ids),
    admin.from("people").select("id,email,company_id").not("email", "is", null),
    admin.from("companies").select("id,domain").not("domain", "is", null),
  ]);
  const seen = new Set([...(known || []), ...(inbox || [])].map((x: any) => x.gmail_message_id));
  const byEmail = new Map((ppl || []).map((p: any) => [p.email.toLowerCase(), p]));
  const byDomain = new Map((comps || []).map((c: any) => [c.domain.toLowerCase().replace(/^www\./, ""), c.id]));
  let logged = 0, queued = 0;

  for (const id of ids) {
    if (seen.has(id)) continue;
    const m = await g(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Auto-Submitted&metadataHeaders=Precedence&metadataHeaders=List-Id`);
    if (m.labelIds?.includes("DRAFT")) continue; // saved drafts aren't sent mail
    const from = header(m, "From"), fromAddr = parseAddrs(from)[0] || "";
    const sent = fromAddr === TEAM;
    const others = sent ? [...parseAddrs(header(m, "To")), ...parseAddrs(header(m, "Cc"))].filter((a) => a !== TEAM) : [fromAddr];
    const at = new Date(Number(m.internalDate)).toISOString();
    // portal sign-in links are automatic; keep them off company timelines
    if (sent && /^(Your Storygrain sign-in link|Welcome to your Storygrain client portal|\[Portal\] )/.test(header(m, "Subject"))) continue;
    // a reply or bounce in a thread HQ started: stop that sequence
    const enr: any = !sent && byThread.get(m.threadId);
    if (enr) {
      const bounce = /mailer-daemon|postmaster/i.test(from);
      await admin.from("enrollments").update({ status: bounce ? "exited" : "replied", last_error: bounce ? "Bounced" : null }).eq("id", enr.id).eq("status", "active");
      byThread.delete(m.threadId);
      log.push({ thread: m.threadId, result: bounce ? "bounced" : "replied" });
      if (bounce) continue;
      await promoteOnReply(enr.person_id, log);
      if (!byEmail.get(fromAddr)) {
        await admin.from("emails").insert({ person_id: enr.person_id, company_id: null, enrollment_id: enr.id, direction: "received", subject: header(m, "Subject"), snippet: m.snippet, gmail_thread_id: m.threadId, gmail_message_id: m.id, sent_at: at, from_email: fromAddr, to_emails: [TEAM], source: "gmail" });
        const { data: pp } = await admin.from("people").select("company_id").eq("id", enr.person_id).maybeSingle();
        if (pp?.company_id) await admin.from("emails").update({ company_id: pp.company_id }).eq("gmail_message_id", m.id);
        continue;
      }
    }
    const person: any = others.map((a) => byEmail.get(a)).find(Boolean);
    const domain = (others[0] || "").split("@")[1] || "";
    const companyId = person?.company_id || (!FREEMAIL.test("@" + domain + ".") ? byDomain.get(domain) : undefined);

    if (person || companyId) {
      await admin.from("emails").insert({ person_id: person?.id || null, company_id: companyId || null, direction: sent ? "sent" : "received", subject: header(m, "Subject"), snippet: m.snippet, gmail_thread_id: m.threadId, gmail_message_id: m.id, sent_at: at, from_email: fromAddr, to_emails: sent ? others : [TEAM], source: "gmail" });
      logged++;
      // one of us replied by hand: count the touch and clear a stale "read it and reply" step
      if (sent && companyId && m.labelIds?.includes("SENT")) await noteOurReply(companyId, at);
      // someone in outreach wrote in (any thread): stop their sequence
      if (!sent && person) {
        const { data: act } = await admin.from("enrollments").update({ status: "replied" }).eq("person_id", person.id).eq("status", "active").select("id");
        if (act?.length) { log.push({ person: fromAddr, result: "replied (new thread)" }); await promoteOnReply(person.id, log); }
      }
    } else if (!sent && fromAddr && !AUTOMATED.test(from) && !machineMail(m) && (m.labelIds || []).includes("CATEGORY_PERSONAL")) {
      await admin.from("inbox_items").insert({ gmail_message_id: m.id, gmail_thread_id: m.threadId, from_name: parseName(from), from_email: fromAddr, subject: header(m, "Subject"), snippet: m.snippet, received_at: at });
      queued++;
    }
  }
  await admin.from("app_secrets").upsert({ key: "gmail_synced_at", value: startedAt });
  log.push({ gmail_sync: { checked: ids.length, logged, new_inbound: queued } });
}


/* ---------- when we reply by hand, keep the deal current ---------- */
async function noteOurReply(companyId: string, at: string) {
  const { data: deal } = await admin.from("deals").select("id,next_step,times_contacted,last_contacted").eq("company_id", companyId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (!deal) return;
  const day = new Date(at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const patch: any = {};
  if (!deal.last_contacted || deal.last_contacted < day) { patch.last_contacted = day; patch.times_contacted = (deal.times_contacted || 0) + 1; }
  if (/replied to outreach\. Read it and reply|Reply within one business day|Follow up with their results/.test(deal.next_step || "")) patch.next_step = `Replied ${new Date(at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" })}. Waiting to hear back.`;
  if (Object.keys(patch).length) await admin.from("deals").update(patch).eq("id", deal.id);
}

/* ---------- a reply to cold outreach starts a Lead deal ---------- */
async function promoteOnReply(personId: string, log: any[]) {
  const { data: p } = await admin.from("people").select("name,company_id,enrollments(status,sequences(sender))").eq("id", personId).maybeSingle();
  if (!p?.company_id) return;
  const sender = (p.enrollments || []).map((e: any) => e.sequences?.sender).find(Boolean) || null;
  const { data: deal } = await admin.from("deals").select("id,stage").eq("company_id", p.company_id).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  const step = `${p.name} replied to outreach. Read it and reply.`;
  if (deal) return; // they already have a deal; the reply shows up on it
  const { data: co } = await admin.from("companies").select("name").eq("id", p.company_id).single();
  const { data: nd } = await admin.from("deals").insert({ name: co?.name || p.name, company_id: p.company_id, stage: "Lead", lead_source: "Cold outreach", brought_in_by: sender, package: "Undecided", times_contacted: 0, next_step: step, created_by: "Outreach" }).select("id").single();
  if (nd) { await admin.from("deal_people").insert({ deal_id: nd.id, person_id: personId }); log.push({ new_deal: co?.name, stage: "Lead" }); }
}

/* ---------- health: the app shows a red banner when this goes bad ---------- */
async function setStatus(key: string, ok: boolean, detail: string) {
  await admin.from("system_status").upsert({ key, ok, detail: detail.slice(0, 300), updated_at: new Date().toISOString() });
}

/* ---------- Google Calendar: meetings with known contacts land on their company ---------- */
const TZ = "America/Chicago";
async function syncCalendar(token: string, log: any[]) {
  const timeMin = new Date(Date.now() - 14 * 864e5).toISOString(), timeMax = new Date(Date.now() + 60 * 864e5).toISOString();
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&showDeleted=true&orderBy=startTime&maxResults=250&timeMin=${timeMin}&timeMax=${timeMax}`, { headers: { authorization: `Bearer ${token}` } });
  const j = await r.json();
  if (!r.ok) throw new Error("Calendar: " + JSON.stringify(j.error || j));
  const [{ data: ppl }, { data: comps }, { data: team }, { data: existing }] = await Promise.all([
    admin.from("people").select("id,name,email,company_id").not("email", "is", null),
    admin.from("companies").select("id,domain").not("domain", "is", null),
    admin.from("team_members").select("email"),
    admin.from("bookings").select("id,gcal_event_id,source,starts_at,ends_at,status").not("gcal_event_id", "is", null),
  ]);
  const teamEmails = new Set([TEAM, ...(team || []).map((t: any) => t.email.toLowerCase())]);
  const byEmail = new Map((ppl || []).map((p: any) => [p.email.toLowerCase(), p]));
  const byDomain = new Map((comps || []).map((c: any) => [c.domain.toLowerCase().replace(/^www\./, ""), c.id]));
  const have = new Map((existing || []).map((b: any) => [b.gcal_event_id, b]));
  let added = 0, updated = 0;
  for (const ev of j.items || []) {
    const start = ev.start?.dateTime, end = ev.end?.dateTime;
    if (!start || !end) continue; // all-day events aren't meetings
    const prior: any = have.get(ev.id);
    if (prior) {
      if (prior.status === "removed") continue; // someone hid it in HQ
      const status = ev.status === "cancelled" ? "cancelled" : "booked";
      const moved = new Date(prior.starts_at).getTime() !== new Date(start).getTime() || new Date(prior.ends_at).getTime() !== new Date(end).getTime();
      if (prior.status !== status || moved) {
        // Follow changes made straight in Google Calendar, for HQ bookings too.
        const patch: any = { status, starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString() };
        if (prior.source === "calendar") Object.assign(patch, { title: ev.summary || null, address: ev.location || null });
        if (moved) Object.assign(patch, { reminder_sent_at: null, mileage_done: false });
        await admin.from("bookings").update(patch).eq("id", prior.id);
        updated++;
      }
      continue;
    }
    if (ev.status === "cancelled") continue;
    const guests = (ev.attendees || []).map((a: any) => ({ email: String(a.email || "").toLowerCase(), name: a.displayName || "" })).filter((a: any) => a.email && !teamEmails.has(a.email));
    let person: any = null, companyId: string | undefined;
    for (const g of guests) {
      person = byEmail.get(g.email) || null;
      const dom = g.email.split("@")[1] || "";
      companyId = person?.company_id || (!FREEMAIL.test("@" + dom + ".") ? byDomain.get(dom) : undefined);
      if (companyId) break;
    }
    // Every timed event on the Storygrain calendar comes into HQ (and the calendar feed).
    // Ones with a guest we know land on that company; the rest (lawyer, internal) stand alone.
    const { data: deal } = companyId ? await admin.from("deals").select("id").eq("company_id", companyId).order("updated_at", { ascending: false }).limit(1).maybeSingle() : { data: null };
    const g0 = (companyId && guests.find((g: any) => byEmail.get(g.email)?.company_id === companyId)) || guests[0];
    await admin.from("bookings").insert({ source: "calendar", gcal_event_id: ev.id, company_id: companyId || null, deal_id: deal?.id || null, person_id: person?.id || null,
      name: person?.name || g0?.name || g0?.email || ev.summary || "Storygrain", email: g0?.email || "", address: ev.location || null, title: ev.summary || null,
      starts_at: new Date(start).toISOString(), ends_at: new Date(end).toISOString(), status: "booked", mileage_done: false });
    added++;
  }
  if (added || updated) log.push({ calendar: { added, updated } });
}

/* ---------- reminder email the day before an HQ-booked meeting ---------- */
async function sendReminders(g: any, log: any[]) {
  const from = new Date(Date.now() + 20 * 3600e3).toISOString(), to = new Date(Date.now() + 26 * 3600e3).toISOString();
  const { data: due } = await admin.from("bookings").select("*, companies(name)").eq("source", "hq").eq("status", "booked").is("reminder_sent_at", null).gte("starts_at", from).lte("starts_at", to);
  for (const b of due || []) {
    if (!b.email) continue;
    const when = new Date(b.starts_at).toLocaleString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
    const first = firstName(b.name || "");
    const manage = `https://hq.storygrain.co/meet/m/${b.manage_token}`;
    const text = `Hi ${first},\n\nQuick reminder that we're meeting ${when} Central${b.address ? " at " + b.address : ""}.\n\nIf something came up, you can [reschedule or cancel here](${manage}).\n\nSee you soon,\n\nEric & Austin\nStorygrain Creative`;
    const subject = `Tomorrow: Storygrain${b.companies?.name ? " + " + b.companies.name : ""}`;
    try {
      await g("messages/send", { method: "POST", body: JSON.stringify({ raw: b64url(mime({ fromName: "Storygrain Creative", to: b.email, subject, text: toPlain(text), html: toHtml(text) })) }) });
      await admin.from("bookings").update({ reminder_sent_at: new Date().toISOString() }).eq("id", b.id);
      log.push({ reminder: b.email });
    } catch (err) { log.push({ reminder_error: String(err) }); }
  }
}

/* ---------- main run ---------- */
async function run() {
  let token: string;
  try { token = await accessToken(); }
  catch (err) { await setStatus("gmail", false, "Google disconnected HQ from hello@. Reconnect it on the Outreach page. " + String(err)); throw err; }
  const g = gmail(token);
  const now = new Date();
  const log: any[] = [];
  try { await syncGmail(g, log); await setStatus("gmail", true, "Connected"); }
  catch (err) { log.push({ gmail_sync_error: String(err) }); if (!(err instanceof RateLimited)) await setStatus("gmail", false, "Gmail sync failed: " + String(err)); }
  try { await syncCalendar(token, log); await setStatus("calendar", true, "Connected"); }
  catch (err) { log.push({ calendar_error: String(err) }); await setStatus("calendar", false, "Calendar sync failed: " + String(err)); }
  try { await sendReminders(g, log); } catch (err) { log.push({ reminders_error: String(err) }); }

  const { data: enrs } = await admin.from("enrollments")
    .select("*, people(id,name,email,personal_opener,company_id,companies(name)), sequences(*, sequence_steps(*))")
    .eq("status", "active").order("enrolled_at");

  // Oldest due first, so a backlog goes out in the order it piled up.
  const dueOf = (e: any) => {
    const seq = e.sequences; const step = [...(seq?.sequence_steps || [])].sort((a: any, b: any) => a.position - b.position)[e.steps_sent];
    if (!step) return 0;
    const base = e.last_sent_at ? new Date(e.last_sent_at) : new Date(e.enrolled_at);
    return (e.steps_sent === 0 ? new Date(base.getTime() + FIRST_SEND_DELAY_MIN * 60000) : seq.wait_unit === "minutes" ? new Date(base.getTime() + step.wait_business_days * 60000) : addBusinessDays(base, step.wait_business_days)).getTime();
  };
  (enrs || []).sort((a: any, b: any) => dueOf(a) - dueOf(b));

  // Today's budget so far: the share of DAILY_CAP that matches how far we are through the sending window.
  const hm = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "numeric", hour12: false }).formatToParts(now).map((x) => [x.type, x.value]));
  const minNow = (Number(hm.hour) % 24) * 60 + Number(hm.minute);
  const share = Math.min(1, Math.max(0, (minNow - PACE_START_MIN + 5) / (PACE_END_MIN - PACE_START_MIN)));
  const startOfDay = new Date(now.getTime() - minNow * 60000 - now.getUTCSeconds() * 1000);
  const { count: sentToday } = await admin.from("emails").select("id", { count: "exact", head: true }).eq("direction", "sent").not("enrollment_id", "is", null).gte("sent_at", startOfDay.toISOString());
  const budget = Math.max(0, Math.min(MAX_SENDS_PER_RUN, Math.ceil(DAILY_CAP * share) - (sentToday || 0)));

  let sends = 0;
  for (const e of enrs || []) {
    const seq = e.sequences; const person = e.people;
    if (!seq?.sending_enabled || !person?.email) continue;
    try {
      // 1. is the next step due? (no Gmail calls until it is)
      const steps = [...seq.sequence_steps].sort((a: any, b: any) => a.position - b.position);
      const step = steps[e.steps_sent];
      if (!step) { await admin.from("enrollments").update({ status: "finished" }).eq("id", e.id); continue; }
      const base = e.last_sent_at ? new Date(e.last_sent_at) : new Date(e.enrolled_at);
      const due = e.steps_sent === 0 ? new Date(base.getTime() + FIRST_SEND_DELAY_MIN * 60000) : seq.wait_unit === "minutes" ? new Date(base.getTime() + step.wait_business_days * 60000) : addBusinessDays(base, step.wait_business_days);
      if (due > now) continue;
      if (isBlackout(chicagoYmd(now))) continue; // holidays apply to every sequence
      if (seq.respect_window && !inWindow(now)) continue;
      if (e.steps_sent > 0 && !e.gmail_thread_id) { await admin.from("enrollments").update({ last_error: "Earlier steps were sent outside HQ, so there's no thread to follow up in." }).eq("id", e.id); continue; }
      if (sends >= budget) { log.push({ queued: person.name }); continue; } // daily cap and pacing: the rest wait for a later run

      // 2. never double send, and never follow up on a reply or bounce
      if (e.gmail_thread_id) {
        const th = await g(`threads/${e.gmail_thread_id}?format=metadata&metadataHeaders=From&metadataHeaders=Message-ID`);
        const msgs = th.messages || [];
        const mine = msgs.filter((m: any) => header(m, "From").toLowerCase().includes(TEAM));
        const theirs = msgs.filter((m: any) => !header(m, "From").toLowerCase().includes(TEAM));
        if (theirs.length) {
          const bounce = theirs.every((m: any) => /mailer-daemon|postmaster/i.test(header(m, "From")));
          await admin.from("enrollments").update({ status: bounce ? "exited" : "replied", last_error: bounce ? "Bounced" : null }).eq("id", e.id);
          if (!bounce) await promoteOnReply(person.id, log);
          log.push({ person: person.name, result: bounce ? "bounced" : "replied" });
          continue;
        }
        if (!e.first_message_id && mine[0]) {
          e.first_message_id = header(mine[0], "Message-ID") || null;
          if (e.first_message_id) await admin.from("enrollments").update({ first_message_id: e.first_message_id }).eq("id", e.id);
        }
        if (mine.length > e.steps_sent) {
          const at = new Date(Math.max(...mine.map((m: any) => Number(m.internalDate)))).toISOString();
          await admin.from("enrollments").update({ steps_sent: mine.length, last_sent_at: at, last_error: `Caught up: hello@ had already sent ${mine.length} in this thread` }).eq("id", e.id);
          log.push({ person: person.name, result: `caught up to ${mine.length} sent, skipped` });
          continue;
        }
        if (!e.first_message_id) { await admin.from("enrollments").update({ last_error: "Couldn't find the first email's ID, so a follow-up wouldn't thread. Not sent." }).eq("id", e.id); continue; }
      }

      // 3. send it, spaced out so Gmail stays happy
      if (sends > 0) await sleep(2500);
      const subject = fill(step.subject, person, e), body = fill(step.body, person, e);
      const raw = b64url(mime({ fromName: seq.from_name || seq.sender, to: person.email, subject, text: toPlain(body), html: toHtml(body, e.id), inReplyTo: e.first_message_id }));
      const sent = await g("messages/send", { method: "POST", body: JSON.stringify({ raw, ...(e.gmail_thread_id ? { threadId: e.gmail_thread_id } : {}) }) });
      sends++;
      let firstId = e.first_message_id;
      if (!firstId) { try { const m = await g(`messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`); firstId = header(m, "Message-ID"); } catch { /* filled in next time from the thread */ } }
      const last = e.steps_sent + 1 >= steps.length;
      await admin.from("enrollments").update({ steps_sent: e.steps_sent + 1, last_sent_at: new Date().toISOString(), gmail_thread_id: sent.threadId, first_message_id: firstId || null, last_error: null, status: last ? "finished" : "active" }).eq("id", e.id);
      await admin.from("emails").insert({ person_id: person.id, company_id: person.company_id, enrollment_id: e.id, direction: "sent", subject, snippet: body.slice(0, 180), gmail_thread_id: sent.threadId, gmail_message_id: sent.id, from_email: TEAM, to_emails: [person.email], source: "outreach" });
      log.push({ person: person.name, sent: `step ${step.position}` });
    } catch (err) {
      if (err instanceof RateLimited) { log.push({ paused: "Gmail rate limit, picking up next run" }); break; }
      await admin.from("enrollments").update({ last_error: String(err).slice(0, 500) }).eq("id", e.id);
      log.push({ person: person?.name, error: String(err) });
    }
  }
  return log;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const go = url.searchParams.get("go"), dest = url.searchParams.get("u") || "";
  if (go !== null) {
    // Only ever redirect to our own site, so this can't be used to bounce people elsewhere.
    const target = TRACKED.test(dest) ? dest : "https://storygrain.co/";
    if (/^[0-9a-f-]{36}$/.test(go) && TRACKED.test(dest)) {
      try {
        const { data: enr } = await admin.from("enrollments").select("id,person_id,last_sent_at,people(company_id)").eq("id", go).maybeSingle();
        if (enr) {
          const ua = req.headers.get("user-agent") || "";
          const fast = enr.last_sent_at && Date.now() - new Date(enr.last_sent_at).getTime() < 90_000;
          await admin.from("link_clicks").insert({ enrollment_id: enr.id, person_id: enr.person_id, company_id: (enr as any).people?.company_id || null, url: dest, user_agent: ua.slice(0, 300), likely_bot: !/Mozilla\//.test(ua) || BOT_UA.test(ua) || !!fast });
        }
      } catch { /* never block the visitor */ }
    }
    return new Response(null, { status: 302, headers: { location: target, "cache-control": "no-store" } });
  }
  const unsub = url.searchParams.get("unsub");
  if (unsub) {
    // Opening the link (or a scanner opening it) only shows the page on storygrain.co. Its button sends a POST here.
    if (req.method !== "POST") return new Response(null, { status: 302, headers: { location: `https://storygrain.co/unsubscribe/?id=${encodeURIComponent(unsub)}` } });
    if (/^[0-9a-f-]{36}$/.test(unsub)) await admin.from("enrollments").update({ status: "exited", last_error: "Unsubscribed" }).eq("id", unsub);
    return Response.json({ ok: true }, { headers: { "access-control-allow-origin": "https://storygrain.co" } });
  }

  const token = await secret("cron_token");
  if (!token || req.headers.get("x-cron-token") !== token) return new Response("Forbidden", { status: 403 });
  try { return Response.json({ ok: true, ran: new Date().toISOString(), log: await run() }); }
  catch (err) { return Response.json({ ok: false, error: String(err) }, { status: 500 }); }
});
