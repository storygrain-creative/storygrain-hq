import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://trbophwlffilglnqtgua.supabase.co';
const SUPABASE_KEY = 'sb_publishable_BeLgodyWrh4aXjo_xsCxeQ_nqPe-ZzO'; // publishable: safe in the browser, data is locked by row level security
const TEAM_EMAIL = 'hello@storygrain.co';
// Read before Supabase clears it from the address bar.
const LINK_TYPE = new URLSearchParams(location.hash.slice(1)).get('type') || new URLSearchParams(location.search).get('type');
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
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const STAGES = ['Lead','First Meeting','Demo / Proposal','Verbal Yes','Signed','Active Client','Lost'];
// Outreach (emailed, no reply yet) is a quiet stone, shown only as a company tag, never a deal stage. Then cool to warm to green as a deal gets closer; forest for clients. No gold or bronze.
const STAGE_COLOR = { 'Outreach': '#B3AC9F', 'Lead': '#8A9AA6', 'First Meeting': '#5E7F96', 'Demo / Proposal': '#86739A', 'Verbal Yes': '#B46F78', 'Signed': '#6F9468', 'Active Client': '#2D3A33', 'Lost': '#A39C93' };
const stagePill = (s) => s ? `<span class="spill" style="--sc:${STAGE_COLOR[s] || '#8A9AA6'}">${esc(s)}</span>` : '';
function stageTrack(stage) {
  if (!stage) return '';
  if (stage === 'Lost') return `<div class="track lost">${stagePill('Lost')}<span class="muted">This deal is closed. Change the stage below to reopen it.</span></div>`;
  const steps = STAGES.filter(x => x !== 'Lost'), cur = steps.indexOf(stage);
  return `<div class="track" style="--sc:${STAGE_COLOR[stage]}"><div class="trh"><b>${esc(stage)}</b><span class="mono muted">Stage ${cur + 1} of ${steps.length}</span></div>
    <div class="bar">${steps.map((x, i) => `<i class="${i <= cur ? 'on' : ''}" title="${esc(x)}"></i>`).join('')}</div></div>`;
}
const MEMBER = { 'hello@storygrain.co': 'Austin', 'etwendt@gmail.com': 'Eric' };
const me = () => MEMBER[session?.user?.email] || session?.user?.email || '';
const LOST_REASONS = ['No response', 'Timing', 'Budget', 'Went with someone else', 'Doing it in-house', 'Not a fit', 'Closed or moved', 'Other'];
// Moving a deal to Lost asks why. Resolves to the patch to save, or null if they backed out.
function askLost(name) {
  return new Promise((resolve) => {
    let done = false;
    modal(`<h2>Why was ${esc(name)} lost?</h2><p class="muted" style="margin:-6px 0 10px">Feeds the Reports page, so you can see what's actually costing you deals.</p>
      <form id="lf"><div class="pickr" id="lr">${LOST_REASONS.map(r => `<button type="button" class="chipl" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      <label>Anything to remember? (optional)</label><input class="input" id="ln" placeholder="Signed with an agency in Lincoln">
      <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn" id="go" disabled>Mark as Lost</button></div></form>`, (s) => {
      let pick = '';
      const finish = (v) => { if (done) return; done = true; s.remove(); resolve(v); };
      $$('[data-r]', s).forEach(b => b.onclick = () => { pick = b.dataset.r; $$('[data-r]', s).forEach(x => x.classList.toggle('on', x === b)); $('#go', s).disabled = false; });
      $('#cx', s).onclick = () => finish(null);
      $('#lf', s).onsubmit = (e) => { e.preventDefault(); if (pick) finish({ stage: 'Lost', lost_reason: pick, lost_note: $('#ln', s).value.trim() || null, lost_at: new Date().toISOString() }); };
      new MutationObserver(() => { if (!s.isConnected) finish(null); }).observe(document.body, { childList: true });
    });
  });
}
const PACKAGES = ['Starter','Standard','Full','Website project','Undecided'];
const PACKAGE_PRICE = { Starter: 2000, Standard: 3500, Full: 6000 };
// Website projects are a one-time fee; the content packages are monthly.
const isOneTime = (x) => x.package === 'Website project';
// Test clients stay on the board but never count toward dollar totals.
const valOf = (x) => x.is_test ? 0 : Number(x.value || PACKAGE_PRICE[x.package] || 0);
function sumLabel(list) {
  const mo = list.filter(x => !isOneTime(x)).reduce((t, x) => t + valOf(x), 0);
  const once = list.filter(isOneTime).reduce((t, x) => t + valOf(x), 0);
  return [mo ? money(mo) + '/mo' : '', once ? money(once) + ' one-time' : ''].filter(Boolean).join(' + ');
}
const SOURCES = ['Website contact form','Content Check','Cold outreach','Referral','Personal connection'];
const OWNERS = ['Eric','Austin'];

const MARK = `<svg viewBox="0 0 232.42 460" aria-hidden="true"><path fill="currentColor" transform="translate(-33.213,-14.812) scale(0.96216)" d="M68.576,261.172C61.111,268.260 65.241,339.837 116.769,374.726C162.169,405.465 186.120,404.395 229.743,462.306C256.833,407.864 221.798,348.760 164.206,317.936C137.459,303.622 113.824,290.711 68.576,261.172ZM80.337,149.884C63.739,236.819 144.836,274.809 159.068,283.302C195.333,304.945 203.330,307.549 237.235,349.430C257.868,304.022 236.383,242.703 178.347,208.503C151.943,192.944 132.535,183.903 80.337,149.884ZM146.998,46.574C127.227,69.474 131.690,119.294 143.882,139.612C167.914,179.664 190.372,173.255 236.967,231.032C248.031,217.300 245.006,178.319 233.134,153.162C212.217,108.838 172.708,106.866 146.998,46.574Z"/></svg>`;

const ICON = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
  deals: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="11" rx="1"/><rect x="17" y="4" width="4" height="7" rx="1"/>',
  companies: '<path d="M4 21V5l8-2v18M12 8h8v13M8 8v.01M8 12v.01M8 16v.01M16 12v.01M16 16v.01"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.9.7 3.1 2.5 3.5 5.2"/>',
  outreach: '<path d="M3 11 21 3l-8 18-2-8z"/>',
  tasks: '<path d="M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h11"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  delivery: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M7 6l2-3M12 6l2-3M17 6l2-3"/>',
  reports: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  mileage: '<path d="M3 17v-4.5l2-5.1A2 2 0 0 1 6.9 6h10.2a2 2 0 0 1 1.9 1.4l2 5.1V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 12.5h18M6 18v2M18 18v2M7 15h.01M17 15h.01"/>',
  schedule: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  talk: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/><path d="M9.5 10.5h7M9.5 13.5h4.5"/>'
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = (n) => n == null ? '' : '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
const fmtDate = (d) => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
const fmtDateLong = (d) => d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const firstName = (n) => /\sTeam$/i.test((n || '').trim()) ? (n || '').trim().replace(/\sTeam$/i, ' team') : (n || '').replace(/^Dr\.\s+/, '').split(/[\s(]/)[0];
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2400); }
// Outreach blackout days: no sends from Dec 23 through Jan 3, or on Memorial Day, July 4 or Labor Day.
// Waits are counted in open business days, so a follow-up due in the break keeps its spacing after it.
function isBlackout(ymd) {
  const [y, m, d] = ymd.split('-').map(Number), md = m * 100 + d;
  if (md >= 1223 || md <= 103) return true;
  if (m === 7 && d === 4) return true;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (m === 5 && dow === 1 && d + 7 > 31) return true; // last Monday in May
  if (m === 9 && dow === 1 && d <= 7) return true; // first Monday in September
  return false;
}
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function addBusinessDays(date, n, skipBlackout = false) {
  const d = new Date(date);
  let added = 0;
  while (added < n) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6 && !(skipBlackout && isBlackout(ymdOf(d)))) added++; }
  return d;
}
// Moves an outreach send off a weekend or blackout day to the next open weekday at 9 AM.
function openSendDay(at) {
  const d = new Date(at); let moved = false;
  while (d.getDay() === 0 || d.getDay() === 6 || isBlackout(ymdOf(d))) { d.setDate(d.getDate() + 1); moved = true; }
  if (moved) d.setHours(9, 0, 0, 0);
  return d;
}
function md(src) {
  // tiny markdown: headings, bold, links, lists, paragraphs
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[(.+?)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const out = []; let list = null;
  for (const line of String(src || '').split('\n')) {
    const h = line.match(/^#{1,3}\s+(.*)/), ul = line.match(/^\s*[-*]\s+(.*)/), ol = line.match(/^\s*\d+\.\s+(.*)/);
    if ((ul && list !== 'ul') || (ol && list !== 'ol') || (!ul && !ol && list)) { if (list) out.push(`</${list}>`); list = null; }
    if (h) out.push(`<h3>${inline(h[1])}</h3>`);
    else if (ul) { if (!list) { out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(ul[1])}</li>`); }
    else if (ol) { if (!list) { out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(ol[1])}</li>`); }
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push(`</${list}>`);
  return out.join('');
}
async function q(promise) {
  const { data, error } = await promise;
  if (error) { console.error(error); toast('Something went wrong: ' + error.message); throw error; }
  return data;
}

/* ---------- data cache ---------- */
const db = {
  async companies() { return q(sb.from('companies').select('*').order('name')); },
  async people() { return q(sb.from('people').select('*, companies(id,name)').order('name')); },
  async deals() {
    const [d, tests] = await Promise.all([q(sb.from('deals').select('*, companies(id,name), deal_people(person_id, people(id,name))').order('updated_at', { ascending: false })), q(sb.from('client_plans').select('company_id').eq('is_test', true))]);
    const t = new Set((tests || []).map(x => x.company_id));
    return d.map(x => (t.has(x.company_id) ? { ...x, is_test: true } : x));
  },
  async tasks() { return q(sb.from('tasks').select('*, deals(id,name), companies(id,name), people(id,name)').order('due', { nullsFirst: false })); },
  async sequences() { return q(sb.from('sequences').select('*, sequence_steps(*)').order('name')); },
  async enrollments() { return q(sb.from('enrollments').select('*, people(id,name,email,personal_opener,companies(id,name)), sequences(id,name,sender)')); },
};

/* ---------- outreach engine (preview only until Gmail is connected) ---------- */
function stepsOf(seq) { return [...(seq?.sequence_steps || [])].sort((a, b) => a.position - b.position); }
function nextSend(enr, seq) {
  if (enr.status !== 'active') return null;
  const steps = stepsOf(seq);
  const next = steps[enr.steps_sent];
  if (!next) return null;
  if (!enr.last_sent_at) return { step: next, at: openSendDay(Math.max(Date.now(), new Date(enr.enrolled_at).getTime() + 10 * 60000)) }; // first email waits 10 min
  return { step: next, at: openSendDay(addBusinessDays(enr.last_sent_at, next.wait_business_days, true)) };
}
function fill(tpl, person, enr) {
  const note = (enr && enr.personal_note) || person.personal_opener || '';
  return String(tpl)
    .replaceAll('{{first_name}}', firstName(person.name))
    .replaceAll('{{company}}', person.companies?.name || 'your business')
    .replaceAll('{{personal_note}}', note)
    .replaceAll('{{unsubscribe_url}}', 'https://hq.storygrain.co/unsubscribe')
    .replace(/\n{3,}/g, '\n\n');
}
const plain = (s) => String(s).replace(/\[(.+?)\]\((.+?)\)/g, '$1');

/* ---------- auth ---------- */
let session = null;
async function boot() {
  // Arriving from an invite, reset or sign-in link: ask for a password right away.
  const linkType = LINK_TYPE;
  const { data } = await sb.auth.getSession();
  session = data.session;
  sb.auth.onAuthStateChange((_e, s) => { const had = !!session; session = s; if (!!s !== had) route(); });
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && session) { e.preventDefault(); openSearch(); } });
  route();
  if (session && ['invite', 'recovery', 'magiclink', 'signup'].includes(linkType)) setTimeout(() => setPassword(linkType === 'magiclink' ? 'You signed in with a link.' : 'Welcome to HQ.'), 400);
}

function renderLogin(msg = '') {
  $('#app').innerHTML = `
  <div class="login"><form class="box" id="lf">
    <div class="lbrand"><svg class="bm" aria-hidden="true"><use href="#sg-mark"></use></svg><svg class="bw" role="img" aria-label="StoryGrain"><use href="#sg-word"></use></svg></div>
    <h1>HQ</h1>
    <p>Sign in with your HQ login.</p>
    <input type="email" id="le" value="${esc((() => { try { return localStorage.getItem('hqEmail') || ''; } catch { return ''; } })())}" placeholder="Email" aria-label="Email" required autocomplete="username">
    <input type="password" id="lp" placeholder="HQ password" aria-label="Password" autocomplete="current-password" style="margin-top:10px">
    <button class="btn" type="submit">Sign in</button>
    <p style="margin:16px 0 0;font-size:13px"><button type="button" class="link" id="ll" style="color:var(--sage)">No password yet? Email me a sign-in link</button></p>
    <p class="mono" id="lm" style="margin-top:12px;color:var(--sage)">${esc(msg)}</p>
  </form></div>`;
  const email = () => $('#le').value.trim().toLowerCase();
  $('#lp').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#lf').requestSubmit(); } };
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    if (!MEMBER[email()]) { $('#lm').textContent = 'That email isn\'t on the HQ team.'; return; }
    try { localStorage.setItem('hqEmail', email()); } catch {}
    $('#lm').textContent = 'Signing in…';
    const { error } = await sb.auth.signInWithPassword({ email: email(), password: $('#lp').value });
    $('#lm').textContent = error ? 'That password didn\'t work.' : '';
  };
  $('#ll').onclick = async () => {
    if (!MEMBER[email()]) { $('#lm').textContent = 'That email isn\'t on the HQ team.'; return; }
    $('#lm').textContent = 'Sending…';
    const { error } = await sb.auth.signInWithOtp({ email: email(), options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } });
    $('#lm').textContent = error ? error.message : 'Check ' + email() + ' for the link.';
  };
}
function setPassword(lead = '') {
  modal(`<h2>Set your HQ password</h2><p class="muted" style="margin:0 0 6px">${lead ? esc(lead) + ' Set a password so you can sign in anywhere. ' : ''}For ${esc(session?.user?.email || '')}. Use it to sign in on your phone after adding HQ to the home screen.</p>
    <form id="pwf"><label>New password</label><input class="input" type="password" id="pw1" minlength="10" required autocomplete="new-password">
    <label>Type it again</label><input class="input" type="password" id="pw2" minlength="10" required autocomplete="new-password">
    <div class="act"><button type="button" class="btn ghost" id="cx">${lead ? 'Later' : 'Cancel'}</button><button class="btn">Save password</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#pwf', s).onsubmit = async (e) => { e.preventDefault();
      if ($('#pw1', s).value !== $('#pw2', s).value) return toast('Those don\'t match');
      const { error } = await sb.auth.updateUser({ password: $('#pw1', s).value });
      if (error) return toast(error.message);
      s.remove(); toast('Password saved'); };
  });
}

/* ---------- shell ---------- */
const NAV = [['home','Home','#/'],['deals','Deals','#/deals'],['companies','Companies','#/companies'],['people','People','#/people'],['outreach','Outreach','#/outreach'],['delivery','Delivery','#/delivery'],['schedule','Schedule','#/schedule'],['mileage','Mileage','#/mileage'],['tasks','Tasks','#/tasks'],['reports','Reports','#/reports'],['talk','Talking points','#/talking-points']];
const TABS = [['home','Home','#/'],['deals','Deals','#/deals'],['companies','Companies','#/companies'],['people','People','#/people'],['outreach','Outreach','#/outreach']];
function setTitle(t) { $$('.top h1, .mtop h1').forEach(h => h.textContent = t); document.title = t + ' · HQ'; }
function shell(active, title, actions = '', onAdd = null) {
  const isDetail = location.hash.split('/').length > 2;
  $('#app').innerHTML = `
  <header class="mtop">
    ${isDetail ? `<button class="back" id="mback" aria-label="Back"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></button>` : `<span style="color:var(--forest);display:flex;width:20px">${MARK}</span>`}
    <h1>${esc(title)}</h1>
    <button class="ib" id="msearch" aria-label="Search">${icon('search')}</button>
    ${onAdd ? `<button class="ib pri" id="madd" aria-label="Add"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>` : ''}
  </header>
  <nav class="tabbar">${TABS.map(([k, l, h]) => `<a href="${h}" class="${k === active || (['tasks','schedule','delivery','mileage','reports','talk'].includes(active) && k === 'home') ? 'on' : ''}">${icon(k)}${l}</a>`).join('')}</nav>
  <div class="shell">
    <aside class="side">
      <div class="brand"><svg class="bm" aria-hidden="true"><use href="#sg-mark"></use></svg><svg class="bw" role="img" aria-label="StoryGrain"><use href="#sg-word"></use></svg><span>HQ</span></div>
      <nav class="nav">${NAV.map(([k, l, h]) => `<a href="${h}" class="${k === active ? 'on' : ''}">${icon(k)}${l}<span class="ct" data-ct="${k}"></span></a>`).join('')}</nav>
      <div class="foot">Signed in as ${esc(me())}<br><button id="spw">Set password</button> · <button id="so">Sign out</button></div>
    </aside>
    <main class="main">
      <div id="sysbar"></div>
      <div class="top"><h1>${esc(title)}</h1><span class="sp"></span>
        <div class="search" id="sbtn">${icon('search').replace('<svg', '<svg width="15" height="15"')}Search<kbd>Ctrl K</kbd></div>${actions}</div>
      <div id="view"><p class="muted">Loading…</p></div>
    </main>
  </div>`;
  $('#so').onclick = () => sb.auth.signOut();
  $('#spw').onclick = () => setPassword();
  $('#sbtn').onclick = openSearch;
  $('#msearch').onclick = openSearch;
  if ($('#mback')) $('#mback').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/' + location.hash.split('/')[1]);
  if (onAdd) $('#madd').onclick = onAdd;
  window.scrollTo(0, 0);
  sysCheck();
  return $('#view');
}

// Red bar when Gmail, Calendar or the nightly backup stops working.
let sysCache = null;
async function sysCheck() {
  if (!sysCache || Date.now() - sysCache.at > 5 * 60e3) {
    const { data } = await sb.from('system_status').select('*');
    sysCache = { at: Date.now(), rows: data || [] };
  }
  const el = $('#sysbar'); if (!el) return;
  const age = (r) => (Date.now() - new Date(r.updated_at)) / 60e3;
  const LIMIT = { gmail: 30, calendar: 30, backup: 36 * 60 };
  const NAME = { gmail: 'Gmail', calendar: 'Google Calendar', backup: 'Nightly backup' };
  const bad = sysCache.rows.filter(r => LIMIT[r.key] && (!r.ok || age(r) > LIMIT[r.key]));
  if (!bad.length) { el.innerHTML = ''; return; }
  const google = bad.some(r => r.key !== 'backup');
  el.innerHTML = `<div class="sysbar"><b>${bad.map(r => NAME[r.key]).join(' and ')} ${bad.length > 1 ? 'aren\'t' : 'isn\'t'} working.</b>
    <span>${google ? 'Outreach, inbox sync, meeting reminders and calendar logging are paused until it\'s reconnected.' : 'Last good backup: ' + fmtDateLong(bad[0].updated_at) + '.'}${bad[0].detail ? ' <span class="mono">(' + esc(String(bad[0].detail).slice(0, 120)) + ')</span>' : ''}</span>
    ${google ? `<a class="btn sm" href="https://trbophwlffilglnqtgua.supabase.co/functions/v1/gmail-connect">Reconnect Google</a>` : ''}</div>`;
}

let teamOk = null;
async function route() {
  if (!session) { teamOk = null; return renderLogin(location.hash.includes('error') ? 'That link expired. Send a new one.' : ''); }
  if (teamOk === null) { const { data } = await sb.from('team_members').select('email').limit(1); teamOk = !!(data && data.length); }
  if (!teamOk) { await sb.auth.signOut(); session = null; teamOk = null; return renderLogin('HQ is for the Storygrain team. Clients sign in at client.storygrain.co.'); }
  const h = location.hash.replace(/^#/, '') || '/';
  const [, a, b, c] = h.split('/');
  try {
    if (!a) return home();
    if (a === 'deals') return b ? openDeal(b) : deals();
    if (a === 'companies') return b ? companyPage(b) : companies();
    if (a === 'people') return b ? personPage(b) : people();
    if (a === 'outreach') return b ? sequencePage(b) : outreach();
    if (a === 'tasks') return tasks();
    if (a === 'schedule') return schedule();
    if (a === 'delivery') return delivery(b === 'all' ? undefined : b, c);
    if (a === 'mileage') return mileage();
    if (a === 'reports') return reports();
    if (a === 'talking-points') return talkingPoints();
    return home();
  } catch (e) { console.error(e); }
}

/* ---------- home ---------- */
async function home() {
  const v = shell('home', `Morning, Storygrain.`.replace('Morning', new Date().getHours() < 12 ? 'Morning' : new Date().getHours() < 17 ? 'Afternoon' : 'Evening'), `<button class="btn" id="qa">+ New</button>`, quickAdd);
  $('#qa').onclick = quickAdd;
  const [d, t, seqs, enr, inbound, owed] = await Promise.all([db.deals(), db.tasks(), db.sequences(), db.enrollments(), q(sb.from('inbox_items').select('*').eq('status', 'new').order('received_at', { ascending: false }).limit(20)), pendingMiles()]);
  if (!v.isConnected) return;
  const open = d.filter(x => !['Lost','Active Client'].includes(x.stage));
  const pipeline = sumLabel(open) || '$0';
  const booked = sumLabel(d.filter(x => x.stage === 'Active Client')) || '$0';
  const active = enr.filter(e => e.status === 'active');
  const replied = enr.filter(e => e.status === 'replied');
  const seqById = Object.fromEntries(seqs.map(s => [s.id, s]));
  const upcoming = active.map(e => ({ e, n: nextSend(e, seqById[e.sequence_id]) })).filter(x => x.n).sort((a, b) => a.n.at - b.n.at);
  const dueTasks = t.filter(x => !x.done).slice(0, 6);
  const byDay = {};
  // Same rule as the sender: at most 50 outreach emails a day, oldest first; the rest roll to the next open weekday.
  const OUTREACH_DAILY_CAP = 50;
  const nextOpen = (d) => { const x = new Date(d); do { x.setDate(x.getDate() + 1); } while (x.getDay() === 0 || x.getDay() === 6 || isBlackout(ymdOf(x))); return x; };
  let spill = null;
  upcoming.forEach(({ n }) => {
    let d = spill && spill > n.at ? spill : new Date(n.at);
    while ((byDay[ymdOf(d)] || 0) >= OUTREACH_DAILY_CAP) { d = nextOpen(d); spill = d; }
    const k = ymdOf(d); byDay[k] = (byDay[k] || 0) + 1;
  });
  v.innerHTML = `
  ${inbound.length ? `<div class="card" style="margin-bottom:16px;border-color:var(--sage)"><h2>New inbound<span class="mono">${inbound.length} to sort</span></h2>
    <div class="rows">${inbound.map(inboundRow).join('')}</div></div>` : ''}
  ${owed.length ? `<div class="card" style="margin-bottom:16px;border-color:var(--sage)"><h2>Log your miles<span class="mono">${owed.length} meeting${owed.length > 1 ? 's' : ''}</span></h2>
    <div class="rows">${owed.map(owedRow).join('')}</div></div>` : ''}
  <div class="grid g5">
    <div class="card stat"><div class="n">${open.length}</div><div class="l mono muted">Open deals</div></div>
    <div class="card stat"><div class="n" style="${pipeline.length > 12 ? 'font-size:22px' : ''}">${pipeline}</div><div class="l mono muted">Open pipeline · not yet active</div></div>
    <div class="card stat"><div class="n" style="${booked.length > 12 ? 'font-size:22px' : ''}">${booked}</div><div class="l mono muted">Active clients</div></div>
    <div class="card stat"><div class="n">${active.length}</div><div class="l mono muted">In outreach now</div></div>
    <div class="card stat"><div class="n">${replied.length}</div><div class="l mono muted">Replied to outreach</div></div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>Moving deals<span class="mono">${open.length}</span></h2>
      <div class="rows">${open.slice(0, 7).map(x => `
        <div style="display:flex;gap:12px;align-items:flex-start;cursor:pointer" data-go="#/deals/${x.id}">
          <div style="flex:1;min-width:0"><b>${esc(x.name)}</b><div class="muted" style="font-size:13px;margin-top:2px">${esc(x.next_step || '')}</div></div>
          ${stagePill(x.stage)}</div>`).join('') || '<div class="empty">No open deals.</div>'}</div>
    </div>
    <div class="grid">
      <div class="card"><h2>Tasks<span class="mono"><a href="#/tasks">All</a></span></h2>
        <div class="rows">${dueTasks.map(taskRow).join('') || '<div class="empty">Nothing due.</div>'}</div></div>
      <div class="card"><h2>Next outreach sends<span class="mono">preview</span></h2>
        <div class="rows">${Object.entries(byDay).slice(0, 5).map(([day, n]) => `<div style="display:flex;justify-content:space-between"><span>${fmtDateLong(day)}</span><span class="pill">${n} email${n > 1 ? 's' : ''}</span></div>`).join('') || '<div class="empty">Nothing scheduled.</div>'}</div>
        <p class="muted" style="font-size:12.5px;margin:10px 0 0">Only sequences switched on actually send. At most ${OUTREACH_DAILY_CAP} a day, spread from 9 to 4.</p></div>
    </div>
  </div>`;
  v.insertAdjacentHTML('afterbegin', `<div class="only-m qgrid">${[['schedule','Schedule'],['delivery','Delivery'],['mileage','Mileage'],['tasks','Tasks'],['reports','Reports'],['talking-points','Talking points','talk']].map(([k, l, ic]) => `<a class="btn ghost" href="#/${k}">${icon(ic || k)} ${l}</a>`).join('')}</div>`);
  v.insertAdjacentHTML('beforeend', `<p class="only-m" style="text-align:center;margin:24px 0 0;font-size:13px"><button class="link" id="hpw">Set password</button> · <button class="link" id="hso">Sign out</button></p>`);
  $('#hpw', v).onclick = () => setPassword(); $('#hso', v).onclick = () => sb.auth.signOut();
  bindGo(v); bindTaskChecks(v); bindInbound(v, home); bindOwed(v, owed, home);
}

const gmailLink = (thread) => `https://mail.google.com/mail/u/?authuser=${TEAM_EMAIL}#all/${thread}`;
const FREEMAIL = /@(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn|me|cox|proton|protonmail)\./i;
function inboundRow(m) {
  const name = m.from_name || m.from_email.split('@')[0];
  return `<div class="inb"><div class="av">${esc(name[0] || '?').toUpperCase()}</div><div style="flex:1;min-width:0">
    <b>${esc(name)}</b> <span class="muted" style="font-size:13px">${esc(m.from_email)} · ${fmtDateLong(m.received_at)}</span>
    <div style="font-weight:600;margin-top:2px">${esc(m.subject || '(no subject)')}</div>
    <div class="muted" style="font-size:13px">${esc(m.snippet || '')}</div>
    <div class="acts"><button class="btn sm" data-lead="${m.id}">Add as lead</button><button class="btn sm ghost" data-ign="${m.id}">Not a lead</button><a class="btn sm ghost" href="${gmailLink(m.gmail_thread_id)}" target="_blank" rel="noopener">Open in Gmail</a></div></div></div>`;
}
function bindInbound(v, reload) {
  $$('[data-ign]', v).forEach(b => b.onclick = async () => { await q(sb.from('inbox_items').update({ status: 'ignored' }).eq('id', b.dataset.ign)); toast('Hidden'); reload(); });
  $$('[data-lead]', v).forEach(b => b.onclick = async () => {
    b.disabled = true;
    const [m] = await q(sb.from('inbox_items').select('*').eq('id', b.dataset.lead));
    const domain = m.from_email.split('@')[1];
    const free = FREEMAIL.test('@' + domain + '.');
    let company = null;
    if (!free) { const [c] = await q(sb.from('companies').select('id,name').eq('domain', domain)); company = c || null; }
    if (!company) {
      const guess = free ? (m.from_name || m.from_email) : domain.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, x => x.toUpperCase());
      [company] = await q(sb.from('companies').insert({ name: guess, domain: free ? null : domain, description: 'Came in by email: ' + (m.subject || '') }).select());
      if (company.domain) sb.functions.invoke('enrich', { body: { id: company.id } });
    }
    const [person] = await q(sb.from('people').insert({ name: m.from_name || m.from_email, email: m.from_email, company_id: company.id }).select());
    const [deal] = await q(sb.from('deals').insert({ name: company.name, company_id: company.id, stage: 'Lead', next_step: 'Reply to their email: ' + (m.subject || ''), last_contacted: m.received_at.slice(0, 10), times_contacted: 0 }).select());
    await q(sb.from('deal_people').insert({ deal_id: deal.id, person_id: person.id }));
    await q(sb.from('emails').insert({ person_id: person.id, company_id: company.id, direction: 'received', subject: m.subject, snippet: m.snippet, gmail_thread_id: m.gmail_thread_id, gmail_message_id: m.gmail_message_id, sent_at: m.received_at, from_email: m.from_email, to_emails: [TEAM_EMAIL], source: 'gmail' }));
    await q(sb.from('inbox_items').update({ status: 'added', person_id: person.id }).eq('id', m.id));
    toast('Added. Rename the company if it\'s off.'); location.hash = '#/deals/' + deal.id;
  });
}

function bindGo(el) { $$('[data-go]', el).forEach(n => n.onclick = (e) => { if (e.target.closest('input,button,a')) return; location.hash = n.dataset.go; }); }
function taskRow(t) {
  const late = t.due && t.due < today() && !t.done;
  const link = t.companies ? `<a href="#/companies/${t.companies.id}">${esc(t.companies.name)}</a>` : t.deals ? `<a href="#/deals/${t.deals.id}">${esc(t.deals.name)}</a>` : t.people ? `<a href="#/people/${t.people.id}">${esc(t.people.name)}</a>` : '<span style="color:var(--error)">No company</span>';
  return `<div style="display:flex;gap:10px;align-items:flex-start">
    <input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''} aria-label="Mark done" style="margin-top:4px;accent-color:var(--forest);width:18px;height:18px;flex:none;cursor:pointer">
    <span data-open-task="${t.id}" style="flex:1;cursor:pointer;${t.done ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(t.title)}
      <span style="display:block;font-size:12.5px" class="muted">${t.due ? `<span style="${late ? 'color:var(--error)' : ''}">${late ? 'Overdue · ' : ''}${fmtDateLong(t.due)}</span>` : ''}${link ? ' · ' + link : ''}${t.assignee ? ' · ' + esc(t.assignee) : ''}</span></span>
    ${t.created_by === 'Client portal' && !t.done ? (/^Add-on request/.test(t.title) ? `<button type="button" class="btn sm" data-reply-task="${t.id}">Review</button>` : /^Client /.test(t.title) ? `<button type="button" class="btn sm" data-reply-task="${t.id}">Reply</button>` : /^Changes requested/.test(t.title) ? `<button type="button" class="btn sm" data-reply-task="${t.id}">Open</button>` : '') : ''}</div>`;
}
// "Show all" / "Show less" for any collapsed list.
function toggleMore(btn, items, label) {
  let open = false;
  btn.onclick = () => { open = !open; items().forEach(x => x.classList.toggle('hide', !open)); btn.textContent = open ? 'Show less' : label; };
}
function bindTaskChecks(el) {
  $$('.tkmore', el).forEach(b => { const extra = $$('.tkx', b.parentElement); toggleMore(b, () => extra, b.textContent); });
  $$('[data-task]', el).forEach(c => c.onchange = async () => { await q(sb.from('tasks').update({ done: c.checked }).eq('id', c.dataset.task)); toast(c.checked ? 'Task done' : 'Task reopened'); route(); });
  $$('[data-open-task]', el).forEach(sp => sp.onclick = (e) => { if (e.target.closest('a,button')) return; taskModal(sp.dataset.openTask); });
  $$('[data-reply-task]', el).forEach(b => b.onclick = async (e) => { e.preventDefault(); e.stopPropagation();
    const [r] = await q(sb.from('client_requests').select('*').eq('task_id', b.dataset.replyTask));
    if (!r) return toast('That request was removed'); replyRequest(r, route); });
}
// Open a task: edit it, jump to its company, reply if it came from the portal. Only the checkbox marks it done.
async function taskModal(id) {
  const [t] = await q(sb.from('tasks').select('*, companies(id,name), deals(id,name), people(id,name)').eq('id', id));
  if (!t) return toast('That task was removed');
  const [req] = t.created_by === 'Client portal' ? await q(sb.from('client_requests').select('*').eq('task_id', id)) : [];
  const where = t.companies ? `<a class="link" href="#/companies/${t.companies.id}">${esc(t.companies.name)}</a>` : t.deals ? `<a class="link" href="#/deals/${t.deals.id}">${esc(t.deals.name)}</a>` : t.people ? `<a class="link" href="#/people/${t.people.id}">${esc(t.people.name)}</a>` : '';
  modal(`<h2>Task</h2><form id="tkf"><label>What</label><textarea id="tk-t" style="min-height:70px" required>${esc(t.title)}</textarea>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label>Due</label><input class="input" type="date" id="tk-d" value="${t.due || ''}"></div>
    <div><label>Who</label>${selectHtml('tk-a', ['Eric', 'Austin', 'Both'], t.assignee || '')}</div></div>
    <p class="muted" style="font-size:13px;margin:12px 0 0">${where ? 'For ' + where + ' · ' : ''}Added ${fmtDateLong(t.created_at.slice(0, 10))}${t.created_by ? ' by ' + esc(t.created_by) : ''}${t.done ? ' · Done' : ''}</p>
    ${req ? `<div class="note" style="margin-top:10px"><b>${esc(req.subject)}</b>${req.body ? `<div style="white-space:pre-wrap">${esc(req.body)}</div>` : ''}${req.reply ? `<div class="muted" style="margin-top:6px">Our reply: ${esc(req.reply)}</div>` : ''}</div>` : ''}
    <div class="act"><button type="button" class="btn danger sm" id="tk-del" style="margin-right:auto">Delete</button>
      ${req && req.status === 'Open' ? '<button type="button" class="btn ghost" id="tk-rep">Reply</button>' : ''}
      <button type="button" class="btn ghost" id="tk-done">${t.done ? 'Reopen' : 'Mark done'}</button><button class="btn">Save</button></div></form>`, (s) => {
    $('#tk-del', s).onclick = async () => { if (!confirmBox('Delete this task?')) return; await q(sb.from('tasks').delete().eq('id', id)); s.remove(); toast('Task deleted'); route(); };
    $('#tk-done', s).onclick = async () => { await q(sb.from('tasks').update({ done: !t.done }).eq('id', id)); s.remove(); toast(t.done ? 'Task reopened' : 'Task done'); route(); };
    if ($('#tk-rep', s)) $('#tk-rep', s).onclick = () => { s.remove(); replyRequest(req, route); };
    $('#tkf', s).onsubmit = async (e) => { e.preventDefault(); await q(sb.from('tasks').update({ title: $('#tk-t', s).value.trim(), due: $('#tk-d', s).value || null, assignee: $('#tk-a', s).value || null }).eq('id', id)); s.remove(); toast('Saved'); route(); };
  });
}
// Reply to a question or add-on request from the client portal. The reply shows under it in their portal.
const KIND_LABEL = { Revision: 'Changes to a deliverable', Change: 'Plan change', 'Add-on': 'Add-on request', Question: 'Question', Other: 'Other' };
async function openRevision(r, onDone) {
  const [d] = await q(sb.from('deliverables').select('*').eq('id', r.deliverable_id));
  if (!d) return replyRequest(r, onDone, true);
  location.hash = `#/delivery/${d.company_id}/${d.id}`;
}
function replyRequest(r, onDone, noDeliverable, plain) {
  if (r.kind === 'Revision' && r.deliverable_id && !noDeliverable && r.status === 'Open') return openRevision(r, onDone);
  if (r.kind === 'Add-on') return addonRequest(r, onDone);
  if (!plain && r.kind === 'Change' && r.status === 'Open' && /to (Starter|Standard|Full)$/.test(r.subject)) return planChangeRequest(r, onDone);
  modal(`<h2>${esc(r.subject)}</h2><p class="muted" style="font-size:13px">${esc(KIND_LABEL[r.kind] || r.kind)} · from ${esc(r.created_by || 'the client')} · ${fmtDateLong(r.created_at.slice(0, 10))}</p>${r.body ? `<div class="note" style="white-space:pre-wrap">${esc(r.body)}</div>` : ''}
    <form id="rqf"><label>Your reply (they see it under their request in the portal)</label><textarea id="rq-r" style="min-height:110px" required>${esc(r.reply || '')}</textarea>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button>${r.status !== 'Open' ? '<button type="button" class="btn ghost" id="rq-open">Reopen</button>' : ''}<button class="btn">${r.status === 'Open' ? 'Send reply' : 'Save'}</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    if ($('#rq-open', s)) $('#rq-open', s).onclick = async () => { await q(sb.from('client_requests').update({ status: 'Open', done_at: null }).eq('id', r.id)); if (r.task_id) await q(sb.from('tasks').update({ done: false }).eq('id', r.task_id)); s.remove(); onDone?.(); };
    $('#rqf', s).onsubmit = async (e) => { e.preventDefault();
      await q(sb.from('client_requests').update({ reply: $('#rq-r', s).value.trim(), status: 'Done', done_at: r.done_at || new Date().toISOString() }).eq('id', r.id));
      if (r.task_id) await q(sb.from('tasks').update({ done: true }).eq('id', r.task_id));
      s.remove(); toast('Reply sent to their portal'); onDone?.(); };
  });
}

// Plan change requests: one click switches their plan in HQ and Stripe (from their next monthly bill, no partial charges) and replies in their portal.
async function planChangeRequest(r, onDone) {
  const to = r.subject.match(/to (Starter|Standard|Full)$/)[1];
  const [plan] = await q(sb.from('client_plans').select('*').eq('company_id', r.company_id));
  const d = PLAN_DEFAULTS[to], from = plan?.package || 'their current plan';
  const money = (n) => '$' + Number(n || 0).toLocaleString();
  // A smaller package during the minimum term waits until the minimum is over (agreement, section 6): approve now, switch then.
  const rank = (n) => ['Starter', 'Standard', 'Full'].indexOf(n);
  let later = null;
  if (plan?.start_date && (plan.min_months || 3) > 1 && rank(to) < rank(plan.package)) {
    const e = new Date(plan.start_date + 'T12:00:00Z'); e.setUTCMonth(e.getUTCMonth() + (plan.min_months || 3));
    const eff = e.toISOString().slice(0, 10), today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
    if (today < eff) later = eff;
  }
  const laterTxt = later ? fmtDateLong(later) : '';
  modal(`<h2>${esc(r.subject)}</h2><p class="muted" style="font-size:13px">Plan change · from ${esc(r.created_by || 'the client')} · ${fmtDateLong(r.created_at.slice(0, 10))}</p>${r.body ? `<div class="note" style="white-space:pre-wrap">${esc(r.body)}</div>` : ''}
    <dl class="kv" style="margin:14px 0"><dt>Now</dt><dd>${esc(from)}${plan ? ` · ${money(plan.monthly_price)}/month` : ''}</dd><dt>New</dt><dd><b>${esc(to)} · ${money(d.monthly_price)}/month</b></dd>
      <dt>When</dt><dd>${later ? `<b>${laterTxt}</b>, when their minimum term ends. Moving to a smaller package waits until then. You'll get a task that day to make the switch.` : 'Their next monthly bill. No partial charges.'}</dd>${plan?.stripe_subscription_id ? '' : '<dt>Billing</dt><dd class="muted">Not started yet, so only HQ changes. Their first invoice will use the new price.</dd>'}</dl>
    <form id="pcf"><label>Reply (they see it under their request in the portal)</label><textarea id="pc-r" style="min-height:90px">${later ? `Approved. You'll move to ${esc(to)} (${money(d.monthly_price)}/month) on ${laterTxt}, when your minimum term ends. Until then you stay on ${esc(from)}.` : `You're all set. You're moving to ${esc(to)} (${money(d.monthly_price)}/month) starting with your next monthly bill.`}</textarea>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button type="button" class="btn ghost" id="pc-no">Reply without changing</button><button class="btn">${later ? `Approve for ${esc(laterTxt)}` : 'Approve and switch'}</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#pc-no', s).onclick = () => { s.remove(); replyRequest(r, onDone, true, true); };
    $('#pcf', s).onsubmit = async (e) => { e.preventDefault();
      const btn = $('#pcf button:not([type])', s); btn.disabled = true; btn.textContent = 'Saving…';
      if (later) {
        try {
          await q(sb.from('tasks').insert({ title: `Move this client to ${to} today (approved plan change, their minimum term is over). Edit plan, then say yes to updating Stripe`, due: later, assignee: 'Both', company_id: r.company_id, created_by: me() }));
          await q(sb.from('client_requests').update({ reply: $('#pc-r', s).value.trim(), status: 'Done', done_at: new Date().toISOString() }).eq('id', r.id));
          if (r.task_id) await q(sb.from('tasks').update({ done: true }).eq('id', r.task_id));
          s.remove(); toast(`Approved. There's a task on ${laterTxt} to make the switch.`); onDone?.();
        } catch (err) { btn.disabled = false; btn.textContent = `Approve for ${laterTxt}`; toast(err.message); }
        return;
      }
      try {
        await q(sb.from('client_plans').update({ package: to, monthly_price: d.monthly_price, shoot_hours: d.shoot_hours, videos_included: d.videos_included, photos_included: d.photos_included, updated_at: new Date().toISOString(), updated_by: me() }).eq('company_id', r.company_id));
        await q(sb.from('deals').update({ package: to, value: d.monthly_price }).eq('company_id', r.company_id).in('stage', ['Signed', 'Active Client']));
        let msg = `Switched to ${to}`;
        if (plan?.stripe_subscription_id) { const j = await portalApi({ action: 'billing_manage', as: r.company_id, op: 'sync_price' }); msg = j.message; }
        await q(sb.from('client_requests').update({ reply: $('#pc-r', s).value.trim(), status: 'Done', done_at: new Date().toISOString() }).eq('id', r.id));
        if (r.task_id) await q(sb.from('tasks').update({ done: true }).eq('id', r.task_id));
        s.remove(); toast(msg); onDone?.();
      } catch (err) { btn.disabled = false; btn.textContent = 'Approve and switch'; toast(err.message); }
    };
  });
}

