const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');

console.log('==========================================================');
console.log('TESTING PAYMENTS VIEW MOBILE POLISH & SIMPLIFIED LABELS');
console.log('==========================================================\n');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const lines = html.split('\n');

// 1. Line Count & </html> Verification
console.log('--- 1. Verifying File End & Line Delta ---');
assert(html.trimEnd().endsWith('</html>'), 'index.html must end cleanly with </html>');
const delta = lines.length - 13519;
assert(Math.abs(delta) <= 40, `Expected line count delta within ±40 lines, got ${delta}`);
console.log(`✓ Total lines: ${lines.length} (+${delta}), ends cleanly with </html>.\n`);

// 2. CSS Verification (Pending fees mobile grid, action bar, ledger filters)
console.log('--- 2. Verifying Responsive .pay-* CSS Rules ---');
const style0Match = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/);
assert(style0Match, 'Missing main <style> block');
const css = style0Match[1];

assert(css.includes('.pay-actions { width: 100%; }'), 'Missing mobile .pay-actions width rule');
assert(css.includes('.pay-actions .pay-btn { flex: 1; display: inline-flex; align-items: center; justify-content: center; }'), 'Missing mobile .pay-actions .pay-btn flex rule');

assert(css.includes('@media (max-width: 640px)'), 'Missing @media (max-width: 640px) block');
assert(css.includes('.pay-pr { display: grid; grid-template-columns: 38px minmax(0, 1fr) auto auto; gap: 8px 10px; align-items: center; padding: 12px 0; }'), 'Missing .pay-pr 2-row mobile CSS grid');
assert(css.includes('.pay-pr > .pay-av { grid-column: 1; grid-row: 1; }'), 'Missing .pay-av grid placement');
assert(css.includes('.pay-pr > .pay-who { grid-column: 2 / -1; grid-row: 1; min-width: 0; }'), 'Missing .pay-who full-width span placement');
assert(css.includes('.pay-pr > .pay-who small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }'), 'Missing .pay-who small single-line ellipsis rule');
assert(css.includes('.pay-pr > .pay-due { grid-column: 1 / 3; grid-row: 2; justify-self: start; }'), 'Missing .pay-due Row 2 left placement');
assert(css.includes('.pay-pr > .pay-ib { grid-column: 3; grid-row: 2; }'), 'Missing .pay-ib Row 2 col 3 placement');
assert(css.includes('.pay-pr > .pay-mini { grid-column: 4; grid-row: 2; }'), 'Missing .pay-mini Row 2 col 4 placement');

assert(css.includes('#pl-modes { order: 1; width: 100%; display: grid; grid-template-columns: repeat(4, 1fr); }'), 'Missing full-width 4-col #pl-modes mobile grid');
assert(css.includes('#pl-modes button { width: 100%; padding: 7px 4px; text-align: center; }'), 'Missing centered #pl-modes button rule');
assert(css.includes('.pay-search { order: 2; width: 100%; flex: 1 1 100%; }'), 'Missing full-width .pay-search mobile rule');
assert(css.includes('.pay-search input { width: 100%; min-width: 0; }'), 'Missing full-width .pay-search input rule');
assert(css.includes('#pl-type { order: 3; flex: 1; min-width: 0; }'), 'Missing flex: 1 mobile rule on #pl-type');
assert(css.includes('.pay-tools [data-pexport] { order: 4; flex-shrink: 0; }'), 'Missing shrink-0 rule on [data-pexport]');

// Confirm balanced braces in <style>
let styleDepth = 0;
for (const c of css) {
  if (c === '{') styleDepth++;
  else if (c === '}') styleDepth--;
}
assert.strictEqual(styleDepth, 0, `<style> braces must remain balanced (depth=${styleDepth})`);
console.log('✓ All .pay-* mobile CSS rules and brace balance verified.\n');

// 3. #payments-view HTML Verification
console.log('--- 3. Verifying #payments-view HTML & Duplicate Button Removal ---');
const payStart = html.indexOf('<div id="payments-view"');
const payEnd = html.indexOf('End #payments-view', payStart);
assert(payStart !== -1 && payEnd > payStart, 'Could not locate #payments-view');
const payHtml = html.slice(payStart, payEnd);

assert(!payHtml.includes('openAddMemberModal'), 'Duplicate "+ New member" button must be removed from #payments-view');
assert(payHtml.includes('data-pgo="members">View members</button>'), 'View members button must stay intact');
assert(payHtml.includes('data-pquick>+ Quick payment</button>'), '+ Quick payment button must stay intact');

assert(payHtml.includes('Fees received, pending fees &amp; full payment history.'), 'Subtitle must be simplified');
assert(payHtml.includes('<span>Show details for</span>'), 'Range bar label must be "Show details for"');
assert(payHtml.includes('<h3>Payment History <span class="pay-count" id="pl-count">0</span></h3>'), 'Ledger heading must be "Payment History"');
assert(payHtml.includes('data-pexport>Download Excel</button>'), 'Export button must say "Download Excel"');
console.log('✓ #payments-view HTML wording and button cleanup verified.\n');

// 4. Payments JS Renderer Headings & Syntax Verification
console.log('--- 4. Verifying Payments JS Headings & node --check Syntax ---');
assert(html.includes('<h3>Daily Collection<span class="r">'), 'trend() heading must be Daily Collection');
assert(html.includes('<h3>Payment Mode Split<span class="r">'), 'mix() heading must be Payment Mode Split');

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
let checked = 0;
scripts.forEach((m, i) => {
  if (!m[2].trim()) return;
  checked++;
  const isMod = /\btype\s*=\s*["']module["']/i.test(m[1]);
  const tmp = path.join(os.tmpdir(), `pay_chk_${process.pid}_${i}${isMod ? '.mjs' : '.js'}`);
  fs.writeFileSync(tmp, m[2], 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    console.log(`✓ Script #${checked} (${isMod ? 'type="module"' : 'classic'}, ${m[2].length} bytes): node --check PASSED`);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
});
assert.strictEqual(checked, 4, 'Expected all 4 inline script blocks');

console.log('\n==========================================================');
console.log('ALL PAYMENTS VIEW POLISH CHECKS PASSED! ✅');
console.log('==========================================================');
