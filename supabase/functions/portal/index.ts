// Client portal API for client.storygrain.co.
// JWT verification is off at the gateway; this function checks the Supabase session itself.
//
// POST {action:'login', email, redirect}         -> emails a sign-in link from hello@ (only to emails in client_users)
// POST {action:'dashboard', as?}                 -> everything the client sees, for their company only
// POST {action:'review', id, decision, feedback} -> approve a deliverable or ask for changes
// POST {action:'request', kind, addon, subject, body}
// POST {action:'upload_start', name, size, mime} -> signed upload into the private client-files bucket
// POST {action:'upload_done', path, name, size, mime}
// POST {action:'file_url', id}                   -> short-lived download link
//
// A signed-in team member can pass `as` (a company id) to see a client's portal read-only.
// Only client-safe fields leave this function: never notes, emails, deals, outreach or other companies.
import { createClient } from "npm:@supabase/supabase-js@2";

const TEAM = "hello@storygrain.co";
const TZ = "America/Chicago";
const PORTAL_HOME = "https://client.storygrain.co";
const REDIRECTS = ["https://client.storygrain.co", "https://storygrain-creative.github.io/storygrain-hq"];
const VIDEO = ["Reel", "Short video", "Long video"];
const PHOTO = ["Photo set"];
const ADDONS = [
  { name: "Extra short-form video edit", price: "$150" },
  { name: "Long-form video edit (2 to 5 min)", price: "$750" },
  { name: "Extra on-location shoot time", price: "$200/hr" },
  { name: "Website, logo or brand identity", price: "Quoted" },
  { name: "Print design", price: "Quoted" },
  { name: "Event coverage or brand film", price: "Quoted" },
];
const STAGE_LABEL: Record<string, string> = { Planned: "Planned", Shooting: "Filming", Editing: "Editing", "Client review": "Ready for your review", Approved: "Approved", Posted: "Posted" };

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "POST,OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
class Oops extends Error { constructor(msg: string, public status = 400) { super(msg); } }

