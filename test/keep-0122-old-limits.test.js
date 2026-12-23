import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { limitFor } from '../src/server/harness/limits.js';
import { writeRefusal } from '../src/server/writeLimit.js';
import * as c1 from './fixtures/keep-0122/cases.mjs';
import * as c2 from './fixtures/keep-0122/cases2.mjs';
import * as c3 from './fixtures/keep-0122/cases3.mjs';
import * as c4 from './fixtures/keep-0122/cases4.mjs';

// Security's must-hold #1: the 119 earlier messages (cases1-4, kept in test/fixtures/keep-0122 from Security's writelimit-probe) give the same write limits as before the keep limit:
// no file that was refused at a3f1d8d0 (expected statuses saved in base-cases*.json) is writable now. A message may only get tighter.
const sets = [[c1, 'base-cases1.json'], [c2, 'base-cases2.json'], [c3, 'base-cases3.json'], [c4, 'base-cases4.json']];
for (const [mod, baseFile] of sets) {
  test(`no old write limit got looser: ${baseFile} (${mod.CASES.length} messages)`, () => {
    const base = JSON.parse(readFileSync(new URL(`./fixtures/keep-0122/${baseFile}`, import.meta.url), 'utf8'));
    const byId = new Map(base.map((r) => [r.id, r]));
    const looser = [];
    for (const c of mod.CASES) {
      const old = byId.get(c.id);
      assert.ok(old?.status, `${c.id} has a saved base row`);
      const rule = limitFor({ typed: [c.msg], typedIds: ['m'], root: null, state: {} });
      for (const f of mod.FILES) {
        const now = rule && !rule.keepOnly ? writeRefusal(rule, f, f) : null;
        if (old.status[f] === 'R' && !now) looser.push(`${c.id} ${f}`);
      }
    }
    assert.deepEqual(looser, []);
  });
}
