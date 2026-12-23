// v0.1.22: "Add to" shows the line it added, and the same line added a second time to the same file in one task gets a note (which never says what the person asked for).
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
const ADDED = (file, n) => `Added 1 line to ${file} (at the end). It now has ${n} lines.`;

test('append_file result shows the line it added (cut at 100 characters; several lines show the first and "…")', async (t) => {
  const w = await ws(t, { 'log.md': '# Log\n' });
  const r1 = await w.run('append_file', { path: 'log.md', text: '- 22 Dec: Q3 done' });
  assert.match(r1, /Added 1 line to log\.md \(at the end\)\. It now has 2 lines\./, 'the old wording is kept');
  assert.match(r1, /What was added: "- 22 Dec: Q3 done"$/);
  const long = 'x'.repeat(150);
  assert.match(await w.run('append_file', { path: 'log.md', text: long }), new RegExp(`What was added: "${'x'.repeat(100)}…"$`));
  assert.match(await w.run('append_file', { path: 'log.md', text: 'one\ntwo' }), /Added 2 lines.*What was added: "one …"$/);
});

test('the same line added twice to the same file gets a note that names the line and claims nothing about the request', () => {
  const ctx = newCtx();
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: '- Q3 done' }, ADDED('log.md', 5)), undefined);
  const second = afterTool(ctx, 'append_file', { path: 'log.md', text: '  - Q3 done \n' }, ADDED('log.md', 6));
  assert.equal(second, '(Note: You already added a line to log.md in this task: - Q3 done. Add again only if a second line is wanted.)', 'equal after trimming');
  assert.doesNotMatch(second, /asked|person|only one|one line was/i);
  assert.match(afterTool(ctx, 'append_file', { path: './LOG.md', text: '- Q3 done' }, ADDED('LOG.md', 7)), /already added a line to \.\/LOG\.md in this task: - Q3 done/, 'the same file by another spelling counts');
});

test('two different lines in a row get no note (two lines may be wanted)', () => {
  const ctx = newCtx();
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: '- Q3 done' }, ADDED('log.md', 5)), undefined);
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: '- Q2 postponed' }, ADDED('log.md', 6)), undefined);
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: '- Q5 assigned' }, ADDED('log.md', 7)), undefined);
});

test('other files, other tools, refused adds and results that do not start with "Added" are not counted', () => {
  const ctx = newCtx();
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'a' }, ADDED('log.md', 2));
  assert.equal(afterTool(ctx, 'append_file', { path: 'board.md', text: 'a' }, ADDED('board.md', 2)), undefined, 'another file');
  assert.equal(afterTool(ctx, 'edit_file', { path: 'log.md', old_text: 'a', new_text: 'a' }, 'Edited log.md'), undefined, 'another tool');
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: 'c' }, 'ERROR: that file is protected'), undefined, 'a refusal is not an add');
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: 'b' }, 'Nothing was added: the person declined.'), undefined, 'a result that does not start with "Added" is not an add');
  assert.equal(afterTool(ctx, 'append_file', { path: 'log.md', text: 'b' }, 'Nothing was added: the person declined.'), undefined, 'and a second time it still is not');
  assert.match(afterTool(ctx, 'append_file', { path: 'log.md', text: 'a' }, ADDED('log.md', 3)), /in this task: a\./, 'only the real first add counts');
});

test('each task has its own record and the rules-file note still comes through with the add note', () => {
  assert.equal(afterTool(newCtx(), 'append_file', { path: 'log.md', text: 'a' }, ADDED('log.md', 2)), undefined);
  const ctx = { ...newCtx(), typed: ['put the rules in rules.md'] };
  afterTool(ctx, 'append_file', { path: 'rules.md', text: 'one' }, ADDED('rules.md', 2));
  const both = afterTool(ctx, 'append_file', { path: 'rules.md', text: 'one' }, ADDED('rules.md', 3));
  assert.match(both, /AGENTS\.md/);
  assert.match(both, /already added a line to rules\.md/);
});
