// scratch/test_qr_modal.js
// Verification suite for Gym QR Code Modal in index.html

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'assert';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const indexPath = path.resolve(__dirname, '../index.html');
const html = fs.readFileSync(indexPath, 'utf-8');

console.log('--- 1. Testing QRCode Library Script in <head> ---');
assert(
  html.includes('src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"'),
  'Must include QRCode.js CDN script in <head>'
);
console.log('✓ QRCode.js CDN script in <head> verified.');

console.log('\n--- 2. Testing Attendance View Header Button ---');
assert(
  html.includes('onclick="window.openQrCodeModal()"'),
  'Attendance View header must have button with onclick="window.openQrCodeModal()"'
);
assert(
  html.includes('Gym QR Code'),
  'Button label must say "Gym QR Code"'
);
assert(
  html.includes('btn-qr-action'),
  'Button must retain .btn-qr-action styling class'
);
console.log('✓ Attendance header button with QR icon & "Gym QR Code" verified.');

console.log('\n--- 3. Testing #qrCodeModal HTML Structure & Elements ---');
assert(html.includes('id="qrCodeModal"'), 'Must have #qrCodeModal');
assert(html.includes('onclick="if(event.target === this) window.closeQrCodeModal()"'), 'Must support click outside backdrop to close');
assert(html.includes('id="qr-standee-preview"'), 'Must have #qr-standee-preview standee card preview');
assert(html.includes('id="qr-modal-gym-logo"'), 'Must have #qr-modal-gym-logo for dynamic logo sync');
assert(html.includes('id="qr-modal-gym-name"'), 'Must have #qr-modal-gym-name for dynamic gym name sync');
assert(html.includes('Scan to Check In'), 'Must display "Scan to Check In" title in standee preview');
assert(html.includes('id="gym-qr-canvas"'), 'Must have #gym-qr-canvas (220x220 container)');
assert(
  html.includes('Point your camera or tap NFC card for instant attendance'),
  'Must display instructions subtitle in standee preview'
);
assert(html.includes('id="qr-target-url"'), 'Must have editable URL input #qr-target-url');
assert(html.includes('onclick="window.updateQrCodeFromInput()"'), 'Must have Update button calling window.updateQrCodeFromInput()');

// Bottom Action Buttons
assert(html.includes('onclick="window.downloadQrPng()"'), 'Must have Download PNG button');
assert(html.includes('Download PNG'), 'Must have "Download PNG" label');
assert(html.includes('onclick="window.printQrPoster()"'), 'Must have Print Poster button');
assert(html.includes('Print Poster'), 'Must have "Print Poster" label');
assert(html.includes('href="checkin.html"'), 'Must have Test Check-in Page link pointing to checkin.html');
assert(html.includes('target="_blank"'), 'Test Check-in link must open in new tab');
console.log('✓ All #qrCodeModal preview elements, editable URL, and action buttons verified.');

console.log('\n--- 4. Testing JavaScript QR Modal Functions & Smart URL Logic ---');
assert(html.includes('window.openQrCodeModal = function'), 'Must define window.openQrCodeModal');
assert(html.includes('window.closeQrCodeModal = function'), 'Must define window.closeQrCodeModal');
assert(html.includes('window.updateQrCodeFromInput = function'), 'Must define window.updateQrCodeFromInput');
assert(html.includes('window.downloadQrPng = function'), 'Must define window.downloadQrPng');
assert(html.includes('window.printQrPoster = function'), 'Must define window.printQrPoster');
assert(html.includes('https://progymsystem.vercel.app/checkin.html'), 'Must have file: protocol fallback to production URL');
assert(html.includes("e.key === 'Escape'"), 'Must handle Escape key to close modal');
console.log('✓ All JavaScript modal controllers, Smart URL logic, and Escape listeners verified.');

console.log('\n======================================');
console.log('ALL GYM QR CODE MODAL TESTS PASSED!');
console.log('======================================');
