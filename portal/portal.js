// Storygrain client portal (client.storygrain.co)
// Clients never query the database directly: every read and write goes through the `portal` function,
// which only returns their own company's client-safe data.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://trbophwlffilglnqtgua.supabase.co';
const SUPABASE_KEY = 'sb_publishable_BeLgodyWrh4aXjo_xsCxeQ_nqPe-ZzO'; // publishable: safe in the browser
// While the server works: a thin bar slides across the top (below a phone's status bar), and the button
// that started it pulses. It waits 120ms so instant calls don't flash, and stays up at least 500ms so it's seen.
const busy = (() => {
  let n = 0, t, shownAt = 0, btn = null, clickAt = 0; const el = document.createElement('div'); el.className = 'busybar'; el.setAttribute('aria-hidden', 'true');
  const add = () => document.body.append(el); document.body ? add() : document.addEventListener('DOMContentLoaded', add);
  document.addEventListener('click', (e) => { btn = e.target.closest?.('button, .btn, [data-pay], [data-rev]'); clickAt = Date.now(); }, true);
  const off = () => { el.classList.remove('on'); document.querySelectorAll('.working').forEach((b) => b.classList.remove('working')); };
  return (d) => {
    n = Math.max(0, n + d); clearTimeout(t);
    if (d > 0 && btn && Date.now() - clickAt < 400 && btn.isConnected) btn.classList.add('working');
    if (n) t = setTimeout(() => { if (!el.classList.contains('on')) shownAt = Date.now(); el.classList.add('on'); }, 120);
    else if (el.classList.contains('on')) t = setTimeout(off, Math.max(0, 500 - (Date.now() - shownAt))); else off();
  };
})();
const nativeFetch = window.fetch.bind(window);
window.fetch = (u, o) => {
  if (!String(u?.url || u).startsWith(SUPABASE_URL)) return nativeFetch(u, o);
  busy(1); return nativeFetch(u, o).finally(() => busy(-1));
};
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'sg-portal', detectSessionInUrl: true, flowType: 'implicit' } });
// Fallback only: the server sends the right publishable key (sandbox or live) with billing info.
const STRIPE_PK = 'pk_live_51Uim06RzegFvRl5XGLMt2KFJVGAb4RH0Tu1UgeZiwowo2L0IRNHa4eMFoTo9U0ldG4LIYFilcDsGfFQIP0jQnmeq00O7OC9rCC'; // live publishable key (safe in the browser); the STRIPE_PUBLISHABLE_KEY secret overrides it if set
const HOME = location.origin + location.pathname.replace(/index\.html$/, '');
const params = new URLSearchParams(location.search);
const AS = params.get('as') || sessionStorage.getItem('sg-as') || '';
if (params.get('as')) sessionStorage.setItem('sg-as', params.get('as'));

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
let session = null, data = null, tab = 'home', month = null;

const LOGO = `<svg class="m" aria-hidden="true"><use href="#sg-mark"></use></svg><svg class="w" role="img" aria-label="StoryGrain"><use href="#sg-word"></use></svg>`;
const ICON = {
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  content: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5l5 2.5-5 2.5z"/>',
  requests: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/><path d="M9.5 10.5h7M9.5 13.5h4.5"/>',
  files: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  ask: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10.2 8.6v6.8l5.3-3.4z"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

const D = (s) => new Date(s.length === 10 ? s + 'T12:00:00' : s);
const fmtDate = (s, o = { month: 'short', day: 'numeric' }) => s ? D(s).toLocaleDateString('en-US', o) : '';
const fmtLong = (s) => fmtDate(s, { month: 'long', day: 'numeric', year: 'numeric' });
const fmtTime = (s) => new Date(s).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
const monthName = (s) => D(s).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const localDay = (n) => { const d = new Date(Date.now() + n * 864e5); return d.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }); };
const money = (n) => n == null ? '' : '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const size = (b) => !b ? '' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3200); }

async function api(action, body = {}) {
  const headers = { 'content-type': 'application/json', apikey: SUPABASE_KEY };
  if (session) headers.authorization = 'Bearer ' + session.access_token;
  const r = await fetch(SUPABASE_URL + '/functions/v1/portal', { method: 'POST', headers, body: JSON.stringify({ action, as: AS || undefined, ...body }) });
  const j = await r.json().catch(() => ({ error: 'Something went wrong. Try again.' }));
  if (r.status === 401) { clearCache(); await sb.auth.signOut(); session = null; renderLogin(/client login/.test(j.error || '') ? j.error : 'Your session ended. Sign in again.'); throw new Error('signed out'); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}

// Cmd/Ctrl + Enter sends from any text box: submits its form, or presses the window's main button.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || !e.target.matches?.('textarea, input')) return;
  const f = e.target.closest('form'), btn = e.target.closest('.sheet, .modal, .card')?.querySelector('[data-submit]');
  if (f) { e.preventDefault(); f.requestSubmit(); } else if (btn) { e.preventDefault(); btn.click(); }
});

