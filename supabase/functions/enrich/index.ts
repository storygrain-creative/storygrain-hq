// Finds a company's street address, phone and social links from its own website (and the map as a backup).
// Only fills empty fields. Never overwrites what's already in HQ.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type, x-cron-token", "access-control-allow-methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const UA = "Mozilla/5.0 (compatible; StorygrainHQ/1.0; +https://storygrain.co)";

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

async function get(url: string): Promise<string | null> {
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 8000);
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: c.signal });
    clearTimeout(t);
    if (!r.ok || !(r.headers.get("content-type") || "").includes("html")) return null;
    return (await r.text()).slice(0, 600_000);
  } catch { return null; }
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;|&#160;/g, " ").replace(/&#x27;/g, "'").replace(/&#8217;/g, "'");
const text = (html: string) => decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<br\s*\/?>/gi, ", ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");

const STATES = "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|Nebraska|Iowa|Kansas|Missouri|South Dakota|Minnesota";
const STREET = "St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court|Way|Pkwy|Parkway|Hwy|Highway|Plaza|Pl|Place|Cir|Circle|Ter|Terrace|Trl|Trail|Plz|Sq|Square|Loop";
const ADDR = new RegExp(`\\b(\\d{2,6}\\s+(?:[NSEW]\\.?\\s+)?[A-Za-z0-9.'\\- ]{2,40}?\\b(?:${STREET})\\b\\.?(?:\\s*(?:#|Suite|Ste\\.?|Unit|Apt)\\s*[\\w-]+)?)[,\\s]+([A-Za-z .'-]{2,30}?),?\\s+(${STATES})\\.?\\s+(\\d{5})(?:-\\d{4})?\\b`);

function fromJsonLd(html: string) {
  const out: any = {};
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: any; try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const stack = [data];
    while (stack.length) {
      const n = stack.pop();
      if (!n || typeof n !== "object") continue;
      if (Array.isArray(n)) { stack.push(...n); continue; }
      if (n["@graph"]) stack.push(n["@graph"]);
      const a = n.address;
      if (a && typeof a === "object" && !out.address) {
        const aa = Array.isArray(a) ? a[0] : a;
        if (aa?.streetAddress && aa?.addressLocality) out.address = `${aa.streetAddress}, ${aa.addressLocality}, ${aa.addressRegion || ""} ${aa.postalCode || ""}`.replace(/\s+/g, " ").replace(/ ,/g, ",").trim();
      } else if (typeof a === "string" && /\d{5}/.test(a) && !out.address) out.address = a;
      if (n.telephone && !out.phone) out.phone = String(n.telephone);
      if (n.sameAs) for (const u of [].concat(n.sameAs)) out.links = [...(out.links || []), String(u)];
      for (const v of Object.values(n)) if (v && typeof v === "object") stack.push(v);
    }
  }
  return out;
}

