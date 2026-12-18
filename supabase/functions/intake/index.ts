// Website forms into HQ (replaces the Attio sync on storygrain.co).
//  contact        -> company + person, deal (new Lead or existing), note with their message, task for tomorrow
//  content-check  -> same, with their answers as the note
//  agreement      -> company's deal moves to Signed with package and value, signed PDF filed in Drive (Contracts / client), note, first planning meeting task
// Called by storygrain.co's Netlify function after Netlify has spam-checked the submission.
// It can only do what submitting the public website forms already does, so it needs no secret.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn|me|comcast|cox|proton|protonmail)\./i;
const PRICE: Record<string, number> = { Starter: 2000, Standard: 3500, Full: 6000 };
// What each package includes (same as HQ's plan defaults), used to set up the client's plan when they sign.
const INCLUDES: Record<string, any> = { Starter: { shoot_hours: 2, videos_included: 6, photos_included: 15 }, Standard: { shoot_hours: 4, videos_included: 10, photos_included: 30 }, Full: { shoot_hours: 8, videos_included: null, photos_included: null } };
const TZ = "America/Chicago";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const tomorrow = () => { const d = new Date(Date.now() + 864e5); return d.toLocaleDateString("en-CA", { timeZone: TZ }); };
// Business names match loosely: "Stahla Services, LLC" is the same company as "Stahla Services".
const key = (s: string) => String(s || "").toLowerCase().replace(/\b(llc|l\.l\.c|inc|incorporated|co|company|corp|corporation|ltd|pllc|the)\b\.?/g, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

async function findOrMakeCompany(d: any) {
  const email = String(d.email || "").toLowerCase();
  const domain = email.includes("@") && !FREE_MAIL.test(email) ? email.split("@")[1] : "";
  const { data: all } = await admin.from("companies").select("id,name,domain,address,phone");
  // Someone already in HQ (even on a free email like Gmail) signs for the company they're already attached to.
  const { data: known } = email ? await admin.from("people").select("company_id").eq("email", email).not("company_id", "is", null).maybeSingle() : { data: null };
  const hit = (all || []).find((c: any) => known && c.id === known.company_id) || (all || []).find((c: any) => (domain && (c.domain || "").toLowerCase().replace(/^www\./, "") === domain) || (d.business && key(c.name) === key(d.business)));
  if (hit) {
    const patch: any = {};
    if (!hit.domain && domain) patch.domain = domain;
    if (!hit.address && d.address) patch.address = d.address;
    if (Object.keys(patch).length) await admin.from("companies").update(patch).eq("id", hit.id);
    return hit.id as string;
  }
  if (!d.business && !domain) return null;
  const name = d.business || domain.split(".")[0].replace(/[-_]/g, " ").replace(/\b\w/g, (x: string) => x.toUpperCase());
  const { data: c } = await admin.from("companies").insert({ name, domain: domain || null, address: d.address || null, created_by: "Website" }).select("id").single();
  // fill in address, phone and socials from their website in the background
  if (domain) fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/enrich`, { method: "POST", headers: { "content-type": "application/json", "x-cron-token": (await admin.from("app_secrets").select("value").eq("key", "cron_token").single()).data?.value || "" }, body: JSON.stringify({ id: c!.id }) }).catch(() => {});
  return c!.id as string;
}

async function findOrMakePerson(d: any, companyId: string | null) {
  const email = String(d.email).toLowerCase();
  const { data: p } = await admin.from("people").select("id,company_id,title,phone").eq("email", email).maybeSingle();
  if (p) {
    const patch: any = {};
    if (!p.company_id && companyId) patch.company_id = companyId;
    if (!p.title && d.title) patch.title = d.title;
    if (!p.phone && d.phone) patch.phone = d.phone;
    if (Object.keys(patch).length) await admin.from("people").update(patch).eq("id", p.id);
    return p.id as string;
  }
  const { data: n } = await admin.from("people").insert({ name: d.name || email, email, title: d.title || null, phone: d.phone || null, company_id: companyId, created_by: "Website" }).select("id").single();
  return n!.id as string;
}

async function dealFor(companyId: string | null, personId: string, d: any, source: string) {
  if (companyId) {
    const { data: ex } = await admin.from("deals").select("*").eq("company_id", companyId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (ex) return { deal: ex, isNew: false };
  }
  const { data: deal } = await admin.from("deals").insert({ name: d.business || d.name || d.email, company_id: companyId, stage: "Lead", lead_source: source, package: "Undecided", times_contacted: 0, last_contacted: today(), created_by: "Website" }).select("*").single();
  await admin.from("deal_people").insert({ deal_id: deal!.id, person_id: personId });
  return { deal: deal!, isNew: true };
}

async function lead(d: any, source: string, noteTitle: string, noteBody: string, nextStep: string) {
  const companyId = await findOrMakeCompany(d);
  const personId = await findOrMakePerson(d, companyId);
  const { deal, isNew } = await dealFor(companyId, personId, d, source);
  const patch: any = { next_step: nextStep };
  if (!isNew && deal.stage === "Lost") patch.stage = "Lead";
  await admin.from("deals").update(patch).eq("id", deal.id);
  await admin.from("notes").insert({ deal_id: deal.id, company_id: companyId, person_id: personId, title: noteTitle, body: noteBody || "(no message)", created_by: "Website" });
  await admin.from("tasks").insert({ title: `Reply to ${d.name || d.email}${d.business ? ` (${d.business})` : ""}: new ${source} lead`, due: tomorrow(), assignee: "Both", deal_id: deal.id, company_id: companyId, person_id: personId, created_by: "Website" });
  // a website lead who is in cold outreach has replied, in effect
  await admin.from("enrollments").update({ status: "replied" }).eq("person_id", personId).eq("status", "active");
  return { company_id: companyId, deal_id: deal.id, new_deal: isNew };
}

// Every signed agreement is also filed in hello@'s Google Drive: Contracts / <client> / <date> signed agreement.pdf
const DAPI = "https://www.googleapis.com/drive/v3/files";
async function googleToken() {
  const sec = async (k: string) => (await admin.from("app_secrets").select("value").eq("key", k).maybeSingle()).data?.value as string | undefined;
  if (!/auth\/drive(\s|$)/.test((await sec("google_scopes")) || "")) throw new Error("no Drive access");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: (await sec("gmail_refresh_token"))!, grant_type: "refresh_token" }) }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed");
  return r.access_token as string;
}
async function gfolder(tok: string, name: string, parent = "root") {
  const q = (x: string) => x.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const where = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${q(name)}' and '${parent}' in parents`;
  const found = await fetch(`${DAPI}?q=${encodeURIComponent(where)}&fields=files(id)&orderBy=createdTime&pageSize=1`, { headers: { authorization: `Bearer ${tok}` } }).then((r) => r.json());
  if (found.files?.[0]) return found.files[0].id as string;
  const made = await fetch(`${DAPI}?fields=id`, { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent !== "root" ? { parents: [parent] } : {}) }) }).then((r) => r.json());
  if (!made.id) throw new Error("Drive folder: " + JSON.stringify(made.error || made));
  return made.id as string;
}
async function fileContract(pdfUrl: string, business: string, d: any) {
  // Only the file Netlify stored for this submission, and only a real PDF. This endpoint is public, so nothing else gets filed.
  const host = new URL(pdfUrl).hostname;
  // Netlify serves form uploads from its CDN host (d33wubrfki0l68.cloudfront.net).
  if (host !== "d33wubrfki0l68.cloudfront.net" && !/(^|\.)(netlify\.com|netlify\.app|storygrain\.co)$/.test(host)) throw new Error("unexpected PDF host " + host);
  const res = await fetch(pdfUrl);
  if (!res.ok) throw new Error("PDF fetch " + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 20 * 1024 * 1024 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new Error("not a PDF");
  const tok = await googleToken();
  const clean = (x: string) => String(x || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Client";
  const folder = await gfolder(tok, clean(business), await gfolder(tok, "Contracts"));
  const name = `${today()} signed agreement${d.package ? ` (${clean(d.package)})` : ""}.pdf`;
  const boundary = "sg" + crypto.randomUUID();
  const head = new TextEncoder().encode(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder], description: [d.name && `Signed by ${d.name}${d.title ? ", " + d.title : ""}`, d.agreement_version && `Agreement ${d.agreement_version}`].filter(Boolean).join(". ") })}\r\n--${boundary}\r\ncontent-type: application/pdf\r\n\r\n`);
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length); body.set(head); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
  const up = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": `multipart/related; boundary=${boundary}` }, body }).then((r) => r.json());
  if (!up.webViewLink) throw new Error("Drive upload: " + JSON.stringify(up.error || up));
  return up.webViewLink as string;
}

async function signed(d: any) {
  const companyId = await findOrMakeCompany(d);
  const personId = await findOrMakePerson(d, companyId);
  const { deal } = await dealFor(companyId, personId, d, "Website contact form");
  const pdf = d.signed_agreement && (d.signed_agreement.url || d.signed_agreement);
  let filed = "";
  if (typeof pdf === "string" && pdf) filed = await fileContract(pdf, d.business || d.name, d).catch((e) => { console.error("contract filing", e); return ""; });
  await admin.from("deals").update({ stage: "Signed", package: ["Starter", "Standard", "Full"].includes(d.package) ? d.package : deal.package, value: deal.value || PRICE[d.package] || null, last_contacted: today(),
    next_step: `Signed the ${d.package || ""} agreement. Plan is set up. Start billing and add their portal login, then schedule their first planning meeting (up to 90 minutes).` }).eq("id", deal.id);
  // The agreement says which package, price and first month, so their plan is set up here too (never overwriting one HQ already has).
  // Billing and portal logins stay a team step: this endpoint is public, so it never charges anyone or creates a login.
  const { data: hasPlan } = await admin.from("client_plans").select("company_id").eq("company_id", companyId).maybeSingle();
  if (!hasPlan && companyId && PRICE[d.package]) {
    const fee = Number(String(d.monthly_fee || "").replace(/[^0-9.]/g, "")) || PRICE[d.package];
    await admin.from("client_plans").insert({ company_id: companyId, package: d.package, monthly_price: fee, ...INCLUDES[d.package],
      start_date: /^\d{4}-\d{2}$/.test(d.start_month || "") ? `${d.start_month}-01` : null, min_months: /month-to-month/i.test(d.agreement_version || "") ? 1 : 3,
      status: "Active", updated_by: "Signed agreement" });
  }
  const { data: link } = await admin.from("deal_people").select("person_id").eq("deal_id", deal.id).eq("person_id", personId).maybeSingle();
  if (!link) await admin.from("deal_people").insert({ deal_id: deal.id, person_id: personId });
  await admin.from("notes").insert({ deal_id: deal.id, company_id: companyId, person_id: personId, created_by: "Website", title: `Signed agreement (${d.package || "package"})`,
    body: [`**Signed by** ${d.name}${d.title ? ", " + d.title : ""} for ${d.business}`, `**Package:** ${d.package || ""} ${d.monthly_fee ? "(" + d.monthly_fee + ")" : ""}`, d.start_month ? `**First month:** ${d.start_month}` : "",
      d.signed_at ? `**Signed:** ${d.signed_at}` : "", d.address ? `**Address:** ${d.address}` : "", d.phone ? `**Phone:** ${d.phone}` : "", filed ? `[Signed PDF in Drive](${filed}) (Contracts / ${d.business || d.name})` : pdf ? `[Signed PDF](${pdf})` : "", d.agreement_version ? `Agreement ${d.agreement_version}` : ""].filter(Boolean).join("\n\n") });
  await admin.from("tasks").insert({ title: `${d.business} signed ${d.package}: start billing and add their portal login (plan is set up), then schedule their first planning meeting (up to 90 minutes).`, due: tomorrow(), assignee: "Both", deal_id: deal.id, company_id: companyId, created_by: "Website" });
  return { company_id: companyId, deal_id: deal.id, signed: true };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const payload = (await req.json()).payload || {};
    if (payload.site_url && !/storygrain\.co/.test(payload.site_url)) return json({ error: "Unknown site" }, 400);
    const form = payload.form_name || payload.data?.["form-name"];
    const d = payload.data || {};
    if (!d.email || !/^\S+@\S+\.\S+$/.test(d.email)) return json({ skipped: "no email" });
    let out: unknown = { skipped: form };
    if (form === "contact") out = await lead(d, "Website contact form", "Website inquiry", d.message || "", "New website inquiry. Reply within one business day.");
    else if (form === "content-check") out = await lead(d, "Content Check", "Content Check answers", [d.results, d.source ? `Heard about us: ${d.source}` : ""].filter(Boolean).join("\n\n"), "Took the Content Check. Follow up with their results.");
    else if (form === "agreement") out = await signed(d);
    return json({ ok: true, form, ...(out as object) });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
