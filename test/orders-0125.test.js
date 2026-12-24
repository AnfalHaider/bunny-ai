/**
 * v0.1.23 A3 review: ONE reading of what the person ORDERED (requestOrders), used by the "no file was written" reminder, by the gaps ("a fix was asked") and by the rest.
 * "Do not fix anything" and "Change nothing" are never an order; a prohibition anywhere means no push toward a change; when in doubt, nothing is said.
 * Also: a declined or blocked read never ticks a step; a path the read gate hides is neither ticked nor reported.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildChecklist, gaps, requestOrders } from '../src/server/harness/checklist.js';
import { afterTool } from '../src/server/harness/afterTool.js';

test('requestOrders: a change is an order only when it opens a sentence or clause, with no prohibition and no request for an answer', () => {
  for (const s of ['Fix the date in notes.md.', 'Read plan.md, then update the date.', 'Please rename the folder and add a heading to it.']) assert.equal(requestOrders([s]).change, true, s);
  for (const s of [
    'Do not change any file, just tell me what you would change in notes.md.', 'Review plan.md and list what to fix.', 'Explain how to update the config.',
    'Fix the date in notes.md, but do not touch the log.', 'Change nothing.', 'Do not fix anything.', 'Run the tests without changing anything and tell me the result.', 'What should I change in plan.md?',
  ]) assert.equal(requestOrders([s]).change, false, s);
});

test('requestOrders: a fix is asked only by a request to fix or to make things pass, read after the negated clauses are taken out', () => {
  for (const s of ['Fix the build.', 'Make the tests pass.', 'Fix the build. Do not touch the tests.', 'Debug the failure and get it to pass.']) assert.equal(requestOrders([s]).fix, true, s);
  for (const s of ['Do not fix anything.', 'All the tests pass. Can we ship? Change nothing.', 'Run the tests and report the failures.', 'Run the tests, change nothing.']) assert.equal(requestOrders([s]).fix, false, s);
});

const folder = (t, files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-ord-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), '# x\nsome words\n'); }
  return root;
};
const mk = (root, typed, steps = [], extra = {}) => {
  const ctx = { chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'smart', root, canReadFile: () => true, typed: [typed], state: { checklist: [], tasks: [], asked: [], sources: [], limits: null }, ...extra };
  ctx.state.checklist = buildChecklist(ctx);
  ctx.state.tasks = steps.map((text) => ({ text, done: false, state: 'todo' }));
  return ctx;
};

test('gaps: a failing run is "failed, fix it and run it again" only when a fix was asked; a negated fix never counts', (t) => {
  const root = folder(t, ['out/a.md']);
  const run = (typed) => { const c = mk(root, typed, ['Run the build']); afterTool(c, 'run_command', { command: 'npm run build' }, 'error: x\n[exit code 1]'); return gaps(c).join(' | '); };
  assert.match(run('Fix the build.'), /was run and failed/);
  for (const typed of ['Run the build and report what fails.', 'Do not fix anything, run the build.', 'All the tests pass. Can we ship? Run the build. Change nothing.']) assert.doesNotMatch(run(typed), /was run and failed/, typed);
});

test('gaps: a test asked beside "without changing anything" is still asked and, never run, is said', (t) => {
  const root = folder(t, ['a.md']);
  const c = mk(root, 'Run the tests without changing anything and tell me the result.');
  assert.ok(c.state.checklist.some((i) => i.kind === 'test'), JSON.stringify(c.state.checklist));
  assert.ok(gaps(c, 'All good.').some((g) => /no command was run/.test(g)), JSON.stringify(gaps(c, 'All good.')));
});

test('a read the person declined, or a rule blocked, is not a read: the step stays unticked and nothing is recorded as read or written', (t) => {
  const root = folder(t, ['plan.md', 'out/a.md']);
  const c = mk(root, 'Read plan.md and write out/a.md.', ['Read plan.md', 'Write out/a.md']);
  afterTool(c, 'read_file', { path: 'plan.md' }, 'The person declined to let you read plan.md.');
  assert.deepEqual(c.state.tasks.map((x) => x.done), [false, false]);
  assert.ok(!(c.state.b.readFiles ?? []).includes('plan.md'));
  afterTool(c, 'read_file', { path: 'plan.md' }, 'Blocked by your permission rule: plan.md.');
  assert.deepEqual(c.state.tasks.map((x) => x.done), [false, false]);
  afterTool(c, 'write_file', { path: 'out/a.md', content: 'x' }, 'The person did not allow this write.');
  assert.ok(!(c.state.b.written ?? []).includes('out/a.md'));
  assert.deepEqual(c.state.tasks.map((x) => x.done), [false, false]);
});

test('a path the read gate hides can not be judged: not ticked from the disk, not reported when missing', (t) => {
  const root = folder(t, ['out/secret.md']);
  const hide = (p) => !/secret/.test(p);
  const c = mk(root, 'Write out/secret.md.', ['Write out/secret.md'], { canReadFile: hide });
  afterTool(c, 'write_file', { path: 'out/secret.md', content: 'x' }, 'Wrote out/secret.md (2 lines)');
  assert.equal(c.state.tasks[0].done, false, 'cannot be judged: no tick');
  const m = mk(root, 'Write out/missing-secret.md and out/b.md.', [], { canReadFile: (p) => !/secret/.test(p) });
  assert.ok(!gaps(m).some((g) => /missing-secret/.test(g)), JSON.stringify(gaps(m)));
  assert.ok(gaps(m).some((g) => /out\/b\.md does not exist/.test(g)), JSON.stringify(gaps(m)));
});
