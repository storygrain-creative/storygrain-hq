// Storygrain HQ connector for Claude and ChatGPT (MCP over streamable HTTP, JSON responses).
// URL: https://<project>.supabase.co/functions/v1/mcp/<secret>   (the secret lives in app_secrets.mcp_token)
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const HQ = "https://hq.storygrain.co";
const TZ = "America/Chicago";
const STAGES = ["Lead", "First Meeting", "Demo / Proposal", "Verbal Yes", "Signed", "Active Client", "Lost"];
const OPEN = STAGES.slice(0, 4);
const LOST = ["No response", "Timing", "Budget", "Went with someone else", "Doing it in-house", "Not a fit", "Closed or moved", "Other"];
const PKGS = ["Starter", "Standard", "Full", "Website project", "Undecided"];
const SOURCES = ["Website contact form", "Content Check", "Cold outreach", "Referral", "Personal connection"];
const TOUCHES = ["Call", "Text", "In person", "Social DM", "Voicemail", "Other"];
const BY = "Assistant";
// Bump VERSION whenever a tool is added, removed or changed, and add a line to CHANGES.
// Claude and ChatGPT save the tool list when they connect, so a new version means: disconnect and reconnect.
const VERSION = "1.7.0";
const CHANGES = [
  "1.7.0 (Dec 15, 2026): the first outreach email now waits 10 minutes after enrolling, so there's time to fix a name or opener with update_person.",
  "1.6.0 (Dec 15, 2026): connector_version tool, so you can check which version you're on and whether your chat is missing tools.",
  "1.5.0 (Dec 14, 2026): set, list and clear meeting availability (one shared schedule for Eric and Austin).",
];
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, GET, OPTIONS, DELETE", "access-control-expose-headers": "mcp-session-id" };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const fmtWhen = (d: string) => new Date(d).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const coUrl = (id: string) => `${HQ}/#/companies/${id}`;
const clean = (s: unknown) => String(s ?? "").trim();