const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const addDays = (s: string, n: number) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (s: string, n: number) => { const [y, m, d] = s.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, last)); return t.toISOString().slice(0, 10); };
const monthStart = (s: string) => s.slice(0, 8) + "01";
const monthEnd = (s: string) => addDays(addMonths(monthStart(s), 1), -1);
const workDate = (d: any) => d.post_date || d.due || d.shoot_date || null;
const clean = (v: unknown, max = 4000) => String(v ?? "").trim().slice(0, max);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/* ---------- Gmail (sign-in links come from hello@) ---------- */
async function gmailToken() {
  const { data } = await admin.from("app_secrets").select("value").eq("key", "gmail_refresh_token").maybeSingle();
  if (!data) throw new Error("Google not connected");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: data.value, grant_type: "refresh_token" }) }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed");
  return r.access_token as string;
}
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
const b64url = (s: string) => b64(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const wrap = (s: string) => (b64(s).match(/.{1,76}/g) || []).join("\r\n");
const encH = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;
async function sendMail(to: string, subject: string, html: string, text: string) {
  const tok = await gmailToken();
  const bd = "sg" + crypto.randomUUID().replace(/-/g, "");
  const raw = [`From: ${encH("Storygrain Creative")} <${TEAM}>`, `To: ${to}`, `Subject: ${encH(subject)}`, "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${bd}"`, "", `--${bd}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(text.replace(/\r?\n/g, "\r\n")),
    `--${bd}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(html), `--${bd}--`, ""].join("\r\n");
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify({ raw: b64url(raw) }) });
  if (!r.ok) throw new Error("Gmail send: " + (await r.text()).slice(0, 200));
}
function loginEmail(name: string, link: string) {
  const first = (name || "").split(/\s+/)[0];
  const html = `<!doctype html><html><body style="margin:0;background:#F1EDE6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1E2420">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1EDE6;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#2D3A33;padding:22px 28px"><img src="https://storygrain.co/email/storygrain-logo.png" width="163" height="36" alt="StoryGrain" style="display:block;border:0;width:163px;height:36px"></td></tr>
<tr><td style="padding:28px">
<p style="margin:0 0 14px;font-size:16px">${first ? `Hi ${esc(first)},` : "Hi,"}</p>
<p style="margin:0 0 22px;font-size:16px;line-height:1.5">Here's your link to sign in to your Storygrain client portal.</p>
<p style="margin:0 0 22px"><a href="${link}" style="display:inline-block;background:#2D3A33;color:#F1EDE6;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:999px">Open my portal</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#5C6660">The link works once and expires in an hour. If you didn't ask for it, you can ignore this email.</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `${first ? `Hi ${first},` : "Hi,"}\n\nHere's your link to sign in to your Storygrain client portal:\n${link}\n\nThe link works once and expires in an hour. If you didn't ask for it, you can ignore this email.\n\nStorygrain Creative`;
  return { html, text };
}

// The 2-minute portal tour on YouTube (also plays inside the portal).
const TOUR_URL = "https://youtu.be/ZhrLpDXtMX0";
// One plain line about how to pay, with the credit card fee once it's on (test clients always show it).
// Cards are only offered once the card fee is on (test clients always see them). Until then it's bank only.
const payLine = (feeOn: boolean) => feeOn ? "Pay by bank account at no extra cost. Credit cards add a 2.9% + 30¢ processing fee." : "Payment is by bank account, with no fee. Connecting your bank takes about a minute.";
function welcomeEmail(name: string, company: string, link: string, home: string, due = 0, fresh = false, feeOn = false) {
  // A brand-new client's portal is mostly empty until the first planning meeting, so say so.
  const quiet = fresh ? "It'll look pretty quiet at first. After our first planning meeting, it fills in with your content calendar, shoots and everything we make for you." : "";
  // When their first invoice is already waiting, say so and how to pay it.
  const pay = due ? `Your first invoice ($${due.toLocaleString("en-US", { maximumFractionDigits: 2 })}) is waiting in the portal under Account. ${payLine(feeOn)} ${feeOn ? "Whichever you use" : "Your bank"} is saved for autopay, so after this it's automatic.` : "";
  const first = (name || "").split(/\s+/)[0];
  const site = home.replace(/^https:\/\//, "").replace(/\/$/, "");
  const html = `<!doctype html><html><body style="margin:0;background:#F1EDE6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1E2420">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1EDE6;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#2D3A33;padding:22px 28px"><img src="https://storygrain.co/email/storygrain-logo.png" width="163" height="36" alt="StoryGrain" style="display:block;border:0;width:163px;height:36px"></td></tr>
<tr><td style="padding:28px">
<p style="margin:0 0 14px;font-size:16px">${first ? `Hi ${esc(first)},` : "Hi,"}</p>
<p style="margin:0 0 14px;font-size:16px;line-height:1.5">Your Storygrain client portal for ${esc(company)} is ready. It's where you'll review and approve content, see what's coming up, send us files and requests, and handle billing.</p>
${quiet ? `<p style="margin:0 0 14px;font-size:16px;line-height:1.5">${esc(quiet)}</p>` : ""}
${pay ? `<p style="margin:0 0 14px;font-size:16px;line-height:1.5">${esc(pay)}</p>` : ""}
<p style="margin:0 0 22px"><a href="${link}" style="display:inline-block;background:#2D3A33;color:#F1EDE6;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:999px">Open my portal</a></p>
<p style="margin:0 0 18px;font-size:13px;line-height:1.5;color:#5C6660">That button works once and expires in an hour. Any time after that, go to <a href="${home}" style="color:#2D3A33">${site}</a> and enter this email. We'll send you a fresh sign-in link. No password needed.</p>
<p style="margin:0;font-size:15px;line-height:1.5">New to the portal? <a href="${TOUR_URL}" style="color:#2D3A33;font-weight:600">Watch the 2-minute tour</a> to see how everything works.</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `${first ? `Hi ${first},` : "Hi,"}\n\nYour Storygrain client portal for ${company} is ready. It's where you'll review and approve content, see what's coming up, send us files and requests, and handle billing.${quiet ? `\n\n${quiet}` : ""}${pay ? `\n\n${pay}` : ""}\n\nOpen it here (works once, expires in an hour):\n${link}\n\nAny time after that, go to ${site} and enter this email. We'll send you a fresh sign-in link. No password needed.\n\nNew to the portal? Here's a 2-minute tour: ${TOUR_URL}\n\nStorygrain Creative`;
  return { html, text };
}
// Stripe's own invoice emails are off, so clients only ever pay in the portal (where the card fee is shown).
// This tells a client's active logins that a new invoice is waiting there.
async function invoiceEmail(companyId: string, plan: any, inv: any, what: string) {
  const { data: users } = await admin.from("client_users").select("name,email").eq("company_id", companyId).eq("active", true);
  const amt = "$" + (inv.amount_due / 100).toLocaleString("en-US", { minimumFractionDigits: inv.amount_due % 100 ? 2 : 0 });
  const due = inv.due_date ? new Date(inv.due_date * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Chicago" }) : "";
  const pay = payLine(cardFeeOn() || !!plan?.is_test);
  for (const u of users || []) {
    const first = (u.name || "").split(/\s+/)[0];
    const hi = first && !/team$/i.test(u.name || "") ? `Hi ${first},` : "Hi,";
    const body = `There's a new invoice in your Storygrain client portal: ${amt} for ${what}${due ? `, due ${due}` : ""}. You'll find it under Account with a Pay button.`;
    const html = `<!doctype html><html><body style="margin:0;background:#F1EDE6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1E2420">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1EDE6;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#2D3A33;padding:22px 28px"><img src="https://storygrain.co/email/storygrain-logo.png" width="163" height="36" alt="StoryGrain" style="display:block;border:0;width:163px;height:36px"></td></tr>
<tr><td style="padding:28px">
<p style="margin:0 0 14px;font-size:16px">${esc(hi)}</p>
<p style="margin:0 0 14px;font-size:16px;line-height:1.5">${esc(body)}</p>
<p style="margin:0 0 22px;font-size:15px;line-height:1.5">${esc(pay)}</p>
<p style="margin:0 0 18px"><a href="${PORTAL_HOME}" style="display:inline-block;background:#2D3A33;color:#F1EDE6;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:999px">Open my portal</a></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#5C6660">Sign in with this email and we'll send you a link. Questions? Just reply.</p>
</td></tr></table></td></tr></table></body></html>`;
    const text = `${hi}\n\n${body}\n\n${pay}\n\nOpen your portal: ${PORTAL_HOME}\n\nSign in with this email and we'll send you a link. Questions? Just reply.`;
    await sendMail(u.email, `New Storygrain invoice: ${amt}`, html, text).catch((e) => console.error("invoice email", e));
  }
}
// The team sends a new login its welcome email from HQ.
async function invite(who: any, b: any) {
  if (!who.team) throw new Oops("Only the Storygrain team can send invites.", 403);
  const redirect = clean(b.redirect, 300);
  if (!REDIRECTS.some((r) => redirect === r || redirect.startsWith(r + "/"))) throw new Oops("Bad portal address.");
  const { data: cu } = await admin.from("client_users").select("id,name,email,active,company_id,companies(name)").eq("id", clean(b.user_id, 60)).eq("company_id", who.companyId).maybeSingle();
  if (!cu || !cu.active) throw new Oops("That login is off or gone.", 404);
  const { error: ce } = await admin.auth.admin.createUser({ email: cu.email, email_confirm: true });
  if (ce && !/already|registered|exists/i.test(ce.message)) throw new Error("Account: " + ce.message);
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: cu.email, options: { redirectTo: redirect } });
  if (error || !link?.properties?.action_link) throw new Error("Link: " + (error?.message || "no link"));
  const { data: plan } = await admin.from("client_plans").select("stripe_customer_id,is_test").eq("company_id", who.companyId).maybeSingle();
  const open = plan?.stripe_customer_id ? await stripe("GET", "invoices", { customer: plan.stripe_customer_id, status: "open", limit: "5" }).catch(() => null) : null;
  const due = (open?.data || []).reduce((n: number, i: any) => n + i.amount_remaining / 100, 0);
  const { count: pieces } = await admin.from("deliverables").select("id", { count: "exact", head: true }).eq("company_id", who.companyId);
  const mail = welcomeEmail(cu.name || "", (cu as any).companies?.name || "your business", link.properties.action_link, redirect.split("#")[0], due, !pieces, cardFeeOn() || !!plan?.is_test);
  await sendMail(cu.email, "Welcome to your Storygrain client portal", mail.html, mail.text);
  await admin.from("client_users").update({ invited_at: new Date().toISOString() }).eq("id", cu.id);
  return { ok: true, message: `Welcome email sent to ${cu.email}` };
}

/* ---------- Stripe ----------
   Sandbox or live is decided only by the STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY secrets.
   Packages are found by lookup key, and created (with the webhook) the first time a key is used,
   so going live needs no code change: swap the two secrets and open billing once. */
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") || "";
const STRIPE_PK = Deno.env.get("STRIPE_PUBLISHABLE_KEY") || "";
const PACKAGES: Record<string, { name: string; amount: number; tier: string; description: string }> = {
  Starter: { name: "Storygrain Starter", amount: 2000, tier: "starter", description: "6 short-form videos, 15 edited photos, scripts and shot list, captions, and suggested post dates each month. 2-hour monthly shoot. You post the content yourself." },
  Standard: { name: "Storygrain Standard", amount: 3500, tier: "standard", description: "Everything in Starter, plus 10 short-form videos and 30 edited photos total, a monthly content calendar, a monthly planning call, and scheduling and publishing to Instagram and Facebook. 4-hour monthly shoot." },
  Full: { name: "Storygrain Full", amount: 6000, tier: "full", description: "Everything in Standard, plus videos scoped to your monthly plan, a full photo library, quarterly campaign planning, Meta and Instagram ad management, a monthly performance review, and ongoing communications counsel. 6 to 8-hour monthly shoot. Ad spend not included." },
};
const WEBHOOK_URL = "https://trbophwlffilglnqtgua.supabase.co/functions/v1/stripe-webhook";
const WEBHOOK_EVENTS = ["invoice.created", "invoice.paid", "invoice.payment_failed", "customer.subscription.updated", "customer.subscription.deleted"];
// Credit card fee (surcharge). Passes Stripe's card cost (2.9% + 30 cents) to clients who pay by CREDIT card.
// Bank payments and debit or prepaid cards never get a fee (card network rules and federal law).
// Off until the CARD_FEE_FROM secret holds a start date (YYYY-MM-DD): Visa wants 30 days' written notice to Stripe first.
const CARD_FEE_FROM = Deno.env.get("CARD_FEE_FROM") || "";
const cardFeeOn = () => !!CARD_FEE_FROM && new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) >= CARD_FEE_FROM;
// Credit and debit cards are offered only when the card fee is on (or on a test client). Until then, bank account only.
const cardsOn = (plan: any) => cardFeeOn() || !!plan?.is_test;
const payTypes = (plan: any) => cardsOn(plan) ? ["us_bank_account", "card"] : ["us_bank_account"];
// 2.9% + 30¢, never more than the 3% US cap on credit card surcharges.
const cardFee = (cents: number) => Math.min(Math.round(cents * 0.029) + 30, Math.floor(cents * 0.03));
const CARD_FEE_LABEL = "Credit card processing fee (2.9% + 30¢)";
async function isCredit(pm: any) {
  const m = typeof pm === "string" ? await stripe("GET", `payment_methods/${pm}`).catch(() => null) : pm;
  return m?.type === "card" && m.card?.funding === "credit";
}
let catalogCache: Promise<Record<string, { price: string; product: string }>> | null = null;
// Each package's product and monthly price in whichever Stripe account the key belongs to.
function catalog() {
  catalogCache ??= (async () => {
    const keys = Object.values(PACKAGES).map((p) => `sg_${p.tier}_monthly`);
    const found = await stripe("GET", "prices", { lookup_keys: keys, active: "true", limit: 10 });
    const out: Record<string, { price: string; product: string }> = {};
    for (const [pkg, p] of Object.entries(PACKAGES)) {
      const hit = (found.data || []).find((x: any) => x.lookup_key === `sg_${p.tier}_monthly`);
      if (hit) { out[pkg] = { price: hit.id, product: typeof hit.product === "string" ? hit.product : hit.product.id }; continue; }
      const prod = await stripe("POST", "products", { name: p.name, description: p.description, type: "service", url: "https://storygrain.co/packages/", statement_descriptor: `STORYGRAIN ${p.tier.toUpperCase()}`, metadata: { tier: p.tier } });
      const price = await stripe("POST", "prices", { product: prod.id, currency: "usd", unit_amount: p.amount * 100, recurring: { interval: "month" }, lookup_key: `sg_${p.tier}_monthly` });
      out[pkg] = { price: price.id, product: prod.id };
    }
    // The webhook keeps HQ's billing in step with Stripe. It needs no signing secret (see stripe-webhook).
    const hooks = await stripe("GET", "webhook_endpoints", { limit: 50 });
    const ours = (hooks.data || []).find((h: any) => h.url === WEBHOOK_URL && h.status === "enabled");
    if (!ours) await stripe("POST", "webhook_endpoints", { url: WEBHOOK_URL, enabled_events: WEBHOOK_EVENTS, description: "Storygrain HQ" });
    else if (WEBHOOK_EVENTS.some((e) => !ours.enabled_events.includes(e))) await stripe("POST", `webhook_endpoints/${ours.id}`, { enabled_events: WEBHOOK_EVENTS });
    return out;
  })().catch((err) => { catalogCache = null; throw err; });
  return catalogCache;
}
function form(obj: any, prefix = "", out: string[] = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out); else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}
async function stripe(method: string, path: string, body?: any) {
  if (!STRIPE_KEY) throw new Oops("Billing isn't connected yet.");
  const r = await fetch(`https://api.stripe.com/v1/${path}${method === "GET" && body ? "?" + form(body) : ""}`, {
    method, headers: { authorization: `Bearer ${STRIPE_KEY}`, "content-type": "application/x-www-form-urlencoded", "stripe-version": "2025-03-31.basil" },
    body: method === "GET" ? undefined : form(body || {}) });
  const j = await r.json();
  if (!r.ok) throw new Error("Stripe: " + (j.error?.message || r.status));
  return j;
}
async function billing(plan: any) {
  if (!STRIPE_KEY) return { connected: false };
  if (!plan?.stripe_customer_id) return { connected: true, set_up: false };
  const [inv, sub, pend] = await Promise.all([
    stripe("GET", "invoices", { customer: plan.stripe_customer_id, limit: 12 }),
    plan.stripe_subscription_id ? stripe("GET", `subscriptions/${plan.stripe_subscription_id}`, { "expand[]": "default_payment_method" }).catch(() => null) : null,
    stripe("GET", "invoiceitems", { customer: plan.stripe_customer_id, pending: "true", limit: 20 }).catch(() => ({ data: [] })),
  ]);
  const upcoming = (pend.data || []).map((i: any) => ({ description: i.description, amount: i.amount / 100 }));
  const item = sub?.items?.data?.[0];
  let autopay = null, autopayCredit = false;
  if (sub?.collection_method === "charge_automatically" && sub.default_payment_method) {
    const pm = typeof sub.default_payment_method === "string" ? await stripe("GET", `payment_methods/${sub.default_payment_method}`).catch(() => null) : sub.default_payment_method;
    autopay = pm?.card ? `${pm.card.brand[0].toUpperCase()}${pm.card.brand.slice(1)} ending ${pm.card.last4}` : pm?.us_bank_account ? `${pm.us_bank_account.bank_name || "Bank"} ending ${pm.us_bank_account.last4}` : "On";
    autopayCredit = await isCredit(pm);
  }
  return {
    // test clients always show the fee notice, so the team can preview it before it starts for real clients
    autopay, autopay_credit: autopayCredit, card_fee: cardFeeOn() || !!plan?.is_test, cards: cardsOn(plan),
    connected: true, set_up: true, test: !STRIPE_KEY.includes("_live_"), pk: STRIPE_PK,
    status: sub?.status || null,
    next_bill: item?.current_period_end && !sub?.cancel_at_period_end && sub?.status !== "canceled" ? new Date(item.current_period_end * 1000).toISOString().slice(0, 10) : null,
    next_amount: item?.price?.unit_amount != null ? item.price.unit_amount / 100 + upcoming.reduce((n: number, u: any) => n + u.amount, 0) : null,
    upcoming,
    invoices: (inv.data || []).filter((i: any) => !["draft", "void", "uncollectible"].includes(i.status)).map((i: any) => ({
      id: i.id, number: i.number, status: i.status, total: i.total / 100, amount_due: i.amount_remaining / 100,
      created: new Date(i.created * 1000).toISOString().slice(0, 10), due: i.due_date ? new Date(i.due_date * 1000).toISOString().slice(0, 10) : null,
      pay_url: i.status === "open" ? i.hosted_invoice_url : null, view_url: i.hosted_invoice_url, pdf: i.invoice_pdf,
      period: i.lines?.data?.[0]?.period ? new Date(i.lines.data[0].period.start * 1000).toISOString().slice(0, 10) : null })),
  };
}
async function billingPortal(who: any, b: any) {
  const { data: plan } = await admin.from("client_plans").select("stripe_customer_id").eq("company_id", who.companyId).maybeSingle();
  if (!plan?.stripe_customer_id) throw new Oops("Billing isn't set up for your account yet.");
  const ret = clean(b.return_url, 300);
  const s = await stripe("POST", "billing_portal/sessions", { customer: plan.stripe_customer_id, return_url: REDIRECTS.some((r) => ret === r || ret.startsWith(r + "/")) ? ret : REDIRECTS[0] });
  return { url: s.url };
}
// Team only: create the Stripe customer and monthly subscription for a client.
async function billingSetup(who: any, b: any) {
  if (!who.team) throw new Oops("Team only.", 403);
  const { data: plan } = await admin.from("client_plans").select("*").eq("company_id", who.companyId).maybeSingle();
  if (!plan) throw new Oops("Set up their plan first.");
  if (plan.stripe_subscription_id) throw new Oops("Billing is already set up for this client.");
  const { data: co } = await admin.from("companies").select("name").eq("id", who.companyId).single();
  const { data: users } = await admin.from("client_users").select("email,name").eq("company_id", who.companyId).eq("active", true).order("created_at").limit(1);
  const email = clean(b.email, 200).toLowerCase() || users?.[0]?.email;
  if (!email) throw new Oops("Add a portal login or a billing email first.");
  let customer = plan.stripe_customer_id;
  if (!customer) {
    const c = await stripe("POST", "customers", { name: co?.name, email, metadata: { hq_company_id: who.companyId, test_client: plan.is_test ? "yes" : "no" } });
    customer = c.id;
    await admin.from("client_plans").update({ stripe_customer_id: customer }).eq("company_id", who.companyId);
  }
  const cat = await catalog(), pk = cat[plan.package] || cat.Standard;
  const standard = cat[plan.package] && Number(plan.monthly_price) === PACKAGES[plan.package]?.amount;
  const product = pk.product;
  const item = standard ? { price: pk.price } : { price_data: { currency: "usd", product, unit_amount: Math.round(Number(plan.monthly_price) * 100), recurring: { interval: "month" } } };
  const params: any = { customer, items: [item], collection_method: "send_invoice", days_until_due: 7, metadata: { hq_company_id: who.companyId }, payment_settings: { payment_method_types: payTypes(plan), save_default_payment_method: "on_subscription" } };
  if (b.start === "next_month") { params.billing_cycle_anchor_config = { day_of_month: 1 }; params.proration_behavior = "none"; }
  const sub = await stripe("POST", "subscriptions", params);
  // Stripe holds a new invoice as a draft for about an hour. "Now" means now: finalize it so it's payable right away.
  if (b.start !== "next_month" && sub.latest_invoice) {
    const id = typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice.id;
    await stripe("POST", `invoices/${id}/finalize`, {}).catch((e) => console.error(e));
  }
  await admin.from("client_plans").update({ stripe_subscription_id: sub.id, updated_at: new Date().toISOString(), updated_by: who.name }).eq("company_id", who.companyId);
  return { ok: true, message: b.start === "next_month" ? "Billing set up. The first invoice goes out on the 1st." : "Billing set up. The first invoice is out now." };
}

