// Nightly backup: every HQ table to one JSON file in the private 'backups' bucket, plus an offsite copy
// in the hello@ Google Drive folder "Storygrain HQ backups". Both keep 30 days.
// It also rewrites a readable Google Sheet, "Storygrain HQ backup", in that folder: one tab each for companies,
// people, deals, clients, meetings, tasks, deliverables and notes, so the essentials can be looked up without HQ.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TABLES = ["companies", "people", "deals", "deal_people", "deal_stage_history", "notes", "tasks", "sequences", "sequence_steps", "enrollments", "emails", "inbox_items", "availability_windows", "booking_links", "bookings", "places", "trips", "deliverables", "mileage_rates", "team_members", "talking_points", "client_plans", "client_users", "client_requests", "client_files", "shoots", "client_reports", "expenses"];

const secret = async (k: string) => (await admin.from("app_secrets").select("value").eq("key", k).maybeSingle()).data?.value as string | undefined;
const FOLDER = "Storygrain HQ backups";

async function googleToken() {
  const refresh = await secret("gmail_refresh_token");
  if (!refresh) throw new Error("Google isn't connected");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token" }),
  }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed");
  return r.access_token as string;
}

async function drive(token: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers || {}) } });
  if (r.status === 204) return {};
  const j = await r.json();
  if (!r.ok) throw new Error(`Drive: ${JSON.stringify(j.error?.message || j)}`);
  return j;
}

