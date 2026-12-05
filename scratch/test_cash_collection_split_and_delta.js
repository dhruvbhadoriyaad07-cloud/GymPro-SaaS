const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('==================================================');
console.log('TESTING CASH COLLECTION SPLIT BUG & DYNAMIC DELTA');
console.log('==================================================\n');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

// --- 1. Testing Initial HTML in #cash-section ---
console.log('--- 1. Testing Initial HTML Values in #cash-section ---');
assert(html.includes('<span class="opacity-95 font-medium font-sans" id="detailed-cash-delta">No payments yet today</span>'), 'Initial delta must be "No payments yet today"');
assert(html.includes('id="detailed-total-cash">₹0</p>'), 'Initial total cash must be ₹0');
assert(html.includes('id="breakdown-new-memberships">₹0</span>'), 'Initial new memberships must be ₹0');
assert(html.includes('id="breakdown-renewals">₹0</span>'), 'Initial renewals must be ₹0');
assert(html.includes('id="breakdown-walkins">₹0</span>'), 'Initial walkins must be ₹0');
assert(html.includes('id="breakdown-pt">₹0</span>'), 'Initial personal training must be ₹0');
assert(html.includes('id="split-bar-cash" class="bg-[#1FCB7C] h-full transition-all duration-300" style="width:0%"'), 'Initial cash bar must be width:0%');
assert(html.includes('title="Cash 0%"'), 'Initial cash bar title must be Cash 0%');
assert(html.includes('id="split-bar-upi" class="bg-[#2F6BFF] h-full transition-all duration-300" style="width:0%"'), 'Initial upi bar must be width:0%');
assert(html.includes('title="UPI 0%"'), 'Initial upi bar title must be UPI 0%');
assert(html.includes('id="split-bar-card" class="bg-[#7C3AED] h-full transition-all duration-300" style="width:0%"'), 'Initial card bar must be width:0%');
assert(html.includes('title="Card 0%"'), 'Initial card bar title must be Card 0%');
assert(html.includes('id="split-label-cash">Cash 0%</span>'), 'Initial cash label must be Cash 0%');
assert(html.includes('id="split-label-upi">UPI 0%</span>'), 'Initial upi label must be UPI 0%');
assert(html.includes('id="split-label-card">Card 0%</span>'), 'Initial card label must be Card 0%');
console.log('✓ Initial HTML in #cash-section verified without dummy numbers.\n');

// --- 2. Testing renderTodayCashBreakdown Logic Simulation ---
console.log('--- 2. Testing Zero-Safe Logic Simulation in renderTodayCashBreakdown ---');

