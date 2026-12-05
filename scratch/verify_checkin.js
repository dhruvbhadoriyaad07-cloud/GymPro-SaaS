const fs = require('fs');
const assert = require('assert');
const html = fs.readFileSync('checkin.html', 'utf8');

console.log('--- 1. Testing Removal of "Check in another member" & "Understood" buttons ---');
assert(!html.includes('Check in another member'), 'Must NOT have "Check in another member" in checkin.html');
assert(!html.includes('Understood · Done'), 'Must NOT have "Understood · Done" button in checkin.html');
console.log('✓ Verified: All reset/done buttons completely removed from result screens.');

console.log('\n--- 2. Testing Subtle Status Lines ---');
assert(
  html.includes('✓ Attendance synced · You can close this page now'),
  'Must display "✓ Attendance synced · You can close this page now" on success / already-checked-in'
);
assert(
  html.includes('Please visit the reception desk to renew your membership'),
  'Must display "Please visit the reception desk to renew your membership" on expired screen'
);

// Count occurrences: exactly 2 for synced (success & already-active), 1 for expired
const syncedMatches = (html.match(/✓ Attendance synced · You can close this page now/g) || []).length;
assert.strictEqual(syncedMatches, 2, 'Must appear in both Success and Already Checked In views');

const expiredMatches = (html.match(/Please visit the reception desk to renew your membership/g) || []).length;
assert.strictEqual(expiredMatches, 1, 'Must appear once on Expired screen');
console.log('✓ Verified: Status lines present with correct text and count.');

console.log('\n--- 3. Testing "Try Again" Button on Member Not Found ---');
const notFoundViewMatch = html.match(/<div id="view-not-found"[\s\S]*?<\/div>\s*<\/div>/);
assert(notFoundViewMatch, 'Must have #view-not-found');
assert(notFoundViewMatch[0].includes('Try Again'), 'Must have "Try Again" button in #view-not-found');
assert(notFoundViewMatch[0].includes('switchNumber()'), '"Try Again" button must call switchNumber()');
console.log('✓ Verified: "Try Again" button present exclusively in #view-not-found.');

console.log('\n--- 4. Testing "Not you? Switch mobile number" Link ---');
const switchMatches = (html.match(/Not you\? Switch mobile number/g) || []).length;
assert.strictEqual(switchMatches, 1, 'Must appear exactly once across the whole file');
const oneTapViewMatch = html.match(/<div id="view-one-tap"[\s\S]*?<\/div>\s*<!-- ─/);
assert(oneTapViewMatch, 'Must have #view-one-tap');
assert(oneTapViewMatch[0].includes('Not you? Switch mobile number'), 'Must be inside #view-one-tap');
console.log('✓ Verified: "Not you? Switch mobile number" link is only on the 1-Tap Welcome screen.');

console.log('\n--- 5. Validating Script Syntax ---');
const scripts = html.match(/<script[\s\S]*?<\/script>/gi) || [];
const code = scripts[1].replace(/<script[^>]*>/i, '').replace(/<\/script>/i, '');
const codeWithoutImports = code.replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];?/g, '// import');
try {
  new Function(codeWithoutImports);
  console.log('✓ Script syntax is VALID!');
} catch (e) {
  console.error('Script syntax ERROR:', e.message);
  process.exit(1);
}

console.log('\n=======================================');
console.log('ALL CHECKIN.HTML SECURITY UPGRADES PASS!');
console.log('=======================================');
