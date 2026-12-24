import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { afterTool } from '../src/server/harness/afterTool.js';
import { buildChecklist, finishCheck, gaps } from '../src/server/harness/checklist.js';
import { emptyState } from '../src/server/harness/index.js';

// v0.1.22 P1, v0.1.23 A3: a model that shows no task list is never told "no plan was shown", and no request item is reported just because there is no list.
// What is still said, list or no list: a named output missing or empty, a requested test never run, a requested screenshot never taken. Invented folders only.
const folder = async (t, files = {}) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-p1-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [rel, body] of Object.entries(files)) { await mkdir(join(dir, rel, '..'), { recursive: true }); await writeFile(join(dir, rel), body); }
  return dir;
};
const ctxFor = (root, typed) => { const c = { chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'ask', root, typed: [typed], readLog: new Map(), state: emptyState() }; c.state.checklist = buildChecklist(c); return c; };
const LISTLESS = /no plan was shown|no step for|step not done/;

test('P1: every output on disk, the log step and the read step evidenced: nothing is said', async (t) => {
  const root = await folder(t, { 'board.md': '# board\n', 'log.md': '# log\n', 'out/brief.md': '# brief\nH1 builder\n' });
  const c = ctxFor(root, 'Read board.md and write me a brief in out/brief.md. List every open task. Add one line to log.md saying you wrote the brief.');
  afterTool(c, 'read_file', { path: 'board.md' }, '1: # board');
  afterTool(c, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (2 lines)');
  afterTool(c, 'append_file', { path: 'log.md', text: 'x' }, 'Added 1 line to log.md (at the end). It now has 2 lines.');
  assert.deepEqual(gaps(c), [], JSON.stringify(gaps(c)));
  assert.equal(finishCheck(c).nudge, undefined);
});

test('P1: a named output that is missing is still said and nudged, and never with a plan line', async (t) => {
  const root = await folder(t, { 'board.md': '# board\n' });
  const c = ctxFor(root, 'Read board.md and write me a brief in out/brief.md. List every open task.');
  afterTool(c, 'read_file', { path: 'board.md' }, '1: # board');
  const left = gaps(c);
  assert.ok(left.some((g) => /out\/brief\.md does not exist/.test(g)), JSON.stringify(left));
  assert.ok(!left.some((g) => LISTLESS.test(g)), JSON.stringify(left));
  assert.match(String(finishCheck(c).note ?? ''), /not done: .*out\/brief\.md/, 'said in the closing note (the missing file itself is demanded by the named-outputs check)');
});

test('P1: an empty named output does not count as there', async (t) => {
  const root = await folder(t, { 'board.md': '# board\n', 'out/brief.md': '' });
  const c = ctxFor(root, 'Read board.md and write me a brief in out/brief.md. List every open task.');
  afterTool(c, 'read_file', { path: 'board.md' }, '1: # board');
  assert.ok(gaps(c).some((g) => /is empty/.test(g)) && !gaps(c).some((g) => LISTLESS.test(g)), JSON.stringify(gaps(c)));
});

test('A3: a "run the tests" item with no test run is said, files all there', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md, run the tests and take a screenshot of the page.');
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  const left = gaps(c);
  assert.ok(left.some((g) => /no command was run/.test(g)), JSON.stringify(left));
  assert.ok(!left.some((g) => LISTLESS.test(g)), JSON.stringify(left));
});

test('A3: a screenshot item with no screenshot is said; once taken it is not', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md and take a screenshot of the page.');
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  assert.ok(c.state.checklist.some((i) => i.kind === 'screenshot'), JSON.stringify(c.state.checklist));
  assert.ok(gaps(c).some((g) => /no screenshot was taken/.test(g)), JSON.stringify(gaps(c)));
  afterTool(c, 'take_screenshot', {}, 'saved');
  assert.ok(!gaps(c).some((g) => /no screenshot/.test(g)), JSON.stringify(gaps(c)));
});

test('A3: with no list at all, request items without hard evidence to ask for (an edit, an inventory) are not reported', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md, add a heading to style.css and list every route in the app.');
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  assert.deepEqual(gaps(c).filter((g) => LISTLESS.test(g)), [], JSON.stringify(gaps(c)));
});

test('A3: an unticked step in a list the model did show is never called not done', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md and add a heading to style.css.');
  c.state.tasks = [{ text: 'Write out/a.md', done: false, state: 'doing' }, { text: 'Add a heading to style.css', done: false, state: 'todo' }];
  assert.deepEqual(gaps(c).filter((g) => LISTLESS.test(g)), [], JSON.stringify(gaps(c)));
});