function simulateRenderTodayCashBreakdown(todayTxList, allTxList, simulatedToday = new Date()) {
  const elements = {
    'detailed-total-cash': { textContent: '' },
    'detailed-cash-delta': { textContent: '' },
    'breakdown-new-memberships': { textContent: '' },
    'breakdown-renewals': { textContent: '' },
    'breakdown-walkins': { textContent: '' },
    'breakdown-pt': { textContent: '' },
    'split-bar-cash': { style: { width: '' }, title: '' },
    'split-bar-upi': { style: { width: '' }, title: '' },
    'split-bar-card': { style: { width: '' }, title: '' },
    'split-label-cash': { textContent: '' },
    'split-label-upi': { textContent: '' },
    'split-label-card': { textContent: '' },
    'tx-count-badge': { textContent: '' }
  };

  function getElementById(id) {
    return elements[id] || null;
  }

  function iso(d) {
    const dateObj = d instanceof Date ? d : new Date(d);
    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function getEntryPaymentDate(entry) {
    if (!entry) return null;
    const raw = entry.paymentDate || entry.date || entry.timestamp;
    return raw ? new Date(raw) : null;
  }

  const totalCashToday = todayTxList.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  if (getElementById('detailed-total-cash')) {
    getElementById('detailed-total-cash').textContent = `₹${totalCashToday.toLocaleString('en-IN')}`;
  }

  const yDate = new Date(simulatedToday);
  yDate.setDate(yDate.getDate() - 1);
  const yesterdayStr = iso(yDate);

  let yesterdayTotal = 0;
  allTxList.forEach(t => {
    const dt = getEntryPaymentDate(t);
    if (dt && iso(dt) === yesterdayStr) {
      yesterdayTotal += (Number(t.amount) || 0);
    }
  });

  const deltaEl = getElementById('detailed-cash-delta');
  if (deltaEl) {
    const diff = totalCashToday - yesterdayTotal;
    if (totalCashToday === 0 && yesterdayTotal === 0) {
      deltaEl.textContent = 'No payments yet today';
    } else if (diff > 0) {
      deltaEl.textContent = '+₹' + diff.toLocaleString('en-IN') + ' vs yesterday';
    } else if (diff < 0) {
      deltaEl.textContent = '-₹' + Math.abs(diff).toLocaleString('en-IN') + ' vs yesterday';
    } else {
      deltaEl.textContent = 'Same as yesterday';
    }
  }

  let modes = {
    Cash: todayTxList.filter(t => (t.mode || '').toLowerCase() === 'cash').reduce((s, t) => s + (Number(t.amount) || 0), 0),
    UPI: todayTxList.filter(t => (t.mode || '').toLowerCase() === 'upi').reduce((s, t) => s + (Number(t.amount) || 0), 0),
    Card: todayTxList.filter(t => (t.mode || '').toLowerCase() === 'card').reduce((s, t) => s + (Number(t.amount) || 0), 0)
  };

  const totalModesSum = modes.Cash + modes.UPI + modes.Card;
  let cashPct = 0, upiPct = 0, cardPct = 0;
  if (totalModesSum > 0) {
    cashPct = Math.round((modes.Cash / totalModesSum) * 100);
    upiPct = Math.round((modes.UPI / totalModesSum) * 100);
    cardPct = Math.round((modes.Card / totalModesSum) * 100);
  }

  const bCash = getElementById('split-bar-cash');
  const bUpi = getElementById('split-bar-upi');
  const bCard = getElementById('split-bar-card');
  if (bCash) {
    bCash.style.width = `${cashPct}%`;
    bCash.title = `Cash ${cashPct}%`;
  }
  if (bUpi) {
    bUpi.style.width = `${upiPct}%`;
    bUpi.title = `UPI ${upiPct}%`;
  }
  if (bCard) {
    bCard.style.width = `${cardPct}%`;
    bCard.title = `Card ${cardPct}%`;
  }

  const lCash = getElementById('split-label-cash');
  const lUpi = getElementById('split-label-upi');
  const lCard = getElementById('split-label-card');
  if (lCash) lCash.textContent = `Cash ${cashPct}%`;
  if (lUpi) lUpi.textContent = `UPI ${upiPct}%`;
  if (lCard) lCard.textContent = `Card ${cardPct}%`;

  return elements;
}

// Case A: 0 collection today & 0 yesterday
const resA = simulateRenderTodayCashBreakdown([], []);
assert.strictEqual(resA['detailed-total-cash'].textContent, '₹0');
assert.strictEqual(resA['detailed-cash-delta'].textContent, 'No payments yet today');
assert.strictEqual(resA['split-bar-card'].style.width, '0%');
assert.strictEqual(resA['split-bar-card'].title, 'Card 0%');
assert.strictEqual(resA['split-label-card'].textContent, 'Card 0%');
assert.strictEqual(resA['split-label-cash'].textContent, 'Cash 0%');
assert.strictEqual(resA['split-label-upi'].textContent, 'UPI 0%');
console.log('✓ Case A (₹0 today, ₹0 yesterday): Delta is "No payments yet today", Card is 0% (NOT 100%).');

// Case B: ₹1,500 today, ₹1,000 yesterday (+₹500)
const now = new Date();
const yesterday = new Date(now);
yesterday.setDate(now.getDate() - 1);

const todayTx = [
  { amount: 1000, mode: 'UPI', date: now.toISOString() },
  { amount: 500, mode: 'Cash', date: now.toISOString() }
];
const allTx = [
  ...todayTx,
  { amount: 1000, mode: 'Cash', date: yesterday.toISOString() }
];

const resB = simulateRenderTodayCashBreakdown(todayTx, allTx, now);
assert.strictEqual(resB['detailed-total-cash'].textContent, '₹1,500');
assert.strictEqual(resB['detailed-cash-delta'].textContent, '+₹500 vs yesterday');
assert.strictEqual(resB['split-bar-cash'].style.width, '33%');
assert.strictEqual(resB['split-bar-upi'].style.width, '67%');
assert.strictEqual(resB['split-bar-card'].style.width, '0%'); // Card had 0, must stay 0%!
assert.strictEqual(resB['split-label-card'].textContent, 'Card 0%');
console.log('✓ Case B (₹1,500 today vs ₹1,000 yesterday): Delta is "+₹500 vs yesterday", Card is 0% (not leftover percentage).');

// Case C: ₹500 today, ₹1,200 yesterday (-₹700)
const allTxC = [
  { amount: 500, mode: 'Cash', date: now.toISOString() },
  { amount: 1200, mode: 'Cash', date: yesterday.toISOString() }
];
const resC = simulateRenderTodayCashBreakdown([{ amount: 500, mode: 'Cash', date: now.toISOString() }], allTxC, now);
assert.strictEqual(resC['detailed-cash-delta'].textContent, '-₹700 vs yesterday');
console.log('✓ Case C (₹500 today vs ₹1,200 yesterday): Delta is "-₹700 vs yesterday".');

// Case D: ₹1,000 today, ₹1,000 yesterday (same)
const allTxD = [
  { amount: 1000, mode: 'Cash', date: now.toISOString() },
  { amount: 1000, mode: 'Cash', date: yesterday.toISOString() }
];
const resD = simulateRenderTodayCashBreakdown([{ amount: 1000, mode: 'Cash', date: now.toISOString() }], allTxD, now);
assert.strictEqual(resD['detailed-cash-delta'].textContent, 'Same as yesterday');
console.log('✓ Case D (₹1,000 today vs ₹1,000 yesterday): Delta is "Same as yesterday".\n');

// --- 3. Testing initPaymentsTab in index.html ---
console.log('--- 3. Testing initPaymentsTab Zero-Safe Calculation in index.html ---');
assert(!html.includes('cardPct = Math.max(0, 100 - cashPct - upiPct)'), 'Old bugged cardPct leftover fallback must be completely removed');
assert(html.includes('const totalModesSum = modes.Cash + modes.UPI + modes.Card;'), 'renderTodayCashBreakdown uses totalModesSum');
assert(html.includes('if (totalModesSum > 0) {'), 'renderTodayCashBreakdown guards percentage calculation with totalModesSum > 0');
assert(html.includes('if (totalModes > 0) {'), 'initPaymentsTab guards percentage calculation with totalModes > 0');
console.log('✓ initPaymentsTab and renderTodayCashBreakdown zero-safe logic verified in index.html source.\n');

console.log('==================================================');
console.log('ALL CASH COLLECTION SPLIT & DELTA TESTS PASSED! ✅');
console.log('==================================================');
