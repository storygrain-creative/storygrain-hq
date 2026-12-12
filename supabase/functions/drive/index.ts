// Deliverable files in Google Drive (hello@ account), for the team in HQ.
// Files go to the existing Drive folder "Clients" / <company> / Videos|Photos|Graphics|Other / <deliverable title>.
// Folders are found by name first, so ones made by hand are reused. Each deliverable folder is
// "anyone with the link can view" so the client can watch and download it from their portal without a Google login.
//
// POST {action:'upload_session', deliverable_id, name, mime, size, origin} -> {upload_url, folder_url}
// POST {action:'list', deliverable_id}                                      -> {files, folder_url}
// POST {action:'remove', deliverable_id, file_id}
import { createClient } from "npm:@supabase/supabase-js@2";

const API = "https://www.googleapis.com/drive/v3/files";
const ROOT = "Clients";
const KIND_FOLDER = (k: string) => /video|reel/i.test(k) ? "Videos" : /photo|carousel/i.test(k) ? "Photos" : /graphic/i.test(k) ? "Graphics" : "Other";
const ORIGINS = ["https://hq.storygrain.co", "https://storygrain-creative.github.io", "https://storygrain-hq.netlify.app"];
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, x-client-info, apikey, content-type", "access-control-allow-methods": "POST,OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
class Oops extends Error { constructor(m: string, public status = 400) { super(m); } }
const secret = async (k: string) => (await admin.from("app_secrets").select("value").eq("key", k).maybeSingle()).data?.value as string | undefined;

async function token() {
  const scopes = (await secret("google_scopes")) || "";
  if (!/auth\/drive(\s|$)/.test(scopes)) throw new Oops("HQ needs full Google Drive access to use your Clients folder. Reconnect Google in HQ.");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: (await secret("gmail_refresh_token"))!, grant_type: "refresh_token" }) }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed");
  return r.access_token as string;
}
async function drive(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${tok}`, "content-type": "application/json", ...(init.headers || {}) } });
  if (r.status === 204) return {};
  const j = await r.json();
  if (!r.ok) throw new Error("Drive: " + (j.error?.message || r.status));
  return j;
}
const clean = (s: string) => String(s || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Untitled";

async function alive(tok: string, id?: string | null) {
  if (!id) return false;
  const f = await drive(tok, `${API}/${id}?fields=id,trashed`).catch(() => null);
  return !!f && !f.trashed;
}
async function folder(tok: string, name: string, parent?: string) {
  const f = await drive(tok, `${API}?fields=id,webViewLink`, { method: "POST", body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }) });
  return f as { id: string; webViewLink: string };
}

const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
// Finds a folder by name (in a parent, or at the top of My Drive), or makes it.
async function findOrMake(tok: string, name: string, parent?: string) {
  const where = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${q(name)}' and '${parent || "root"}' in parents`;
  const { files = [] } = await drive(tok, `${API}?q=${encodeURIComponent(where)}&fields=files(id,webViewLink)&orderBy=createdTime&pageSize=5`);
  return files[0] ? files[0] as { id: string; webViewLink: string } : await folder(tok, name, parent);
}

// Makes sure the deliverable has its folder in Clients / company / kind, moving an older one into place.
async function ensureFolder(tok: string, d: any) {
  let root = await secret("drive_clients_root");
  if (!(await alive(tok, root))) {
    root = (await findOrMake(tok, ROOT)).id;
    await admin.from("app_secrets").upsert({ key: "drive_clients_root", value: root, updated_at: new Date().toISOString() });
  }
  const { data: co } = await admin.from("companies").select("id,name,drive_folder_id").eq("id", d.company_id).single();
  let coFolder = co.drive_folder_id;
  const coOk = coFolder && (await drive(tok, `${API}/${coFolder}?fields=trashed,parents`).catch(() => null));
  if (!coOk || coOk.trashed || !(coOk.parents || []).includes(root)) {
    coFolder = (await findOrMake(tok, clean(co.name), root)).id;
    await admin.from("companies").update({ drive_folder_id: coFolder }).eq("id", co.id);
  }
  const kindFolder = (await findOrMake(tok, KIND_FOLDER(d.kind || ""), coFolder)).id;
  if (d.drive_folder_id) {
    const cur = await drive(tok, `${API}/${d.drive_folder_id}?fields=id,trashed,parents,webViewLink`).catch(() => null);
    if (cur && !cur.trashed) {
      const old = (cur.parents || []).filter((p: string) => p !== kindFolder);
      if (old.length) await drive(tok, `${API}/${cur.id}?addParents=${kindFolder}&removeParents=${old.join(",")}&fields=id`, { method: "PATCH", body: "{}" });
      await tidyOld(tok);
      return { id: cur.id, url: cur.webViewLink };
    }
  }
  const f = await findOrMake(tok, clean(d.title), kindFolder);
  await drive(tok, `${API}/${f.id}/permissions`, { method: "POST", body: JSON.stringify({ role: "reader", type: "anyone", allowFileDiscovery: false }) });
  await admin.from("deliverables").update({ drive_folder_id: f.id, drive_folder_url: f.webViewLink }).eq("id", d.id);
  return { id: f.id, url: f.webViewLink };
}

