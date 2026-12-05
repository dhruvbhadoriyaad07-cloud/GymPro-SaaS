const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const vm = require('vm');
const { execFileSync } = require('child_process');

console.log('====================================================');
console.log('TESTING BUSINESS REPORTS VIEW (#reports-view)');
console.log('====================================================\n');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

// --------------------------------------------------
// 1. HTML Markup & Print CSS Verification
// --------------------------------------------------
console.log('--- 1. Testing #reports-view Markup & @media print CSS ---');

assert(html.includes('<div id="reports-view" class="hidden space-y-5 min-w-0 max-w-full overflow-x-hidden">'), '#reports-view root container must exist with mobile zero-overflow classes');
assert(html.includes('data-view="reports"'), 'Sidebar link for Reports must exist');
assert(html.includes("'reports': 'Monthly Report'"), "switchView pageTitles['reports'] must be 'Monthly Report'");
assert(html.includes("} else if (targetView === 'reports') {"), 'switchView must have targetView === reports branch');
assert(html.includes('window.renderReportsView()'), 'switchView & listeners must invoke window.renderReportsView()');

// Everyday Khatabook-style wording & Rupee icon + non-floating chart grid assertions
assert(html.includes('FEES RECEIVED'), 'Missing FEES RECEIVED label');
assert(html.includes('PENDING FEES'), 'Missing PENDING FEES label');
assert(html.includes('NEXT 30 DAYS FEES'), 'Missing NEXT 30 DAYS FEES label');
assert(html.includes('Morning vs Evening'), 'Missing Morning vs Evening title');
assert(html.includes('Last 6 Months Fees'), 'Missing Last 6 Months Fees title');
assert(html.includes('Unpaid Members List'), 'Missing Unpaid Members List title');
assert(html.includes('Fees Pending') && html.includes('Coming Without Fees'), 'Missing simplified bottom tab labels');
assert(html.includes('grid grid-cols-6 gap-2 sm:gap-3 h-48 pt-4 mt-2'), 'Bar chart container must use h-48 pt-4 mt-2 without items-end overriding h-full');
assert(html.includes('<span class="text-lg font-extrabold text-white leading-none">₹</span>'), 'Card 1 top-right icon must use ₹ Rupee symbol instead of $ SVG');

const requiredIds = [
  'rep-month-label',
  'rep-kpi-collected',
  'rep-bar-cash',
  'rep-bar-upi',
  'rep-bar-card',
  'rep-kpi-mode-split',
  'rep-kpi-dues',
  'rep-kpi-dues-count',
  'rep-kpi-forecast',
  'rep-kpi-forecast-count',
  'rep-shift-btn-month',
  'rep-shift-btn-today',
  'rep-morning-total',
  'rep-morning-split',
  'rep-morning-checkins',
  'rep-evening-total',
  'rep-evening-split',
  'rep-evening-checkins',
  'rep-offhours-note',
  'rep-growth-bars',
  'rep-tab-dues',
  'rep-tab-dues-count',
  'rep-tab-unpaid',
  'rep-tab-unpaid-count',
  'rep-action-list'
];
requiredIds.forEach(id => {
  assert(html.includes(`id="${id}"`), `Missing required Reports element id="${id}"`);
});

assert(html.includes('onclick="window.printMonthlyReport()"'), 'Print Report button must call window.printMonthlyReport()');
assert(html.includes('onclick="window.exportReportsBackupCSV()"'), 'Excel Backup button must call window.exportReportsBackupCSV()');
assert(html.includes("onclick=\"window.setReportsShiftRange('month')\""), 'Shift range Month toggle missing');
assert(html.includes("onclick=\"window.setReportsShiftRange('today')\""), 'Shift range Today toggle missing');
assert(html.includes("onclick=\"window.setReportsActionTab('dues')\""), 'Pending Dues tab handler missing');
assert(html.includes("onclick=\"window.setReportsActionTab('unpaid')\""), 'Unpaid Check-ins tab handler missing');

assert(html.includes('@media print'), 'Missing @media print CSS rules');
assert(html.includes('#reports-view {') && html.includes('.rep-no-print'), 'Print CSS must isolate #reports-view and hide .rep-no-print');

// Verify real-time listener hooks exist in all key sync points
const listenerHooks = html.match(/!document\.getElementById\('reports-view'\)\.classList\.contains\('hidden'\)/g) || [];
assert(listenerHooks.length >= 4, `Expected real-time #reports-view hooks in members, transactions, attendance, and plans updaters (found ${listenerHooks.length})`);

