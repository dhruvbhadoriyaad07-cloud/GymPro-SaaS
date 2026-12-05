const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const assert = require('assert');
const vm = require('vm');
const { execFileSync } = require('child_process');

console.log('==========================================================');
console.log('TESTING SURGICAL RECENT TRANSACTIONS & CASH HEADER EDITS');
console.log('==========================================================\n');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const lines = html.split('\n');

// 1. Line Count, </html>, and Untouched Function Verification
console.log('--- 1. Verifying File Integrity & Untouched Functions ---');
assert(html.trimEnd().endsWith('</html>'), 'index.html must end cleanly with </html>');
const lineDelta = lines.length - 13508;
assert(Math.abs(lineDelta) <= 15, `Line count delta (${lineDelta}) must stay within ±15 lines`);

const swIdx = lines.findIndex(l => l.includes('function switchView('));
const rqIdx = lines.findIndex(l => l.includes('window.recordQuickPayment'));
const rqEnd = lines.findIndex((l, i) => i > rqIdx && l.includes('window.switchView'));
const swHash = crypto.createHash('sha256').update(lines.slice(swIdx, rqIdx).join('\n')).digest('hex');
const rqHash = crypto.createHash('sha256').update(lines.slice(rqIdx, rqEnd).join('\n')).digest('hex');
assert.strictEqual(swHash, 'e3845f438301693785f73ea3fcbb0cd859313e7862dc92d5bd65cf9d47d85dfd', 'switchView must NOT be modified');
assert.strictEqual(rqHash, '6a4fa2c8f8dd7489a669f13fe7683aad3038de95f2d0ff564f7a45d9f9664aa7', 'window.recordQuickPayment must NOT be modified');
console.log(`✓ Total lines: ${lines.length} (delta +${lineDelta}), ends with </html>, switchView & recordQuickPayment verified byte-identical.\n`);