/* ---------- sign in ---------- */
function renderLogin(msg = '') {
  document.title = 'Sign in · Storygrain';
  app.innerHTML = `<div class="login"><div class="box">
    <a class="logo" href="${HOME}">${LOGO}</a>
    <h1>Client portal</h1>
    <p>Enter the email we have on file and we'll send you a sign-in link.</p>
    <form id="lf"><label for="em">Email</label><input class="input" id="em" type="email" autocomplete="email" required placeholder="you@company.com">
    <button class="btn" style="width:100%;margin-top:14px" id="go">Email me a link</button>
    <div class="err" id="lerr">${esc(msg)}</div></form>
    <p class="hint" style="margin-top:18px">Need help? Email <a href="mailto:hello@storygrain.co">hello@storygrain.co</a>.</p></div></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#go'); btn.disabled = true; btn.textContent = 'Sending…'; $('#lerr').textContent = '';
    try {
      const r = await api('login', { email: $('#em').value.trim(), redirect: HOME });
      $('.box').innerHTML = `<a class="logo" href="${HOME}">${LOGO}</a><h1>Check your email</h1><p>${esc(r.message)}</p><p class="hint" style="margin-top:14px">The link opens your portal in this browser. It expires in an hour.</p><button class="btn ghost" style="margin-top:18px" onclick="location.reload()">Use a different email</button>`;
    } catch (err) { btn.disabled = false; btn.textContent = 'Email me a link'; $('#lerr').textContent = err.message; }
  };
}

/* ---------- shell ---------- */
const TABS = [['home', 'Home'], ['content', 'Content'], ['requests', 'Requests'], ['files', 'Files'], ['account', 'Account']];
function shell() {
  const waiting = data.waiting.length + (data.shoot_links || []).length;
  app.innerHTML = `${data.viewer.team ? `<div class="viewing">You're viewing <b>${esc(data.company.name)}</b>'s portal as the Storygrain team. View only.</div>` : ''}
  <header class="bar"><div class="bar-in"><a class="logo" href="#home">${LOGO}</a>
    <div class="co"><b>${esc(data.company.name)}</b>${data.plan ? `${esc(data.plan.package)} plan${data.plan.is_test ? ' · test' : ''}` : 'Client portal'}</div></div>
    <nav class="tabs">${TABS.map(([k, l]) => { const n = k === 'home' ? waiting : (data.unread?.[k] || 0); return `<a href="#${k}" data-t="${k}" class="${tab === k ? 'on' : ''}">${icon(k)}<span>${l}</span>${n ? `<span class="ct" aria-label="${n} new">${n}</span>` : ''}</a>`; }).join('')}</nav></header>
  <main class="wrap" id="v"></main>`;
  if (tab === 'content') {
    // #content/calendar/2027-01-14 opens the calendar on that day. #content/media/<folder> opens that piece's album,
    // #content/media/videos (or photos, review, approved, posted) opens the media view filtered. Plain #content keeps the last view.
    const [mode, x] = routeArg.split('/');
    calDay = null;
    if (mode === 'calendar') { contentMode = 'calendar'; calDay = /^\d{4}-\d{2}-\d{2}$/.test(x || '') ? x : null; if (calDay) calMonth = calDay.slice(0, 7); }
    if (mode === 'media' || mode === 'list') {
      contentMode = 'media';
      if (MEDIA_TYPES[x]) { mediaFilter = MEDIA_TYPES[x]; mediaStage = 'all'; }
      else if (STAGES[x]) { mediaStage = x; mediaFilter = 'all'; }
      else if (x) mediaFocus = x;
    }
  }
  routeArg = '';
  window.scrollTo(0, 0);
  ({ home, content, requests, files, account })[tab]();
  markSeen(tab);
}
// Opening Content or Requests clears that badge. "New" labels stay until the next visit.
function markSeen(t) {
  if (!data.unread?.[t] || data.viewer.team) return;
  api('seen', { tab: t }).catch(() => {});
  data.unread[t] = 0;
  const b = document.querySelector(`.tabs a[data-t="${t}"] .ct`); if (b) b.remove();
}
function bindPay(el) { $$('[data-pay]', el).forEach((b) => b.onclick = () => paySheet((data.billing?.invoices || []).find((i) => i.id === b.dataset.pay))); }
function go(t) { if (location.hash !== '#' + t) location.hash = t; else { tab = t; shell(); } }
// Links can point inside a page: #content/calendar/2027-01-14 opens that day, #content/media/<folder> opens that piece's album.
// Content has two views, Media and Calendar. Older #media and #calendar links still land in the right view.
let routeArg = '', backHash = '';
const parseHash = (h) => {
  const [t, ...rest] = h.replace(/^#/, '').split('/');
  const arg = decodeURIComponent(rest.join('/'));
  return t === 'calendar' || t === 'media' ? ['content', t + (arg ? '/' + arg : '')] : [t, arg];
};
const okTab = (t) => TABS.some(([k]) => k === t);
window.addEventListener('hashchange', (e) => {
  const [t, arg] = parseHash(location.hash);
  if (!data || !okTab(t)) return;
  // Jumping from the calendar (or elsewhere) to one piece's album offers a way back to where they were.
  backHash = /^media\/./.test(arg) && !/^media\/(videos|photos|review|approved|posted)$/.test(arg) ? new URL(e.oldURL).hash.slice(1) : '';
  tab = t; routeArg = arg; shell();
});

// The browser's Back button closes an open preview or window instead of leaving the page.
// Each one adds a history entry when it opens; Back (or closing it) takes that entry away again.
const openModals = [];
let selfBack = false;
function trackModal(el, close) { openModals.push({ el, close }); history.pushState({ sgModal: true }, '', location.href); }
function closedByUser(el) {
  const i = openModals.findIndex((m) => m.el === el); if (i >= 0) openModals.splice(i, 1);
  if (history.state?.sgModal) { selfBack = true; history.back(); }
}
window.addEventListener('popstate', () => {
  if (selfBack) { selfBack = false; return; }
  const top = openModals.pop();
  if (top && top.el.isConnected) { top.close(); return; }
  // Landed on an entry left by a window that was closed some other way (sent, saved): skip past it.
  if (history.state?.sgModal) history.back();
});

/* ---------- pieces ---------- */
// A shoot is a day, not hours to spend, so it shows as done, coming up, or not set yet.
function shootLine(sh) {
  const link = (data.shoot_links || [])[0];
  const when = sh ? `${fmtDate(sh.at, { weekday: 'short', month: 'short', day: 'numeric' })} at ${fmtTime(sh.at)}` : '';
  const state = sh ? (sh.done ? `<span class="pill sage">Done</span>` : `<span class="pill">Coming up</span>`) : `<span class="pill">Not scheduled yet</span>`;
  return `<div class="meter shootday"><div class="top"><b>Shoot day</b>${state}</div>
    <div class="sub">${sh ? (sh.done ? `We shot on ${when}.` : `${when}. We'll send a reminder.`) : link ? `<a href="${esc(link.url)}" target="_blank" rel="noopener">Pick your shoot day</a>` : `We'll set it at your planning meeting.`}</div></div>`;
}
function meters(m, plan) {
  const one = (label, used, planned, inc, unit, note) => {
    const max = inc || Math.max(planned, used, 1);
    const pct = (n) => Math.min(100, Math.round((n / max) * 100));
    return `<div class="meter"><div class="top"><b>${label}</b><span class="n">${used}${inc ? ` <small>of ${inc}${unit}</small>` : `<small>${unit}</small>`}</span></div>
      <div class="track"><i class="pl" style="width:${pct(planned)}%"></i><i class="dn" style="width:${pct(used)}%"></i></div>
      <div class="sub">${note}</div></div>`;
  };
  const v = m.videos, p = m.photos;
  const out = [
    one('<a href="#content/media/videos">Videos</a>', v.delivered, v.planned, v.included, '', v.included ? `${v.delivered} delivered · ${Math.max(0, v.planned - v.delivered)} in progress${v.planned < v.included ? ` · ${v.included - v.planned} still to plan` : ''}` : `${v.delivered} delivered · ${Math.max(0, v.planned - v.delivered)} in progress · scoped to your monthly plan`),
    one('<a href="#content/media/photos">Photos</a>', p.delivered, p.planned, p.included, '', p.included ? `${p.delivered} delivered · ${Math.max(0, p.planned - p.delivered)} being edited` : `${p.delivered} delivered · full photo library`),
    shootLine(m.shoot),
  ];
  return `<div class="meters">${out.join('')}</div><div class="legend" style="margin-top:12px"><span><i style="background:var(--forest)"></i>Delivered</span><span><i style="background:var(--sage-soft)"></i>Planned</span></div>
    <a class="btn ghost sm" style="margin-top:14px" href="#content">See your content</a>`;
}
const watchLabel = (kind) => /photo|carousel|graphic/i.test(kind || '') ? 'View & download' : 'Watch & download';
// A piece's files open in Your media (its own album) when we know its folder; otherwise straight in Drive.
const mediaLink = (d, cls) => d.folder ? `<a class="${cls}" href="#content/media/${encodeURIComponent(d.folder)}">${watchLabel(d.kind)}</a>` : d.files_url ? `<a class="${cls}" href="${esc(d.files_url)}" target="_blank" rel="noopener">${watchLabel(d.kind)}</a>` : '';
// Paid add-ons: a tag on the piece, plus Pay while its invoice is open.
const addonInv = (d) => d.addon?.invoice ? (data.billing?.invoices || []).find((i) => i.id === d.addon.invoice) : null;
const addonTag = (d) => d.addon ? `<i class="addtag">Add-on · ${money(d.addon.amount)}</i>` : '';
const addonAct = (d) => {
  if (!d.addon) return '';
  const inv = addonInv(d);
  if (inv?.pay_url) return `<button class="btn sm" data-pay="${inv.id}">Pay ${money(inv.amount_due)}</button>`;
  if (inv?.status === 'paid') return `<span class="pill sage">Paid</span>`;
  return d.addon.invoice ? '' : `<span class="pill">On your next monthly bill</span>`;
};
// A row title with an optional "Updated" tag on its own line above it, so tag, title and details share one left edge.
const withNew = (isNew, label, titleHtml) => isNew ? `<b class="hasnew"><span class="new">${label}</span><em class="tt">${titleHtml}</em></b>` : `<b>${titleHtml}</b>`;
const pillFor = (d) => `<span class="pill ${d.stage === 'Client review' ? 'warn' : ['Approved', 'Posted'].includes(d.stage) ? 'sage' : ''}">${esc(d.stage_label)}</span>`;

/* ---------- home ---------- */
function home() {
  const v = $('#v');
  const first = (data.viewer.team ? '' : (data.viewer.name || '').split(' ')[0]);
  const hr = new Date().getHours();
  const hi = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  const dueInv = (data.billing?.invoices || []).filter((i) => i.pay_url);
  const byDay = {};
  data.upcoming.forEach((e) => (byDay[e.date] = byDay[e.date] || []).push(e));
  v.innerHTML = `<div class="hello"><h1>${hi}${first ? ', ' + esc(first) : ''}.</h1>
    <p>${data.waiting.length ? `${data.waiting.length} thing${data.waiting.length > 1 ? 's are' : ' is'} ready for your review.` : `You're all caught up. Here's what's coming.`}</p></div>
  ${data.waiting.length ? `<div class="card wait" style="margin-bottom:16px"><h2><span class="dot"></span>Ready for your review<span class="mono">${data.waiting.length}</span></h2>
    ${data.waiting.map((w) => `<div class="item"><div class="t"><b>${esc(w.title)}</b><span>${esc(w.kind)}${w.due ? ` · please review by ${fmtDate(w.due)}` : ''}</span></div><button class="btn sm" data-rev="${w.id}">Review</button></div>`).join('')}</div>` : ''}
  ${(data.shoot_links || []).map((l) => `<div class="card wait" style="margin-bottom:16px"><h2><span class="dot"></span>Pick your shoot day</h2><div class="item"><div class="t"><b>${l.hours}-hour shoot</b><span>Choose a time that works by ${fmtDate(l.expires)}. We'll send a calendar invite.</span></div><a class="btn sm" href="${esc(l.url)}" target="_blank" rel="noopener">Pick a time</a></div></div>`).join('')}
  ${dueInv.length ? `<div class="card" style="margin-bottom:16px"><h2>Invoice${dueInv.length > 1 ? 's' : ''} due</h2>${dueInv.map((i) => `<div class="item"><div class="t"><b>${money(i.amount_due)}${i.period ? ' · ' + monthName(i.period) : ''}</b><span>${i.due ? 'Due ' + fmtLong(i.due) : ''}</span></div><button class="btn sm" data-pay="${i.id}">Pay</button></div>`).join('')}</div>` : ''}
  <div class="grid g2">
    <div class="card"><h2>Next two weeks<span class="mono">${fmtDate(localDay(0))} to ${fmtDate(localDay(14))}</span></h2>
      ${data.upcoming.length ? `<div class="tl">${Object.entries(byDay).map(([day, evs]) => `<a class="day go" href="#content/calendar/${day}" aria-label="Open ${fmtDate(day, { month: 'long', day: 'numeric' })} on the calendar"><div class="date"><div class="dw">${fmtDate(day, { weekday: 'short' })}</div><div class="dn">${D(day).getDate()}</div><div class="dm">${fmtDate(day, { month: 'short' })}</div></div>
        <div class="evs">${evs.map((e) => `<div class="ev"><span class="k ${e.type.split(' ')[0]}">${esc(e.type)}</span><div><b>${esc(e.title)}</b><span>${e.at ? fmtTime(e.at) + (e.detail ? ' · ' : '') : ''}${esc(e.detail || '')}</span></div></div>`).join('')}</div></a>`).join('')}</div>`
        : `<p class="empty">Nothing scheduled in the next two weeks yet. We'll add shoots and post dates here as we plan them.</p>`}</div>
    <div class="grid" style="align-content:start">
      <div class="card"><h2>${monthName(data.month.start).split(' ')[0]} so far</h2>${meters(data.month, data.plan)}</div>
      ${(() => { const r = [...data.reports].sort((a, b) => b.month.localeCompare(a.month))[0]; return r ? `<div class="card"><h2>${monthName(r.month)} report</h2><div style="white-space:pre-wrap">${esc(r.summary || '')}</div>${r.link ? `<a class="btn ghost sm" style="margin-top:12px" href="${esc(r.link)}" target="_blank" rel="noopener">Open the full report</a>` : ''}</div>` : ''; })()}
      <div class="quick">
        <button class="btn" data-q="Question">${icon('ask')}Ask a question</button>
        <button class="btn" data-q="Add-on">${icon('plus')}Request an add-on</button>
        <button class="btn" data-go="files">${icon('files')}Send us files</button>
        <button class="btn" data-tour>${icon('play')}Portal tour</button></div>
    </div></div>`;
  $$('[data-rev]', v).forEach((b) => b.onclick = () => reviewSheet(data.waiting.find((w) => w.id === b.dataset.rev)));
  $$('[data-q]', v).forEach((b) => b.onclick = () => requestSheet(b.dataset.q));
  bindPay(v);
  $$('[data-go]', v).forEach((b) => b.onclick = () => go(b.dataset.go));
  $$('[data-tour]', v).forEach((b) => b.onclick = () => tourSheet());
  // First visit: offer the tour once (the server remembers, so it doesn't come back on another device).
  if (data.viewer.show_tour && !tourOffered) { tourOffered = true; data.viewer.show_tour = false; try { localStorage.setItem(cacheKey(), JSON.stringify({ at: Date.now(), data })); } catch {} setTimeout(() => { if (!document.querySelector('.sheet-bg')) tourSheet(true); }, 600); }
}

/* ---------- content: media or calendar ---------- */
// One Content page, two views: Media (everything we've made, grouped by month, filterable by type and stage)
// and Calendar (when things go live, plus shoots and meetings). Media is the default.
let contentMode = (() => { try { const m = localStorage.getItem('sg-cview'); return m === 'calendar' ? 'calendar' : 'media'; } catch { return 'media'; } })();
const ICON_MEDIA = '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>';
const contentHead = () => `${backHash ? `<a class="back" href="#${esc(backHash)}">← Back</a>` : ''}<div class="hello chead"><div class="ct"><h1>Your content</h1><p>Everything we make for you, and when it goes live.</p></div>
  <div class="cact"><div class="vsw" role="tablist" aria-label="View">${[['media', 'Media', ICON_MEDIA], ['calendar', 'Calendar', ICON.calendar]].map(([k, l, ic]) => `<button role="tab" data-view="${k}" aria-selected="${contentMode === k}" class="${contentMode === k ? 'on' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ic}</svg>${l}</button>`).join('')}</div></div></div>`;
function bindHead(v) {
  $$('[data-view]', v).forEach((b) => b.onclick = () => {
    const m = b.dataset.view; if (m === contentMode) return;
    contentMode = m; backHash = ''; calDay = null; try { localStorage.setItem('sg-cview', m); } catch {}
    history.replaceState(history.state, '', location.pathname + location.search + '#content' + (m === 'calendar' ? '/calendar' : ''));
    content();
  });
}
function content() {
  hideTip();
  return contentMode === 'calendar' ? calendarView() : mediaView();
}

/* ---------- calendar view ---------- */
// Post dates, shoots and meetings by month. Pick a day to see just that day below the grid, with a preview of
// anything already uploaded. Previews open right here; "Open in Your media" jumps to that piece's album.
let calMonth = null, calDay = null;
const CAL_TYPE = { post: 'Goes live', shoot: 'Shoot', meeting: 'Meeting' };
const calToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const calFmt = (ds, o = { weekday: 'long', month: 'long', day: 'numeric' }) => new Date(ds + 'T12:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
const workById = (id) => data.work.find((w) => w.id === id);
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
function calByDay() {
  const byDay = {};
  (data.calendar || []).filter((e) => e.date.slice(0, 7) === calMonth).forEach((e) => (byDay[e.date] = byDay[e.date] || []).push(e));
  return byDay;
}
function calendarView() {
  const v = $('#v'), todayStr = calToday();
  if (!calMonth) calMonth = todayStr.slice(0, 7);
  const [y, m] = calMonth.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = first.getUTCDay();
  const label = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const byDay = calByDay();
  if (calDay && calDay.slice(0, 7) !== calMonth) calDay = null;
  const shift = (n) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); calMonth = d.toISOString().slice(0, 7); pickDay(null, false); };
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="cd empty" aria-hidden="true"></div>');
  for (let d = 1; d <= days; d++) {
    const ds = `${calMonth}-${String(d).padStart(2, '0')}`, ev = byDay[ds] || [];
    cells.push(`<button class="cd${ds === todayStr ? ' today' : ''}${ev.length ? ' has' : ''}${ds === calDay ? ' on' : ''}" ${ev.length ? `data-day="${ds}" aria-pressed="${ds === calDay}"` : 'disabled'} aria-label="${esc(calFmt(ds, { month: 'long', day: 'numeric' }))}${ev.length ? `, ${ev.length} ${ev.length === 1 ? 'item' : 'items'}` : ''}">
      <span class="dn">${d}</span>
      <span class="chips">${ev.slice(0, 2).map((e) => `<i class="chip ${e.type}${e.posted ? ' done' : ''}">${esc(e.type === 'post' ? e.title : CAL_TYPE[e.type])}</i>`).join('')}${ev.length > 2 ? `<i class="more">+${ev.length - 2}</i>` : ''}</span>
      <span class="dots">${ev.slice(0, 3).map((e) => `<i class="dot ${e.type}"></i>`).join('')}</span></button>`);
  }
  v.innerHTML = `${contentHead()}
  <div class="card cal">
    <div class="calhead"><h2>${label}</h2>${calMonth !== todayStr.slice(0, 7) ? '<button class="btn ghost sm today" id="ctoday">Today</button>' : ''}<button class="btn ghost sm arr" id="cprev" aria-label="Previous month">‹</button><button class="btn ghost sm arr" id="cnext" aria-label="Next month">›</button></div>
    <div class="legend mono"><span><i class="dot post"></i>Goes live</span><span><i class="dot shoot"></i>Shoot</span><span><i class="dot meeting"></i>Meeting</span></div>
    <div class="grid7 wk mono">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="grid7">${cells.join('')}</div>
  </div>
  <div class="card" id="agenda"></div>`;
  bindHead(v);
  $('#cprev', v).onclick = () => shift(-1);
  $('#cnext', v).onclick = () => shift(1);
  if ($('#ctoday', v)) $('#ctoday', v).onclick = () => { calMonth = todayStr.slice(0, 7); pickDay(null, false); };
  $$('[data-day]', v).forEach((b) => {
    b.onclick = () => { hideTip(); pickDay(b.dataset.day === calDay ? null : b.dataset.day, true); };
    if (finePointer) { b.onmouseenter = () => showTip(b, byDay[b.dataset.day]); b.onmouseleave = hideTip; }
  });
  drawAgenda();
  if (calDay) requestAnimationFrame(() => scrollToAgenda());
  if (!mediaData && data.media_url) ensureMedia().then(() => { if (tab === 'content' && contentMode === 'calendar') drawAgenda(); });
}
// Selecting a day (or clearing it) redraws the calendar in place and keeps the address shareable.
function pickDay(ds, scroll) {
  calDay = ds;
  history.replaceState(null, '', location.pathname + location.search + '#content/calendar' + (ds ? '/' + ds : ''));
  const y = window.scrollY; calendarView(); window.scrollTo(0, y);
  if (ds && scroll) scrollToAgenda();
}
function scrollToAgenda() {
  const a = $('#agenda'); if (!a) return;
  const r = a.getBoundingClientRect();
  if (r.top > innerHeight - 120 || r.top < 0) a.scrollIntoView({ behavior: 'smooth', block: 'start' });
  a.classList.add('flash'); setTimeout(() => a.classList.remove('flash'), 1200);
}
function drawAgenda() {
  const a = $('#agenda'); if (!a) return;
  const byDay = calByDay(), daysWith = Object.keys(byDay).sort();
  const monthLabel = new Date(calMonth + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  if (calDay) {
    a.innerHTML = `<h2>${esc(calFmt(calDay))}<button class="linkbtn" id="allmonth">Show all of ${monthLabel}</button></h2>
      ${(byDay[calDay] || []).map(agendaItem).join('') || '<p class="muted">Nothing on this day.</p>'}`;
    $('#allmonth', a).onclick = () => pickDay(null, false);
  } else {
    a.innerHTML = `<h2>${daysWith.length ? `All of ${monthLabel}` : `Nothing scheduled in ${monthLabel}`}</h2>
      ${daysWith.length ? daysWith.map((ds) => `<div class="agday"><button class="agdate mono" data-pick="${ds}">${esc(calFmt(ds, { weekday: 'short', month: 'short', day: 'numeric' }))}</button>${byDay[ds].map(agendaItem).join('')}</div>`).join('')
        : `<p class="muted">Post dates show up here as we plan your month.</p>`}`;
    $$('[data-pick]', a).forEach((b) => b.onclick = () => pickDay(b.dataset.pick, true));
  }
  bindPreview(a);
}
// One row: what it is, plus (for posts) a strip of whatever's already uploaded for that piece.
function agendaItem(e) {
  const w = e.type === 'post' ? workById(e.id) : null;
  const meta = [CAL_TYPE[e.type], e.time, e.detail, w ? w.stage_label : e.stage].filter(Boolean).join(' · ');
  const act = w ? (w.stage === 'Client review' && data.waiting.some((x) => x.id === w.id) ? `<button class="btn sm" data-rev="${w.id}">Review</button>` : w.posted_url ? `<a class="lk" href="${esc(w.posted_url)}" target="_blank" rel="noopener">View post</a>` : '') : '';
  return `<div class="agitem"><div class="item"><span class="dot ${e.type}"></span><div class="t"><b>${esc(e.title)}</b><span>${esc(meta)}${w ? addonTag(w) : ''}</span></div>${w ? addonAct(w) : ''}${act}</div>${w ? previewStrip(w) : ''}</div>`;
}
function previewStrip(w) {
  const album = w.folder ? albumFor(w.folder) : null;
  if (album && album.files.length) {
    const max = 5, more = album.files.length - max;
    return `<div class="strip">${album.files.slice(0, max).map((f, i) => `<button class="sth" data-vw="${album.id}" data-i="${i}" aria-label="Preview ${esc(f.name)}">${stripArt(f)}</button>`).join('')}
      ${more > 0 ? `<a class="sth more" href="#content/media/${encodeURIComponent(album.id)}">+${more}</a>` : ''}</div>
      <a class="btn ghost sm stgo" href="#content/media/${encodeURIComponent(album.id)}">Open in Media</a>`;
  }
  if (w.folder && !mediaData && data.media_url) return `<p class="hint stp">Loading preview…</p>`;
  return `<p class="hint stp">${['Approved', 'Posted'].includes(w.stage) ? "Files aren't uploaded yet." : "You'll see a preview here once it's ready."}</p>`;
}
const stripArt = (f) => { const k = kindOf(f); return (k === 'image' || k === 'video' || k === 'pdf' ? `<img loading="lazy" src="${thumb(f.id, 240)}" alt="" data-ext="${esc(extOf(f.name) || 'FILE')}">` : `<span class="ext">${esc(extOf(f.name) || 'FILE')}</span>`) + (k === 'video' ? '<span class="play sm" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></span>' : ''); };
function bindPreview(el) {
  $$('[data-vw]', el).forEach((b) => b.onclick = () => viewer(b.dataset.vw, Number(b.dataset.i)));
  $$('[data-rev]', el).forEach((b) => b.onclick = () => reviewSheet(data.waiting.find((x) => x.id === b.dataset.rev)));
  bindPay(el);
  $$('img[data-ext]', el).forEach((img) => img.onerror = () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'ext', textContent: img.dataset.ext })));
}
// Hovering a day on a computer shows a quick peek: titles plus the first image of anything uploaded.
let tipEl = null;
function showTip(cell, evs) {
  hideTip(); if (!evs?.length) return;
  tipEl = document.createElement('div'); tipEl.className = 'caltip'; tipEl.setAttribute('role', 'tooltip');
  tipEl.innerHTML = `<div class="mono muted">${esc(calFmt(cell.dataset.day, { weekday: 'short', month: 'short', day: 'numeric' }))}</div>${evs.map((e) => {
    const w = e.type === 'post' ? workById(e.id) : null, album = w?.folder ? albumFor(w.folder) : null, f = album?.files[0];
    return `<div class="tiprow">${f ? `<span class="tth">${stripArt(f)}</span>` : `<span class="dot ${e.type}"></span>`}<div><b>${esc(e.title)}</b><span>${esc([CAL_TYPE[e.type], e.time, w?.stage_label].filter(Boolean).join(' · '))}${album?.files.length > 1 ? ` · ${album.files.length} files` : ''}</span></div></div>`;
  }).join('')}${cell.dataset.day === calDay ? '' : '<div class="mono muted tiphint">Click for details</div>'}`;
  document.body.appendChild(tipEl);
  $$('img[data-ext]', tipEl).forEach((img) => img.onerror = () => img.remove());
  const r = cell.getBoundingClientRect(), t = tipEl.getBoundingClientRect();
  const left = Math.min(Math.max(8, r.left + r.width / 2 - t.width / 2), innerWidth - t.width - 8);
  const top = r.bottom + t.height + 8 < innerHeight ? r.bottom + 6 : r.top - t.height - 6;
  tipEl.style.left = left + scrollX + 'px'; tipEl.style.top = top + scrollY + 'px';
}
function hideTip() { tipEl?.remove(); tipEl = null; }
window.addEventListener('scroll', () => tipEl && hideTip(), { passive: true });

/* ---------- media library ---------- */
// Their Drive folder, shown inside the portal. Thumbnails and previews come straight from Drive (the folder is shared by link).
let mediaData = null, mediaFilter = 'all', mediaFocus = null, mediaLoading = null;
const picked = new Set();
// Loaded once and shared: the calendar and content pages use it for previews, the media page for everything.
function ensureMedia() {
  if (mediaData || !data.media_url) return Promise.resolve(mediaData);
  return mediaLoading ||= api('media').then((r) => (mediaData = r)).finally(() => { mediaLoading = null; });
}
const albumFor = (folder) => mediaData?.sections.flatMap((x) => x.albums).find((a) => a.id === folder) || null;
// Filters on the media view: by type (the Drive section) and by stage (where the piece is in the process).
let mediaStage = 'all';
const MEDIA_TYPES = { videos: 'Videos', photos: 'Photos' };
const STAGES = { review: ['Needs your review', 'Client review'], approved: ['Approved', 'Approved'], posted: ['Posted', 'Posted'] };
const workByFolder = (id) => data.work.find((w) => w.folder === id) || data.waiting.find((w) => w.folder === id) || null;
const thumb = (id, w = 480) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;
const kindOf = (f) => f.mime.startsWith('image/') ? 'image' : f.mime.startsWith('video/') ? 'video' : f.mime === 'application/pdf' ? 'pdf' : f.mime.startsWith('audio/') ? 'audio' : 'file';
const fmtSize = (n) => !n ? '' : n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const fmtDur = (t) => t == null ? '' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const extOf = (n) => (n.split('.').length > 1 ? n.split('.').pop() : '').slice(0, 5).toUpperCase();
const ALBUM_SHOW = 8;

// A loading state that's clearly alive: a sliding bar under the text. If it runs past 20 seconds,
// it says so and offers Try again, so nobody is left wondering whether it froze.
const loadBox = (text) => `<div class="loadbox" data-since="${Date.now()}"><p>${esc(text)}</p><div class="loadbar"><i></i></div></div>`;
function watchLoad(root, retry) {
  const box = root.querySelector('.loadbox'); if (!box) return;
  setTimeout(() => { if (!box.isConnected) return;
    box.classList.add('slow'); box.querySelector('p').textContent = 'This is taking longer than usual.';
    box.insertAdjacentHTML('beforeend', '<button class="btn ghost sm" type="button">Try again</button>');
    box.querySelector('button').onclick = retry; }, 20000);
}
async function mediaView() {
  const v = $('#v');
  if (!mediaData) { v.innerHTML = `${contentHead()}<div class="card">${loadBox('Loading your media…')}</div>`; bindHead(v); watchLoad(v, () => { mediaLoading = null; mediaView(); }); }
  try { await ensureMedia(); }
  catch (e) { const c = v.querySelector('.card'); if (c) { c.innerHTML = `<p class="err">${esc(e.message)}</p><button class="btn ghost sm" type="button" style="margin-top:10px">Try again</button>`; c.querySelector('button').onclick = () => mediaView(); } return; }
  if (tab !== 'content' || contentMode !== 'media') return;
  drawMedia();
}
// The library is grouped by month (newest first), matching the calendar. Albums carry the month they go live.
const mediaOpen = new Set();
const albumMonth = (m) => /^\d{4}-\d{2}$/.test(m) ? new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'Other';
function byMonth(secs) {
  const groups = new Map();
  secs.forEach((sec) => sec.albums.forEach((a) => { const m = a.month || ''; if (!groups.has(m)) groups.set(m, []); groups.get(m).push({ a, sec }); }));
  return [...groups.entries()].sort((x, y) => y[0].localeCompare(x[0]));
}
// Pieces waiting on the client, shown at the top of Media (and on their own under "Needs your review").
const reviewCard = () => data.waiting.length ? `<div class="card wait" style="margin-bottom:16px"><h2><span class="dot"></span>Ready for your review<span class="mono">${data.waiting.length}</span></h2>
  ${data.waiting.map((w) => `<div class="item"><div class="t"><b>${esc(w.title)}</b><span>${esc(w.kind)}${w.due ? ` · please review by ${fmtDate(w.due)}` : ''}</span></div><button class="btn sm" data-rev="${w.id}">Review</button></div>`).join('')}</div>` : '';
function bindReview(el) { $$('[data-rev]', el).forEach((b) => b.onclick = () => reviewSheet(data.waiting.find((w) => w.id === b.dataset.rev))); }
// Under each album's title: where that piece is (stage), when it goes live (links to the calendar), and what to do next.
function albumInfo(a) {
  const w = workByFolder(a.id); if (!w) return '';
  const date = w.post_date ? `<a class="lk" href="#content/calendar/${w.post_date}">${w.stage === 'Posted' ? 'Posted' : 'Goes live'} ${fmtDate(w.post_date)}</a>` : '';
  const act = w.stage === 'Client review' && data.waiting.some((x) => x.id === w.id) ? `<button class="btn sm" data-rev="${w.id}">Review</button>`
    : w.posted_url ? `<a class="lk" href="${esc(w.posted_url)}" target="_blank" rel="noopener">View post</a>` : '';
  return `<div class="ainfo">${pillFor(w)}${date}${addonTag(w)}${addonAct(w)}${act}</div>`;
}
function drawMedia() {
  const v = $('#v'), secs = mediaData?.sections || [];
  if (!secs.length) {
    if (mediaFocus) { mediaFocus = null; toast("That piece's files aren't uploaded yet."); }
    v.innerHTML = `${contentHead()}${reviewCard()}<div class="card empty"><p>Nothing here yet. As we finish pieces, and when you send us files, they'll show up here. The calendar shows what's planned.</p></div>`;
    bindHead(v); bindReview(v);
    return;
  }
  if (mediaFilter !== 'all' && !secs.some((x) => x.key === mediaFilter)) mediaFilter = 'all';
  if (mediaFocus && albumFor(mediaFocus)) { mediaFilter = 'all'; mediaStage = 'all'; }
  const stageOf = (a) => { const w = workByFolder(a.id); return w ? Object.keys(STAGES).find((k) => STAGES[k][1] === w.stage) || null : null; };
  const stageCount = (k) => secs.reduce((n, x) => n + x.albums.filter((a) => stageOf(a) === k).length, 0) + (k === 'review' ? data.waiting.filter((w) => !w.folder || !albumFor(w.folder)).length : 0);
  if (mediaStage !== 'all' && !stageCount(mediaStage)) mediaStage = 'all';
  const keep = (a) => mediaStage === 'all' || stageOf(a) === mediaStage;
  const count = (sec) => sec.albums.filter(keep).reduce((n, a) => n + a.files.length, 0);
  const shown = secs.filter((x) => mediaFilter === 'all' || x.key === mediaFilter).map((x) => ({ ...x, albums: x.albums.filter(keep) })).filter((x) => x.albums.length);
  const stages = Object.keys(STAGES).filter((k) => stageCount(k));
  v.innerHTML = `${contentHead()}
  ${mediaStage === 'review' || (mediaStage === 'all' && data.waiting.length) ? reviewCard() : ''}
  <div class="months">${[['all', 'All', secs.reduce((n, x) => n + count(x), 0)], ...secs.filter((x) => count(x)).map((x) => [x.key, x.name, count(x)])].map(([k, l, n]) => `<button data-f="${esc(k)}" class="${mediaFilter === k ? 'on' : ''}">${esc(l)} <span class="mcount">${n}</span></button>`).join('')}</div>
  ${stages.length ? `<div class="months stagef" aria-label="Filter by stage"><button data-st="all" class="${mediaStage === 'all' ? 'on' : ''}">Any stage</button>${stages.map((k) => `<button data-st="${k}" class="${mediaStage === k ? 'on' : ''}">${STAGES[k][0]} <span class="mcount">${stageCount(k)}</span></button>`).join('')}</div>` : ''}
  ${shown.length ? '' : `<div class="card empty"><p>Nothing matches that filter yet.</p></div>`}
  ${byMonth(shown).map(([m, list], mi) => { const open = mediaOpen.has(m) || (!mediaOpen.size && mi < 2) || list.some(({ a }) => a.id === mediaFocus); return `<div class="mmonth${open ? '' : ' shut'}" data-mm="${m}">
    <button class="mmh" data-mt="${m}" aria-expanded="${open}"><span>${esc(albumMonth(m))}</span><span class="mono">${list.reduce((n, { a }) => n + a.files.length, 0)} files · ${open ? 'Hide' : 'Show'}</span></button>
    ${list.map(({ a, sec }) => `<section class="card album" data-album="${esc(a.id)}">
    <h2><span>${esc(a.name)}</span><span class="mono">${esc(sec.name)} · ${a.files.length} ${a.files.length === 1 ? 'file' : 'files'}</span></h2>
    ${albumInfo(a)}
    <button class="linkbtn selall" data-all="${a.id}"></button>
    <div class="mgrid">${a.files.map((f, i) => tile(f, a.id, i)).join('')}</div>
    ${a.files.length > ALBUM_SHOW ? `<button class="linkbtn" data-more="${a.id}">Show all ${a.files.length}</button>` : ''}
  </section>`).join('')}</div>`; }).join('')}
  <div class="pickbar hide" id="pickbar" role="region" aria-label="Selected files"><span id="pk-n"></span><button class="linkbtn" id="pk-clear">Clear</button><button class="btn sm" id="pk-go">Download</button></div>
  <p class="hint" style="text-align:center;margin:18px 0 90px">Prefer Google Drive? <a href="${esc(mediaData.folder_url)}" target="_blank" rel="noopener">Open the whole folder there</a>. <button class="linkbtn" id="mrf">Refresh</button></p>`;
  bindHead(v); bindReview(v); bindPay(v);
  $$('[data-f]', v).forEach((b) => b.onclick = () => { mediaFilter = b.dataset.f; drawMedia(); });
  $$('[data-st]', v).forEach((b) => b.onclick = () => { mediaStage = b.dataset.st; drawMedia(); });
  // Months open and close; the newest two start open so the latest work is right there.
  $$('[data-mt]', v).forEach((b) => b.onclick = () => {
    const box = b.closest('.mmonth'), opening = box.classList.contains('shut');
    if (!mediaOpen.size) $$('.mmonth:not(.shut)', v).forEach((x) => mediaOpen.add(x.dataset.mm));
    opening ? mediaOpen.add(box.dataset.mm) : mediaOpen.delete(box.dataset.mm);
    if (!mediaOpen.size) mediaOpen.add('none');
    box.classList.toggle('shut', !opening); b.setAttribute('aria-expanded', opening);
    b.querySelector('.mono').textContent = b.querySelector('.mono').textContent.replace(/(Hide|Show)$/, opening ? 'Hide' : 'Show');
  });
  $('#mrf', v).onclick = () => { mediaData = null; mediaFocus = null; picked.clear(); saveReady = null; mediaView(); };
  $$('[data-more]', v).forEach((b) => b.onclick = () => {
    const tiles = $$('.mtile', b.closest('.album')), open = b.dataset.open === '1';
    tiles.forEach((t, i) => t.classList.toggle('hide', open && i >= ALBUM_SHOW));
    b.dataset.open = open ? '0' : '1'; b.textContent = open ? `Show all ${tiles.length}` : 'Show less';
  });
  $$('img[data-ext]', v).forEach((img) => img.onerror = () => img.replaceWith(Object.assign(document.createElement('span'), { className: 'ext', textContent: img.dataset.ext })));
  $$('.mtile', v).forEach((t) => {
    const f = albumOf(t.dataset.a).files[Number(t.dataset.i)];
    $('.sel', t).onclick = (e) => { e.stopPropagation(); togglePick(f.id); };
    $$('.openart, .nm', t).forEach((el) => el.onclick = () => picked.size ? togglePick(f.id) : viewer(t.dataset.a, Number(t.dataset.i)));
  });
  $$('[data-all]', v).forEach((b) => b.onclick = () => {
    const ids = albumOf(b.dataset.all).files.map((f) => f.id), all = ids.every((id) => picked.has(id));
    ids.forEach((id) => all ? picked.delete(id) : picked.add(id)); syncPicks();
  });
  // Arrived from the calendar or content page: open that piece's album and point it out.
  if (mediaFocus) {
    const sec = $$('.album', v).find((x) => x.dataset.album === mediaFocus);
    mediaFocus = null;
    if (!sec) toast("That piece's files aren't uploaded yet.");
    else {
      const more = $('[data-more]', sec); if (more && more.dataset.open !== '1') more.click();
      requestAnimationFrame(() => { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); sec.classList.add('flash'); setTimeout(() => sec.classList.remove('flash'), 1600); });
    }
  }
  $('#pk-clear', v).onclick = () => { picked.clear(); syncPicks(); };
  $('#pk-go', v).onclick = () => savePicked();
  syncPicks();
}
const albumOf = (id) => mediaData.sections.flatMap((x) => x.albums).find((a) => a.id === id);
const fileById = (id) => mediaData.sections.flatMap((x) => x.albums.flatMap((a) => a.files)).find((f) => f.id === id);
function togglePick(id) { picked.has(id) ? picked.delete(id) : picked.add(id); syncPicks(); }
function syncPicks(label) {
  const v = $('#v'); if (!v) return;
  [...picked].forEach((id) => { if (!fileById(id)) picked.delete(id); });
  $$('.mtile', v).forEach((t) => {
    const f = albumOf(t.dataset.a).files[Number(t.dataset.i)], on = picked.has(f.id);
    t.classList.toggle('picked', on); $('.sel', t).setAttribute('aria-checked', on ? 'true' : 'false');
  });
  v.classList.toggle('picking', picked.size > 0);
  $$('[data-all]', v).forEach((b) => { const ids = albumOf(b.dataset.all).files.map((f) => f.id); b.textContent = ids.every((id) => picked.has(id)) ? 'Clear selection' : 'Select all'; });
  const bar = $('#pickbar', v); if (!bar) return;
  bar.classList.toggle('hide', !picked.size);
  $('#pk-n', v).textContent = label || `${picked.size} selected`;
  const go = $('#pk-go', v); if (!saveReady) { go.textContent = `Download ${picked.size}`; go.disabled = false; }
}

// Saving several at once: a phone gets the share sheet (Save to Photos); a computer gets one zip.
let saveReady = null;
const phoneShare = () => !!navigator.canShare && matchMedia('(pointer:coarse)').matches;
// Files come through the portal function, so saving never bounces anyone out to Google Drive.
async function fetchFile(f) {
  const headers = { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: 'Bearer ' + session.access_token };
  const r = await fetch(SUPABASE_URL + '/functions/v1/portal', { method: 'POST', headers, body: JSON.stringify({ action: 'media_file', id: f.id, as: AS || undefined }) });
  if (!r.ok) throw new Error();
  return new File([await r.blob()], f.name, { type: f.mime });
}
function saveBlob(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function savePicked() {
  const go = $('#pk-go');
  if (saveReady) { // second tap on a phone: the share sheet needs a fresh tap
    try { await navigator.share({ files: saveReady }); picked.clear(); }
    catch (e) { if (e.name !== 'AbortError') toast("Couldn't open the share sheet. Try fewer files."); }
    saveReady = null; syncPicks(); return;
  }
  const files = [...picked].map(fileById).filter(Boolean);
  const total = files.reduce((n, f) => n + (f.size || 0), 0);
  if (total > (phoneShare() ? 1.5e9 : 4e9)) { toast(`That's ${fmtSize(total)}. Pick fewer, or use Open the whole folder in Drive.`); return; }
  go.disabled = true;
  const got = [], failed = [];
  let done = 0;
  const one = async (f) => {
    try { got.push(await fetchFile(f)); } catch { failed.push(f.name); }
    done++; syncPicks(`Getting ${done} of ${files.length}…`);
  };
  syncPicks(`Getting 0 of ${files.length}…`);
  const queue = [...files];
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) await one(queue.shift()); }));
  if (!got.length) { toast("Couldn't download those. Try again."); go.disabled = false; syncPicks(); return; }
  if (failed.length) toast(`${failed.length} ${failed.length === 1 ? "file" : "files"} didn't come through: ${failed.slice(0, 2).join(', ')}${failed.length > 2 ? '…' : ''}`);
  if (phoneShare() && navigator.canShare({ files: got })) {
    saveReady = got; go.disabled = false; go.textContent = `Save ${got.length} ${got.length === 1 ? 'file' : 'files'}`;
    syncPicks('Ready. Tap Save, then Save to Photos.'); return;
  }
  let blob = got[0], name = got[0].name;
  if (got.length > 1) {
    syncPicks('Zipping…');
    if (!window.JSZip) await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js'; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
    const zip = new JSZip(), seen = {};
    got.forEach((f) => { let n = f.name; if (seen[n]) { const i = n.lastIndexOf('.'); n = i > 0 ? `${n.slice(0, i)} (${seen[f.name]})${n.slice(i)}` : `${n} (${seen[f.name]})`; } seen[f.name] = (seen[f.name] || 0) + 1; zip.file(n, f); });
    blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    name = `${data.company.name} media.zip`.replace(/[\/:*?"<>|]+/g, ' ');
  }
  saveBlob(blob, name);
  picked.clear(); go.disabled = false; syncPicks(); toast('Downloaded');
}
function tile(f, albumId, i) {
  const k = kindOf(f), hidden = i >= ALBUM_SHOW ? ' hide' : '';
  const art = k === 'image' || k === 'video' || k === 'pdf'
    ? `<img loading="lazy" src="${thumb(f.id)}" alt="" data-ext="${esc(extOf(f.name) || 'FILE')}">`
    : `<span class="ext">${esc(extOf(f.name) || 'FILE')}</span>`;
  return `<div class="mtile${hidden}" data-a="${albumId}" data-i="${i}">
    <div class="art"><button class="openart" aria-label="Open ${esc(f.name)}">${art}${k === 'video' ? `<span class="play" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></span>${f.seconds != null ? `<span class="dur">${fmtDur(f.seconds)}</span>` : ''}` : ''}</button>
      <button class="sel" role="checkbox" aria-checked="false" aria-label="Select ${esc(f.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
    <button class="nm" tabindex="-1">${esc(f.name)}</button></div>`;
}
function viewer(albumId, idx) {
  const album = mediaData.sections.flatMap((x) => x.albums).find((a) => a.id === albumId);
  if (!album) return;
  let i = idx;
  const bg = document.createElement('div'); bg.className = 'viewer-bg';
  const shut = () => { bg.remove(); document.removeEventListener('keydown', keys); };
  const close = () => { shut(); closedByUser(bg); }; // X, Escape or tapping outside; the Back button calls shut()
  const keys = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); };
  const step = (d) => { if (album.files.length < 2) return; i = (i + d + album.files.length) % album.files.length; draw(); };
  const draw = () => {
    const f = album.files[i], k = kindOf(f);
    const stage = k === 'image' ? `<img src="${thumb(f.id, 2000)}" alt="${esc(f.name)}">`
      : k === 'video' || k === 'pdf' || k === 'audio' ? `<iframe src="https://drive.google.com/file/d/${encodeURIComponent(f.id)}/preview" allow="autoplay; fullscreen" allowfullscreen title="${esc(f.name)}"></iframe>`
      : `<div class="nopv"><span class="ext big">${esc(extOf(f.name) || 'FILE')}</span><p>No preview for this kind of file. Download it to open it.</p></div>`;
    bg.innerHTML = `<div class="viewer" role="dialog" aria-modal="true" aria-label="${esc(f.name)}">
      <div class="vtop"><div class="vt"><b>${esc(f.name)}</b><span>${esc(album.name)} · ${i + 1} of ${album.files.length}${f.size ? ' · ' + fmtSize(f.size) : ''}</span></div>
        <button class="btn sm vdl">Download</button><button class="vx" aria-label="Close">×</button></div>
      <div class="vstage">${k !== 'file' ? '<span class="vload">Loading preview…</span>' : ''}${stage}
        ${album.files.length > 1 ? `<button class="vnav prev" aria-label="Previous">‹</button><button class="vnav next" aria-label="Next">›</button>` : ''}</div></div>`;
    $('.vx', bg).onclick = close;
    // A phone gets the share sheet (Save to Photos), which needs a second tap once the file is ready.
    const dl = $('.vdl', bg); let ready = null;
    dl.onclick = async () => {
      if (ready) { try { await navigator.share({ files: [ready] }); } catch (e) { if (e.name !== 'AbortError') saveBlob(ready, f.name); } ready = null; dl.textContent = 'Download'; return; }
      dl.disabled = true; dl.textContent = 'Getting…';
      try {
        const file = await fetchFile(f);
        if (phoneShare() && navigator.canShare({ files: [file] })) { ready = file; dl.textContent = 'Save'; toast('Ready. Tap Save, then Save to Photos.'); }
        else { saveBlob(file, f.name); dl.textContent = 'Download'; toast('Downloaded'); }
      } catch { dl.textContent = 'Download'; toast("Couldn't download that. Try again."); }
      dl.disabled = false;
    };
    if (album.files.length > 1) { $('.prev', bg).onclick = () => step(-1); $('.next', bg).onclick = () => step(1); }
  };
  bg.onclick = (e) => { if (e.target === bg) close(); };
  document.addEventListener('keydown', keys);
  document.body.appendChild(bg); draw();
  trackModal(bg, shut);
}

