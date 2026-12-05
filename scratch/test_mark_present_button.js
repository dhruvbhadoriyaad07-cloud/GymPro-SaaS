// scratch/test_mark_present_button.js
// Verification suite for "Check In" / "Mark present" button styling and markup

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'assert';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const indexPath = path.resolve(__dirname, '../index.html');
const html = fs.readFileSync(indexPath, 'utf-8');

console.log('--- 1. Testing Button Markup in updateTodayAttendanceTable ---');
assert(
  html.includes('class="btn-mark-present inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl border transition-all duration-200 active:scale-95 cursor-pointer"'),
  'Button must have exact specified classes including btn-mark-present'
);
assert(
  html.includes("onclick=\"window.markMemberPresent('${safeDocId}')\""),
  'Must preserve onclick="window.markMemberPresent(\'${safeDocId}\')"'
);
assert(
  html.includes('d="M12 4.5v15m7.5-7.5h-15"'),
  'Must use plus/check-in icon SVG'
);
assert(
  html.includes('<span>Check In</span>') || html.includes('Check In'),
  'Must have Check In button label'
);
console.log('✓ Button markup, classes, icon, and label verified.');

console.log('\n--- 2. Testing Dedicated CSS Rules for #attendance-view .btn-mark-present ---');
assert(html.includes('#attendance-view .btn-mark-present'), 'Must have #attendance-view .btn-mark-present CSS block');
assert(html.includes('#FFF7ED'), 'Default background must be #FFF7ED');
assert(html.includes('#EA580C'), 'Default text & SVG stroke must be #EA580C');
assert(html.includes('#FDBA74'), 'Default border must be 1px solid #FDBA74');

assert(html.includes('#attendance-view .btn-mark-present:hover'), 'Must have :hover CSS rule');
assert(html.includes('linear-gradient(135deg, #FF8A3D, #F04A00)'), 'Hover background must be orange gradient');
assert(html.includes('#F04A00'), 'Hover border must be #F04A00');
assert(html.includes('#FFFFFF !important'), 'Hover text & svg must be #FFFFFF !important');
assert(html.includes('0 4px 12px rgba(255, 106, 31, 0.28)'), 'Hover shadow must be 0 4px 12px rgba(255, 106, 31, 0.28)');
console.log('✓ All default and hover CSS properties verified.');

console.log('\n=======================================');
console.log('ALL CHECK IN BUTTON TESTS PASSED!');
console.log('=======================================');
