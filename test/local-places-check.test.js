/**
 * F6 in the places: a file of the person's own is read once for its sha256 and for a damaged copy. Added only if it passes; an old record is checked once; Cancel stores nothing;
 * a damaged file stays in the list with the words and does not start. The read itself is replaced by a stand-in here (its own tests are in gguf-scan.test.js).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFolderRules } from '../src/server/localFolderRules.js';
import { createPlaces, PlaceError } from '../src/server/localPlaces.js';
import { makeGguf } from './helpers-gguf.js';

async function world(t, scan) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bunny-plc-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const d = (...p) => join(root, ...p);
  for (const p of ['data', 'app', 'home', 'win', 'models']) await mkdir(d(p), { recursive: true });
  const rules = createFolderRules({ dataDir: d('data'), installDirs: [d('app')], home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
  const places = createPlaces({ dataDir: d('data'), rules, home: d('home'), scan, memory: async () => ({ freeRam: 8e9, freeVram: null, gpu: false }) });
  await writeFile(d('models', 'a.gguf'), makeGguf({}));
  return { d, places };
}
const calls = [];
const fine = (sha = 'f'.repeat(64)) => async (file, opts) => { calls.push(file); opts.onProgress?.(1); return { sha256: sha, size: 1, zeroBytes: 0, damaged: false, pieces: [] }; };
const damaged = async () => ({ sha256: 'd'.repeat(64), size: 1, zeroBytes: 1.1e9, damaged: true, pieces: [[0, 1]] });
const card = (places, d) => places.inspect({ dialogPath: d('models', 'a.gguf') });

test('F6: a file that passes is added with its sha256 for the card', async (t) => {
  const { d, places } = await world(t, fine('a'.repeat(64)));
  const own = await places.add((await card(places, d)).token);
  assert.equal(own.sha256, 'a'.repeat(64));
  assert.equal(own.damaged, null);
});

test('F6: a damaged file is refused with the size in plain words, and nothing is stored', async (t) => {
  const { d, places } = await world(t, damaged);
  await assert.rejects(places.add((await card(places, d)).token), (e) => e instanceof PlaceError && e.code === 'place.damaged' && e.message === 'This file is damaged: about 1.1 GB of it is empty. Download it again.');
  assert.deepEqual(await places.ownList(), []);
});

test('F6: progress is shown while it reads, and Cancel stops it and stores nothing', async (t) => {
  let release;
  const slow = (file, opts) => new Promise((resolve, reject) => { opts.onProgress(0.42); opts.signal.addEventListener('abort', () => { const e = new Error('x'); e.name = 'AbortError'; reject(e); }); release = resolve; });
  const { d, places } = await world(t, slow);
  const pending = places.add((await card(places, d)).token);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(places.checkState(), { percent: 42 });
  places.cancelCheck();
  await assert.rejects(pending, (e) => e.code === 'place.cancelled');
  assert.equal(places.checkState(), null);
  assert.deepEqual(await places.ownList(), []);
  void release;
});

test('F6: an old record with no sha256 is checked once at the next start, then not again', async (t) => {
  calls.length = 0;
  const { d, places } = await world(t, fine());
  const own = await places.add((await card(places, d)).token);
  const rec = places.state().own.find((o) => o.id === own.id); delete rec.sha256; await places.save();
  const before = calls.length;
  await places.verifyForStart(own.id);
  assert.equal(calls.length, before + 1);
  assert.equal((await places.ownList())[0].sha256, 'f'.repeat(64));
  await places.verifyForStart(own.id);
  assert.equal(calls.length, before + 1, 'not read again');
});

test('F6: a file found damaged at the start does not start, stays in the list with the words, and is not read again while it is unchanged', async (t) => {
  let n = 0;
  const { d, places } = await world(t, async (f, o) => { n += 1; return n === 1 ? fine()(f, o) : damaged(); });
  const own = await places.add((await card(places, d)).token);
  const rec = places.state().own.find((o) => o.id === own.id); delete rec.sha256; await places.save();
  await assert.rejects(places.verifyForStart(own.id), (e) => e.code === 'place.damaged');
  const listed = (await places.ownList())[0];
  assert.match(listed.damaged, /^This file is damaged: about 1\.1 GB of it is empty/);
  const reads = n;
  await assert.rejects(places.verifyForStart(own.id), (e) => e.code === 'place.damaged');
  assert.equal(n, reads);
});

test('F6: a file that changed after it was added loses its old fingerprint and damaged result at once, so a read that is cut short is made again', async (t) => {
  let mode = 'fine'; let reads = 0;
  const scan = async (file, opts) => { reads += 1; if (mode === 'fail') throw new Error('stopped'); return { sha256: 'e'.repeat(64), size: 1, zeroBytes: 0, damaged: false, pieces: [] }; };
  const { d, places } = await world(t, scan);
  const own = await places.add((await card(places, d)).token);
  assert.equal(reads, 1);
  await writeFile(d('models', 'a.gguf'), makeGguf({})); // the same header, written again: the file's change time moves
  mode = 'fail';
  await assert.rejects(places.verifyForStart(own.id));
  assert.equal(reads, 2, 'read because the file changed');
  assert.equal((await places.ownList())[0].sha256, null, 'the old fingerprint is not kept for the new bytes');
  mode = 'fine';
  await places.verifyForStart(own.id);
  assert.equal(reads, 3, 'read again: the cut-short read was not taken as done');
  assert.equal((await places.ownList())[0].sha256, 'e'.repeat(64));
});
