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
import { buildChecklist, gaps, requestOrders, gapNote, plainTarget } from '../src/server/harness/checklist.js';
import { createWorkspace } from '../src/server/workspace.js';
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

test('the REAL read gate: a file never written is still said missing; a write that was declined is said; an existing file the read rules hide is neither ticked nor reported', (t) => {
  const root = folder(t, ['out/secret.md']);
  const ws = createWorkspace(root, { hidden: (rel) => /secret/.test(String(rel)) });
  const gate = (p) => ws.canRead(p);
  assert.equal(gate('out/report.md'), false, 'the real gate says false for a file that is not there');
  // never written: still said
  const m = mk(root, 'Write out/report.md and out/b.md.', [], { canReadFile: gate });
  assert.ok(gaps(m).some((g) => /out\/report\.md does not exist/.test(g)), JSON.stringify(gaps(m)));
  // the write was declined: the file is not there, so it is said
  const d = mk(root, 'Write out/report.md.', ['Write out/report.md'], { canReadFile: gate });
  afterTool(d, 'write_file', { path: 'out/report.md', content: 'x' }, 'The person did not allow this write.');
  assert.equal(d.state.tasks[0].done, false);
  assert.ok(gaps(d).some((g) => /out\/report\.md/.test(g)), JSON.stringify(gaps(d)));
  // an existing file the read rules hide: not ticked, not reported
  const h = mk(root, 'Write out/secret.md.', ['Write out/secret.md'], { canReadFile: gate });
  afterTool(h, 'write_file', { path: 'out/secret.md', content: 'x' }, 'Wrote out/secret.md (2 lines)');
  assert.equal(h.state.tasks[0].done, false, 'cannot be judged: no tick');
  assert.deepEqual(gaps(h), [], JSON.stringify(gaps(h)));
});

test('requestOrders: "fix" as a noun is no order; a negation stops at a comma, so an order after it still counts as a fix', () => {
  assert.equal(requestOrders(['Run the build and check the fix.']).fix, false);
  assert.equal(requestOrders(['Without changing the API, fix the crash.']).fix, true);
  assert.equal(requestOrders(['Do not touch the tests, fix the build.']).fix, true);
  assert.equal(requestOrders(['Do not fix anything, run the build.']).fix, false);
});

// ---- review round 2: evidence for each action of a step, tests vs any command, a named file to change, no list upkeep text ----
const TESTOUT = 'ℹ tests 3\nℹ pass 2\nℹ fail 1\n[exit code 1]';
test('a step with two actions is ticked only with evidence for both: "Run the tests and fix the failures" needs a successful write too', (t) => {
  const root = folder(t, ['src/a.js']);
  const c = mk(root, 'Run the tests and fix the failures.', ['Run the tests and fix the failures']);
  afterTool(c, 'run_command', { command: 'node --test' }, TESTOUT);
  assert.equal(c.state.tasks[0].done, false, 'tests ran, nothing changed: not done');
  afterTool(c, 'edit_file', { path: 'src/a.js', old_text: 'a', new_text: 'b' }, 'Edited src/a.js (1 replacement)');
  assert.equal(c.state.tasks[0].done, true, 'run and a successful write: done');
  const one = mk(root, 'Run the tests.', ['Run the tests']);
  afterTool(one, 'run_command', { command: 'node --test' }, TESTOUT);
  assert.equal(one.state.tasks[0].done, true, 'a plain test step is still done by the run');
});

test('a test asked for is said when no test run was seen, even if other commands ran; said nothing when a test runner showed tests', (t) => {
  const root = folder(t, ['a.md']);
  const c = mk(root, 'Run the tests and tell me the result.');
  afterTool(c, 'run_command', { command: 'dir' }, 'a.md');
  assert.ok(gaps(c, 'ok').some((g) => /no test run was seen/.test(g)), JSON.stringify(gaps(c, 'ok')));
  const d = mk(root, 'Run the tests and tell me the result.');
  afterTool(d, 'run_command', { command: 'node --test' }, 'ℹ tests 3\nℹ pass 3\nℹ fail 0');
  assert.ok(!gaps(d, 'ok').some((g) => /test|command/.test(g)), JSON.stringify(gaps(d, 'ok')));
});