// The first version kept files in a separate "Storygrain Clients" folder. Once it's empty, trash it.
async function tidyOld(tok: string) {
  const old = await secret("drive_clients_folder");
  if (!old) return;
  const where = `'${old}' in parents and trashed = false`;
  const kids = await drive(tok, `${API}?q=${encodeURIComponent(where)}&fields=files(id,mimeType)&pageSize=50`).catch(() => null);
  if (!kids) return;
  // empty company folders left behind can go too
  for (const k of kids.files || []) {
    if (k.mimeType !== "application/vnd.google-apps.folder") return;
    const inner = await drive(tok, `${API}?q=${encodeURIComponent(`'${k.id}' in parents and trashed = false`)}&fields=files(id)&pageSize=1`);
    if ((inner.files || []).length) return;
  }
  await drive(tok, `${API}/${old}`, { method: "PATCH", body: JSON.stringify({ trashed: true }) }).catch(() => null);
  await admin.from("app_secrets").delete().eq("key", "drive_clients_folder");
}

async function teamMember(req: Request) {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data } = await admin.auth.getUser(tok);
  const email = (data?.user?.email || "").toLowerCase();
  const { data: m } = email ? await admin.from("team_members").select("name").eq("email", email).maybeSingle() : { data: null };
  if (!m) throw new Oops("Team only.", 403);
  return m.name as string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    await teamMember(req);
    const b = await req.json().catch(() => ({}));
    const { data: d } = await admin.from("deliverables").select("id,title,kind,company_id,drive_folder_id,drive_folder_url").eq("id", b.deliverable_id).maybeSingle();
    if (!d) throw new Oops("That deliverable wasn't found.", 404);
    const tok = await token();

    if (b.action === "upload_session") {
      const origin = ORIGINS.find((o) => o === b.origin) || ORIGINS[0];
      const f = await ensureFolder(tok, d);
      const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType,webViewLink,thumbnailLink", {
        method: "POST",
        headers: { authorization: `Bearer ${tok}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-type": String(b.mime || "application/octet-stream"), ...(b.size ? { "x-upload-content-length": String(b.size) } : {}), origin },
        body: JSON.stringify({ name: String(b.name || "file").slice(0, 200), parents: [f.id] }),
      });
      const url = r.headers.get("location");
      if (!r.ok || !url) throw new Error("Drive upload: " + (await r.text()).slice(0, 200));
      return json({ upload_url: url, folder_url: f.url });
    }
    if (b.action === "list") {
      if (!(await alive(tok, d.drive_folder_id))) return json({ files: [], folder_url: null });
      await ensureFolder(tok, d); // moves folders from the first version into Clients / company / kind
      const q = encodeURIComponent(`'${d.drive_folder_id}' in parents and trashed = false`);
      const { files = [] } = await drive(tok, `${API}?q=${q}&fields=files(id,name,size,mimeType,webViewLink,thumbnailLink,createdTime)&orderBy=createdTime&pageSize=500`);
      return json({ files, folder_url: d.drive_folder_url });
    }
    if (b.action === "remove") {
      const { parents = [] } = await drive(tok, `${API}/${b.file_id}?fields=parents`);
      if (!parents.includes(d.drive_folder_id)) throw new Oops("That file isn't in this deliverable.", 403);
      await drive(tok, `${API}/${b.file_id}`, { method: "PATCH", body: JSON.stringify({ trashed: true }) });
      return json({ ok: true });
    }
    throw new Oops("Unknown action.");
  } catch (err) {
    if (err instanceof Oops) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: String(err).slice(0, 200) }, 500);
  }
});