// Add-on requests: one window to accept (add to the board and/or bill, then reply), decline, or cancel later.
const ADDON_PRICE = { 'Extra short-form video edit': 150, 'Long-form video edit (2 to 5 min)': 750, 'Extra on-location shoot time': 200 };
const ADDON_KIND = (n) => /long-form/i.test(n) ? 'Long video' : /short-form|video edit|reel/i.test(n) ? 'Short video' : /photo/i.test(n) ? 'Photo set' : /website/i.test(n) ? 'Website' : /print|logo|brand|design/i.test(n) ? 'Graphic' : 'Other';
async function addonRequest(r, onDone) {
  const [plan] = await q(sb.from('client_plans').select('stripe_customer_id').eq('company_id', r.company_id));
  const canBill = !!plan?.stripe_customer_id;
  const name = r.addon || r.subject;
  const head = `<h2>${esc(r.subject)}</h2><p class="muted" style="font-size:13px">Add-on request${r.addon && r.addon !== r.subject ? ' · ' + esc(r.addon) : ''} · from ${esc(r.created_by || 'the client')} · ${fmtDateLong(r.created_at.slice(0, 10))}</p>${r.body ? `<div class="note" style="white-space:pre-wrap">${esc(r.body)}</div>` : ''}`;
  if (r.status !== 'Open') {
    const what = [r.deliverable_id ? 'added to the board' : null, r.billed_amount ? `billed $${Number(r.billed_amount).toLocaleString()}` : null].filter(Boolean).join(' and ');
    return modal(`${head}<p style="margin:10px 0 0"><span class="pill ${r.status === 'Done' ? '' : 'dark'}">${r.status === 'Done' ? 'Accepted' : esc(r.status)}</span> ${what ? '<span class="muted" style="font-size:13px">' + what + '</span>' : ''}</p>
      ${r.reply ? `<div class="muted" style="font-size:13.5px;margin-top:8px">Our reply: ${esc(r.reply)}</div>` : ''}
      <div class="act">${r.status === 'Done' ? '<button type="button" class="btn danger sm" id="ad-cancel" style="margin-right:auto">Cancel this add-on</button>' : ''}<button type="button" class="btn ghost" id="cx">Close</button></div>`, (s) => {
      $('#cx', s).onclick = () => s.remove();
      if ($('#ad-cancel', s)) $('#ad-cancel', s).onclick = () => { s.remove(); cancelAddon(r, onDone); };
    });
  }
  modal(`${head}
    <form id="adf">
      <label class="chk" style="margin-top:14px!important"><input type="checkbox" id="ad-board" checked> Add to their delivery board (Planned)</label>
      <div id="ad-bd" style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:8px;margin-top:6px"><input class="input" id="ad-t" value="${esc(name)}">${selectHtml('ad-k', KINDS, ADDON_KIND(name), false)}<input class="input" type="date" id="ad-due" title="Due to client"></div>
      ${canBill ? `<label class="chk" style="margin-top:14px!important"><input type="checkbox" id="ad-bill" checked> Bill them</label>
      <div id="ad-bl" style="display:grid;grid-template-columns:1fr 2fr;gap:8px;margin-top:6px"><input class="input" id="ad-amt" type="number" step="0.01" min="1" value="${ADDON_PRICE[r.addon] || ''}" placeholder="Amount ($)">${selectHtml('ad-w', ['On their next monthly invoice', 'Send an invoice now'], 'On their next monthly invoice', false)}</div>`
      : `<p class="muted" style="font-size:13px;margin:12px 0 0">Billing isn't set up for this client yet, so there's nothing to bill.</p>`}
      <label>Reply (they see it under their request)</label><textarea id="ad-r" style="min-height:80px" placeholder="You got it. We'll have it to you by the 20th."></textarea>
      <div class="act"><button type="button" class="btn ghost" id="ad-dec" style="margin-right:auto">Decline</button><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn" id="ad-go">Accept and reply</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#ad-board', s).onchange = (e) => $('#ad-bd', s).classList.toggle('hide', !e.target.checked);
    if ($('#ad-bill', s)) $('#ad-bill', s).onchange = (e) => $('#ad-bl', s).classList.toggle('hide', !e.target.checked);
    $('#ad-dec', s).onclick = async () => {
      const reply = $('#ad-r', s).value.trim(); if (!reply) return toast("Add a short reply so they know why");
      await q(sb.from('client_requests').update({ status: 'Declined', reply, done_at: new Date().toISOString() }).eq('id', r.id));
      if (r.task_id) await q(sb.from('tasks').update({ done: true }).eq('id', r.task_id));
      s.remove(); toast('Declined. They see your reply in their portal.'); onDone?.(); };
    $('#adf', s).onsubmit = async (e) => { e.preventDefault(); const btn = $('#ad-go', s); btn.disabled = true;
      const patch = { status: 'Done', reply: $('#ad-r', s).value.trim() || 'Approved.', done_at: new Date().toISOString() };
      try {
        if ($('#ad-bill', s)?.checked) {
          const amount = Number($('#ad-amt', s).value); if (!(amount > 0)) { btn.disabled = false; return toast('Add an amount to bill'); }
          const j = await portalApi({ action: 'billing_manage', as: r.company_id, op: 'addon', description: $('#ad-t', s).value.trim() || name, amount, when: $('#ad-w', s).value.startsWith('Send') ? 'now' : 'next' });
          Object.assign(patch, { stripe_item_id: j.item_id || null, stripe_invoice_id: j.invoice_id || null, billed_amount: amount });
        }
        if ($('#ad-board', s).checked) {
          const [d] = await q(sb.from('deliverables').insert({ company_id: r.company_id, title: $('#ad-t', s).value.trim() || name, kind: $('#ad-k', s).value, stage: 'Planned', due: $('#ad-due', s).value || null, notes: `Add-on requested by the client${r.body ? ': ' + r.body : '.'}`, client_visible: true, created_by: me(),
            addon_amount: patch.billed_amount || null, addon_invoice_id: patch.stripe_invoice_id || null, addon_item_id: patch.stripe_item_id || null }).select('id'));
          patch.deliverable_id = d?.id || null;
        }
        await q(sb.from('client_requests').update(patch).eq('id', r.id));
        if (r.task_id) await q(sb.from('tasks').update({ done: true }).eq('id', r.task_id));
        s.remove(); toast(['Accepted', patch.deliverable_id ? 'on the board' : null, patch.billed_amount ? 'billed' : null].filter(Boolean).join(', ')); onDone?.();
      } catch (err) { toast(err.message); btn.disabled = false; }
    };
  });
}
// Cancel an accepted add-on: take back the charge if it isn't paid, take it off the board if work hasn't started.
async function cancelAddon(r, onDone) {
  const [d] = r.deliverable_id ? await q(sb.from('deliverables').select('id,stage,title').eq('id', r.deliverable_id)) : [];
  modal(`<h2>Cancel this add-on?</h2><p class="muted" style="font-size:13.5px">${[r.billed_amount ? `The $${Number(r.billed_amount).toLocaleString()} charge comes off their bill (or its invoice is voided) unless it's already paid.` : null, d ? (d.stage === 'Planned' ? `"${esc(d.title)}" comes off their board.` : `"${esc(d.title)}" is already ${esc(d.stage)}, so it stays on the board. Delete it there if you need to.`) : null].filter(Boolean).join(' ')}</p>
    <form id="caf"><label>Note to the client</label><textarea id="ca-n" style="min-height:80px" required placeholder="We don't have room for this one in December. Can we look at January?"></textarea>
    <div class="act"><button type="button" class="btn ghost" id="cx">Keep it</button><button class="btn danger">Cancel add-on</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#caf', s).onsubmit = async (e) => { e.preventDefault(); const btn = $('button.danger', s); btn.disabled = true;
      try {
        if (r.stripe_invoice_id || r.stripe_item_id) await portalApi({ action: 'billing_manage', as: r.company_id, op: 'addon_undo', invoice_id: r.stripe_invoice_id || undefined, item_id: r.stripe_invoice_id ? undefined : r.stripe_item_id });
        if (d && d.stage === 'Planned') await q(sb.from('deliverables').delete().eq('id', d.id));
        await q(sb.from('client_requests').update({ status: 'Canceled', reply: $('#ca-n', s).value.trim(), done_at: new Date().toISOString() }).eq('id', r.id));
        s.remove(); toast('Add-on canceled'); onDone?.();
      } catch (err) { toast(err.message); btn.disabled = false; }
    };
  });
}

/* ---------- deals board ---------- */
async function deals() {
  const v = shell('deals', 'Deals', `<button class="btn" id="nd">+ New deal</button>`, () => dealForm());
  $('#nd').onclick = () => dealForm();
  const d = await db.deals();
  if (!v.isConnected) return;
  const showLost = sessionStorage.getItem('showLost') === '1';
  const stages = showLost ? STAGES : STAGES.filter(s => s !== 'Lost');
  v.innerHTML = `<div class="toolbar"><label class="muted" style="font-size:13px"><input type="checkbox" id="sl" ${showLost ? 'checked' : ''} style="accent-color:var(--forest)"> Show Lost</label>
    <span class="muted only-d" style="font-size:13px">Drag a card to change its stage.</span><span class="muted only-m" style="font-size:13px">Swipe for more stages. Tap a deal to move it.</span></div>
  <div class="board">${stages.map(s => {
    const items = d.filter(x => x.stage === s);
    const sum = sumLabel(items);
    return `<div class="col" data-stage="${esc(s)}"><h3><span><i class="sdot" style="background:${STAGE_COLOR[s]}"></i>${esc(s)}</span><span class="mono">${items.length}${sum ? ' · ' + sum : ''}</span></h3>
      ${items.map((x, i) => `<div class="deal" draggable="true" data-id="${x.id}" style="animation-delay:${i * 40}ms;--sc:${STAGE_COLOR[x.stage]}">
        <b>${esc(x.name)}</b><div class="ns">${esc(x.next_step || '')}</div>
        <div class="meta">${x.is_test ? '<span class="pill">Test</span>' : ''}${x.package && x.package !== 'Undecided' ? `<span class="pill sage">${esc(x.package)}</span>` : ''}${x.value ? `<span class="pill">${money(x.value)}${isOneTime(x) ? ' one-time' : '/mo'}</span>` : ''}
        <span class="mono muted" style="margin-left:auto;font-size:10.5px">${[x.brought_in_by, x.last_contacted && fmtDate(x.last_contacted)].filter(Boolean).map(esc).join(' · ')}</span></div></div>`).join('')}
    </div>`; }).join('')}</div>`;
  $('#sl').onchange = (e) => { sessionStorage.setItem('showLost', e.target.checked ? '1' : '0'); deals(); };
  let dragId = null;
  $$('.deal', v).forEach(c => {
    c.ondragstart = () => { dragId = c.dataset.id; c.classList.add('drag'); };
    c.ondragend = () => c.classList.remove('drag');
    c.onclick = () => { const x = d.find(y => y.id === c.dataset.id); location.hash = x?.company_id ? '#/companies/' + x.company_id : '#/deals/' + c.dataset.id; };
  });
  $$('.col', v).forEach(col => {
    col.ondragover = (e) => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = async (e) => {
      e.preventDefault(); col.classList.remove('over');
      if (!dragId) return;
      let patch = { stage: col.dataset.stage };
      if (patch.stage === 'Lost') { patch = await askLost(d.find(y => y.id === dragId)?.name || 'this deal'); if (!patch) { dragId = null; return deals(); } }
      const card = $(`.deal[data-id="${dragId}"]`, v); col.appendChild(card);
      await q(sb.from('deals').update(patch).eq('id', dragId));
      toast('Moved to ' + col.dataset.stage); dragId = null; deals();
    };
  });
}

function selectHtml(id, opts, val, blank = true) {
  return `<select class="input" id="${id}">${blank ? '<option value="">—</option>' : ''}${opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
}

async function openDeal(id) {
  const [deal] = await q(sb.from('deals').select('id,company_id').eq('id', id));
  if (deal?.company_id) return location.replace('#/companies/' + deal.company_id);
  const v = shell('deals', 'Deal'); v.innerHTML = '<p>This deal isn\'t tied to a company. Every deal needs one.</p>';
}
function logTouch(deal, onDone) {
  modal(`<h2>Log a touch</h2><p class="muted" style="margin-top:-6px">For contact that isn't email (email is logged on its own). Adds a note, counts the touch and sets last contact to today.</p>
    <form id="lt"><label>How</label><div class="seg2" style="flex-wrap:wrap;gap:8px">${['Call','Text','In person','Social DM','Voicemail','Other'].map((k, i) => `<label class="chk" style="font-weight:500"><input type="radio" name="how" value="${k}" ${i === 0 ? 'checked' : ''}> ${k}</label>`).join('')}</div>
    <label>What happened? (optional)</label><textarea class="input" id="lt-b" style="width:100%;min-height:90px" placeholder="Left a voicemail, he'll call back Thursday"></textarea>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Log it</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#lt', s).onsubmit = async (e) => { e.preventDefault();
      const how = $('input[name=how]:checked', s).value;
      await q(sb.from('notes').insert({ company_id: deal.company_id, deal_id: deal.id, title: how, body: $('#lt-b', s).value || `${how}, no details logged.` }));
      await q(sb.from('deals').update({ times_contacted: (deal.times_contacted || 0) + 1, last_contacted: today() }).eq('id', deal.id));
      s.remove(); toast(how + ' logged'); onDone?.(); };
  });
}
function confirmBox(msg) { return window.confirm(msg); }

// Two records for the same business (a cold contact and a signed agreement, say): fold the other one into this one.
async function mergeCompany(co) {
  const all = (await q(sb.from('companies').select('id,name,domain').order('name'))).filter(c => c.id !== co.id);
  const norm = (x) => String(x || '').toLowerCase().replace(/\b(llc|inc|co|company|corp|ltd|the)\b\.?/g, '').replace(/[^a-z0-9]/g, '');
  const likely = all.filter(c => norm(c.name) === norm(co.name) || (co.domain && c.domain === co.domain));
  modal(`<h2>Merge a duplicate into ${esc(co.name)}</h2>
    <p class="muted" style="margin:4px 0 14px;font-size:14px">Pick the duplicate. Its people, deal, notes, tasks, emails, meetings, content and portal logins move here, and blank details here get filled from it. If both have a deal, the one further along is kept. Then the duplicate is deleted.</p>
    <form id="mgf"><label for="mg-q">Duplicate company</label>
    <input class="input" id="mg-q" list="mg-list" placeholder="Start typing a company name" autocomplete="off" required>
    <datalist id="mg-list">${all.map(c => `<option value="${esc(c.name)}${c.domain ? ` (${esc(c.domain)})` : ''}"></option>`).join('')}</datalist>
    ${likely.length ? `<p class="muted" style="font-size:13px;margin:8px 0 0">Looks like a match: ${likely.map(c => `<button type="button" class="link" data-pick="${esc(c.name)}${c.domain ? ` (${esc(c.domain)})` : ''}">${esc(c.name)}</button>`).join(', ')}</p>` : ''}
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Merge</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $$('[data-pick]', s).forEach(b => b.onclick = () => { $('#mg-q', s).value = b.dataset.pick; });
    $('#mgf', s).onsubmit = async (e) => {
      e.preventDefault();
      const val = $('#mg-q', s).value.trim();
      const dup = all.find(c => `${c.name}${c.domain ? ` (${c.domain})` : ''}` === val) || all.find(c => c.name === val);
      if (!dup) return toast('Pick a company from the list');
      if (!confirmBox(`Merge "${dup.name}" into "${co.name}"? "${dup.name}" will be gone and everything on it will be here. This can't be undone.`)) return;
      const { error } = await sb.rpc('merge_companies', { keep: co.id, dup: dup.id });
      if (error) return toast(error.message);
      s.remove(); toast('Merged'); route();
    };
  });
}
// Cmd/Ctrl + Enter sends from any text box (notes, replies, deliverable details) by submitting its form.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || !e.target.matches?.('textarea, input')) return;
  const f = e.target.closest('form'); if (f) { e.preventDefault(); f.requestSubmit(); }
});