/* ---------- review ---------- */
function sheet(html, bind) {
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  const byUser = () => { bg.remove(); closedByUser(bg); };
  bg.onclick = (e) => { if (e.target === bg) byUser(); };
  document.addEventListener('keydown', function k(e) { if (!bg.isConnected) return document.removeEventListener('keydown', k); if (e.key === 'Escape' && bg === [...document.querySelectorAll('.sheet-bg')].pop()) { byUser(); document.removeEventListener('keydown', k); } });
  document.body.appendChild(bg); trackModal(bg, () => bg.remove()); bind?.(bg);
  // Cancel buttons close it the same way as Escape, so Back stays in step.
  $$('#cx', bg).forEach((b) => b.addEventListener('click', () => closedByUser(bg)));
  return bg;
}
const viewOnly = () => { if (data.viewer.team) { toast('View only. Clients do this from their own login.'); return true; } return false; };

// The 2-minute portal tour (YouTube, played right here). Pops up once on a client's first visit,
// and lives on Home and in the request window after that.
const TOUR_ID = 'ZhrLpDXtMX0';
function tourSheet(first = false) {
  sheet(`<p class="mono muted" style="margin:0 0 6px">2-minute tour</p><h2>${first ? 'Welcome to your portal' : 'Portal tour'}</h2>
    <p class="muted" style="margin:6px 0 14px">${first ? 'Here’s a quick look at how everything works. ' : ''}You can watch it again anytime from Home.</p>
    <div class="tourvid"><iframe src="https://www.youtube-nocookie.com/embed/${TOUR_ID}?rel=0&modestbranding=1&playsinline=1${first ? '' : '&autoplay=1'}" title="Storygrain client portal tour" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
    <div class="act"><button class="btn ghost" id="cx">${first ? 'Skip for now' : 'Close'}</button></div>`, (bg) => {
    bg.querySelector('.sheet').classList.add('wide');
    $('#cx', bg).addEventListener('click', () => bg.remove());
  });
  if (first) api('seen', { tab: 'tour' }).catch(() => {});
}
let tourOffered = false;
function reviewSheet(w) {
  if (!w) return;
  sheet(`<p class="mono muted" style="margin:0 0 6px">${esc(w.kind)}</p><h2>${esc(w.title)}</h2>
    <p class="muted" style="margin:6px 0 16px">${w.due ? `Please review by ${fmtLong(w.due)}. ` : ''}Each piece includes one round of changes${w.rounds ? `, and this one has had ${w.rounds}` : ''}.</p>
    ${w.folder || w.files_url ? mediaLink(w, 'btn ghost wide') : w.review_url ? `<a class="btn ghost" style="width:100%" href="${esc(w.review_url)}" target="_blank" rel="noopener">Watch it</a>` : `<p class="hint">We'll add a link to watch it here.</p>`}
    <div id="chg" class="hide"><label for="fb">What would you like changed?</label><textarea id="fb" placeholder="Be as specific as you can. Timestamps help for videos."></textarea></div>
    <div class="err" id="rerr"></div>
    <div class="act" id="a1"><button class="btn ghost" id="ch">Request changes</button><button class="btn" id="ap">Approve</button></div>
    <div class="act hide" id="a2"><button class="btn ghost" id="bk">Back</button><button class="btn" id="snd" data-submit>Send changes</button></div>`, (bg) => {
    const done = async (decision) => {
      if (viewOnly()) return;
      const btns = $$('button', bg); btns.forEach((b) => b.disabled = true);
      try { const r = await api('review', { id: w.id, decision, feedback: $('#fb', bg).value }); bg.remove(); toast(r.message); await load(); }
      catch (e) { $('#rerr', bg).textContent = e.message; btns.forEach((b) => b.disabled = false); }
    };
    $$('a[href^="#content/media/"]', bg).forEach((a) => a.addEventListener('click', () => bg.remove()));
    $('#ap', bg).onclick = () => done('approve');
    $('#ch', bg).onclick = () => { $('#chg', bg).classList.remove('hide'); $('#a1', bg).classList.add('hide'); $('#a2', bg).classList.remove('hide'); $('#fb', bg).focus(); };
    $('#bk', bg).onclick = () => { $('#chg', bg).classList.add('hide'); $('#a1', bg).classList.remove('hide'); $('#a2', bg).classList.add('hide'); };
    $('#snd', bg).onclick = () => done('changes');
  });
}

/* ---------- requests ---------- */
// The three packages, for the plan-change picker. Prices and what's included match storygrain.co/packages.
const addDay = (ymd) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const PLANS = [
  ['Starter', 2000, 'You post it', '6 short-form videos, 15 edited photos, a 2-hour monthly shoot. Delivered ready to post, with captions.'],
  ['Standard', 3500, 'We post it for you', '10 short-form videos, 30 edited photos, a 4-hour monthly shoot, a monthly content calendar, and we publish to Instagram and Facebook.'],
  ['Full', 6000, 'We run it', 'Everything in Standard plus more video, an 8-hour monthly shoot, Meta ad campaigns and monthly reporting.'],
];
// Three kinds of request: a question (subject + details), an add-on (pick one), or a plan change (pick a plan). No subject to type when we already know what it's about.
function requestSheet(kind = 'Question') {
  let k = kind === 'Other' ? 'Question' : kind;
  const cur = data.plan?.package;
  const others = PLANS.filter(([n]) => n !== cur);
  sheet(`<h2 id="rq-h"></h2><p class="muted" style="margin:4px 0 4px">We reply within one business day.</p>
    <form id="rf"><label>What kind?</label><div class="seg seg3">${[['Question', 'Question'], ['Add-on', 'Add-on'], ['Change', 'Plan change']].map(([x, l]) => `<button type="button" data-k="${x}" class="${x === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="ao" class="rq" data-for="Add-on"><label for="addon">Which add-on?</label><select id="addon">${data.addons.map((a) => `<option value="${esc(a.name)}">${esc(a.name)} · ${esc(a.price)}</option>`).join('')}</select>
      <p class="hint">Add-on prices are partner rates. We'll confirm the details before anything's added to your bill.</p></div>
    <div class="rq" data-for="Change">
      ${cur ? `<div class="curplan"><span class="mono muted">Your plan now</span><b>${esc(cur)}</b><span class="muted">${money(data.plan.monthly_price)}/month</span></div>` : ''}
      <label>Switch to</label><div class="plans" role="radiogroup">${others.map(([n, price, tag, what], i) => `<button type="button" role="radio" class="planopt${i === 0 ? ' on' : ''}" data-plan="${n}" aria-checked="${i === 0}">
        <span class="pt"><b>${n}</b><span>${money(price)}/month</span></span><span class="ptag">${tag}</span><span class="pwhat">${what}</span></button>`).join('')}</div>
      <p class="hint" id="plan-when"></p></div>
    <div class="rq" data-for="Question"><label for="subj">Subject</label><input class="input" id="subj" maxlength="160" placeholder="A few words"></div>
    <label for="body" id="body-l">Details</label><textarea id="body"></textarea>
    <div class="err" id="qerr"></div>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn" id="send" data-submit>Send</button></div></form>
    <p class="hint" style="margin:14px 0 0;text-align:center">New to the portal? <button type="button" class="linkbtn" id="tourlk" style="display:inline;margin:0">Watch the 2-minute tour</button></p>`, (bg) => {
    $('#tourlk', bg).onclick = () => tourSheet();
    let plan = others[0]?.[0] || null;
    // Moving to a smaller package waits until the minimum term is over (agreement, section 6).
    const rank = (n) => ['Starter', 'Standard', 'Full'].indexOf(n);
    const ag = data.agreement, minAfter = ag?.in_minimum && ag.min_months > 1 ? fmtLong(addDay(ag.min_end)) : null;
    const when = () => { $('#plan-when', bg).textContent = minAfter && cur && rank(plan) < rank(cur)
      ? `Moving to a smaller plan starts after your minimum term, on ${minAfter}. We'll confirm before anything changes.`
      : "Changes start with your next monthly bill. We'll confirm before anything changes."; };
    when();
    const show = () => {
      $$('[data-k]', bg).forEach((x) => x.classList.toggle('on', x.dataset.k === k));
      $$('.rq', bg).forEach((x) => x.classList.toggle('hide', x.dataset.for !== k));
      $('#rq-h', bg).textContent = k === 'Add-on' ? 'Request an add-on' : k === 'Change' ? 'Change my plan' : 'Ask a question';
      $('#body-l', bg).textContent = k === 'Question' ? 'Details' : 'Details (optional)';
      $('#body', bg).placeholder = k === 'Change' ? "Anything we should know? What's prompting the change?" : k === 'Add-on' ? 'When you need it, or anything that helps us plan.' : 'Anything that helps us get it right.';
    };
    show();
    $$('[data-k]', bg).forEach((b) => b.onclick = () => { k = b.dataset.k; show(); });
    $$('[data-plan]', bg).forEach((b) => b.onclick = () => { plan = b.dataset.plan; $$('[data-plan]', bg).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); when(); });
    $('#cx', bg).onclick = () => bg.remove();
    $('#rf', bg).onsubmit = async (e) => {
      e.preventDefault(); if (viewOnly()) return;
      if (k === 'Question' && !$('#subj', bg).value.trim()) { $('#qerr', bg).textContent = 'Add a short subject.'; return; }
      const btn = $('#send', bg); btn.disabled = true; $('#qerr', bg).textContent = '';
      try { const r = await api('request', { kind: k, addon: k === 'Add-on' ? $('#addon', bg).value : null, plan: k === 'Change' ? plan : null, subject: k === 'Question' ? $('#subj', bg).value : '', body: $('#body', bg).value }); bg.remove(); toast(r.message); await load(); }
      catch (err) { $('#qerr', bg).textContent = err.message; btn.disabled = false; }
    };
  });
}
// On an approved add-on, say plainly what it costs and how it's billed.
function reqBill(r) {
  if (r.status !== 'Done' || !(Number(r.billed_amount) > 0)) return '';
  const amt = money(Number(r.billed_amount)), inv = r.stripe_invoice_id ? (data.billing?.invoices || []).find((i) => i.id === r.stripe_invoice_id) : null;
  const line = !r.stripe_invoice_id ? `${amt} add-on. It's added to your next monthly bill.`
    : inv?.status === 'paid' ? `${amt} add-on. Paid, thank you.`
    : inv?.pay_url ? `${amt} add-on. We sent an invoice for it.` : `${amt} add-on, billed separately.`;
  return `<div class="reqbill"><span>${line}</span>${inv?.pay_url ? `<button class="btn sm" data-pay="${inv.id}">Pay ${money(inv.amount_due)}</button>` : ''}</div>`;
}
function requests() {
  const v = $('#v');
  v.innerHTML = `<div class="hello"><h1>Requests</h1><p>Questions, add-ons, plan changes and video or photo changes. Everything you've sent us, and our replies, lives here.</p></div>
  <div class="row" style="margin-bottom:18px"><button class="btn" id="nq">${icon('ask')}Ask a question</button><button class="btn ghost" id="na">${icon('plus')}Request an add-on</button></div>
  <div class="card">${data.requests.length ? `<div class="list">${data.requests.map((r) => `<div class="li" style="align-items:flex-start"><div class="t">${withNew(r.is_new, 'New reply', esc(r.subject))}
      <span>${r.kind === 'Revision' ? 'Changes' : r.kind === 'Change' ? 'Plan change' : r.kind === 'Other' ? 'Question' : esc(r.kind)}${r.addon && r.addon !== r.subject ? ' · ' + esc(r.addon) : ''} · sent ${fmtDate(r.created_at.slice(0, 10))}</span>
      ${r.body ? `<div style="margin-top:6px;white-space:pre-wrap;font-size:14.5px">${esc(r.body)}</div>` : ''}
      ${r.reply ? `<div style="margin-top:10px;padding:10px 12px;background:var(--tint);border-radius:10px;font-size:14.5px"><span class="mono muted">Storygrain</span><div style="white-space:pre-wrap">${esc(r.reply)}</div></div>` : ''}${reqBill(r)}</div>
      ${r.status === 'Open' ? `<div style="margin-top:8px"><button class="lk" data-cancel="${r.id}" style="background:none;border:0;padding:0;cursor:pointer;font-size:13.5px;color:var(--muted);text-decoration:underline">Cancel this request</button></div>` : ''}</div>
      <span class="pill ${r.status === 'Open' ? 'warn' : r.status === 'Done' ? 'sage' : ''}">${r.status === 'Open' ? 'Waiting on us' : r.status === 'Done' ? (r.kind === 'Add-on' ? 'Approved' : 'Answered') : esc(r.status)}</span></div>`).join('')}</div>`
    : `<p class="empty">No requests yet. Ask us anything, anytime.</p>`}</div>
  <p class="hint" style="margin-top:14px">Prefer email? <a href="mailto:${data.contact.email}">${data.contact.email}</a> works too.</p>`;
  bindPay(v);
  $$('[data-cancel]', v).forEach((b) => b.onclick = async () => { if (viewOnly()) return; if (!confirm('Cancel this request?')) return; try { const r = await api('cancel_request', { id: b.dataset.cancel }); toast(r.message); await load(false); requests(); } catch (e) { toast(e.message); } });
  $('#nq').onclick = () => requestSheet('Question');
  $('#na').onclick = () => requestSheet('Add-on');
}

/* ---------- files ---------- */
function files() {
  const v = $('#v');
  v.innerHTML = `<div class="hello"><h1>Files</h1><p>Send us logos, photos, product shots or anything we should use. Only you and Storygrain can see these.</p></div>
  <label class="drop" id="dz"><input type="file" id="fi" multiple hidden><b>Drop files here</b><span class="muted">or tap to choose. Photos, videos, logos, documents. Big video files are fine.</span></label>
  <div id="ups" class="list" style="margin-top:10px"></div>
  <div class="sec"><h2>Sent to Storygrain<span class="mono muted">${data.files.length}</span></h2>
  <div class="card">${data.files.length ? `<div class="list">${data.files.map((f) => `<div class="li"><div class="t"><b>${esc(f.name)}</b><span>${f.folder ? esc(f.folder) + ' · ' : ''}${size(f.size)} · ${fmtDate(f.created_at.slice(0, 10))}${f.uploaded_by ? ' · ' + esc(f.uploaded_by) : ''}</span></div><button class="btn ghost sm" data-f="${f.id}">Open</button></div>`).join('')}</div>` : `<p class="empty">Nothing uploaded yet.</p>`}</div></div>`;
  const dz = $('#dz'), fi = $('#fi');
  fi.onchange = () => upload([...fi.files]);
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); upload([...e.dataTransfer.files]); };
  $$('[data-f]', v).forEach((b) => b.onclick = async () => { try { const r = await api('file_url', { id: b.dataset.f }); window.open(r.url, '_blank', 'noopener'); } catch (e) { toast(e.message); } });
}
async function upload(list) {
  if (!list.length || viewOnly()) return;
  const box = $('#ups'); let ok = 0;
  for (const f of list) {
    const row = document.createElement('div'); row.className = 'li';
    row.innerHTML = `<div class="t"><b>${esc(f.name)}</b><span>${size(f.size)} · <span class="pc">starting</span></span><div class="prog"><i></i></div></div>`; box.prepend(row);
    const bar = $('.prog i', row), pc = $('.pc', row);
    try {
      const s = await api('upload_start', { name: f.name, size: f.size, mime: f.type, origin: location.origin });
      const res = await new Promise((done, fail) => {
        const x = new XMLHttpRequest(); x.open('PUT', s.upload_url); x.setRequestHeader('content-type', f.type || 'application/octet-stream');
        x.upload.onprogress = (e) => { if (e.lengthComputable) { const p = Math.round(e.loaded / e.total * 100); bar.style.width = p + '%'; pc.textContent = p + '%'; } };
        x.onload = () => x.status < 300 ? done(JSON.parse(x.responseText || '{}')) : fail(new Error('Upload failed. Try again.'));
        x.onerror = () => fail(new Error('Upload failed. Check your connection and try again.'));
        x.send(f);
      });
      await api('upload_done', { file_id: res.id, name: f.name, mime: f.type });
      bar.style.width = '100%'; pc.textContent = 'sent'; ok++;
    } catch (e) { pc.innerHTML = `<span class="err">${esc(e.message)}</span>`; bar.parentElement.remove(); }
  }
  if (ok) { toast(`${ok} file${ok > 1 ? 's' : ''} sent. Thanks!`); await load(false); files(); }
}

