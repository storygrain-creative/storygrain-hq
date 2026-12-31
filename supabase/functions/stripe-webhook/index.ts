// Stripe events -> HQ. Every event is checked by fetching it back from Stripe with our key,
// so a forged request can't change anything (no webhook signing secret to manage).
//
// invoice.created                  -> adds the credit card fee to a monthly autopay invoice when the card on file is a credit card
// invoice.paid                     -> note on the company
// invoice.payment_failed           -> task + email to hello@ (real clients only)
// customer.subscription.updated    -> plan status Ending when it's set to cancel, back to Active if resumed
// customer.subscription.deleted    -> plan status Ended
import { createClient } from "npm:@supabase/supabase-js@2";

const KEY = Deno.env.get("STRIPE_SECRET_KEY") || "";
const TEAM = "hello@storygrain.co";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const money = (cents: number) => "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0 });
const ymd = (s: number) => new Date(s * 1000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const monthOf = (s: number) => new Date(s * 1000).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "America/Chicago" });

async function gmailToken() {
  const { data } = await admin.from("app_secrets").select("value").eq("key", "gmail_refresh_token").maybeSingle();
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: data?.value || "", grant_type: "refresh_token" }) }).then((r) => r.json());
  return r.access_token as string;
}
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
async function alert(subject: string, text: string) {
  try {
    const tok = await gmailToken();
    const raw = [`From: Storygrain HQ <${TEAM}>`, `To: ${TEAM}`, `Subject: [Portal] ${subject}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(text)].join("\r\n");
    await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" },
      body: JSON.stringify({ raw: b64(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") }) });
  } catch (e) { console.error("alert", e); }
}

function form(obj: any, prefix = "", out: string[] = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out); else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}
// Credit card fee (surcharge). Passes Stripe's card cost (2.9% + 30 cents) to clients who pay by CREDIT card.
// Bank payments and debit or prepaid cards never get a fee (card network rules and federal law).
// Off until the CARD_FEE_FROM secret holds a start date (YYYY-MM-DD): Visa wants 30 days' written notice to Stripe first.
const CARD_FEE_FROM = Deno.env.get("CARD_FEE_FROM") || "";
const cardFeeOn = () => !!CARD_FEE_FROM && new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) >= CARD_FEE_FROM;
// 2.9% + 30¢, never more than the 3% US cap on credit card surcharges.
const cardFee = (cents: number) => Math.min(Math.round(cents * 0.029) + 30, Math.floor(cents * 0.03));
const CARD_FEE_LABEL = "Credit card processing fee (2.9% + 30¢)";
async function stripe(method: string, path: string, body?: any) {
  const r = await fetch(`https://api.stripe.com/v1/${path}${method === "GET" && body ? "?" + form(body) : ""}`, {
    method, headers: { authorization: `Bearer ${KEY}`, "content-type": "application/x-www-form-urlencoded", "stripe-version": "2025-03-31.basil" },
    body: method === "GET" ? undefined : form(body || {}) });
  const j = await r.json();
  if (!r.ok) throw new Error("Stripe: " + (j.error?.message || r.status));
  return j;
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

async function planFor(customer: string) {
  const { data } = await admin.from("client_plans").select("company_id,is_test,companies(name)").eq("stripe_customer_id", customer).maybeSingle();
  return data as any;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  if (!KEY) return new Response("not configured", { status: 503 });
  const body = await req.json().catch(() => ({}));
  if (!body?.id || !String(body.id).startsWith("evt_")) return new Response("bad request", { status: 400 });
  const r = await fetch(`https://api.stripe.com/v1/events/${body.id}`, { headers: { authorization: `Bearer ${KEY}` } });
  if (!r.ok) return new Response("unknown event", { status: 400 });
  const ev = await r.json();
  const o = ev.data?.object || {};
  const plan = o.customer ? await planFor(o.customer) : null;
  if (!plan) return Response.json({ ignored: ev.type });
  const name = plan.companies?.name || "A client";
  const now = new Date().toISOString();

  if (ev.type === "invoice.created" && cardFeeOn() && !o.metadata?.card_fee_for) {
    try {
      const inv = await stripe("GET", `invoices/${o.id}`);
      const subId = inv.parent?.subscription_details?.subscription || inv.subscription;
      if (inv.status === "draft" && subId && inv.amount_due > 0 && !(inv.lines?.data || []).some((l: any) => l.description === CARD_FEE_LABEL)) {
        const sub = await stripe("GET", `subscriptions/${typeof subId === "string" ? subId : subId.id}`);
        let pm = inv.default_payment_method || sub.default_payment_method;
        if (!pm) pm = (await stripe("GET", `customers/${inv.customer}`)).invoice_settings?.default_payment_method;
        const m = pm ? (typeof pm === "string" ? await stripe("GET", `payment_methods/${pm}`) : pm) : null;
        if (sub.collection_method === "charge_automatically" && m?.type === "card" && m.card?.funding === "credit") {
          await stripe("POST", "invoiceitems", { customer: inv.customer, invoice: inv.id, amount: cardFee(inv.amount_due), currency: "usd", description: CARD_FEE_LABEL });
        }
      }
    } catch (e) { console.error("card_fee", e); }
  }
  if (ev.type === "invoice.paid" && o.amount_paid > 0 && !o.metadata?.card_fee_for) {
    let auto = "";
    const subId = o.parent?.subscription_details?.subscription || o.subscription;
    if (subId) {
      try { const r = await autopayFrom(typeof subId === "string" ? subId : subId.id, o.id); if (r.on && !r.already) auto = ` Autopay is now on (${r.label}), so future months charge automatically.`; }
      catch (e) { console.error("autopay", e); }
    }
    // first payment from a Signed client makes them an Active Client
    const { data: deal } = await admin.from("deals").select("id,stage").eq("company_id", plan.company_id).order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (deal?.stage === "Signed") await admin.from("deals").update({ stage: "Active Client" }).eq("id", deal.id);
    await admin.from("notes").insert({ company_id: plan.company_id, title: `Paid ${money(o.amount_paid)}`, body: `Invoice ${o.number || ""} for ${monthOf(o.lines?.data?.[0]?.period?.start || o.created)} was paid.${auto}`, created_by: "Stripe" });
  }
  if (ev.type === "invoice.payment_failed") {
    await admin.from("tasks").insert({ title: `Payment failed for ${name}: ${money(o.amount_due)} (invoice ${o.number || ""})`, company_id: plan.company_id, due: ymd(Date.now() / 1000), created_by: "Stripe" });
    if (!plan.is_test) await alert(`Payment failed: ${name}`, `${name}'s payment of ${money(o.amount_due)} didn't go through (invoice ${o.number || ""}).\n\nOpen in HQ: https://hq.storygrain.co/#/companies/${plan.company_id}`);
  }
  if (ev.type === "customer.subscription.updated") {
    if (o.cancel_at_period_end || o.cancel_at) {
      const end = o.cancel_at || o.items?.data?.[0]?.current_period_end;
      await admin.from("client_plans").update({ status: "Ending", end_date: end ? ymd(end) : null, updated_at: now, updated_by: "Stripe" }).eq("company_id", plan.company_id).neq("status", "Ended");
    } else if (ev.data?.previous_attributes && ("cancel_at_period_end" in ev.data.previous_attributes || "cancel_at" in ev.data.previous_attributes)) {
      await admin.from("client_plans").update({ status: "Active", end_date: null, updated_at: now, updated_by: "Stripe" }).eq("company_id", plan.company_id).eq("status", "Ending");
    }
  }
  if (ev.type === "customer.subscription.deleted") {
    await admin.from("client_plans").update({ status: "Ended", end_date: ymd(Date.now() / 1000), updated_at: now, updated_by: "Stripe" }).eq("company_id", plan.company_id);
    await admin.from("notes").insert({ company_id: plan.company_id, title: "Subscription ended", body: "Their Storygrain subscription ended in Stripe.", created_by: "Stripe" });
  }
  return Response.json({ handled: ev.type });
});