// Deleting is for good (the nightly backup keeps 30 days). Mileage and meeting records stay for taxes and history.
function dangerModal(title, lines, keep, onYes) {
  modal(`<h2>${esc(title)}</h2>
    ${lines.length ? `<p style="margin:-4px 0 6px">This also deletes:</p><ul style="margin:0 0 10px;padding-left:20px">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    ${keep ? `<p class="muted" style="font-size:13px;margin:0 0 10px">${esc(keep)}</p>` : ''}
    <p class="muted" style="font-size:13px;margin:0">There's no undo in HQ. Last night's backup has a copy if you ever need it back.</p>
    <div class="act"><button type="button" class="btn ghost" id="cx">Keep it</button><button type="button" class="btn danger" id="go">Delete for good</button></div>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#go', s).onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Deleting…';
      try { await onYes(); s.remove(); } catch (err) { e.target.disabled = false; e.target.textContent = 'Delete for good'; toast('Couldn\'t delete: ' + (err.message || err)); } };
  });
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function deleteCompany(co, n) {
  const lines = [n.deals && plural(n.deals, 'deal') + ' and its stage history', n.people && plural(n.people, 'person').replace('persons', 'people') + ' (and their outreach)', n.notes && plural(n.notes, 'note'),
    n.tasks && plural(n.tasks, 'task'), n.items && plural(n.items, 'deliverable'), n.mails && plural(n.mails, 'logged email') + ' (they stay in Gmail)',
    n.books && plural(n.books, 'meeting') + (n.upcoming ? ` (${n.upcoming} upcoming: taken off the calendar and Google emails them the cancellation)` : ''),
    n.portal && 'their client portal: logins, plan and requests. Billing stops and their Drive folder goes to the trash'].filter(Boolean);
  dangerModal(`Delete ${co.name}?`, lines, 'Mileage records stay, just unlinked.', async () => {
    const live = await q(sb.from('bookings').select('id').eq('company_id', co.id).eq('status', 'booked').eq('source', 'hq').gt('ends_at', new Date().toISOString()));
    for (const b of live) await meetingApi({ id: b.id, action: 'cancel' });
    if (n.portal) await portalApi({ action: 'purge', as: co.id });
    const { error } = await sb.rpc('delete_company', { cid: co.id });
    if (error) throw error;
    toast(co.name + ' deleted'); location.hash = '#/companies';
  });
}
async function deletePerson(pe) {
  const [nn, tt, ee] = await Promise.all([q(sb.from('notes').select('id').eq('person_id', pe.id)), q(sb.from('tasks').select('id').eq('person_id', pe.id)), q(sb.from('enrollments').select('id').eq('person_id', pe.id))]);
  const lines = [nn.length && plural(nn.length, 'note') + ' tied only to them', tt.length && plural(tt.length, 'task'), ee.length && 'their outreach (no more emails go to them)'].filter(Boolean);
  dangerModal(`Delete ${pe.name}?`, lines, `${pe.company_id ? 'Their company and its deal stay. ' : ''}Logged emails stay on the company.`, async () => {
    await q(sb.from('people').delete().eq('id', pe.id));
    toast(pe.name + ' deleted'); location.hash = pe.company_id ? '#/companies/' + pe.company_id : '#/people';
  });
}

