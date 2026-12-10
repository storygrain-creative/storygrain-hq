// Website forms into HQ (replaces the Attio sync on storygrain.co).
//  contact        -> company + person, deal (new Lead or existing), note with their message, task for tomorrow
//  content-check  -> same, with their answers as the note
//  agreement      -> company's deal moves to Signed with package and value, note with the signed PDF, kickoff task
// Called by storygrain.co's Netlify function after Netlify has spam-checked the submission.
// It can only do what submitting the public website forms already does, so it needs no secret.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn|me|comcast|cox|proton|protonmail)\./i;
const PRICE: Record<string, number> = { Starter: 2000, Standard: 3500, Full: 6000 };
const TZ = "America/Chicago";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
const tomorrow = () => { const d = new Date(Date.now() + 864e5); return d.toLocaleDateString("en-CA", { timeZone: TZ }); };
const key = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

async function findOrMakeCompany(d: any) {
  const email = String(d.email || "").toLowerCase();
  const domain = email.includes("@") && !FREE_MAIL.test(email) ? email.split("@")[1] : "";
  const { data: all } = await admin.from("companies").select("id,name,domain,address,phone");
  const hit = (all || []).find((c: any) => (domain && (c.domain || "").toLowerCase().replace(/^www\./, "") === domain) || (d.business && key(c.name) === key(d.business)));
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
  if (!isNew && (deal.stage === "Lost" || deal.stage === "Outreach")) patch.stage = "Lead";
  await admin.from("deals").update(patch).eq("id", deal.id);
  await admin.from("notes").insert({ deal_id: deal.id, company_id: companyId, person_id: personId, title: noteTitle, body: noteBody || "(no message)", created_by: "Website" });
  await admin.from("tasks").insert({ title: `Reply to ${d.name || d.email}${d.business ? ` (${d.business})` : ""}: new ${source} lead`, due: tomorrow(), assignee: "Both", deal_id: deal.id, company_id: companyId, person_id: personId, created_by: "Website" });
  // a website lead who is in cold outreach has replied, in effect
  await admin.from("enrollments").update({ status: "replied" }).eq("person_id", personId).eq("status", "active");
  return { company_id: companyId, deal_id: deal.id, new_deal: isNew };
}

async function signed(d: any) {
  const companyId = await findOrMakeCompany(d);
  const personId = await findOrMakePerson(d, companyId);
  const { deal } = await dealFor(companyId, personId, d, "Website contact form");
  const pdf = d.signed_agreement && (d.signed_agreement.url || d.signed_agreement);
  await admin.from("deals").update({ stage: "Signed", package: ["Starter", "Standard", "Full"].includes(d.package) ? d.package : deal.package, value: PRICE[d.package] || deal.value, last_contacted: today(),
    next_step: `Signed the ${d.package || ""} agreement. Confirm billing is set up in Stripe, then schedule the kickoff.` }).eq("id", deal.id);
  const { data: link } = await admin.from("deal_people").select("person_id").eq("deal_id", deal.id).eq("person_id", personId).maybeSingle();
  if (!link) await admin.from("deal_people").insert({ deal_id: deal.id, person_id: personId });
  await admin.from("notes").insert({ deal_id: deal.id, company_id: companyId, person_id: personId, created_by: "Website", title: `Signed agreement (${d.package || "package"})`,
    body: [`**Signed by** ${d.name}${d.title ? ", " + d.title : ""} for ${d.business}`, `**Package:** ${d.package || ""} ${d.monthly_fee ? "(" + d.monthly_fee + ")" : ""}`, d.start_month ? `**First month:** ${d.start_month}` : "",
      d.signed_at ? `**Signed:** ${d.signed_at}` : "", d.address ? `**Address:** ${d.address}` : "", d.phone ? `**Phone:** ${d.phone}` : "", pdf ? `[Signed PDF](${pdf})` : "", d.agreement_version ? `Agreement ${d.agreement_version}` : ""].filter(Boolean).join("\n\n") });
  await admin.from("tasks").insert({ title: `Kickoff: ${d.business} signed ${d.package}. Check Stripe billing and schedule the first shoot.`, due: tomorrow(), assignee: "Both", deal_id: deal.id, company_id: companyId, created_by: "Website" });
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
