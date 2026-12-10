// Driving miles for HQ trips: geocodes addresses (US Census first, OpenStreetMap fallback) and routes with OSRM.
// Callers: any HQ team member signed in, or the server itself with the cron token.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type, x-cron-token", "access-control-allow-methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const UA = "StorygrainHQ/1.0 (hello@storygrain.co)";

async function allowed(req: Request) {
  const ct = req.headers.get("x-cron-token");
  if (ct) {
    const { data } = await admin.from("app_secrets").select("value").eq("key", "cron_token").single();
    if (data?.value && data.value === ct) return true;
  }
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const { data } = await admin.auth.getUser(tok);
  const email = (data?.user?.email || "").toLowerCase();
  if (!email) return false;
  const { data: m } = await admin.from("team_members").select("email").eq("email", email).maybeSingle();
  return !!m;
}

const key = (a: string) => a.trim().toLowerCase().replace(/\s+/g, " ");
function clean(a: string) {
  return a.replace(/\n/g, ", ").replace(/,?\s*(united states( of america)?|usa|us)\s*$/i, "").replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
}
function noUnit(a: string) {
  return a.replace(/[,\s]+(unit|suite|ste|apt|apartment|bldg|building|#)\.?\s*[\w-]+/i, "").replace(/\s+/g, " ").trim();
}
async function census(q: string) {
  try {
    const u = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=" + encodeURIComponent(q);
    const r = await fetch(u);
    if (!r.ok) return { ok: false };
    const m = (await r.json())?.result?.addressMatches?.[0];
    return m ? { lat: m.coordinates.y, lng: m.coordinates.x, ok: true } : { ok: true };
  } catch { return { ok: false }; }
}
async function osm(q: string) {
  try {
    const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=" + encodeURIComponent(q), { headers: { "user-agent": UA } });
    if (!r.ok) return { ok: false };
    const j = await r.json();
    return j[0] ? { lat: +j[0].lat, lng: +j[0].lon, ok: true } : { ok: true };
  } catch { return { ok: false }; }
}
async function geocode(addr: string): Promise<{ lat: number; lng: number } | null> {
  const k = key(addr);
  if (!k) return null;
  const { data: pl } = await admin.from("places").select("lat,lng,address");
  const p = (pl || []).find((x) => key(x.address) === k && x.lat != null);
  if (p) return { lat: p.lat, lng: p.lng };
  const { data: hit } = await admin.from("geocache").select("*").eq("address_key", k).maybeSingle();
  if (hit?.found) return { lat: hit.lat, lng: hit.lng };
  const c = clean(addr), n = noUnit(c);
  let allAnswered = true;
  for (const q of [...new Set([c, n])]) {
    for (const fn of [census, osm]) {
      const r: any = await fn(q);
      if (!r.ok) allAnswered = false;
      if (r.lat != null) {
        await admin.from("geocache").upsert({ address_key: k, address: addr, lat: r.lat, lng: r.lng, found: true });
        return { lat: r.lat, lng: r.lng };
      }
    }
  }
  if (allAnswered) await admin.from("geocache").upsert({ address_key: k, address: addr, lat: null, lng: null, found: false });
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await allowed(req))) return json({ error: "Not allowed" }, 401);
  try {
    const { stops } = await req.json();
    if (!Array.isArray(stops) || stops.length < 2 || stops.length > 6) return json({ error: "Send 2 to 6 stops" }, 400);
    const pts = [];
    for (const s of stops) {
      const g = await geocode(String(s || ""));
      if (!g) return json({ miles: null, missing: s });
      pts.push(g);
    }
    const r = await fetch("https://router.project-osrm.org/route/v1/driving/" + pts.map((p) => `${p.lng},${p.lat}`).join(";") + "?overview=false", { headers: { "user-agent": UA } }).then((x) => x.json());
    const m = r.routes?.[0]?.distance;
    return json({ miles: m == null ? null : Math.round((m / 1609.344) * 10) / 10 });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