// ---------- helpers ----------
async function findCompany(ref: string) {
  const r = clean(ref);
  if (!r) throw new Error("Say which company.");
  if (/^[0-9a-f-]{36}$/i.test(r)) {
    const { data } = await admin.from("companies").select("*").eq("id", r).maybeSingle();
    if (data) return data;
  }
  const { data } = await admin.from("companies").select("*").ilike("name", `%${r}%`).order("name").limit(5);
  if (!data?.length) throw new Error(`No company in HQ matches "${r}". If it's new, use create_company.`);
  const exact = data.find((c: any) => c.name.toLowerCase() === r.toLowerCase());
  if (exact || data.length === 1) return exact || data[0];
  throw new Error(`"${r}" matches several companies: ${data.map((c: any) => c.name).join(", ")}. Be more specific.`);
}
async function findNote(companyRef: string, noteRef: string) {
  const co = await findCompany(companyRef);
  const r = clean(noteRef);
  if (!r) throw new Error("Say which note (its id or title).");
  const { data } = await admin.from("notes").select("id,title,body,created_at").eq("company_id", co.id).order("created_at", { ascending: false });
  const notes = data || [];
  const byId = notes.find((n: any) => n.id === r);
  if (byId) return { co, note: byId };
  const exact = notes.filter((n: any) => (n.title || "").toLowerCase() === r.toLowerCase());
  const partial = exact.length ? exact : notes.filter((n: any) => (n.title || "").toLowerCase().includes(r.toLowerCase()));
  if (partial.length === 1) return { co, note: partial[0] };
  if (!partial.length) throw new Error(`No note on ${co.name} matches "${r}". Notes: ${notes.map((n: any) => `"${n.title}" (${n.id})`).join(", ") || "none"}.`);
  throw new Error(`"${r}" matches several notes on ${co.name}: ${partial.map((n: any) => `"${n.title}" (${n.id}, ${n.created_at.slice(0, 10)})`).join(", ")}. Pass the id.`);
}
async function upsertPerson(companyId: string, p: any) {
  const email = clean(p.email).toLowerCase() || null;
  if (email) {
    const { data: ex } = await admin.from("people").select("id,company_id,title,phone").eq("email", email).maybeSingle();
    if (ex) {
      const patch: any = {};
      if (!ex.company_id) patch.company_id = companyId;
      if (!ex.title && clean(p.title)) patch.title = clean(p.title);
      if (!ex.phone && clean(p.phone)) patch.phone = clean(p.phone);
      if (Object.keys(patch).length) await admin.from("people").update(patch).eq("id", ex.id);
      return ex.id as string;
    }
  }
  const { data, error } = await admin.from("people").insert({ name: clean(p.name) || email, email, title: clean(p.title) || null, phone: clean(p.phone) || null, company_id: companyId, created_by: BY }).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
async function findPerson(ref: string, companyRef?: string) {
  const r = clean(ref);
  if (!r) throw new Error("Say which person (their email or name).");
  if (r.includes("@")) {
    const { data } = await admin.from("people").select("*, companies(id,name)").ilike("email", r).maybeSingle();
    if (data) return data;
    throw new Error(`No one in HQ has the email ${r}. Add them with add_person first.`);
  }
  let q = admin.from("people").select("*, companies(id,name)").ilike("name", `%${r}%`).limit(10);
  if (clean(companyRef)) q = q.eq("company_id", (await findCompany(companyRef!)).id);
  const { data } = await q;
  if (!data?.length) throw new Error(`No one in HQ matches "${r}"${clean(companyRef) ? " at that company" : ""}. Add them with add_person first.`);
  const exact = data.filter((p: any) => (p.name || "").toLowerCase() === r.toLowerCase());
  if (exact.length === 1 || data.length === 1) return exact[0] || data[0];
  throw new Error(`"${r}" matches several people: ${data.map((p: any) => `${p.name}${p.companies ? " (" + p.companies.name + ")" : ""}`).join(", ")}. Use their email or name the company.`);
}
async function findSequence(ref: string) {
  const { data } = await admin.from("sequences").select("*, sequence_steps(position,subject,body,wait_business_days)").is("archived_at", null).order("name");
  const all = data || [];
  const r = clean(ref).toLowerCase();
  if (!r) throw new Error(`Say which sequence: ${all.map((s: any) => s.name).join(", ")}.`);
  const exact = all.find((s: any) => s.name.toLowerCase() === r);
  const hits = exact ? [exact] : all.filter((s: any) => s.name.toLowerCase().includes(r));
  if (hits.length === 1) return hits[0];
  throw new Error(hits.length ? `"${ref}" matches several sequences: ${hits.map((s: any) => s.name).join(", ")}. Use the full name.` : `No active sequence matches "${ref}". Sequences: ${all.map((s: any) => s.name).join(", ")}.`);
}
// When the first email will actually go out. outreach-run checks every 5 minutes; most sequences only send weekdays 9 to 5 Central.
function firstSend(seq: any) {
  if (!seq.sending_enabled) return { when: null, text: `Sending is turned off for ${seq.name}, so nothing goes out until someone switches it on in HQ (Outreach page).` };
  const parts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  const open = (d: Date) => { const p = parts(d); const h = Number(p.hour) % 24; return !["Sat", "Sun"].includes(p.weekday) && h >= 9 && h < 17; };
  const ready = new Date(Date.now() + 10 * 60000); // outreach-run holds the first email 10 minutes after enrollment
  const fix = " Until then you can fix their name, email or opener with update_person.";
  if (!seq.respect_window || open(ready)) return { when: ready, text: `The first email goes out in about 10 to 15 minutes (around ${fmtWhen(ready.toISOString()).split(", ").pop()} Central).${fix}` };
  let t = new Date(Math.ceil(ready.getTime() / 9e5) * 9e5);
  for (let i = 0; i < 24 * 4 * 8 && !open(t); i++) t = new Date(t.getTime() + 9e5);
  return { when: t, text: `The first email goes out ${fmtWhen(t.toISOString())} Central, when the sending window opens (weekdays 9 to 5).${fix}` };
}
async function enroll(person: any, seqRef: string, by: string) {
  if (!person.email) throw new Error(`${person.name} has no email, so they can't be added to a sequence.`);
  const seq = await findSequence(seqRef);
  const { data: prior } = await admin.from("enrollments").select("status, sequences(name)").eq("person_id", person.id);
  const live = (prior || []).find((e: any) => e.status === "active");
  if (live) throw new Error(`${person.name} is already active in ${live.sequences?.name}. Nothing changed.`);
  const out = (prior || []).find((e: any) => e.status === "exited" || e.status === "replied");
  if (out) throw new Error(`${person.name} ${out.status === "replied" ? "already replied to" : "unsubscribed from or bounced in"} ${out.sequences?.name}, so they weren't added again.`);
  const { error } = await admin.from("enrollments").insert({ sequence_id: seq.id, person_id: person.id, enrolled_by: by });
  if (error) throw new Error(error.message);
  const first = [...(seq.sequence_steps || [])].sort((a: any, b: any) => a.position - b.position)[0];
  const warn = first && /\{\{personal_note\}\}/.test(`${first.subject} ${first.body}`) && !clean(person.personal_opener)
    ? ` Heads-up: the first email uses a personal opener and ${person.name} doesn't have one, so that line will be blank. Add one with update_person before it sends.` : "";
  return `Added ${person.name}${person.companies ? " (" + person.companies.name + ")" : ""} to ${seq.name}. ${firstSend(seq).text}${warn}`;
}
// ---------- availability ----------
// Each window belongs to one teammate (their HQ login email). The booking page only offers times
// when everyone who has windows is free, so each person just says when they're free.
async function teammate(who: string) {
  const w = clean(who).toLowerCase();
  const { data } = await admin.from("team_members").select("name,email");
  const m = (data || []).find((t: any) => t.name.toLowerCase() === w || t.email.toLowerCase() === w);
  if (!m) throw new Error(`Say whose availability: ${(data || []).map((t: any) => t.name).join(" or ")}.`);
  return m as { name: string; email: string };
}
function parseClock(v: string) {
  const t = clean(v).toLowerCase().replace(/\./g, "").replace(/\s+/g, "");
  if (t === "noon") return 12 * 60;
  if (t === "midnight") return 0;
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?(am|pm|a|p)?$/);
  if (!m) throw new Error(`Couldn't read the time "${v}". Use something like 9:00 AM or 14:30.`);
  let h = Number(m[1]); const min = Number(m[2] || 0); const ap = m[3];
  if (ap && (h < 1 || h > 12)) throw new Error(`"${v}" isn't a real time.`);
  if (ap?.startsWith("p") && h !== 12) h += 12;
  if (ap?.startsWith("a") && h === 12) h = 0;
  if (!ap && h >= 1 && h <= 6) h += 12; // "3" with no am/pm means 3 PM for a work day
  if (h > 23 || min > 59) throw new Error(`"${v}" isn't a real time.`);
  return h * 60 + min;
}
function parseDay(v: string) {
  const t = clean(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  throw new Error(`Dates go in as YYYY-MM-DD, e.g. ${today()}. Got "${v}".`);
}
// A Central date and minutes-after-midnight to a real instant (handles daylight saving).
function ctInstant(day: string, mins: number) {
  const [y, mo, d] = day.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, Math.floor(mins / 60), mins % 60);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const asCT = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute));
  return new Date(guess - (asCT - guess));
}
const ctDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const ctTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const ctDayLabel = (day: string) => ctInstant(day, 12 * 60).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
function dayBounds(day: string) { return [ctInstant(day, 0).toISOString(), ctInstant(day, 24 * 60).toISOString()]; }
async function dealOf(companyId: string) {
  const { data } = await admin.from("deals").select("*").eq("company_id", companyId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  return data;
}

async function companyText(co: any) {
  const [deal, people, notes, tasks, emails, books, hist, items] = await Promise.all([
    dealOf(co.id),
    admin.from("people").select("name,email,phone,title").eq("company_id", co.id).then((r) => r.data || []),
    admin.from("notes").select("id,title,body,created_at,created_by").eq("company_id", co.id).order("created_at", { ascending: false }).limit(12).then((r) => r.data || []),
    admin.from("tasks").select("title,due,done,assignee").eq("company_id", co.id).eq("done", false).order("due").then((r) => r.data || []),
    admin.from("emails").select("direction,subject,snippet,sent_at").eq("company_id", co.id).order("sent_at", { ascending: false }).limit(8).then((r) => r.data || []),
    admin.from("bookings").select("starts_at,status,title,name,address").eq("company_id", co.id).neq("status", "removed").order("starts_at", { ascending: false }).limit(5).then((r) => r.data || []),
    admin.from("deal_stage_history").select("from_stage,to_stage,changed_at,changed_by,note").eq("company_id", co.id).order("changed_at").then((r) => r.data || []),
    admin.from("deliverables").select("title,stage,due").eq("company_id", co.id).then((r) => r.data || []),
  ]);
  const L: string[] = [`# ${co.name}`, `HQ: ${coUrl(co.id)}`];
  const facts = [co.domain && `Website: ${co.domain}`, co.address && `Address: ${co.address}`, co.phone && `Phone: ${co.phone}`, co.location && `Area: ${co.location}`, co.tags?.length && `Tags: ${[].concat(co.tags).join(", ")}`].filter(Boolean);
  if (facts.length) L.push(facts.join(" | "));
  if (co.description) L.push(`About: ${co.description}`);
  if (deal) {
    L.push("", "## Deal", `Stage: ${deal.stage}${deal.stage === "Lost" && deal.lost_reason ? ` (${deal.lost_reason}${deal.lost_note ? ": " + deal.lost_note : ""})` : ""}`,
      `Package: ${deal.package || "Undecided"}${deal.value ? ` | Value: $${deal.value}${deal.package === "Website project" ? " one-time" : "/mo"}` : ""}`, `Source: ${deal.lead_source || "not set"} | Brought in by: ${deal.brought_in_by || "not set"}`,
      `Touches: ${deal.times_contacted || 0}${deal.last_contacted ? ` | Last contact: ${deal.last_contacted}` : ""}`, `Next step: ${deal.next_step || "none set"}`);
  } else L.push("", "No deal yet.");
  if (hist.length) L.push("Stage history: " + hist.map((h: any) => `${h.to_stage} (${h.changed_at.slice(0, 10)}${h.changed_by && h.changed_by !== "Imported" ? ", " + h.changed_by : ""})`).join(" → "));
  if (people.length) L.push("", "## People", ...people.map((p: any) => `- ${p.name}${p.title ? ", " + p.title : ""}${p.email ? " | " + p.email : ""}${p.phone ? " | " + p.phone : ""}`));
  if (tasks.length) L.push("", "## Open tasks", ...tasks.map((t: any) => `- ${t.title} (due ${t.due || "no date"}, ${t.assignee || "Both"})`));
  if (books.length) L.push("", "## Meetings", ...books.map((b: any) => `- ${fmtWhen(b.starts_at)}${b.status !== "booked" ? " (" + b.status + ")" : ""}${b.address ? " at " + b.address : ""}`));
  if (items.length) L.push("", "## Deliverables", ...items.map((d: any) => `- ${d.title}: ${d.stage}${d.due ? ", due " + d.due : ""}`));
  if (notes.length) L.push("", "## Recent notes and touches", ...notes.map((n: any) => `- ${n.created_at.slice(0, 10)} ${n.title}${n.created_by ? " (" + n.created_by + ")" : ""} [note id ${n.id}]${n.body ? ": " + n.body.replace(/\s+/g, " ").slice(0, 300) : ""}`));
  if (emails.length) L.push("", "## Recent email", ...emails.map((e: any) => `- ${e.sent_at.slice(0, 10)} ${e.direction === "sent" ? "→ sent" : "← received"}: ${e.subject || ""} — ${(e.snippet || "").slice(0, 160)}`));
  return L.join("\n");
}

// ---------- tools ----------
type Tool = { name: string; title: string; description: string; inputSchema: any; annotations?: any; run: (a: any) => Promise<any> };
const S = (props: Record<string, any>, required: string[] = []) => ({ type: "object", properties: props, required, additionalProperties: false });
const str = (d: string, extra: any = {}) => ({ type: "string", description: d, ...extra });
const RO = { readOnlyHint: true, openWorldHint: false };
const RW = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DEL = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

const TOOLS: Tool[] = [
  {
    name: "connector_version", title: "Connector version", annotations: RO,
    description: "Which version of the Storygrain HQ connector is live, what changed recently, and every tool it has. Compare that list to the HQ tools this chat can use: if any are missing, the chat has an old copy and the person should disconnect and reconnect Storygrain HQ in their connector settings.",
    inputSchema: S({}),
    run: async () => `Storygrain HQ connector v${VERSION} is live.\n\nRecent changes:\n${CHANGES.map((c) => "- " + c).join("\n")}\n\nTools in this version (${TOOLS.length}): ${TOOLS.map((t) => t.name).join(", ")}.\n\nIf this chat can't use every tool listed, it has an old copy: disconnect and reconnect Storygrain HQ to update.`,
  },
  {
    name: "list_availability", title: "Meeting availability", annotations: RO,
    description: "Show the shared meeting schedule: the times Eric and Austin are BOTH free, which is exactly what prospects can book on the booking page. Times are Central.",
    inputSchema: S({ from: str("First date, YYYY-MM-DD. Default today."), to: str("Last date, YYYY-MM-DD. Default: everything ahead.") }),
    run: async ({ from, to }) => {
      const start = from ? parseDay(from) : today();
      let q = admin.from("availability_windows").select("starts_at,ends_at,note").gte("ends_at", dayBounds(start)[0]).order("starts_at");
      if (to) q = q.lt("starts_at", dayBounds(parseDay(to))[1]);
      const { data } = await q;
      if (!data?.length) return `Nothing on the schedule from ${start}${to ? " to " + to : ""}. Today is ${today()}.`;
      const days = [...new Set(data.map((w: any) => ctDay(w.starts_at)))];
      return `Today is ${today()}. Shared schedule (both free):\n` + days.map((day) => `- ${ctDayLabel(day)} (${day}): ${data.filter((w: any) => ctDay(w.starts_at) === day).map((w: any) => `${ctTime(w.starts_at)} to ${ctTime(w.ends_at)}`).join(", ")}`).join("\n");
    },
  },
  {
    name: "set_availability", title: "Set meeting availability", annotations: RW,
    description: "Add Eric's or Austin's free times to the ONE shared meeting schedule. The schedule only holds times when both of them are free, so this merges: on a date that already has times, it keeps only the overlap with what you pass (e.g. schedule 9-11 + 'free 9-10:30' becomes 9-10:30). On a date that's closed inside the schedule's range (nobody free), it stays closed. Dates past the end of the schedule are added as given. Only use replace=true when both Eric and Austin have agreed on that day's exact times. Dates YYYY-MM-DD (work them out from today's date); times like 9:00 AM or 14:30, Central. Report back what changed.",
    inputSchema: S({
      who: str("Who is giving their availability: Eric or Austin"),
      windows: { type: "array", description: "Times this person is free", items: S({ date: str("YYYY-MM-DD"), start: str("Start time, e.g. 9:00 AM"), end: str("End time, e.g. 2:00 PM") }, ["date", "start", "end"]) },
      replace: { type: "boolean", description: "Set these dates to exactly these times instead of merging. Only when both have agreed. Default false." },
    }, ["who", "windows"]),
    run: async ({ who, windows, replace = false }) => {
      const t = await teammate(who);
      if (!Array.isArray(windows) || !windows.length) throw new Error("Give at least one window (date, start, end).");
      const rows = windows.map((w: any) => {
        const day = parseDay(w.date), a = parseClock(w.start), b = parseClock(w.end);
        if (b <= a) throw new Error(`${w.date}: the end (${w.end}) has to be after the start (${w.start}).`);
        return { day, a: ctInstant(day, a).getTime(), b: ctInstant(day, b).getTime() };
      });
      const past = rows.find((r) => r.b < Date.now());
      if (past) throw new Error(`${past.day} is already over. Only future times can be added.`);
      const { data: last } = await admin.from("availability_windows").select("starts_at").order("starts_at", { ascending: false }).limit(1).maybeSingle();
      const lastDay = last ? ctDay(last.starts_at) : null;
      const show = (ws: number[][]) => ws.length ? ws.map(([a, b]) => `${ctTime(new Date(a).toISOString())} to ${ctTime(new Date(b).toISOString())}`).join(", ") : "closed";
      const out: string[] = [];
      for (const day of [...new Set(rows.map((r) => r.day))].sort()) {
        const mine = rows.filter((r) => r.day === day).map((r) => [r.a, r.b]);
        const [lo, hi] = dayBounds(day);
        const { data: ex } = await admin.from("availability_windows").select("id,starts_at,ends_at").gte("starts_at", lo).lt("starts_at", hi).order("starts_at");
        const have = (ex || []).map((w: any) => [new Date(w.starts_at).getTime(), new Date(w.ends_at).getTime()]);
        let next: number[][];
        let why = "";
        if (replace) { next = mine; why = " (replaced)"; }
        else if (have.length) next = have.flatMap(([a, b]) => mine.map(([c, d]) => [Math.max(a, c), Math.min(b, d)])).filter(([a, b]) => b - a >= 30 * 60e3);
        else if (lastDay && day <= lastDay) { out.push(`- ${ctDayLabel(day)}: stays closed. Nobody else is free that day on the schedule. If you've both agreed, set it again with replace.`); continue; }
        else { next = mine; why = " (new day, waiting on the other person to merge)"; }
        const before = show(have), after = show(next);
        if (before === after && !replace) { out.push(`- ${ctDayLabel(day)}: no change (${after})`); continue; }
        if (ex?.length) { const { error } = await admin.from("availability_windows").delete().in("id", ex.map((w: any) => w.id)); if (error) throw new Error(error.message); }
        if (next.length) { const { error } = await admin.from("availability_windows").insert(next.map(([a, b]) => ({ starts_at: new Date(a).toISOString(), ends_at: new Date(b).toISOString(), owner: t.email, note: `Set by ${t.name}` }))); if (error) throw new Error(error.message); }
        out.push(`- ${ctDayLabel(day)}: ${have.length ? before + " → " : ""}${after}${why}`);
      }
      return `Updated the shared schedule from ${t.name}'s times:\n${out.join("\n")}`;
    },
  },
  {
    name: "clear_availability", title: "Close days on the schedule", annotations: DEL,
    description: "Close one date or a range on the shared meeting schedule (Eric or Austin can't meet those days), so prospects can't book them. Since the schedule only holds times both are free, this closes it for both.",
    inputSchema: S({ who: str("Who can't make it: Eric or Austin"), from: str("First date to close, YYYY-MM-DD"), to: str("Last date to close, YYYY-MM-DD. Omit for just the first date.") }, ["who", "from"]),
    run: async ({ who, from, to }) => {
      const t = await teammate(who);
      const a = parseDay(from), b = to ? parseDay(to) : a;
      if (b < a) throw new Error("The last date has to be on or after the first date.");
      const { data, error } = await admin.from("availability_windows").delete().gte("starts_at", dayBounds(a)[0]).lt("starts_at", dayBounds(b)[1]).select("id");
      if (error) throw new Error(error.message);
      return `Closed ${a === b ? ctDayLabel(a) : `${ctDayLabel(a)} through ${ctDayLabel(b)}`} for ${t.name} (${data?.length || 0} window${data?.length === 1 ? "" : "s"} removed).`;
    },
  },
  {
    name: "search", title: "Search HQ", annotations: RO,
    description: "Search Storygrain HQ (the CRM) for companies, people and deals by name, email or keyword. Returns ids to pass to fetch.",
    inputSchema: S({ query: str("What to look for") }, ["query"]),
    run: async ({ query }) => {
      const q = clean(query).replace(/[,()%*\\]/g, " ").trim();
      if (!q) return { results: [] };
      const [cos, ppl, notes] = await Promise.all([
        admin.from("companies").select("id,name,domain").or(`name.ilike.%${q}%,domain.ilike.%${q}%,description.ilike.%${q}%`).limit(10),
        admin.from("people").select("name,email,company_id,companies(id,name)").or(`name.ilike.%${q}%,email.ilike.%${q}%`).limit(10),
        admin.from("notes").select("title,company_id,companies(id,name)").or(`title.ilike.%${q}%,body.ilike.%${q}%`).not("company_id", "is", null).limit(10),
      ]);
      const seen = new Map<string, any>();
      (cos.data || []).forEach((c: any) => seen.set(c.id, { id: c.id, title: c.name, url: coUrl(c.id) }));
      (ppl.data || []).forEach((p: any) => p.companies && !seen.has(p.companies.id) && seen.set(p.companies.id, { id: p.companies.id, title: `${p.companies.name} (contact: ${p.name})`, url: coUrl(p.companies.id) }));
      (notes.data || []).forEach((n: any) => n.companies && !seen.has(n.companies.id) && seen.set(n.companies.id, { id: n.companies.id, title: `${n.companies.name} (note: ${n.title})`, url: coUrl(n.companies.id) }));
      return { results: [...seen.values()].slice(0, 15) };
    },
  },
  {
    name: "fetch", title: "Open a company", annotations: RO,
    description: "Get everything HQ knows about one company: deal, stage history, people, tasks, meetings, deliverables, notes (with note ids) and recent email. Pass an id from search or a company name.",
    inputSchema: S({ id: str("Company id from search, or the company name") }, ["id"]),
    run: async ({ id }) => { const co = await findCompany(id); return { id: co.id, title: co.name, text: await companyText(co), url: coUrl(co.id), metadata: { source: "Storygrain HQ" } }; },
  },
  {
    name: "pipeline", title: "Pipeline", annotations: RO,
    description: "All deals grouped by stage, with package, value, last contact and next step. Use for 'where do things stand' questions.",
    inputSchema: S({ include_closed: { type: "boolean", description: "Also list Signed, Active Client and Lost deals. Default true." } }),
    run: async ({ include_closed = true }) => {
      const { data } = await admin.from("deals").select("name,stage,package,value,last_contacted,next_step,lead_source,lost_reason,company_id").order("updated_at", { ascending: false });
      const L: string[] = [];
      for (const st of (include_closed ? STAGES : OPEN)) {
        const ds = (data || []).filter((d: any) => d.stage === st);
        if (!ds.length) continue;
        L.push(`## ${st} (${ds.length})`, ...ds.map((d: any) => `- ${d.name}${d.package && d.package !== "Undecided" ? ` | ${d.package}` : ""}${d.value ? ` $${d.value}${d.package === "Website project" ? " one-time" : "/mo"}` : ""}${d.last_contacted ? ` | last contact ${d.last_contacted}` : ""}${d.next_step ? ` | next: ${d.next_step}` : ""}${d.lost_reason ? ` | lost: ${d.lost_reason}` : ""}`), "");
      }
      return L.join("\n") || "No deals yet.";
    },
  },
  {
    name: "list_tasks", title: "Tasks", annotations: RO,
    description: "Open tasks. By default: overdue and due in the next 7 days, for both Eric and Austin.",
    inputSchema: S({ who: str("Eric, Austin or Both. Omit for everyone.", { enum: ["Eric", "Austin", "Both"] }), days_ahead: { type: "integer", description: "How many days ahead to include. Default 7." } }),
    run: async ({ who, days_ahead = 7 }) => {
      const until = new Date(Date.now() + days_ahead * 864e5).toLocaleDateString("en-CA", { timeZone: TZ });
      let q = admin.from("tasks").select("title,due,assignee,companies(id,name)").eq("done", false).lte("due", until).order("due");
      if (who) q = q.eq("assignee", who);
      const { data } = await q;
      const t = today();
      return (data || []).map((x: any) => `- ${x.due}${x.due < t ? " (OVERDUE)" : x.due === t ? " (today)" : ""}: ${x.title}${x.companies ? ` [${x.companies.name}]` : ""} — ${x.assignee || "Both"}`).join("\n") || "Nothing due.";
    },
  },
  {
    name: "upcoming_meetings", title: "Upcoming meetings", annotations: RO,
    description: "Booked meetings in the next N days (default 14), with company and address.",
    inputSchema: S({ days: { type: "integer", description: "Days ahead. Default 14." } }),
    run: async ({ days = 14 }) => {
      const { data } = await admin.from("bookings").select("starts_at,name,title,address,source,companies(name)").eq("status", "booked").gte("starts_at", new Date().toISOString()).lte("starts_at", new Date(Date.now() + days * 864e5).toISOString()).order("starts_at");
      return (data || []).map((b: any) => `- ${fmtWhen(b.starts_at)}: ${b.companies?.name || b.title || b.name}${b.name ? ` with ${b.name}` : ""}${b.address ? ` at ${b.address}` : ""}`).join("\n") || "No meetings booked.";
    },
  },
  {
    name: "outreach_status", title: "Outreach status", annotations: RO,
    description: "Cold outreach sequences: whether sending is on, how many people are active, replied, bounced, and recent replies.",
    inputSchema: S({}),
    run: async () => {
      const [{ data: seqs }, { data: enr }, { data: rep }] = await Promise.all([
        admin.from("sequences").select("id,name,sending_enabled,archived_at,sequence_steps(position)").is("archived_at", null),
        admin.from("enrollments").select("sequence_id,status,steps_sent"),
        admin.from("emails").select("subject,snippet,sent_at,people(name),companies(name)").eq("direction", "received").order("sent_at", { ascending: false }).limit(8),
      ]);
      const L = (seqs || []).map((s: any) => { const e = (enr || []).filter((x: any) => x.sequence_id === s.id); const c = (st: string) => e.filter((x: any) => x.status === st).length;
        return `- ${s.name}: sending ${s.sending_enabled ? "ON" : "off"}, ${s.sequence_steps.length} emails | ${c("active")} active, ${c("replied")} replied, ${c("exited")} bounced/unsubscribed, ${c("finished")} finished`; });
      L.push("", "Recent replies:", ...(rep || []).map((m: any) => `- ${m.sent_at.slice(0, 10)} ${m.people?.name || "?"}${m.companies ? ` (${m.companies.name})` : ""}: ${m.subject || ""}`));
      return L.join("\n");
    },
  },
  {
    name: "recent_activity", title: "Recent activity", annotations: RO,
    description: "What happened across all companies in the last N days (default 7): notes, touches, stage changes, replies, meetings booked.",
    inputSchema: S({ days: { type: "integer", description: "Days back. Default 7." } }),
    run: async ({ days = 7 }) => {
      const since = new Date(Date.now() - days * 864e5).toISOString();
      const [n, h, e, b] = await Promise.all([
        admin.from("notes").select("title,created_at,created_by,companies(name)").gte("created_at", since),
        admin.from("deal_stage_history").select("from_stage,to_stage,changed_at,changed_by,deals(name)").gte("changed_at", since).neq("changed_by", "Imported"),
        admin.from("emails").select("subject,sent_at,companies(name),people(name)").eq("direction", "received").gte("sent_at", since),
        admin.from("bookings").select("starts_at,created_at,companies(name),name").gte("created_at", since),
      ]);
      const ev: [string, string][] = [];
      (n.data || []).forEach((x: any) => ev.push([x.created_at, `${TOUCHES.includes(x.title) ? "Touch" : "Note"} on ${x.companies?.name || "?"}: ${x.title}${x.created_by ? " (" + x.created_by + ")" : ""}`]));
      (h.data || []).forEach((x: any) => ev.push([x.changed_at, `${x.deals?.name || "?"} moved ${x.from_stage || "new"} → ${x.to_stage}${x.changed_by ? " (" + x.changed_by + ")" : ""}`]));
      (e.data || []).forEach((x: any) => ev.push([x.sent_at, `Reply from ${x.people?.name || "?"}${x.companies ? " (" + x.companies.name + ")" : ""}: ${x.subject || ""}`]));
      (b.data || []).forEach((x: any) => ev.push([x.created_at, `Meeting booked with ${x.companies?.name || x.name} for ${fmtWhen(x.starts_at)}`]));
      return ev.sort((a, b) => b[0].localeCompare(a[0])).map(([t, s]) => `- ${t.slice(0, 10)} ${s}`).join("\n") || "Nothing logged.";
    },
  },
  {
    name: "add_note", title: "Add a note", annotations: RW,
    description: "Add a note to a company's timeline in HQ. Use for meeting notes, call summaries or anything worth remembering.",
    inputSchema: S({ company: str("Company name or id"), title: str("Short title"), body: str("The note. Markdown is fine.") }, ["company", "title"]),
    run: async ({ company, title, body }) => {
      const co = await findCompany(company); const deal = await dealOf(co.id);
      await admin.from("notes").insert({ company_id: co.id, deal_id: deal?.id || null, title: clean(title), body: clean(body) || null, created_by: BY });
      return `Added "${clean(title)}" to ${co.name}. ${coUrl(co.id)}`;
    },
  },
  {
    name: "edit_note", title: "Edit a note", annotations: RW,
    description: "Change a note on a company's timeline. Find the note by its id (shown by fetch) or its title. Either replace the title and/or whole body, or swap one piece of text for another with find/replace (empty replace removes it).",
    inputSchema: S({ company: str("Company name or id"), note: str("Note id or title"), title: str("New title"), body: str("New full body (replaces the old one)"),
      find: str("Exact text to change inside the body"), replace: str("What to put in its place. Empty removes the text.") }, ["company", "note"]),
    run: async ({ company, note, title, body, find, replace }) => {
      const { co, note: n } = await findNote(company, note);
      const patch: any = {};
      if (title !== undefined && clean(title)) patch.title = clean(title);
      if (body !== undefined) patch.body = clean(body) || null;
      if (find !== undefined && find !== "") {
        const cur = patch.body ?? n.body ?? "";
        if (!cur.includes(find)) throw new Error(`That text isn't in "${n.title}".`);
        patch.body = cur.split(find).join(replace ?? "").replace(/\n{3,}/g, "\n\n").trim() || null;
      }
      if (!Object.keys(patch).length) return "Nothing to change.";
      const { error } = await admin.from("notes").update(patch).eq("id", n.id);
      if (error) throw new Error(error.message);
      return `Updated "${patch.title || n.title}" on ${co.name}. ${coUrl(co.id)}`;
    },
  },
  {
    name: "delete_note", title: "Delete a note", annotations: DEL,
    description: "Delete a note from a company's timeline. Find it by id (shown by fetch) or title. This can't be undone, so confirm with the user first.",
    inputSchema: S({ company: str("Company name or id"), note: str("Note id or title") }, ["company", "note"]),
    run: async ({ company, note }) => {
      const { co, note: n } = await findNote(company, note);
      const { error } = await admin.from("notes").delete().eq("id", n.id);
      if (error) throw new Error(error.message);
      return `Deleted "${n.title}" from ${co.name}.`;
    },
  },
  {
    name: "add_task", title: "Add a task", annotations: RW,
    description: "Create a task in HQ, tied to a company. Due date is YYYY-MM-DD (defaults to tomorrow).",
    inputSchema: S({ title: str("What needs doing"), company: str("Company name or id"), due: str("YYYY-MM-DD"), assignee: str("Eric, Austin or Both", { enum: ["Eric", "Austin", "Both"] }) }, ["title", "company"]),
    run: async ({ title, company, due, assignee = "Both" }) => {
      const co = await findCompany(company); const deal = await dealOf(co.id);
      const d = /^\d{4}-\d{2}-\d{2}$/.test(clean(due)) ? clean(due) : new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: TZ });
      await admin.from("tasks").insert({ title: clean(title), company_id: co.id, deal_id: deal?.id || null, due: d, assignee, created_by: BY });
      return `Task added for ${assignee === "Both" ? "both of you" : assignee}, due ${d}: ${clean(title)} [${co.name}]`;
    },
  },
  {
    name: "log_touch", title: "Log a touch", annotations: RW,
    description: "Record that someone reached out to a company outside email (call, text, in person, social DM, voicemail). Bumps the touch count and last contact date.",
    inputSchema: S({ company: str("Company name or id"), kind: str("How", { enum: TOUCHES }), note: str("What happened (optional)") }, ["company", "kind"]),
    run: async ({ company, kind, note }) => {
      const co = await findCompany(company); const deal = await dealOf(co.id);
      await admin.from("notes").insert({ company_id: co.id, deal_id: deal?.id || null, title: kind, body: clean(note) || null, created_by: BY });
      if (deal) await admin.from("deals").update({ times_contacted: (deal.times_contacted || 0) + 1, last_contacted: today() }).eq("id", deal.id);
      return `Logged a ${kind.toLowerCase()} for ${co.name}${deal ? ` (now ${(deal.times_contacted || 0) + 1} touches)` : ""}.`;
    },
  },
  {
    name: "create_company", title: "Create a company", annotations: RW,
    description: "Add a new company to HQ, optionally with its main contact and a deal. Checks for duplicates first. Use stage Lead if they're interested, or leave stage empty for no deal yet (companies we're only cold-emailing don't get a deal).",
    inputSchema: S({ name: str("Company name"), website: str("Website or domain"), address: str("Street address"), phone: str("Phone"), about: str("What they do"),
      contact_name: str("Main contact's name"), contact_email: str("Main contact's email"), contact_title: str("Main contact's title"), contact_phone: str("Main contact's phone"),
      stage: str("Deal stage. Omit for no deal.", { enum: STAGES.filter((x) => x !== "Lost") }), package: str("Package", { enum: PKGS }),
      lead_source: str("Where they came from", { enum: SOURCES }), brought_in_by: str("Eric or Austin", { enum: ["Eric", "Austin"] }), next_step: str("Next step"),
      contact_personal_opener: str("Personal first line for the contact's outreach (used as {{personal_note}})"), sequence: str("Outreach sequence to add the contact to right away, e.g. Cold Outreach (Austin)") }, ["name"]),
    run: async (a) => {
      const name = clean(a.name);
      const domain = clean(a.website).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || null;
      const { data: all } = await admin.from("companies").select("id,name,domain");
      const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
      const dup = (all || []).find((c: any) => norm(c.name) === norm(name) || (domain && (c.domain || "").toLowerCase().replace(/^www\./, "") === domain));
      if (dup) throw new Error(`${dup.name} is already in HQ (${coUrl(dup.id)}). Use fetch to see it, or add_person / update_deal to change it.`);
      const { data: co, error } = await admin.from("companies").insert({ name, domain, address: clean(a.address) || null, phone: clean(a.phone) || null, description: clean(a.about) || null, created_by: BY }).select("id,name").single();
      if (error) throw new Error(error.message);
      const out = [`Created ${co.name}.`];
      let personId: string | null = null;
      if (clean(a.contact_name) || clean(a.contact_email)) {
        personId = await upsertPerson(co.id, { name: a.contact_name, email: a.contact_email, title: a.contact_title, phone: a.contact_phone });
        if (clean(a.contact_personal_opener)) await admin.from("people").update({ personal_opener: clean(a.contact_personal_opener) }).eq("id", personId);
        out.push(`Added ${clean(a.contact_name) || clean(a.contact_email)} as the contact${clean(a.contact_personal_opener) ? ", with their personal opener" : ""}.`);
      }
      if (a.stage) {
        const { data: deal, error: de } = await admin.from("deals").insert({ name, company_id: co.id, stage: a.stage, package: a.package || "Undecided", lead_source: a.lead_source || null, brought_in_by: a.brought_in_by || null, next_step: clean(a.next_step) || null, times_contacted: 0, created_by: BY }).select("id").single();
        if (de) throw new Error(`Company created, but the deal failed: ${de.message}`);
        if (personId) await admin.from("deal_people").insert({ deal_id: deal.id, person_id: personId });
        out.push(`Deal started in ${a.stage}.`);
      }
      if (clean(a.sequence)) {
        if (!personId) out.push("Not added to a sequence: there's no contact with an email.");
        else { const { data: pe } = await admin.from("people").select("*, companies(id,name)").eq("id", personId).single(); out.push(await enroll(pe, a.sequence, a.brought_in_by || BY)); }
      }
      return `${out.join(" ")} ${coUrl(co.id)}`;
    },
  },
  {
    name: "update_company", title: "Update a company", annotations: RW,
    description: "Change details on a company that's already in HQ: address, phone, website, area, description or social links. Only the fields you pass change.",
    inputSchema: S({ company: str("Company name or id"), name: str("New company name"), website: str("Website or domain"), address: str("Street address"), phone: str("Phone"), area: str("City or area, e.g. Gretna, NE"), about: str("What they do"),
      instagram: str("Instagram link"), facebook: str("Facebook link"), tiktok: str("TikTok link"), linkedin: str("LinkedIn link"), youtube: str("YouTube link") }, ["company"]),
    run: async (a) => {
      const co = await findCompany(a.company);
      const map: Record<string, string> = { name: "name", website: "domain", address: "address", phone: "phone", area: "location", about: "description", instagram: "instagram", facebook: "facebook", tiktok: "tiktok", linkedin: "linkedin", youtube: "youtube" };
      const patch: any = {};
      for (const [k, col] of Object.entries(map)) if (a[k] !== undefined) patch[col] = clean(a[k]) || null;
      if (patch.domain) patch.domain = patch.domain.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
      if (!Object.keys(patch).length) return "Nothing to change.";
      const { error } = await admin.from("companies").update(patch).eq("id", co.id);
      if (error) throw new Error(error.message);
      return `Updated ${co.name}: ${Object.keys(patch).map((k) => k === "domain" ? "website" : k === "location" ? "area" : k === "description" ? "about" : k).join(", ")}. ${coUrl(co.id)}`;
    },
  },
  {
    name: "update_person", title: "Update a person", annotations: RW,
    description: "Change a contact's details, including their personal opener for outreach. Find them by email, or by name (add the company if the name is common). Only the fields you pass change.",
    inputSchema: S({ person: str("Their email or name"), company: str("Company name, to tell apart people with the same name"), name: str("New full name"), email: str("New email"), title: str("Job title"), phone: str("Phone"),
      personal_opener: str("Personal first line for outreach (used as {{personal_note}} in the first email). Empty clears it.") }, ["person"]),
    run: async (a) => {
      const pe = await findPerson(a.person, a.company);
      const patch: any = {};
      for (const k of ["name", "email", "title", "phone", "personal_opener"]) if (a[k] !== undefined) patch[k] = k === "email" ? (clean(a[k]).toLowerCase() || null) : (clean(a[k]) || null);
      if (!Object.keys(patch).length) return "Nothing to change.";
      const { error } = await admin.from("people").update(patch).eq("id", pe.id);
      if (error) throw new Error(error.message);
      return `Updated ${patch.name || pe.name}${pe.companies ? " (" + pe.companies.name + ")" : ""}: ${Object.keys(patch).map((k) => k.replace("_", " ")).join(", ")}.${pe.company_id ? " " + coUrl(pe.company_id) : ""}`;
    },
  },
  {
    name: "enroll_in_sequence", title: "Add to an outreach sequence", annotations: RW,
    description: "Add a person to a cold outreach sequence. Tells you when their first email will actually go out (or that sending is off). Won't add someone who's already in a sequence, replied before, or unsubscribed. Use outreach_status to see sequence names.",
    inputSchema: S({ person: str("Their email or name"), company: str("Company name, to tell apart people with the same name"), sequence: str("Sequence name, e.g. Cold Outreach (Austin)"),
      personal_opener: str("Optional: save a personal first line for them before adding"), requested_by: str("Who asked", { enum: ["Eric", "Austin"] }) }, ["person", "sequence"]),
    run: async (a) => {
      let pe = await findPerson(a.person, a.company);
      if (clean(a.personal_opener)) { await admin.from("people").update({ personal_opener: clean(a.personal_opener) }).eq("id", pe.id); pe = { ...pe, personal_opener: clean(a.personal_opener) }; }
      return await enroll(pe, a.sequence, a.requested_by || BY);
    },
  },
  {
    name: "add_person", title: "Add a person", annotations: RW,
    description: "Add a contact to a company that's already in HQ (or update their details if the email already exists). Can also save their personal opener and add them to an outreach sequence in the same step.",
    inputSchema: S({ company: str("Company name or id"), name: str("Full name"), email: str("Email"), title: str("Job title"), phone: str("Phone"),
      personal_opener: str("A personal first line for outreach (used as {{personal_note}} in the first email)"), sequence: str("Outreach sequence to add them to, e.g. Cold Outreach (Austin)"), requested_by: str("Who asked", { enum: ["Eric", "Austin"] }) }, ["company", "name"]),
    run: async (a) => {
      const co = await findCompany(a.company);
      const id = await upsertPerson(co.id, a);
      if (clean(a.personal_opener)) await admin.from("people").update({ personal_opener: clean(a.personal_opener) }).eq("id", id);
      const deal = await dealOf(co.id);
      if (deal) { const { data: link } = await admin.from("deal_people").select("person_id").eq("deal_id", deal.id).eq("person_id", id).maybeSingle(); if (!link) await admin.from("deal_people").insert({ deal_id: deal.id, person_id: id }); }
      let msg = `Added ${clean(a.name)} to ${co.name}${clean(a.personal_opener) ? " with their personal opener" : ""}. ${coUrl(co.id)}`;
      if (clean(a.sequence)) { const { data: pe } = await admin.from("people").select("*, companies(id,name)").eq("id", id).single(); msg += " " + await enroll(pe, a.sequence, a.requested_by || BY); }
      return msg;
    },
  },
  {
    name: "update_deal", title: "Update a deal", annotations: RW,
    description: "Change a company's deal stage, next step or package. Moving to Lost requires lost_reason.",
    inputSchema: S({ company: str("Company name or id"), stage: str("New stage", { enum: STAGES }), next_step: str("New next step"), package: str("Package", { enum: PKGS }),
      lost_reason: str("Required when stage is Lost", { enum: LOST }), lost_note: str("Optional detail when Lost") }, ["company"]),
    run: async ({ company, stage, next_step, package: pkg, lost_reason, lost_note }) => {
      const co = await findCompany(company); const deal = await dealOf(co.id);
      if (!deal) throw new Error(`${co.name} has no deal yet. Create one in HQ first.`);
      const patch: any = {};
      if (stage) { if (stage === "Lost" && !lost_reason) throw new Error(`Say why it was lost: ${LOST.join(", ")}.`); patch.stage = stage; if (stage === "Lost") Object.assign(patch, { lost_reason, lost_note: clean(lost_note) || null, lost_at: new Date().toISOString() }); }
      if (next_step !== undefined) patch.next_step = clean(next_step) || null;
      if (pkg) patch.package = pkg;
      if (!Object.keys(patch).length) return "Nothing to change.";
      const { error } = await admin.from("deals").update(patch).eq("id", deal.id);
      if (error) throw new Error(error.message);
      if (stage && stage !== deal.stage) await admin.from("deal_stage_history").update({ changed_by: BY }).eq("deal_id", deal.id).eq("to_stage", stage).gte("changed_at", new Date(Date.now() - 60e3).toISOString());
      return `Updated ${co.name}: ${Object.entries(patch).filter(([k]) => !["lost_at"].includes(k)).map(([k, v]) => `${k.replace("_", " ")} → ${v}`).join(", ")}.`;
    },
  },
];