/* ---------- Google Drive (client uploads) ---------- */
const DAPI = "https://www.googleapis.com/drive/v3/files";
const FOLDER_FOR = (mime: string, name: string) => {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (["ai", "eps", "svg", "psd", "indd", "fig", "sketch", "xd"].includes(ext)) return "Design files";
  if (mime.startsWith("image/") || ["heic", "heif", "raw", "cr2", "nef", "arw", "dng"].includes(ext)) return "Photos";
  if (mime.startsWith("video/") || ["mov", "mp4", "m4v", "avi", "mkv", "mts"].includes(ext)) return "Videos";
  if (mime.startsWith("audio/")) return "Audio";
  if (/pdf|word|document|sheet|excel|presentation|powerpoint|text|rtf|csv/.test(mime) || ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "pages", "key", "numbers"].includes(ext)) return "Documents";
  return "Other";
};
async function gdrive(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${tok}`, "content-type": "application/json", ...(init.headers || {}) } });
  if (r.status === 204) return {};
  const j = await r.json();
  if (!r.ok) throw new Error("Drive: " + (j.error?.message || r.status));
  return j;
}
const qs = (v: string) => v.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const folderName = (v: string) => String(v || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Untitled";
async function findOrMake(tok: string, name: string, parent?: string) {
  const where = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${qs(name)}' and '${parent || "root"}' in parents`;
  const { files = [] } = await gdrive(tok, `${DAPI}?q=${encodeURIComponent(where)}&fields=files(id)&orderBy=createdTime&pageSize=5`);
  if (files[0]) return files[0].id as string;
  const f = await gdrive(tok, `${DAPI}?fields=id`, { method: "POST", body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }) });
  return f.id as string;
}
// Client uploads live in "Uploads" (renamed from the first version's "From client" if it's there).
async function uploadsFolder(tok: string, coFolder: string) {
  const find = async (name: string) => {
    const where = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${qs(name)}' and '${coFolder}' in parents`;
    const { files = [] } = await gdrive(tok, `${DAPI}?q=${encodeURIComponent(where)}&fields=files(id)&pageSize=1`);
    return files[0]?.id as string | undefined;
  };
  const cur = await find("Uploads"); if (cur) return cur;
  const old = await find("From client");
  if (old) { await gdrive(tok, `${DAPI}/${old}?fields=id`, { method: "PATCH", body: JSON.stringify({ name: "Uploads" }) }); return old; }
  return await findOrMake(tok, "Uploads", coFolder);
}
async function clientFolder(tok: string, companyId: string, kind: string) {
  const { data: rootRow } = await admin.from("app_secrets").select("value").eq("key", "drive_clients_root").maybeSingle();
  let root = rootRow?.value as string | undefined;
  const ok = async (id?: string | null) => !!id && !!(await gdrive(tok, `${DAPI}/${id}?fields=trashed`).then((f: any) => !f.trashed).catch(() => false));
  if (!(await ok(root))) { root = await findOrMake(tok, "Clients"); await admin.from("app_secrets").upsert({ key: "drive_clients_root", value: root, updated_at: new Date().toISOString() }); }
  const { data: co } = await admin.from("companies").select("name,drive_folder_id").eq("id", companyId).single();
  let coFolder = co.drive_folder_id;
  if (!(await ok(coFolder))) { coFolder = await findOrMake(tok, folderName(co.name), root); await admin.from("companies").update({ drive_folder_id: coFolder }).eq("id", companyId); }
  const from = await uploadsFolder(tok, coFolder);
  return await findOrMake(tok, kind, from);
}
async function driveReady() {
  const { data } = await admin.from("app_secrets").select("value").eq("key", "google_scopes").maybeSingle();
  return /auth\/drive(\s|$)/.test(data?.value || "");
}

// After a client pays an invoice by hand, keep that card or bank account and switch the subscription to autopay.
async function autopayFrom(subId: string, invoiceId?: string) {
  const sub = await stripe("GET", `subscriptions/${subId}`);
  if (sub.collection_method === "charge_automatically" && sub.default_payment_method) return { on: true, already: true };
  let pm = typeof sub.default_payment_method === "string" ? sub.default_payment_method : sub.default_payment_method?.id;
  if (!pm) {
    const invId = invoiceId || (typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice?.id);
    const pays = invId ? await stripe("GET", "invoice_payments", { invoice: invId, limit: 5 }).catch(() => ({ data: [] })) : { data: [] };
    for (const p of pays.data || []) {
      const piId = p.payment?.payment_intent; if (p.status !== "paid" || !piId) continue;
      const pi = await stripe("GET", `payment_intents/${typeof piId === "string" ? piId : piId.id}`);
      if (pi.payment_method) { pm = typeof pi.payment_method === "string" ? pi.payment_method : pi.payment_method.id; break; }
    }
  }
  if (!pm) return { on: false };
  const method = await stripe("GET", `payment_methods/${pm}`);
  if (!method.customer) await stripe("POST", `payment_methods/${pm}/attach`, { customer: sub.customer }).catch(() => null);
  const again = await stripe("GET", `payment_methods/${pm}`);
  if (again.customer !== (typeof sub.customer === "string" ? sub.customer : sub.customer.id)) return { on: false };
  await stripe("POST", `customers/${again.customer}`, { invoice_settings: { default_payment_method: pm } });
  await stripe("POST", `subscriptions/${subId}`, { collection_method: "charge_automatically", default_payment_method: pm });
  const label = again.card ? `${again.card.brand[0].toUpperCase()}${again.card.brand.slice(1)} ending ${again.card.last4}` : again.us_bank_account ? `${again.us_bank_account.bank_name || "Bank"} ending ${again.us_bank_account.last4}` : "saved payment method";
  return { on: true, label };
}

