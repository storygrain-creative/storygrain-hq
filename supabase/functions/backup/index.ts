// Nightly backup: every HQ table to one JSON file in the private 'backups' bucket, plus an offsite copy
// in the hello@ Google Drive folder "Storygrain HQ backups". Both keep 30 days.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TABLES = ["companies", "people", "deals", "deal_people", "deal_stage_history", "notes", "tasks", "sequences", "sequence_steps", "enrollments", "emails", "inbox_items", "availability_windows", "booking_links", "bookings", "places", "trips", "deliverables", "mileage_rates", "team_members", "talking_points", "client_plans", "client_users", "client_requests", "client_files", "shoots", "client_reports"];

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
    await admin.from("system_status").upsert({ key: "backup", ok: copied, detail: `Saved hq-${day}.json (${total} records, ${Math.round(body.length / 1024)} KB); ${copy}`, updated_at: new Date().toISOString() });
    return Response.json({ ok: true, file: `hq-${day}.json`, counts, removed: old, offsite: copy });
  } catch (err) {
    await admin.from("system_status").upsert({ key: "backup", ok: false, detail: String(err).slice(0, 300), updated_at: new Date().toISOString() });
    return Response.json({ ok: false, error: String(err) }, { status: 500 });
  }
});