const INSTRUCTIONS = `Storygrain HQ connector v${VERSION}. If someone asks which version they have or whether they need to update, call connector_version. Storygrain HQ is the CRM for Storygrain Creative, a two-person content studio (Eric Wendt and Austin Asay) in the Omaha area. Every company is the hub: its deal, people, tasks, meetings, deliverables, notes and email. Deal stages: ${STAGES.join(" → ")}. Companies we are cold-emailing have no deal yet; one is created at Lead when they reply, book or fill out a website form. Content packages are monthly; Website project values are a one-time fee. Use search then fetch to look things up. If a company isn't in HQ yet, create it with create_company before adding notes or tasks. Notes can be changed with edit_note and removed with delete_note (confirm deletes first). To start outreach: create_company (or add_person) with the contact's personal opener and a sequence, or use enroll_in_sequence; the reply says when the first email goes out. Fix company or contact details with update_company and update_person. Meeting availability is ONE shared schedule of times when Eric and Austin are both free (that's what prospects can book). When either says when they're free, call set_availability: it merges their times with what's already there and keeps only the overlap, so either person can narrow the other's times. Work out real YYYY-MM-DD dates from today's date first. Check it with list_availability; close days with clear_availability. Write tools add to HQ immediately, so confirm the company before writing. Times are US Central.`;