// Pay an open invoice inside the portal (Stripe Payment Element) instead of on Stripe's page.
async function payStart(who: any, b: any) {
  const { data: plan } = await admin.from("client_plans").select("stripe_customer_id").eq("company_id", who.companyId).maybeSingle();
  if (!plan?.stripe_customer_id) throw new Oops("Billing isn't set up for your account yet.");
  const inv = await stripe("GET", `invoices/${clean(b.invoice_id, 100)}`, { "expand[]": "confirmation_secret" });
  if (inv.customer !== plan.stripe_customer_id) throw new Oops("That invoice wasn't found.", 404);
  if (inv.status !== "open") throw new Oops(inv.status === "paid" ? "That invoice is already paid." : "That invoice can't be paid right now.");
  const secret = inv.confirmation_secret?.client_secret;
  if (!secret) throw new Oops("That invoice can't be paid here. Use the Stripe link instead.");
  return { client_secret: secret, amount: inv.amount_remaining / 100, number: inv.number, fallback_url: inv.hosted_invoice_url };
}
// Save a new card or bank account for autopay.
async function setupStart(who: any) {
  const { data: plan } = await admin.from("client_plans").select("stripe_customer_id,is_test").eq("company_id", who.companyId).maybeSingle();
  if (!plan?.stripe_customer_id) throw new Oops("Billing isn't set up for your account yet.");
  const si = await stripe("POST", "setup_intents", { customer: plan.stripe_customer_id, usage: "off_session", payment_method_types: payTypes(plan) });
  return { client_secret: si.client_secret };
}
async function setupDone(who: any, b: any) {
  const { data: plan } = await admin.from("client_plans").select("stripe_customer_id,stripe_subscription_id").eq("company_id", who.companyId).maybeSingle();
  const si = await stripe("GET", `setup_intents/${clean(b.setup_intent, 100)}`);
  if (si.customer !== plan?.stripe_customer_id) throw new Oops("That didn't match your account.", 403);
  if (!["succeeded", "processing"].includes(si.status) || !si.payment_method) throw new Oops("That payment method wasn't saved. Try again.");
  const pm = typeof si.payment_method === "string" ? si.payment_method : si.payment_method.id;
  await stripe("POST", `customers/${si.customer}`, { invoice_settings: { default_payment_method: pm } });
  if (plan.stripe_subscription_id) await stripe("POST", `subscriptions/${plan.stripe_subscription_id}`, { collection_method: "charge_automatically", default_payment_method: pm });
  return { ok: true, message: si.status === "processing" ? "Bank account added. It can take a day or two to verify." : "Saved. Autopay will use this from now on." };
}

// Pay an open invoice with the card or bank account saved on file (setup_done just saved it and turned on autopay).
// Paying this way, rather than through the invoice's own payment form, is what lets Stripe keep the method for future months.
async function paySaved(who: any, b: any) {
  const { data: plan } = await admin.from("client_plans").select("stripe_customer_id").eq("company_id", who.companyId).maybeSingle();
  if (!plan?.stripe_customer_id) throw new Oops("Billing isn't set up for your account yet.");
  const inv = await stripe("GET", `invoices/${clean(b.invoice_id, 100)}`);
  if (inv.customer !== plan.stripe_customer_id) throw new Oops("That invoice wasn't found.", 404);
  if (inv.status === "paid") return { ok: true, status: "paid", message: "That invoice is already paid." };
  if (inv.status !== "open") throw new Oops("That invoice can't be paid right now.");
  const cu = await stripe("GET", `customers/${plan.stripe_customer_id}`);
  const pm = cu.invoice_settings?.default_payment_method;
  if (!pm) throw new Oops("Add a payment method first.");
  try {
    const pmId = typeof pm === "string" ? pm : pm.id;
    const paid = await stripe("POST", `invoices/${inv.id}/pay`, { payment_method: pmId, off_session: "true" });
    let feeNote = "";
    if (paid.status === "paid" && cardFeeOn() && await isCredit(pmId)) {
      // The fee goes on its own small invoice so the client gets a receipt that lists it separately.
      try {
        const amt = cardFee(inv.amount_due);
        const fi = await stripe("POST", "invoices", { customer: plan.stripe_customer_id, collection_method: "charge_automatically", pending_invoice_items_behavior: "exclude", auto_advance: "false", description: `${CARD_FEE_LABEL} for invoice ${inv.number || inv.id}`, metadata: { card_fee_for: inv.id } });
        await stripe("POST", "invoiceitems", { customer: plan.stripe_customer_id, invoice: fi.id, amount: amt, currency: "usd", description: CARD_FEE_LABEL });
        await stripe("POST", `invoices/${fi.id}/finalize`, { auto_advance: "false" });
        await stripe("POST", `invoices/${fi.id}/pay`, { payment_method: pmId, off_session: "true" });
        feeNote = ` A $${(amt / 100).toFixed(2)} credit card fee was charged separately.`;
      } catch (e) { console.error("card_fee", e); }
    }
    return { ok: true, status: paid.status, message: (paid.status === "paid" ? "Paid. Thank you! Autopay is on for future months." : "Payment started. Bank transfers take a few days to clear. Autopay is on for future months.") + feeNote };
  } catch (e) {
    console.error("pay_saved", e);
    throw new Oops("Your payment method is saved, but this payment didn't go through. Try again, or use a different card or bank account.");
  }
}

// Team only: change the package price, cancel at period end, resume, or bill an add-on.
async function billingManage(who: any, b: any) {
  if (!who.team) throw new Oops("Team only.", 403);
  const { data: plan } = await admin.from("client_plans").select("*").eq("company_id", who.companyId).maybeSingle();
  if (!plan?.stripe_customer_id) throw new Oops("Start billing for this client first.");
  if (b.op === "summary") return { billing: await billing(plan), subscription: plan.stripe_subscription_id };
  if (b.op === "addon") {
    const amount = Math.round(Number(b.amount) * 100), desc = clean(b.description, 200);
    if (!(amount > 0) || !desc) throw new Oops("Add a description and an amount.");
    const item = await stripe("POST", "invoiceitems", { customer: plan.stripe_customer_id, amount, currency: "usd", description: desc, metadata: { hq_company_id: who.companyId } });
    if (b.when === "now") {
      const inv = await stripe("POST", "invoices", { customer: plan.stripe_customer_id, collection_method: "send_invoice", days_until_due: 7, pending_invoice_items_behavior: "include", payment_settings: { payment_method_types: payTypes(plan) } });
      const fin = await stripe("POST", `invoices/${inv.id}/finalize`, {});
      await invoiceEmail(who.companyId, plan, fin, desc);
      return { ok: true, item_id: item.id, invoice_id: inv.id, message: "Invoice sent. It's in their portal with a Pay button." };
    }
    return { ok: true, item_id: item.id, message: "Added. It'll be on their next monthly invoice." };
  }
  if (b.op === "addon_change") {
    // Fix an add-on's amount after it was approved. A charge still waiting for next month's invoice is edited in
    // place. An invoice that was already sent (and not paid) is voided and a new one goes out for the right amount.
    const amount = Math.round(Number(b.amount) * 100), desc = clean(b.description, 200) || "Add-on";
    if (!(amount > 0)) throw new Oops("Add the new amount.");
    const dollars = "$" + (amount / 100).toLocaleString("en-US");
    if (b.invoice_id) {
      const inv = await stripe("GET", `invoices/${clean(b.invoice_id, 100)}`);
      if (inv.customer !== plan.stripe_customer_id) throw new Oops("That invoice isn't theirs.", 403);
      if (inv.status === "paid") throw new Oops("That invoice is already paid. Refund the difference in Stripe, or bill a new add-on for the rest.");
      if (inv.status === "open") await stripe("POST", `invoices/${inv.id}/void`, {});
      const item = await stripe("POST", "invoiceitems", { customer: plan.stripe_customer_id, amount, currency: "usd", description: desc, metadata: { hq_company_id: who.companyId } });
      const fresh = await stripe("POST", "invoices", { customer: plan.stripe_customer_id, collection_method: "send_invoice", days_until_due: 7, pending_invoice_items_behavior: "include", payment_settings: { payment_method_types: payTypes(plan) } });
      await stripe("POST", `invoices/${fresh.id}/finalize`, {});
      await invoiceEmail(who.companyId, plan, await stripe("GET", `invoices/${fresh.id}`), desc);
      return { ok: true, item_id: item.id, invoice_id: fresh.id, message: `Old invoice voided. A new ${dollars} invoice is in their portal.` };
    }
    if (b.item_id) {
      const it = await stripe("GET", `invoiceitems/${clean(b.item_id, 100)}`).catch(() => null);
      if (!it || it.customer !== plan.stripe_customer_id) throw new Oops("Couldn't find that charge in Stripe.");
      if (it.invoice) throw new Oops("That charge is already on a sent invoice. Adjust it in Stripe.");
      await stripe("POST", `invoiceitems/${it.id}`, { amount, description: desc });
      return { ok: true, item_id: it.id, invoice_id: null, message: `Updated. Their next monthly invoice shows ${dollars}.` };
    }
    throw new Oops("There's no charge on this add-on to change.");
  }
  if (b.op === "addon_undo") {
    // Take back an add-on charge: delete it if it hasn't been invoiced yet, or void its unpaid invoice.
    if (b.invoice_id) {
      const inv = await stripe("GET", `invoices/${clean(b.invoice_id, 100)}`);
      if (inv.customer !== plan.stripe_customer_id) throw new Oops("That invoice isn't theirs.", 403);
      if (inv.status === "paid") throw new Oops("That invoice is already paid. Refund it in Stripe if needed.");
      if (inv.status === "open") await stripe("POST", `invoices/${inv.id}/void`, {});
      return { ok: true, message: "Invoice voided." };
    }
    if (b.item_id) {
      const it = await stripe("GET", `invoiceitems/${clean(b.item_id, 100)}`).catch(() => null);
      if (!it || it.customer !== plan.stripe_customer_id) return { ok: true, message: "Nothing to remove." };
      if (it.invoice) {
        const inv = await stripe("GET", `invoices/${typeof it.invoice === "string" ? it.invoice : it.invoice.id}`);
        if (inv.status === "paid") throw new Oops("That charge is already paid. Refund it in Stripe if needed.");
        throw new Oops("That charge is already on a sent invoice. Adjust it in Stripe.");
      }
      await stripe("DELETE", `invoiceitems/${it.id}`);
      return { ok: true, message: "Charge removed from their next invoice." };
    }
    return { ok: true };
  }
  if (!plan.stripe_subscription_id) throw new Oops("There's no subscription for this client yet.");
  const sub = await stripe("GET", `subscriptions/${plan.stripe_subscription_id}`);
  if (b.op === "sync_price") {
    const cat = await catalog(), pk = cat[plan.package] || cat.Standard;
    const product = pk.product;
    const item = cat[plan.package] && Number(plan.monthly_price) === PACKAGES[plan.package]?.amount ? { id: sub.items.data[0].id, price: pk.price }
      : { id: sub.items.data[0].id, price_data: { currency: "usd", product, unit_amount: Math.round(Number(plan.monthly_price) * 100), recurring: { interval: "month" } } };
    await stripe("POST", `subscriptions/${sub.id}`, { items: [item], proration_behavior: "none" });
    return { ok: true, message: `Stripe updated. ${plan.package} at $${Number(plan.monthly_price).toLocaleString()} starts with their next bill.` };
  }
  if (b.op === "autopay") {
    const r = await autopayFrom(sub.id);
    if (!r.on) throw new Oops("No saved payment method yet. Autopay turns on after they pay their first invoice.");
    return { ok: true, message: r.already ? "Autopay is already on." : `Autopay is on: ${r.label}.` };
  }
  if (b.op === "cancel") {
    await stripe("POST", `subscriptions/${sub.id}`, { cancel_at_period_end: true });
    const end = sub.items?.data?.[0]?.current_period_end;
    await admin.from("client_plans").update({ status: "Ending", end_date: end ? new Date(end * 1000).toISOString().slice(0, 10) : null, updated_at: new Date().toISOString(), updated_by: who.name }).eq("company_id", who.companyId);
    return { ok: true, message: "Billing stops after the current period." };
  }
  if (b.op === "resume") {
    await stripe("POST", `subscriptions/${sub.id}`, { cancel_at_period_end: false });
    await admin.from("client_plans").update({ status: "Active", end_date: null, updated_at: new Date().toISOString(), updated_by: who.name }).eq("company_id", who.companyId);
    return { ok: true, message: "Billing continues as normal." };
  }
  throw new Oops("Unknown billing action.");
}