/* ---------- pay inside the portal (Stripe Payment Element, skinned to match) ---------- */
let stripeJs = null;
function loadStripe() {
  if (stripeJs) return stripeJs;
  stripeJs = new Promise((ok, fail) => { const sc = document.createElement('script'); sc.src = 'https://js.stripe.com/v3/'; sc.onload = () => ok(window.Stripe(data.billing?.pk || STRIPE_PK)); sc.onerror = () => fail(new Error("Couldn't load payments. Check your connection.")); document.head.appendChild(sc); });
  return stripeJs;
}
const APPEARANCE = {
  theme: 'flat',
  variables: { colorPrimary: '#2D3A33', colorBackground: '#ffffff', colorText: '#1C1F1D', colorTextSecondary: '#5B625C', colorDanger: '#9B3B2E', fontFamily: 'Schibsted Grotesk, system-ui, sans-serif', borderRadius: '10px', spacingUnit: '4px', fontSizeBase: '16px' },
  rules: { '.Input': { border: '1px solid #DAD4C8', boxShadow: 'none' }, '.Input:focus': { border: '1px solid #2D3A33', boxShadow: 'none' }, '.Tab': { border: '1px solid #DAD4C8', boxShadow: 'none' }, '.Tab--selected': { borderColor: '#2D3A33', boxShadow: 'none' }, '.Label': { fontWeight: '600' } },
};
const FONTS = [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;600&display=swap' }];
// Paying an invoice: save the card or bank account first (that turns on autopay), then pay the invoice with it.
// Stripe can only reuse a method for future months if it's saved this way, so every payment sets up autopay too.
// Credit cards carry a 2.9% + 30 cents fee once it's switched on; bank accounts and debit cards never do. Shown before paying.
const cardFeeText = (dollars) => { const c = Math.round(dollars * 100); return '$' + (Math.min(Math.round(c * 0.029) + 30, Math.floor(c * 0.03)) / 100).toFixed(2); };
const feeLine = (amt) => data.billing?.card_fee ? `<p class="hint" style="margin:0 0 12px">Credit cards add a ${cardFeeText(amt)} processing fee (2.9% + 30¢). Bank accounts and debit cards have no fee.</p>` : '';
async function paySheet(inv) {
  if (viewOnly()) return;
  const saved = data.billing?.autopay;
  const savedFee = !!(saved && data.billing?.card_fee && data.billing?.autopay_credit);
  const done = (d) => { toast(d.message); setTimeout(() => load(), 1500); };
  sheet(`<p class="mono muted" style="margin:0 0 6px">${inv.number ? esc(inv.number) : 'Invoice'}</p><h2>Pay ${money(inv.amount_due)}</h2>
    ${saved ? `<p class="muted" style="margin:4px 0 14px">Pay with your <b>${esc(saved)}</b>, the method on file for autopay.</p>
      ${savedFee ? `<p class="hint" style="margin:0 0 12px">This is a credit card, so a ${cardFeeText(inv.amount_due)} processing fee (2.9% + 30¢) is added. Use a bank account or debit card to avoid it.</p>` : ''}
      <div class="err" id="perr"></div>
      <div class="act"><button class="btn ghost" id="cx">Cancel</button><button class="btn" id="paynow">Pay ${money(inv.amount_due)}</button></div>
      <p class="hint" style="margin-top:12px;text-align:center"><button class="linkbtn" id="other">Use a different card or bank account</button></p>`
    : `<p class="muted" style="margin:4px 0 14px">${data.billing?.cards === false ? 'Payment is by bank account, with no fee. Your bank is saved for autopay, so future months pay automatically.' : 'Bank transfer is preferred, and card works too. Whatever you pay with is saved for autopay, so future months pay automatically.'}</p>${feeLine(inv.amount_due)}
      <div id="pe"><div class="skel" style="height:180px"></div></div><div class="err" id="perr"></div>
      <div class="act"><button class="btn ghost" id="cx">Cancel</button><button class="btn" id="go" disabled>Pay ${money(inv.amount_due)}</button></div>
      <p class="hint" style="margin-top:12px;text-align:center">Payments are processed securely by Stripe.</p>`}`, async (bg) => {
    $('#cx', bg).onclick = () => bg.remove();
    if (saved) {
      $('#other', bg).onclick = () => { bg.remove(); data.billing.autopay = null; paySheet(inv); data.billing.autopay = saved; };
      $('#paynow', bg).onclick = async () => {
        const btn = $('#paynow', bg); btn.disabled = true; btn.textContent = 'Paying…'; $('#perr', bg).textContent = '';
        try { const d = await api('pay_saved', { invoice_id: inv.id }); bg.remove(); done(d); }
        catch (e) { $('#perr', bg).textContent = e.message; btn.disabled = false; btn.textContent = `Pay ${money(inv.amount_due)}`; }
      };
      return;
    }
    try {
      const [st, r] = await Promise.all([loadStripe(), api('setup_start')]);
      const elements = st.elements({ clientSecret: r.client_secret, appearance: APPEARANCE, fonts: FONTS });
      const pe = elements.create('payment', { layout: 'tabs', paymentMethodOrder: ['us_bank_account', 'card'] }); $('#pe', bg).innerHTML = ''; pe.mount($('#pe', bg));
      pe.on('ready', () => { $('#go', bg).disabled = false; });
      $('#go', bg).onclick = async () => {
        const btn = $('#go', bg); btn.disabled = true; btn.textContent = 'Paying…'; $('#perr', bg).textContent = '';
        const { error, setupIntent } = await st.confirmSetup({ elements, redirect: 'if_required', confirmParams: { return_url: HOME + '#account' } });
        if (error) { $('#perr', bg).textContent = error.message; btn.disabled = false; btn.textContent = `Pay ${money(inv.amount_due)}`; return; }
        try {
          await api('setup_done', { setup_intent: setupIntent.id });
          const d = await api('pay_saved', { invoice_id: inv.id }); bg.remove(); done(d);
        } catch (e2) { $('#perr', bg).textContent = e2.message; btn.disabled = false; btn.textContent = `Pay ${money(inv.amount_due)}`; }
      };
    } catch (e) { $('#pe', bg).innerHTML = ''; $('#perr', bg).innerHTML = `${esc(e.message)}${inv.pay_url ? ` <a href="${esc(inv.pay_url)}" target="_blank" rel="noopener">Pay on Stripe instead</a>` : ''}`; }
  });
}
async function methodSheet() {
  if (viewOnly()) return;
  sheet(`<h2>Payment method</h2><p class="muted" style="margin:4px 0 14px">${data.billing?.cards === false ? 'This bank account is used for autopay each month.' : 'This card or bank account is used for autopay each month.'}</p>${data.billing?.card_fee ? '<p class="hint" style="margin:0 0 12px">Credit cards add a processing fee of 2.9% + 30¢ to each payment. Bank accounts and debit cards have no fee.</p>' : ''}
    <div id="pe"><div class="skel" style="height:180px"></div></div><div class="err" id="perr"></div>
    <div class="act"><button class="btn ghost" id="cx">Cancel</button><button class="btn" id="go" disabled>Save</button></div>`, async (bg) => {
    $('#cx', bg).onclick = () => bg.remove();
    try {
      const [st, r] = await Promise.all([loadStripe(), api('setup_start')]);
      const elements = st.elements({ clientSecret: r.client_secret, appearance: APPEARANCE, fonts: FONTS });
      const pe = elements.create('payment', { layout: 'tabs', paymentMethodOrder: ['us_bank_account', 'card'] }); $('#pe', bg).innerHTML = ''; pe.mount($('#pe', bg));
      pe.on('ready', () => { $('#go', bg).disabled = false; });
      $('#go', bg).onclick = async () => {
        const btn = $('#go', bg); btn.disabled = true; btn.textContent = 'Saving…'; $('#perr', bg).textContent = '';
        const { error, setupIntent } = await st.confirmSetup({ elements, redirect: 'if_required', confirmParams: { return_url: HOME + '#account' } });
        if (error) { $('#perr', bg).textContent = error.message; btn.disabled = false; btn.textContent = 'Save'; return; }
        try { const d = await api('setup_done', { setup_intent: setupIntent.id }); bg.remove(); toast(d.message); load(); }
        catch (e2) { $('#perr', bg).textContent = e2.message; btn.disabled = false; btn.textContent = 'Save'; }
      };
    } catch (e) { $('#pe', bg).innerHTML = ''; $('#perr', bg).textContent = e.message; }
  });
}

/* ---------- account ---------- */
function account() {
  const v = $('#v'), p = data.plan, a = data.agreement, bl = data.billing;
  const includes = !p ? [] : [
    p.shoot_hours ? `${p.shoot_hours}-hour monthly shoot` : null,
    p.videos_included ? `${p.videos_included} short-form videos` : p.package === 'Full' ? 'Videos scoped to your monthly plan' : null,
    p.photos_included ? `${p.photos_included} edited photos` : p.package === 'Full' ? 'Full photo library' : null,
    p.package === 'Starter' ? 'Captions and suggested post dates, delivered ready to post' : null,
    ['Standard', 'Full'].includes(p.package) ? 'Monthly content calendar and planning call' : null,
    ['Standard', 'Full'].includes(p.package) ? 'Scheduled and published to Instagram and Facebook' : null,
    p.package === 'Full' ? 'Quarterly campaign planning, ad management and a monthly performance review' : null,
  ].filter(Boolean);
  v.innerHTML = `<div class="hello"><h1>Account</h1><p>Your plan, agreement and billing.</p></div>
  <div class="grid g2">
    <div class="grid" style="align-content:start">
      <div class="card"><h2>Your plan${p?.is_test ? '<span class="pill test">Test</span>' : ''}</h2>
        ${p ? `<div class="row" style="align-items:baseline;margin-bottom:12px"><span style="font-size:28px;font-weight:800">${esc(p.package)}</span><span class="muted">${money(p.monthly_price)}/month</span></div>
        <ul class="inc">${includes.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
        <button class="btn ghost sm" style="margin-top:14px" id="chg">Change my plan</button>` : `<p class="empty">We're setting up your plan. Check back soon.</p>`}</div>
      <div class="card"><h2>Agreement</h2>${a ? `<dl class="kv">
        <dt>Started</dt><dd>${fmtLong(a.start_date)}</dd>
        ${a.min_months > 1 ? `<dt>Minimum term</dt><dd>${a.min_months} months, through ${fmtLong(a.min_end)}</dd>
        <dt>After that</dt><dd>Month to month. Either of us can end it with 30 days' written notice.</dd>` : `<dt>Term</dt><dd>Month to month. Either of us can end it with 30 days' written notice.</dd>`}
        ${a.status !== 'Active' ? `<dt>Status</dt><dd>${esc(a.status)}${a.end_date ? ' · ends ' + fmtLong(a.end_date) : ''}</dd>` : ''}</dl>
        <p class="hint" style="margin-top:12px">${a.min_months <= 1 ? '' : (a.in_minimum ? `You're in your first ${a.min_months} months. ` : `You're past the minimum term. `) + 'Paused months still count toward the minimum. '}You own every file we make for you.</p>` : `<p class="empty">Your agreement details will show here once we start.</p>`}</div>
    </div>
    <div class="grid" style="align-content:start">
      <div class="card"><h2>Billing${bl?.set_up && bl.test ? '<span class="pill test">Test mode</span>' : ''}</h2>${p ? `<dl class="kv"><dt>Monthly</dt><dd>${money(bl?.next_amount ?? p.monthly_price)}</dd>${(bl?.set_up ? bl.next_bill : p.next_bill) ? `<dt>Next bill</dt><dd>${fmtLong(bl?.set_up ? bl.next_bill : p.next_bill)}</dd>` : ''}</dl>
        ${bl?.upcoming?.length ? `<div style="margin-top:12px;padding:10px 12px;background:var(--tint);border-radius:10px;font-size:14.5px"><span class="mono muted">Added to your next bill</span>${bl.upcoming.map((u) => `<div style="display:flex;gap:8px;margin-top:4px"><span style="flex:1">${esc(u.description)}</span><b>${money(u.amount)}</b></div>`).join('')}</div>` : ''}
        ${bl?.set_up && bl.invoices?.length ? `<div class="list" style="margin-top:12px">${bl.invoices.map((i) => `<div class="li"><div class="t"><b>${money(i.total)}${i.period ? ` · ${monthName(i.period)}` : ''}</b><span>${i.number ? esc(i.number) + ' · ' : ''}${i.status === 'paid' ? 'Paid' : i.status === 'open' ? (i.due ? 'Due ' + fmtDate(i.due) : 'Due') : esc(i.status)}</span></div>
          ${i.pay_url ? `<button class="btn sm" data-pay="${i.id}">Pay</button>` : `<a class="lk" href="${esc(i.view_url)}" target="_blank" rel="noopener">Receipt</a>`}</div>`).join('')}</div>` : ''}
        ${bl?.set_up ? `<p class="hint" style="margin-top:12px">${bl.autopay ? `<b>Autopay is on</b> with your ${esc(bl.autopay)}. We charge it automatically each month and the receipt shows up here.` : `Pay your first invoice by card or bank transfer. Whatever you use is saved, and every month after that pays automatically.`}</p>
          <button class="btn ghost sm" style="margin-top:10px" id="pm">${bl.autopay ? 'Change payment method' : 'Add a payment method'}</button>` : `<p class="hint" style="margin-top:14px">Invoices and online payment will show up here once billing starts.</p>`}
        ${bl?.error ? `<p class="hint">We couldn't load your invoices just now. Try again in a minute.</p>` : ''}
        <p class="hint" style="margin-top:12px">Ad spend isn't billed by us. If we run ads for you, Meta bills you directly.</p>` : `<p class="empty">Nothing to show yet.</p>`}</div>
      <div class="card"><h2>Signed in</h2><p style="margin:0 0 14px">${esc(data.viewer.email)}</p>
        <div class="row"><button class="btn ghost sm" id="out">Sign out</button><a class="btn ghost sm" href="mailto:${data.contact.email}">Email us</a></div></div>
    </div></div>`;
  $('#chg') && ($('#chg').onclick = () => requestSheet('Change'));
  $('#pm') && ($('#pm').onclick = () => methodSheet());
  bindPay(v);
  $('#out').onclick = async () => { clearCache(); await sb.auth.signOut(); sessionStorage.removeItem('sg-as'); location.href = HOME; };
}

/* ---------- boot ---------- */
// The last dashboard is kept on this device, so the portal opens instantly with it while fresh data loads.
const cacheKey = () => `sg-cache:${session?.user?.email || ''}:${AS || ''}`;
const clearCache = () => { try { Object.keys(localStorage).filter((k) => k.startsWith('sg-cache:')).forEach((k) => localStorage.removeItem(k)); } catch {} };
async function load(render = true) {
  data = await api('dashboard');
  document.title = `${data.company.name} · Storygrain`;
  try { localStorage.setItem(cacheKey(), JSON.stringify({ at: Date.now(), data })); } catch {}
  if (render) shell();
}
async function boot() {
  const hashErr = new URLSearchParams(location.hash.slice(1)).get('error_description');
  const { data: s } = await sb.auth.getSession();
  session = s.session;
  sb.auth.onAuthStateChange((_e, ns) => { session = ns; });
  if (!session) return renderLogin(hashErr ? 'That link expired or was already used. Send yourself a new one.' : '');
  const [t, arg] = parseHash(location.hash);
  tab = okTab(t) ? t : 'home';
  routeArg = okTab(t) ? arg : '';
  if (!okTab(t)) history.replaceState(null, '', location.pathname + location.search + '#home');
  let cached = null;
  try { const c = JSON.parse(localStorage.getItem(cacheKey()) || 'null'); if (c && Date.now() - c.at < 7 * 864e5) cached = c.data; } catch {}
  if (cached) { data = cached; document.title = `${data.company.name} · Storygrain`; shell(); }
  else app.innerHTML = `<div class="wrap"><div class="skel"></div></div>`;
  try {
    if (!cached) await load();
    else {
      // Swap in the fresh data quietly. Redraw the page only if nothing is open, so a sheet or preview isn't yanked away.
      await load(false);
      if (!document.querySelector('.sheet-bg, .viewer, .scrim')) { const y = window.scrollY; shell(); window.scrollTo(0, y); }
    }
  }
  catch (e) {
    if (e.message === 'signed out') return;
    if (cached && !/access|sign in/i.test(e.message)) return toast("Couldn't refresh. Showing what you saw last.");
    app.innerHTML = `<div class="login"><div class="box"><a class="logo" href="${HOME}">${LOGO}</a><h1>Hmm.</h1><p>${esc(e.message)}</p><button class="btn ghost" style="margin-top:16px" id="so">Sign out</button></div></div>`;
    $('#so').onclick = async () => { clearCache(); await sb.auth.signOut(); sessionStorage.removeItem('sg-as'); location.href = HOME; };
  }
}
boot();
