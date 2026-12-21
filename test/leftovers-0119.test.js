// 0.1.19 leftovers: separate key and credit rests; the known-folders list is asked fresh when a folder is picked; the Auto note shows the model's display name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUnavailableStore } from '../src/server/unavailable.js';
import { createFolderRules } from '../src/server/localFolderRules.js';

test('N3: a spent "rejected key" rest and a credit rest are kept apart: a new key ends only the key rest', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-unavail-'));
  const store = createUnavailableStore({ file: join(dir, 'u.json') });
  const keyUntil = store.cool('p1', 60_000, null, 'key');
  const creditUntil = store.cool('p1', 3_600_000, null, 'credits');
  assert.ok(creditUntil > keyUntil);
  assert.equal(store.coolingUntil('p1'), creditUntil, 'the longer rest is what shows');
  assert.equal(store.clearKeyRest('p1'), true);
  assert.equal(store.coolingUntil('p1'), creditUntil, 'the credit rest is still there after a new key');
  // key rest alone: a new key ends it
  store.cool('p2', 60_000, null, 'key');
  assert.ok(store.coolingUntil('p2') > Date.now());
  assert.equal(store.clearKeyRest('p2'), true);
  assert.equal(store.coolingUntil('p2'), 0);
  // a credit rest alone: a new key changes nothing
  store.cool('p3', 60_000, null, 'credits');
  assert.equal(store.clearKeyRest('p3'), false);
  assert.ok(store.coolingUntil('p3') > Date.now());
});

test('the known-folders answer is asked fresh when a folder is picked (the 10-minute cache is not used for a pick)', async () => {
  const seen = [];
  const dir = await mkdtemp(join(tmpdir(), 'bunny-known-'));
  const rules = createFolderRules({ dataDir: join(dir, 'data'), home: join(dir, 'home'), env: {}, driveType: async () => 'Fixed', knownFolders: async (o) => { seen.push(o); return {}; } });
  const target = join(dir, 'target'); await mkdir(target);
  await rules.checkFolder(target, { kind: 'download' }); // a check on every use (localStore.root)
  await rules.checkFolder(target, { kind: 'download', freshKnown: true }); // a real pick (setDownloadFolder)
  assert.deepEqual(seen, [{ fresh: false }, { fresh: true }]);
  const store = readFileSync(new URL('../src/server/localStore.js', import.meta.url), 'utf8');
  assert.match(store, /kind: 'download', freshKnown: true/, 'setDownloadFolder is the caller that asks fresh'); // root() at line 61 does not
});

test('the Auto note shows the model\'s display name, not its id', () => {
  const src = readFileSync(new URL('../src/ui/chat.js', import.meta.url), 'utf8');
  assert.match(src, /Auto · \$\{job\} → \$\{shownModel\}/);
  assert.doesNotMatch(src, /Auto · \$\{job\} → \$\{m\.model\}/);
});
