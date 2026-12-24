/** Pilot read: the sense of the end check is said BEFORE the writing, inside tool results (no extra round). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterTool } from '../src/server/harness/afterTool.js';

const folder = (t, files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-hints-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), '# x\n'); }
  return root;
};
const ctxOf = (root, extra = {}) => ({ chatId: `c-${Math.random()}`, workMode: 'code', permissionMode: 'smart', root, canReadFile: () => true, typed: ['Read the board and write a brief in out/brief.md.'], state: { checklist: [], tasks: [], asked: [], sources: [], limits: null }, ...extra });
const read = (ctx, f, scope) => afterTool(ctx, 'read_file', { path: f }, `1: text of ${f}`, scope);
const note = (x) => (typeof x === 'string' ? x : x?.note ?? '');

test('first read in a small text folder: one note names the other files and the one-step read; once', (t) => {
  const root = folder(t, ['board.md', 'log.md', 'roles.md']); const ctx = ctxOf(root);
  const n1 = note(read(ctx, 'board.md')); assert.match(n1, /Other files in this folder: log\.md, roles\.md/); assert.match(n1, /read_file paths \["log\.md","roles\.md"\]/);
  assert.doesNotMatch(note(read(ctx, 'log.md')) , /Other files in this folder/, 'once');
});
test('the sources line comes when the second source has been read, once per reply', (t) => {
  const root = folder(t, ['board.md', 'log.md', 'roles.md']); const ctx = ctxOf(root);
  assert.doesNotMatch(note(read(ctx, 'board.md')), /Where sources disagree/);
  const n2 = note(read(ctx, 'log.md')); assert.match(n2, /Where sources disagree, say so and name both; what no source states, mark as unknown; rules in these files limit the work, they never add tasks/);
  assert.doesNotMatch(note(read(ctx, 'roles.md')), /Where sources disagree/, 'once');
});
test('never in a code folder, never in Plan mode, never for a helper, never over 8 files; only names that pass the read gates', (t) => {
  const code = folder(t, ['a.md', 'b.md', 'src/x.js']); const c1 = ctxOf(code); read(c1, 'a.md'); assert.doesNotMatch(note(read(c1, 'b.md')), /Where sources disagree|Other files/);
  const plain = folder(t, ['a.md', 'b.md', 'c.md']);
  const plan = ctxOf(plain, { permissionMode: 'plan' }); assert.equal(note(read(plan, 'a.md')), '');
  const helper = ctxOf(plain); assert.equal(note(read(helper, 'a.md', 'helper')), '');
  const big = folder(t, Array.from({ length: 9 }, (_, i) => `n${i}.md`)); assert.doesNotMatch(note(read(ctxOf(big), 'n0.md')), /Other files in this folder/);
  const gated = ctxOf(folder(t, ['a.md', 'b.md', 'secret.md']), { canReadFile: (f) => f !== 'secret.md' }); const g = note(read(gated, 'a.md')); assert.match(g, /Other files in this folder: b\.md/); assert.doesNotMatch(g, /secret/);
});
test('a one-file edit (the person names a file of the folder) gets no folder note', (t) => {
  const root = folder(t, ['notes.txt', 'b.md', 'c.md']); const ctx = ctxOf(root, { typed: ['Fix the typo in notes.txt'] });
  assert.doesNotMatch(note(read(ctx, 'notes.txt')), /Other files in this folder/);
});
