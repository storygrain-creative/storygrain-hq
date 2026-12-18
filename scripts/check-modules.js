// Parses the HQ and portal scripts the way the browser does (as ES modules), so a duplicate name or other
// load-time error is caught before deploy. Plain `node --check` misses these.
// Run: node --experimental-vm-modules --no-warnings scripts/check-modules.js public/app.js portal/portal.js
const vm = require('vm'), fs = require('fs');
let bad = 0;
for (const f of process.argv.slice(2)) {
  try { new vm.SourceTextModule(fs.readFileSync(f, 'utf8')); console.log('ok  ', f); }
  catch (e) { bad = 1; console.log('FAIL', f, e.message); }
}
process.exit(bad);
