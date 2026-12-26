import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { lt } from '@/i18n/lt';

// docs/APPLE-SVEIKATA.md is the same text as the instructions in Profilis (one source: src/i18n/lt.ts).
const doc = readFileSync(join(__dirname, '..', '..', 'docs', 'APPLE-SVEIKATA.md'), 'utf8');
const h = lt.healthImport;

describe('docs/APPLE-SVEIKATA.md mirrors the instructions in the app', () => {
  it('has every step, note and reason of the app text', () => {
    h.steps.forEach((s, i) => expect(doc).toContain(`${i + 1}. ${s}`));
    for (const s of [h.intro, h.howIntro, h.howBefore, h.lockedTitle, h.locked, h.firstTitle, h.keyTitle, h.key, h.answerTitle, h.answerIntro, h.versionsNote, ...h.first, ...h.reasons]) expect(doc).toContain(s);
  });

  it('carries the key phrases a person needs', () => {
    for (const phrase of ['Find Health Samples', 'Get Contents of URL', 'Authorization', 'Bearer', 'ISO 8601', 'Personal Automation', 'užrakintas', '100', '500', '30 dienų', '365', 'nepatikrinti su tikru iPhone']) expect(doc).toContain(phrase);
  });

  it('never contains a real-looking key', () => {
    expect(doc).not.toMatch(/eth_[A-Za-z0-9_-]{8}_[A-Za-z0-9_-]{20,}/);
  });
});