test('an asked run of a script or build that never happened is said; run, it is silent', (t) => {
  const root = folder(t, ['a.md']);
  const c = mk(root, 'Run the build script.');
  assert.ok(gaps(c, 'ok').some((g) => /no command that runs anything was seen/.test(g)), JSON.stringify(gaps(c, 'ok')));
  afterTool(c, 'run_command', { command: 'npm run build' }, 'built ok');
  assert.ok(!gaps(c, 'ok').some((g) => /not run/.test(g)), JSON.stringify(gaps(c, 'ok')));
  const d = mk(root, 'Run the build script.');
  afterTool(d, 'run_command', { command: 'dir' }, 'a.md');
  assert.ok(gaps(d, 'ok').some((g) => /no command that runs anything was seen/.test(g)), 'another command does not stand for it');
});

test('a named file to be added to or changed, with no successful write, is said (also when it already exists); written is silent; a read-only file is not one', (t) => {
  const root = folder(t, ['log.md', 'plan.md']);
  const c = mk(root, 'Add one line to log.md.');
  assert.ok(gaps(c, 'ok').some((g) => /log\.md was not changed/.test(g)), JSON.stringify(gaps(c, 'ok')));
  afterTool(c, 'append_file', { path: 'log.md', text: 'x' }, 'Added 1 line to log.md');
  assert.ok(!gaps(c, 'ok').some((g) => /log\.md/.test(g)), JSON.stringify(gaps(c, 'ok')));
  const r = mk(root, 'Read plan.md and update the date in log.md.');
  assert.ok(!gaps(r, 'ok').some((g) => /plan\.md/.test(g)), 'plan.md is only read');
  assert.ok(gaps(r, 'ok').some((g) => /log\.md was not changed/.test(g)));
  const n = mk(root, 'Do not change log.md.');
  assert.ok(!gaps(n, 'ok').some((g) => /log\.md/.test(g)), 'a prohibition is not an order');
});

test('no text the model sees asks it to keep the list up to date', async () => {
  const { planToolDefinition } = await import('../src/server/agentTools.js');
  const { INVENTORY_RULES } = await import('../src/server/screenSafety.js');
  const def = JSON.stringify(planToolDefinition());
  assert.doesNotMatch(def, /keep it current|as each step is done/i);
  assert.doesNotMatch(INVENTORY_RULES, /update_tasks|task list/);
  const hist = fs.readFileSync(new URL('../src/server/history.js', import.meta.url), 'utf8');
  assert.doesNotMatch(hist, /Keep it up to date with update_tasks/);
});

test('the REAL read gate and the "was not changed" gap: a file still to be created is said; an existing hidden file is not', (t) => {
  const root = folder(t, ['out/secret.md']);
  const ws = createWorkspace(root, { hidden: (rel) => /secret/.test(String(rel)) });
  const c = mk(root, 'Add one line to notes/new.md.', [], { canReadFile: (p) => ws.canRead(p) });
  assert.ok(gaps(c).some((g) => /notes\/new\.md/.test(g)), JSON.stringify(gaps(c)));
  const h = mk(root, 'Add one line to out/secret.md.', [], { canReadFile: (p) => ws.canRead(p) });
  assert.ok(!gaps(h).some((g) => /secret/.test(g)), JSON.stringify(gaps(h)));
});

test('"was not changed" only in the plainest case: ONE file under a change verb; sources and anything else stay silent', (t) => {
  const root = folder(t, ['board.md', 'notes.md', 'docs/usage.md', 'spec.md', 'log.md']);
  const said = (typed) => gaps(mk(root, typed), 'ok').filter((g) => /was not changed/.test(g));
  for (const typed of ['Write out/brief.md from board.md.', 'Fix the bug described in notes.md.', 'Update out/report.md using the numbers in docs/usage.md.', 'Put a summary of spec.md in out/s.md.', 'Read board.md and update the date in log.md.', 'Compare notes.md with spec.md.'])
    assert.deepEqual(said(typed).filter((g) => /board|notes|usage|spec/.test(g)), [], typed);
  for (const [typed, file] of [['Add one line to log.md.', 'log.md'], ['Update notes.md.', 'notes.md'], ['Fix the date in notes.md.', 'notes.md']])
    assert.ok(said(typed).some((g) => g.startsWith(file)), typed);
});