/* ---------- notes & tasks cards ---------- */
function notesCard(notes, link) {
  return `<div class="card"><h2>Notes<span class="mono">${notes.length}</span></h2>
    <details style="margin-bottom:12px"><summary class="link" style="list-style:none">+ Add a note</summary>
      <div style="margin-top:10px"><input class="input" id="nt" placeholder="Title" style="width:100%;margin-bottom:8px">
      <textarea class="input" id="nb" placeholder="What happened? Markdown works." style="width:100%;min-height:110px"></textarea>
      <button class="btn sm" id="ns" data-link='${esc(JSON.stringify(link))}' style="margin-top:8px">Save note</button></div></details>
    ${notes.map(n => (NOTES[n.id] = n, `<div class="note"><h4>${esc(n.title)}</h4><div class="mono muted" style="font-size:10.5px">${fmtDateLong(n.created_at)} · <button class="link nedit" data-note="${n.id}" style="font:inherit;letter-spacing:inherit;text-transform:inherit">Edit</button></div><div class="md">${md(n.body)}</div></div>`)).join('') || '<div class="empty">No notes yet.</div>'}</div>`;
}
const NOTES = {};
function editNote(n, reload) {
  modal(`<h2>Edit note</h2>
    <label>Title</label><input class="input" id="en-t" value="${esc(n.title || '')}">
    <label>Note</label><textarea id="en-b" style="min-height:220px">${esc(n.body || '')}</textarea>
    <div class="act" style="justify-content:space-between"><button class="btn danger" id="en-d">Delete</button>
    <span style="display:flex;gap:8px"><button class="btn ghost" id="en-x">Cancel</button><button class="btn" id="en-s">Save</button></span></div>`, (s) => {
    $('#en-x', s).onclick = () => s.remove();
    $('#en-s', s).onclick = async () => {
      const title = $('#en-t', s).value.trim(); if (!title) return toast('Give the note a title');
      await q(sb.from('notes').update({ title, body: $('#en-b', s).value }).eq('id', n.id));
      s.remove(); toast('Note updated'); reload();
    };
    $('#en-d', s).onclick = async () => {
      if (!confirmBox(`Delete "${n.title}"? This can't be undone.`)) return;
      await q(sb.from('notes').delete().eq('id', n.id));
      s.remove(); toast('Note deleted'); reload();
    };
  });
}
function bindNotes(v, reload) {
  $$('.nedit', v).forEach(x => x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const n = NOTES[x.dataset.note]; if (n) editNote(n, reload); });
  const b = $('#ns', v); if (!b) return;
  b.onclick = async () => {
    const title = $('#nt', v).value.trim(); if (!title) return toast('Give the note a title');
    await q(sb.from('notes').insert({ ...JSON.parse(b.dataset.link), title, body: $('#nb', v).value }));
    toast('Note saved'); reload();
  };
}
function tasksCard(t, link, comps) {
  return `<div class="card"><h2>Tasks<span class="mono">${t.filter(x => !x.done).length} open</span></h2>
    <div class="rows">${(() => { const open = t.filter(x => !x.done), done = t.filter(x => x.done).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')); const shown = Math.max(3, open.length);
      const list = [...open, ...done]; return list.map((x, n) => n < shown ? taskRow(x) : `<div class="tkx hide">${taskRow(x)}</div>`).join('') + (list.length > shown ? `<button class="link tkmore" style="margin-top:6px;font-size:13px">Show all ${list.length}</button>` : ''); })() || '<div class="empty">No tasks.</div>'}</div>
    <form id="ta" data-link='${esc(JSON.stringify(link))}' style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">
      <input class="input" id="tt" placeholder="New task" style="flex:1;min-width:160px">
      ${!link.company_id && comps ? `<select class="input" id="tc" required style="flex:1;min-width:150px"><option value="">Which company?</option>${comps.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>` : ''}
      <input class="input" id="td" type="date" style="width:140px"><button class="btn sm">Add</button></form></div>`;
}
function bindTaskAdd(v, reload) {
  const f = $('#ta', v); if (!f) return;
  f.onsubmit = async (e) => { e.preventDefault(); const title = $('#tt', v).value.trim(); if (!title) return;
    const link = JSON.parse(f.dataset.link); if ($('#tc', v)) { if (!$('#tc', v).value) return toast('Pick the company this is for'); link.company_id = $('#tc', v).value; }
    await q(sb.from('tasks').insert({ ...link, title, due: $('#td', v).value || null, assignee: 'Both' })); toast('Task added'); reload(); };
}

/* ---------- companies ---------- */
// Clickable table headers: shows an arrow on the sorted column. Click again to flip the order.
function sortMarks(root, key, dir) {
  $$('th[data-sort]', root).forEach(th => { const on = th.dataset.sort === key; th.classList.add('sortable'); th.setAttribute('aria-sort', on ? (dir > 0 ? 'ascending' : 'descending') : 'none');
    th.dataset.arrow = on ? (dir > 0 ? ' \u2191' : ' \u2193') : ''; });
}
async function companies() {
  const v = shell('companies', 'Companies', `<button class="btn" id="nc">+ New company</button>`, () => companyForm());
  $('#nc').onclick = () => companyForm();
  const [c, p, d, en] = await Promise.all([db.companies(), db.people(), db.deals(), db.enrollments()]);
  const ppl = {}, dl = {}, inSeq = new Set(en.filter(e => e.status === 'active').map(e => e.people?.companies?.id).filter(Boolean));
  p.forEach(x => { if (x.company_id) ppl[x.company_id] = (ppl[x.company_id] || 0) + 1; });
  d.forEach(x => { if (x.company_id) dl[x.company_id] = x; });
  const allTags = [...new Set(c.flatMap(x => x.tags || []))].sort();
  // Status: the deal stage if there is one, otherwise where their outreach stands.
  const OUT_RANK = { active: 6, replied: 5, paused: 4, finished: 3, bounced: 2, unsubscribed: 1, stopped: 0 };
  const OUT_LABEL = { active: 'Outreach', replied: 'Replied to outreach', paused: 'Outreach paused', finished: 'Outreach finished, no reply', bounced: 'Bounced', unsubscribed: 'Unsubscribed', stopped: 'Outreach stopped' };
  const outOf = {};
  en.forEach(e => { const id = e.people?.companies?.id; if (!id) return;
    const k = e.status === 'exited' ? (/unsub/i.test(e.last_error || '') ? 'unsubscribed' : /bounce/i.test(e.last_error || '') ? 'bounced' : 'stopped') : e.status;
    if (OUT_RANK[k] === undefined) return; if (!outOf[id] || OUT_RANK[k] > OUT_RANK[outOf[id]]) outOf[id] = k; });
  const statusOf = (x) => dl[x.id] ? dl[x.id].stage : outOf[x.id] ? OUT_LABEL[outOf[x.id]] : 'No deal or outreach';
  const STATUS_ORDER = [...Object.keys(STAGE_COLOR).filter(k => k !== 'Outreach'), ...Object.values(OUT_LABEL), 'No deal or outreach'];
  const present = STATUS_ORDER.filter(st => c.some(x => statusOf(x) === st));
  const SORTS = [['name','Name'],['status','Status'],['newest','Newest first'],['oldest','Oldest first'],['people','Most people'],['location','Location'],['domain','Domain']];
  const ss = (k, d) => { try { return sessionStorage.getItem(k) || d; } catch { return d; } };
  let dir = ss('coDir', '1') === '-1' ? -1 : 1;
  const draw = () => {
    const t = $('#f', v).value.toLowerCase(), tag = $('#tg', v).value, st = $('#st', v).value, sort = $('#so', v).value;
    try { sessionStorage.setItem('coStatus', st); sessionStorage.setItem('coSort', sort); sessionStorage.setItem('coDir', String(dir)); } catch {}
    sortMarks(v, sort, dir);
    $('#clr', v).hidden = !(t || tag || st);
    const byName = (a, b) => a.name.localeCompare(b.name);
    const cmp = { name: byName, status: (a, b) => STATUS_ORDER.indexOf(statusOf(a)) - STATUS_ORDER.indexOf(statusOf(b)) || byName(a, b),
      newest: (a, b) => String(b.created_at).localeCompare(String(a.created_at)), oldest: (a, b) => String(a.created_at).localeCompare(String(b.created_at)),
      people: (a, b) => (ppl[b.id] || 0) - (ppl[a.id] || 0) || byName(a, b), location: (a, b) => (a.location || '~').localeCompare(b.location || '~') || byName(a, b),
      domain: (a, b) => (a.domain || '~').localeCompare(b.domain || '~') || byName(a, b) }[sort] || byName;
    const cmp0 = cmp; const cmpD = (a, b) => dir * cmp0(a, b);
    const rows = c.filter(x => (!t || [x.name, x.domain, x.location, x.description, ...(x.tags || [])].join(' ').toLowerCase().includes(t)) && (!tag || (x.tags || []).includes(tag)) && (!st || statusOf(x) === st)).sort(cmpD);
    $('#tb', v).innerHTML = rows.map(x => `<tr class="click" data-go="#/companies/${x.id}">
      <td><b>${esc(x.name)}</b>${x.client_group ? `<div class="muted" style="font-size:12px">${esc(x.client_group)}</div>` : ''}${(x.tags || []).length ? `<div class="tags" style="margin-top:5px">${x.tags.map(g => `<span class="tag">${esc(g)}</span>`).join('')}</div>` : ''}</td>
      <td class="muted only-d">${esc(x.domain || '')}</td><td class="muted">${esc(x.location || '')}</td>
      <td data-l="People">${ppl[x.id] || 0}</td><td>${dl[x.id] ? stagePill(dl[x.id].stage) : inSeq.has(x.id) ? stagePill('Outreach') : outOf[x.id] ? `<span class="pill">${esc(OUT_LABEL[outOf[x.id]])}</span>` : ''}</td></tr>`).join('') || '<tr><td class="empty" colspan="5">No companies match.</td></tr>';
    $('#cnt', v).textContent = rows.length + ' companies';
    bindGo(v);
  };
  v.innerHTML = `<div class="toolbar"><input id="f" placeholder="Filter companies" style="width:280px">
    <select id="st" aria-label="Status"><option value="">Every status</option>${present.map(x => `<option ${x === ss('coStatus', '') ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <select id="tg"><option value="">All tags</option>${allTags.map(g => `<option>${esc(g)}</option>`).join('')}</select>
    <select id="so" aria-label="Sort">${SORTS.map(([k, l]) => `<option value="${k}" ${k === ss('coSort', 'name') ? 'selected' : ''}>Sort: ${l}</option>`).join('')}</select>
    <button class="link" id="clr" style="font-size:13px" hidden>Clear filters</button><span class="mono muted only-d" id="cnt"></span></div>
    <table class="resp"><thead><tr><th data-sort="name">Name</th><th class="only-d" data-sort="domain">Domain</th><th data-sort="location">Location</th><th data-sort="people">People</th><th data-sort="status">Status</th></tr></thead><tbody id="tb"></tbody></table>`;
  $('#f', v).oninput = draw; $('#tg', v).onchange = draw; $('#st', v).onchange = draw; $('#so', v).onchange = () => { dir = 1; draw(); };
  $$('th[data-sort]', v).forEach(th => th.onclick = () => { const k = th.dataset.sort; dir = $('#so', v).value === k ? -dir : 1; $('#so', v).value = k; draw(); });
  $('#clr', v).onclick = () => { $('#f', v).value = ''; $('#tg', v).value = ''; $('#st', v).value = ''; draw(); };
  draw();
}

async function companyPage(id) {
  const v = shell('companies', 'Company');
  const [[co], p, d, notes, t, comps, books, items, trips, clicks] = await Promise.all([
    q(sb.from('companies').select('*').eq('id', id)),
    q(sb.from('people').select('*, enrollments(status,steps_sent,sequences(name))').eq('company_id', id).order('name')),
    q(sb.from('deals').select('*').eq('company_id', id).order('updated_at', { ascending: false })),
    q(sb.from('notes').select('*').eq('company_id', id).order('created_at', { ascending: false })),
    q(sb.from('tasks').select('*, deals(id,name), companies(id,name), people(id,name)').eq('company_id', id).order('due', { nullsFirst: false })),
    db.companies(),
    q(sb.from('bookings').select('*').eq('company_id', id).neq('status', 'removed').order('starts_at', { ascending: false })),
    q(sb.from('deliverables').select('id,stage,due,title,created_at,created_by').eq('company_id', id)),
    q(sb.from('trips').select('miles,driver,trip_date,purpose,created_at').eq('company_id', id)),
    q(sb.from('link_clicks').select('url,clicked_at,people(name)').eq('company_id', id).eq('likely_bot', false).order('clicked_at', { ascending: false })),
  ]);
  const portal = await portalData(id);
  const hist = await q(sb.from('deal_stage_history').select('*').eq('company_id', id).order('changed_at', { ascending: false }));
  const mails = await q(sb.from('emails').select('*, people(name)').eq('company_id', id).order('sent_at', { ascending: false }).limit(30));
  if (!v.isConnected) return;
  if (!co) { v.innerHTML = '<p>Company not found.</p>'; return; }
  setTitle(co.name);
  const deal = d[0] || null;
  const isClient = deal && ['Signed', 'Active Client'].includes(deal.stage);
  const sm = (k) => icon(k).replace('<svg', '<svg width="15" height="15"');
  const upcoming = books.filter(b => b.status === 'booked' && new Date(b.ends_at) > new Date());
  const mapUrl = co.address ? 'https://maps.apple.com/?q=' + encodeURIComponent(co.address) : null;
  const dealActive = deal?.stage === 'Active Client';
  let dealFolded = dealActive; try { if (dealActive && sessionStorage.getItem('dealOpen:' + id) === '1') dealFolded = false; } catch {}
  const dealHtml = `<div class="o1">${deal ? `<div class="card"><h2>Deal<span class="mono">${dealFolded ? esc([deal.stage, deal.package !== 'Undecided' ? deal.package : '', sumLabel([deal])].filter(Boolean).join(' · ')) : `${deal.times_contacted || 0} touch${deal.times_contacted === 1 ? '' : 'es'}${deal.last_contacted ? ' · last ' + fmtDate(deal.last_contacted) : ''}`}</span>${deal.stage === 'Active Client' ? `<button class="btn sm ghost" id="dealfold" style="margin-left:8px">${dealFolded ? 'Show details' : 'Hide details'}</button>` : ''}</h2>
        <div class="${dealFolded ? 'hide' : ''}">
        <label class="muted" style="font-size:12.5px">Next step</label>
        <textarea class="edit" data-d="next_step" style="min-height:64px;margin-bottom:10px">${esc(deal.next_step || '')}</textarea>
        <dl class="kv">
          <dt>Stage</dt><dd>${selectHtml('f-stage', STAGES, deal.stage, false)}${deal.stage === 'Lost' && deal.lost_reason ? `<div class="muted" style="font-size:13px;margin-top:4px">Lost: <b>${esc(deal.lost_reason)}</b>${deal.lost_note ? ' · ' + esc(deal.lost_note) : ''}</div>` : ''}</dd>
          <dt>Package</dt><dd>${selectHtml('f-package', PACKAGES, deal.package)}</dd>
          <dt>Value${isOneTime(deal) ? ' (one-time)' : ' (monthly)'}</dt><dd><input class="edit" data-d="value" type="number" value="${deal.value ?? ''}" placeholder="${PACKAGE_PRICE[deal.package] ? PACKAGE_PRICE[deal.package] + '/mo' : ''}"></dd>
          <dt>Brought in by</dt><dd>${selectHtml('f-owner', OWNERS, deal.brought_in_by)}</dd>
          <dt>Lead source</dt><dd>${selectHtml('f-source', SOURCES, deal.lead_source)}</dd>
          <dt>Last contact</dt><dd><input class="edit" data-d="last_contacted" type="date" value="${deal.last_contacted || ''}"></dd>
        </dl>
        <button class="link" id="deldeal" style="margin-top:10px;font-size:12.5px;color:var(--muted)">Delete deal</button></div></div>`
      : `<div class="card"><h2>Deal</h2><div class="empty">No deal yet. <button class="link" id="mk">Start one</button></div></div>`}</div>`;
  v.innerHTML = `<div class="crumb"><a href="#/companies">Companies</a> / ${esc(co.name)}</div>
  ${deal ? stageTrack(deal.stage) : ''}
  <div class="hubbar">
    ${deal ? '' : p.some(x => (x.enrollments || []).some(e => e.status === 'active')) ? stagePill('Outreach') + '<span class="muted" style="font-size:13px">In a sequence, no deal yet</span>' : '<span class="pill">No deal yet</span>'}
    ${co.address ? `<a class="muted" href="${mapUrl}" target="_blank" rel="noopener">${esc(co.address)}</a>` : ''}
    ${co.phone ? `<a class="muted" href="tel:${esc(co.phone.replace(/[^+\d]/g, ''))}">${esc(co.phone)}</a>` : ''}
    <span class="hubact">
      ${deal ? `<button class="btn sm" id="blink">${sm('schedule')} Booking link</button><button class="btn sm ghost" id="touch">Log a touch</button>` : ''}
      ${portal.plan ? `<button class="btn sm ghost" id="shootlink">${sm('schedule')} Schedule shoot</button>` : ''}
      ${isClient || items.length ? `<a class="btn sm ghost" href="#/delivery/${id}">${sm('delivery')} Delivery</a>` : ''}
    </span>
  </div>
  <div class="rec hub">
    <div class="grid">
      ${dealActive ? '' : dealHtml}
      ${portal.reqs.length ? `<div class="card o1"><h2>Client requests${portal.reqs.some(r => r.status === 'Open') ? `<span class="pill dark" style="margin-left:6px">${portal.reqs.filter(r => r.status === 'Open').length} open</span>` : ''}<span class="mono">From their portal</span></h2>
        ${portal.reqs.map((r, n) => `<div class="rqi ${r.status !== 'Open' && n >= Math.max(3, portal.reqs.filter(x => x.status === 'Open').length) ? 'hide' : ''}" data-extra="${r.status !== 'Open' && n >= Math.max(3, portal.reqs.filter(x => x.status === 'Open').length) ? 1 : 0}" style="padding:10px 0;border-top:1px solid var(--line)"><div style="display:flex;gap:10px;align-items:flex-start"><div style="flex:1;min-width:0"><b>${esc(r.subject)}</b> <span class="pill ${r.status === 'Open' ? 'dark' : ''}">${esc(KIND_LABEL[r.kind] || r.kind)}</span>${['Declined', 'Canceled'].includes(r.status) ? ` <span class="pill">${esc(r.status)}</span>` : r.kind === 'Add-on' && r.status === 'Done' ? ' <span class="pill">Accepted</span>' : ''}
          <div class="muted" style="font-size:12.5px">${esc(r.created_by || '')} · ${fmtDate(r.created_at.slice(0, 10))}</div>${r.body ? `<div style="white-space:pre-wrap;font-size:14px;margin-top:4px">${esc(r.body)}</div>` : ''}
          ${r.reply ? `<div style="margin-top:6px;padding:8px 10px;background:var(--tint);border-radius:8px;font-size:13.5px"><span class="mono muted">Our reply</span><div style="white-space:pre-wrap">${esc(r.reply)}</div></div>` : ''}</div>
          <button class="btn sm ${r.status === 'Open' ? '' : 'ghost'}" data-pt-req="${r.id}">${r.status === 'Open' ? (r.kind === 'Revision' ? 'Open' : r.kind === 'Add-on' ? 'Review' : 'Reply') : r.kind === 'Add-on' ? 'View' : 'Edit'}</button></div></div>`).join('')}${portal.reqs.filter((r, n) => r.status !== 'Open' && n >= Math.max(3, portal.reqs.filter(x => x.status === 'Open').length)).length ? `<button class="link" id="rqmore" style="margin-top:8px">Show all ${portal.reqs.length}</button>` : ''}</div>` : ''}
      ${dealActive ? dealHtml : ''}
      <div class="o2 card"><h2>People<span class="mono">${p.length}</span><button class="btn sm ghost" id="ap" style="margin-left:8px">+ Add</button></h2>
        <table class="resp" style="border:0"><tbody>${p.map(x => `<tr class="click" data-go="#/people/${x.id}"><td style="padding-left:0"><b>${esc(x.name)}</b><div class="muted" style="font-size:12.5px">${esc(x.title || '')}</div></td>
          <td class="muted">${esc(x.email || '')}</td><td>${x.enrollments.map(e => `<span class="pill ${e.status === 'replied' ? 'dark' : ''}">${esc(e.sequences.name.replace('Cold Outreach ', ''))} · ${e.status === 'active' ? 'step ' + e.steps_sent : e.status}</span>`).join(' ')}</td></tr>`).join('') || '<tr><td class="empty">No people yet.</td></tr>'}</tbody></table></div>
      <div class="o5">${activityCard({ notes, mails, hist, books, items, trips, clicks }, { company_id: id, deal_id: deal?.id || null })}</div>
    </div>
    <div class="grid">
      <div class="o3">${tasksCard(t, { company_id: id, deal_id: deal?.id || null })}</div>
      ${books.length ? `<div class="card o4"><h2>Meetings<span class="mono">${upcoming.length ? upcoming.length + ' upcoming' : books.length}</span></h2><div class="rows">
        ${books.map(b => meetingRow(b)).join('')}</div></div>` : ''}
      ${items.length ? `<div class="card o7"><h2>Delivery<span class="mono">${items.length}</span></h2><div class="tags">${DSTAGES.map(sg => { const n = items.filter(i => i.stage === sg).length; return n ? `<span class="tag">${sg} · ${n}</span>` : ''; }).join('')}</div>
        <a class="link" href="#/delivery/${id}" style="display:inline-block;margin-top:10px">Open their board</a></div>` : ''}
      ${portalCard(portal, isClient)}
      ${trips.length ? `<div class="card o8"><h2>Mileage<span class="mono">${trips.length} trip${trips.length > 1 ? 's' : ''}</span></h2><div class="muted">${DRIVERS.map(w => { const m = trips.filter(x => x.driver === w).reduce((a, x) => a + Number(x.miles), 0); return m ? `${w}: ${m.toFixed(1)} mi` : ''; }).filter(Boolean).join(' · ')}</div></div>` : ''}
      <div class="card o9"><h2>Company details</h2>
        <div class="tags" id="tagbox" style="margin-bottom:12px">${(co.tags || []).map(g => `<span class="tag">${esc(g)}<button data-rm="${esc(g)}" aria-label="Remove tag">×</button></span>`).join('')}<input id="tagin" placeholder="+ tag"></div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap"><button class="btn sm ghost" id="enr">Find details</button><span class="muted" style="font-size:12.5px">${esc(co.enrich_note || 'Fills in a blank address, phone and socials from their website.')}</span></div>
        <div class="socials">${SOCIALS.filter(([k]) => co[k]).map(([k, l, base]) => `<a href="${esc(socialUrl(co[k], base))}" target="_blank" rel="noopener">${l}</a>`).join('')}</div>
        <dl class="kv" style="margin-top:12px">
        <dt>Name</dt><dd><input class="edit" data-f="name" value="${esc(co.name)}"></dd>
        <dt>Domain</dt><dd><input class="edit" data-f="domain" value="${esc(co.domain || '')}">${co.domain ? `<a class="link" style="font-size:12px" href="https://${esc(co.domain)}" target="_blank" rel="noopener">visit</a>` : ''}</dd>
        <dt>Address</dt><dd><input class="edit" data-f="address" value="${esc(co.address || '')}" placeholder="Street address for mileage"></dd>
        <dt>Phone</dt><dd><input class="edit" data-f="phone" value="${esc(co.phone || '')}"></dd>
        <dt>Location</dt><dd><input class="edit" data-f="location" value="${esc(co.location || '')}"></dd>
        <dt>Client group</dt><dd><input class="edit" data-f="client_group" value="${esc(co.client_group || '')}"></dd>
        <dt>About</dt><dd><textarea class="edit" data-f="description" style="min-height:120px">${esc(co.description || '')}</textarea></dd>
        ${SOCIALS.map(([k, l]) => `<dt>${l}</dt><dd><input class="edit" data-f="${k}" value="${esc(co[k] || '')}" placeholder="handle or link"></dd>`).join('')}
      </dl><div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:18px;padding-top:16px;border-top:1px solid var(--line)"><button class="btn ghost sm" id="mergeco">Merge a duplicate</button><button class="btn danger sm" id="delco">Delete company</button></div></div>
    </div>
  </div>`;
  const reload = () => companyPage(id);
  $$('.edit[data-f]', v).forEach(el => el.onchange = async () => { await q(sb.from('companies').update({ [el.dataset.f]: el.value || null }).eq('id', id)); toast('Saved'); });
  if ($('#dealfold', v)) $('#dealfold', v).onclick = () => { try { sessionStorage.setItem('dealOpen:' + id, dealFolded ? '1' : '0'); } catch {} reload(); };
  if (deal) {
    const saveDeal = async (patch) => { await q(sb.from('deals').update(patch).eq('id', deal.id)); toast('Saved'); };
    $$('.edit[data-d]', v).forEach(el => el.onchange = () => saveDeal({ [el.dataset.d]: el.value === '' ? null : el.value }));
    $('#f-stage', v).onchange = async (e) => {
      if (e.target.value === 'Lost') { const patch = await askLost(co.name); if (!patch) { e.target.value = deal.stage; return; } await saveDeal(patch); }
      else await saveDeal({ stage: e.target.value });
      if (['Signed', 'Active Client'].includes(e.target.value) && !portal.plan) { toast('Now set up their plan and client portal'); await reload(); $('#pt-setup')?.click(); return; }
      reload(); };
    $('#f-package', v).onchange = async (e) => { await saveDeal({ package: e.target.value || null }); reload(); };
    $('#f-owner', v).onchange = (e) => saveDeal({ brought_in_by: e.target.value || null });
    $('#f-source', v).onchange = (e) => saveDeal({ lead_source: e.target.value || null });
    $('#blink', v).onclick = () => { const pp = p.find(x => x.email) || p[0]; bookingLink(deal.id, pp?.id, pp?.email, co.name); };
    $('#touch', v).onclick = () => logTouch(deal, reload);
    $('#deldeal', v).onclick = async () => { if (!confirmBox('Delete this deal? The company, people, notes and emails stay.')) return; await q(sb.from('deals').delete().eq('id', deal.id)); reload(); };
  }
  $('#ap', v).onclick = () => personForm({ company_id: id });
  $('#mergeco', v).onclick = () => mergeCompany(co);
  $('#delco', v).onclick = () => deleteCompany(co, { people: p.length, deals: d.length, notes: notes.length, tasks: t.length, items: items.length, mails: mails.length, books: books.length, upcoming: upcoming.filter(b => b.source !== 'calendar').length, portal: !!(portal.plan || portal.users.length || co.drive_folder_id) });
  $('#enr', v).onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Looking…';
    const { data, error } = await sb.functions.invoke('enrich', { body: { id } });
    toast(error ? 'Couldn\'t look that up' : (data.results?.[0]?.note || 'Done')); reload(); };
  const saveTags = async (tags) => { await q(sb.from('companies').update({ tags }).eq('id', id)); reload(); };
  $('#tagin', v).onkeydown = (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const val = e.target.value.trim(); if (val && !(co.tags || []).includes(val)) saveTags([...(co.tags || []), val]); } };
  $('#tagin', v).onchange = (e) => { const val = e.target.value.trim(); if (val && !(co.tags || []).includes(val)) saveTags([...(co.tags || []), val]); };
  $$('[data-rm]', v).forEach(b => b.onclick = () => saveTags((co.tags || []).filter(g => g !== b.dataset.rm)));
  if ($('#mk', v)) $('#mk', v).onclick = () => dealForm({ company_id: id, name: co.name });
  bindMeetings(v, books, reload);
  $$('[data-copy]', v).forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Link copied'); } catch { prompt('Copy this link', b.dataset.copy); } });
  const more = $('#tlmore', v); if (more) { const extra = $$('.tli.hide', v); toggleMore(more, () => extra, more.textContent); }
  const rqm = $('#rqmore', v); if (rqm) toggleMore(rqm, () => $$('.rqi', v).filter((x, n) => x.dataset.extra === '1'), `Show all ${portal.reqs.length}`);
  bindGo(v); bindNotes(v, reload); bindTaskChecks(v); bindTaskAdd(v, reload);
  bindPortal(v, portal, { id, name: co.name, people: p, deal }, reload);
  if ($('#shootlink', v)) $('#shootlink', v).onclick = () => shootLink({ id, name: co.name, people: p }, portal, reload);
}

// One timeline per company: notes, touches, email, stage moves, meetings, deliverables, miles. Newest first.
const TOUCHES = ['Call', 'Text', 'In person', 'Social DM', 'Voicemail', 'Other'];
// Titles of the quick-tip pages linked from outreach emails, for click entries.
const WATCH_PAGES = { 'first-conversation': 'Before the first conversation', 'followers': 'How many followers do you actually need?', 'already-happening': 'Your best content is already happening' };
const clickTitle = (u) => { const slug = (String(u).match(/\/watch\/([^/?#]+)/) || [])[1]; return slug ? `Watched "${WATCH_PAGES[slug] || slug.replace(/-/g, ' ')}"` : `Clicked ${String(u).replace(/^https?:\/\//, '')}`; };
function activityCard({ notes, mails, hist, books, items, trips, clicks = [] }, link) {
  const ev = [];
  clicks.forEach(c => ev.push({ at: c.clicked_at, kind: 'Click', title: clickTitle(c.url), sub: (c.people?.name ? c.people.name + ' · ' : '') + 'from an outreach email' }));
  notes.forEach(n => { NOTES[n.id] = n; ev.push({ at: n.created_at, kind: TOUCHES.includes(n.title) ? 'Touch' : 'Note', title: n.title, body: md(n.body || ''), who: n.created_by, noteId: n.id }); });
  mails.forEach(m => ev.push({ at: m.sent_at, kind: m.direction === 'received' ? 'Email in' : 'Email out', title: m.subject || '(no subject)', href: gmailLink(m.gmail_thread_id),
    sub: (m.people ? m.people.name + ' · ' : '') + (m.snippet || '') + (m.source === 'outreach' ? ' · outreach' : '') }));
  hist.forEach(h => ev.push({ at: h.changed_at, kind: 'Stage', title: h.from_stage ? `${h.from_stage} → ${h.to_stage}` : (h.changed_by === 'Imported' ? `Imported at ${h.to_stage}` : `Started at ${h.to_stage}`), stage: h.to_stage, sub: h.note || '', who: h.changed_by === 'Imported' ? '' : h.changed_by }));
  books.forEach(b => ev.push({ at: b.source === 'calendar' ? b.starts_at : b.created_at, kind: 'Meeting',
    title: b.source === 'calendar' ? `${b.title || 'Meeting'} on ${fmtD(b.starts_at)}` : `Booked ${fmtD(b.starts_at)} at ${fmtT(b.starts_at)}${b.status !== 'booked' ? ' (' + b.status + ')' : ''}`, sub: b.source === 'calendar' ? 'From Google Calendar' : b.name, who: b.source === 'calendar' ? '' : 'Booking page' }));
  items.forEach(d => ev.push({ at: d.created_at, kind: 'Delivery', title: `Added ${d.title || 'a deliverable'}`, sub: d.stage, who: d.created_by }));
  trips.forEach(t => ev.push({ at: t.created_at || t.trip_date, kind: 'Miles', title: `${t.driver} drove ${Number(t.miles).toFixed(1)} mi`, sub: t.purpose || '' }));
  ev.sort((a, b) => new Date(b.at) - new Date(a.at));
  const LIM = 4;
  return `<div class="card"><h2>Activity<span class="mono">${ev.length}</span></h2>
    <details style="margin-bottom:6px"><summary class="link" style="list-style:none">+ Add a note</summary>
      <div style="margin-top:10px"><input class="input" id="nt" placeholder="Title" style="width:100%;margin-bottom:8px">
      <textarea class="input" id="nb" placeholder="What happened? Markdown works." style="width:100%;min-height:110px"></textarea>
      <button class="btn sm" id="ns" data-link='${esc(JSON.stringify(link))}' style="margin-top:8px">Save note</button></div></details>
    <div class="tlist">${ev.map((e, i) => `<div class="tli${i >= LIM ? ' hide' : ''}"><span class="tk k-${e.kind.replace(/\W/g, '')}"${e.stage ? ` style="--sc:${STAGE_COLOR[e.stage]}"` : ''}>${esc(e.kind)}</span>
      <div class="tb">${e.href ? `<a href="${e.href}" target="_blank" rel="noopener"><b>${esc(e.title)}</b></a>` : `<b>${esc(e.title)}</b>`}
      <div class="mono muted tm">${fmtDateLong(e.at)}${e.who ? ' · ' + esc(e.who) : ''}${e.noteId ? ` · <button class="link nedit" data-note="${e.noteId}" style="font:inherit;letter-spacing:inherit;text-transform:inherit">Edit</button>` : ''}</div>
      ${e.body ? `<div class="md">${e.body}</div>` : e.sub ? `<div class="muted ts">${esc(e.sub)}</div>` : ''}</div></div>`).join('') || '<div class="empty">Nothing yet.</div>'}</div>
    ${ev.length > LIM ? `<button class="link" id="tlmore" style="margin-top:8px">Show all ${ev.length}</button>` : ''}</div>`;
}

const SOCIALS = [['instagram','Instagram','https://instagram.com/'],['facebook','Facebook','https://facebook.com/'],['tiktok','TikTok','https://tiktok.com/@'],['linkedin','LinkedIn','https://linkedin.com/company/'],['youtube','YouTube','https://youtube.com/@']];
const socialUrl = (v, base) => /^https?:/.test(v) ? v : base + String(v).replace(/^@/, '');
function emailsCard(mails) {
  return `<div class="card"><h2>Email<span class="mono">${mails.length}${mails.length === 30 ? '+' : ''}</span></h2><div class="rows">
    ${mails.map(m => `<a class="mail" href="${gmailLink(m.gmail_thread_id)}" target="_blank" rel="noopener" style="text-decoration:none">
      <span class="dir ${m.direction === 'received' ? 'in' : ''}">${m.direction === 'received' ? 'In' : 'Out'}</span>
      <span style="flex:1;min-width:0"><b style="font-size:14px">${esc(m.subject || '(no subject)')}</b>
      <span class="muted" style="display:block;font-size:12.5px">${m.people ? esc(m.people.name) + ' · ' : ''}${fmtDateLong(m.sent_at)}${m.source === 'outreach' ? ' · outreach' : ''}</span>
      <span class="muted" style="display:block;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.snippet || '')}</span></span></a>`).join('') || '<div class="empty">No emails with them yet.</div>'}</div></div>`;
}

/* ---------- people ---------- */
async function people() {
  const v = shell('people', 'People', `<button class="btn" id="np">+ New person</button>`, () => personForm());
  $('#np').onclick = () => personForm();
  const [p, e] = await Promise.all([db.people(), db.enrollments()]);
  if (!v.isConnected) return;
  const en = {}; e.forEach(x => (en[x.person_id] ||= []).push(x));
  const draw = (term = '', only = '') => {
    const t = term.toLowerCase();
    const rows = p.filter(x => (!t || [x.name, x.email, x.title, x.companies?.name].join(' ').toLowerCase().includes(t))
      && (!only || (only === 'out' ? en[x.id]?.some(z => z.status === 'active') : only === 'none' ? !en[x.id] && x.email : only === 'replied' ? en[x.id]?.some(z => z.status === 'replied') : true)));
    $('#tb', v).innerHTML = rows.map(x => `<tr class="click" data-go="#/people/${x.id}">
      <td><b>${esc(x.name)}</b><div class="muted" style="font-size:12px">${esc(x.title || '')}</div></td>
      <td>${x.companies ? esc(x.companies.name) : ''}</td><td class="muted only-d">${esc(x.email || '')}</td>
      <td>${(en[x.id] || []).map(z => `<span class="pill ${z.status === 'replied' ? 'dark' : ''}">${esc(z.sequences.sender)} · ${z.status === 'active' ? 'step ' + z.steps_sent : z.status}</span>`).join(' ')}</td></tr>`).join('');
    $('#cnt', v).textContent = rows.length + ' people';
    bindGo(v);
  };
  v.innerHTML = `<div class="toolbar"><input id="f" placeholder="Filter people" style="width:280px">
    <select id="o"><option value="">Everyone</option><option value="out">In outreach now</option><option value="replied">Replied</option><option value="none">Has email, not in outreach</option></select>
    <span class="mono muted" id="cnt"></span></div>
    <table class="resp"><thead><tr><th>Name</th><th>Company</th><th>Email</th><th>Outreach</th></tr></thead><tbody id="tb"></tbody></table>`;
  const redraw = () => draw($('#f', v).value, $('#o', v).value);
  $('#f', v).oninput = redraw; $('#o', v).onchange = redraw; draw();
}

async function personPage(id) {
  const v = shell('people', 'Person');
  const [[pe], enr, seqs, notes, emails, comps] = await Promise.all([
    q(sb.from('people').select('*, companies(id,name), deal_people(deals(id,name,stage))').eq('id', id)),
    q(sb.from('enrollments').select('*').eq('person_id', id)),
    db.sequences(),
    q(sb.from('notes').select('*').eq('person_id', id).order('created_at', { ascending: false })),
    q(sb.from('emails').select('*').eq('person_id', id).order('sent_at', { ascending: false }).limit(30)),
    db.companies()
  ]);
  if (!v.isConnected) return;
  if (!pe) { v.innerHTML = '<p>Person not found.</p>'; return; }
  setTitle(pe.name);
  const seqById = Object.fromEntries(seqs.map(s => [s.id, s]));
  v.innerHTML = `<div class="crumb"><a href="#/people">People</a> / ${esc(pe.name)}</div>
  <div class="rec">
    <div class="grid">
      ${enr.filter(e => seqById[e.sequence_id]).map(e => outreachCard(e, seqById[e.sequence_id], pe)).join('')}
      ${!enr.length ? `<div class="card"><h2>Outreach</h2><p class="muted" style="margin:0 0 10px">Not in a sequence.</p>${pe.email ? seqs.map(s => `<button class="btn sm ghost" data-enroll="${s.id}">Add to ${esc(s.name)}</button> `).join('') : '<p class="muted">Add an email first.</p>'}</div>` : ''}
      ${emailsCard(emails)}
      ${notesCard(notes, { person_id: id, company_id: pe.company_id })}
    </div>
    <div class="grid">
      <div class="card">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">${pe.email ? `<a class="btn sm ghost" href="mailto:${esc(pe.email)}">Email</a>` : ''}${pe.phone ? `<a class="btn sm ghost" href="tel:${esc(pe.phone)}">Call</a><a class="btn sm ghost" href="sms:${esc(pe.phone)}">Text</a>` : ''}</div>
        <p class="mono muted" style="margin:0 0 12px">${emails.length} email${emails.length === 1 ? '' : 's'}${emails.find(m => m.direction === 'received') ? ' · last heard ' + fmtDate(emails.find(m => m.direction === 'received').sent_at) : ''}</p>
        <dl class="kv">
        <dt>Name</dt><dd><input class="edit" data-f="name" value="${esc(pe.name)}"></dd>
        <dt>Company</dt><dd>${selectHtml('f-company', comps.map(c => c.name), pe.companies?.name)} ${pe.companies ? `<a class="link" style="font-size:12px" href="#/companies/${pe.companies.id}">open</a>` : ''}</dd>
        <dt>Title</dt><dd><input class="edit" data-f="title" value="${esc(pe.title || '')}"></dd>
        <dt>Email</dt><dd><input class="edit" data-f="email" value="${esc(pe.email || '')}"></dd>
        <dt>Phone</dt><dd><input class="edit" data-f="phone" value="${esc(pe.phone || '')}"></dd>
        <dt>About</dt><dd><textarea class="edit" data-f="description">${esc(pe.description || '')}</textarea></dd>
        <dt>Personal opener</dt><dd><textarea class="edit" data-f="personal_opener" placeholder="Used as {{personal_note}} in outreach">${esc(pe.personal_opener || '')}</textarea></dd>
      </dl><button class="link" id="delp" style="margin-top:12px;font-size:12.5px;color:var(--muted)">Delete person</button></div>
      <div class="card"><h2>Deals</h2><div class="rows">${(pe.deal_people || []).map(dp => `<div><a href="#/deals/${dp.deals.id}"><b>${esc(dp.deals.name)}</b></a> ${stagePill(dp.deals.stage)}</div>`).join('') || '<div class="empty">None.</div>'}</div></div>
    </div>
  </div>`;
  $('#delp', v).onclick = () => deletePerson(pe);
  $$('.edit[data-f]', v).forEach(el => el.onchange = async () => { await q(sb.from('people').update({ [el.dataset.f]: el.value || null }).eq('id', id)); toast('Saved'); });
  $('#f-company').onchange = async (e) => { await q(sb.from('people').update({ company_id: comps.find(c => c.name === e.target.value)?.id || null }).eq('id', id)); toast('Saved'); };
  $$('[data-enroll]', v).forEach(b => b.onclick = async () => { await q(sb.from('enrollments').insert({ sequence_id: b.dataset.enroll, person_id: id })); toast('Added to outreach'); personPage(id); });
  bindEnrollActions(v, () => personPage(id));
  bindNotes(v, () => personPage(id));
}

function outreachCard(e, seq, person) {
  const steps = stepsOf(seq);
  const n = nextSend(e, seq);
  let at = e.last_sent_at ? new Date(e.last_sent_at) : null;
  return `<div class="card"><h2>${esc(seq.name)}<span class="pill ${e.status === 'replied' ? 'dark' : e.status === 'active' ? 'sage' : ''}" style="margin-left:auto">${esc(e.status)}</span></h2>
    <div class="tl">${steps.map((s, i) => {
      const done = i < e.steps_sent, isNext = n && n.step.id === s.id;
      return `<div class="st ${done ? 'done' : ''} ${isNext ? 'next' : ''}"><b>Step ${s.position}</b> <span class="muted">${esc(fill(s.subject, person, e))}</span>
        <div class="mono muted" style="font-size:10.5px">${done ? 'Sent' + (i === e.steps_sent - 1 && at ? ' ' + fmtDateLong(at) : '') : isNext ? 'Next · ' + fmtDateLong(n.at) : `Waits ${s.wait_business_days} business days`}</div></div>`;
    }).join('')}</div>
    <label class="mono muted" style="display:block;margin:6px 0 4px">Personal note for this send</label>
    <textarea class="input" data-note="${e.id}" placeholder="Leave blank to use their personal opener" style="width:100%;min-height:64px">${esc(e.personal_note || '')}</textarea>
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      ${e.status === 'active' ? `<button class="btn sm ghost" data-st="${e.id}:paused">Pause</button><button class="btn sm ghost" data-st="${e.id}:replied">Mark replied</button>` : ''}
      ${e.status === 'paused' ? `<button class="btn sm ghost" data-st="${e.id}:active">Resume</button>` : ''}
      ${e.status !== 'exited' ? `<button class="btn sm ghost" data-st="${e.id}:exited">Remove from sequence</button>` : ''}
      <button class="btn sm ghost" data-prev="${e.id}">Preview next email</button>
    </div><div data-pv="${e.id}"></div></div>`;
}
function bindEnrollActions(v, reload) {
  $$('[data-st]', v).forEach(b => b.onclick = async () => { const [id, status] = b.dataset.st.split(':'); await q(sb.from('enrollments').update({ status }).eq('id', id)); toast('Updated'); reload(); });
  $$('[data-note]', v).forEach(t => t.onchange = async () => { await q(sb.from('enrollments').update({ personal_note: t.value || null }).eq('id', t.dataset.note)); toast('Note saved'); });
  $$('[data-prev]', v).forEach(b => b.onclick = async () => {
    const [e] = await q(sb.from('enrollments').select('*, people(*, companies(name)), sequences(*, sequence_steps(*))').eq('id', b.dataset.prev));
    const steps = stepsOf(e.sequences); const s = steps[Math.min(e.steps_sent, steps.length - 1)];
    $(`[data-pv="${e.id}"]`, v).innerHTML = `<div class="preview" style="margin-top:12px"><b>To:</b> ${esc(e.people.email || '(no email)')}\n<b>Subject:</b> ${esc(fill(s.subject, e.people, e))}\n\n${esc(plain(fill(s.body, e.people, e)))}</div>`;
  });
}

/* ---------- outreach ---------- */
async function outreach() {
  const v = shell('outreach', 'Outreach');
  const [all, enr] = await Promise.all([db.sequences(), db.enrollments()]);
  if (!v.isConnected) return;
  const showArch = sessionStorage.getItem('seqArch') === '1';
  const archived = all.filter(s => s.archived_at), seqs = showArch ? archived : all.filter(s => !s.archived_at);
  v.innerHTML = `<div class="banner"><span class="pill">Gmail connected</span><span>HQ sends from hello@ and logs every email with your contacts. Each sequence has its own on/off switch.</span></div>
  ${showArch ? `<div class="toolbar"><b>Archived sequences</b><button class="link" id="arch">Back to active</button></div>` : ''}
  <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">${seqs.map(s => {
    const mine = enr.filter(e => e.sequence_id === s.id);
    const c = (st) => mine.filter(e => e.status === st).length;
    return `<div class="card seqcard" style="cursor:pointer" data-go="#/outreach/${s.id}"><h2>${esc(s.name)}<span class="mono">${plural(stepsOf(s).length, 'step')}</span></h2>
      <div style="display:flex;gap:18px;margin-top:6px">
        <div><div style="font-size:26px;font-weight:800">${c('active')}</div><div class="mono muted">Active</div></div>
        <div><div style="font-size:26px;font-weight:800">${c('replied')}</div><div class="mono muted">Replied</div></div>
        <div><div style="font-size:26px;font-weight:800">${c('finished') + c('exited')}</div><div class="mono muted">Done</div></div>
      </div><p class="muted" style="margin:12px 0 0;font-size:13px">${s.archived_at ? 'Archived' : s.sending_enabled ? '<b style="color:var(--forest)">Sending on</b>' : 'Sending off'} · signs as ${esc(s.from_name || s.sender)}</p>
      <button class="kebab" data-menu="${s.id}" aria-label="Sequence options"><svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg></button></div>`; }).join('') || `<div class="empty">${showArch ? 'Nothing archived.' : 'No sequences yet.'}</div>`}</div>
  ${!showArch && archived.length ? `<button class="link" id="arch" style="margin-top:16px">Show archived (${archived.length})</button>` : ''}`;
  bindGo(v);
  const a = $('#arch', v); if (a) a.onclick = () => { sessionStorage.setItem('seqArch', showArch ? '0' : '1'); outreach(); };
  $$('[data-menu]', v).forEach(btn => btn.onclick = (e) => { e.stopPropagation(); seqMenu(btn, all.find(x => x.id === btn.dataset.menu), enr.filter(x => x.sequence_id === btn.dataset.menu)); });
}

function seqMenu(btn, seq, enr) {
  document.querySelector('.popmenu')?.remove();
  const live = enr.filter(e => e.status === 'active').length;
  const m = document.createElement('div'); m.className = 'popmenu';
  m.innerHTML = `<button data-a="dup"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2M14 11v6M11 14h6"/></svg>Duplicate sequence</button>
    <button data-a="arch"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/></svg>${seq.archived_at ? 'Unarchive sequence' : 'Archive sequence'}</button>
    <hr><button data-a="del" class="danger"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>Delete sequence</button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect(), w = 240;
  m.style.top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 10) + scrollY + 'px';
  m.style.left = Math.max(10, Math.min(r.right - w, innerWidth - w - 10)) + 'px';
  const close = (ev) => { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', close, true); } };
  setTimeout(() => document.addEventListener('click', close, true));
  const other = seq.sender && seq.sender !== me() && (seq.sending_enabled || live);
  const ok = () => !other || confirmBox(`This is ${seq.sender}'s sequence. ${seq.sending_enabled ? 'Sending is on' : 'Sending is off'} and ${live} ${live === 1 ? 'person is' : 'people are'} active in it. Go ahead?`);
  m.onclick = async (ev) => {
    const b = ev.target.closest('[data-a]'); if (!b) return; m.remove();
    if (b.dataset.a === 'dup') {
      const [n] = await q(sb.from('sequences').insert({ name: 'Copy of ' + seq.name, sender: seq.sender, from_name: seq.from_name, signature: seq.signature, wait_unit: seq.wait_unit, respect_window: seq.respect_window, sending_enabled: false }).select());
      const steps = stepsOf(seq).map(x => ({ sequence_id: n.id, position: x.position, wait_business_days: x.wait_business_days, subject: x.subject, body: x.body }));
      if (steps.length) await q(sb.from('sequence_steps').insert(steps));
      toast('Duplicated. Nobody is enrolled and sending is off.'); location.hash = '#/outreach/' + n.id;
    } else if (b.dataset.a === 'arch') {
      if (seq.archived_at) { await q(sb.from('sequences').update({ archived_at: null }).eq('id', seq.id)); toast('Unarchived'); return outreach(); }
      if (!ok()) return;
      if (live && !confirmBox(`Archiving turns sending off, so the ${live} active ${live === 1 ? 'person' : 'people'} in it won't get their remaining emails. Archive it?`)) return;
      await q(sb.from('sequences').update({ archived_at: new Date().toISOString(), sending_enabled: false }).eq('id', seq.id));
      toast('Archived. Find it under Show archived.'); outreach();
    } else if (b.dataset.a === 'del') {
      if (!ok()) return;
      const sent = enr.filter(e => e.steps_sent > 0).length;
      dangerModal(`Delete ${seq.name}?`, [plural(stepsOf(seq).length, 'email step'), enr.length && `${plural(enr.length, 'person').replace('persons', 'people')} enrolled in it${live ? ` (${live} still active, so their remaining emails won't send)` : ''}`].filter(Boolean),
        (sent ? 'Emails that already went out stay logged on each company. ' : '') + 'The people themselves aren\'t deleted. To keep it without it cluttering Outreach, archive it instead.', async () => {
          await q(sb.from('sequences').delete().eq('id', seq.id)); toast(seq.name + ' deleted'); outreach();
        });
    }
  };
}

async function sequencePage(id) {
  const v = shell('outreach', 'Sequence');
  const [[seq], enr, ppl] = await Promise.all([
    q(sb.from('sequences').select('*, sequence_steps(*)').eq('id', id)),
    q(sb.from('enrollments').select('*, people(id,name,email,personal_opener,companies(name))').eq('sequence_id', id)),
    db.people()
  ]);
  if (!v.isConnected) return;
  if (!seq) { v.innerHTML = '<p>Not found.</p>'; return; }
  setTitle(seq.name);
  const steps = stepsOf(seq);
  const tab = sessionStorage.getItem('seqTab') || 'people';
  // Status filter: active, replied, unsubscribed, bounced, paused, finished, other stopped
  const stateOf = (e) => e.status === 'exited' ? (/unsub/i.test(e.last_error || '') ? 'unsubscribed' : /bounce/i.test(e.last_error || '') ? 'bounced' : 'stopped') : e.status;
  const STATES = [['active','Active'],['replied','Replied'],['unsubscribed','Unsubscribed'],['bounced','Bounced'],['paused','Paused'],['finished','Finished, no reply'],['stopped','Stopped']];
  const fkey = 'seqFilter:' + id, filt = sessionStorage.getItem(fkey) || '';
  const counts = {}; enr.forEach(e => { const k = stateOf(e); counts[k] = (counts[k] || 0) + 1; });
  const skey = 'seqSort', sort = sessionStorage.getItem(skey) || 'next', sdir = sessionStorage.getItem(skey + 'Dir') === '-1' ? -1 : 1;
  const byP = (a, b) => a.e.people.name.localeCompare(b.e.people.name);
  const SCMP = { next: (a, b) => (a.n?.at || 9e15) - (b.n?.at || 9e15) || byP(a, b), person: byP,
    company: (a, b) => (a.e.people.companies?.name || '~').localeCompare(b.e.people.companies?.name || '~') || byP(a, b),
    status: (a, b) => stateOf(a.e).localeCompare(stateOf(b.e)) || byP(a, b), sent: (a, b) => a.e.steps_sent - b.e.steps_sent || byP(a, b) };
  const rows = enr.filter(e => !filt || stateOf(e) === filt).map(e => ({ e, n: nextSend(e, seq) })).sort((a, b) => sdir * (SCMP[sort] || SCMP.next)(a, b));
  // Either of you can edit; editing the other person's live sequence asks once per visit.
  const owner = seq.sender, live = enr.filter(e => e.status === 'active').length;
  let okd = !owner || owner === me() || (!seq.sending_enabled && !live);
  const guard = () => okd || (okd = confirmBox(`This is ${owner}'s sequence. ${seq.sending_enabled ? 'Sending is on' : 'Sending is off'} and ${live} ${live === 1 ? 'person is' : 'people are'} active in it. Save your change anyway?`));
  v.innerHTML = `<div class="crumb"><a href="#/outreach">Outreach</a> / ${esc(seq.name)}</div>
  <div class="card" style="display:flex;gap:14px;align-items:center;margin-bottom:16px">
    <label class="switch"><input type="checkbox" id="sendsw" ${seq.sending_enabled ? 'checked' : ''}><span></span></label>
    <div style="flex:1"><b>${seq.sending_enabled ? 'Sending is on' : 'Sending is off'}</b>${owner ? ` <span class="pill">${esc(owner)}'s</span>` : ''}<div class="muted" style="font-size:13px">${seq.sending_enabled ? `Sends from hello@ as ${esc(seq.from_name || seq.sender)}${seq.respect_window ? ', 9 to 5 Central on business days' : ', any time (test mode)'}. Stops when someone replies.` : 'Nothing sends. Turn it on when you\'re ready.'}${seq.updated_by ? `<span class="mono" style="display:block;margin-top:4px;font-size:10.5px">Last changed by ${esc(seq.updated_by)} · ${fmtDateLong(seq.updated_at)}</span>` : ''}</div></div></div>
  <div class="tabs"><button data-tab="people" class="${tab === 'people' ? 'on' : ''}">People (${enr.length})</button><button data-tab="emails" class="${tab === 'emails' ? 'on' : ''}">Emails (${steps.length})</button></div>
  <div id="tp"></div>
  <button class="link" id="delseq" style="margin-top:22px;font-size:12.5px;color:var(--muted)">Delete this sequence</button>`;
  const tp = $('#tp', v);
  $('#delseq', v).onclick = () => {
    if (!guard()) return;
    const sent = enr.filter(e => e.steps_sent > 0).length;
    dangerModal(`Delete ${seq.name}?`, [plural(steps.length, 'email step'), enr.length && `${plural(enr.length, 'person').replace('persons', 'people')} enrolled in it${live ? ` (${live} still active, so their remaining emails won't send)` : ''}`].filter(Boolean),
      sent ? `Emails that already went out stay logged on each company. The people themselves aren't deleted.` : 'The people themselves aren\'t deleted.', async () => {
        await q(sb.from('sequences').delete().eq('id', id));
        toast(seq.name + ' deleted'); location.hash = '#/outreach';
      });
  };
  if (tab === 'people') {
    const enrolled = new Set(enr.map(e => e.person_id));
    tp.innerHTML = `<div class="toolbar"><select id="add" style="min-width:300px"><option value="">+ Enroll someone…</option>${ppl.filter(p => p.email && !enrolled.has(p.id)).map(p => `<option value="${p.id}">${esc(p.name)}${p.companies ? ' · ' + esc(p.companies.name) : ''}</option>`).join('')}</select>
      <select id="filt" aria-label="Show"><option value="">Everyone (${enr.length})</option>${STATES.filter(([k]) => counts[k] || k === filt).map(([k, l]) => `<option value="${k}" ${k === filt ? 'selected' : ''}>${l} (${counts[k] || 0})</option>`).join('')}</select>
      ${filt ? '<button class="link" id="clearf" style="font-size:13px">Show everyone</button>' : ''}</div>
    <table class="resp"><thead><tr><th data-sort="person">Person</th><th data-sort="status">Status</th><th data-sort="sent">Sent</th><th data-sort="next">Next email</th><th></th></tr></thead><tbody>
    ${rows.map(({ e, n }) => `<tr><td><a href="#/people/${e.people.id}"><b>${esc(e.people.name)}</b></a><div class="muted" style="font-size:12px">${esc(e.people.companies?.name || '')}${e.enrolled_by ? ' · added by ' + esc(e.enrolled_by) : ''}</div></td>
      <td><span class="pill ${e.status === 'replied' ? 'dark' : e.status === 'active' ? 'sage' : ''}">${esc(stateOf(e))}</span></td>
      <td data-l="Sent">${e.steps_sent} of ${steps.length}${e.last_error ? `<div style="color:var(--error);font-size:12px">${esc(e.last_error)}</div>` : ''}</td>
      <td data-l="Next email">${n ? `Step ${n.step.position} · ${fmtDateLong(n.at)}` : '<span class="muted">—</span>'}</td>
      <td style="white-space:nowrap">${e.status === 'active' ? `<button class="btn sm ghost" data-st="${e.id}:replied">Replied</button> <button class="btn sm ghost" data-st="${e.id}:paused">Pause</button>` : e.status === 'paused' ? `<button class="btn sm ghost" data-st="${e.id}:active">Resume</button>` : ''}</td></tr>`).join('')}
    ${rows.length ? '' : `<tr><td class="empty" colspan="5">Nobody here${filt ? ' with that status' : ' yet'}.</td></tr>`}
    </tbody></table>`;
    $('#filt', tp).onchange = (e) => { sessionStorage.setItem(fkey, e.target.value); sequencePage(id); };
    sortMarks(tp, sort, sdir);
    $$('th[data-sort]', tp).forEach(th => th.onclick = () => { const k = th.dataset.sort; sessionStorage.setItem(skey + 'Dir', k === sort ? String(-sdir) : '1'); sessionStorage.setItem(skey, k); sequencePage(id); });
    const cf = $('#clearf', tp); if (cf) cf.onclick = () => { sessionStorage.removeItem(fkey); sequencePage(id); };
    $('#add', tp).onchange = async (e) => { if (!e.target.value) return; if (!guard()) { e.target.value = ''; return; } await q(sb.from('enrollments').insert({ sequence_id: id, person_id: e.target.value })); toast('Enrolled'); sequencePage(id); };
    bindEnrollActions(tp, () => sequencePage(id));
  } else {
    const sample = enr.find(e => e.people.personal_opener)?.people || enr[0]?.people || { name: 'Jordan Sample', companies: { name: 'Sample Co.' } };
    tp.innerHTML = `<div class="grid g2"><div>${steps.map((s, i) => `
      ${i ? `<div class="wait">Wait <input type="number" min="0" value="${s.wait_business_days}" data-wait="${s.id}"> business days</div>` : '<div class="wait">Sends 10 minutes after enrollment (time to fix a name or opener)</div>'}
      <div class="step"><div class="hd"><b>Step ${s.position}</b>${s.updated_by ? `<span class="mono muted" style="font-size:10.5px;margin-left:10px">Edited by ${esc(s.updated_by)} · ${fmtDate(s.updated_at)}</span>` : ''}<span class="sp" style="flex:1"></span><button class="btn sm ghost" data-pv="${s.id}">Preview</button></div>
        <input value="${esc(s.subject)}" data-subj="${s.id}" aria-label="Subject">
        <textarea data-body="${s.id}" aria-label="Email body" style="margin-top:8px">${esc(s.body)}</textarea>
        <p class="vars">Click to insert: <code>{{first_name}}</code> <code>{{company}}</code> <code>{{personal_note}}</code></p></div>`).join('')}</div>
      <div><div class="card" style="position:sticky;top:20px"><h2>Preview<span class="mono">${esc(sample.name)}</span></h2><div class="preview" id="pvbox">Pick a step to preview.</div></div></div></div>`;
    let lastBody = null;
    const orig = (el) => steps.find(x => x.id === (el.dataset.subj || el.dataset.body || el.dataset.wait));
    const blocked = (el, k) => { if (guard()) return false; el.value = orig(el)[k]; return true; };
    $$('[data-subj]', tp).forEach(el => el.onchange = async () => { if (blocked(el, 'subject')) return; await q(sb.from('sequence_steps').update({ subject: el.value }).eq('id', el.dataset.subj)); toast('Saved'); });
    $$('[data-body]', tp).forEach(el => { el.onfocus = () => lastBody = el; el.onchange = async () => { if (blocked(el, 'body')) return; await q(sb.from('sequence_steps').update({ body: el.value }).eq('id', el.dataset.body)); toast('Saved'); }; });
    $$('[data-wait]', tp).forEach(el => el.onchange = async () => { if (blocked(el, 'wait_business_days')) return; await q(sb.from('sequence_steps').update({ wait_business_days: Number(el.value) }).eq('id', el.dataset.wait)); toast('Saved'); });
    $$('.vars code', tp).forEach(c => c.onclick = () => { const t = lastBody || c.closest('.step').querySelector('textarea'); const p = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, p) + c.textContent + t.value.slice(p); t.focus(); t.dispatchEvent(new Event('change')); });
    $$('[data-pv]', tp).forEach(b => b.onclick = () => { const s = steps.find(x => x.id === b.dataset.pv); const subj = $(`[data-subj="${s.id}"]`, tp).value, body = $(`[data-body="${s.id}"]`, tp).value;
      $('#pvbox', tp).innerHTML = `<b>Subject:</b> ${esc(fill(subj, sample, null))}\n\n${esc(plain(fill(body, sample, null)))}`; });
  }
  $$('[data-tab]', v).forEach(b => b.onclick = () => { sessionStorage.setItem('seqTab', b.dataset.tab); sequencePage(id); });
  $('#sendsw', v).onchange = async (e) => {
    const on = e.target.checked;
    if (on && !guard()) { e.target.checked = false; return; }
    if (on && !confirmBox(`Turn sending on for ${seq.name}? HQ will email everyone active in it from hello@ when their next step is due.`)) { e.target.checked = false; return; }
    await q(sb.from('sequences').update({ sending_enabled: on }).eq('id', id)); toast(on ? 'Sending on' : 'Sending off'); sequencePage(id);
  };
}

/* ---------- meetings: edit, cancel, delete ---------- */
// Keep the client's Google content calendar in step with post dates (fire and forget; a 15-minute cron also catches up).
function calSync(companyId) {
  if (!companyId) return;
  fetch(SUPABASE_URL + '/functions/v1/content-calendar', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ company_id: companyId }) }).catch(() => {});
}
async function meetingApi(body) {
  const r = await fetch(SUPABASE_URL + '/functions/v1/booking', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ staff: true, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || j.error || 'Something went wrong');
  return j;
}
function meetingRow(b, withCompany = false) {
  const future = b.status === 'booked' && new Date(b.ends_at) > new Date();
  const cal = b.source === 'calendar';
  const acts = cal ? `<button class="link" data-mrm="${b.id}">Remove from HQ</button>`
    : future ? `<button class="link" data-medit="${b.id}">Edit</button><button class="link" data-mcan="${b.id}">Cancel</button>${b.manage_token ? `<button class="link" data-copy="https://hq.storygrain.co/meet/m/${b.manage_token}">Copy their reschedule link</button>` : ''}`
    : `<button class="link" data-mdel="${b.id}">Delete</button>`;
  return `<div class="mtg"><b>${fmtD(b.starts_at)} · ${fmtT(b.starts_at)}</b> ${b.status !== 'booked' ? `<span class="pill warn">${esc(b.status)}</span>` : future ? '<span class="pill sage">Upcoming</span>' : ''}${cal ? ' <span class="pill">From calendar</span>' : ''}
    <div class="muted" style="font-size:13px">${esc(cal ? (b.title || b.name || '') : b.name || '')}${withCompany && b.companies ? ` · <a href="#/companies/${b.companies.id}">${esc(b.companies.name)}</a>` : ''}${b.meet_url ? ` · Video call · <a href="${esc(b.meet_url)}" target="_blank" rel="noopener">Join</a>` : b.address ? ' · ' + esc(b.address) : ''}</div>
    <div class="macts">${acts}</div></div>`;
}
function bindMeetings(v, books, reload) {
  const find = (id) => books.find(x => x.id === id);
  $$('.mtg [data-copy]', v).forEach(el => el.onclick = async () => { try { await navigator.clipboard.writeText(el.dataset.copy); toast('Link copied'); } catch { prompt('Copy this link', el.dataset.copy); } });
  $$('[data-medit]', v).forEach(el => el.onclick = () => editMeeting(find(el.dataset.medit), reload));
  $$('[data-mcan]', v).forEach(el => el.onclick = () => cancelMeeting(find(el.dataset.mcan), reload));
  $$('[data-mdel]', v).forEach(el => el.onclick = () => { const b = find(el.dataset.mdel);
    dangerModal(`Delete the ${fmtD(b.starts_at)} meeting with ${b.name}?`, [], 'It already happened or was cancelled, so nobody gets notified. Mileage logged for it stays.', async () => { await meetingApi({ id: b.id, action: 'delete' }); toast('Meeting deleted'); reload(); }); });
  $$('[data-mrm]', v).forEach(el => el.onclick = async () => { const b = find(el.dataset.mrm);
    if (!confirmBox(`Hide "${b.title || b.name}" from HQ? It stays on Google Calendar.`)) return;
    try { await meetingApi({ id: b.id, action: 'delete' }); toast('Removed from HQ'); reload(); } catch (e) { toast(e.message); } });
}
function editMeeting(b, reload) {
  const st = new Date(b.starts_at), mins = Math.round((new Date(b.ends_at) - st) / 60e3);
  const ymd = st.toLocaleDateString('en-CA', { timeZone: CT }), hm = st.toLocaleTimeString('en-GB', { timeZone: CT, hour: '2-digit', minute: '2-digit' });
  const lens = [...new Set([15, 30, 45, 60, 90, 120, mins])].sort((a, z) => a - z);
  modal(`<h2>Edit meeting with ${esc(b.name)}</h2>
    <form id="em"><div class="f2"><div><label>Date</label><input class="input" type="date" id="em-d" value="${ymd}" required></div><div><label>Time (Central)</label><input class="input" type="time" id="em-t" value="${hm}" step="300" required></div></div>
    <label>Length</label><select class="input" id="em-l">${lens.map(n => `<option value="${n}" ${n === mins ? 'selected' : ''}>${n < 60 ? n + ' min' : (n / 60) + (n === 60 ? ' hour' : ' hours')}</option>`).join('')}</select>
    <label>Where</label><input class="input" id="em-a" value="${esc(b.address || '')}" placeholder="Address, or leave blank">
    <label class="chk" style="margin-top:12px"><input type="checkbox" id="em-n" checked> Email ${esc(b.name.split(' ')[0])} the updated invite</label>
    <div class="act"><button type="button" class="btn ghost" id="cx">Never mind</button><button class="btn" id="go">Save</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#em', s).onsubmit = async (e) => { e.preventDefault(); const go = $('#go', s); go.disabled = true; go.textContent = 'Saving…';
      const start = ctToIso($('#em-d', s).value, $('#em-t', s).value);
      try { await meetingApi({ id: b.id, action: 'update', start, minutes: Number($('#em-l', s).value), address: $('#em-a', s).value, notify: $('#em-n', s).checked });
        s.remove(); toast('Meeting updated'); reload(); }
      catch (err) { go.disabled = false; go.textContent = 'Save'; toast(err.message); } };
  });
}
function cancelMeeting(b, reload) {
  modal(`<h2>Cancel the ${fmtD(b.starts_at)} meeting?</h2><p class="muted" style="margin-top:-6px">With ${esc(b.name)} at ${fmtT(b.starts_at)}. It comes off the Storygrain calendar and a note goes on the company.</p>
    <form id="cm"><label>Why? (optional, just for you)</label><input class="input" id="cm-r" placeholder="They asked to push it to January">
    <label class="chk" style="margin-top:12px"><input type="checkbox" id="cm-n" checked> Email ${esc(b.name.split(' ')[0])} the cancellation</label>
    <div class="act"><button type="button" class="btn ghost" id="cx">Keep it</button><button class="btn danger" id="go">Cancel meeting</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#cm', s).onsubmit = async (e) => { e.preventDefault(); const go = $('#go', s); go.disabled = true; go.textContent = 'Cancelling…';
      try { await meetingApi({ id: b.id, action: 'cancel', reason: $('#cm-r', s).value, notify: $('#cm-n', s).checked }); s.remove(); toast('Meeting cancelled'); reload(); }
      catch (err) { go.disabled = false; go.textContent = 'Cancel meeting'; toast(err.message); } };
  });
}
// A date and time typed in Central, whatever time zone the device is in.
function ctToIso(ymd, hm) {
  const guess = new Date(`${ymd}T${hm}:00Z`);
  const ct = new Date(guess.toLocaleString('en-US', { timeZone: CT }));
  const utc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() + (utc - ct)).toISOString();
}

