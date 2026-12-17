// Which backend this copy of HQ or the portal talks to, chosen by the address it is served from.
// Keep public/env.js and portal/env.js identical (they are two Netlify sites, so each needs its own copy).
//
// production: hq.storygrain.co, client.storygrain.co and their own Netlify addresses. Nothing else.
// staging:    every other address: localhost, the GitHub Pages staging site, Netlify branch deploys.
//             Unknown addresses fall to staging on purpose, so a stray preview can never touch live data.
//
// Both keys are publishable (safe in the browser). Data is protected by row level security
// and by the edge functions, never by hiding these values.

const PRODUCTION_HOSTS = ['hq.storygrain.co', 'client.storygrain.co', 'storygrain-hq.netlify.app', 'storygrain-client.netlify.app'];

const BACKENDS = {
  production: {
    supabaseUrl: 'https://trbophwlffilglnqtgua.supabase.co',
    supabaseKey: 'sb_publishable_BeLgodyWrh4aXjo_xsCxeQ_nqPe-ZzO',
    stripePk: 'pk_test_51UiiZhRtzb4OsR01xeekZRWEkgVY9cNTqh54hg3yiqYPlbzCEehUMhDSUGv9cUflAI622ci2iBLMFxlhr8k5T6ET00PUo3g53y', // swap for the live one in January
  },
  staging: {
    supabaseUrl: 'https://jpsnnqsplmpxdsltpnsd.supabase.co',
    supabaseKey: 'sb_publishable_4fRnLorl-lBwUbWmITiNAw_1THPA-H7',
    stripePk: 'pk_test_51UiiZhRtzb4OsR01xeekZRWEkgVY9cNTqh54hg3yiqYPlbzCEehUMhDSUGv9cUflAI622ci2iBLMFxlhr8k5T6ET00PUo3g53y', // always test mode
  },
};

const host = location.hostname;
const name = PRODUCTION_HOSTS.includes(host) ? 'production' : 'staging';

// Staging and local dev serve the portal at the site root and HQ under hq/ (same layout as GitHub Pages).
const base = host.endsWith('github.io') ? location.origin + '/' + location.pathname.split('/')[1] + '/' : location.origin + '/';
const urls = name === 'production'
  ? { hq: 'https://hq.storygrain.co/', portal: 'https://client.storygrain.co/' }
  : { hq: base + 'hq/', portal: base };

export const ENV = Object.freeze({
  name,
  isProduction: name === 'production',
  local: host === 'localhost' || host === '127.0.0.1',
  ...BACKENDS[name],
  hqUrl: urls.hq,
  portalUrl: urls.portal,
});

// A visible ribbon everywhere except production, so nobody mistakes staging for the real thing.
if (!ENV.isProduction && typeof document !== 'undefined') {
  const add = () => {
    if (document.getElementById('env-ribbon')) return;
    const el = document.createElement('div');
    el.id = 'env-ribbon';
    el.textContent = ENV.local ? 'Local · staging data' : 'Staging · test data, no real emails or payments';
    el.style.cssText = 'position:fixed;left:50%;bottom:0;transform:translateX(-50%);z-index:99999;background:#B46F78;color:#fff;font:600 11px/1 system-ui,sans-serif;letter-spacing:.04em;padding:5px 10px;border-radius:6px 6px 0 0;pointer-events:none;opacity:.92';
    document.body.appendChild(el);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
}
