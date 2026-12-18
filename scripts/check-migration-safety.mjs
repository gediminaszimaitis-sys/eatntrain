#!/usr/bin/env node
// Usage: node scripts/check-migration-safety.mjs FILE.sql [FILE.sql ...]
// Exit 0: all files are ordinary (safe to apply automatically). Exit 1: something is dangerous or unclear.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { checkMigration } from './lib/migration-safety.mjs';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Naudojimas: check-migration-safety.mjs FAILAS.sql ...');
  process.exit(2);
}
let bad = 0;
for (const f of files) {
  const problems = checkMigration(readFileSync(f, 'utf8'));
  if (problems.length === 0) {
    console.log(`OK     ${basename(f)}: įprasta migracija`);
    continue;
  }
  bad++;
  for (const p of problems) console.log(`STOP   ${basename(f)}:${p.line}: ${p.message}`);
}
if (bad > 0) {
  console.log('');
  console.log(`${bad} migracija(-os) netaikoma automatiškai. Reikia rankinio taikymo: Actions → „Migracijos į tikrą bazę“ → TAIKYTI ir patikros kodas.`);
  process.exit(1);
}