/* ---------- schedule ---------- */
const CT = 'America/Chicago';
const fmtT = (d) => new Date(d).toLocaleTimeString('en-US', { timeZone: CT, hour: 'numeric', minute: '2-digit' });
const fmtD = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: CT, weekday: 'short', month: 'short', day: 'numeric' });
const MEET_URL = (t) => `https://hq.storygrain.co/meet/${t}`;
async function schedule() {
  const v = shell('schedule', 'Schedule');
  const now = new Date().toISOString();
  const [wins, books] = await Promise.all([
    q(sb.from('availability_windows').select('*').gte('ends_at', now).order('starts_at')),
    q(sb.from('bookings').select('*, companies(id,name)').gte('ends_at', now).eq('status', 'booked').order('starts_at')),
  ]);
  if (!v.isConnected) return;
  const winDays = [...new Set(wins.map(w => fmtD(w.starts_at)))];
  const days = [...Array(14)].map((_, i) => new Date(Date.now() + (i + 1) * 864e5)).filter(d => !['Sat', 'Sun'].includes(d.toLocaleDateString('en-US', { weekday: 'short', timeZone: CT })));
  v.innerHTML = `<div style="display:flex;justify-content:flex-end;gap:12px;align-items:center;margin-bottom:14px"><span class="muted" style="font-size:13px">For someone who isn't in HQ yet</span><button class="btn sm" id="genlink">${icon('schedule').replace('<svg', '<svg width="15" height="15"')} Booking link</button></div><div class="grid g2">
    <div class="card"><h2>Open times for booking<span class="mono">${winDays.length} days</span></h2>
      <p class="muted" style="margin:0 0 12px;font-size:13.5px">Prospects can book inside these times, with 24 hours' notice and an hour clear around each meeting.</p>
      <form id="wf" style="display:grid;grid-template-columns:1.4fr 1fr 1fr auto;gap:8px;align-items:end">
        <div><label class="mono muted" for="wd">Day</label><select class="input" id="wd" style="width:100%">${days.map(d => `<option value="${d.toLocaleDateString('en-CA', { timeZone: CT })}">${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: CT })}</option>`).join('')}</select></div>
        <div><label class="mono muted" for="ws">From</label><input class="input" id="ws" type="time" value="09:00" style="width:100%"></div>
        <div><label class="mono muted" for="we">To</label><input class="input" id="we" type="time" value="16:00" style="width:100%"></div>
        <button class="btn">Add</button></form>
      <div class="rows" style="margin-top:14px">${wins.map(w => `<div style="display:flex;align-items:center;gap:10px"${winDays.indexOf(fmtD(w.starts_at)) >= 3 ? ' data-morewin hidden' : ''}><b style="flex:1">${fmtD(w.starts_at)}</b><span>${fmtT(w.starts_at)} – ${fmtT(w.ends_at)}</span><button class="btn sm ghost" data-delw="${w.id}" aria-label="Remove">Remove</button></div>`).join('') || '<div class="empty">No open times yet. Add the windows that work for both of you.</div>'}</div>
      ${winDays.length > 3 ? `<button class="btn sm ghost" id="winmore" aria-expanded="false" style="margin-top:10px;width:100%">See all ${winDays.length} days</button>` : ''}
    </div>
    <div class="card"><h2>Booked meetings<span class="mono">${books.length}</span></h2><div class="rows">
      ${books.map(b => meetingRow(b, true)).join('') || '<div class="empty">Nothing booked yet.</div>'}</div></div></div>`;
  bindMeetings(v, books, schedule);
  $('#genlink', v).onclick = () => bookingLink(null, null, '', null);
  $('#wf', v).onsubmit = async (e) => {
    e.preventDefault();
    const day = $('#wd', v).value, s = $('#ws', v).value, en = $('#we', v).value;
    const startIso = ctToIso(day, s), endIso = ctToIso(day, en);
    if (new Date(endIso) <= new Date(startIso)) return toast('End has to be after start');
    await q(sb.from('availability_windows').insert({ starts_at: startIso, ends_at: endIso }));
    toast('Added'); schedule();
  };
  $$('[data-delw]', v).forEach(b => b.onclick = async () => { await q(sb.from('availability_windows').delete().eq('id', b.dataset.delw)); schedule(); });
  const more = $('#winmore', v);
  if (more) more.onclick = () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    $$('[data-morewin]', v).forEach(r => { r.hidden = !open; });
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? 'Show less' : `See all ${winDays.length} days`;
  };
}
// Step 1: optionally limit the link to a first and last day. Blank means every open day.
function bookingLink(dealId, personId, personEmail, companyName) {
  const today = ymdOf(new Date());
  modal(`<h2>${companyName ? 'Booking link for ' + esc(companyName) : 'Booking link'}</h2><form id="brf">
    <p class="muted" style="font-size:13px;margin:0 0 12px">Which days can they pick from? Leave both blank to offer every open day.</p>
    <div class="rangepick"><div><label for="br-a">First day</label><input class="input" id="br-a" type="date" min="${today}"></div>
    <div><label for="br-b">Last day</label><input class="input" id="br-b" type="date" min="${today}"></div></div>
    <p class="muted" id="br-msg" style="font-size:12.5px;margin:8px 0 0"></p>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Make the link</button></div></form>`, (s) => {
    const a = $('#br-a', s), b = $('#br-b', s), msg = $('#br-msg', s);
    const say = () => {
      if (a.value) b.min = a.value;
      if (a.value && b.value && b.value < a.value) b.value = a.value;
      const f = (v) => new Date(v + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      msg.textContent = a.value && b.value ? `They'll only see times from ${f(a.value)} through ${f(b.value)}.` : a.value ? `They'll see times from ${f(a.value)} on.` : b.value ? `They'll see times through ${f(b.value)}.` : '';
    };
    a.onchange = b.onchange = say;
    $('#cx', s).onclick = () => s.remove();
    $('#brf', s).onsubmit = (e) => { e.preventDefault(); s.remove(); makeBookingLink(dealId, personId, personEmail, companyName, a.value || null, b.value || null); };
  });
}
async function makeBookingLink(dealId, personId, personEmail, companyName, from, to) {
  const row = { deal_id: dealId, person_id: personId || null, label: companyName, range_start: from, range_end: to };
  // a link limited to later days stays open until its last day
  if (to && new Date(to + 'T23:59') > new Date(Date.now() + 14 * 864e5)) row.expires_at = new Date(to + 'T23:59').toISOString();
  const [link] = await q(sb.from('booking_links').insert(row).select());
  const url = MEET_URL(link.token);
  const { count } = await sb.from('availability_windows').select('id', { count: 'exact', head: true }).gte('ends_at', new Date().toISOString());
  modal(`<h2>${companyName ? 'Booking link for ' + esc(companyName) : 'Booking link'}</h2>
    ${!count ? `<p style="color:var(--error)">No open times are set yet, so the link will show nothing. <a href="#/schedule">Add times first.</a></p>` : ''}
    <input class="input" id="bl" value="${url}" readonly onclick="this.select()">
    ${from || to ? `<p style="font-size:13px;margin:8px 0 0"><b>Days:</b> ${from ? new Date(from + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Today'} to ${to ? new Date(to + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'any open day'}</p>` : ''}
    <p class="muted" style="font-size:13px">${row.expires_at ? 'Works through its last day' : 'Works for 2 weeks'}. When they book, the invite goes to their calendar and the Storygrain calendar, and ${dealId ? 'this deal updates itself' : 'HQ adds their business, contact and deal (or finds the ones already there)'}.</p>
    <div class="act"><a class="btn ghost" href="mailto:${esc(personEmail || '')}?subject=${encodeURIComponent('Pick a time to meet')}&body=${encodeURIComponent('Here\'s a link to grab a time that works for you: ' + url)}">Email it</a><button class="btn" id="cp">Copy link</button></div>`, (m) => {
    $('#cp', m).onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Copied'); } catch { $('#bl', m).select(); } };
  });
}

// A booking link for a client's shoot day. Same open times and calendar as meetings, so nothing double-books.
function shootLink(co, pt, onDone) {
  const ppl = co.people.filter(x => x.email);
  const def = pt.users.find(u => u.active)?.email;
  modal(`<h2>Schedule a shoot</h2><form id="slf">
    <div style="display:grid;grid-template-columns:1fr 2fr;gap:10px"><div><label>Hours</label><input class="input" id="sl-h" type="number" step="0.5" min="1" max="10" value="${pt.plan?.shoot_hours || 2}"></div>
    <div><label>Who's booking</label><select class="input" id="sl-p">${ppl.map(x => `<option value="${x.id}" ${x.email.toLowerCase() === def ? 'selected' : ''}>${esc(x.name)} · ${esc(x.email)}</option>`).join('') || '<option value="">Anyone with the link</option>'}</select></div></div>
    <label class="chk" style="margin-top:14px!important"><input type="checkbox" id="sl-portal" checked> Also show it in their client portal</label>
    <p class="muted" style="font-size:12.5px;margin:8px 0 0">Uses the open times on the Schedule page and skips anything already on the Storygrain calendar. Needs 48 hours' notice. The link works for 2 weeks.</p>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Make the link</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#slf', s).onsubmit = async (e) => { e.preventDefault();
      const hours = Number($('#sl-h', s).value) || 2, pid = $('#sl-p', s).value || null, person = ppl.find(x => x.id === pid);
      const [link] = await q(sb.from('booking_links').insert({ kind: 'shoot', company_id: co.id, person_id: pid, label: co.name + ' shoot', duration_min: Math.round(hours * 60), min_notice_hours: 48, show_in_portal: $('#sl-portal', s).checked }).select());
      const url = MEET_URL(link.token);
      const { count } = await sb.from('availability_windows').select('id', { count: 'exact', head: true }).gte('ends_at', new Date().toISOString());
      s.remove(); onDone?.();
      modal(`<h2>Shoot link for ${esc(co.name)}</h2>${!count ? `<p style="color:var(--error)">No open times are set yet, so the link will show nothing. <a href="#/schedule">Add times first.</a></p>` : ''}
        <input class="input" id="bl" value="${url}" readonly onclick="this.select()">
        <p class="muted" style="font-size:13px">${hours}-hour shoot. When they pick a time it goes on both calendars and shows up as their next shoot in HQ.${link.show_in_portal ? ' It\'s also on their portal Home.' : ''}</p>
        <div class="act"><a class="btn ghost" href="mailto:${esc(person?.email || '')}?subject=${encodeURIComponent('Pick your shoot day')}&body=${encodeURIComponent('Here\'s a link to pick a time for your next Storygrain shoot (' + hours + ' hours): ' + url)}">Email it</a><button class="btn" id="cp">Copy link</button></div>`, (m) => {
        $('#cp', m).onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Copied'); } catch { $('#bl', m).select(); } };
      });
    };
  });
}

/* ---------- tasks ---------- */
async function tasks() {
  const v = shell('tasks', 'Tasks');
  const [t, comps] = await Promise.all([db.tasks(), db.companies()]);
  if (!v.isConnected) return;
  const open = t.filter(x => !x.done), done = t.filter(x => x.done);
  v.innerHTML = `<div class="grid g2"><div>${tasksCard(open, {}, comps)}</div>
    <div class="card"><h2>Done<span class="mono">${done.length}</span></h2><div class="rows">${done.map(taskRow).join('') || '<div class="empty">Nothing yet.</div>'}</div></div></div>`;
  bindTaskChecks(v); bindTaskAdd(v, tasks);
}

/* ---------- forms ---------- */
function modal(html, onMount) {
  const s = document.createElement('div'); s.className = 'scrim';
  s.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  // A window can set s.canClose to stop a click outside or Escape from losing unsaved work.
  const shut = () => { if (s.canClose && !s.canClose()) return false; s.remove(); return true; };
  s.onclick = (e) => { if (e.target === s) shut(); };
  document.addEventListener('keydown', function k(e) { if (!s.isConnected) return document.removeEventListener('keydown', k); if (e.key === 'Escape' && s === [...document.querySelectorAll('.scrim')].pop() && shut()) document.removeEventListener('keydown', k); });
  document.body.appendChild(s); onMount?.(s); $('input,select,textarea', s)?.focus();
  return s;
}
function quickAdd() {
  modal(`<h2>Add something</h2><div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px">
    <button class="btn ghost" data-k="deal">Deal</button><button class="btn ghost" data-k="company">Company</button>
    <button class="btn ghost" data-k="person">Person</button><button class="btn ghost" data-k="task">Task</button></div>`, (s) => {
    $$('[data-k]', s).forEach(b => b.onclick = () => { s.remove(); ({ deal: dealForm, company: companyForm, person: personForm, task: () => location.hash = '#/tasks' })[b.dataset.k](); });
  });
}
async function dealForm(pre = {}) {
  const comps = await db.companies();
  modal(`<h2>New deal</h2><form id="df">
    <label>Deal name</label><input class="input" id="dn" required value="${esc(pre.name || '')}">
    <label>Company</label><select id="dc" required><option value="">Which company?</option>${comps.map(c => `<option value="${c.id}" ${c.id === pre.company_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label>Stage</label>${selectHtml('ds', STAGES, 'Lead', false)}</div><div><label>Package</label>${selectHtml('dp', PACKAGES, 'Undecided')}</div>
    <div><label>Brought in by</label>${selectHtml('do', OWNERS, '')}</div><div><label>Lead source</label>${selectHtml('dl', SOURCES, '')}</div></div>
    <label>Next step</label><textarea id="dx"></textarea>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Create deal</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#df', s).onsubmit = async (e) => { e.preventDefault();
      const [row] = await q(sb.from('deals').insert({ name: $('#dn', s).value, company_id: $('#dc', s).value || null, stage: $('#ds', s).value, package: $('#dp', s).value || null, brought_in_by: $('#do', s).value || null, lead_source: $('#dl', s).value || null, next_step: $('#dx', s).value || null }).select());
      s.remove(); location.hash = '#/companies/' + row.company_id; };
  });
}
function companyForm() {
  modal(`<h2>New company</h2><form id="cf"><label>Name</label><input class="input" id="cn" required>
    <label>Website domain</label><input class="input" id="cd" placeholder="example.com"><label>Location</label><input class="input" id="cl" placeholder="Omaha, NE">
    <label>About</label><textarea id="ca"></textarea>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Create company</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#cf', s).onsubmit = async (e) => { e.preventDefault();
      const nm = $('#cn', s).value.trim(), dom = $('#cd', s).value.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').toLowerCase();
      const all = await db.companies();
      const key = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const dupe = all.find(c => (dom && (c.domain || '').toLowerCase().replace(/^www\./, '') === dom) || key(c.name) === key(nm));
      if (dupe && confirmBox(`${dupe.name} is already in HQ. Open it instead? (Cancel to create a new one anyway)`)) { s.remove(); location.hash = '#/companies/' + dupe.id; return; }
      const [row] = await q(sb.from('companies').insert({ name: $('#cn', s).value, domain: $('#cd', s).value.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null, location: $('#cl', s).value || null, description: $('#ca', s).value || null }).select());
      sb.functions.invoke('enrich', { body: { id: row.id } }).then(() => { if (location.hash === '#/companies/' + row.id) companyPage(row.id); });
      s.remove(); location.hash = '#/companies/' + row.id; };
  });
}
async function personForm(pre = {}) {
  const comps = await db.companies();
  modal(`<h2>New person</h2><form id="pf"><label>Name</label><input class="input" id="pn" required>
    <label>Company</label><select id="pc"><option value="">—</option>${comps.map(c => `<option value="${c.id}" ${c.id === pre.company_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label>Email</label><input class="input" id="pe" type="email"></div><div><label>Title</label><input class="input" id="pt"></div></div>
    <label>Personal opener (for outreach)</label><textarea id="po"></textarea>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Create person</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#pf', s).onsubmit = async (e) => { e.preventDefault();
      const [row] = await q(sb.from('people').insert({ name: $('#pn', s).value, company_id: $('#pc', s).value || null, email: $('#pe', s).value || null, title: $('#pt', s).value || null, personal_opener: $('#po', s).value || null }).select());
      s.remove(); location.hash = '#/people/' + row.id; };
  });
}

/* ---------- search ---------- */
async function openSearch() {
  const [c, p, d] = await Promise.all([db.companies(), db.people(), db.deals()]);
  const items = [...d.map(x => ({ t: x.name, k: 'Deal', h: '#/deals/' + x.id })), ...c.map(x => ({ t: x.name, k: 'Company', h: '#/companies/' + x.id, s: x.domain })), ...p.map(x => ({ t: x.name, k: 'Person', h: '#/people/' + x.id, s: (x.email || '') + ' ' + (x.companies?.name || '') }))];
  modal(`<div class="cmd"><input id="cq" placeholder="Find a deal, company or person"><div class="res" id="cr"></div></div>`, (s) => {
    let sel = 0, list = [];
    const draw = () => { const t = $('#cq', s).value.toLowerCase(); list = items.filter(i => !t || (i.t + ' ' + (i.s || '')).toLowerCase().includes(t)).slice(0, 12); sel = Math.min(sel, list.length - 1);
      $('#cr', s).innerHTML = list.map((i, n) => `<a href="${i.h}" class="${n === sel ? 'on' : ''}"><b>${esc(i.t)}</b><span class="muted" style="font-size:13px">${esc(i.s || '')}</span><span class="mono">${i.k}</span></a>`).join('') || '<p class="muted">No matches.</p>';
      $$('a', s).forEach(a => a.onclick = () => s.remove()); };
    $('#cq', s).oninput = () => { sel = 0; draw(); };
    $('#cq', s).onkeydown = (e) => { if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, list.length - 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); } if (e.key === 'Enter' && list[sel]) { location.hash = list[sel].h; s.remove(); } };
    draw();
  });
}

/* ---------- mileage ---------- */
const DRIVERS = ['Eric', 'Austin'];
let _places = null;
async function places() { return _places ||= await q(sb.from('places').select('*').order('sort')); }
const akey = (a) => String(a || '').trim().toLowerCase().replace(/\s+/g, ' ');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const cleanAddr = (a) => String(a || '').replace(/\n/g, ', ').replace(/,?\s*(united states( of america)?|usa)\s*$/i, '').replace(/[,\s]+(unit|suite|ste|apt|#)\.?\s*[\w-]+/i, '').replace(/\s+/g, ' ').trim();
async function geocodeBrowser(addr) {
  const pl = (await places()).find(p => akey(p.address) === akey(addr) && p.lat != null);
  if (pl) return { lat: pl.lat, lng: pl.lng };
  try {
    const j = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=' + encodeURIComponent(cleanAddr(addr))).then(x => x.json());
    await sleep(1100);
    return j[0] ? { lat: +j[0].lat, lng: +j[0].lon } : null;
  } catch { return null; }
}
let milesQueue = Promise.resolve();
function routeMiles(stops) {
  // one lookup at a time, so the free map services don't throttle us
  const run = async () => {
    try {
      const { data, error } = await sb.functions.invoke('miles', { body: { stops } });
      if (!error && data && data.miles != null) return data.miles;
      if (!error && data && data.missing) return null;
    } catch {}
    const pts = [];
    for (const a of stops) { const g = await geocodeBrowser(a); if (!g) return null; pts.push(g); }
    try {
      const j = await fetch('https://router.project-osrm.org/route/v1/driving/' + pts.map(p => `${p.lng},${p.lat}`).join(';') + '?overview=false').then(x => x.json());
      return j.routes?.[0] ? Math.round(j.routes[0].distance / 1609.344 * 10) / 10 : null;
    } catch { return null; }
  };
  const p = milesQueue.then(run, run); milesQueue = p.catch(() => {}); return p;
}
async function pendingMiles() {
  return q(sb.from('bookings').select('*, deals(id,name,company_id)').eq('status', 'booked').eq('mileage_done', false).lt('ends_at', new Date().toISOString()).order('starts_at'));
}
function owedRow(b) {
  return `<div class="inb"><div style="flex:1;min-width:0"><b>${esc(b.deals?.name || b.name)}</b>
    <div class="muted" style="font-size:13px">${fmtD(b.starts_at)} · ${esc(b.address || 'no address')}</div></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="btn sm" data-logb="${b.id}">Log miles</button><button class="btn sm ghost" data-skipb="${b.id}">Didn't drive</button></div></div>`;
}
function bindOwed(v, owed, reload) {
  $$('[data-logb]', v).forEach(btn => btn.onclick = () => {
    const b = owed.find(x => x.id === btn.dataset.logb);
    tripForm({ date: new Date(b.starts_at).toLocaleDateString('en-CA', { timeZone: CT }), to_address: b.address || '', to_label: b.deals?.name || b.name,
      purpose: `Meeting with ${b.deals?.name || b.name}`, deal_id: b.deal_id, company_id: b.deals?.company_id || null, booking_id: b.id }, reload);
  });
  $$('[data-skipb]', v).forEach(btn => btn.onclick = async () => { await q(sb.from('bookings').update({ mileage_done: true }).eq('id', btn.dataset.skipb)); toast('Marked, no miles'); reload(); });
}
async function tripForm(pre = {}, onDone) {
  const [pl, comps] = await Promise.all([places(), db.companies()]);
  const mine = (w) => pl.filter(p => p.person === w || p.person === 'Both');
  let company = comps.find(c => c.id === pre.company_id) || null, autoPurpose = !pre.purpose;
  const st = { went: pre.booking_id ? ['Eric', 'Austin'] : ['Eric'], together: false, driver: 'Eric', legs: {} };
  DRIVERS.forEach(w => { st.legs[w] = { from: mine(w)[0]?.key || 'other', fromOther: '', back: 'same', backOther: '', miles: '', auto: false }; });
  const placeOpts = (w, val, withSame) => `${withSame ? `<option value="same" ${val === 'same' ? 'selected' : ''}>Same place I started</option>` : ''}${mine(w).map(p => `<option value="${p.key}" ${p.key === val ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}<option value="other" ${val === 'other' ? 'selected' : ''}>Other address</option>`;
  modal(`<h2>${pre.booking_id ? 'Log miles for this meeting' : 'Log a trip'}</h2><form id="tf">
    <label>Business</label><select class="input" id="t-co"><option value="">Somewhere else (type the address)</option>${comps.map(c => `<option value="${c.id}" ${c.id === company?.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <label>Address</label><input class="input" id="t-to" required value="${esc(pre.to_address || company?.address || '')}" placeholder="Street address, city, state">
    <p class="muted" id="t-tonote" style="font-size:12.5px;margin:5px 0 0"></p>
    <div class="f2"><div><label>Date</label><input class="input" type="date" id="t-date" required value="${pre.date || today()}"></div>
    <div><label>Business purpose</label><input class="input" id="t-purpose" required value="${esc(pre.purpose || (company ? 'Meeting with ' + company.name : ''))}" placeholder="Shoot, meeting, gear pickup…"></div></div>
    <label>Who went?</label><div class="seg2">${DRIVERS.map(w => `<label class="chk"><input type="checkbox" value="${w}" data-went ${st.went.includes(w) ? 'checked' : ''}> ${w}</label>`).join('')}</div>
    <div id="t-tog" style="margin-top:8px"></div>
    <div id="t-legs"></div>
    <p class="muted" style="font-size:12.5px;margin:10px 0 0">Miles are a driving-route estimate there and back. Change any number before saving.</p>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn" id="t-save">Save</button></div></form>`, (s) => {
    const drivers = () => st.together && st.went.length > 1 ? [st.driver] : st.went;
    const addr = (w, which) => {
      const l = st.legs[w];
      if (which === 'back' && l.back === 'same') return addr(w, 'from');
      const key = which === 'from' ? l.from : l.back;
      if (key === 'other') return which === 'from' ? l.fromOther : l.backOther;
      return pl.find(p => p.key === key)?.address || '';
    };
    const label = (w, which) => { const l = st.legs[w]; const key = which === 'back' && l.back === 'same' ? l.from : (which === 'from' ? l.from : l.back); return key === 'other' ? null : pl.find(p => p.key === key)?.label; };
    let calcN = 0;
    const calc = async (w) => {
      const to = $('#t-to', s).value.trim(), a = addr(w, 'from'), b = addr(w, 'back');
      const out = $(`[data-mi="${w}"]`, s), note = $(`[data-mn="${w}"]`, s);
      if (!to || !a || !b || !out) return;
      const n = ++calcN; note.textContent = 'Figuring miles…';
      const mi = await routeMiles([a, to, b]);
      if (n !== calcN || !s.isConnected) return;
      if (mi == null) { note.textContent = 'Couldn\'t map that address. Check it, or type the miles in.'; return; }
      st.legs[w].miles = mi; st.legs[w].auto = true; out.value = mi; note.textContent = 'Estimated round trip';
    };
    const calcAll = () => drivers().forEach(calc);
    const draw = () => {
      $('#t-tog', s).innerHTML = st.went.length > 1 ? `<label class="chk"><input type="checkbox" id="t-together" ${st.together ? 'checked' : ''}> Rode together</label>
        ${st.together ? `<span style="margin-left:10px">Driver ${selectHtml('t-driver', DRIVERS, st.driver, false)}</span>` : ''}` : '';
      $('#t-legs', s).innerHTML = drivers().map(w => { const l = st.legs[w]; return `<div class="leg"><b>${w}${drivers().length > 1 ? '' : ' drove'}</b>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div><label>Started from</label><select class="input" data-from="${w}">${placeOpts(w, l.from)}</select>
            ${l.from === 'other' ? `<input class="input" data-fromo="${w}" placeholder="Address" value="${esc(l.fromOther)}" style="margin-top:6px">` : ''}</div>
          <div><label>Headed after</label><select class="input" data-back="${w}">${placeOpts(w, l.back, true)}</select>
            ${l.back === 'other' ? `<input class="input" data-backo="${w}" placeholder="Address" value="${esc(l.backOther)}" style="margin-top:6px">` : ''}</div></div>
        <div style="display:flex;gap:10px;align-items:center;margin-top:8px"><input class="input" type="number" step="0.1" min="0" data-mi="${w}" value="${l.miles}" style="width:110px" placeholder="Miles" required><span class="muted" style="font-size:13px" data-mn="${w}"></span></div></div>`; }).join('');
      $('#t-together', s)?.addEventListener('change', (e) => { st.together = e.target.checked; draw(); calcAll(); });
      $('#t-driver', s)?.addEventListener('change', (e) => { st.driver = e.target.value; draw(); calcAll(); });
      $$('[data-from]', s).forEach(el => el.onchange = () => { st.legs[el.dataset.from].from = el.value; draw(); calc(el.dataset.from); });
      $$('[data-back]', s).forEach(el => el.onchange = () => { st.legs[el.dataset.back].back = el.value; draw(); calc(el.dataset.back); });
      $$('[data-fromo]', s).forEach(el => el.onchange = () => { st.legs[el.dataset.fromo].fromOther = el.value; calc(el.dataset.fromo); });
      $$('[data-backo]', s).forEach(el => el.onchange = () => { st.legs[el.dataset.backo].backOther = el.value; calc(el.dataset.backo); });
      $$('[data-mi]', s).forEach(el => el.oninput = () => { st.legs[el.dataset.mi].miles = el.value; st.legs[el.dataset.mi].auto = false; });
      if (!drivers().length) $('#t-legs', s).innerHTML = '<p class="muted">Pick who went.</p>';
    };
    $$('[data-went]', s).forEach(c => c.onchange = () => { st.went = $$('[data-went]', s).filter(x => x.checked).map(x => x.value); if (!st.went.includes(st.driver)) st.driver = st.went[0] || 'Eric'; draw(); calcAll(); });
    const toNote = () => { $('#t-tonote', s).textContent = company && !company.address ? `No address saved for ${company.name} yet. Add it once and HQ remembers it.` : ''; };
    $('#t-co', s).onchange = (e) => {
      company = comps.find(c => c.id === e.target.value) || null;
      $('#t-to', s).value = company?.address || '';
      if (autoPurpose || !$('#t-purpose', s).value) { $('#t-purpose', s).value = company ? 'Meeting with ' + company.name : ''; autoPurpose = true; }
      toNote(); if (company && !company.address) $('#t-to', s).focus(); calcAll();
    };
    $('#t-purpose', s).oninput = () => { autoPurpose = false; };
    $('#t-to', s).onchange = async () => {
      const val = $('#t-to', s).value.trim();
      if (company && val && val !== company.address) {
        await sb.from('companies').update({ address: val }).eq('id', company.id);
        company.address = val; const c = comps.find(x => x.id === company.id); if (c) c.address = val;
        $('#t-tonote', s).textContent = `Saved as ${company.name}'s address.`;
      }
      calcAll();
    };
    toNote();
    $('#cx', s).onclick = () => s.remove();
    draw(); calcAll();
    $('#tf', s).onsubmit = async (e) => {
      e.preventDefault();
      const ds = drivers(); if (!ds.length) return toast('Pick who went');
      const rows = [];
      for (const w of ds) {
        const mi = Number(st.legs[w].miles);
        if (!(mi >= 0) || st.legs[w].miles === '') return toast(`Add ${w}'s miles`);
        if (!addr(w, 'from') || !addr(w, 'back')) return toast(`Add ${w}'s addresses`);
        rows.push({ trip_date: $('#t-date', s).value, driver: w, from_label: label(w, 'from'), from_address: addr(w, 'from'), to_label: company?.name || pre.to_label || null, to_address: $('#t-to', s).value.trim(),
          back_label: label(w, 'back'), back_address: addr(w, 'back'), miles: mi, miles_auto: st.legs[w].auto, purpose: $('#t-purpose', s).value.trim(),
          deal_id: company && company.id === pre.company_id ? pre.deal_id || null : null, company_id: company?.id || null, booking_id: pre.booking_id || null });
      }
      $('#t-save', s).disabled = true;
      await q(sb.from('trips').insert(rows));
      if (pre.booking_id) await q(sb.from('bookings').update({ mileage_done: true }).eq('id', pre.booking_id));
      s.remove(); toast(rows.length > 1 ? 'Both trips logged' : 'Trip logged'); onDone?.();
    };
  });
}
/* ---------- reports ---------- */
const dealValue = valOf;
const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
/* ---------- talking points ---------- */
// How to explain each package bullet and the ad spend rules. Editable by the team.
async function talkingPoints() {
  const v = shell('talk', 'Talking points', `<button class="btn" id="tpadd">+ Add</button>`, () => tpEdit({}, rows));
  let rows = await q(sb.from('talking_points').select('*').order('position').order('title'));
  if (!v.isConnected) return;
  $('#tpadd').onclick = () => tpEdit({}, rows);
  const draw = (term = '') => {
    const t = term.toLowerCase().trim();
    const hit = rows.filter(r => !t || [r.section, r.title, r.body].join(' ').toLowerCase().includes(t));
    const secs = [...new Set(hit.map(r => r.section))];
    $('#tpl', v).innerHTML = secs.map(sec => `<div class="card" style="margin-bottom:14px"><h2>${esc(sec)}<span class="mono">${hit.filter(r => r.section === sec).length}</span></h2>
      ${hit.filter(r => r.section === sec).map(r => `<details class="note tp"${t ? ' open' : ''}><summary style="cursor:pointer;list-style:none;display:flex;gap:10px;align-items:baseline"><h4 style="margin:0;flex:1">${esc(r.title)}</h4><button class="link nedit" data-tp="${r.id}" style="font-size:12.5px">Edit</button></summary><div class="md" style="margin-top:6px">${md(r.body)}</div></details>`).join('')}</div>`).join('')
      || '<div class="empty">Nothing matches.</div>';
    $$('[data-tp]', v).forEach(b => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); tpEdit(rows.find(r => r.id === b.dataset.tp), rows); });
  };
  v.innerHTML = `<div class="toolbar"><input id="tpf" placeholder="Search talking points" style="width:280px">
    <button class="link" id="tpall">Open all</button><button class="link" id="tpnone">Close all</button></div><div id="tpl"></div>`;
  $('#tpf', v).oninput = (e) => draw(e.target.value);
  $('#tpall', v).onclick = () => $$('details.tp', v).forEach(d => d.open = true);
  $('#tpnone', v).onclick = () => $$('details.tp', v).forEach(d => d.open = false);
  draw();
}
function tpEdit(r, rows) {
  const secs = [...new Set((rows || []).map(x => x.section))];
  modal(`<h2>${r.id ? 'Edit talking point' : 'New talking point'}</h2>
    <label>Section</label><input class="input" id="tp-s" list="tp-secs" value="${esc(r.section || '')}" placeholder="e.g. Full: $6,000/mo (we run it)"><datalist id="tp-secs">${secs.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
    <label>Point</label><input class="input" id="tp-t" value="${esc(r.title || '')}">
    <label>How to say it</label><textarea id="tp-b" style="min-height:220px" placeholder="**Say it:** &quot;...&quot;&#10;&#10;- detail">${esc(r.body || '')}</textarea>
    <div class="act" style="justify-content:space-between">${r.id ? '<button class="btn danger" id="tp-d">Delete</button>' : '<span></span>'}
    <span style="display:flex;gap:8px"><button class="btn ghost" id="tp-x">Cancel</button><button class="btn" id="tp-ok">Save</button></span></div>`, (s) => {
    $('#tp-x', s).onclick = () => s.remove();
    $('#tp-ok', s).onclick = async () => {
      const row = { section: $('#tp-s', s).value.trim(), title: $('#tp-t', s).value.trim(), body: $('#tp-b', s).value, updated_at: new Date().toISOString(), updated_by: me() };
      if (!row.section || !row.title) return toast('Add a section and a point');
      if (r.id) await q(sb.from('talking_points').update(row).eq('id', r.id));
      else {
        const inSec = (rows || []).filter(x => x.section === row.section);
        row.position = inSec.length ? Math.max(...inSec.map(x => x.position)) + 1 : Math.max(0, ...(rows || []).map(x => x.position)) + 100;
        await q(sb.from('talking_points').insert(row));
      }
      s.remove(); toast('Saved'); talkingPoints();
    };
    if (r.id) $('#tp-d', s).onclick = async () => {
      if (!confirmBox(`Delete "${r.title}"? This can't be undone.`)) return;
      await q(sb.from('talking_points').delete().eq('id', r.id));
      s.remove(); toast('Deleted'); talkingPoints();
    };
  });
}

async function reports() {
  const v = shell('reports', 'Reports');
  const range = sessionStorage.getItem('repRange') || '90';
  const since = range === 'all' ? '2000-01-01' : new Date(Date.now() - Number(range) * 864e5).toISOString();
  const [deals, hist, enr, mails, books, notes, trips, tasks] = await Promise.all([
    q(sb.from('deals').select('id,name,stage,package,value,lead_source,brought_in_by,lost_reason,created_at,company_id')),
    q(sb.from('deal_stage_history').select('deal_id,from_stage,to_stage,changed_at,changed_by').order('changed_at')),
    q(sb.from('enrollments').select('id,status,steps_sent,enrolled_at,person_id,sequences(id,name,sender),people(company_id)')),
    q(sb.from('emails').select('direction,source,sent_at,person_id,company_id,enrollment_id').gte('sent_at', since)),
    q(sb.from('bookings').select('starts_at,status,company_id,person_id,source').neq('status', 'removed').gte('starts_at', since)),
    q(sb.from('notes').select('title,created_by,created_at').gte('created_at', since)),
    q(sb.from('trips').select('driver,miles,trip_date').gte('trip_date', since.slice(0, 10))),
    q(sb.from('tasks').select('done,assignee,created_by,created_at').gte('created_at', since)),
  ]);
  if (!v.isConnected) return;
  const inRange = (t) => new Date(t) >= new Date(since);
  const WON = ['Signed', 'Active Client'], OPEN = STAGES.filter(x => !WON.includes(x) && x !== 'Lost');
  const won = deals.filter(d => WON.includes(d.stage)), lost = deals.filter(d => d.stage === 'Lost'), open = deals.filter(d => OPEN.includes(d.stage));
  // days from first seen to signed
  const signedAt = {}, firstAt = {};
  hist.forEach(h => { firstAt[h.deal_id] ??= h.changed_at; if (h.to_stage === 'Signed' && !signedAt[h.deal_id]) signedAt[h.deal_id] = h.changed_at; });
  const cycle = Object.keys(signedAt).map(id => (new Date(signedAt[id]) - new Date(firstAt[id])) / 864e5).filter(n => n > 0);
  // time in each stage
  const byDeal = {}; hist.forEach(h => (byDeal[h.deal_id] ||= []).push(h));
  const dwell = {}; Object.values(byDeal).forEach(list => list.forEach((h, i) => { const end = list[i + 1]?.changed_at || new Date().toISOString(); (dwell[h.to_stage] ||= []).push((new Date(end) - new Date(h.changed_at)) / 864e5); }));
  const avg = (a) => a?.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const maxStage = Math.max(1, ...STAGES.map(st => deals.filter(d => d.stage === st).length));
  // sources
  const srcs = [...new Set(deals.map(d => d.lead_source || 'Not set'))];
  const srcRows = srcs.map(src => { const ds = deals.filter(d => (d.lead_source || 'Not set') === src); const w = ds.filter(d => WON.includes(d.stage)).length, l = ds.filter(d => d.stage === 'Lost').length;
    return { src, n: ds.length, open: ds.filter(d => OPEN.includes(d.stage)).length, w, l, rate: pct(w, w + l) }; }).sort((a, b) => b.n - a.n);
  const reasons = LOST_REASONS.map(r => [r, lost.filter(d => d.lost_reason === r).length]).filter(x => x[1]);
  const noReason = lost.filter(d => !d.lost_reason).length;
  // outreach funnel per sequence
  const dealCos = new Set(deals.map(d => d.company_id)), meetCos = new Set(books.map(b => b.company_id));
  const seqs = {}; enr.forEach(e => { const k = e.sequences?.name || 'Deleted sequence'; (seqs[k] ||= []).push(e); });
  const seqRows = Object.entries(seqs).map(([name, es]) => { const contacted = es.filter(e => e.steps_sent > 0);
    const replied = es.filter(e => e.status === 'replied').length, bounced = es.filter(e => e.status === 'exited').length;
    const cos = new Set(contacted.map(e => e.people?.company_id).filter(Boolean));
    return { name, contacted: contacted.length, sent: es.reduce((a, e) => a + (e.steps_sent || 0), 0), replied, rate: pct(replied, contacted.length), bounced,
      meetings: [...cos].filter(c => meetCos.has(c)).length, deals: [...cos].filter(c => dealCos.has(c)).length }; });
  // who did what
  const who = OWNERS.map(n => ({ n, touches: notes.filter(x => x.created_by === n && TOUCHES.includes(x.title)).length, notes: notes.filter(x => x.created_by === n && !TOUCHES.includes(x.title)).length,
    tasksDone: tasks.filter(t => t.done && (t.assignee === n)).length, stageMoves: hist.filter(h => h.changed_by === n && inRange(h.changed_at)).length,
    miles: trips.filter(t => t.driver === n).reduce((a, t) => a + Number(t.miles || 0), 0), signed: hist.filter(h => h.changed_by === n && h.to_stage === 'Signed' && inRange(h.changed_at)).length }));
  const sentN = mails.filter(m => m.direction === 'sent').length, recvN = mails.filter(m => m.direction === 'received').length;
  const meetHeld = books.filter(b => b.status === 'booked' && new Date(b.starts_at) < new Date()).length;
  const label = { '30': 'last 30 days', '90': 'last 90 days', all: 'all time' }[range];

  v.innerHTML = `<div class="toolbar pickr" style="margin:0 0 16px">${[['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'All time']].map(([k, l]) => `<button class="chipl ${k === range ? 'on' : ''}" data-rg="${k}">${l}</button>`).join('')}</div>
  <div class="grid statrow">
    <div class="card stat"><div class="n">${open.length}</div><div class="l mono muted">Open deals · ${sumLabel(open) || '$0'}</div></div>
    <div class="card stat"><div class="n">${won.length}</div><div class="l mono muted">Clients won · ${sumLabel(won) || '$0'}</div></div>
    <div class="card stat"><div class="n">${pct(won.length, won.length + lost.length)}</div><div class="l mono muted">Win rate (won vs lost)</div></div>
    <div class="card stat"><div class="n">${cycle.length ? Math.round(avg(cycle)) + 'd' : '—'}</div><div class="l mono muted">Avg days to sign</div></div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h2>Pipeline by stage<span class="mono">all deals</span></h2><div class="bars">
      ${STAGES.map(st => { const ds = deals.filter(d => d.stage === st), val = ds.reduce((a, d) => a + dealValue(d), 0), t = avg(dwell[st]);
        return `<div class="bar"><div class="bl">${stagePill(st)}</div><div class="bt"><i style="width:${ds.length / maxStage * 100}%;background:${STAGE_COLOR[st]}"></i></div>
          <div class="bn"><b>${ds.length}</b>${val ? ` · ${sumLabel(ds)}` : ''}${t != null && ds.length ? `<span class="muted"> · ~${Math.round(t)}d here</span>` : ''}</div></div>`; }).join('')}</div>
      <p class="muted" style="font-size:12.5px;margin:12px 0 0">Value uses the deal amount, or the package price if no amount is set. "Days here" is the average time deals sit in that stage.</p></div>
    <div class="card"><h2>Why deals are lost<span class="mono">${lost.length} lost</span></h2>
      ${reasons.length ? `<div class="bars">${reasons.sort((a, b) => b[1] - a[1]).map(([r, n]) => `<div class="bar"><div class="bl"><b>${esc(r)}</b></div><div class="bt"><i style="width:${n / Math.max(...reasons.map(x => x[1])) * 100}%;background:#A39C93"></i></div><div class="bn"><b>${n}</b></div></div>`).join('')}</div>` : '<div class="empty">No reasons logged yet. HQ asks for one whenever a deal moves to Lost.</div>'}
      ${noReason ? `<p class="muted" style="font-size:12.5px;margin:10px 0 0">${plural(noReason, 'deal')} lost before reasons existed.</p>` : ''}</div>
  </div>
  <div class="card" style="margin-top:16px"><h2>Outreach<span class="mono">by sequence</span></h2>
      <table class="resp"><thead><tr><th>Sequence</th><th>Contacted</th><th>Replied</th><th>Meetings</th><th>Deals</th></tr></thead><tbody>
      ${seqRows.map(r => `<tr><td><b>${esc(r.name)}</b><div class="muted" style="font-size:12px">${r.sent} emails sent${r.bounced ? ` · ${r.bounced} bounced or unsubscribed` : ''}</div></td><td data-l="Contacted">${r.contacted}</td><td data-l="Replied">${r.replied} <span class="muted">(${r.rate})</span></td><td data-l="Meetings">${r.meetings}</td><td data-l="Deals">${r.deals}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No outreach yet.</td></tr>'}
      </tbody></table><p class="muted" style="font-size:12.5px;margin:12px 0 0">Meetings and deals count companies from each sequence that later booked a meeting or have a deal in HQ.</p></div>
  <div class="card" style="margin-top:16px"><h2>Where deals come from</h2>
      <table class="resp"><thead><tr><th>Source</th><th>Deals</th><th>Open</th><th>Won</th><th>Lost</th><th>Win rate</th></tr></thead><tbody>
      ${srcRows.map(r => `<tr><td><b>${esc(r.src)}</b></td><td data-l="Deals">${r.n}</td><td data-l="Open">${r.open}</td><td data-l="Won">${r.w}</td><td data-l="Lost">${r.l}</td><td data-l="Win rate">${r.rate}</td></tr>`).join('')}</tbody></table>
      ${srcRows.some(r => r.src === 'Not set') ? `<p class="muted" style="font-size:12.5px;margin:12px 0 0">Set a lead source on each deal's company page to sharpen this.</p>` : ''}</div>
  <div class="card" style="margin-top:16px"><h2>Who's doing what<span class="mono">${label}</span></h2>
    <table class="resp"><thead><tr><th></th><th>Touches</th><th>Notes</th><th>Stage moves</th><th>Signed</th><th>Tasks done</th><th>Miles</th></tr></thead><tbody>
    ${who.map(w => `<tr><td><b>${w.n}</b></td><td data-l="Touches">${w.touches}</td><td data-l="Notes">${w.notes}</td><td data-l="Stage moves">${w.stageMoves}</td><td data-l="Signed">${w.signed}</td><td data-l="Tasks done">${w.tasksDone}</td><td data-l="Miles">${w.miles.toFixed(1)}</td></tr>`).join('')}
    </tbody></table>
    <p class="muted" style="font-size:12.5px;margin:12px 0 0">Shared inbox, ${label}: ${sentN} emails sent from hello@, ${recvN} received from contacts, ${meetHeld} meetings held. Activity before Dec 9 counts as unknown because separate logins started then.</p></div>`;
  $$('[data-rg]', v).forEach(b => b.onclick = () => { sessionStorage.setItem('repRange', b.dataset.rg); reports(); });
}

async function mileage() {
  const v = shell('mileage', 'Mileage', `<button class="btn" id="nt">+ Log a trip</button>`, () => tripForm({}, mileage));
  $('#nt').onclick = () => tripForm({}, mileage);
  const yr = Number(sessionStorage.getItem('mileYear') || new Date().getFullYear());
  const [trips, owed, rates, pl] = await Promise.all([
    q(sb.from('trips_rated').select('*').gte('trip_date', `${yr}-01-01`).lte('trip_date', `${yr}-12-31`).order('trip_date', { ascending: false })),
    pendingMiles(), q(sb.from('mileage_rates').select('*').order('start_date')), places()]);
  if (!v.isConnected) return;
  const sum = (w, f) => trips.filter(t => t.driver === w).reduce((a, t) => a + Number(t[f] || 0), 0);
  const cents = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const yrRates = rates.filter(r => r.start_date.slice(0, 4) === String(yr));
  const route = (t) => `${esc(t.from_label || t.from_address)} → ${esc(t.to_label || t.to_address)}${t.back_address !== t.from_address ? ' → ' + esc(t.back_label || t.back_address) : ' and back'}`;
  v.innerHTML = `
  ${owed.length ? `<div class="card" style="margin-bottom:16px;border-color:var(--sage)"><h2>Meetings to log<span class="mono">${owed.length}</span></h2><div class="rows">${owed.map(owedRow).join('')}</div></div>` : ''}
  <div class="toolbar"><select id="yr">${[new Date().getFullYear(), new Date().getFullYear() - 1].map(y => `<option ${y === yr ? 'selected' : ''}>${y}</option>`).join('')}</select>
    <span class="muted" style="font-size:13px">${yrRates.map(r => `${r.cents}¢ from ${fmtDate(r.start_date)}`).join(' · ')} (IRS)</span></div>
  <div class="grid g4">${DRIVERS.map(w => `
    <div class="card stat"><div class="n">${sum(w, 'miles').toLocaleString('en-US', { maximumFractionDigits: 1 })}</div><div class="l mono muted">${w} · miles</div></div>
    <div class="card stat"><div class="n">${cents(sum(w, 'deduction'))}</div><div class="l mono muted">${w} · deduction</div></div>`).join('')}</div>
  <div class="card" style="margin-top:16px"><h2>Trips<span class="mono">${trips.length}</span></h2>
    ${trips.length ? `<table class="resp"><thead><tr><th>Date</th><th>Who</th><th>Route</th><th>Purpose</th><th>Miles</th><th>Deduction</th><th></th></tr></thead><tbody>
    ${trips.map(t => `<tr><td data-l="Date">${fmtDate(t.trip_date)}</td><td data-l="Who">${esc(t.driver)}</td><td data-l="Route">${route(t)}</td><td data-l="Purpose">${esc(t.purpose)}</td>
      <td data-l="Miles">${t.miles}</td><td data-l="Deduction">${cents(Number(t.deduction || 0))}</td><td><button class="btn sm ghost" data-delt="${t.id}">Delete</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No trips logged for ' + yr + ' yet.</div>'}
    <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">${DRIVERS.map(w => `<button class="btn sm ghost" data-csv="${w}">Export ${w}'s ${yr} log</button>`).join('')}</div></div>
  <div class="card" style="margin-top:16px"><h2>Starting points<span class="mono">${pl.length}</span></h2>
    <div class="rows">${pl.map(p => `<div class="plrow"><b>${esc(p.label)}</b><input class="input" data-pl="${p.id}" value="${esc(p.address)}"></div>`).join('')}</div></div>`;
  $('#yr', v).onchange = (e) => { sessionStorage.setItem('mileYear', e.target.value); mileage(); };
  bindOwed(v, owed, mileage);
  $$('[data-delt]', v).forEach(b => b.onclick = async () => { if (!confirmBox('Delete this trip?')) return; await q(sb.from('trips').delete().eq('id', b.dataset.delt)); mileage(); });
  $$('[data-pl]', v).forEach(i => i.onchange = async () => { await q(sb.from('places').update({ address: i.value.trim(), lat: null, lng: null }).eq('id', i.dataset.pl)); _places = null; toast('Address saved'); });
  $$('[data-csv]', v).forEach(b => b.onclick = () => {
    const w = b.dataset.csv, rows = trips.filter(t => t.driver === w).sort((a, b) => a.trip_date.localeCompare(b.trip_date));
    const cell = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const csv = [['Date', 'Driver', 'Start', 'Destination', 'Ended at', 'Business purpose', 'Miles', 'Rate (cents/mi)', 'Deduction'].map(cell).join(',')]
      .concat(rows.map(t => [t.trip_date, t.driver, t.from_address, t.to_address, t.back_address, t.purpose, t.miles, t.rate_cents, t.deduction].map(cell).join(',')))
      .concat([['', '', '', '', '', 'Total', sum(w, 'miles').toFixed(1), '', sum(w, 'deduction').toFixed(2)].map(cell).join(',')]).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `Storygrain mileage ${yr} ${w}.csv`; a.click();
  });
}

/* ---------- client portal (HQ side) ---------- */
const PORTAL_URL = location.hostname.endsWith('github.io') ? location.origin + '/storygrain-hq/' : 'https://client.storygrain.co/';
const PLAN_DEFAULTS = { Starter: { monthly_price: 2000, shoot_hours: 2, videos_included: 6, photos_included: 15 }, Standard: { monthly_price: 3500, shoot_hours: 4, videos_included: 10, photos_included: 30 }, Full: { monthly_price: 6000, shoot_hours: 8, videos_included: null, photos_included: null }, Custom: {} };
async function portalData(id) {
  const [[plan], users, shoots, reqs, files, reports, [co]] = await Promise.all([
    q(sb.from('client_plans').select('*').eq('company_id', id)),
    q(sb.from('client_users').select('*').eq('company_id', id).order('created_at')),
    q(sb.from('shoots').select('*').eq('company_id', id).order('starts_at', { ascending: false }).limit(20)),
    q(sb.from('client_requests').select('*').eq('company_id', id).order('created_at', { ascending: false }).limit(30)),
    q(sb.from('client_files').select('*').eq('company_id', id).order('created_at', { ascending: false }).limit(30)),
    q(sb.from('client_reports').select('*').eq('company_id', id).order('month', { ascending: false }).limit(12)),
    q(sb.from('companies').select('content_calendar_id').eq('id', id)),
  ]);
  return { plan: plan || null, users, shoots, reqs, files, reports, calId: co?.content_calendar_id || null };
}
const addMonthsYmd = (s, n) => { const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, last)); return t.toISOString().slice(0, 10); };
function portalCard(pt, isClient) {
  const pl = pt.plan;
  if (!pl) return isClient || pt.users.length ? `<div class="card o6"><h2>Client portal</h2><div class="empty">Not set up yet. <button class="link" id="pt-setup">Set up their plan and portal</button></div></div>`
    : `<div class="card o6"><h2>Client portal</h2><div class="empty" style="font-size:13px">For clients once they sign. <button class="link" id="pt-setup">Set it up anyway</button></div></div>`;
  const minEnd = pl.start_date ? new Date(new Date(addMonthsYmd(pl.start_date, pl.min_months || 3) + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10) : null;
  const inMin = minEnd && minEnd >= today();
  const nextShoot = pt.shoots.filter(x => x.status === 'Scheduled' && new Date(x.starts_at) > new Date()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const seen = pt.users.filter(u => u.last_seen_at).map(u => u.last_seen_at).sort().pop();
  const each = [pl.shoot_hours ? pl.shoot_hours + ' hr shoot' : null, pl.videos_included ? pl.videos_included + ' videos' : 'videos per plan', pl.photos_included ? pl.photos_included + ' photos' : 'full photo library'].filter(Boolean).join(' · ');
  const files = pt.files.slice(0, 3);
  return `<div class="card o6 pcard">
    <div class="pc-h"><h2 style="margin:0">Client portal</h2>${pl.is_test ? '<span class="pill">Test</span>' : ''}${pl.status !== 'Active' ? `<span class="pill dark">${esc(pl.status)}</span>` : ''}<a class="btn sm" style="margin-left:auto" href="${PORTAL_URL}?as=${pl.company_id}#home" target="_blank" rel="noopener">View as client</a></div>
    <div class="pc-grid">
      <div class="pc-t"><span class="mono">Plan</span><b>${esc(pl.package)}</b><span>${pl.monthly_price ? '$' + Number(pl.monthly_price).toLocaleString() + '/mo' : ''}</span></div>
      <div class="pc-t" id="pt-billing"><span class="mono">Billing</span>${pl.stripe_customer_id ? '<b class="muted" style="font-weight:500">Loading…</b>' : '<b>Not set up</b><span><button class="link" id="pt-bill">Start billing</button></span>'}</div>
      <div class="pc-t"><span class="mono">Term</span><b>${minEnd ? (inMin ? 'Through ' + fmtDate(minEnd) : 'Month to month') : 'Not set'}</b><span>${pl.start_date ? 'Started ' + fmtDate(pl.start_date) : '<button class="link" id="pt-plan2">Add start date</button>'}</span></div>
      <div class="pc-t"><span class="mono">Portal</span><b>${pt.users.filter(u => u.active).length} login${pt.users.filter(u => u.active).length === 1 ? '' : 's'}</b><span>${seen ? 'Seen ' + fmtDate(seen.slice(0, 10)) : 'Not signed in yet'}</span></div>
    </div>
    <p class="muted" style="font-size:12.5px;margin:10px 0 0">Each month: ${esc(each)}</p>
    <div class="pc-links"><button class="link" id="pt-plan">Edit plan</button><button class="link" id="pt-logins">Logins</button><button class="link" id="pt-shoot">+ Shoot</button><button class="link" id="pt-report">+ Report</button>${pt.calId ? `<a class="link" href="https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(pt.calId)}" target="_blank" rel="noopener">Content calendar</a>` : ''}</div>
    ${nextShoot ? `<div class="pc-sec"><span class="mono">Next shoot</span><div>${fmtDate(nextShoot.starts_at.slice(0, 10))}, ${new Date(nextShoot.starts_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} · ${nextShoot.hours} hr${nextShoot.location ? ' · ' + esc(nextShoot.location) : ''} <button class="link" data-pt-shoot="${nextShoot.id}" style="font-size:12px">edit</button></div></div>` : ''}
    ${files.length ? `<div class="pc-sec"><span class="mono">Files they sent</span>${files.map(f => `<div class="pc-f"><button class="link" data-pt-file="${f.id}">${esc(f.name)}</button><span class="muted">${f.folder ? esc(f.folder) + ' · ' : ''}${fmtDate(f.created_at.slice(0, 10))}</span></div>`).join('')}${pt.files.length > 3 ? `<span class="muted" style="font-size:12px">+ ${pt.files.length - 3} more in Drive: Clients / Uploads</span>` : ''}</div>` : ''}
    ${pt.reports.length ? `<div class="pc-sec"><span class="mono">Reports</span><div>${pt.reports.slice(0, 3).map(r => `<button class="link" data-pt-rep="${r.id}" style="margin-right:10px">${new Date(r.month + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</button>`).join('')}</div></div>` : ''}
  </div>`;
}
async function portalApi(body) {
  const r = await fetch(SUPABASE_URL + '/functions/v1/portal', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Something went wrong'); return j;
}
function bindPortal(v, pt, co, reload) {
  const who = me();
  const planForm = () => {
    const pl = pt.plan || { company_id: co.id, package: ['Starter', 'Standard', 'Full'].includes(co.deal?.package) ? co.deal.package : 'Standard', min_months: 3, status: 'Active', start_date: null, is_test: false };
    const d0 = pt.plan ? pl : { ...pl, ...PLAN_DEFAULTS[pl.package], monthly_price: co.deal?.value || PLAN_DEFAULTS[pl.package].monthly_price };
    modal(`<h2>${pt.plan ? 'Edit plan' : 'Set up client portal'}</h2><form id="plf">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div><label>Package</label>${selectHtml('pl-pkg', ['Starter', 'Standard', 'Full', 'Custom'], d0.package, false)}</div>
        <div><label>Monthly price</label><input class="input" id="pl-price" type="number" value="${d0.monthly_price ?? ''}"></div>
        <div><label>Start date</label><input class="input" id="pl-start" type="date" value="${d0.start_date || ''}"></div>
        <div><label>Minimum months</label><input class="input" id="pl-min" type="number" value="${d0.min_months ?? 3}"></div>
        <div><label>Shoot hours / month</label><input class="input" id="pl-hrs" type="number" step="0.5" value="${d0.shoot_hours ?? ''}"></div>
        <div><label>Videos / month</label><input class="input" id="pl-vid" type="number" value="${d0.videos_included ?? ''}" placeholder="Blank = per plan"></div>
        <div><label>Photos / month</label><input class="input" id="pl-pho" type="number" value="${d0.photos_included ?? ''}" placeholder="Blank = full library"></div>
        <div><label>Status</label>${selectHtml('pl-status', ['Active', 'Paused', 'Ending', 'Ended'], d0.status, false)}</div>
        <div><label>Ends on</label><input class="input" id="pl-end" type="date" value="${d0.end_date || ''}"></div></div>
      <label class="chk" style="font-weight:400"><input type="checkbox" id="pl-test" ${d0.is_test ? 'checked' : ''}> Test client</label>
      ${!pt.plan ? `<p class="muted" style="font-size:13px">Then add a login for them below. They sign in with their email at ${PORTAL_URL.replace('https://', '').replace(/\/$/, '')}.</p>` : ''}
      <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Save</button></div></form>`, (s) => {
      $('#cx', s).onclick = () => s.remove();
      $('#pl-pkg', s).onchange = (e) => { if (e.target.value === 'Custom') return; const d = PLAN_DEFAULTS[e.target.value] || {}; $('#pl-price', s).value = d.monthly_price ?? ''; $('#pl-hrs', s).value = d.shoot_hours ?? ''; $('#pl-vid', s).value = d.videos_included ?? ''; $('#pl-pho', s).value = d.photos_included ?? ''; toast(e.target.value + ' defaults filled in'); };
      const num = (sel) => $(sel, s).value === '' ? null : Number($(sel, s).value);
      $('#plf', s).onsubmit = async (e) => { e.preventDefault();
        await q(sb.from('client_plans').upsert({ company_id: co.id, package: $('#pl-pkg', s).value, monthly_price: num('#pl-price'), start_date: $('#pl-start', s).value || null, min_months: num('#pl-min') || 3,
          shoot_hours: num('#pl-hrs'), videos_included: num('#pl-vid'), photos_included: num('#pl-pho'), status: $('#pl-status', s).value, end_date: $('#pl-end', s).value || null, is_test: $('#pl-test', s).checked, updated_at: new Date().toISOString(), updated_by: who }));
        s.remove(); toast('Saved');
        const priced = pt.plan?.stripe_subscription_id && (pt.plan.package !== $('#pl-pkg', s).value || Number(pt.plan.monthly_price) !== num('#pl-price'));
        if (priced && confirmBox('Update their Stripe subscription to the new package and price? It starts with their next bill, no partial charges.')) {
          try { const r = await portalApi({ action: 'billing_manage', as: co.id, op: 'sync_price' }); toast(r.message); } catch (err) { toast(err.message); } }
        reload(); };
    });
  };
  const b = (sel, fn) => { const el = $(sel, v); if (el) el.onclick = fn; };
  b('#pt-setup', planForm); b('#pt-plan', planForm); b('#pt-plan2', planForm);
  b('#pt-logins', () => {
    modal(`<h2>Portal logins</h2><p class="muted" style="font-size:13px">They sign in at ${PORTAL_URL.replace('https://', '').replace(/\/$/, '')} with their email. No passwords.</p>
      ${pt.users.map(u => `<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line)"><div style="flex:1;min-width:0"><div style="overflow-wrap:anywhere">${esc(u.name ? u.name + ' · ' : '')}${esc(u.email)}${u.active ? '' : ' <span class="pill">Off</span>'}</div><div class="muted" style="font-size:12px">${u.last_seen_at ? 'Seen ' + fmtDate(u.last_seen_at.slice(0, 10)) : 'Never signed in'}</div></div>${u.active ? `<button class="btn sm ghost" data-pt-inv="${u.id}">${u.invited_at ? 'Resend welcome' : 'Send welcome'}</button>` : ''}<button class="btn sm ghost" data-pt-user="${u.id}">${u.active ? 'Turn off' : 'Turn on'}</button></div>`).join('') || '<p class="muted">No logins yet.</p>'}
      <div class="act"><button class="btn ghost" id="pt-adduser">+ Add login</button><button class="btn" id="cx">Done</button></div>`, (m) => {
      $('#cx', m).onclick = () => m.remove();
      $$('[data-pt-user]', m).forEach(el => el.onclick = async () => { const u = pt.users.find(x => x.id === el.dataset.ptUser); await q(sb.from('client_users').update({ active: !u.active }).eq('id', u.id)); m.remove(); toast(u.active ? 'Login turned off' : 'Login turned on'); reload(); });
      $$('[data-pt-inv]', m).forEach(el => el.onclick = async () => { el.disabled = true; el.textContent = 'Sending…'; try { const r = await sendInvite(el.dataset.ptInv); toast(r.message); el.textContent = 'Sent'; } catch (err) { toast(err.message); el.disabled = false; el.textContent = 'Send welcome'; } });
      $('#pt-adduser', m).onclick = () => { m.remove(); addLogin(); };
    });
  });
  const sendInvite = (userId) => portalApi({ action: 'invite', as: co.id, user_id: userId, redirect: PORTAL_URL });
  const addLogin = () => {
    const withEmail = co.people.filter(x => x.email && !pt.users.some(u => u.email === x.email.toLowerCase()));
    modal(`<h2>Add a portal login</h2><form id="puf">
      ${withEmail.length ? `<label>Person</label><select class="input" id="pu-p"><option value="">Someone else</option>${withEmail.map(x => `<option value="${x.id}">${esc(x.name)} · ${esc(x.email)}</option>`).join('')}</select>` : ''}
      <div id="pu-other"><label>Name</label><input class="input" id="pu-n"><label>Email</label><input class="input" id="pu-e" type="email"></div>
      <label class="chk" style="margin-top:14px!important"><input type="checkbox" id="pu-inv" checked> Email them a welcome with a sign-in link</label>
      ${pt.plan && !pt.plan.stripe_subscription_id ? `<label class="chk" style="font-weight:400"><input type="checkbox" id="pu-bill" checked> Start billing too: their first ${esc(pt.plan.package)} invoice ($${Number(pt.plan.monthly_price || 0).toLocaleString()}) is ready to pay in the portal, and the welcome email mentions it</label>` : ''}
      <p class="muted" style="font-size:12.5px;margin:6px 0 0">Sent from hello@. After the first hour, they sign in at ${PORTAL_URL.replace('https://', '').replace(/\/$/, '')} with this email.</p>
      <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Add login</button></div></form>`, (s) => {
      $('#cx', s).onclick = () => s.remove();
      const sel = $('#pu-p', s); const sync = () => $('#pu-other', s).classList.toggle('hide', !!sel?.value); if (sel) { sel.value = withEmail[0].id; sel.onchange = sync; sync(); }
      $('#puf', s).onsubmit = async (e) => { e.preventDefault();
        const pp = sel?.value ? withEmail.find(x => x.id === sel.value) : null;
        const email = (pp ? pp.email : $('#pu-e', s).value).trim().toLowerCase(); if (!email) return toast('Add an email');
        const [nu] = await q(sb.from('client_users').insert({ company_id: co.id, person_id: pp?.id || null, email, name: pp ? pp.name : ($('#pu-n', s).value.trim() || null), created_by: who }).select('id'));
        const send = $('#pu-inv', s).checked, bill = $('#pu-bill', s)?.checked; s.remove();
        // Billing starts before the welcome goes out, so the email can point them to their first invoice.
        if (bill) { try { const j = await portalApi({ action: 'billing_setup', as: co.id, email, start: 'now' }); toast(j.message); } catch (err) { toast('Login added, but billing didn\'t start: ' + err.message); } }
        if (send && nu) { try { const r = await sendInvite(nu.id); toast(r.message); } catch (err) { toast('Login added, but the email failed: ' + err.message); } } else toast('Login added');
        reload(); };
    });
  };
  const shootForm = (x = {}) => {
    const local = x.starts_at ? new Date(new Date(x.starts_at).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '';
    modal(`<h2>${x.id ? 'Edit shoot' : 'Add a shoot'}</h2><form id="shf"><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div><label>When</label><input class="input" type="datetime-local" id="sh-at" required value="${local}"></div>
      <div><label>Hours</label><input class="input" type="number" step="0.5" id="sh-h" value="${x.hours ?? 2}"></div></div>
      <label>Where</label><input class="input" id="sh-l" value="${esc(x.location || '')}" placeholder="Their office">
      <label>What we're shooting (client sees this)</label><input class="input" id="sh-d" value="${esc(x.details || '')}">
      ${x.id ? `<label>Status</label>${selectHtml('sh-st', ['Scheduled', 'Done', 'Cancelled'], x.status, false)}` : ''}
      <div class="act">${x.id ? '<button type="button" class="btn danger sm" id="sh-del" style="margin-right:auto">Delete</button>' : ''}<button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Save</button></div></form>`, (s) => {
      $('#cx', s).onclick = () => s.remove();
      if (x.id) $('#sh-del', s).onclick = async () => { if (!confirmBox('Delete this shoot? It comes off the calendar too.')) return;
        await q(sb.from('shoots').update({ status: 'Cancelled' }).eq('id', x.id));
        await meetingApi({ action: 'shoot_event', shoot_id: x.id }).catch(() => {});
        await q(sb.from('shoots').delete().eq('id', x.id)); s.remove(); reload(); };
      $('#shf', s).onsubmit = async (e) => { e.preventDefault();
        const row = { company_id: co.id, starts_at: new Date($('#sh-at', s).value).toISOString(), hours: Number($('#sh-h', s).value) || 2, location: $('#sh-l', s).value.trim() || null, details: $('#sh-d', s).value.trim() || null };
        let id = x.id;
        if (x.id) await q(sb.from('shoots').update({ ...row, status: $('#sh-st', s).value }).eq('id', x.id)); else id = (await q(sb.from('shoots').insert({ ...row, created_by: who }).select('id')))[0]?.id;
        s.remove(); toast('Saved');
        if (id) meetingApi({ action: 'shoot_event', shoot_id: id }).catch(() => {});
        reload(); };
    });
  };
  b('#pt-shoot', () => shootForm());
  $$('[data-pt-shoot]', v).forEach(el => el.onclick = () => shootForm(pt.shoots.find(x => x.id === el.dataset.ptShoot)));
  $$('[data-pt-req]', v).forEach(el => el.onclick = () => replyRequest(pt.reqs.find(x => x.id === el.dataset.ptReq), reload));
  $$('[data-pt-file]', v).forEach(el => el.onclick = async () => { try { const j = await portalApi({ action: 'file_url', as: co.id, id: el.dataset.ptFile }); window.open(j.url, '_blank'); } catch (e) { toast(e.message); } });
  const reportForm = (r = {}) => {
    const mo = r.month ? r.month.slice(0, 7) : new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toISOString().slice(0, 7);
    modal(`<h2>${r.id ? 'Edit report' : 'Monthly report'}</h2><form id="rpf"><label>Month</label><input class="input" type="month" id="rp-m" required value="${mo}">
      <label>Summary (client sees this)</label><textarea id="rp-s" style="min-height:140px" placeholder="What we made, what worked, what's next.">${esc(r.summary || '')}</textarea>
      <label>Link to full report (optional)</label><input class="input" id="rp-l" value="${esc(r.link || '')}">
      <div class="act">${r.id ? '<button type="button" class="btn danger sm" id="rp-del" style="margin-right:auto">Delete</button>' : ''}<button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Save</button></div></form>`, (s) => {
      $('#cx', s).onclick = () => s.remove();
      if (r.id) $('#rp-del', s).onclick = async () => { if (!confirmBox('Delete this report?')) return; await q(sb.from('client_reports').delete().eq('id', r.id)); s.remove(); reload(); };
      $('#rpf', s).onsubmit = async (e) => { e.preventDefault();
        const row = { company_id: co.id, month: $('#rp-m', s).value + '-01', summary: $('#rp-s', s).value.trim() || null, link: $('#rp-l', s).value.trim() || null };
        if (r.id) await q(sb.from('client_reports').update(row).eq('id', r.id)); else await q(sb.from('client_reports').upsert({ ...row, created_by: who }, { onConflict: 'company_id,month' }));
        s.remove(); toast('Saved'); reload(); };
    });
  };
  b('#pt-report', () => reportForm());
  // live billing status from Stripe
  const bbox = $('#pt-billing', v);
  if (bbox && pt.plan?.stripe_customer_id) portalApi({ action: 'billing_manage', as: co.id, op: 'summary' }).then((j) => {
    const bl = j.billing || {}; const open = (bl.invoices || []).filter(i => i.status === 'open');
    const money = (n) => '$' + Number(n).toLocaleString();
    const unpaid = open.reduce((n, i) => n + i.amount_due, 0);
    bbox.innerHTML = `<span class="mono">Billing${bl.test ? ' · test' : ''}</span>
      <b>${unpaid ? `<span style="color:var(--error)">${money(unpaid)} unpaid</span>` : bl.autopay ? 'Autopay on' : (bl.invoices || []).length ? 'Paid up' : 'First invoice'}</b>
      <span>${bl.next_bill ? `Next ${fmtDate(bl.next_bill)}${bl.next_amount != null ? ' · ' + money(bl.next_amount) : ''}` : pt.plan.status === 'Ending' ? `Ends ${pt.plan.end_date ? fmtDate(pt.plan.end_date) : 'after this period'}` : ''}</span>
      <span><button class="link" id="pt-billmore">Billing details</button></span>`;
    $('#pt-billmore', bbox).onclick = () => modal(`<h2>Billing</h2>
      <dl class="kv"><dt>Status</dt><dd>${esc(bl.status === 'active' ? 'Active' : bl.status || '')}${bl.test ? ' <span class="pill">Test mode</span>' : ''}</dd>
        <dt>Autopay</dt><dd>${bl.autopay ? esc(bl.autopay) : 'Off until their first invoice is paid'}</dd>
        ${bl.next_bill ? `<dt>Next bill</dt><dd>${fmtDate(bl.next_bill)}${bl.next_amount != null ? ' · ' + money(bl.next_amount) : ''}${(bl.upcoming || []).map(u => `<div class="muted" style="font-size:12.5px">includes ${esc(u.description)} · ${money(u.amount)}</div>`).join('')}</dd>` : ''}
        <dt>Invoices</dt><dd>${(bl.invoices || []).slice(0, 6).map(i => `<div><a class="link" href="${esc(i.view_url)}" target="_blank" rel="noopener">${money(i.total)} · ${fmtDate(i.created)}</a> <span class="muted" style="font-size:12.5px">${esc(i.status)}</span></div>`).join('') || '<span class="muted">None yet</span>'}</dd></dl>
      <div class="act" style="flex-wrap:wrap;justify-content:flex-start"><button class="btn sm ghost" id="bm-addon">Bill an add-on</button>${!bl.autopay && (bl.invoices || []).some(i => i.status === 'paid') ? '<button class="btn sm ghost" id="bm-auto">Turn on autopay</button>' : ''}
        ${j.subscription ? (pt.plan.status === 'Ending' ? '<button class="btn sm ghost" id="bm-resume">Keep billing</button>' : '<button class="btn sm ghost" id="bm-cancel">Stop after this period</button>') : ''}
        <a class="btn sm ghost" href="https://dashboard.stripe.com/${bl.test ? 'test/' : ''}customers/${esc(pt.plan.stripe_customer_id)}" target="_blank" rel="noopener">Open in Stripe</a><button class="btn sm" id="cx" style="margin-left:auto">Close</button></div>`, (m) => {
        $('#cx', m).onclick = () => m.remove();
        $('#bm-addon', m).onclick = () => { m.remove(); billAddon(co, {}, reload); };
        if ($('#bm-auto', m)) $('#bm-auto', m).onclick = () => { m.remove(); act('autopay'); };
        if ($('#bm-cancel', m)) $('#bm-cancel', m).onclick = () => { m.remove(); act('cancel', 'Stop billing after the current period? They keep access until then.'); };
        if ($('#bm-resume', m)) $('#bm-resume', m).onclick = () => { m.remove(); act('resume'); };
      });
    const act = async (op, confirmMsg) => { if (confirmMsg && !confirmBox(confirmMsg)) return; try { const r = await portalApi({ action: 'billing_manage', as: co.id, op }); toast(r.message); reload(); } catch (e) { toast(e.message); } };
  }).catch((e) => { bbox.textContent = e.message; });
  b('#pt-bill', () => {
    const pl = pt.plan;
    modal(`<h2>Start billing</h2><p class="muted" style="font-size:13.5px">Creates ${esc(co.name)} in Stripe with a monthly ${esc(pl.package)} subscription at $${Number(pl.monthly_price || 0).toLocaleString()}. They pay the first invoice from their portal or the email (card or bank, due in 7 days). Whatever they pay with is saved and every month after that charges automatically. Stripe is in test mode until the LLC is set up, so no real money moves.</p>
      <form id="bf"><label>Billing email</label><input class="input" id="bf-e" type="email" value="${esc(pt.users[0]?.email || '')}">
      <label>First invoice</label>${selectHtml('bf-s', ['On the 1st of next month', 'Now'], 'On the 1st of next month', false)}
      <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Start billing</button></div></form>`, (s) => {
      $('#cx', s).onclick = () => s.remove();
      $('#bf', s).onsubmit = async (e) => { e.preventDefault(); const btn = $('button.btn:not(.ghost)', s); btn.disabled = true;
        try { const j = await portalApi({ action: 'billing_setup', as: co.id, email: $('#bf-e', s).value.trim(), start: $('#bf-s', s).value === 'Now' ? 'now' : 'next_month' }); s.remove(); toast(j.message); reload(); }
        catch (err) { toast(err.message); btn.disabled = false; } };
    });
  });
  $$('[data-pt-rep]', v).forEach(el => el.onclick = () => reportForm(pt.reports.find(x => x.id === el.dataset.ptRep)));
}

// Bill a one-off add-on: added to their next monthly invoice, or invoiced now.
function billAddon(co, pre = {}, onDone) {
  modal(`<h2>Bill an add-on</h2><form id="baf"><label>What it's for (on the invoice)</label><input class="input" id="ba-d" required value="${esc(pre.description || '')}" placeholder="Extra short-form video edit">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div><label>Amount ($)</label><input class="input" id="ba-a" type="number" step="0.01" min="1" required value="${pre.amount || ''}"></div>
    <div><label>When</label>${selectHtml('ba-w', ['On their next monthly invoice', 'Send an invoice now'], 'On their next monthly invoice', false)}</div></div>
    <div class="act"><button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">Bill it</button></div></form>`, (s) => {
    $('#cx', s).onclick = () => s.remove();
    $('#baf', s).onsubmit = async (e) => { e.preventDefault(); const btn = $('button.btn:not(.ghost)', s); btn.disabled = true;
      try { const r = await portalApi({ action: 'billing_manage', as: co.id, op: 'addon', description: $('#ba-d', s).value.trim(), amount: $('#ba-a', s).value, when: $('#ba-w', s).value.startsWith('Send') ? 'now' : 'next' }); s.remove(); toast(r.message); onDone?.(); }
      catch (err) { toast(err.message); btn.disabled = false; } };
  });
}

/* ---------- deliverable files in Google Drive ---------- */
async function driveApi(body) {
  const r = await fetch(SUPABASE_URL + '/functions/v1/drive', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.access_token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Drive error'); return j;
}
const fsize = (b) => !b ? '' : b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
async function deliverableFiles(s, d) {
  const box = $('#dv-files', s), folder = $('#dv-folder', s);
  const show = async () => {
    try {
      const j = await driveApi({ action: 'list', deliverable_id: d.id });
      if (j.folder_url) { folder.href = j.folder_url; folder.style.display = ''; }
      box.innerHTML = j.files.length ? j.files.map(f => `<div style="display:flex;gap:8px;align-items:center;padding:3px 0"><a class="link" href="${esc(f.webViewLink)}" target="_blank" rel="noopener" style="overflow-wrap:anywhere">${esc(f.name)}</a><span class="muted" style="font-size:12px;white-space:nowrap">${fsize(Number(f.size))}</span><button type="button" class="link" data-rmf="${f.id}" style="font-size:12px;margin-left:auto;color:var(--muted)">Remove</button></div>`).join('') : 'No files yet.';
      $$('[data-rmf]', box).forEach(b => b.onclick = async () => { if (!confirmBox('Move this file to the Drive trash?')) return; await driveApi({ action: 'remove', deliverable_id: d.id, file_id: b.dataset.rmf }); show(); });
    } catch (e) { box.textContent = e.message; }
  };
  show();
  // Each upload gets a thin full-width bar. While anything is uploading, a warning shows and closing the tab asks first.
  let uploading = 0;
  const guard = (e) => { e.preventDefault(); e.returnValue = ''; };
  const warn = () => { let w = $('#dv-upwarn', s);
    if (uploading && !w) { w = document.createElement('div'); w.id = 'dv-upwarn'; w.className = 'upwarn'; w.textContent = "Uploading. Don't close this tab until it finishes."; box.before(w); addEventListener('beforeunload', guard); }
    if (!uploading && w) { w.remove(); removeEventListener('beforeunload', guard); } };
  $('#dv-up', s).onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    uploading += files.length; warn();
    for (const f of files) {
      const row = document.createElement('div'); row.className = 'uprow';
      row.innerHTML = `<div class="upt"><span>${esc(f.name)}</span><span class="muted">${fsize(f.size)} · <span class="pct">starting</span></span></div><div class="upbar"><i></i></div>`; box.prepend(row);
      const bar = $('.upbar i', row), pct = $('.pct', row);
      try {
        const j = await driveApi({ action: 'upload_session', deliverable_id: d.id, name: f.name, mime: f.type || 'application/octet-stream', size: f.size, origin: location.origin });
        await new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('PUT', j.upload_url); x.setRequestHeader('content-type', f.type || 'application/octet-stream');
          x.upload.onprogress = (ev) => { if (ev.lengthComputable) { const p = Math.round(ev.loaded / ev.total * 100); pct.textContent = p + '%'; bar.style.width = p + '%'; } };
          x.onload = () => x.status < 300 ? res() : rej(new Error('Upload failed (' + x.status + ')')); x.onerror = () => rej(new Error('Upload failed. Check your connection.')); x.send(f); });
        pct.textContent = 'uploaded'; bar.style.width = '100%'; row.classList.add('done');
      } catch (err) { pct.textContent = err.message; pct.style.color = 'var(--error)'; row.classList.add('fail'); }
      uploading--; warn();
    }
    show();
  };
}

/* ---------- client delivery ---------- */
const DSTAGES = ['Planned', 'Shooting', 'Editing', 'Client review', 'Approved', 'Posted'];
const KINDS = ['Reel', 'Short video', 'Long video', 'Photo set', 'Carousel', 'Story', 'Graphic', 'Website', 'Other'];
async function clientList() {
  const [won, withWork, plans] = await Promise.all([
    q(sb.from('deals').select('company_id, companies(id,name)').in('stage', ['Signed', 'Active Client']).not('company_id', 'is', null)),
    q(sb.from('deliverables').select('company_id, companies(id,name)')),
    q(sb.from('client_plans').select('company_id, companies(id,name)').neq('status', 'Ended'))]);
  const m = new Map(); [...won, ...withWork, ...plans].forEach(r => r.companies && m.set(r.companies.id, r.companies.name));
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
// Posted pieces from before this month are archived: off the board, still in the Archive view and the client's portal.
const ctToday = () => new Date().toLocaleDateString('en-CA', { timeZone: CT });
const isArchived = (i) => { const d = i.post_date || i.due || i.shoot_date; const start = ctToday().slice(0, 8) + '01'; return i.stage === 'Posted' && (!d || d < start); };
async function delivery(clientId, openId) {
  const showArchive = location.hash.includes('archive');
  const v = shell('delivery', 'Delivery', `<button class="btn" id="ndv">+ New deliverable</button>`, () => deliverableForm({ company_id: clientId }, null, () => delivery(clientId)));
  const [clients, all] = await Promise.all([clientList(), q((clientId ? sb.from('deliverables').select('*, companies(id,name)').eq('company_id', clientId) : sb.from('deliverables').select('*, companies(id,name)')).order('due', { nullsFirst: false }))]);
  const archived = all.filter(isArchived);
  if (showArchive) return deliveryArchive(v, clients, clientId, archived);
  const items = all.filter(i => !isArchived(i));
  if (!v.isConnected) return;
  $('#ndv').onclick = () => deliverableForm({ company_id: clientId }, clients, () => delivery(clientId));
  const client = clients.find(c => c.id === clientId);
  if (client) { setTitle(client.name); $$('.top h1, .mtop h1').forEach(h => h.innerHTML = `<a class="tlink" href="#/companies/${client.id}" title="Open the company page">${esc(client.name)}</a>`); }
  const [plan] = clientId ? await q(sb.from('client_plans').select('*').eq('company_id', clientId)) : [null];
  const mShoots = clientId ? await q(sb.from('shoots').select('starts_at,hours,status').eq('company_id', clientId).neq('status', 'Cancelled')) : [];
  if (!v.isConnected) return;
  const now = new Date(), [cy, cm] = ctToday().split('-').map(Number), mStart = ctToday().slice(0, 8) + '01', mEnd = `${cy}-${String(cm).padStart(2, '0')}-${String(new Date(cy, cm, 0).getDate()).padStart(2, '0')}`;
  const thisMonth = items.filter(i => i.due && i.due >= mStart && i.due <= mEnd);
  const inM = items.filter(i => { const d = i.post_date || i.due || i.shoot_date; return d && d >= mStart && d <= mEnd; });
  const isDone = (i) => ['Approved', 'Posted'].includes(i.stage), qn = (arr) => arr.reduce((n, i) => n + (Number(i.qty) || 1), 0);
  const vids = inM.filter(i => ['Reel', 'Short video', 'Long video'].includes(i.kind)), phos = inM.filter(i => i.kind === 'Photo set');
  const shM = mShoots.filter(x => { const d = new Date(x.starts_at).toLocaleDateString('en-CA', { timeZone: CT }); return d >= mStart && d <= mEnd; }), shUsed = shM.filter(x => x.status === 'Done' || new Date(x.starts_at) < now).reduce((n, x) => n + Number(x.hours), 0), shAll = shM.reduce((n, x) => n + Number(x.hours), 0);
  const meter = (label, done, planned, inc, unit = '') => { const max = inc || Math.max(planned, done, 1), pc = (n) => Math.min(100, Math.round(n / max * 100));
    return `<div><div style="display:flex;align-items:baseline;gap:6px"><b>${label}</b><span style="margin-left:auto;font-weight:800">${done}</span><span class="muted" style="font-size:12.5px">${inc ? 'of ' + inc + unit : unit + ' (per plan)'}</span></div>
      <div style="height:8px;background:var(--tint);border-radius:9px;position:relative;overflow:hidden;margin:6px 0 4px"><i style="position:absolute;inset:0 auto 0 0;width:${pc(planned)}%;background:#DCE2D3;border-radius:9px"></i><i style="position:absolute;inset:0 auto 0 0;width:${pc(done)}%;background:var(--forest);border-radius:9px"></i></div>
      <div class="muted" style="font-size:12.5px">${planned} planned${inc && planned > inc ? ` <b style="color:var(--error)">· ${planned - inc} over</b>` : inc && planned < inc ? ` · ${inc - planned} left to plan` : ''}</div></div>`; };
  const usage = plan ? `<div class="card" style="margin-bottom:16px"><h2>${now.toLocaleDateString('en-US', { month: 'long' })} package use<span class="mono">${esc(plan.package)}${plan.is_test ? ' · test' : ''}</span></h2>
    <div class="grid g3" style="gap:18px">${meter('Videos', qn(vids.filter(isDone)), qn(vids), plan.videos_included)}${meter('Photos', qn(phos.filter(isDone)), qn(phos), plan.photos_included)}${meter('Shoot time', shUsed, shAll, plan.shoot_hours, ' hrs')}</div>
    <p class="muted" style="font-size:12.5px;margin:10px 0 0">Dark = approved or posted. Light = planned this month (by post date, else due date). Photo sets count by Qty. <a class="link" href="${PORTAL_URL}?as=${clientId}#content" target="_blank" rel="noopener">See it as the client does</a></p></div>` : '';
  const late = (i) => i.due && i.due < today() && !['Approved', 'Posted'].includes(i.stage);
  v.innerHTML = `<div class="toolbar chips"><a class="chipl ${!clientId ? 'on' : ''}" href="#/delivery">All clients</a>${clients.map(c => `<a class="chipl ${c.id === clientId ? 'on' : ''}" href="#/delivery/${c.id}">${esc(c.name)}</a>`).join('')}</div>
  ${usage}
  ${!clients.length ? `<div class="card empty" style="padding:28px">Clients show up here once a deal reaches Signed or Active Client. You can also add a deliverable for any company with + New deliverable.</div>` : `
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card stat"><div class="n">${thisMonth.length}</div><div class="l mono muted">Due this month</div></div>
    <div class="card stat"><div class="n">${thisMonth.filter(i => i.stage === 'Posted').length}</div><div class="l mono muted">Posted this month</div></div>
    <div class="card stat"><div class="n">${items.filter(i => i.stage === 'Client review').length}</div><div class="l mono muted">Waiting on client</div></div>
    <div class="card stat"><div class="n">${items.filter(late).length}</div><div class="l mono muted">Past due</div></div></div>
  <div class="toolbar"><span class="muted only-d" style="font-size:13px">Drag a card to move it.</span><span style="margin-left:auto;display:flex;gap:16px;align-items:center;font-size:13px">${clientId ? `<a class="link" id="dv-drive" target="_blank" rel="noopener" style="display:none">Open their Google Drive</a>` : ''}${archived.length ? `<a class="link" href="#/delivery/${clientId || 'all'}/archive">Archive (${archived.length})</a>` : ''}</span><span class="muted only-m" style="font-size:13px">Swipe for more stages. Tap a card to edit or move it.</span></div>
  <div class="board">${DSTAGES.map(sg => { const col = items.filter(i => i.stage === sg); return `<div class="col" data-stage="${sg}"><h3>${sg}<span class="mono">${col.length}</span></h3>
    ${col.map((i, n) => `<div class="deal" draggable="true" data-id="${i.id}" style="animation-delay:${n * 40}ms"><b>${esc(i.title)}</b>
      ${!clientId ? `<div class="ns"><a href="#/companies/${i.company_id}" data-stop>${esc(i.companies?.name || '')}</a></div>` : '<div style="height:8px"></div>'}
      <div class="meta"><span class="pill sage">${esc(i.kind)}</span>${i.due ? `<span class="pill ${late(i) ? 'warn' : ''}">Due ${fmtDate(i.due)}</span>` : ''}${i.client_feedback ? '<span class="pill dark">Feedback</span>' : ''}
      <span class="mono muted" style="margin-left:auto;font-size:10.5px">${esc(i.owner || '')}</span></div></div>`).join('')}</div>`; }).join('')}</div>`}`;
  let dragId = null;
  $$('.deal', v).forEach(c => {
    c.ondragstart = () => { dragId = c.dataset.id; c.classList.add('drag'); };
    c.ondragend = () => c.classList.remove('drag');
    c.onclick = (e) => { if (e.target.closest('[data-stop]')) return; deliverableForm(items.find(i => i.id === c.dataset.id), clients, () => delivery(clientId)); };
  });
  // Their company folder in the shared Drive, when one exists (it's made with the first deliverable upload or portal invite).
  if (clientId) sb.from('companies').select('drive_folder_id').eq('id', clientId).maybeSingle().then(({ data }) => {
    const a = $('#dv-drive', v); if (a && data?.drive_folder_id) { a.href = 'https://drive.google.com/drive/folders/' + data.drive_folder_id; a.style.display = ''; } });
  if (openId) { const it = items.find(i => i.id === openId); if (it) deliverableForm(it, clients, () => delivery(clientId)); history.replaceState(null, '', '#/delivery/' + (clientId || '')); }
  $$('.col', v).forEach(col => {
    col.ondragover = (e) => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = async (e) => { e.preventDefault(); col.classList.remove('over'); if (!dragId) return;
      await q(sb.from('deliverables').update({ stage: col.dataset.stage }).eq('id', dragId)); calSync(items.find(x => x.id === dragId)?.company_id); toast('Moved to ' + col.dataset.stage); dragId = null; delivery(clientId); };
  });
}
function deliveryArchive(v, clients, clientId, archived) {
  const client = clients.find(c => c.id === clientId);
  setTitle((client ? client.name + ' · ' : '') + 'Archive');
  const byMonth = {};
  archived.sort((a, b) => (b.post_date || b.due || '').localeCompare(a.post_date || a.due || '')).forEach(i => { const m = (i.post_date || i.due || '').slice(0, 7) || 'No date'; (byMonth[m] = byMonth[m] || []).push(i); });
  v.innerHTML = `<div class="toolbar"><a class="link" href="#/delivery/${clientId || ''}">Back to the board</a><span class="muted" style="font-size:13px;margin-left:12px">Posted pieces move here once their month is over.</span></div>
    ${Object.entries(byMonth).map(([m, list]) => `<div class="card" style="margin-bottom:14px"><h2>${m === 'No date' ? m : new Date(m + '-15').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}<span class="mono">${list.length}</span></h2>
      <table class="resp" style="border:0"><tbody>${list.map(i => `<tr class="click" data-ar="${i.id}"><td style="padding-left:0"><b>${esc(i.title)}</b>${!clientId ? `<div class="muted" style="font-size:12.5px">${esc(i.companies?.name || '')}</div>` : ''}</td><td class="muted">${esc(i.kind)}</td><td class="muted">${i.post_date ? 'Posted ' + fmtDate(i.post_date) : ''}</td><td>${i.posted_url ? `<a class="link" href="${esc(i.posted_url)}" target="_blank" rel="noopener">View post</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`).join('') || '<div class="card empty" style="padding:24px">Nothing archived yet.</div>'}`;
  $$('[data-ar]', v).forEach(r => r.onclick = (e) => { if (e.target.closest('a')) return; deliverableForm(archived.find(i => i.id === r.dataset.ar), clients, () => delivery(clientId)); });
}

async function deliverableForm(d = {}, clients, onDone) {
  if (!clients) clients = await clientList();
  const editing = !!d.id;
  const comps = await db.companies();
  const [rev] = editing ? await q(sb.from('client_requests').select('*').eq('deliverable_id', d.id).eq('status', 'Open').order('created_at', { ascending: false }).limit(1)) : [];
  $$('.scrim').forEach(x => { if (x.querySelector('#dvf')) x.remove(); }); // only ever one deliverable window (a double tap used to stack two)
  modal(`<h2>${editing ? 'Edit deliverable' : 'New deliverable'}</h2>${editing && d.company_id ? `<p style="margin:-4px 0 8px;font-size:13px"><a class="link" href="#/companies/${d.company_id}">${esc(comps.find(c => c.id === d.company_id)?.name || 'Company page')}</a></p>` : ''}
    ${editing && (d.client_feedback || rev) ? `<div class="fbbox ${rev ? 'open' : ''}"><div style="display:flex;align-items:baseline;gap:8px"><b>${rev ? 'The client asked for changes' : 'Client feedback'}</b>${d.client_decision === 'Approved' ? '<span class="pill">Approved</span>' : ''}</div>
      ${(d.client_feedback || '').split('\n---\n').filter(Boolean).map(x => { const m = x.match(/^(\d{4}-\d{2}-\d{2}) \(([^)]*)\): ([\s\S]*)$/); return `<div class="fbr"><span class="muted" style="font-size:12px">${m ? fmtDate(m[1]) + ' · ' + esc(m[2]) : ''}</span><div style="white-space:pre-wrap">${esc(m ? m[3] : x)}</div></div>`; }).join('')}
      ${rev ? `<label style="margin-top:10px">Reply (they see it in their portal)</label><textarea id="dv-rr" style="min-height:70px" placeholder="Fixed the link, take another look.">${esc(rev.reply || '')}</textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" class="btn sm" id="dv-rev-back">Send back for review</button><button type="button" class="btn sm ghost" id="dv-rev-reply">Just reply</button></div>
        <p class="muted" style="font-size:12px;margin:6px 0 0">Send back for review moves it to Client review with your reply and closes the request and task. Just reply answers a question but keeps the request open.</p>` : ''}</div>` : ''}
    <form id="dvf">
    <label>What is it?</label><input class="input" id="dv-title" required value="${esc(d.title || '')}" placeholder="Reel: behind the counter">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <div><label>Client</label><select class="input" id="dv-co" required><option value="">—</option>${comps.map(c => `<option value="${c.id}" ${c.id === d.company_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div><label>Type</label>${selectHtml('dv-kind', KINDS, d.kind || 'Reel', false)}</div>
      <div><label>Stage</label>${selectHtml('dv-stage', DSTAGES, d.stage || 'Planned', false)}</div>
      <div><label>Who's on it</label>${selectHtml('dv-owner', ['Eric', 'Austin', 'Both'], d.owner || '')}</div>
      <div><label>Shoot date</label><input class="input" type="date" id="dv-shoot" value="${d.shoot_date || ''}"></div>
      <div><label>Due to client</label><input class="input" type="date" id="dv-due" value="${d.due || ''}"></div>
      <div><label>Post date</label><input class="input" type="date" id="dv-post" value="${d.post_date || ''}"></div>
      <div><label>Qty</label><input class="input" type="number" min="1" id="dv-qty" value="${d.qty || 1}" title="Number of photos in a set, or videos in this item"></div>
      <div><label>Other review link</label><input class="input" id="dv-rev" value="${esc(d.review_url || '')}" placeholder="Only if not using Files (Frame.io, YouTube)"></div></div>
    <label>Notes</label><textarea id="dv-notes" style="min-height:80px">${esc(d.notes || '')}</textarea>
    ${editing && d.client_decision ? `<p class="muted" style="font-size:13px;margin:10px 0 0">Client ${d.client_decision === 'Approved' ? 'approved this' : 'asked for changes'}${d.client_reviewed_at ? ' on ' + fmtDate(d.client_reviewed_at.slice(0, 10)) : ''} in their portal.</p>` : ''}

    <label>Files</label>${editing ? `<div class="dvfiles"><div id="dv-files" class="muted" style="font-size:13px">Loading files…</div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><label class="btn sm ghost" style="margin:0;cursor:pointer"><input type="file" id="dv-up" multiple hidden>Upload to Google Drive</label>
      <a class="link" id="dv-folder" target="_blank" rel="noopener" style="font-size:13px;${d.drive_folder_url ? '' : 'display:none'}" href="${esc(d.drive_folder_url || '#')}">Open folder</a></div>
      <p class="muted" style="font-size:12.5px;margin:6px 0 0">Saved to Clients / ${esc(clients?.find(c => c.id === d.company_id)?.name || 'client')} / ${esc(d.kind ? (d.kind === 'Photo set' ? 'Photos' : 'Videos') : 'Other')} / ${esc(d.title)} in Drive. The client gets Watch & download in their portal once it's in Client review.</p></div>`
      : '<p class="muted" style="font-size:13px;margin:0">Add the deliverable first, then open it to upload files.</p>'}
    <label>Posted link</label><input class="input" id="dv-url" value="${esc(d.posted_url || '')}" placeholder="Once it's live">
    <label class="chk" style="font-weight:400"><input type="checkbox" id="dv-vis" ${d.client_visible === false ? '' : 'checked'}> Client can see this in their portal</label>
    ${d.addon_amount ? `<p class="note" style="margin-top:10px"><b>Paid add-on · $${Number(d.addon_amount).toLocaleString()}</b><br><span class="muted" style="font-size:13px">${d.addon_invoice_id ? 'Invoiced. They pay it from this piece in their portal.' : 'On their next monthly invoice.'} Deleting this takes the charge back if it isn't paid yet.</span>
      <br><button type="button" class="link" id="dv-amtchg" style="font-size:13px;margin-top:6px">Change amount</button>
      <span id="dv-amtbox" class="hide" style="display:flex;gap:8px;align-items:center;margin-top:8px"><input class="input" id="dv-newamt" type="number" step="0.01" min="1" value="${Number(d.addon_amount)}" style="max-width:140px"><button type="button" class="btn sm" id="dv-amtsave">Save amount</button><button type="button" class="link" id="dv-amtx" style="font-size:13px">Cancel</button></span></p>`
      : `<label class="chk" style="font-weight:400"><input type="checkbox" id="dv-paid"> Paid add-on (billed on top of their plan)</label>
    <div id="dv-paidbox" class="hide"><div style="display:grid;grid-template-columns:1fr 2fr;gap:8px"><input class="input" id="dv-amt" type="number" step="0.01" min="1" placeholder="Amount ($)">${selectHtml('dv-when', ['Send an invoice now', 'On their next monthly invoice'], 'Send an invoice now', false)}</div>
      <p class="muted" style="font-size:12.5px;margin:6px 0 0">Bills through Stripe. They see it on this piece in their portal with a Pay button (or on next month's invoice). Needs billing set up for this client.</p></div>`}
    <div class="act">${editing ? '<button type="button" class="btn danger sm" id="dv-del" style="margin-right:auto">Delete</button>' : ''}<button type="button" class="btn ghost" id="cx">Cancel</button><button class="btn">${editing ? 'Save' : 'Add'}</button></div></form>`, (s) => {
    let dirty = false;
    $('#dvf', s).addEventListener('input', () => { dirty = true; });
    s.canClose = () => !dirty || confirmBox('Close without saving your changes?');
    $('#cx', s).onclick = () => { if (s.canClose()) s.remove(); };
    if (editing) deliverableFiles(s, d);
    if (rev) {
      const reply = async (back) => {
        const note = $('#dv-rr', s).value.trim();
        if (!back && !note) return toast('Write a reply first');
        await q(sb.from('client_requests').update({ reply: note || null }).eq('id', rev.id));
        if (back) await q(sb.from('deliverables').update({ stage: 'Client review' }).eq('id', d.id));
        s.remove(); toast(back ? 'Sent back for review' : 'Reply saved. They see it in their portal.'); onDone?.(); };
      $('#dv-rev-back', s).onclick = () => reply(true);
      $('#dv-rev-reply', s).onclick = () => reply(false);
    }
    if ($('#dv-paid', s)) {
      const price = () => { const p = ADDON_PRICE[Object.keys(ADDON_PRICE).find(k => k.toLowerCase() === $('#dv-title', s).value.trim().toLowerCase())]; if (p && !$('#dv-amt', s).value) $('#dv-amt', s).value = p; };
      $('#dv-paid', s).onchange = () => { $('#dv-paidbox', s).classList.toggle('hide', !$('#dv-paid', s).checked); if ($('#dv-paid', s).checked) { price(); $('#dv-amt', s).focus(); } };
    }
    // Fix an add-on's amount after it's approved: edits next month's charge, or reissues an unpaid invoice.
    if ($('#dv-amtchg', s)) {
      const box = $('#dv-amtbox', s), toggle = (on) => { box.classList.toggle('hide', !on); box.style.display = on ? 'flex' : 'none'; $('#dv-amtchg', s).classList.toggle('hide', on); };
      toggle(false); $('#dv-amtchg', s).onclick = () => toggle(true); $('#dv-amtx', s).onclick = () => toggle(false);
      $('#dv-amtsave', s).onclick = async () => {
        const amount = Number($('#dv-newamt', s).value); if (!(amount > 0)) return toast('Add the new amount');
        if (amount === Number(d.addon_amount)) return toggle(false);
        if (d.addon_invoice_id && !confirmBox(`Their $${Number(d.addon_amount).toLocaleString()} invoice gets voided and a new one for $${amount.toLocaleString()} is sent. OK?`)) return;
        const b = $('#dv-amtsave', s); b.disabled = true;
        try {
          const j = await portalApi({ action: 'billing_manage', as: d.company_id, op: 'addon_change', amount, description: d.title, item_id: d.addon_item_id || undefined, invoice_id: d.addon_invoice_id || undefined });
          const ids = { addon_amount: amount, addon_item_id: j.item_id || null, addon_invoice_id: j.invoice_id || null };
          await q(sb.from('deliverables').update(ids).eq('id', d.id));
          await q(sb.from('client_requests').update({ billed_amount: amount, stripe_item_id: ids.addon_item_id, stripe_invoice_id: ids.addon_invoice_id }).eq('deliverable_id', d.id));
          Object.assign(d, ids); toast(j.message); s.remove(); deliverableForm(d, clients, onDone);
        } catch (err) { toast(err.message); b.disabled = false; }
      };
    }
    if (editing) $('#dv-del', s).onclick = async () => {
      if (!confirmBox(d.addon_amount ? `Delete this deliverable? The $${Number(d.addon_amount).toLocaleString()} add-on charge comes off their bill (or its invoice is voided) unless it's already paid.` : 'Delete this deliverable?')) return;
      try { if (d.addon_invoice_id || d.addon_item_id) await portalApi({ action: 'billing_manage', as: d.company_id, op: 'addon_undo', invoice_id: d.addon_invoice_id || undefined, item_id: d.addon_invoice_id ? undefined : d.addon_item_id }); }
      catch (err) { return toast(err.message); }
      await q(sb.from('deliverables').delete().eq('id', d.id)); calSync(d.company_id); s.remove(); onDone?.(); };
    $('#dvf', s).onsubmit = async (e) => {
      e.preventDefault();
      const row = { title: $('#dv-title', s).value.trim(), company_id: $('#dv-co', s).value, kind: $('#dv-kind', s).value, stage: $('#dv-stage', s).value, owner: $('#dv-owner', s).value || null,
        shoot_date: $('#dv-shoot', s).value || null, due: $('#dv-due', s).value || null, post_date: $('#dv-post', s).value || null, 
        notes: $('#dv-notes', s).value || null, posted_url: $('#dv-url', s).value.trim() || null, client_visible: $('#dv-vis', s).checked,
        qty: Math.max(1, Number($('#dv-qty', s).value) || 1), review_url: $('#dv-rev', s).value.trim() || null };
      let billed = '';
      const saveBtn = $('#dvf button:not([type])', s);
      if (saveBtn.disabled) return;
      saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
      const fail = (msg) => { saveBtn.disabled = false; saveBtn.textContent = editing ? 'Save' : 'Add'; toast(msg); };
      if ($('#dv-paid', s)?.checked) {
        const amount = Number($('#dv-amt', s).value);
        if (!(amount > 0)) return fail('Add the add-on amount');
        if (!row.client_visible) return fail('A paid add-on has to be visible to the client');
        try {
          const j = await portalApi({ action: 'billing_manage', as: row.company_id, op: 'addon', description: `Add-on: ${row.title}`, amount, when: $('#dv-when', s).value.startsWith('Send') ? 'now' : 'next' });
          Object.assign(row, { addon_amount: amount, addon_invoice_id: j.invoice_id || null, addon_item_id: j.item_id || null }); billed = j.invoice_id ? ', invoice sent' : ', on next invoice';
        } catch (err) { return fail(err.message); }
      }
      try { if (editing) await q(sb.from('deliverables').update(row).eq('id', d.id)); else await q(sb.from('deliverables').insert(row)); }
      catch (err) { return fail(err.message || "Couldn't save. Try again."); }
      calSync(row.company_id); if (editing && d.company_id !== row.company_id) calSync(d.company_id);
      s.remove(); toast((editing ? 'Saved' : 'Added') + billed); onDone?.();
    };
  });
}

boot();
