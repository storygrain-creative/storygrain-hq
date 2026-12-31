// Expense filing for Storygrain. Runs every morning (pg_cron) with the cron token.
//  1. Looks in hello@'s Gmail for receipts and bills (subject says receipt, invoice, bill, payment received...),
//     skipping anything from Storygrain itself, from HQ contacts (clients and prospects), or without an amount or PDF.
//     Receipts forwarded to hello@ by Eric or Austin with "receipt" in the subject are always filed.
//  2. Saves each one as a PDF in Drive > Business Documents > Expenses > <year>, named "YYYY-MM-DD Vendor $amount.pdf":
//     the attached PDF if there is one, otherwise the email itself turned into a PDF.
//  3. Adds a row to that year's "Expenses <year>" sheet in the same folder, logs it in the expenses table,
//     and labels the email "Expenses filed" in Gmail.
//  4. On the first run of each month, files a statement of last month's Stripe fees.
// Nothing is ever deleted except the temporary Google Doc used to turn an email into a PDF.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") || "";
const TZ = "America/Chicago";
const DAPI = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
// Emails before this date were filed by hand.
const START = "2026/12/18";
// Regular vendors. Their receipts are filed even when the subject doesn't say "receipt", and each gets its own
// Gmail label under "Expenses" (e.g. Expenses/Netlify). Anything else that's filed goes under Expenses/Other.
// "only" keeps out the same vendor's marketing and login emails.
const VENDORS: { from: RegExp; label: string; name: string; only: RegExp }[] = [
  { from: /@(.+\.)?netlify\.com$/i, label: "Netlify", name: "Netlify", only: /payment received|receipt|invoice/i },
  { from: /@(.+\.)?(nextinsurance|next-insurance|ergonext)\.com$/i, label: "Insurance", name: "Next Insurance", only: /insurance is active|payment|receipt|billing|charged|invoice/i },
  { from: /@(.+\.)?google\.com$/i, label: "Google Workspace", name: "Google Workspace", only: /invoice|receipt|payment (received|confirmation)|statement/i },
  { from: /@(.+\.)?(facebookmail|facebook|meta)\.com$/i, label: "Meta Ads", name: "Meta Ads", only: /receipt/i },
  { from: /@(.+\.)?firespring\.com$/i, label: "Printing", name: "Firespring", only: /\$\s?[\d,]+\.\d{2}/ },
  { from: /@(.+\.)?stripe\.com$/i, label: "Stripe", name: "Stripe", only: /^(your )?(receipt|invoice) /i },
];
const VENDOR_DOMAINS = "netlify.com OR nextinsurance.com OR next-insurance.com OR ergonext.com OR payments-noreply@google.com OR facebookmail.com OR business-updates.facebook.com OR firespring.com";
const OLD_LABEL = "Expenses filed";

