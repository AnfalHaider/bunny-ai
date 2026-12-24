// v0.1.23: a sentence about CHANGING or a swap ("don't touch anything else", "instead of ...") says nothing about what to read: it no longer silences the "Not opened yet" note.
// A sentence about LEAVING OUT reading ("skip", "ignore", "without") that matches no file keeps the silence, as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterTool } from '../src/server/harness/afterTool.js';

async function folder(t, typed) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-leave-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const n of ['work.md', 'history.md', 'people.md']) { await mkdir(join(dir, n, '..'), { recursive: true }); await writeFile(join(dir, n), '# x'); }
  const ctx = { chatId: 'c-leave', root: dir, canReadFile: () => true, typed: [typed], state: { tasks: [] } };
  afterTool(ctx, 'read_file', { path: 'work.md' }, '1: x');
  return ctx;
}
const write = (ctx) => afterTool(ctx, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (3 lines)');
const BASE = 'Update the list from the minutes and write out/brief.md.';

test('"Don\'t touch anything else" / "the rest" / "any other files" and "instead of Tuesday" do not silence the note', async (t) => {
  for (const extra of ["Don't touch anything else.", 'Do not touch everything else.', "Don't touch the rest.", "Don't touch any other files.", 'Use Wednesday instead of Tuesday.', 'Check it rather than guessing.']) {
    const n = write(await folder(t, `${BASE} ${extra}`));
    assert.match(n ?? '', /Not opened yet: history\.md, people\.md/, extra);
  }
});

test('a leave-out of reading that matches no file keeps the silence (skip, ignore, without, do not read)', async (t) => {
  for (const extra of ['Skip the archive.', 'Ignore the old stuff.', 'Do it without the drafts.', "Don't read the archive.", 'Leave the old notes alone.', "Don't touch the private notes.", 'Never touch the archive.', "Don't touch the budget file or anything else.", "Don't touch the budget or the rest.", 'Do not touch the old notes and any other files.']) {
    assert.equal(write(await folder(t, `${BASE} ${extra}`)), undefined, extra);
  }
});

test('a change sentence that names a file still leaves that file out of the note', async (t) => {
  const n = write(await folder(t, `${BASE} Don't touch history.md.`));
  assert.match(n ?? '', /people\.md/); assert.doesNotMatch(n ?? '', /history\.md/);
});

test('the file Bunny wrote does not count as opened: only a file written, nothing else read, is silent ("add a line to todo.md")', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-leave-w-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const n of ['todo.md', 'history.md', 'people.md']) await writeFile(join(dir, n), '# x');
  const ctx = { chatId: 'c-leave-w', root: dir, canReadFile: () => true, typed: ['Add a line about milk to todo.md.'], state: { tasks: [] } };
  afterTool(ctx, 'read_file', { path: 'todo.md' }, '1: x');
  assert.equal(afterTool(ctx, 'write_file', { path: 'todo.md', content: 'x' }, 'Wrote todo.md (2 lines)'), undefined, 'the only file opened is the one written');
  const other = { chatId: 'c-leave-w2', root: dir, canReadFile: () => true, typed: ['Add a line about milk to todo.md, using the other notes.'], state: { tasks: [] } };
  afterTool(other, 'read_file', { path: 'todo.md' }, '1: x'); afterTool(other, 'read_file', { path: 'history.md' }, '1: x');
  assert.match(afterTool(other, 'write_file', { path: 'todo.md', content: 'x' }, 'Wrote todo.md (2 lines)') ?? '', /people\.md/, 'a second file was read: the note applies');
});

test('a rules file Bunny read does not count as "opened besides the written file" ("add a line to todo.md" stays silent)', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-leave-r-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const n of ['todo.md', 'AGENTS.md', 'history.md']) await writeFile(join(dir, n), '# x');
  const ctx = { chatId: 'c-leave-r', root: dir, canReadFile: () => true, typed: ['Add a line about milk to todo.md.'], state: { tasks: [] } };
  afterTool(ctx, 'read_file', { path: 'AGENTS.md' }, '1: x'); afterTool(ctx, 'read_file', { path: 'todo.md' }, '1: x');
  assert.equal(afterTool(ctx, 'write_file', { path: 'todo.md', content: 'x' }, 'Wrote todo.md (2 lines)'), undefined);
  const real = { chatId: 'c-leave-r2', root: dir, canReadFile: () => true, typed: ['Add a line about milk to todo.md.'], state: { tasks: [] } };
  afterTool(real, 'read_file', { path: 'AGENTS.md' }, '1: x'); afterTool(real, 'read_file', { path: 'history.md' }, '1: x');
  assert.doesNotMatch(afterTool(real, 'write_file', { path: 'todo.md', content: 'x' }, 'Wrote todo.md (2 lines)') ?? '', /AGENTS/, 'the rules file is never named; a real second file is what counts');
});