// Copies the backup to Google Drive. Returns a note for the status line.
async function offsite(name: string, body: string, cutoff: string) {
  const scopes = (await secret("google_scopes")) || "";
  if (!/auth\/drive(\.file)?(\s|$)/.test(scopes)) return "Drive copy waiting on a Google reconnect";
  const token = await googleToken();
  const API = "https://www.googleapis.com/drive/v3/files";
  let folder = await secret("drive_backup_folder");
  if (folder) {
    const f = await drive(token, `${API}/${folder}?fields=id,trashed`).catch(() => null);
    if (!f || f.trashed) folder = undefined;
  }
  if (!folder) {
    const f = await drive(token, `${API}?fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: FOLDER, mimeType: "application/vnd.google-apps.folder" }) });
    folder = f.id as string;
    await admin.from("app_secrets").upsert({ key: "drive_backup_folder", value: folder, updated_at: new Date().toISOString() });
  }
  const q = encodeURIComponent(`'${folder}' in parents and trashed = false`);
  const { files = [] } = await drive(token, `${API}?q=${q}&fields=files(id,name)&pageSize=200`);
  const same = files.find((f: any) => f.name === name);
  const boundary = "hqbackup" + crypto.randomUUID();
  const meta = same ? {} : { name, parents: [folder] };
  const multipart = `--${boundary}\r\ncontent-type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\ncontent-type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  await drive(token, `https://www.googleapis.com/upload/drive/v3/files${same ? "/" + same.id : ""}?uploadType=multipart&fields=id`, {
    method: same ? "PATCH" : "POST", headers: { "content-type": `multipart/related; boundary=${boundary}` }, body: multipart,
  });
  const old = files.filter((f: any) => /^hq-\d{4}-\d{2}-\d{2}\.json$/.test(f.name) && f.name.slice(3, 13) < cutoff);
  for (const f of old) await drive(token, `${API}/${f.id}`, { method: "DELETE" });
  return "copied to Google Drive";
}

// The readable Sheet. Rewritten whole each night; Google's version history keeps earlier days.
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const ct = (iso?: string | null) => iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const cell = (v: unknown) => v == null ? "" : Array.isArray(v) ? v.join(", ") : String(v).slice(0, 45000);
function readable(t: Record<string, any[]>) {
  const co = new Map(t.companies.map((c: any) => [c.id, c.name]));
  const name = (id?: string) => (id && co.get(id)) || "";
  const byName = (a: any[], f: (x: any) => string) => [...a].sort((x, y) => f(x).localeCompare(f(y)));
  const now = new Date().toISOString(), today = now.slice(0, 10);
  return {
    Companies: [["Company", "Phone", "Address", "Website", "Location", "Instagram", "Facebook", "TikTok", "LinkedIn", "YouTube", "Tags", "Added"],
      ...byName(t.companies, (c) => c.name || "").map((c: any) => [c.name, c.phone, c.address, c.domain, c.location, c.instagram, c.facebook, c.tiktok, c.linkedin, c.youtube, c.tags, (c.created_at || "").slice(0, 10)])],
    People: [["Name", "Company", "Title", "Email", "Phone", "Notes"],
      ...byName(t.people, (p) => name(p.company_id) + p.name).map((p: any) => [p.name, name(p.company_id), p.title, p.email, p.phone, p.description])],
    Deals: [["Company", "Deal", "Stage", "Package", "Monthly value", "Next step", "Last contacted", "Times contacted", "Lead source", "Brought in by", "Lost reason"],
      ...byName(t.deals, (d) => name(d.company_id) || d.name || "").map((d: any) => [name(d.company_id), d.name, d.stage, d.package, d.value, d.next_step, d.last_contacted, d.times_contacted, d.lead_source, d.brought_in_by, d.lost_reason])],
    Clients: [["Company", "Package", "Monthly price", "Status", "Start date", "Minimum months", "Shoot hours", "Videos", "Photos", "Billing", "Test client"],
      ...byName(t.client_plans, (p) => name(p.company_id)).map((p: any) => [name(p.company_id), p.package, p.monthly_price, p.status, p.start_date, p.min_months, p.shoot_hours, p.videos_included, p.photos_included, p.stripe_subscription_id ? "Set up in Stripe" : "Not started", p.is_test ? "Yes" : ""])],
    Meetings: [["When (Central)", "Type", "Company", "Who", "Email", "Phone", "Where", "Status"],
      ...[...t.bookings.filter((b: any) => (b.ends_at || "") >= now && b.status !== "removed" && b.status !== "cancelled").map((b: any) => [b.starts_at, ct(b.starts_at), b.kind === "shoot" ? "Shoot" : "Meeting", name(b.company_id), b.name || b.title, b.email, b.phone, b.meet_url ? "Video call: " + b.meet_url : b.address, b.status]),
        ...t.shoots.filter((x: any) => (x.starts_at || "") >= now && x.status !== "Cancelled" && !x.booking_id).map((x: any) => [x.starts_at, ct(x.starts_at), `Shoot (${x.hours || "?"} hr)`, name(x.company_id), "", "", "", x.location, x.status])]
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map((r) => r.slice(1))],
    Tasks: [["Due", "Task", "Company", "For", "Created by"],
      ...t.tasks.filter((x: any) => !x.done).sort((a: any, b: any) => (a.due || "9999").localeCompare(b.due || "9999")).map((x: any) => [x.due, x.title, name(x.company_id), x.assignee, x.created_by])],
    Deliverables: [["Company", "Title", "Kind", "Stage", "Due", "Goes live", "Posted link", "Drive folder"],
      ...t.deliverables.filter((d: any) => d.stage !== "Archived").sort((a: any, b: any) => (name(a.company_id) + (a.post_date || a.due || "")).localeCompare(name(b.company_id) + (b.post_date || b.due || ""))).map((d: any) => [name(d.company_id), d.title, d.kind, d.stage, d.due, d.post_date, d.posted_url, d.drive_folder_url])],
    Notes: [["Date", "Company", "Title", "Note", "By"],
      ...[...t.notes].sort((a: any, b: any) => (b.created_at || "").localeCompare(a.created_at || "")).map((n: any) => [ct(n.created_at), name(n.company_id), n.title, n.body, n.created_by])],
    _stamp: `Last updated ${ct(now)} Central. Read-only copy of Storygrain HQ, rewritten every night. Edits here are overwritten.`,
    _today: today,
  } as Record<string, any>;
}
async function sheetsApi(token: string, url: string, body?: unknown) {
  const r = await fetch(url, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`Sheets: ${JSON.stringify(j.error?.message || j)}`);
  return j;
}
async function readableSheet(t: Record<string, any[]>) {
  const scopes = (await secret("google_scopes")) || "";
  if (!/auth\/drive(\s|$)/.test(scopes)) return "Sheet waiting on a Google reconnect";
  const token = await googleToken();
  const data = readable(t);
  const tabs = Object.keys(data).filter((k) => !k.startsWith("_"));
  let id = await secret("backup_sheet_id");
  if (id) {
    const f = await drive(token, `https://www.googleapis.com/drive/v3/files/${id}?fields=id,trashed`).catch(() => null);
    if (!f || f.trashed) id = undefined;
  }
  if (!id) {
    const made = await sheetsApi(token, SHEETS, { properties: { title: "Storygrain HQ backup" }, sheets: tabs.map((title) => ({ properties: { title, gridProperties: { frozenRowCount: 2 } } })) });
    id = made.spreadsheetId as string;
    await admin.from("app_secrets").upsert({ key: "backup_sheet_id", value: id, updated_at: new Date().toISOString() });
    const folder = await secret("drive_backup_folder");
    if (folder) await drive(token, `https://www.googleapis.com/drive/v3/files/${id}?addParents=${folder}&removeParents=root&fields=id`, { method: "PATCH" }).catch(() => null);
    // Bold header row on every tab.
    await sheetsApi(token, `${SHEETS}/${id}:batchUpdate`, { requests: made.sheets.map((s: any) => ({ repeatCell: { range: { sheetId: s.properties.sheetId, startRowIndex: 1, endRowIndex: 2 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold" } })) });
  } else {
    // Add any tab that's missing (if someone deleted one, or a new tab was added here).
    const meta = await sheetsApi(token, `${SHEETS}/${id}?fields=sheets.properties.title`);
    const have = new Set(meta.sheets.map((s: any) => s.properties.title));
    const missing = tabs.filter((x) => !have.has(x));
    if (missing.length) await sheetsApi(token, `${SHEETS}/${id}:batchUpdate`, { requests: missing.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 2 } } } })) });
  }
  await sheetsApi(token, `${SHEETS}/${id}/values:batchClear`, { ranges: tabs.map((x) => `'${x}'`) });
  await sheetsApi(token, `${SHEETS}/${id}/values:batchUpdate`, { valueInputOption: "RAW",
    data: tabs.map((x) => ({ range: `'${x}'!A1`, values: [[data._stamp], ...data[x].map((row: unknown[]) => row.map(cell))] })) });
  // Size the columns to fit, capped so long notes don't make one column huge.
  const after = await sheetsApi(token, `${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`);
  const ids = after.sheets.filter((x: any) => tabs.includes(x.properties.title)).map((x: any) => x.properties.sheetId);
  await sheetsApi(token, `${SHEETS}/${id}:batchUpdate`, { requests: ids.map((sheetId: number) => ({ autoResizeDimensions: { dimensions: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: 12 } } })) });
  // Column A would stretch to fit the long "Last updated" line, so it gets a fixed width; Notes' text column too.
  const named = after.sheets.filter((x: any) => tabs.includes(x.properties.title));
  const width = (sheetId: number, col: number, px: number) => ({ updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: col, endIndex: col + 1 }, properties: { pixelSize: px }, fields: "pixelSize" } });
  await sheetsApi(token, `${SHEETS}/${id}:batchUpdate`, { requests: [...named.map((x: any) => width(x.properties.sheetId, 0, 220)), ...named.filter((x: any) => x.properties.title === "Notes").map((x: any) => width(x.properties.sheetId, 3, 480))] });
  return `Sheet updated (https://docs.google.com/spreadsheets/d/${id})`;
}