console.log('✓ All HTML IDs, print CSS, routing, and real-time hooks verified.\n');

// --------------------------------------------------
// 2. Extract Real Reports Controller Code & Run VM Tests
// --------------------------------------------------
console.log('--- 2. Extracting & Testing Real Business Reports JS Logic ---');

const startMarker = '// ── Business Reports View Controller & Analytics Engine ────────────';
const endMarker = '// Initialize Dashboard Weekly Chart';
const startIdx = html.indexOf(startMarker);
const endIdx = html.indexOf(endMarker);
assert(startIdx !== -1 && endIdx > startIdx, 'Could not locate Business Reports JS block in index.html');
const reportsScriptCode = html.slice(startIdx, endIdx);

// Mock DOM Registry
function makeEl(id) {
  return {
    id,
    _tc: '',
    get textContent() { return this._tc; },
    set textContent(v) { this._tc = v == null ? '' : String(v); },
    innerHTML: '',
    title: '',
    className: '',
    style: {},
    attributes: {},
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    },
    setAttribute(k, v) { this.attributes[k] = v; },
    click() {}
  };
}

const domMap = {};
requiredIds.concat(['reports-view', 'dashboard-view', 'members-view', 'payments-view', 'attendance-view', 'plans-view', 'settings-view', 'topbar-title']).forEach(id => {
  domMap[id] = makeEl(id);
});

let printedCount = 0;
let lastDownload = null;
let lastBlobContent = null;
let toastMessages = [];

const sandbox = {
  console,
  Math,
  Date,
  Number,
  String,
  Array,
  Object,
  Set,
  Map,
  RegExp,
  JSON,
  allMembers: [],
  allTransactions: [],
  allPlans: [
    { id: 'p1', name: '1 Month', price: 1500, durationMonths: 1, status: 'active' },
    { id: 'p2', name: '3 Months', price: 4000, durationMonths: 3, status: 'active' },
    { id: 'p3', name: '1 Year', price: 12000, durationMonths: 12, status: 'active' }
  ],
  PLAN_DEFAULT_PRICES: {
    '1 Month': 1500,
    'Monthly': 1500,
    '3 Months': 4000,
    '1 Year': 12000,
    'Walk-in': 300
  },
  iso(d = new Date()) {
    const dt = d instanceof Date ? d : new Date(d);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  },
  getEntryPaymentDate(entry) {
    if (!entry) return null;
    const raw = (entry.paymentDate !== undefined && entry.paymentDate !== null)
      ? entry.paymentDate
      : (entry.d || entry.date || entry.timestamp || entry.createdAt);
    if (!raw) return null;
    if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
    if (typeof raw.toDate === 'function') return raw.toDate();
    if (typeof raw.seconds === 'number') return new Date(raw.seconds * 1000);
    if (typeof raw === 'string') {
      const ymd = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (ymd) return new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10), 12, 0, 0);
      const dt = new Date(raw);
      return isNaN(dt.getTime()) ? null : dt;
    }
    return null;
  },
  getAvatarColor() { return '#2F6BFF'; },
  showToast(msg, type) { toastMessages.push({ msg, type }); },
  Blob: function MockBlob(parts, opts) {
    lastBlobContent = parts.join('');
    this.type = opts && opts.type;
  },
  URL: {
    createObjectURL() { return 'blob:mock-url'; },
    revokeObjectURL() {}
  },
  setTimeout: (fn) => fn(),
  document: {
    getElementById(id) { return domMap[id] || null; },
    createElement(tag) {
      const el = makeEl(tag);
      el.click = function () { lastDownload = el.attributes.download; };
      return el;
    },
    body: {
      appendChild() {},
      removeChild() {}
    }
  },
  window: {
    print() { printedCount++; }
  }
};
sandbox.window.allMembers = sandbox.allMembers;
sandbox.window.allTransactions = sandbox.allTransactions;
sandbox.window.allPlans = sandbox.allPlans;

vm.runInNewContext(reportsScriptCode, sandbox);
const { computeReportsData, renderReportsView, setReportsShiftRange, setReportsActionTab, exportReportsBackupCSV, printMonthlyReport } = sandbox.window;