const SOCIAL: Record<string, RegExp> = {
  facebook: /https?:\/\/(?:www\.|m\.)?facebook\.com\/(?!sharer|share|dialog|plugins|tr\b|events\/|groups\/|login|policy|privacy|hashtag)[A-Za-z0-9.\-_/?=%]+/i,
  instagram: /https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|reel\/|explore|accounts|share)[A-Za-z0-9._]+/i,
  tiktok: /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9._]+/i,
  linkedin: /https?:\/\/(?:www\.)?linkedin\.com\/(?:company|in)\/[A-Za-z0-9\-_%]+/i,
  youtube: /https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/|user\/)[A-Za-z0-9\-_.]+/i,
};
function socials(html: string, extra: string[] = []) {
  const hrefs = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => decode(m[1])).concat(extra);
  const out: Record<string, string> = {};
  for (const [k, re] of Object.entries(SOCIAL)) {
    for (const h of hrefs) { const m = h.match(re); if (m) { out[k] = m[0].replace(/[/?]+$/, "").split("?")[0]; break; } }
  }
  return out;
}
function phoneFrom(html: string) {
  const tel = html.match(/href=["']tel:([+\d().\-\s]{10,20})["']/i);
  if (tel) return tel[1].trim();
  const m = text(html).match(/\(?\b(\d{3})\)?[\s.\-](\d{3})[\s.\-](\d{4})\b/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

async function mapLookup(name: string, location: string | null) {
  if (!location) return null;
  try {
    const q = `${name}, ${location}`;
    const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&countrycodes=us&q=" + encodeURIComponent(q), { headers: { "user-agent": "StorygrainHQ/1.0 (hello@storygrain.co)" } });
    if (!r.ok) return null;
    const j = (await r.json())[0];
    const a = j?.address;
    if (!a?.house_number || !a?.road) return null;
    return `${a.house_number} ${a.road}, ${a.city || a.town || a.village || ""}, ${a.state || ""} ${a.postcode || ""}`.replace(/\s+/g, " ").trim();
  } catch { return null; }
}

async function enrichOne(id: string) {
  const { data: co } = await admin.from("companies").select("*").eq("id", id).single();
  if (!co) return { id, error: "not found" };
  const found: any = {};
  const notes: string[] = [];
  if (co.domain) {
    const base = `https://${co.domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "")}`;
    const pages: string[] = [];
    const home = (await get(base)) ?? (await get(base.replace("https://", "https://www.")));
    if (home) pages.push(home); else notes.push("website didn't load");
    if (home) {
      const sub = [...home.matchAll(/href=["']([^"'#]*(?:contact|location|about|visit|find-us|hours)[^"'#]*)["']/gi)].map((m) => m[1]).slice(0, 3);
      for (const s of [...new Set(sub)]) {
        try { const u = new URL(s, base); if (u.hostname.replace(/^www\./, "") !== new URL(base).hostname.replace(/^www\./, "")) continue; const h = await get(u.toString()); if (h) pages.push(h); } catch { /* skip */ }
      }
    }
    for (const h of pages) {
      const ld = fromJsonLd(h);
      if (!found.address && ld.address) found.address = ld.address;
      if (!found.phone && ld.phone) found.phone = ld.phone;
      const s = socials(h, ld.links || []);
      for (const [k, v] of Object.entries(s)) if (!found[k]) found[k] = v;
      if (!found.address) { const m = text(h).match(ADDR); if (m) found.address = `${m[1].trim()}, ${m[2].trim()}, ${m[3]} ${m[4]}`.replace(/\s+/g, " "); }
      if (!found.phone) { const p = phoneFrom(h); if (p) found.phone = p; }
    }
  } else notes.push("no website");
  if (!found.address && !co.address) {
    const a = await mapLookup(co.name, co.location);
    if (a) { found.address = a; notes.push("address from map"); }
  }
  const patch: any = { enriched_at: new Date().toISOString() };
  if (found.address) found.address = found.address.replace(/^[^0-9]+/, "").replace(/^\d+\s+(\d+\s)/, "$1").trim();
  for (const k of ["address", "phone", "facebook", "instagram", "tiktok", "linkedin", "youtube"]) if (!co[k] && found[k]) patch[k] = found[k];
  const filled = Object.keys(patch).filter((k) => k !== "enriched_at");
  patch.enrich_note = filled.length ? `Found ${filled.join(", ")}${notes.length ? " (" + notes.join("; ") + ")" : ""}` : `Nothing new found${notes.length ? " (" + notes.join("; ") + ")" : ""}`;
  await admin.from("companies").update(patch).eq("id", id);
  return { id, name: co.name, filled, note: patch.enrich_note };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (!(await allowed(req))) return json({ error: "Not allowed" }, 401);
  try {
    const body = await req.json().catch(() => ({}));
    let ids: string[] = body.ids || (body.id ? [body.id] : []);
    if (body.missing) {
      const { data } = await admin.from("companies").select("id").is("enriched_at", null).order("name").limit(body.limit || 8);
      ids = (data || []).map((r) => r.id);
    }
    const results = [];
    for (const id of ids.slice(0, 10)) results.push(await enrichOne(id));
    return json({ results });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