// Link to the client's whole folder (Clients / company), shared view-only by link so they can browse everything.
async function mediaUrl(companyId: string) {
  const { data: co } = await admin.from("companies").select("drive_folder_id,drive_folder_url").eq("id", companyId).single();
  if (co?.drive_folder_url) return co.drive_folder_url as string;
  if (!co?.drive_folder_id || !(await driveReady())) return null;
  try {
    const tok = await gmailToken();
    await gdrive(tok, `${DAPI}/${co.drive_folder_id}/permissions`, { method: "POST", body: JSON.stringify({ role: "reader", type: "anyone", allowFileDiscovery: false }) });
    const f = await gdrive(tok, `${DAPI}/${co.drive_folder_id}?fields=webViewLink`);
    await admin.from("companies").update({ drive_folder_url: f.webViewLink }).eq("id", companyId);
    return f.webViewLink as string;
  } catch (e) { console.error("media", e); return null; }
}

// Everything in the client's Drive folder, grouped the way it's filed: section (Videos, Photos, Graphics, Other, Uploads) > album > files.
// The folder is shared by link, so the portal can show thumbnails, previews and downloads without sending them to Drive.
const FOLDER_MIME = "application/vnd.google-apps.folder";
async function media(who: any) {
  const url = await mediaUrl(who.companyId);
  const { data: co } = await admin.from("companies").select("name,drive_folder_id,content_calendar_id").eq("id", who.companyId).single();
  if (!url || !co?.drive_folder_id) return { sections: [], folder_url: url };
  const tok = await gmailToken();
  const fields = "nextPageToken,files(id,name,mimeType,parents,size,modifiedTime,videoMediaMetadata(durationMillis),imageMediaMetadata(width,height))";
  const children = async (parents: string[]) => {
    const out: any[] = [];
    for (let i = 0; i < parents.length; i += 40) {
      const where = `trashed = false and (${parents.slice(i, i + 40).map((x) => `'${x}' in parents`).join(" or ")})`;
      let page = "";
      do {
        const r = await gdrive(tok, `${DAPI}?q=${encodeURIComponent(where)}&fields=${encodeURIComponent(fields)}&pageSize=1000&orderBy=modifiedTime desc${page ? `&pageToken=${page}` : ""}`);
        out.push(...(r.files || [])); page = r.nextPageToken || "";
      } while (page);
    }
    return out;
  };
  const file = (f: any) => ({ id: f.id, name: f.name, mime: f.mimeType, size: Number(f.size) || null, modified: f.modifiedTime,
    seconds: f.videoMediaMetadata?.durationMillis ? Math.round(Number(f.videoMediaMetadata.durationMillis) / 1000) : null });
  const top = await children([co.drive_folder_id]);
  const sectionFolders = top.filter((f) => f.mimeType === FOLDER_MIME);
  const lvl2 = sectionFolders.length ? await children(sectionFolders.map((f) => f.id)) : [];
  const albumFolders = lvl2.filter((f) => f.mimeType === FOLDER_MIME);
  const lvl3 = albumFolders.length ? await children(albumFolders.map((f) => f.id)) : [];
  const inside = (id: string, list: any[]) => list.filter((f) => f.parents?.includes(id) && f.mimeType !== FOLDER_MIME).map(file);
  const ORDER = ["Videos", "Photos", "Graphics", "Other", "Uploads"];
  // Each piece's album belongs to the month it went (or goes) live, so the library lines up with the calendar.
  const { data: dl } = await admin.from("deliverables").select("drive_folder_id,post_date,due").eq("company_id", who.companyId).not("drive_folder_id", "is", null);
  const monthOf = new Map((dl || []).map((d: any) => [d.drive_folder_id, String(d.post_date || d.due || "").slice(0, 7)]));
  const sections = sectionFolders.map((sf) => {
    const albums = albumFolders.filter((a) => a.parents?.includes(sf.id)).map((a) => ({ id: a.id, name: a.name, month: monthOf.get(a.id) || "", files: inside(a.id, lvl3) }));
    const loose = inside(sf.id, lvl2);
    if (loose.length) albums.push({ id: sf.id, name: sf.name === "Uploads" ? "Other uploads" : "More " + sf.name.toLowerCase(), month: "", files: loose });
    const kept = albums.filter((a) => a.files.length);
    kept.forEach((a: any) => { a.modified = a.files[0].modified; a.month ||= String(a.modified).slice(0, 7); });
    kept.sort((a: any, b: any) => b.modified.localeCompare(a.modified));
    return { name: sf.name === "Uploads" ? "Your uploads" : sf.name, key: sf.name, albums: kept };
  }).filter((x) => x.albums.length).sort((a, b) => (ORDER.indexOf(a.key) + 99) % 99 - (ORDER.indexOf(b.key) + 99) % 99);
  const loose = top.filter((f) => f.mimeType !== FOLDER_MIME).map(file);
  if (loose.length) sections.push({ name: "Other", key: "Loose", albums: [{ id: co.drive_folder_id, name: "Other files", files: loose, modified: loose[0].modified, month: String(loose[0].modified).slice(0, 7) }] } as any);
  return { sections, folder_url: url };
}

// Streams one file from their folder so the portal can save several at once (zip on a computer, share sheet on a phone).
// Only files inside this client's folder are allowed.
async function mediaFile(who: any, b: any) {
  const id = clean(b.id, 100);
  const { data: co } = await admin.from("companies").select("name,drive_folder_id,content_calendar_id").eq("id", who.companyId).single();
  if (!id || !co?.drive_folder_id) throw new Oops("That file isn't available.", 404);
  const tok = await gmailToken();
  const meta = await gdrive(tok, `${DAPI}/${id}?fields=name,mimeType,size,parents,trashed`).catch(() => null);
  if (!meta || meta.trashed || meta.mimeType === FOLDER_MIME) throw new Oops("That file isn't available.", 404);
  let parents: string[] = meta.parents || [], ok = false;
  for (let depth = 0; depth < 4 && parents.length && !ok; depth++) {
    if (parents.includes(co.drive_folder_id)) { ok = true; break; }
    const up = await gdrive(tok, `${DAPI}/${parents[0]}?fields=parents`).catch(() => ({}));
    parents = up.parents || [];
  }
  if (!ok) throw new Oops("That file isn't available.", 404);
  const r = await fetch(`${DAPI}/${id}?alt=media`, { headers: { authorization: `Bearer ${tok}` } });
  if (!r.ok || !r.body) throw new Oops("Couldn't get that file. Try again.", 502);
  return new Response(r.body, { headers: { ...cors, "content-type": meta.mimeType || "application/octet-stream", "x-file-name": encodeURIComponent(meta.name), "access-control-expose-headers": "x-file-name", ...(meta.size ? { "content-length": String(meta.size) } : {}) } });
}

