// Stripe events -> HQ. Every event is checked by fetching it back from Stripe with our key,
// so a forged request can't change anything (no webhook signing secret to manage).
//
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

  if (ev.type === "invoice.paid" && o.amount_paid > 0) {
    await admin.from("notes").insert({ company_id: plan.company_id, title: `Paid ${money(o.amount_paid)}`, body: `Invoice ${o.number || ""} for ${monthOf(o.lines?.data?.[0]?.period?.start || o.created)} was paid.`, created_by: "Stripe" });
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
