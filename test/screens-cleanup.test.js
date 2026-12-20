import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readdir, utimes, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { screenIdsOf, removeScreens, pruneScreens, SCREEN_MAX_AGE_MS } from '../src/server/screensCleanup.js';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const C = '33333333-3333-3333-3333-333333333333';

async function folder(t) { const d = await mkdtemp(join(tmpdir(), 'bunny-screens-')); t.after(() => rm(d, { recursive: true, force: true })); return d; }

test('LT-3g: the pictures a chat points at are found, and only those', () => {
  const ids = screenIdsOf([
    { role: 'assistant', attachments: [{ data: `/api/screens/${A}.png` }, { data: 'data:image/png;base64,xx' }, { data: '/api/screens/../../x.png' }] },
    { role: 'assistant', attachments: [{ data: `/api/screens/${B}.png` }] }, { role: 'user' }, null,
  ]);
  assert.deepEqual(ids.sort(), [A, B]);
  assert.deepEqual(screenIdsOf(undefined), []);
});

test('LT-3g: deleting a chat removes its pictures and leaves other chats\' and odd names alone', async (t) => {
  const d = await folder(t);
  for (const id of [A, B, C]) await writeFile(join(d, `${id}.png`), 'x');
  await writeFile(join(d, 'notes.txt'), 'x');
  assert.equal(await removeScreens(d, [A, B, '../evil', 'not-an-id']), 2);
  assert.deepEqual((await readdir(d)).sort(), [`${C}.png`, 'notes.txt'].sort());
  assert.equal(await removeScreens(d, [A]), 0, 'already gone is fine');
});

test('LT-3g: pictures older than 30 days go at startup; newer ones and other files stay', async (t) => {
  const d = await folder(t);
  const now = Date.now();
  for (const [id, days] of [[A, 31], [B, 29], [C, 400]]) { const f = join(d, `${id}.png`); await writeFile(f, 'x'); const when = new Date(now - days * 86_400_000); await utimes(f, when, when); }
  await writeFile(join(d, 'keep.txt'), 'x');
  assert.equal(SCREEN_MAX_AGE_MS, 30 * 86_400_000);
  assert.equal(await pruneScreens(d, { now }), 2);
  assert.deepEqual((await readdir(d)).sort(), [`${B}.png`, 'keep.txt'].sort());
  assert.equal(await pruneScreens(join(d, 'missing')), 0, 'no folder is not an error');
});

test('LT-3g: app.js prunes at startup, removes a deleted chat\'s pictures, and always deletes the full-size temp picture', () => {
  const app = readFileSync(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /pruneScreens\(screensDir\)\.catch/);
  assert.match(app, /await removeScreens\(screensDir, screenIdsOf\(doomed\?\.messages\)\)/);
  assert.match(app, /try \{ lines = await \(readScreenOverride \?\? readScreenLines\)\(cap\.fullPath\); \} finally \{ await rm\(cap\.fullPath/);
  const computer = readFileSync(new URL('../src/server/computer.js', import.meta.url), 'utf8');
  assert.match(computer, /try \{ await unlink\(path\); \}/);
  assert.equal(computer.includes('Buffer.alloc(0)'), false, 'the empty file is no longer left behind');
});
