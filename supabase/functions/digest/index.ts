// Weekday morning digest for hello@: what needs doing today.
// pg_cron calls this hourly 11:05 to 14:05 UTC on weekdays; it sends once, at 7am Chicago time (DST safe).
// POST {force:true, to?:string} sends right now (for testing).
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TEAM = "hello@storygrain.co";
const TZ = "America/Chicago";
const HQ = "https://hq.storygrain.co";
const C = { forest: "#2D3A33", sage: "#A9B59B", cream: "#F1EDE6", ink: "#1C1F1D", muted: "#5B625C", line: "#D9D3C7", card: "#F8F5EF", red: "#9B3B2E" };
const SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "Menlo,Consolas,'Courier New',monospace";
const OPEN = ["Lead", "First Meeting", "Demo / Proposal", "Verbal Yes"];
const TOUCH = ["Call", "Text", "In person", "Social DM", "Voicemail", "Other"];

const secret = async (k: string) => (await admin.from("app_secrets").select("value").eq("key", k).maybeSingle()).data?.value as string | undefined;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const hourCT = () => Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hour12: false }).format(new Date())) % 24;
const fmtT = (d: string) => new Date(d).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const daysSince = (d: string) => Math.floor((Date.now() - new Date(d + (d.length === 10 ? "T12:00:00" : "")).getTime()) / 864e5);