async function all(table: string) {
  const rows: unknown[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from(table).select("*").range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

Deno.serve(async (req) => {
  const { data: tok } = await admin.from("app_secrets").select("value").eq("key", "cron_token").single();
  if (!tok?.value || req.headers.get("x-cron-token") !== tok.value) return new Response("Forbidden", { status: 403 });
  try {
    const out: Record<string, unknown[]> = {};
    const counts: Record<string, number> = {};
    for (const t of TABLES) { out[t] = await all(t); counts[t] = out[t].length; }
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const body = JSON.stringify({ taken_at: new Date().toISOString(), counts, tables: out });
    const { error } = await admin.storage.from("backups").upload(`hq-${day}.json`, new Blob([body], { type: "application/json" }), { upsert: true, contentType: "application/json" });
    if (error) throw new Error("Upload: " + error.message);
    const { data: files } = await admin.storage.from("backups").list("", { limit: 200, sortBy: { column: "name", order: "asc" } });
    const cutoff = new Date(Date.now() - 30 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const old = (files || []).filter((f) => /^hq-\d{4}-\d{2}-\d{2}\.json$/.test(f.name) && f.name.slice(3, 13) < cutoff).map((f) => f.name);
    if (old.length) await admin.storage.from("backups").remove(old);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    let copy: string, copied = true;
    try { copy = await offsite(`hq-${day}.json`, body, cutoff); }
    catch (err) { copy = "Google Drive copy failed: " + String(err).slice(0, 160); copied = false; }
    let sheet: string;
    try { sheet = await readableSheet(out as Record<string, any[]>); }
    catch (err) { sheet = "Readable Sheet failed: " + String(err).slice(0, 160); } // the real backup still counts as done
    copy = `${copy}; ${sheet}`;
    await admin.from("system_status").upsert({ key: "backup", ok: copied, detail: `Saved hq-${day}.json (${total} records, ${Math.round(body.length / 1024)} KB); ${copy}`, updated_at: new Date().toISOString() });
    return Response.json({ ok: true, file: `hq-${day}.json`, counts, removed: old, offsite: copy });
  } catch (err) {
    await admin.from("system_status").upsert({ key: "backup", ok: false, detail: String(err).slice(0, 300), updated_at: new Date().toISOString() });
    return Response.json({ ok: false, error: String(err) }, { status: 500 });
  }
});