const secret = async (k: string) => (await admin.from("app_secrets").select("value").eq("key", k).maybeSingle()).data?.value as string | undefined;
const setSecret = (k: string, v: string) => admin.from("app_secrets").upsert({ key: k, value: v, updated_at: new Date().toISOString() });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const ymd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const clean = (v: string, max = 60) => String(v || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const b64urlToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const b64urlToText = (s: string) => new TextDecoder().decode(b64urlToBytes(s));

async function googleToken() {
  const refresh = await secret("gmail_refresh_token");
  if (!refresh) throw new Error("Google isn't connected");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: Deno.env.get("GOOGLE_CLIENT_ID")!, client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!, refresh_token: refresh, grant_type: "refresh_token" }),
  }).then((r) => r.json());
  if (!r.access_token) throw new Error("Google token refresh failed");
  return r.access_token as string;
}
async function g(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { authorization: `Bearer ${tok}`, ...(init.headers || {}) } });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google ${r.status}: ${JSON.stringify(j.error?.message || j).slice(0, 200)}`);
  return j;
}
const q = (x: string) => x.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

// Drive > Business Documents > Expenses, remembered by ID so it can be moved.
async function expensesFolder(tok: string) {
  const id = await secret("drive_expenses_folder");
  if (id) {
    const f = await g(tok, `${DAPI}/${id}?fields=id,trashed`).catch(() => null);
    if (f?.id && !f.trashed) return f.id as string;
  }
  const find = async (name: string, parent: string) => (await g(tok, `${DAPI}?fields=files(id)&q=${encodeURIComponent(`mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${q(name)}' and '${parent}' in parents`)}`)).files?.[0]?.id as string | undefined;
  const make = async (name: string, parent?: string) => (await g(tok, `${DAPI}?fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) }) })).id as string;
  const biz = (await find("Business Documents", "root")) || (await make("Business Documents"));
  const exp = (await find("Expenses", biz)) || (await make("Expenses", biz));
  await setSecret("drive_expenses_folder", exp);
  return exp;
}
const yearFolders = new Map<string, string>();
async function yearFolder(tok: string, year: string) {
  if (yearFolders.has(year)) return yearFolders.get(year)!;
  const root = await expensesFolder(tok);
  const found = (await g(tok, `${DAPI}?fields=files(id)&q=${encodeURIComponent(`mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${year}' and '${root}' in parents`)}`)).files?.[0]?.id;
  const id = found || (await g(tok, `${DAPI}?fields=id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: year, mimeType: "application/vnd.google-apps.folder", parents: [root] }) })).id;
  yearFolders.set(year, id);
  return id as string;
}

async function upload(tok: string, name: string, parent: string, bytes: Uint8Array, mime: string, asType?: string) {
  const boundary = "sgexp" + crypto.randomUUID();
  const meta = JSON.stringify({ name, parents: [parent], ...(asType ? { mimeType: asType } : {}) });
  const head = new TextEncoder().encode(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`);
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
  return await g(tok, `${UPLOAD}?uploadType=multipart&fields=id,webViewLink`, { method: "POST", headers: { "content-type": `multipart/related; boundary=${boundary}` }, body });
}
// HTML -> temporary Google Doc -> PDF. The temporary Doc is removed afterwards.
async function htmlToPdf(tok: string, html: string, parent: string) {
  const doc = await upload(tok, "temp expense " + crypto.randomUUID(), parent, new TextEncoder().encode(html), "text/html", "application/vnd.google-apps.document");
  try {
    const r = await fetch(`${DAPI}/${doc.id}/export?mimeType=application/pdf`, { headers: { authorization: `Bearer ${tok}` } });
    if (!r.ok) throw new Error("PDF export " + r.status);
    return new Uint8Array(await r.arrayBuffer());
  } finally {
    await fetch(`${DAPI}/${doc.id}`, { method: "DELETE", headers: { authorization: `Bearer ${tok}` } }).catch(() => null);
  }
}

// The year's "Expenses <year>" sheet, made the first time it's needed.
async function appendRow(tok: string, year: string, row: (string | number)[]) {
  let id = await secret(`expense_sheet_${year}`);
  if (id) {
    const f = await g(tok, `${DAPI}/${id}?fields=id,trashed`).catch(() => null);
    if (!f?.id || f.trashed) id = undefined;
  }
  if (!id) {
    const made = await g(tok, SHEETS, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ properties: { title: `! Expenses ${year}` }, sheets: [{ properties: { title: "Expenses", gridProperties: { frozenRowCount: 1 } } }] }) });
    id = made.spreadsheetId as string;
    const folder = await yearFolder(tok, year);
    await g(tok, `${DAPI}/${id}?addParents=${folder}&removeParents=root&fields=id`, { method: "PATCH" }).catch(() => null);
    await g(tok, `${SHEETS}/${id}/values/Expenses!A1:append?valueInputOption=RAW`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ values: [["Date", "Vendor", "Amount", "What", "File", "Source"]] }) });
    const sid = made.sheets[0].properties.sheetId;
    await g(tok, `${SHEETS}/${id}:batchUpdate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requests: [
      { repeatCell: { range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: "userEnteredFormat.textFormat.bold" } },
      { repeatCell: { range: { sheetId: sid, startColumnIndex: 2, endColumnIndex: 3, startRowIndex: 1 }, cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: "$#,##0.00" } } }, fields: "userEnteredFormat.numberFormat" } },
    ] }) });
    await setSecret(`expense_sheet_${year}`, id);
  }
  await g(tok, `${SHEETS}/${id}/values/Expenses!A1:append?valueInputOption=USER_ENTERED&insertDataOption=OVERWRITE`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ values: [row] }) });
}

// ---------- Gmail ----------
function walk(part: any, out: { html: string; text: string; pdfs: { name: string; id: string; data?: string }[] }) {
  const mime = part.mimeType || "";
  if (part.filename && /\.pdf$/i.test(part.filename) && (part.body?.attachmentId || part.body?.data)) out.pdfs.push({ name: part.filename, id: part.body.attachmentId, data: part.body.data });
  else if (mime === "text/html" && part.body?.data && !out.html) out.html = b64urlToText(part.body.data);
  else if (mime === "text/plain" && part.body?.data && !out.text) out.text = b64urlToText(part.body.data);
  for (const p of part.parts || []) walk(p, out);
  return out;
}
const header = (m: any, name: string) => (m.payload?.headers || []).find((h: any) => h.name.toLowerCase() === name)?.value || "";
// Emails turned into PDFs keep only their words: no images, logos, colors or layout tables,
// so a receipt comes out as about a page of plain text instead of pages of boxes and logos.
const decode = (t: string) => t.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&#36;|&#x24;|&dollar;/gi, "$").replace(/&[a-z]+;|&#\d+;/gi, " ");
const htmlToText = (h: string) => decode(h
  .replace(/<head[\s\S]*?<\/head>/gi, "").replace(/<(style|script|title)[\s\S]*?<\/\1>/gi, "")
  .replace(/<li[^>]*>/gi, "\n• ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|h\d|li|table|ul|ol)>/gi, "\n")
  .replace(/<[^>]+>/g, " "))
  .split("\n").map((l) => l.replace(/[ \t\u00a0\u200c\u034f]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
const textToHtml = (t: string) => t.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`).join("");
const stripHtml = (h: string) => h.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#36;|&#x24;|&dollar;/gi, "$").replace(/\s+/g, " ");
// The amount charged: prefer one next to "total", "amount paid", "charged" and the like; else the largest.
function amountOf(text: string) {
  const near = text.match(/(?:total|amount (?:paid|due|charged)|charged|paid|payment of|balance due)[^$]{0,40}\$\s?([\d,]+\.\d{2})/i);
  if (near) return Number(near[1].replace(/,/g, ""));
  const all = [...text.matchAll(/\$\s?([\d,]+\.\d{2})/g)].map((m) => Number(m[1].replace(/,/g, "")));
  return all.length ? Math.max(...all) : null;
}
function vendorOf(from: string, subject: string, forwarded: boolean, text = "") {
  if (forwarded) {
    // The original sender, from the "Forwarded message" block.
    const orig = text.match(/Forwarded message[\s\S]{0,200}?From:\s*\*?\s*([^<\n*]+?)\s*(?:<|\*|\n)/i);
    if (orig && !/storygrain|wendt|asay/i.test(orig[1])) return clean(orig[1].replace(/"/g, "").replace(/,?\s*(Inc\.?|LLC|Team|Billing|Payments|Receipts)$/i, ""), 40);
    const m = subject.replace(/^(fwd?|fw):\s*/i, "").match(/(?:from|receipt for|invoice from)\s+([A-Z][\w&.' -]{1,40})/i);
    if (m) return clean(m[1], 40);
  }
  const name = from.replace(/<[^>]*>/, "").replace(/"/g, "").trim() || from.replace(/.*@/, "").replace(/>.*/, "");
  return clean(name.replace(/,?\s*(Inc\.?|LLC|Team|Billing|Payments|Receipts|noreply|no-reply)$/i, ""), 40) || "Vendor";
}

async function fileEmails(tok: string, force?: { query: string; refile?: boolean }) {
  const { data: team } = await admin.from("team_members").select("email");
  const teamEmails = new Set((team || []).map((t: any) => String(t.email).toLowerCase()).concat(["hello@storygrain.co"]));
  const query = force?.query ? `${force.query} -in:spam -in:trash` : `after:${START} -in:sent -in:chats -in:spam -in:trash (subject:(receipt OR invoice OR bill OR "payment received" OR "payment confirmation" OR "payment submitted" OR "order confirmation" OR "your order") OR from:(${VENDOR_DOMAINS}) OR (from:(${[...teamEmails].join(" OR ")}) subject:receipt))`;
  const ids: string[] = []; let page = "";
  do {
    const r = await g(tok, `${GMAIL}/messages?maxResults=100&q=${encodeURIComponent(query)}${page ? `&pageToken=${page}` : ""}`);
    ids.push(...(r.messages || []).map((m: any) => m.id)); page = r.nextPageToken || "";
  } while (page && ids.length < 300);
  if (!ids.length) return [];
  const { data: seen } = await admin.from("expenses").select("source_id").in("source_id", ids);
  const done = new Set(force?.refile ? [] : (seen || []).map((s: any) => s.source_id));
  const out: string[] = [];
  for (const id of ids.filter((x) => !done.has(x))) {
    const m = await g(tok, `${GMAIL}/messages/${id}?format=full`);
    const from = header(m, "from"), subject = header(m, "subject");
    const fromEmail = (from.match(/<([^>]+)>/)?.[1] || from).toLowerCase().trim();
    const forwarded = teamEmails.has(fromEmail);
    const skip = async (why: string) => { await admin.from("expenses").insert({ source: "email", source_id: id, vendor: vendorOf(from, subject, false), description: clean(subject, 200), skipped: why }); };
    const known = VENDORS.find((v) => v.from.test(fromEmail));
    if (!forwarded && /@storygrain\.co$/i.test(fromEmail)) { await skip("From Storygrain"); continue; }
    if (!force && known && !known.only.test(`${subject} ${m.snippet || ""}`)) { await skip("Vendor email that isn't a receipt"); continue; }
    if (!forwarded) {
      const { count } = await admin.from("people").select("id", { count: "exact", head: true }).ilike("email", fromEmail);
      if (count) { await skip("From an HQ contact"); continue; }
    }
    const body = walk(m.payload, { html: "", text: "", pdfs: [] });
    const text = body.text || stripHtml(body.html) || m.snippet || "";
    const amount = amountOf(`${subject} ${m.snippet || ""} ${text}`);
    if (!forwarded && amount == null && !body.pdfs.length) { await skip("No amount or PDF"); continue; }
    const when = new Date(Number(m.internalDate || Date.now())), day = ymd(when), year = day.slice(0, 4);
    const vendor = known?.name || vendorOf(from, subject, forwarded, text);
    const folder = await yearFolder(tok, year);
    const name = `${day} ${vendor}${amount != null ? " " + money(amount) : ""}.pdf`;
    // Prefer the receipt PDF when there are several (Netlify sends an invoice and a receipt).
    // Only a PDF that is the receipt itself (not, say, a design file in a print-shop thread); otherwise the email becomes the PDF.
    const pdf = body.pdfs.find((p) => /receipt/i.test(p.name)) || body.pdfs.find((p) => /invoice|statement|bill|order|payment/i.test(p.name));
    let bytes: Uint8Array;
    if (pdf) bytes = b64urlToBytes(pdf.data || (await g(tok, `${GMAIL}/messages/${id}/attachments/${pdf.id}`)).data);
    else {
      const html = `<html><body><p style="font:12px Arial;color:#555">From: ${from.replace(/</g, "&lt;")}<br>Date: ${when.toLocaleString("en-US", { timeZone: TZ })}<br>Subject: ${subject.replace(/</g, "&lt;")}</p><hr><div style="font:11px Arial">${textToHtml(body.text?.trim() || (body.html ? htmlToText(body.html) : m.snippet || ""))}</div></body></html>`;
      bytes = await htmlToPdf(tok, html, folder);
    }
    if (force?.refile) {
      // Remake the PDF of an email that's already filed: same Drive file (so links keep working), new contents.
      const { data: row } = await admin.from("expenses").select("drive_file_id").eq("source_id", id).maybeSingle();
      if (row?.drive_file_id) {
        await g(tok, `${UPLOAD}/${row.drive_file_id}?uploadType=media`, { method: "PATCH", headers: { "content-type": "application/pdf" }, body: bytes });
        out.push(name + " (remade)"); continue;
      }
    }
    const f = await upload(tok, name, folder, bytes, "application/pdf");
    await appendRow(tok, year, [day, vendor, amount ?? "", clean(subject, 200), f.webViewLink || "", forwarded ? "Forwarded to hello@" : "hello@ inbox"]);
    await admin.from("expenses").insert({ source: "email", source_id: id, spent_on: day, vendor, amount, description: clean(subject, 200), drive_file_id: f.id, drive_url: f.webViewLink });
    await sortEmail(tok, id, known?.label || "Other");
    out.push(name);
  }
  return out;
}
// Gmail labels: "Expenses" with one sub-label per vendor. Filed receipts move out of the inbox into their label.
const labelCache = new Map<string, string>();
async function labelFor(tok: string, name: string) {
  if (!labelCache.size) for (const l of (await g(tok, `${GMAIL}/labels`)).labels || []) labelCache.set(l.name, l.id);
  if (labelCache.has(name)) return labelCache.get(name)!;
  if (name.includes("/") && !labelCache.has(name.split("/")[0])) await labelFor(tok, name.split("/")[0]);
  const made = await g(tok, `${GMAIL}/labels`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, labelListVisibility: "labelShow", messageListVisibility: "show" }) });
  labelCache.set(name, made.id);
  return made.id as string;
}
async function sortEmail(tok: string, id: string, vendorLabel: string) {
  const add = await labelFor(tok, `Expenses/${vendorLabel}`);
  await g(tok, `${GMAIL}/messages/${id}/modify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ addLabelIds: [add], removeLabelIds: ["INBOX"] }) }).catch((e) => console.error("label", e));
}
// One-time tidy: emails filed under the first version's single "Expenses filed" label move to their vendor label.
async function retireOldLabel(tok: string) {
  await labelFor(tok, "Expenses");
  const old = labelCache.get(OLD_LABEL);
  if (!old) return;
  const r = await g(tok, `${GMAIL}/messages?labelIds=${old}&maxResults=100`);
  for (const m of r.messages || []) {
    const full = await g(tok, `${GMAIL}/messages/${m.id}?format=metadata&metadataHeaders=From`);
    const fromEmail = (header(full, "from").match(/<([^>]+)>/)?.[1] || header(full, "from")).toLowerCase();
    await sortEmail(tok, m.id, VENDORS.find((v) => v.from.test(fromEmail))?.label || "Other");
  }
  await g(tok, `${GMAIL}/labels/${old}`, { method: "DELETE" }).catch(() => null);
}

// ---------- Stripe fees, once a month for the month before ----------
async function stripeFees(tok: string) {
  if (!STRIPE_KEY.includes("_live_")) return null;
  const now = new Date(), today = ymd(now);
  const [y, m] = today.split("-").map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const key = `stripe-fees-${prev}`;
  const { data: had } = await admin.from("expenses").select("id").eq("source_id", key).maybeSingle();
  if (had) return null;
  // Month boundaries in Central time.
  const startMs = Date.parse(`${prev}-01T06:00:00Z`), endMs = Date.parse(`${today.slice(0, 7)}-01T06:00:00Z`);
  const rows: any[] = []; let after = "";
  do {
    const p = new URLSearchParams({ limit: "100", "created[gte]": String(Math.floor(startMs / 1000)), "created[lt]": String(Math.floor(endMs / 1000)) });
    if (after) p.set("starting_after", after);
    const r = await fetch(`https://api.stripe.com/v1/balance_transactions?${p}`, { headers: { authorization: `Bearer ${STRIPE_KEY}` } }).then((r) => r.json());
    if (r.error) throw new Error("Stripe: " + r.error.message);
    rows.push(...r.data); after = r.has_more ? r.data[r.data.length - 1].id : "";
  } while (after);
  // Processing fees ride on each payment; Stripe's own charges (Billing, etc.) come through as stripe_fee entries.
  const processing = rows.filter((t) => t.type !== "stripe_fee").reduce((n, t) => n + (t.fee || 0), 0) / 100;
  const other = rows.filter((t) => t.type === "stripe_fee").reduce((n, t) => n + Math.abs(t.amount || 0), 0) / 100;
  const total = Math.round((processing + other) * 100) / 100;
  const label = new Date(`${prev}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  if (!total) { await admin.from("expenses").insert({ source: "stripe", source_id: key, spent_on: `${prev}-01`, vendor: "Stripe", amount: 0, description: `Stripe fees, ${label}`, skipped: "No fees that month" }); return null; }
  const lines = rows.filter((t) => t.fee || t.type === "stripe_fee").map((t) => `<tr><td>${ymd(new Date(t.created * 1000))}</td><td>${String(t.description || t.type).replace(/</g, "&lt;")}</td><td style="text-align:right">${money((t.type === "stripe_fee" ? Math.abs(t.amount) : t.fee) / 100)}</td></tr>`).join("");
  const html = `<html><body style="font-family:Arial"><h2>Storygrain Creative: Stripe fees, ${label}</h2><p>Payment processing fees: ${money(processing)}<br>Other Stripe charges: ${money(other)}<br><b>Total: ${money(total)}</b></p><table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse;font-size:11px"><tr><th>Date</th><th>For</th><th>Fee</th></tr>${lines}</table><p style="font-size:10px;color:#666">Made by Storygrain HQ from Stripe's records on ${today}.</p></body></html>`;
  const year = prev.slice(0, 4), folder = await yearFolder(tok, year), day = `${prev}-${String(new Date(Date.UTC(Number(prev.slice(0, 4)), Number(prev.slice(5)), 0)).getUTCDate()).padStart(2, "0")}`;
  const name = `${day} Stripe fees ${money(total)}.pdf`;
  const f = await upload(tok, name, folder, await htmlToPdf(tok, html, folder), "application/pdf");
  await appendRow(tok, year, [day, "Stripe", total, `Stripe fees, ${label}`, f.webViewLink || "", "Stripe"]);
  await admin.from("expenses").insert({ source: "stripe", source_id: key, spent_on: day, vendor: "Stripe", amount: total, description: `Stripe fees, ${label}`, drive_file_id: f.id, drive_url: f.webViewLink });
  return name;
}

Deno.serve(async (req) => {
  const { data: ct } = await admin.from("app_secrets").select("value").eq("key", "cron_token").maybeSingle();
  if (!ct?.value || req.headers.get("x-cron-token") !== ct.value) return json({ error: "Forbidden" }, 403);
  try {
    const tok = await googleToken();
    const b = await req.json().catch(() => ({}));
    await retireOldLabel(tok).catch((e) => console.error("old label", e));
    // A one-off backfill can name the exact emails to file with a Gmail search (team only, with the cron token).
    const filed = await fileEmails(tok, b.query ? { query: String(b.query).slice(0, 300), refile: !!b.refile } : undefined);
    const fees = await stripeFees(tok).catch((e) => { console.error("stripe fees", e); return "Stripe fees failed: " + String(e).slice(0, 120); });
    const detail = `${filed.length} receipt${filed.length === 1 ? "" : "s"} filed${fees ? `; ${fees}` : ""}`;
    await admin.from("system_status").upsert({ key: "expenses", ok: !String(fees || "").startsWith("Stripe fees failed"), detail, updated_at: new Date().toISOString() });
    return json({ ok: true, filed, fees });
  } catch (e) {
    console.error(e);
    await admin.from("system_status").upsert({ key: "expenses", ok: false, detail: String(e).slice(0, 200), updated_at: new Date().toISOString() });
    return json({ error: String(e) }, 500);
  }
});