// --- Test Case A: Empty Data / Zero-Safe Behavior ---
const emptyRes = computeReportsData([], [], [], { now: new Date(2026, 10, 28, 10, 0, 0) });
assert.strictEqual(emptyRes.monthLabel, 'November 2026');
assert.strictEqual(emptyRes.yearMonthKey, '2026-11');
assert.strictEqual(emptyRes.monthly.total, 0);
assert.strictEqual(emptyRes.monthly.cashPct, 0);
assert.strictEqual(emptyRes.monthly.upiPct, 0);
assert.strictEqual(emptyRes.monthly.cardPct, 0);
assert.strictEqual(emptyRes.dues.total, 0);
assert.strictEqual(emptyRes.dues.count, 0);
assert.strictEqual(emptyRes.forecast.total, 0);
assert.strictEqual(emptyRes.growth.length, 6);
assert.deepEqual(emptyRes.growth.map(g => g.label), ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov']);
assert.strictEqual(emptyRes.growth.every(g => g.compactLabel === '₹0' && g.heightPct === 0), true);

renderReportsView();
assert.strictEqual(domMap['rep-kpi-collected'].textContent, '₹0');
assert.strictEqual(domMap['rep-bar-cash'].style.width, '0%');
assert.strictEqual(domMap['rep-bar-upi'].style.width, '0%');
assert.strictEqual(domMap['rep-bar-card'].style.width, '0%');
assert.strictEqual(domMap['rep-kpi-mode-split'].textContent, 'Cash: ₹0 · UPI: ₹0 · Card: ₹0');
assert(domMap['rep-growth-bars'].innerHTML.includes('height: 6px;') && domMap['rep-growth-bars'].innerHTML.includes('rounded-full bg-slate-200'), 'Zero-amount bars must sit at bottom as 6px grey pill');
assert(domMap['rep-action-list'].innerHTML.includes('No pending fees right now!'));
setReportsActionTab('unpaid');
assert(domMap['rep-action-list'].innerHTML.includes('No one is coming without fees today!'));
setReportsActionTab('dues');
console.log('✓ Test Case A (Zero-state & zero-safe split bars + empty states) passed.');

// --- Test Case B: Full Real Data Simulation ---
const nowRef = new Date();
const curY = nowRef.getFullYear();
const curM = nowRef.getMonth();
const pad2 = n => String(n).padStart(2, '0');
const todayIso = `${curY}-${pad2(curM + 1)}-${pad2(nowRef.getDate())}`;

const dDaysOffset = (offsetDays) => {
  const d = new Date(curY, curM, nowRef.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const monthTxDate = (day) => `${curY}-${pad2(curM + 1)}-${pad2(Math.min(day, 28))}`;
const prevMonthDate = (monthsAgo, day = 15) => {
  const d = new Date(curY, curM - monthsAgo, day);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

// Pick an earlier day in the SAME calendar month that isn't todayIso (for m6)
const otherDayInCurMonth = monthTxDate(nowRef.getDate() === 1 ? 2 : 1);

sandbox.allMembers = [
  // Expired 1 day ago (Plan: 3 Months => 4000), checked in today morning (1 unpaid visit after expiry)
  {
    id: 'm1', memberId: 'GYM-101', name: 'Rohan "Rocky" Sharma', phone: '9876543210',
    plan: '3 Months', expiryDate: dDaysOffset(-1), status: 'expired',
    attendanceHistory: [dDaysOffset(-3), todayIso], lastCheckIn: todayIso, lastCheckInTime: '07:30\u202fAM'
  },
  // Expired 12 days ago (custom fee: 2200), visited 2 days after expiry + today evening (2 unpaid visits)
  {
    id: 'm2', memberId: 'GYM-102', name: 'Priya Singh', phone: '9876500001',
    plan: 'Custom Plan', fee: 2200, expiryDate: dDaysOffset(-12), status: 'expired',
    attendanceHistory: [dDaysOffset(-10), todayIso], lastCheckIn: todayIso, lastCheckInTime: '06:45\u202fPM'
  },
  // Expired 25 days ago (missing plan & fee -> must safely yield 0, NOT NaN!), never visited after expiry
  {
    id: 'm3', memberId: 'GYM-103', name: 'Zero Fee Member', phone: '9999999999',
    plan: '', expiryDate: dDaysOffset(-25), status: 'expired',
    attendanceHistory: [dDaysOffset(-30)]
  },
  // Active expiring in 5 days -> included in Next 30 Days Forecast (1 Year = 12000), checked in today morning
  {
    id: 'm4', memberId: 'GYM-104', name: 'Ankit Verma', phone: '9811122233',
    plan: '1 Year', expiryDate: dDaysOffset(5), status: 'active',
    attendanceHistory: [todayIso], lastCheckIn: todayIso, lastCheckInTime: '09:15 AM'
  },
  // Active expiring today (0 days) -> included in Next 30 Days Forecast (1 Month = 1500), checked in today off-hours 1:30 PM
  {
    id: 'm5', memberId: 'GYM-105', name: 'Karan Patel', phone: '9822233344',
    plan: '1 Month', expiryDate: dDaysOffset(0), status: 'active',
    attendanceHistory: [todayIso], lastCheckIn: todayIso, lastCheckInTime: '01:30 PM'
  },
  // Active expiring in 45 days -> NOT in 30 day forecast; checked in earlier this month at 8:00 PM
  {
    id: 'm6', memberId: 'GYM-106', name: 'Neha Kapoor', phone: '9833344455',
    plan: '1 Year', expiryDate: dDaysOffset(45), status: 'active',
    attendanceHistory: [otherDayInCurMonth], lastCheckIn: otherDayInCurMonth, lastCheckInTime: '08:00 PM'
  }
];
sandbox.window.allMembers = sandbox.allMembers;

sandbox.allTransactions = [
  // Today morning Cash 1500
  { id: 't1', name: 'Vikram', memberId: 'GYM-201', amount: 1500, mode: 'Cash', type: 'New Membership', date: todayIso, time: '08:20 AM' },
  // Today evening UPI 4000
  { id: 't2', name: 'Ankit Verma', memberId: 'GYM-104', amount: 4000, mode: 'UPI', type: 'Renewal', date: todayIso, time: '07:15\u202fPM' },
  // Earlier this month off-hours (14:00) UPI 500
  { id: 't3', name: 'Walk-in, Guest', memberId: '', amount: 500, mode: 'UPI', type: 'Walk-in', date: otherDayInCurMonth, time: '02:00 PM' },
  // Last month 32000 (tests ₹32k formatting)
  { id: 't4', name: 'Bulk Batch', memberId: 'GYM-900', amount: 32000, mode: 'Card', type: 'Renewal', date: prevMonthDate(1, 10), time: '10:00 AM' },
  // 2 months ago 1500 (tests ₹1.5k formatting)
  { id: 't5', name: 'Old Member', memberId: 'GYM-901', amount: 1500, mode: 'Cash', type: 'New Membership', date: prevMonthDate(2, 12), time: '06:00 PM' }
];
sandbox.window.allTransactions = sandbox.allTransactions;

// Count expected morning check-ins in current month cleanly (handle month boundary on -3d for m1)
const m1EarlierInCurMonth = dDaysOffset(-3).startsWith(`${curY}-${pad2(curM + 1)}`) ? 1 : 0;
const m2EarlierInCurMonth = dDaysOffset(-10).startsWith(`${curY}-${pad2(curM + 1)}`) ? 1 : 0;

const resB = computeReportsData(sandbox.allMembers, sandbox.allTransactions, sandbox.allPlans, {
  now: new Date(curY, curM, nowRef.getDate(), 12, 0, 0),
  shiftRange: 'month'
});

assert.strictEqual(resB.monthly.total, 6000, 'Monthly total must be 1500 + 4000 + 500 = 6000');
assert.strictEqual(resB.monthly.cash, 1500);
assert.strictEqual(resB.monthly.upi, 4500);
assert.strictEqual(resB.monthly.card, 0);
assert.strictEqual(resB.monthly.cashPct, 25);
assert.strictEqual(resB.monthly.upiPct, 75);
assert.strictEqual(resB.monthly.cardPct, 0, 'Zero-collection Card must stay 0%');

assert.strictEqual(resB.dues.total, 6200, 'Pending dues must be 4000 + 2200 + 0 = 6200 (no NaN)');
assert.strictEqual(resB.dues.count, 3);
assert.strictEqual(resB.dues.items[0].name, 'Rohan "Rocky" Sharma', 'Most recently expired (-1d) must sort first');
assert.strictEqual(resB.dues.items[1].name, 'Priya Singh', 'Expired -12d must sort second');
assert.strictEqual(resB.dues.items[2].dueAmount, 0, 'Missing plan/fee member must resolve safely to ₹0');

assert.strictEqual(resB.forecast.total, 13500, '30-day forecast must sum m4 (12000) + m5 (1500) = 13500');
assert.strictEqual(resB.forecast.count, 2);

assert.strictEqual(resB.shifts.morning.total, 1500);
assert.strictEqual(resB.shifts.evening.total, 4000);
assert.strictEqual(resB.shifts.offhours.total, 500);
assert.strictEqual(resB.shifts.morning.checkins, 2 + m1EarlierInCurMonth);
assert.strictEqual(resB.shifts.evening.checkins, 2 + m2EarlierInCurMonth);
assert.strictEqual(resB.shifts.offhours.checkins, 1);

assert.strictEqual(resB.growth[4].compactLabel, '₹32k', 'Last month ₹32,000 must format as ₹32k');
assert.strictEqual(resB.growth[4].heightPct, 100, 'Highest month must scale to 100%');
assert.strictEqual(resB.growth[3].compactLabel, '₹1.5k', '2 months ago ₹1,500 must format as ₹1.5k');
assert.strictEqual(resB.growth[5].isCurrent, true);
assert.strictEqual(resB.growth[5].compactLabel, '₹6k');

assert.strictEqual(resB.unpaidCheckins.length, 2, 'Only m1 and m2 have visits after expiry');
const m1Unpaid = resB.unpaidCheckins.find(u => u.memberId === 'GYM-101');
const m2Unpaid = resB.unpaidCheckins.find(u => u.memberId === 'GYM-102');
assert.strictEqual(m1Unpaid.unpaidVisits, 1, 'm1 visited 1 time after expiry');
assert.strictEqual(m2Unpaid.unpaidVisits, 2, 'm2 visited 2 times after expiry');
console.log('✓ Test Case B (Monthly KPIs, Dues sorting, 30d Forecast, Shifts, 6-Month Trend, Unpaid Check-ins) passed.');

// --- Test Case C: DOM Rendering & Interactive Toggles ---
renderReportsView();
assert.strictEqual(domMap['rep-kpi-collected'].textContent, '₹6,000');
assert.strictEqual(domMap['rep-bar-cash'].style.width, '25%');
assert.strictEqual(domMap['rep-bar-upi'].style.width, '75%');
assert.strictEqual(domMap['rep-bar-card'].style.width, '0%');
assert.strictEqual(domMap['rep-kpi-mode-split'].textContent, 'Cash: ₹1,500 · UPI: ₹4,500 · Card: ₹0');
assert.strictEqual(domMap['rep-kpi-dues'].textContent, '₹6,200');
assert.strictEqual(domMap['rep-kpi-dues-count'].textContent, '3 Members unpaid');
assert.strictEqual(domMap['rep-kpi-forecast'].textContent, '₹13,500');
assert.strictEqual(domMap['rep-kpi-forecast-count'].textContent, 'From 2 members');
assert.strictEqual(domMap['rep-tab-dues-count'].textContent, '3');
assert.strictEqual(domMap['rep-tab-unpaid-count'].textContent, '2');
assert.strictEqual(domMap['rep-offhours-note'].classList.contains('hidden'), false, 'Off-hours note should be visible when offhours > 0');
assert(domMap['rep-growth-bars'].innerHTML.includes('₹32k') && domMap['rep-growth-bars'].innerHTML.includes('₹1.5k'));
assert(domMap['rep-growth-bars'].innerHTML.includes('w-full flex-1 flex flex-col items-center justify-end'), 'Amount labels must live inside flex-1 justify-end bar stack directly above bars');
assert(domMap['rep-action-list'].innerHTML.includes('Rohan &quot;Rocky&quot; Sharma'), 'Member name must be HTML escaped safely');
assert(domMap['rep-action-list'].innerHTML.includes('window.sendWhatsAppReminder') && domMap['rep-action-list'].innerHTML.includes('window.openMemberRenewDrawer'));
assert(domMap['rep-action-list'].innerHTML.includes('Add Fees') && !domMap['rep-action-list'].innerHTML.includes('>Renew<'), 'Reports list button must say Add Fees');

// Switch Shift Range to Today
setReportsShiftRange('today');
assert.strictEqual(domMap['rep-morning-total'].textContent, '₹1,500');
assert.strictEqual(domMap['rep-morning-checkins'].textContent, '2 Members came');
assert.strictEqual(domMap['rep-evening-total'].textContent, '₹4,000');
assert.strictEqual(domMap['rep-evening-checkins'].textContent, '1 Member came');
assert.strictEqual(domMap['rep-offhours-note'].textContent.includes('Other Time (Afternoon / Night):'), true);
assert.strictEqual(domMap['rep-offhours-note'].textContent.includes('1 member'), true);

// Switch Action Tab to Unpaid Check-ins
setReportsActionTab('unpaid');
assert(domMap['rep-action-list'].innerHTML.includes('2 unpaid visits · Expired'));
assert(domMap['rep-action-list'].innerHTML.includes('1 unpaid visit · Expired'));
assert(!domMap['rep-action-list'].innerHTML.includes('Zero Fee Member'), 'Members without unpaid check-ins must not appear in Unpaid Check-ins tab');
console.log('✓ Test Case C (DOM rendering, HTML escaping, Shift toggle & Action tabs) passed.');

// --- Test Case D: Year Boundary Growth Trend (Jan 2026 -> Aug..Jan) ---
const janRes = computeReportsData([], [
  { id: 'yb1', amount: 10000, mode: 'Cash', date: '2025-08-10', time: '09:00 AM' },
  { id: 'yb2', amount: 5000, mode: 'UPI', date: '2026-01-05', time: '07:00 PM' }
], [], { now: new Date(2026, 0, 15, 10, 0, 0) });
assert.deepEqual(janRes.growth.map(g => g.label), ['Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan']);
assert.strictEqual(janRes.growth[0].compactLabel, '₹10k');
assert.strictEqual(janRes.growth[5].compactLabel, '₹5k');
assert.strictEqual(janRes.growth[5].isCurrent, true);
console.log('✓ Test Case D (Cross-year 6-month trend) passed.');

// --- Test Case E: Excel Backup CSV & Print Report ---
const csvRes = exportReportsBackupCSV();
assert.strictEqual(csvRes.filename, `GymPro_Monthly_Backup_${curY}-${pad2(curM + 1)}.csv`);
assert(lastBlobContent.startsWith('\uFEFF'), 'CSV should include UTF-8 BOM for clean Excel ₹ rendering');
assert(lastBlobContent.includes('--- MONTHLY SUMMARY ---'));
assert(lastBlobContent.includes('--- PENDING DUES LIST ---'));
assert(lastBlobContent.includes('--- CURRENT MONTH TRANSACTIONS ---'));
assert(lastBlobContent.includes('"Rohan ""Rocky"" Sharma"'), 'CSV quotes must be properly escaped');
assert(lastBlobContent.includes('"Walk-in, Guest"'), 'CSV commas must be properly quoted');

printMonthlyReport();
assert.strictEqual(printedCount, 1, 'printMonthlyReport() must invoke window.print()');
console.log('✓ Test Case E (Excel Backup CSV export & Print trigger) passed.\n');

// --------------------------------------------------
// 3. Validate Syntax of All Inline Script Blocks in index.html
// --------------------------------------------------
console.log('--- 3. Validating All Inline Script Syntax in index.html ---');
const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
let sMatch;
let scriptCount = 0;
let checkedModule = false;
while ((sMatch = scriptRe.exec(html)) !== null) {
  const attrs = sMatch[1] || '';
  const body = sMatch[2] || '';
  if (!body.trim()) continue;
  scriptCount++;
  const isModule = /\btype\s*=\s*["']module["']/i.test(attrs);
  if (isModule) checkedModule = true;
  const ext = isModule ? '.mjs' : '.js';
  const tmpFile = path.join(os.tmpdir(), `gympro_syntax_check_${process.pid}_${scriptCount}${ext}`);
  fs.writeFileSync(tmpFile, body, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
  } catch (err) {
    const stderr = err && err.stderr ? err.stderr.toString('utf8') : String(err);
    assert.fail(`Syntax error in inline <script${attrs ? ' ' + attrs.trim() : ''}> #${scriptCount}:\n${stderr}`);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
}
assert(checkedModule, 'Expected <script type="module"> in index.html');
assert(scriptCount >= 3, 'Expected inline scripts in index.html');
console.log(`✓ Verified V8 syntax (--check) of all ${scriptCount} inline <script> blocks in index.html (including ES module)!\n`);

console.log('====================================================');
console.log('ALL BUSINESS REPORTS VIEW TESTS PASSED! ✅');
console.log('====================================================');