// Before HQ deletes a company: stop its billing, trash its Drive folder and remove its portal sign-ins.
// Real clients keep their Stripe customer (payment history); test clients are deleted outright.
// Deleting a client: billing stops, Drive folders and the content calendar go, logins are removed.
// A test client (or everything=true) also loses its Stripe customer and its signed-contract folder.
async function purge(who: any, everything = false) {
  if (!who.team) throw new Oops("Team only.", 403);
  const done: string[] = [];
  const { data: plan } = await admin.from("client_plans").select("stripe_customer_id,stripe_subscription_id,is_test").eq("company_id", who.companyId).maybeSingle();
  const wipe = everything || !!plan?.is_test;
  if (plan?.stripe_subscription_id && STRIPE_KEY) {
    await stripe("DELETE", `subscriptions/${plan.stripe_subscription_id}`).catch((e) => { if (!/No such subscription|canceled/i.test(String(e))) throw e; });
    done.push("billing stopped");
  }
  if (wipe && plan?.stripe_customer_id && STRIPE_KEY) {
    await stripe("DELETE", `customers/${plan.stripe_customer_id}`).catch((e) => { if (!/No such customer/i.test(String(e))) throw e; });
  }
  const { data: co } = await admin.from("companies").select("name,drive_folder_id,content_calendar_id").eq("id", who.companyId).single();
  const { data: dels } = await admin.from("deliverables").select("drive_folder_id").eq("company_id", who.companyId).not("drive_folder_id", "is", null);
  const folders = [co?.drive_folder_id, ...(dels || []).map((d: any) => d.drive_folder_id)].filter(Boolean) as string[];
  if (folders.length && (await driveReady())) {
    const tok = await gmailToken();
    for (const id of folders) {
      await gdrive(tok, `${DAPI}/${id}?fields=id`, { method: "PATCH", body: JSON.stringify({ trashed: true }) })
        .catch((e) => { if (!/not found/i.test(String(e))) throw new Oops("Couldn't trash their Drive folder: " + String(e).slice(0, 120), 502); });
    }
    done.push("Drive folder trashed");
  }
  if (co?.content_calendar_id && (await driveReady())) {
    const tok = await gmailToken();
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(co.content_calendar_id)}`, { method: "DELETE", headers: { authorization: `Bearer ${tok}` } });
    if (r.ok || r.status === 404 || r.status === 410) done.push("content calendar deleted");
  }
  if (wipe && co?.name && (await driveReady())) {
    // Their signed-agreement folder: Contracts/<business name> in hello@'s Drive.
    const tok = await gmailToken(), esc = (x: string) => x.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const find = async (name: string, parent?: string) => (await gdrive(tok, `${DAPI}?fields=files(id)&q=${encodeURIComponent(`mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${esc(name)}' and '${parent || "root"}' in parents`)}`))?.files || [];
    for (const root of await find("Contracts")) for (const f of await find(String(co.name).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim(), root.id)) {
      await gdrive(tok, `${DAPI}/${f.id}?fields=id`, { method: "PATCH", body: JSON.stringify({ trashed: true }) }); done.push("signed contract trashed");
    }
  }
  const { data: users } = await admin.from("client_users").select("email").eq("company_id", who.companyId);
  const { data: team } = await admin.from("team_members").select("email");
  const keep = new Set((team || []).map((t: any) => String(t.email).toLowerCase()));
  const emails = (users || []).map((u: any) => String(u.email).toLowerCase()).filter((e) => !keep.has(e));
  if (emails.length) {
    const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
    for (const u of list?.users || []) if (emails.includes(String(u.email).toLowerCase())) await admin.auth.admin.deleteUser(u.id);
    done.push("portal logins removed");
  }
  return { ok: true, done };
}

// Everything dated for the Calendar tab: post dates, shoots and meetings, from 3 months back to 6 ahead.
function calendarFor(work: any[], shoots: any[], meets: any[]) {
  const from = addMonths(ymd(new Date()), -3), to = addMonths(ymd(new Date()), 6);
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
  const out: any[] = [];
  for (const d of work) if (d.post_date && d.post_date >= from && d.post_date <= to)
    out.push({ date: d.post_date, type: "post", title: d.title, detail: `${d.kind}${Number(d.qty) > 1 ? ` (${d.qty})` : ""}`, stage: d.stage_label, posted: d.stage === "Posted", id: d.id });
  for (const s of shoots) { const day = ymd(new Date(s.starts_at)); if (day >= from && day <= to)
    out.push({ date: day, time: time(s.starts_at), type: "shoot", title: "Shoot", detail: `${Number(s.hours)} hours${s.location ? " · " + s.location : ""}` }); }
  for (const m of (meets || []).filter((x: any) => { const d = ymd(new Date(x.starts_at)); return d >= from && d <= to; })) out.push({ date: ymd(new Date(m.starts_at)), time: time(m.starts_at), type: "meeting", title: "Meeting with Storygrain", detail: "" });
  return out.sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
}

// Shoot booking links we've shared to their portal that haven't been used yet.
async function shootLinks(companyId: string) {
  const { data: links } = await admin.from("booking_links").select("id,token,duration_min,expires_at").eq("company_id", companyId).eq("kind", "shoot").eq("show_in_portal", true).gt("expires_at", new Date().toISOString());
  if (!links?.length) return [];
  const { data: used } = await admin.from("bookings").select("link_id").in("link_id", links.map((l: any) => l.id)).eq("status", "booked");
  const taken = new Set((used || []).map((u: any) => u.link_id));
  return links.filter((l: any) => !taken.has(l.id)).map((l: any) => ({ url: `https://hq.storygrain.co/meet/${l.token}`, hours: l.duration_min / 60, expires: l.expires_at.slice(0, 10) }));
}

/* ---------- who's asking ---------- */
async function caller(req: Request, as?: string) {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) throw new Oops("Please sign in again.", 401);
  const { data } = await admin.auth.getUser(tok);
  const email = (data?.user?.email || "").toLowerCase();
  if (!email) throw new Oops("Please sign in again.", 401);
  const [{ data: team }, { data: cu }] = await Promise.all([
    admin.from("team_members").select("name").eq("email", email).maybeSingle(),
    admin.from("client_users").select("id,company_id,name,active").eq("email", email).maybeSingle(),
  ]);
  if (team && !as) {
    // A team email that also has its own client login (the demo client) signs in as that client.
    if (cu?.active) return { email, name: (cu.name as string) || team.name, companyId: cu.company_id as string, team: false, userId: cu.id as string };
  }
  if (team) {
    if (!as) throw new Oops("Pick a client in HQ and use View as client.", 403);
    const { data: co } = await admin.from("companies").select("id").eq("id", as).maybeSingle();
    if (!co) throw new Oops("That client wasn't found.", 404);
    return { email, name: team.name as string, companyId: co.id as string, team: true };
  }
  if (!cu || !cu.active) throw new Oops("This email doesn't have portal access. Reply to any of our emails and we'll sort it out.", 403);
  // View as client from HQ while this browser is still signed in with a client login (like the demo's): sign out and ask for a team email.
  if (as && cu.company_id !== as) throw new Oops("You're signed in with a client login. To view another client, sign in with your Storygrain team email.", 401);
  return { email, name: (cu.name as string) || "", companyId: cu.company_id as string, team: false, userId: cu.id as string };
}

