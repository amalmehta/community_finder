#!/usr/bin/env node
/* Check the production settings before letting anyone in.
 *
 *   npm run preflight                                   → the current environment
 *   docker compose run --rm --no-deps app node tools/preflight.js  → the deployment's
 *
 * Exits 1 if anything would leave the deployment broken or unsafe. The same
 * check runs when the server starts with SECURE=1; this is the way to see the
 * list without starting it. Reads the environment only; changes nothing.
 */
'use strict';
const path = require('node:path');
const { checkProduction } = require(path.join(__dirname, '..', 'server', 'preflight.js'));

const { errors, warnings } = checkProduction(process.env);
errors.forEach((e) => console.log('  ✗ ' + e));
warnings.forEach((w) => console.log('  ! ' + w));
if (errors.length) {
  console.log(`\n${errors.length} to fix before going live${warnings.length ? `, ${warnings.length} to know about` : ''}.`);
  process.exit(1);
}
console.log(warnings.length ? `\nReady, with ${warnings.length} to know about.` : 'Ready.');
