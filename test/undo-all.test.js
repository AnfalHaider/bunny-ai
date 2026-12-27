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

// A file changed BETWEEN two replies that both touch it is named and left alone unless ticked (0.1.23's Rewind overwrote it).
async function between(t, personDoes, { first = 'original\nbunny 1\n', second = 'original\nbunny 2\n' } = {}) {
  const f = await fixture(t);
  await f.write('a.txt', 'original\n');
  const c1 = await f.reply({ 'a.txt': first });
  await personDoes(f);
  const c2 = await f.reply({ 'a.txt': second });
  return { f, list: [c1, c2], act: (await plan({ cps: [c1, c2], root: f.root })).files[0] };
}
const WHY = 'This file was changed between replies, by you or by a command.';
const marked = (a) => assert.deepEqual([a.action, a.why], ['changed', WHY]);

test('edited between replies: named, not overwritten; "Put back anyway" and "Undo the rewind" still work', async (t) => {
  const { f, list, act } = await between(t, (x) => x.write('a.txt', 'typed by hand\n'));
  marked(act);
  const left = await f.go(list);
  assert.equal(await f.read('a.txt'), 'original\nbunny 2\n');
  assert.deepEqual(left.left, ['a.txt']);
  const r = await f.go(list, ['a.txt']);
  assert.equal(await f.read('a.txt'), 'original\n');
  await f.go([await f.cps.get(SID, r.undoId)]);
  assert.equal(await f.read('a.txt'), 'original\nbunny 2\n');
});

test('deleted between replies, created between replies, and only the line endings differing are all named', async (t) => {
  marked((await between(t, (x) => rm(join(x.root, 'a.txt')))).act);
  marked((await between(t, (x) => x.write('a.txt', 'made by hand\n'), { first: null })).act);
  marked((await between(t, (x) => x.write('a.txt', 'original\r\nbunny 1\r\n'))).act);
});

test('nothing to compare with counts as changed: no "after", or no copy of how it was', async (t) => {
  const { f, list } = await between(t, async () => {});
  assert.equal((await plan({ cps: list, root: f.root })).files[0].action, 'restore', 'untouched between: as before');
  const [c1, c2] = list;
  marked((await plan({ cps: [{ ...c1, after: null }, c2], root: f.root })).files[0]);
  const noCopy = (c) => ({ ...c, files: c.files.map(({ data, ...e }) => e) });
  marked((await plan({ cps: [c1, noCopy(c2)], root: f.root })).files[0]);
  const lost = (await plan({ cps: [noCopy(c1), c2], root: f.root })).files[0];
  assert.deepEqual([lost.action, lost.why], ['refused', 'Bunny has no copy of how it was.']);
});

test('one-reply Undo is unchanged: only an edit made after that reply is named', async (t) => {
  const { f, list } = await between(t, (x) => x.write('a.txt', 'typed by hand\n'));
  assert.equal((await plan({ cps: [list[1]], root: f.root })).files[0].action, 'restore');
  await f.go([list[1]]);
  assert.equal(await f.read('a.txt'), 'typed by hand\n');
});
