// v0.1.22: "Add to" shows the line it added, and a second add to the same file in one task gets a note (which never says what the person asked for).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspace } from '../src/server/workspace.js';
import { afterTool } from '../src/server/harness/afterTool.js';

async function ws(t, files = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-addnote-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const [n, c] of Object.entries(files)) await writeFile(join(dir, n), c);
  return createWorkspace(dir, {});
}
const newCtx = () => ({ chatId: 'c-add', root: null, typed: ['Add one line to log.md.'], state: { tasks: [] } });

test('append_file result shows the line it added (cut at 100 characters; several lines show the first and "…")', async (t) => {
  const w = await ws(t, { 'log.md': '# Log\n' });
  const r1 = await w.run('append_file', { path: 'log.md', text: '- 22 Dec: Q3 done' });
  assert.match(r1, /Added 1 line to log\.md \(at the end\)\. It now has 2 lines\./, 'the old wording is kept');
  assert.match(r1, /What was added: "- 22 Dec: Q3 done"$/);
  const long = 'x'.repeat(150);
  assert.match(await w.run('append_file', { path: 'log.md', text: long }), new RegExp(`What was added: "${'x'.repeat(100)}…"$`));
  assert.match(await w.run('append_file', { path: 'log.md', text: 'one\ntwo' }), /Added 2 lines.*What was added: "one …"$/);
});

test('a first add gets no note; a second add to the same file gets one that quotes the first line and claims nothing about the request', () => {
  const ctx = newCtx();
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: '- Q3 done' }, 'Added 1 line to log.md (at the end). It now has 5 lines.'), undefined);
  const second = afterTool(ctx, 'append_file', { path: 'log.md', text: '- Q3 finished' }, 'Added 1 line to log.md (at the end). It now has 6 lines.');
  assert.equal(second, '(Note: You already added this to log.md in this task: - Q3 done. Add again only if a second line is wanted.)');
  assert.doesNotMatch(second, /asked|person|only one|one line was/i);
  assert.match(afterTool(ctx, 'append_file', { path: './LOG.md', text: 'x' }, 'Added 1 line to log.md (at the end). It now has 7 lines.'), /already added this to \.\/LOG\.md.*- Q3 done/, 'the same file by another spelling counts, and the note still quotes the first line');
});

test('other files, other tools and refused adds do not make a note', () => {
  const ctx = newCtx();
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'a' }, 'Added 1 line to log.md (at the end). It now has 2 lines.');
  assert.equal(afterTool(ctx, 'append_file', { path: 'board.md', text: 'b' }, 'Added 1 line to board.md (at the end). It now has 2 lines.'), undefined, 'another file');
  assert.equal(afterTool(ctx, 'edit_file', { path: 'log.md', old_text: 'a', new_text: 'b' }, 'Edited log.md'), undefined, 'another tool');
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: 'c' }, 'ERROR: that file is protected'), undefined, 'a refusal is not an add and is not counted');
  assert.match(afterTool(ctx, 'append_file', { path: 'log.md', text: 'd' }, 'Added 1 line to log.md (at the end). It now has 3 lines.'), /already added this to log\.md in this task: a\./, 'the refused add did not count, the first line is still "a"');
});

test('each task has its own record (a new chat state starts clean) and the rules-file note still comes through with it', () => {
  assert.equal(afterTool(newCtx(), 'append_file', { path: 'log.md', text: 'a' }, 'Added 1 line to log.md (at the end). It now has 2 lines.'), undefined);
  const ctx = { ...newCtx(), typed: ['put the rules in rules.md'] };
  afterTool(ctx, 'append_file', { path: 'rules.md', text: 'one' }, 'Added 1 line to rules.md (at the end). It now has 2 lines.');
  const both = afterTool(ctx, 'append_file', { path: 'rules.md', text: 'two' }, 'Added 1 line to rules.md (at the end). It now has 3 lines.');
  assert.match(both, /AGENTS\.md/);
  assert.match(both, /already added this to rules\.md/);
});