// ---------- JSON-RPC ----------
async function handle(msg: any) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null; // notification
  const ok = (result: any) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  try {
    if (method === "initialize") return ok({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "storygrain-hq", title: "Storygrain HQ", version: VERSION }, instructions: INSTRUCTIONS });
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
    if (method === "resources/list") return ok({ resources: [] });
    if (method === "prompts/list") return ok({ prompts: [] });
    if (method === "tools/call") {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return fail(-32602, `Unknown tool ${params?.name}`);
      try {
        const out = await tool.run(params?.arguments || {});
        const text = typeof out === "string" ? out : JSON.stringify(out);
        return ok({ content: [{ type: "text", text }], ...(typeof out === "object" ? { structuredContent: out } : {}) });
      } catch (err) {
        return ok({ content: [{ type: "text", text: String((err as Error).message || err) }], isError: true });
      }
    }
    return fail(-32601, `Method not found: ${method}`);
  } catch (err) {
    return fail(-32603, String(err));
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const token = new URL(req.url).pathname.split("/").filter(Boolean).pop() || "";
  const { data: s } = await admin.from("app_secrets").select("value").eq("key", "mcp_token").maybeSingle();
  if (!s?.value || token !== s.value) return new Response("Not found", { status: 404, headers: cors });
  if (req.method === "GET") return new Response("Method not allowed", { status: 405, headers: { ...cors, allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204, headers: cors });
  let body: any;
  try { body = await req.json(); } catch { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers: cors }); }
  const batch = Array.isArray(body);
  const replies = (await Promise.all((batch ? body : [body]).map(handle))).filter(Boolean);
  if (!replies.length) return new Response(null, { status: 202, headers: cors });
  const headers = { ...cors, "content-type": "application/json" } as Record<string, string>;
  if (!batch && body.method === "initialize") headers["mcp-session-id"] = crypto.randomUUID();
  return new Response(JSON.stringify(batch ? replies : replies[0]), { headers });
});
