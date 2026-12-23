import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { afterTool } from '../src/server/harness/afterTool.js';
import { buildChecklist, finishCheck, gaps } from '../src/server/harness/checklist.js';
import { emptyState } from '../src/server/harness/index.js';
import { checkWorthAsking } from '../src/server/checkNeeded.js';

// v0.1.22 P1: with no plan shown, "no plan was shown" is not sent back by itself. It is dropped only when every named output is really on disk
// and every other item of the request has evidence of its own. Anything unevidenced keeps the line, as before. Invented folders only.
const folder = async (t, files = {}) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-p1-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [rel, body] of Object.entries(files)) { await mkdir(join(dir, rel, '..'), { recursive: true }); await writeFile(join(dir, rel), body); }
  return dir;
};
const ctxFor = (root, typed) => { const c = { chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'ask', root, typed: [typed], readLog: new Map(), state: emptyState() }; c.state.checklist = buildChecklist(c); return c; };
const PLAN = /no plan was shown/;

test('P1: every output on disk, the log step and the read step evidenced, an inventory beside a real file: nothing is said', async (t) => {
  const root = await folder(t, { 'board.md': '# board\n', 'log.md': '# log\n', 'out/brief.md': '# brief\nH1 builder\n' });
  const c = ctxFor(root, 'Read board.md and write me a brief in out/brief.md. List every open task. Add one line to log.md saying you wrote the brief.');
  afterTool(c, 'read_file', { path: 'board.md' }, '1: # board');
  afterTool(c, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (2 lines)');
  afterTool(c, 'append_file', { path: 'log.md', text: 'x' }, 'Added 1 line to log.md (at the end). It now has 2 lines.');
  assert.deepEqual(gaps(c).filter((g) => PLAN.test(g)), [], JSON.stringify(gaps(c)));
  assert.equal(finishCheck(c).nudge, undefined);
});

test('P1: a named output that is missing still nudges, and the plan line stays with it', async (t) => {
  const root = await folder(t, { 'board.md': '# board\n' });
  const c = ctxFor(root, 'Read board.md and write me a brief in out/brief.md. List every open task.');
  afterTool(c, 'read_file', { path: 'board.md' }, '1: # board');
  const left = gaps(c);
  assert.ok(left.some((g) => /out\/brief\.md does not exist/.test(g)), JSON.stringify(left));
  assert.ok(left.some((g) => PLAN.test(g)), JSON.stringify(left));
  assert.match(finishCheck(c).nudge, /not done: .*out\/brief\.md/);
});

test('P1: an empty named output does not count as there', async (t) => {
  const root = await folder(t, { 'board.md': '# board\n', 'out/brief.md': '' });
  const c = ctxFor(root, 'Read board.md and write me a brief in out/brief.md. List every open task.');
  afterTool(c, 'read_file', { path: 'board.md' }, '1: # board');
  assert.ok(gaps(c).some((g) => PLAN.test(g)) && gaps(c).some((g) => /is empty/.test(g)));
});

test('P1: a "run the tests" item with no test run keeps the plan line (files are all there)', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md, run the tests and take a screenshot of the page.');
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  assert.ok(gaps(c).some((g) => PLAN.test(g)), JSON.stringify(gaps(c)));
});

test('P1: a test item whose run was a failed one (no test counted) keeps the plan line', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md, run the tests and take a screenshot of the page.');
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  afterTool(c, 'take_screenshot', {}, 'saved');
  afterTool(c, 'run_command', { command: 'npm test' }, '[exit code 1]\nnpm ERR! missing script: test');
  assert.ok(gaps(c).some((g) => PLAN.test(g)), JSON.stringify(gaps(c)));
});

test('P1: a screenshot item with no screenshot keeps the plan line', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md, add a heading to style.css and take a screenshot of the page.');
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  assert.ok(c.state.checklist.some((i) => i.kind === 'screenshot'), JSON.stringify(c.state.checklist));
  assert.ok(gaps(c).some((g) => PLAN.test(g)), JSON.stringify(gaps(c)));
});

test('P1: an "ask the person" item with no question asked keeps the plan line; once asked it does not', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md, then ask me which colour I want.');
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  assert.ok(gaps(c).some((g) => PLAN.test(g)), JSON.stringify(gaps(c)));
  c.state.asked = [{ question: 'Which colour?' }];
  assert.deepEqual(gaps(c).filter((g) => PLAN.test(g)), [], JSON.stringify(gaps(c)));
});

