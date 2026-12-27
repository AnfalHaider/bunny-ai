/**
 * UNDO ALL (Workbench, WB4): every change of the replies in one chat, back to before the first one still in place, and back again.
 * Real files in invented temp folders.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createCheckpoints } from '../src/server/checkpoints.js';
import { apply, plan } from '../src/server/rewind.js';

globalThis.window = { matchMedia: undefined }; // the page module reads it on import
const { undoAllPoint, undoAllWords } = await import('../src/ui/rewind.js');

const SID = randomUUID();

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'bunny-undoall-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'project');
  await mkdir(root);
  const cps = createCheckpoints({ dir: join(base, 'cps') });
  async function reply(changes) {
    const cp = cps.begin(SID, root);
    for (const [rel, content] of Object.entries(changes)) {
      const abs = join(root, rel);
      await cp.capture(abs);
      if (content === null) await rm(abs, { force: true });
      else await writeFile(abs, content);
    }
    await cp.finish(randomUUID());
    return cps.get(SID, cp.id);
  }
  const write = (rel, text) => writeFile(join(root, rel), text);
  const read = (rel) => readFile(join(root, rel), 'utf8');
  const exists = (rel) => stat(join(root, rel)).then(() => true, () => false);
  const go = (list, include = []) => apply({ cps: list, root, include, checkpoints: cps, sessionId: SID });
  return { root, cps, reply, write, read, exists, go };
}

/** Three replies: edit two files, make one, delete one; the person edits `hand.txt` after Bunny did. */
async function threeReplies(f) {
  await f.write('a.txt', 'a0');
  await f.write('gone.txt', 'keep me');
  await f.write('hand.txt', 'h0');
  const c1 = await f.reply({ 'a.txt': 'a1', 'hand.txt': 'h1' });
  await f.write('hand.txt', 'mine');
  const c2 = await f.reply({ 'made.txt': 'm' });
  const c3 = await f.reply({ 'a.txt': 'a3', 'gone.txt': null });
  return [c1, c2, c3];
}

test('Undo all takes back every reply, leaves the file the person edited, and Undo the rewind brings everything back', async (t) => {
  const f = await fixture(t);
  const cps = await threeReplies(f);
  const p = await plan({ cps, root: f.root });
  assert.deepEqual(Object.fromEntries(p.files.map((x) => [x.path, x.action])), { 'a.txt': 'restore', 'hand.txt': 'changed', 'made.txt': 'delete', 'gone.txt': 'restore' });
  assert.equal(undoAllWords(p), 'This goes back over 3 replies and 4 files.');

  const r = await f.go(cps);
  assert.equal(await f.read('a.txt'), 'a0');
  assert.equal(await f.read('gone.txt'), 'keep me');
  assert.equal(await f.exists('made.txt'), false);
  assert.equal(await f.read('hand.txt'), 'mine', 'not ticked: not overwritten');
  assert.deepEqual(r.left, ['hand.txt']);

  await f.go([await f.cps.get(SID, r.undoId)]);
  assert.equal(await f.read('a.txt'), 'a3');
  assert.equal(await f.exists('gone.txt'), false);
  assert.equal(await f.read('made.txt'), 'm');
  assert.equal(await f.read('hand.txt'), 'mine');
});

test('a ticked file is put back too, and undoing returns the person’s words', async (t) => {
  const f = await fixture(t);
  const cps = await threeReplies(f);
  const r = await f.go(cps, ['hand.txt']);
  assert.equal(await f.read('hand.txt'), 'h0');
  await f.go([await f.cps.get(SID, r.undoId)]);
  assert.equal(await f.read('hand.txt'), 'mine');
});

test('after an earlier rewind took the last reply back, Undo all goes over the ones still in place', async (t) => {
  const f = await fixture(t);
  const [c1, c2, c3] = await threeReplies(f);
  await f.go([c3]);
  await f.cps.markRestored(SID, [c3.id]);
  const left = [c1, c2];
  assert.equal(undoAllWords(await plan({ cps: left, root: f.root })), 'This goes back over 2 replies and 3 files.');
  await f.go(left);
  assert.equal(await f.read('a.txt'), 'a0');
  assert.equal(await f.read('gone.txt'), 'keep me');
  assert.equal(await f.exists('made.txt'), false);
  assert.equal(await f.read('hand.txt'), 'mine');
});

test('the point Undo all goes back to is the oldest reply not already undone', () => {
  const msg = (role, id, restored) => ({ role, content: 'x', ...(id ? { checkpoint: { id, files: 1, restored } } : {}) });
  const messages = [msg('user'), msg('assistant', 'one', true), msg('user'), msg('assistant', 'two'), msg('user'), msg('assistant', 'three')];
  assert.equal(undoAllPoint(messages), 'two');
  assert.equal(undoAllPoint([msg('user'), msg('assistant', 'one', true)]), null);
});
