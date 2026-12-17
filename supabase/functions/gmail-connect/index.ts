// Connects the shared hello@storygrain.co Google account (Gmail, Calendar, and Drive for backup copies) to HQ (one-time Google sign-in).
import { createClient } from "npm:@supabase/supabase-js@2";

const TEAM = "hello@storygrain.co";
const SCOPES = "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/drive";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const page = (title: string, msg: string) => new Response(
  `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
  <body style="font-family:system-ui;background:#2D3A33;color:#F1EDE6;display:grid;place-items:center;min-height:100vh;margin:0">
  <div style="max-width:420px;padding:24px"><h1 style="font-size:26px">${title}</h1><p style="color:#c9cfc3">${msg}</p>
  <p><a style="color:#A9B59B" href="https://hq.storygrain.co/#/outreach">Back to HQ</a></p></div></body>`,
  { headers: { "content-type": "text/html; charset=utf-8" } });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  if (!clientId || !clientSecret) return page("Not set up yet", "The Google client ID and secret haven't been added to Supabase yet.");
  const redirect = `${Deno.env.get("SUPABASE_URL")}/functions/v1/gmail-connect`;

  const code = url.searchParams.get("code");
  if (!code) {
    const state = crypto.randomUUID();
    await admin.from("app_secrets").upsert({ key: "oauth_state", value: state, updated_at: new Date().toISOString() });
    const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    auth.search = new URLSearchParams({
      client_id: clientId, redirect_uri: redirect, response_type: "code", scope: SCOPES,
      access_type: "offline", prompt: "consent", login_hint: TEAM, state,
    }).toString();
    return Response.redirect(auth.toString(), 302);
  }

  const { data: st } = await admin.from("app_secrets").select("value").eq("key", "oauth_state").single();
  if (!st || st.value !== url.searchParams.get("state")) return page("Link expired", "Start the connection again from HQ.");

  const tok = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: "authorization_code" }),
  }).then((r) => r.json());
  if (!tok.refresh_token) return page("Didn't connect", "Google didn't return access. Try again and approve every permission.");

  const prof = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json());
  if ((prof.emailAddress || "").toLowerCase() !== TEAM) return page("Wrong inbox", `That was ${prof.emailAddress}. HQ only connects ${TEAM}.`);

  const now = new Date().toISOString();
  await admin.from("app_secrets").upsert([
    { key: "gmail_refresh_token", value: tok.refresh_token, updated_at: now },
    { key: "gmail_email", value: TEAM, updated_at: now },
    { key: "google_scopes", value: String(tok.scope || ""), updated_at: now },
  ]);
  await admin.from("app_secrets").delete().eq("key", "oauth_state");
  return page("Google connected", `HQ can now send and read mail, manage meetings on the calendar and save backups and client files to Google Drive for ${TEAM}.`);
});