test('P1: an inventory with no output file keeps the plan line', async (t) => {
  const root = await folder(t, {});
  const c = ctxFor(root, 'List every open task you find in the folder, and tell me what you found.');
  assert.ok(c.state.checklist.some((i) => i.kind === 'inventory'), JSON.stringify(c.state.checklist));
  assert.ok(gaps(c).some((g) => PLAN.test(g)), JSON.stringify(gaps(c)));
});

test('P1: with a plan shown, nothing changes (an open step is still a gap)', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md and tell me what you found. Add one line to log.md.');
  c.state.tasks = [{ text: 'Add one line to log.md', done: false, state: 'doing' }];
  assert.ok(gaps(c).some((g) => /step not done|no step for/.test(g)), JSON.stringify(gaps(c)));
});

test('P1: Plan mode never asks for a plan (unchanged)', async (t) => {
  const root = await folder(t, { 'out/a.md': 'hello\n' });
  const c = ctxFor(root, 'Write out/a.md, run the tests and take a screenshot.');
  c.permissionMode = 'plan';
  assert.deepEqual(gaps(c).filter((g) => PLAN.test(g)), []);
});

// ---- the "changed files after your last check" nudge: quiet for a document the person named ----
test('check nudge: only a document the person asked for by name is written: no check, even in a folder with a project', async (t) => {
  const root = await folder(t, { 'package.json': '{}', 'test/a.test.js': 'x' });
  const typed = ['Run its tests and write out/qa-report.md. Change nothing.'];
  assert.equal(checkWorthAsking({ written: ['out/qa-report.md'], root, typed }), false);
  assert.equal(checkWorthAsking({ written: ['out/qa-report.md', '.bunny/plan.md'], root, typed }), false);
});
test('check nudge: a code, config or test file written, or a document not named: the check stays', async (t) => {
  const root = await folder(t, { 'package.json': '{}' });
  const typed = ['Run its tests and write out/qa-report.md. Change nothing.'];
  for (const written of [['out/qa-report.md', 'src/a.js'], ['out/qa-report.md', 'package.json'], ['out/qa-report.md', 'test/a.test.js'], ['README.md'], ['out/other.md']]) {
    assert.equal(checkWorthAsking({ written, root, typed }), true, written.join());
  }
  assert.equal(checkWorthAsking({ written: ['out/qa-report.md'], root, typed: [] }), true, 'no typed words: as before');
});

// Tech Lead's ruling: a step that only forbids acting is no open step once the named outputs exist; everything checkable keeps the hard wording.
import { pureProhibition } from '../src/server/harness/checklist.js';
test('P1: pureProhibition: only a pure ban counts; mixed, "don\'t forget", "never stop until" stay open', () => {
  for (const s of ['Anything that needs the owner\'s approval, list separately and do not act on it', 'Do not touch the config', "Don't change or delete anything", 'Work on the list without acting on it']) assert.equal(pureProhibition(s), true, s);
  for (const s of ['Write X and do not touch Y', "Don't forget to email Bob", 'Make sure the tests pass', 'Remember to save the notes', 'Never stop until the tests pass', 'Run the tests and do not edit src', 'Take a screenshot, do not change the page', 'Read board.md', 'List the files', "Don't touch prod, deploy to staging", "Don't change the config, publish the report"]) assert.equal(pureProhibition(s), false, s);
});

test('P1: the real shape: outputs there + a pure-ban step: the plan line is dropped; a test item beside it is still hard; a missing output keeps it', async (t) => {
  const root = await folder(t, { 'out/brief.md': '# brief\n' });
  const ask = 'Write me a brief in out/brief.md. Anything that needs the owner\'s approval, list separately and do not act on it.';
  const c = ctxFor(root, ask);
  afterTool(c, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (1 line)');
  assert.deepEqual(gaps(c).filter((g) => PLAN.test(g)), [], JSON.stringify({ g: gaps(c), items: c.state.checklist }));
  const root2 = await folder(t, {});
  const c2 = ctxFor(root2, ask);
  assert.ok(gaps(c2).some((g) => /out\/brief\.md does not exist/.test(g)), 'a missing output stays');
  const root3 = await folder(t, { 'out/a.md': 'hello\n' });
  const c3 = ctxFor(root3, 'Write out/a.md, run the tests and do not act on the owner\'s approvals.');
  afterTool(c3, 'write_file', { path: 'out/a.md', content: 'x' }, 'Wrote out/a.md (1 line)');
  assert.ok(gaps(c3).some((g) => PLAN.test(g)), 'the test item stays hard');
});
