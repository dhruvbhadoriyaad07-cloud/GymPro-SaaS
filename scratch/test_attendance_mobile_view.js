// scratch/test_attendance_mobile_view.js
// Verification suite for Attendance View Mobile Zero-Scroll Optimization

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'assert';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const indexPath = path.resolve(__dirname, '../index.html');
const html = fs.readFileSync(indexPath, 'utf-8');

console.log('--- 1. Testing KPI Grid 2-Column Responsive Layout & Card Alignment ---');
assert(html.includes('grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-5'), 'KPI grid must be 2 columns on mobile, 3 on sm+');
assert(html.includes('card-orange-hero col-span-2 sm:col-span-1'), 'Card 1 must span 2 cols on mobile (full-width hero banner)');
assert(html.includes('flex items-baseline gap-1.5 whitespace-nowrap'), 'Card 3 middle counter row must have whitespace-nowrap');
assert(html.includes('overflow-hidden group'), 'Cards must have overflow-hidden');
assert(html.includes('<span class="sm:hidden">Pending</span>'), 'Card 2 footer must show Pending on mobile');
assert(html.includes('<span class="sm:hidden">Today</span>'), 'Card 3 footer must show Today on mobile');
assert(html.includes('Compared to today'), 'Card 3 footer must show Compared to today on desktop');
assert(html.includes('Yet to check in today'), 'Card 2 footer must show Yet to check in today on desktop');
assert(!html.includes('24h delta') && !html.includes('24H DELTA'), 'Must remove 24H DELTA text');
console.log('✓ Compact 2-column mobile KPI grid and Card 2/3 alignment verified.');

console.log('--- 2. Testing Split Desktop Tables & Mobile Containers ---');
assert(html.includes('id="today-attendance-mobile"'), 'Must have #today-attendance-mobile container');
assert(html.includes('id="not-yet-attendance-mobile"'), 'Must have #not-yet-attendance-mobile container');
assert(html.includes('hidden md:block overflow-x-auto'), 'Desktop tables must be hidden on mobile (hidden md:block)');
console.log('✓ Desktop table & mobile slim roster split verified.');

console.log('--- 3. Testing JS Logic in updateTodayAttendanceTable ---');
assert(html.includes("document.getElementById('today-attendance-mobile')"), 'JS must select #today-attendance-mobile');
assert(html.includes("document.getElementById('not-yet-attendance-mobile')"), 'JS must select #not-yet-attendance-mobile');
assert(html.includes('All active members have checked in today! 🎉'), 'Must have clean empty state for absent members');
assert(html.includes('bg-rose-50/60 border-l-4 border-l-rose-500'), 'Must have red highlight for expired/unpaid members in mobile view');
assert(html.includes('window.sendMissedReminderWhatsApp'), 'Must support WhatsApp button in mobile list');
assert(html.includes('window.markMemberPresent'), 'Must support Mark Present button in mobile list');
console.log('✓ Mobile rendering logic in updateTodayAttendanceTable verified.');

console.log('--- 4. Testing Attendance View Hero Card ---');
assert(html.includes("'attendance': 'Attendance'"), 'Topbar pageTitle for attendance verified');
assert(html.includes('id="today-attendance-subtitle"'), 'Hero subtitle verified');
assert(html.includes('Instant entrance QR & NFC check-ins'), 'Hero subtitle clean text verified');
assert(!html.includes('id="today-attendance-date"'), 'Duplicate date removed from hero subtitle');
assert(html.includes('p-4 sm:p-5 shadow-sm hover:shadow-md transition-all duration-200'), 'Hero card padding verified');
console.log('✓ Hero card layout verified.');

console.log('\n=============================================');
console.log('ALL ATTENDANCE VIEW MOBILE TESTS PASSED! ✅');
console.log('=============================================');
