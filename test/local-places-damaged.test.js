/** A damaged local-places.json: its bytes are kept once under the set-aside name, sound entries stay, the person is told, the only copy is never written over. A temporary folder, nothing else. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlaces } from '../src/server/localPlaces.js';

const NAME = 'local-places.json';

async function start(t, bytes) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-places-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, NAME);
  await writeFile(file, bytes);
  const told = [];
  const copies = async () => (await readdir(dir)).filter((n) => n.startsWith(`${NAME}.unreadable-`));
  // what is on disk at the moment the person is told: the old bytes are still there, under their own name or the set-aside one
  const onDamaged = async (info) => {
    const safe = [await readFile(file).catch(() => null), await readFile(join(dir, info.setAside)).catch(() => null)];
    told.push({ ...info, safe: safe.some((b) => b?.equals(Buffer.from(bytes))) });
  };
  const open = () => createPlaces({ dataDir: dir, rules: {}, home: dir, readHeader: async () => { throw new Error('no model files here'); }, onDamaged });
  return { dir, file, told, copies, open };
}

/** The one set-aside copy holds the original's bytes, and the person was told once, naming it. */
async function keptAndTold(s, bytes) {
  const names = await s.copies();
  assert.equal(names.length, 1, names.join(', '));
  assert.ok((await readFile(join(s.dir, names[0]))).equals(Buffer.from(bytes)), 'the copy holds the original bytes');
  assert.equal(s.told.length, 1, JSON.stringify(s.told));
  assert.deepEqual([s.told[0].file, s.told[0].setAside, s.told[0].safe], [NAME, names[0], true]);
}

for (const [what, bytes] of [
  ['an empty file', ''],
  ['a file that is not JSON', '{"own": [ {"id": "abc", '],
  ['a list where the record should be', '[{"id":"abc"}]'],
  ['model folders that are not a list', '{"modelFolders":"D:\\\\Models","own":[]}'],
  ['own files that are not a list', '{"modelFolders":[],"own":{"id":"abc"}}'],
]) {
  test(`${what}: kept once under the set-aside name, the person is told, and the list starts empty`, async (t) => {
    const s = await start(t, bytes);
    const places = s.open();
    assert.deepEqual(await places.ownList(), []);
    await keptAndTold(s, bytes);
    await places.addLmStudioBack(); // the next save writes a new file beside the copy
    await s.open().load(); // and the next start neither copies nor tells again
    await keptAndTold(s, bytes);
    assert.deepEqual(JSON.parse(await readFile(s.file, 'utf8')).own, []);
  });
}

test('some bad entries beside sound ones: the sound ones stay, the original is kept once, the person is told how many were left out', async (t) => {
  const own = { id: 'own-1', name: 'mine.gguf', real: 'Z:\\nowhere\\mine.gguf', size: 7, fileType: 2, format: 'known', toolsOn: false, kvBytesPerToken: 100, source: 'pick' };
  const folder = { id: 'folder-1', real: 'Z:\\nowhere\\models', auto: null };
  const bytes = JSON.stringify({ downloadFolder: null, modelFolders: [folder, 7], lmRemoved: true, own: [null, own, 'text'], downloads: {} });
  const s = await start(t, bytes);
  const places = s.open();
  assert.deepEqual((await places.ownList()).map((o) => [o.id, o.name, o.real]), [['own-1', 'mine.gguf', own.real]]);
  await keptAndTold(s, bytes);
  assert.deepEqual([s.told[0].left, s.told[0].of], [3, 5]);
  const now = JSON.parse(await readFile(s.file, 'utf8'));
  assert.deepEqual([now.modelFolders, now.own, now.lmRemoved], [[folder], [own], true]);
  await places.addLmStudioBack();
  await s.open().load();
  await keptAndTold(s, bytes);
});
