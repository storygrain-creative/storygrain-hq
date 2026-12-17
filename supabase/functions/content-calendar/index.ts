// Client content calendars. Each client (a company with a plan) gets a Google Calendar on hello@,
// "<Company> content", with an all-day event for every deliverable that has a post date.
// POST {company_id?}: the team (signed in to HQ) syncs one client; the cron syncs them all.
// Events carry the deliverable id, so moves, renames and deletes in HQ follow along.
import { createClient } from "npm:@supabase/supabase-js@2";

const TZ = "America/Chicago";
const PORTAL = "https://client.storygrain.co";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "POST,OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
// Google Calendar colors: posted = green, approved = sage, waiting on the client = yellow, still in the works = gray
const COLOR: Record<string, string> = { Posted: "10", Approved: "2", "Client review": "5" };

class NeedsReconnect extends Error {}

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
  const j = await r.json();
  if (r.status === 403 && /insufficient|scope/i.test(JSON.stringify(j))) throw new NeedsReconnect();
  if (!r.ok) throw new Error("Calendar: " + JSON.stringify(j.error || j));
  return j;
}
const nextDay = (d: string) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };

async function syncCompany(tok: string, co: any) {
  let calId = co.content_calendar_id as string | null;
  if (calId) {
    // the calendar might have been deleted in Google: start a new one
    const ok = await cal(tok, `calendars/${encodeURIComponent(calId)}`, undefined, "GET").then(() => true).catch((e) => { if (e instanceof NeedsReconnect) throw e; return false; });
    if (!ok) calId = null;
  }
  if (!calId) {
    const made = await cal(tok, "calendars", { summary: `${co.name} content`, description: "Post dates from Storygrain HQ. Updates on its own; edit post dates in HQ, not here.", timeZone: TZ });
    calId = made.id as string;
    await admin.from("companies").update({ content_calendar_id: calId }).eq("id", co.id);
  }
  const { data: items } = await admin.from("deliverables").select("id,title,kind,stage,qty,post_date,posted_url").eq("company_id", co.id).eq("client_visible", true).not("post_date", "is", null);
  const want = new Map((items || []).map((d: any) => [d.id, d]));
  const have = new Map<string, any>();
  let page = "";
  do {
    const r = await cal(tok, `calendars/${encodeURIComponent(calId)}/events?maxResults=2500&showDeleted=false${page ? `&pageToken=${page}` : ""}`, undefined, "GET");
    for (const ev of r.items || []) {
      const id = ev.extendedProperties?.private?.deliverable_id;
      if (id) have.set(id, ev);
    }
    page = r.nextPageToken || "";
  } while (page);
  let added = 0, changed = 0, removed = 0;
  for (const [id, d] of want) {
    const body = {
      summary: `${d.kind}${d.qty > 1 ? ` (${d.qty})` : ""}: ${d.title}`,
      description: [`Stage: ${d.stage}`, d.posted_url ? `Live: ${d.posted_url}` : "", `Client portal: ${PORTAL}/#content`].filter(Boolean).join("\n"),
      start: { date: d.post_date }, end: { date: nextDay(d.post_date) },
      transparency: "transparent", colorId: COLOR[d.stage] || "8",
      extendedProperties: { private: { deliverable_id: id } },
    };
    const ev = have.get(id);
    if (!ev) { await cal(tok, `calendars/${encodeURIComponent(calId)}/events`, body); added++; continue; }
    if (ev.summary !== body.summary || ev.description !== body.description || ev.start?.date !== body.start.date || (ev.colorId || "") !== body.colorId) {
      await cal(tok, `calendars/${encodeURIComponent(calId)}/events/${ev.id}`, body, "PATCH"); changed++;
    }
  }
  for (const [id, ev] of have) if (!want.has(id)) { await cal(tok, `calendars/${encodeURIComponent(calId)}/events/${ev.id}`, undefined, "DELETE"); removed++; }
  return { company: co.name, calendar_id: calId, added, changed, removed };
}

async function teamMember(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await admin.auth.getUser(t);
  const email = (data?.user?.email || "").toLowerCase();
  if (!email) return null;
  const { data: m } = await admin.from("team_members").select("name").eq("email", email).maybeSingle();
  return (m?.name as string) || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const { data: ct } = await admin.from("app_secrets").select("value").eq("key", "cron_token").maybeSingle();
  const fromCron = !!ct?.value && req.headers.get("x-cron-token") === ct.value;
  if (!fromCron && !(await teamMember(req))) return json({ error: "Sign in to HQ first." }, 401);
  const b = await req.json().catch(() => ({}));
  try {
    // clients = companies with a plan that hasn't ended
    let plans = admin.from("client_plans").select("company_id,status,companies(id,name,content_calendar_id)").neq("status", "Ended");
    if (b.company_id) plans = plans.eq("company_id", b.company_id);
    const { data } = await plans;
    const tok = await token();
    const out = [];
    for (const p of data || []) if (p.companies) out.push(await syncCompany(tok, p.companies));
    return json({ ok: true, synced: out });
  } catch (err) {
    if (err instanceof NeedsReconnect) return json({ ok: false, needs_reconnect: true, error: "Reconnect Google in HQ to allow content calendars." }, 200);
    console.error(err);
    return json({ ok: false, error: String(err) }, 500);
  }
});