test('"was not changed" is silenced only by a command that could have written the file; a test run does not', (t) => {
  const root = folder(t, ['log.md']);
  const c = mk(root, 'Add one line to log.md.');
  afterTool(c, 'run_command', { command: 'node --test' }, 'ℹ tests 3\nℹ pass 3\nℹ fail 0');
  assert.ok(gaps(c, 'ok').some((g) => /log\.md was not changed/.test(g)), 'a test run does not write log.md');
  const d = mk(root, 'Add one line to log.md.');
  afterTool(d, 'run_command', { command: 'echo hi >> log.md' }, '');
  assert.ok(!gaps(d, 'ok').some((g) => /log\.md/.test(g)), 'a command that names it may have written it');
});

test('an asked run is judged on every command of the reply, not only those after the plan; said only when nothing that runs anything ran', (t) => {
  const root = folder(t, ['a.md']);
  const c = mk(root, 'Run the build script.');
  afterTool(c, 'run_command', { command: 'npm run build' }, 'built ok');
  c.state.tasks = [{ text: 'Run the build script', done: false, state: 'todo' }];
  c.state.b.cmdsAtPlan = 1; // the plan came after the build
  assert.ok(!gaps(c, 'ok').some((g) => /no command that runs/.test(g)), JSON.stringify(gaps(c, 'ok')));
  const s = mk(root, 'Run the server.');
  afterTool(s, 'run_command', { command: 'node tools/other.js' }, 'ok');
  assert.ok(!gaps(s, 'ok').some((g) => /no command that runs/.test(g)), 'another command ran: silent, not judged by words');
});

test('the newer findings are said as findings, never as orders; the model is not told to do them', async (t) => {
  const { finishCheck } = await import('../src/server/harness/checklist.js');
  const root = folder(t, ['log.md']);
  const c = mk(root, 'Add one line to log.md.');
  const r = finishCheck(c, 'Done.');
  assert.match(String(r.nudge), /If this was asked for, do it or say why not; if not, change nothing/);
  assert.doesNotMatch(String(r.nudge), /Do them now/);
});

test('an optional run ("run anything you need", "run them") is not judged; a runner whose summary line was cut still shows tests ran by its own pass and fail lines', (t) => {
  const root = folder(t, ['a.md']);
  for (const typed of ['Check the code, run anything you need, and write the verdict.', 'Write the specs, then run them.']) {
    const c = mk(root, typed); assert.ok(!gaps(c, 'ok').some((g) => /no command that runs/.test(g)), typed);
  }
  const d = mk(root, 'Run the tests and tell me the result.');
  afterTool(d, 'run_command', { command: 'npm test' }, '[exit code 1]\n✔ a (1.2ms)\n✖ b (0.3ms)\n  AssertionError');
  assert.ok(!gaps(d, 'ok').some((g) => /no test run|no command/.test(g)), JSON.stringify(gaps(d, 'ok')));
});

test('a named FILE read as a folder ("Save files in out/fare.spec.test.js/") that is written is there; an empty folder is still said', (t) => {
  const root = folder(t, ['out/fare.spec.test.js']);
  fs.mkdirSync(path.join(root, 'empty'));
  const c = mk(root, 'Hello.');
  c.state.checklist = [{ id: 'c1', kind: 'output', text: 'Save files in out/fare.spec.test.js/', path: 'out/fare.spec.test.js/', folder: true }, { id: 'c2', kind: 'output', text: 'Save files in empty/', path: 'empty/', folder: true }];
  const g = gaps(c);
  assert.ok(!g.some((x) => /fare\.spec/.test(x)), JSON.stringify(g));
  assert.ok(g.some((x) => /empty\/ has no file in it/.test(x)), JSON.stringify(g));
});

test('the closing line says "not seen" for findings and "not done" for orders (the second-nudge path uses the same wording)', () => {
  assert.match(gapNote(['log.md was not changed (no successful write of it)']), /not seen: log\.md/);
  assert.doesNotMatch(gapNote(['log.md was not changed (no successful write of it)']), /not done/);
  assert.match(gapNote(['out/a.md does not exist', 'log.md was not changed (no successful write of it)']), /not done: out\/a\.md does not exist\. not seen: log\.md/);
});

test('plainTarget: "Change nothing in app.js" and "Fix the link to help.md" are silent; "Fix the date in notes.md" and "Add a line to log.md" name the file', () => {
  assert.equal(plainTarget('Change nothing in app.js'), null);
  assert.equal(plainTarget('Fix the link to help.md'), null);
  assert.equal(plainTarget('Fix the date in notes.md'), 'notes.md');
  assert.equal(plainTarget('Add a line to log.md'), 'log.md');
});
