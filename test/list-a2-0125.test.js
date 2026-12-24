/**
 * v0.1.23 A2: the harness ticks steps silently from its own record, and only when the record matches what the step does:
 * a write step on a SUCCESSFUL write of that file, a read step on a read, never a step that says what NOT to do.
 * A false tick is worse than none.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildChecklist } from '../src/server/harness/checklist.js';
import { afterTool } from '../src/server/harness/afterTool.js';

const folder = (t, files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-a2-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), '# x\nsome words\n'); }
  return root;
};
const mk = (root, typed, steps) => {
  const ctx = { chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'smart', root, canReadFile: () => true, typed: [typed], state: { checklist: [], tasks: [], asked: [], sources: [], limits: null } };
  ctx.state.checklist = buildChecklist(ctx);
  ctx.state.tasks = steps.map((text) => ({ text, done: false, state: 'todo' }));
  return ctx;
};
const doneOf = (ctx) => ctx.state.tasks.map((x) => x.done);

test('a write step is ticked by a successful write of THAT file, and only then', (t) => {
  const root = folder(t, ['out/a.md', 'out/b.md']);
  const ctx = mk(root, 'Write out/a.md and out/b.md.', ['Write out/a.md', 'Write out/b.md']);
  afterTool(ctx, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (2 lines)');
  assert.deepEqual(doneOf(ctx), [true, false], 'only the file that was written');
  afterTool(ctx, 'write_file', { path: 'out/b.md', content: 'x' }, 'ERROR: the folder is protected. Next step: ask the person.');
  assert.deepEqual(doneOf(ctx), [true, false], 'a failed write never ticks, even when a file of that name is already on disk');
});

test('a read step is ticked by a read of that file', (t) => {
  const root = folder(t, ['notes/a.md', 'notes/b.md']);
  const ctx = mk(root, 'Read notes/a.md and notes/b.md.', ['Read notes/a.md', 'Read notes/b.md']);
  afterTool(ctx, 'read_file', { path: 'notes/a.md' }, '1: # x\n2: some words');
  assert.deepEqual(doneOf(ctx), [true, false]);
});

test('a step that says what NOT to do is never ticked from a record of doing, whatever was read or written', (t) => {
  const root = folder(t, ['board.md', 'out/a.md']);
  const ctx = mk(root, 'Write out/a.md. Do not change board.md.', ['Write out/a.md', "Don't change board.md", 'Leave board.md as it is', 'Read board.md without editing it']);
  afterTool(ctx, 'read_file', { path: 'board.md' }, '1: # x');
  afterTool(ctx, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (2 lines)');
  assert.deepEqual(doneOf(ctx), [true, false, false, false], 'only the plain write is ticked; an unticked step is shown as it is, never as done');
});
