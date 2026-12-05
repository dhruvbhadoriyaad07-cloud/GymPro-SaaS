const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('==================================================');
console.log('TESTING KPI CARD SIZING & CLEARANCE RULES');
console.log('==================================================\n');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

// --- 1. Testing Default Bold Desktop Sizing (.st and .ic) ---
console.log('--- 1. Testing Default Bold Desktop Sizing ---');
assert(html.includes('padding: 18px 18px 16px;'), '.st must have padding: 18px 18px 16px on desktop');
assert(html.includes('min-height: 160px;'), '.st must have min-height: 160px on desktop');
assert(html.includes('border-radius: 22px;'), '.st must have border-radius: 22px on desktop');

assert(html.includes('width: 42px;'), '.ic must have width: 42px on desktop');
assert(html.includes('height: 42px;'), '.ic must have height: 42px on desktop');
assert(html.includes('border-radius: 13px;'), '.ic must have border-radius: 13px on desktop');
assert(html.includes('right: 18px;'), '.ic must have right: 18px on desktop');
assert(html.includes('top: 18px;'), '.ic must have top: 18px on desktop');

assert(html.includes('width: 21px;'), '.ic svg must have width: 21px on desktop');
assert(html.includes('height: 21px;'), '.ic svg must have height: 21px on desktop');

assert(html.includes('padding-right: 48px;'), '.st > span must have padding-right: 48px on desktop');
assert(html.includes('font-size: 11.5px;'), '.st > span must have font-size: 11.5px on desktop');
assert(html.includes('clamp(38px, 3.4vw, 54px)/1 var(--d)'), '.st b must have clamp(38px, 3.4vw, 54px)/1 on desktop');
console.log('✓ Desktop bold sizing verified (42x42 icon, 160px min-height, clamp(38px, 3.4vw, 54px)).\n');

// --- 2. Testing @media (max-width: 640px) Mobile Overrides ---
console.log('--- 2. Testing @media (max-width: 640px) Mobile Overrides ---');
assert(html.includes('padding: 12px !important;'), 'Mobile .stats .st padding: 12px !important verified');
assert(html.includes('min-height: 132px !important;'), 'Mobile .stats .st min-height: 132px !important verified');
assert(html.includes('border-radius: 18px !important;'), 'Mobile .stats .st border-radius: 18px !important verified');

assert(html.includes('width: 26px !important;'), 'Mobile .stats .st .ic width: 26px !important verified');
assert(html.includes('height: 26px !important;'), 'Mobile .stats .st .ic height: 26px !important verified');
assert(html.includes('right: 10px !important;'), 'Mobile .stats .st .ic right: 10px !important verified');
assert(html.includes('top: 10px !important;'), 'Mobile .stats .st .ic top: 10px !important verified');
assert(html.includes('border-radius: 8px !important;'), 'Mobile .stats .st .ic border-radius: 8px !important verified');

assert(html.includes('width: 13px !important;'), 'Mobile .stats .st .ic svg width: 13px !important verified');
assert(html.includes('height: 13px !important;'), 'Mobile .stats .st .ic svg height: 13px !important verified');

assert(html.includes('font-size: 10px !important;'), 'Mobile .stats .st > span font-size: 10px !important verified');
assert(html.includes('padding-right: 32px !important;'), 'Mobile .stats .st > span padding-right: 32px !important verified');
assert(html.includes('min-height: 26px !important;'), 'Mobile .stats .st > span min-height: 26px !important verified');
assert(html.includes('display: flex !important;'), 'Mobile .stats .st > span display: flex !important verified');
assert(html.includes('align-items: center !important;'), 'Mobile .stats .st > span align-items: center !important verified');

assert(html.includes('font-size: 28px !important;'), 'Mobile .stats .st b font-size: 28px !important verified');
assert(html.includes('line-height: 1.05 !important;'), 'Mobile .stats .st b line-height: 1.05 !important verified');
assert(html.includes('margin-top: 8px !important;'), 'Mobile .stats .st b margin-top: 8px !important verified');
assert(html.includes('font-size: 11px !important;'), 'Mobile .stats .st small font-size: 11px !important verified');
assert(html.includes('margin-top: 6px !important;'), 'Mobile .stats .st small margin-top: 6px !important verified');
console.log('✓ Mobile 640px compact overrides verified.\n');

// --- 3. Testing Payments Tab Card (.pay-k) Mobile Safety Rules ---
console.log('--- 3. Testing Payments Tab Card (.pay-k) Mobile Safety Rules ---');
assert(html.includes('padding-right: 34px;'), '.pay-k .l must have padding-right: 34px on mobile');
assert(html.includes('min-height: 28px;'), '.pay-k .l must have min-height: 28px on mobile');
console.log('✓ Payments Tab .pay-k mobile rules verified.\n');

console.log('==================================================');
console.log('ALL KPI CARD SIZING TESTS PASSED! ✅');
console.log('==================================================');