/* ---------- dashboard ---------- */
async function dashboard(who: any) {
  const id = who.companyId;
  const today = ymd(new Date());
  const in14 = addDays(today, 14);
  const mStart = monthStart(today), mEnd = monthEnd(today);
  const histStart = addMonths(mStart, -5);
  // Everything is fetched at the same time; billing (the slow part, it asks Stripe) starts as soon as the plan is known.
  const planQ = Promise.resolve(admin.from("client_plans").select("package,monthly_price,start_date,min_months,shoot_hours,videos_included,photos_included,status,end_date,is_test,stripe_customer_id,stripe_subscription_id").eq("company_id", id).maybeSingle()); // one request, shared by the plan and billing
  const billQ = planQ.then(({ data }) => billing(data)).catch((e: unknown) => { console.error(e); return { connected: true, error: true }; });
  const sideQ = Promise.all([
    who.userId ? admin.from("client_users").select("requests_seen_at,content_seen_at,tour_seen_at").eq("id", who.userId).single() : Promise.resolve({ data: null }),
    shootLinks(id), mediaUrl(id),
    admin.from("bookings").select("starts_at,title,kind").eq("company_id", id).eq("status", "booked").neq("kind", "shoot"),
    !who.team && who.userId ? admin.from("client_users").update({ last_seen_at: new Date().toISOString() }).eq("id", who.userId) : null,
  ]);
  const [{ data: co }, { data: plan }, { data: items }, { data: shoots }, { data: reqs }, { data: files }, { data: reports }] = await Promise.all([
    admin.from("companies").select("name").eq("id", id).single(),
    planQ,
    admin.from("deliverables").select("id,title,kind,stage,qty,shoot_date,due,post_date,review_url,posted_url,client_feedback,client_decision,client_reviewed_at,updated_at,drive_folder_id,drive_folder_url,client_updated_at,addon_amount,addon_invoice_id").eq("company_id", id).eq("client_visible", true),
    admin.from("shoots").select("id,starts_at,hours,location,details,status").eq("company_id", id).neq("status", "Cancelled").order("starts_at"),
    admin.from("client_requests").select("id,kind,addon,subject,body,status,reply,created_at,done_at,deliverable_id,replied_at,billed_amount,stripe_invoice_id").eq("company_id", id).order("created_at", { ascending: false }).limit(50),
    admin.from("client_files").select("id,name,size,mime,uploaded_by,created_at,folder").eq("company_id", id).order("created_at", { ascending: false }).limit(100),
    admin.from("client_reports").select("id,month,summary,link").eq("company_id", id).order("month", { ascending: false }).limit(12),
  ]);
  const [[{ data: me }, links, media, { data: meets }], bill] = await Promise.all([sideQ, billQ]) as any;
  const newer = (a: string | null, b: string | null) => !!(a && b && a > b);

  const work = (items || []).map((d: any) => ({ ...d, date: workDate(d), stage_label: STAGE_LABEL[d.stage] || d.stage }));
  const inMonth = (d: any, a: string, b: string) => d.date && d.date >= a && d.date <= b;
  const done = (d: any) => ["Approved", "Posted"].includes(d.stage);
  const sum = (arr: any[]) => arr.reduce((n, d) => n + (Number(d.qty) || 1), 0);

  const usage = (a: string, b: string) => {
    const m = work.filter((d: any) => inMonth(d, a, b));
    const inc = m.filter((d: any) => !d.addon_amount); // paid add-ons don't use up what the package includes
    const v = inc.filter((d: any) => VIDEO.includes(d.kind)), p = inc.filter((d: any) => PHOTO.includes(d.kind));
    const sh = (shoots || []).filter((s: any) => { const day = ymd(new Date(s.starts_at)); return day >= a && day <= b; });
    const pastHours = sh.filter((s: any) => s.status === "Done" || new Date(s.starts_at) < new Date()).reduce((n: number, s: any) => n + Number(s.hours || 0), 0);
    return {
      start: a, end: b,
      videos: { delivered: sum(v.filter(done)), planned: sum(v), included: plan?.videos_included ?? null },
      photos: { delivered: sum(p.filter(done)), planned: sum(p), included: plan?.photos_included ?? null },
      shoot_hours: { used: pastHours, scheduled: sh.reduce((n: number, s: any) => n + Number(s.hours || 0), 0), included: plan?.shoot_hours ?? null },
      // Shoots are a day, not hours to spend: the portal shows whether this month's shoot day is done, coming up, or not set.
      shoot: sh.length ? (() => { const f = [...sh].sort((x: any, y: any) => x.starts_at.localeCompare(y.starts_at))[0]; return { at: f.starts_at, done: f.status === "Done" || new Date(f.starts_at) < new Date() }; })() : null,
      pieces: { delivered: m.filter(done).length, total: m.length, posted: m.filter((d: any) => d.stage === "Posted").length },
    };
  };

  const upcoming: any[] = [];
  for (const s of shoots || []) {
    const day = ymd(new Date(s.starts_at));
    if (day >= today && day <= in14 && s.status === "Scheduled") upcoming.push({ date: day, at: s.starts_at, type: "Shoot", title: `Shoot day (${Number(s.hours)} hr${Number(s.hours) === 1 ? "" : "s"})`, detail: [s.location, s.details].filter(Boolean).join(" · ") });
  }
  for (const d of work) {
    if (d.post_date && d.post_date >= today && d.post_date <= in14 && d.stage !== "Posted") upcoming.push({ date: d.post_date, type: "Goes live", title: d.title, detail: d.kind, id: d.id });
    else if (d.due && d.due >= today && d.due <= in14 && !done(d) && d.stage !== "Client review") upcoming.push({ date: d.due, type: "Delivery", title: d.title, detail: d.kind, id: d.id });
  }
  upcoming.sort((a, b) => (a.at || a.date).localeCompare(b.at || b.date));

  const waiting = work.filter((d: any) => d.stage === "Client review").map((d: any) => ({ id: d.id, title: d.title, kind: d.kind, due: d.due, review_url: d.review_url, files_url: d.drive_folder_url, folder: d.drive_folder_id, rounds: (d.client_feedback || "").split("\n---\n").filter(Boolean).length }));

  let agreement = null;
  if (plan?.start_date) {
    const minEnd = addDays(addMonths(plan.start_date, plan.min_months || 3), -1);
    agreement = { start_date: plan.start_date, min_months: plan.min_months || 3, min_end: minEnd, in_minimum: today <= minEnd, status: plan.status, end_date: plan.end_date };
  }
  const months = [];
  for (let i = 0; i < 6; i++) { const a = addMonths(mStart, -i); if (plan?.start_date && monthEnd(a) < plan.start_date) break; months.push(usage(a, monthEnd(a))); }

  return {
    viewer: { name: who.name, email: who.email, team: !!who.team, show_tour: !who.team && !!me && !me.tour_seen_at },
    company: { name: co?.name || "" },
    plan: plan ? { package: plan.package, monthly_price: plan.monthly_price, status: plan.status, is_test: plan.is_test,
      shoot_hours: plan.shoot_hours, videos_included: plan.videos_included, photos_included: plan.photos_included,
      next_bill: plan.status === "Active" ? addMonths(mStart, 1) : null } : null,
    agreement,
    billing: bill,
    month: usage(mStart, mEnd),
    months,
    upcoming,
    waiting,
    work: work.filter((d: any) => !d.date || d.date >= histStart).sort((a: any, b: any) => (b.date || "9999").localeCompare(a.date || "9999"))
      .map(({ id, title, kind, stage, stage_label, qty, date, due, post_date, shoot_date, review_url, posted_url, client_decision, client_reviewed_at, drive_folder_id, drive_folder_url, client_updated_at, addon_amount, addon_invoice_id }: any) =>
        ({ id, title, kind, stage, stage_label, qty, date, due, post_date, shoot_date, review_url, posted_url, client_decision, client_reviewed_at, files_url: drive_folder_url, folder: drive_folder_id, addon: addon_amount ? { amount: Number(addon_amount), invoice: addon_invoice_id || null } : null, is_new: newer(client_updated_at, me?.content_seen_at) })),
    requests: (reqs || []).map((r: any) => ({ ...r, is_new: newer(r.replied_at, me?.requests_seen_at) })),
    unread: { content: work.filter((d: any) => newer(d.client_updated_at, me?.content_seen_at)).length, requests: (reqs || []).filter((r: any) => newer(r.replied_at, me?.requests_seen_at)).length },
    files: files || [],
    reports: reports || [],
    addons: ADDONS,
    shoot_links: links,
    calendar: calendarFor(work, shoots || [], meets || []),
    contact: { email: TEAM },
    media_url: media,
  };
}

/* ---------- actions ---------- */
async function addTask(title: string, companyId: string, dueInDays = 1) {
  const { data } = await admin.from("tasks").insert({ title: title.slice(0, 200), company_id: companyId, due: addDays(ymd(new Date()), dueInDays), created_by: "Client portal" }).select("id").single();
  return data?.id as string | undefined;
}

// Heads-up to hello@ for everything a client does in the portal, so nothing waits on someone opening HQ.
// Test clients still send (marked "Test:") so the flow can be checked; the team clicking around in View as client doesn't.
async function alertTeam(who: any, subject: string, lines: string[]) {
  const companyId = who.companyId;
  if (who.team) return;
  try {
    const { data: plan } = await admin.from("client_plans").select("is_test").eq("company_id", companyId).maybeSingle();
    if (plan?.is_test) subject = `Test: ${subject}`;
    const link = `https://hq.storygrain.co/#/companies/${companyId}`;
    const text = [...lines, "", `Reply in HQ: ${link}`].join("\n");
    const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1E2420">${lines.map((l) => `<p style="margin:0 0 10px;white-space:pre-wrap">${esc(l)}</p>`).join("")}<p><a href="${link}" style="color:#2D3A33;font-weight:600">Reply in HQ</a></p></div>`;
    await sendMail(TEAM, `[Portal] ${subject}`, html, text);
  } catch (err) { console.error("alert", err); }
}

async function review(who: any, b: any) {
  const decision = b.decision === "approve" ? "approve" : b.decision === "changes" ? "changes" : null;
  if (!decision) throw new Oops("Pick approve or request changes.");
  const { data: d } = await admin.from("deliverables").select("id,title,stage,company_id,client_visible,client_feedback").eq("id", b.id).maybeSingle();
  if (!d || d.company_id !== who.companyId || !d.client_visible) throw new Oops("That item wasn't found.", 404);
  if (d.stage !== "Client review") throw new Oops("This one isn't waiting on your review anymore.");
  const now = new Date().toISOString();
  if (decision === "approve") {
    await admin.from("deliverables").update({ stage: "Approved", client_decision: "Approved", client_reviewed_at: now }).eq("id", d.id);
    const { data: co } = await admin.from("companies").select("name").eq("id", who.companyId).single();
    await alertTeam(who, `${co?.name} approved: ${d.title}`, [`${who.name || who.email} approved "${d.title}". It's ready to post.`]);
    return { ok: true, message: "Approved. Thanks!" };
  }
  const feedback = clean(b.feedback, 3000);
  if (!feedback) throw new Oops("Tell us what you'd like changed.");
  const entry = `${ymd(new Date())} (${who.name || who.email}): ${feedback}`;
  const all = d.client_feedback ? `${d.client_feedback}\n---\n${entry}` : entry;
  await admin.from("deliverables").update({ stage: "Editing", client_decision: "Changes requested", client_reviewed_at: now, client_feedback: all }).eq("id", d.id);
  const taskId = await addTask(`Changes requested: ${d.title}`, who.companyId, 2);
  await admin.from("client_requests").insert({ company_id: who.companyId, kind: "Revision", deliverable_id: d.id, subject: `Changes to ${d.title}`, body: feedback, task_id: taskId || null, created_by: who.name ? `${who.name} <${who.email}>` : who.email });
  const { data: co } = await admin.from("companies").select("name").eq("id", who.companyId).single();
  await alertTeam(who, `${co?.name} asked for changes: ${d.title}`, [`${who.name || who.email} asked for changes to "${d.title}":`, feedback]);
  return { ok: true, message: "Got it. We'll make the changes and send it back for review." };
}

async function request(who: any, b: any) {
  const kind = ["Question", "Add-on", "Change"].includes(b.kind) ? b.kind : "Question"; // Revision only comes from review; old "Other" requests count as questions
  let subject = clean(b.subject, 160);
  const body = clean(b.body, 4000);
  const addon = kind === "Add-on" ? clean(b.addon, 120) || null : null;
  if (kind === "Change") {
    // Plan changes pick a package instead of typing a subject.
    const { data: cur } = await admin.from("client_plans").select("package").eq("company_id", who.companyId).maybeSingle();
    const to = ["Starter", "Standard", "Full"].includes(b.plan) ? b.plan : null;
    if (!to) throw new Oops("Pick the plan you'd like to switch to.");
    if (to === cur?.package) throw new Oops(`You're already on ${to}.`);
    subject = `Switch from ${cur?.package || "current plan"} to ${to}`;
  }
  if (!subject && !addon) throw new Oops("Add a short subject.");
  const title = subject || addon!;
  const { data: co } = await admin.from("companies").select("name").eq("id", who.companyId).single();
  const taskId = await addTask(`${kind === "Add-on" ? "Add-on request" : kind === "Change" ? "Plan change request" : "Client question"} from ${co?.name}: ${title}`, who.companyId, 1);
  await admin.from("client_requests").insert({ company_id: who.companyId, kind, addon, subject: title, body: body || null, task_id: taskId || null, created_by: who.name ? `${who.name} <${who.email}>` : who.email });
  await alertTeam(who, `${kind === "Add-on" ? "Add-on request" : kind === "Change" ? "Plan change request" : "Question"} from ${co?.name}: ${title}`, [`${who.name || who.email} (${who.email}) sent ${kind === "Add-on" ? "an add-on request" : kind === "Change" ? "a plan change request" : "a question"}${addon ? ` for ${addon}` : ""}:`, title, ...(body ? [body] : [])]);
  return { ok: true, message: "Sent. We'll get back to you within one business day." };
}

