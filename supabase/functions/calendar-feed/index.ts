// Storygrain meetings as a calendar feed that Apple Calendar (or Google, Outlook) can subscribe to.
// URL: https://<project>.supabase.co/functions/v1/calendar-feed/<cal_token>   (token in app_secrets.cal_token)
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const HQ = "https://hq.storygrain.co";

const stamp = (d: string | Date) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: unknown) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// iCal lines must be folded at 75 octets
function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = []; let cur = "", len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

Deno.serve(async (req) => {
  const token = new URL(req.url).pathname.split("/").filter(Boolean).pop()?.replace(/\.ics$/, "") || "";
  const { data: s } = await admin.from("app_secrets").select("value").eq("key", "cal_token").maybeSingle();
  if (!s?.value || token !== s.value) return new Response("Not found", { status: 404 });

  const from = new Date(Date.now() - 60 * 864e5).toISOString(), to = new Date(Date.now() + 365 * 864e5).toISOString();
  const { data } = await admin.from("bookings").select("id,starts_at,ends_at,title,name,email,phone,address,notes,company_id,created_at,companies(name)")
    .eq("status", "booked").gte("starts_at", from).lte("starts_at", to).order("starts_at");

  const now = stamp(new Date());
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Storygrain//HQ//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Storygrain", "X-WR-TIMEZONE:America/Chicago", "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M"];
  for (const b of (data || []) as any[]) {
    const co = b.companies?.name;
    const summary = b.title || (co ? `Storygrain + ${co}` : `Storygrain meeting${b.name ? " with " + b.name : ""}`);
    const desc = [b.name && `With ${b.name}${b.email ? " (" + b.email + ")" : ""}${b.phone ? ", " + b.phone : ""}`, b.notes && `Notes: ${b.notes}`, b.company_id && `HQ: ${HQ}/#/companies/${b.company_id}`].filter(Boolean).join("\n");
    L.push("BEGIN:VEVENT", `UID:${b.id}@hq.storygrain.co`, `DTSTAMP:${now}`, `DTSTART:${stamp(b.starts_at)}`, `DTEND:${stamp(b.ends_at)}`,
      `SUMMARY:${esc(summary)}`, ...(b.address ? [`LOCATION:${esc(b.address)}`] : []), ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []),
      ...(b.company_id ? [`URL:${HQ}/#/companies/${b.company_id}`] : []),
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Storygrain meeting", "TRIGGER:-PT30M", "END:VALARM", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return new Response(L.map(fold).join("\r\n") + "\r\n", { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-cache" } });
});