// 2. node --check on every <script> block + combined virtual JS document
console.log('--- 2. Running node --check on All <script> Blocks ---');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
let checkedCount = 0;
scripts.forEach((m, i) => {
  if (!m[2].trim()) return;
  checkedCount++;
  const isMod = /\btype\s*=\s*["']module["']/i.test(m[1]);
  const tmp = path.join(os.tmpdir(), `gympro_surgical_${process.pid}_${i}${isMod ? '.mjs' : '.js'}`);
  fs.writeFileSync(tmp, m[2], 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    console.log(`✓ Script #${checkedCount} (${isMod ? 'type="module"' : 'classic'}, ${m[2].length} bytes): node --check PASSED`);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
});
assert(checkedCount === 4, `Expected 4 inline script blocks, got ${checkedCount}`);

// 3. Check #cash-section Header Pills
console.log('\n--- 3. Verifying #cash-section Header Pills ---');
const cashStart = html.indexOf('id="cash-section"');
const cashEnd = html.indexOf('SECTION 3: CHARTS ROW', cashStart);
assert(cashStart !== -1 && cashEnd > cashStart, 'Could not locate #cash-section');
const cashSectionHtml = html.slice(cashStart, cashEnd);

assert(!cashSectionHtml.includes('Firestore Real-time'), 'Must replace "Firestore Real-time" pill');
assert(!cashSectionHtml.includes('Record Entry'), 'Must replace "+ Record Entry" button text');
assert(!cashSectionHtml.includes('+ +'), 'Must not render duplicate "+ +"');
assert(/\bLive\b/.test(cashSectionHtml), 'Status pill must say "Live"');
assert(cashSectionHtml.includes('Add Payment') && cashSectionHtml.includes('M12 4v16m8-8H4'), 'Blue button must keep single + SVG icon and say Add Payment');
console.log('✓ Header pills verified: "Live" and single + "Add Payment".\n');

// 4. Test modeIcon & Both updateDashboardTransactions Renderers in VM
console.log('--- 4. Testing modeIcon & Both #transactions-list Renderers ---');
assert(!html.includes('renderRecentTransactionsList'), 'Must NOT extract a new helper per strict rule');

const fnModeStart = html.indexOf('function modeIcon(mode)');
const formatEnd = html.indexOf('// Universal timestamp extractor');
const typeFmtStart = html.indexOf('function formatTxTypeLabel(');
const updEnd = html.indexOf('function renderWeeklyChart(');
const winUpdStart = html.indexOf('window.updateDashboardTransactions = function (txList)');
const winUpdEnd = html.indexOf('window.initPaymentsTab = function ()', winUpdStart);

assert(fnModeStart !== -1 && formatEnd > fnModeStart, 'Missing modeIcon/formatTxDateTime');
assert(typeFmtStart !== -1 && updEnd > typeFmtStart, 'Missing updateDashboardTransactions');
assert(winUpdStart !== -1 && winUpdEnd > winUpdStart, 'Missing window.updateDashboardTransactions');

const testCode = [
  html.slice(fnModeStart, formatEnd),
  html.slice(typeFmtStart, updEnd),
  html.slice(winUpdStart, winUpdEnd),
  'this.__localUpdateDashboardTransactions = updateDashboardTransactions;'
].join('\n');

const listEl = { innerHTML: '' };
const sandbox = {
  document: {
    getElementById(id) {
      if (id === 'transactions-list') return listEl;
      return null;
    }
  },
  window: {},
  allTransactions: [],
  allMembers: [],
  updateCollectedKpi() {},
  getMergedTodayTransactions() { return []; },
  renderTodayCashBreakdown() {},
  renderPaymentsLedger() {},
  sortTxNewestFirst: (l) => [...l],
  Number,
  String,
  Array
};

vm.runInNewContext(testCode, sandbox);

// Verify compact mode pill classes across all modes + fallback
['UPI', 'Cash', 'Card', 'NEFT'].forEach(m => {
  const badgeHtml = sandbox.modeIcon(m);
  assert(badgeHtml.includes('px-2 py-0.5 text-[10px] sm:px-2.5 sm:py-1 sm:text-xs whitespace-nowrap'), `Missing responsive compact pill classes for mode ${m}`);
});

const sampleTx = [
  { id: '1', name: 'Rahul Sharma', type: 'New Membership', mode: 'UPI', amount: 1500, date: '2026-11-19', time: '10:55 PM' },
  { id: '2', name: 'Anita Verma', type: 'Renewal', mode: 'Cash', amount: 4000, date: '2026-11-20', time: '09:15 AM' }
];

[sandbox.__localUpdateDashboardTransactions, sandbox.window.updateDashboardTransactions].forEach((fn, idx) => {
  listEl.innerHTML = '';
  fn(sampleTx);
  const rendered = listEl.innerHTML;
  assert(rendered.includes('flex items-center justify-between gap-2.5 sm:gap-3 py-2.5 sm:py-3 px-2.5 sm:px-3 rounded-lg hover:bg-neutral-800/40 transition-colors'), `Renderer #${idx + 1}: row wrapper mismatch`);
  assert(rendered.includes('w-9 h-9 sm:w-10 sm:h-10'), `Renderer #${idx + 1}: responsive avatar size mismatch`);
  assert(rendered.includes('font-semibold text-sm text-slate-900 truncate'), `Renderer #${idx + 1}: name classes mismatch`);
  assert(rendered.includes('text-[11px] sm:text-xs text-slate-500 leading-snug mt-0.5'), `Renderer #${idx + 1}: split metadata wrapper mismatch`);
  assert(rendered.includes('<span class="block sm:inline">New Membership</span>'), `Renderer #${idx + 1}: New Membership missing`);
  assert(rendered.includes('<span class="block sm:inline">Old Member Fees</span>'), `Renderer #${idx + 1}: Old Member Fees mapping missing`);
  assert(rendered.includes('19 Nov 2026 · 10:55 PM'), `Renderer #${idx + 1}: formatted date/time missing`);
  const metaMatch = rendered.match(/<div class="text-\[11px\] sm:text-xs text-slate-500[\s\S]*?<\/div>/);
  assert(metaMatch && !metaMatch[0].includes('truncate') && !metaMatch[0].includes('whitespace-nowrap'), `Renderer #${idx + 1}: metadata must not truncate or force nowrap on mobile`);
  assert(rendered.includes('flex flex-col-reverse sm:flex-row items-end sm:items-center gap-1 sm:gap-3 shrink-0'), `Renderer #${idx + 1}: right stack mismatch`);
  const pillIdx = rendered.indexOf('📲 UPI');
  const amtIdx = rendered.indexOf('₹1,500');
  assert(pillIdx !== -1 && amtIdx > pillIdx, `Renderer #${idx + 1}: mode pill must come before amount in DOM`);
});

console.log('✓ modeIcon and both updateDashboardTransactions renderers verified cleanly!\n');
console.log('==========================================================');
console.log('ALL SURGICAL EDIT CHECKS PASSED! ✅');
console.log('==========================================================');