async function cancelRequest(who: any, b: any) {
  const { data: r } = await admin.from("client_requests").select("id,company_id,status,task_id,subject,companies(name)").eq("id", b.id).maybeSingle();
  if (!r || r.company_id !== who.companyId) throw new Oops("That request wasn't found.", 404);
  if (r.status !== "Open") throw new Oops("We've already answered this one. Send a new request if something changed.");
  await admin.from("client_requests").update({ status: "Canceled", done_at: new Date().toISOString() }).eq("id", r.id);
  if (r.task_id) await admin.from("tasks").update({ done: true }).eq("id", r.task_id);
  await alertTeam(who, `${(r as any).companies?.name} canceled a request: ${r.subject}`, [`${who.name || who.email} canceled their request "${r.subject}". Nothing to do.`]);
  return { ok: true, message: "Request canceled." };
}

async function uploadStart(who: any, b: any) {
  const size = Number(b.size) || 0;
  if (size <= 0) throw new Oops("That file looks empty.");
  if (size > 10 * 1024 ** 3) throw new Oops("That file is over 10 GB. Send it as a Google Drive or Dropbox link in a request instead.");
  if (!(await driveReady())) throw new Oops("Uploads are paused for a moment. Email hello@storygrain.co and we'll sort it out.");
  const name = clean(b.name, 200) || "file", mime = clean(b.mime, 120) || "application/octet-stream";
  const origin = REDIRECTS.map((r) => new URL(r).origin).find((o) => o === b.origin) || "https://client.storygrain.co";
  const kind = FOLDER_FOR(mime, name);
  const tok = await gmailToken();
  const parent = await clientFolder(tok, who.companyId, kind);
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType,webViewLink,parents", {
    method: "POST",
    headers: { authorization: `Bearer ${tok}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-type": mime, "x-upload-content-length": String(size), origin },
    body: JSON.stringify({ name, parents: [parent], description: `Sent by ${who.name || who.email} through the client portal` }),
  });
  const url = r.headers.get("location");
  if (!r.ok || !url) throw new Error("Drive upload: " + (await r.text()).slice(0, 200));
  return { upload_url: url, folder: kind };
}

async function uploadDone(who: any, b: any) {
  const id = clean(b.file_id, 200);
  const tok = await gmailToken();
  const f = await gdrive(tok, `${DAPI}/${id}?fields=id,name,size,mimeType,webViewLink,parents,trashed`).catch(() => null);
  const kind = FOLDER_FOR(clean(b.mime, 120), clean(b.name, 200));
  const expected = f ? await clientFolder(tok, who.companyId, kind) : null;
  if (!f || f.trashed || !(f.parents || []).includes(expected)) throw new Oops("The upload didn't finish. Try again.");
  await gdrive(tok, `${DAPI}/${id}/permissions`, { method: "POST", body: JSON.stringify({ role: "reader", type: "anyone", allowFileDiscovery: false }) });
  const { data: co } = await admin.from("companies").select("name").eq("id", who.companyId).single();
  await admin.from("client_files").insert({ company_id: who.companyId, drive_file_id: f.id, drive_url: f.webViewLink, folder: kind, name: f.name, size: Number(f.size) || null, mime: f.mimeType, uploaded_by: who.name || who.email });
  const since = new Date(Date.now() - 3600e3).toISOString();
  const { data: recent } = await admin.from("tasks").select("id").eq("company_id", who.companyId).eq("done", false).like("title", "New files from%").gte("created_at", since).limit(1);
  // One task and one email per hour of uploading, not one per file.
  if (!recent?.length) {
    await addTask(`New files from ${co?.name} in the portal (Drive: Clients / ${co?.name} / Uploads)`, who.companyId, 1);
    await alertTeam(who, `New files from ${co?.name}`, [`${who.name || who.email} is uploading files in the portal. First one: ${f.name} (${kind}).`, `They're in Drive: Clients / ${co?.name} / Uploads.`]);
  }
  return { ok: true, folder: kind };
}

async function fileUrl(who: any, b: any) {
  const { data: f } = await admin.from("client_files").select("path,company_id,name,drive_url").eq("id", b.id).maybeSingle();
  if (!f || f.company_id !== who.companyId) throw new Oops("That file wasn't found.", 404);
  if (f.drive_url) return { url: f.drive_url };
  const { data, error } = await admin.storage.from("client-files").createSignedUrl(f.path, 600, { download: f.name });
  if (error) throw new Error(error.message);
  return { url: data.signedUrl };
}

async function login(b: any) {
  const email = clean(b.email, 200).toLowerCase();
  const redirect = clean(b.redirect, 300);
  const generic = { ok: true, message: "If that email has portal access, a sign-in link is on its way. Check your inbox." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Oops("Enter a valid email.");
  if (!REDIRECTS.some((r) => redirect === r || redirect.startsWith(r + "/"))) throw new Oops("Sign in from client.storygrain.co.");
  let { data: cu } = await admin.from("client_users").select("id,name,active,last_link_at,link_count").eq("email", email).maybeSingle();
  if (!cu) {
    // the team can sign in too, to use View as client
    const { data: tm } = await admin.from("team_members").select("name").eq("email", email).maybeSingle();
    if (tm) cu = { id: null, name: tm.name, active: true, last_link_at: null, link_count: 0 };
  }
  if (!cu || !cu.active) return generic;
  const recent = cu.last_link_at && Date.now() - new Date(cu.last_link_at).getTime() < 3600e3;
  if (recent && cu.link_count >= 5) throw new Oops("That's a lot of sign-in links in an hour. Use the newest one in your inbox, or try again later.", 429);
  const { error: ce } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (ce && !/already|registered|exists/i.test(ce.message)) throw new Error("Account: " + ce.message);
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: redirect } });
  if (error || !link?.properties?.action_link) throw new Error("Link: " + (error?.message || "no link"));
  const mail = loginEmail(cu.name || "", link.properties.action_link);
  await sendMail(email, "Your Storygrain sign-in link", mail.html, mail.text);
  if (cu.id) await admin.from("client_users").update({ last_link_at: new Date().toISOString(), link_count: recent ? cu.link_count + 1 : 1 }).eq("id", cu.id);
  return generic;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Not found" }, 404);
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "login") return json(await login(b));
    // Server-side cleanup of a test client (run from the database with the cron token), same as HQ's Delete plus everything.
    if (b.action === "purge" && req.headers.get("x-cron-token")) {
      const { data: ct } = await admin.from("app_secrets").select("value").eq("key", "cron_token").maybeSingle();
      if (!ct?.value || req.headers.get("x-cron-token") !== ct.value || !b.as) return json({ error: "Forbidden" }, 403);
      return json(await purge({ team: true, companyId: String(b.as) }, true));
    }
    // Server-side check that Stripe is set up: makes sure the packages and webhook exist and reports the mode.
    if (b.action === "stripe_setup" && req.headers.get("x-cron-token")) {
      const { data: ct } = await admin.from("app_secrets").select("value").eq("key", "cron_token").maybeSingle();
      if (!ct?.value || req.headers.get("x-cron-token") !== ct.value) return json({ error: "Forbidden" }, 403);
      const cat = await catalog();
      return json({ live: STRIPE_KEY.includes("_live_"), card_fee_on: cardFeeOn(), packages: Object.fromEntries(Object.entries(cat).map(([k, v]) => [k, v.price])) });
    }
    // Server-side resend of the "New Storygrain invoice" email for a company's latest open invoice (also used for previews on the test client).
    if (b.action === "invoice_email" && req.headers.get("x-cron-token")) {
      const { data: ct } = await admin.from("app_secrets").select("value").eq("key", "cron_token").maybeSingle();
      if (!ct?.value || req.headers.get("x-cron-token") !== ct.value || !b.as) return json({ error: "Forbidden" }, 403);
      const { data: plan } = await admin.from("client_plans").select("*").eq("company_id", String(b.as)).maybeSingle();
      if (!plan?.stripe_customer_id) return json({ error: "No billing for that company" }, 404);
      const open = await stripe("GET", "invoices", { customer: plan.stripe_customer_id, status: "open", limit: "1" });
      const inv = open?.data?.[0];
      if (!inv) return json({ error: "No open invoice" }, 404);
      await invoiceEmail(String(b.as), plan, inv, clean(b.what, 120) || inv.lines?.data?.[0]?.description || "your content package");
      return json({ ok: true, invoice: inv.id, amount: inv.amount_due });
    }
    const who = await caller(req, b.as);
    if (b.action === "dashboard") return json(await dashboard(who));
    if (b.action === "file_url") return json(await fileUrl(who, b));
    if (b.action === "media") return json(await media(who));
    if (b.action === "media_file") return await mediaFile(who, b);
    if (b.action === "billing_setup") return json(await billingSetup(who, b));
    if (b.action === "billing_manage") return json(await billingManage(who, b));
    if (b.action === "invite") return json(await invite(who, b));
    if (b.action === "purge") return json(await purge(who));
    if (b.action === "seen") {
      if (!who.team && ["content", "requests", "tour"].includes(b.tab)) await admin.from("client_users").update({ [`${b.tab}_seen_at`]: new Date().toISOString() }).eq("id", who.userId);
      return json({ ok: true });
    }
    if (who.team) throw new Oops("You're viewing this client's portal as the team, so this is view only.", 403);
    if (b.action === "review") return json(await review(who, b));
    if (b.action === "request") return json(await request(who, b));
    if (b.action === "cancel_request") return json(await cancelRequest(who, b));
    if (b.action === "upload_start") return json(await uploadStart(who, b));
    if (b.action === "upload_done") return json(await uploadDone(who, b));
    if (b.action === "billing_portal") return json(await billingPortal(who, b));
    if (b.action === "pay_start") return json(await payStart(who, b));
    if (b.action === "pay_saved") return json(await paySaved(who, b));
    if (b.action === "setup_start") return json(await setupStart(who));
    if (b.action === "setup_done") return json(await setupDone(who, b));
    throw new Oops("Unknown action.");
  } catch (err) {
    if (err instanceof Oops) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: "Something went wrong on our end. Try again, or email hello@storygrain.co." }, 500);
  }
});
