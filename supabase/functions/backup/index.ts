// Nightly backup: every HQ table to one JSON file in the private 'backups' bucket. Keeps 30 days.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TABLES = ["companies", "people", "deals", "deal_people", "deal_stage_history", "notes", "tasks", "sequences", "sequence_steps", "enrollments", "emails", "inbox_items", "availability_windows", "booking_links", "bookings", "places", "trips", "deliverables", "mileage_rates", "team_members"];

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
    await admin.from("system_status").upsert({ key: "backup", ok: true, detail: `Saved hq-${day}.json (${total} records, ${Math.round(body.length / 1024)} KB)`, updated_at: new Date().toISOString() });
    return Response.json({ ok: true, file: `hq-${day}.json`, counts, removed: old });
  } catch (err) {
    await admin.from("system_status").upsert({ key: "backup", ok: false, detail: String(err).slice(0, 300), updated_at: new Date().toISOString() });
    return Response.json({ ok: false, error: String(err) }, { status: 500 });
  }
});