async function gmailToken() {
  const refresh = await secret("gmail_refresh_token");
  if (!refresh) throw new Error("Gmail is not connected");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token" }) }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed");
  return r.access_token as string;
}
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
const b64url = (s: string) => b64(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const wrap = (s: string) => (b64(s).match(/.{1,76}/g) || []).join("\r\n");
const encH = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;

async function send(to: string[], subject: string, html: string, text: string) {
  const tok = await gmailToken();
  const bd = "sg" + crypto.randomUUID().replace(/-/g, "");
  const raw = [`From: ${encH("Storygrain HQ")} <${TEAM}>`, `To: ${to.join(", ")}`, `Subject: ${encH(subject)}`, "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${bd}"`, "", `--${bd}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(text.replace(/\r?\n/g, "\r\n")),
    `--${bd}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(html), `--${bd}--`, ""].join("\r\n");
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify({ raw: b64url(raw) }) });
  if (!r.ok) throw new Error("Gmail send: " + (await r.text()).slice(0, 300));
}

// ---------- gather ----------
async function gather() {
  const today = ymd(new Date());
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const tomorrow = ymd(new Date(Date.now() + 864e5));
  const [tasks, books, recv, sent, deals, newDeals, inbox, status, notes] = await Promise.all([
    admin.from("tasks").select("title,due,assignee,companies(id,name)").eq("done", false).lte("due", today).order("due"),
    admin.from("bookings").select("starts_at,ends_at,name,title,address,source,companies(id,name)").eq("status", "booked").gte("starts_at", new Date(Date.now() - 6 * 3600e3).toISOString()).lte("starts_at", new Date(Date.now() + 40 * 3600e3).toISOString()).order("starts_at"),
    admin.from("emails").select("subject,snippet,sent_at,people(name),companies(id,name)").eq("direction", "received").gte("sent_at", since).order("sent_at", { ascending: false }),
    admin.from("emails").select("source").eq("direction", "sent").gte("sent_at", since),
    admin.from("deals").select("name,stage,last_contacted,next_step,company_id,updated_at").in("stage", OPEN),
    admin.from("deals").select("name,lead_source,company_id,created_at").eq("created_by", "Website").gte("created_at", since),
    admin.from("inbox_items").select("from_name,from_email,subject,received_at").gte("received_at", since).order("received_at", { ascending: false }),
    admin.from("system_status").select("*"),
    admin.from("notes").select("title,created_by").gte("created_at", since),
  ]);
  const quiet = (deals.data || []).map((d: any) => ({ ...d, days: d.last_contacted ? daysSince(d.last_contacted) : null }))
    .filter((d: any) => d.days == null || d.days >= 10).sort((a: any, b: any) => (b.days ?? 999) - (a.days ?? 999));
  const meetings = (books.data || []).map((b: any) => ({ ...b, day: ymd(new Date(b.starts_at)) })).filter((b: any) => b.day === today || b.day === tomorrow);
  // How long each status check can go quiet before it counts as broken. Checks not listed here are ignored.
  const LIMIT: Record<string, number> = { gmail: 30, calendar: 30, backup: 36 * 60, expenses: 26 * 60 };
  const bad = (status.data || []).filter((s: any) => LIMIT[s.key] && (!s.ok || (Date.now() - new Date(s.updated_at).getTime()) / 60e3 > LIMIT[s.key]));
  const outreachSent = (sent.data || []).filter((s: any) => s.source === "outreach").length;
  const touches = (notes.data || []).filter((n: any) => TOUCH.includes(n.title));
  return { today, tomorrow, tasks: tasks.data || [], meetings, replies: recv.data || [], outreachSent, sentTotal: (sent.data || []).length, quiet, newDeals: newDeals.data || [], inbox: inbox.data || [], bad, touches };
}

// ---------- render ----------
function section(title: string, count: number | string, rows: string, empty?: string) {
  if (!rows && !empty) return "";
  return `<tr><td style="padding:22px 32px 4px"><div style="font:600 11px/1.4 ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${C.muted}">${esc(title)}${count !== "" ? ` &middot; ${count}` : ""}</div></td></tr>
<tr><td style="padding:4px 32px 0">${rows || `<div style="font:400 14px/1.5 ${SANS};color:${C.muted};padding:8px 0">${empty}</div>`}</td></tr>`;
}
const row = (main: string, sub: string, href?: string, flag?: string) => `<div style="padding:10px 0;border-top:1px solid ${C.line}">
<div style="font:600 15px/1.4 ${SANS};color:${C.ink}">${href ? `<a href="${href}" style="color:${C.ink};text-decoration:none">${main}</a>` : main}${flag ? ` <span style="font:600 11px/1 ${SANS};color:${C.red};margin-left:4px">${flag}</span>` : ""}</div>
${sub ? `<div style="font:400 13px/1.45 ${SANS};color:${C.muted};margin-top:2px">${sub}</div>` : ""}</div>`;

function render(g: Awaited<ReturnType<typeof gather>>) {
  const dateLong = new Date().toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" });
  const co = (c: any) => c ? `${HQ}/#/companies/${c.id}` : undefined;
  const who = (a: string) => a === "Both" ? "Both of you" : a;
  const taskRows = ["Eric", "Austin", "Both"].map((a) => {
    const ts = g.tasks.filter((t: any) => (t.assignee || "Both") === a);
    if (!ts.length) return "";
    return `<div style="font:600 13px/1.4 ${SANS};color:${C.forest};padding:10px 0 0">${who(a)}</div>` + ts.map((t: any) => row(esc(t.title), t.companies ? esc(t.companies.name) : "", co(t.companies), t.due < g.today ? `${daysSince(t.due)}d overdue` : "")).join("");
  }).join("");
  const meetRows = g.meetings.map((b: any) => row(`${b.day === g.today ? "Today" : "Tomorrow"} ${fmtT(b.starts_at)} &middot; ${esc(b.companies?.name || b.title || b.name)}`, [b.source === "calendar" ? esc(b.title || "") : esc(b.name || ""), esc(b.address || "")].filter(Boolean).join(" &middot; "), co(b.companies))).join("");
  const replyRows = g.replies.slice(0, 8).map((m: any) => row(`${esc(m.people?.name || "Someone")}${m.companies ? ` &middot; ${esc(m.companies.name)}` : ""}`, `<b style="color:${C.ink}">${esc(m.subject || "(no subject)")}</b> &mdash; ${esc((m.snippet || "").slice(0, 120))}`, co(m.companies))).join("");
  const leadRows = g.newDeals.map((d: any) => row(esc(d.name), esc(d.lead_source || "Website"), d.company_id ? `${HQ}/#/companies/${d.company_id}` : undefined, "New")).join("");
  const inboxRows = g.inbox.slice(0, 5).map((i: any) => row(esc(i.from_name || i.from_email), esc(i.subject || ""), `${HQ}/#/`)).join("");
  const quietRows = g.quiet.slice(0, 6).map((d: any) => row(esc(d.name), `${esc(d.stage)} &middot; ${d.days == null ? "no contact logged" : `last contact ${d.days} days ago`}${d.next_step ? ` &middot; Next: ${esc(d.next_step.slice(0, 80))}` : ""}`, d.company_id ? `${HQ}/#/companies/${d.company_id}` : undefined)).join("");
  const alert = g.bad.length ? `<tr><td style="padding:18px 32px 0"><div style="background:#F3E1DC;border:1px solid #E0B9AE;border-radius:8px;padding:12px 14px;font:600 14px/1.45 ${SANS};color:${C.red}">${g.bad.map((b: any) => ({ backup: "Nightly backup isn't running.", gmail: "Gmail is disconnected, so outreach is paused.", calendar: "Google Calendar is disconnected.", expenses: "Expense filing isn't running." } as Record<string, string>)[b.key]).join(" ")} <a href="${HQ}" style="color:${C.red}">Open HQ</a></div></td></tr>` : "";
  const summary = [`${g.tasks.length} task${g.tasks.length === 1 ? "" : "s"} due`, `${g.meetings.filter((m: any) => m.day === g.today).length} meeting${g.meetings.filter((m: any) => m.day === g.today).length === 1 ? "" : "s"} today`, g.replies.length ? `${g.replies.length} repl${g.replies.length === 1 ? "y" : "ies"}` : ""].filter(Boolean).join(" &middot; ");

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;background:${C.cream}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.cream}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.card};border:1px solid ${C.line};border-radius:10px;overflow:hidden">
<tr><td style="background:${C.forest};padding:20px 32px"><div style="font:600 11px/1.4 ${MONO};letter-spacing:.1em;text-transform:uppercase;color:${C.sage}">Storygrain HQ &middot; Daily</div>
<div style="font:800 24px/1.25 ${SANS};color:${C.cream};margin-top:4px">${esc(dateLong)}</div>
<div style="font:400 14px/1.4 ${SANS};color:${C.sage};margin-top:4px">${summary}</div></td></tr>
${alert}
${section("Due today", g.tasks.length, taskRows, "Nothing due. Nice.")}
${section("Meetings", g.meetings.length, meetRows, "No meetings today or tomorrow.")}
${g.replies.length ? section("Replies since yesterday", g.replies.length, replyRows) : ""}
${g.newDeals.length ? section("New from the website", g.newDeals.length, leadRows) : ""}
${g.inbox.length ? section("New people emailing hello@", g.inbox.length, inboxRows) : ""}
${g.quiet.length ? section("Deals going quiet", g.quiet.length, quietRows) : ""}
<tr><td style="padding:22px 32px 26px"><div style="font:400 13px/1.5 ${SANS};color:${C.muted};border-top:1px solid ${C.line};padding-top:14px">
Last 24 hours: ${g.outreachSent} outreach email${g.outreachSent === 1 ? "" : "s"} sent, ${g.touches.length} touch${g.touches.length === 1 ? "" : "es"} logged.<br>
<a href="${HQ}" style="display:inline-block;margin-top:12px;background:${C.sage};color:${C.ink};font:600 14px/1 ${SANS};text-decoration:none;padding:12px 20px;border-radius:999px">Open HQ</a></div></td></tr>
</table></td></tr></table></body></html>`;

  const text = [`Storygrain HQ, ${dateLong}`, summary.replace(/&middot;/g, "·"), "",
    "DUE TODAY", ...(g.tasks.length ? g.tasks.map((t: any) => `- ${t.title}${t.companies ? ` (${t.companies.name})` : ""} [${who(t.assignee || "Both")}]${t.due < g.today ? ` ${daysSince(t.due)}d overdue` : ""}`) : ["Nothing due."]), "",
    "MEETINGS", ...(g.meetings.length ? g.meetings.map((b: any) => `- ${b.day === g.today ? "Today" : "Tomorrow"} ${fmtT(b.starts_at)} ${b.companies?.name || b.title || b.name}`) : ["None today or tomorrow."]),
    ...(g.replies.length ? ["", "REPLIES", ...g.replies.slice(0, 8).map((m: any) => `- ${m.people?.name || "Someone"}${m.companies ? ` (${m.companies.name})` : ""}: ${m.subject || ""}`)] : []),
    ...(g.newDeals.length ? ["", "NEW FROM THE WEBSITE", ...g.newDeals.map((d: any) => `- ${d.name}`)] : []),
    ...(g.quiet.length ? ["", "DEALS GOING QUIET", ...g.quiet.slice(0, 6).map((d: any) => `- ${d.name}: ${d.stage}, ${d.days == null ? "no contact logged" : d.days + " days since contact"}`)] : []),
    "", HQ].join("\n");
  const subject = `HQ today: ${summary.replace(/&middot;/g, "·")}`;
  return { html, text, subject };
}

Deno.serve(async (req) => {
  const tok = await secret("cron_token");
  if (!tok || req.headers.get("x-cron-token") !== tok) return new Response("Forbidden", { status: 403 });
  const body = await req.json().catch(() => ({}));
  try {
    const today = ymd(new Date());
    if (!body.force) {
      if (hourCT() !== 7) return Response.json({ skipped: "not 7am Chicago" });
      if ((await secret("digest_sent_on")) === today) return Response.json({ skipped: "already sent today" });
    }
    const g = await gather();
    const m = render(g);
    if (body.preview) return new Response(m.html, { headers: { "content-type": "text/html; charset=utf-8" } });
    await send(body.to ? [body.to] : [TEAM], m.subject, m.html, m.text);
    if (!body.force) await admin.from("app_secrets").upsert({ key: "digest_sent_on", value: today });
    return Response.json({ ok: true, subject: m.subject });
  } catch (err) {
    return Response.json({ ok: false, error: String(err) }, { status: 500 });
  }
});
