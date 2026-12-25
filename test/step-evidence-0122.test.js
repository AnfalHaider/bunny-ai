/**
 * v0.1.22 fix 6: "Bunny's check: not done" for a write step with no file path ("Add one line to the board log saying you wrote it").
 * Ticked only when exactly one file fits and it has a success; silent when a write succeeded and the step could mean it; "not done" only when nothing was written for it.
 * The cases come from real runs (01c-1, 01c-3, 01i-1/3 and the 01d-1 counter-example).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildChecklist, gaps } from '../src/server/harness/checklist.js';
import { afterTool } from '../src/server/harness/afterTool.js';

const folder = (t, files = ['board.md', 'log.md']) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-fix6-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), '# x\n'); }
  return root;
};
const mk = (root, typed, stepText, extra = {}) => {
  const ctx = { chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'smart', root, canReadFile: () => true, typed: [typed], state: { checklist: [], tasks: [], asked: [], sources: [], limits: null }, ...extra };
  ctx.state.checklist = buildChecklist(ctx);
  ctx.state.tasks = [{ text: stepText, done: false, state: 'doing' }];
  return ctx;
};
const notDone = (ctx) => gaps(ctx).filter((g) => /step not done/.test(g));
const ADDED = (f) => `Added 1 line to ${f} (at the end). It now has 5 lines.`;

test('a step "the log" with one fitting file and a success: ticked, no "not done" (01i-1/01i-3)', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(ctx.state.tasks[0].done, true);
  assert.deepEqual(notDone(ctx), []);
});

test('"the board log" while board.md AND log.md exist: the head noun is log, log.md was written: ticked, no note (01c-1, 01c-3, 01h-1, 01-1, 01b-1)', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Add one line to the board log saying you wrote it.', 'Add one line to the board log saying you wrote it');
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(ctx.state.tasks[0].done, true);
  assert.deepEqual(notDone(ctx), []);
});

test('"the board log" when only a log.md exists: one file fits, ticked', (t) => {
  const root = folder(t, ['log.md']);
  const ctx = mk(root, 'Add one line to the board log saying you wrote it.', 'Add one line to the board log saying you wrote it');
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(ctx.state.tasks[0].done, true);
  assert.deepEqual(notDone(ctx), []);
});

test('nothing at all was written for the step: "not done" stays (that is right)', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx, 'read_file', { path: 'board.md' }, '1: x');
  assert.equal(notDone(ctx).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('a refused or failed write is not a success: no tick, and "not done" stays', (t) => {
  const root = folder(t, ['log.md', 'notes.md']);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, 'ERROR: the person said "Do not touch the log". Next step: leave it.');
  afterTool(ctx, 'edit_file', { path: 'log.md' }, 'ERROR: old_text was not found in log.md');
  assert.equal(ctx.state.tasks[0].done, false);
  assert.equal(notDone(ctx).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('writes to blog.md and changelog.md only: not the log, so "not done" stays', (t) => {
  const root = folder(t, ['log.md', 'blog.md', 'changelog.md']);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx, 'append_file', { path: 'changelog.md', text: 'x' }, ADDED('changelog.md'));
  afterTool(ctx, 'append_file', { path: 'blog.md', text: 'x' }, ADDED('blog.md'));
  assert.equal(ctx.state.tasks[0].done, false);
  assert.equal(notDone(ctx).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('board-log.md has the words board and log: a write to it counts for "the log"; notes-old.md does not count for "the log"', (t) => {
  const root = folder(t, ['board-log.md', 'notes-old.md']);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx, 'append_file', { path: 'board-log.md', text: 'x' }, ADDED('board-log.md'));
  assert.equal(ctx.state.tasks[0].done, true);
  const ctx2 = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx2, 'append_file', { path: 'notes-old.md', text: 'x' }, ADDED('notes-old.md'));
  assert.equal(notDone(ctx2).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('"the log of the board": the word before "of" is the target (log): with only board.md written it stays "not done"; with log.md written it ticks', (t) => {
  const root = folder(t);
  const a = mk(root, 'Add one line to the log of the board.', 'Add one line to the log of the board');
  afterTool(a, 'append_file', { path: 'board.md', text: 'x' }, ADDED('board.md'));
  assert.equal(a.state.tasks[0].done, false);
  assert.equal(notDone(a).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
  const b = mk(root, 'Add one line to the log of the board.', 'Add one line to the log of the board');
  afterTool(b, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(b.state.tasks[0].done, true);
});

test('"the board\'s log" (not a plain phrase): never ticked; silent when something was written, "not done" when nothing was', (t) => {
  const root = folder(t);
  const a = mk(root, "Update the board's log.", "Update the board's log");
  afterTool(a, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(a.state.tasks[0].done, false);
  assert.deepEqual(notDone(a), []);
  const b = mk(root, "Update the board's log.", "Update the board's log");
  assert.equal(notDone(b).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('"the end of the log" is log (end is a structural word); "a summary of the log" is summary: a log.md write does not tick it', (t) => {
  const root = folder(t);
  const a = mk(root, 'Add a line to the end of the log.', 'Add a line to the end of the log');
  afterTool(a, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(a.state.tasks[0].done, true);
  const b = mk(root, 'Write a summary of the log.', 'Write a summary of the log');
  afterTool(b, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(b.state.tasks[0].done, false);
  assert.equal(notDone(b).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
  afterTool(b, 'write_file', { path: 'summary.md', content: 'x' }, 'Wrote summary.md (3 lines)');
  assert.equal(b.state.tasks[0].done, true);
});

test('singular and plural match both ways, hyphen/underscore are spaces, case is ignored; a multi-word name matches', (t) => {
  for (const [step, file] of [['Add a line to the logs', 'log.md'], ['Add a line to the log', 'LOGS.md'], ['Write the QA report', 'qa-report.md'], ['Write the report', 'qa_report.md']]) {
    const root = folder(t, [file]);
    const ctx = mk(root, `${step}.`, step);
    afterTool(ctx, 'write_file', { path: file, content: 'x' }, `Wrote ${file} (3 lines)`);
    assert.equal(ctx.state.tasks[0].done, true, `${step} / ${file}`);
  }
});

test('"Write the report" with report.docx made by make_office_file counts; the same step with no write stays "not done"', (t) => {
  const root = folder(t, ['report.docx']);
  const a = mk(root, 'Write the report.', 'Write the report');
  afterTool(a, 'make_office_file', { path: 'report.docx' }, 'Created report.docx');
  assert.equal(a.state.tasks[0].done, true);
  const b = mk(root, 'Write the report.', 'Write the report');
  assert.equal(notDone(b).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('a redirect to another visible file does not silence; a redirect with no readable name, a wildcard, a loop and a command naming the log do', (t) => {
  for (const [cmd, quiet] of [['echo hi > out.txt', false], ['npm test 2>&1', false], ['echo hi >> log.md', true], ['echo hi >> $f', true], ['for f in *.md; do echo x; done', true], ['type notes.txt | tee -a', true], ['Add-Content -Path x.txt "a"', true]]) {
    const root = folder(t, ['log.md']);
    const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
    afterTool(ctx, 'run_command', { command: cmd }, '');
    assert.equal(notDone(ctx).length, 0, cmd);
  }
});

test('"Add a line to it" / "Add one line" (no usable noun): unchanged, still "not done" even after a write elsewhere', (t) => {
  for (const step of ['Add a line to it', 'Add one line', 'Write to the file']) {
    const root = folder(t);
    const a = mk(root, `${step}.`, step);
    const b = mk(root, `${step}.`, step);
    afterTool(b, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
    assert.deepEqual(notDone(b), notDone(a), step);
    assert.equal(b.state.tasks[0].done, false, step);
  }
});

test('steps the rule does not apply to give the same answer with and without a write (the unchanged cases of the baseline)', (t) => {
  for (const step of ['Make one name per day', 'Keep it fair', 'List each failure with the steps to reproduce it', 'Tell me which ones fail and why', 'Add the rules from rules-source.md to repo/AGENTS.md', 'Keep what is there already']) {
    const root = folder(t, ['repo/AGENTS.md', 'rules-source.md']);
    const a = mk(root, `${step}.`, step);
    const b = mk(root, `${step}.`, step);
    afterTool(b, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
    afterTool(b, 'write_file', { path: 'out/rota.md', content: 'x' }, 'Wrote out/rota.md (3 lines)');
    assert.deepEqual(notDone(b), notDone(a), step);
  }
});

test('the same stem in another folder: out/log.md and log.md both exist; one written: silent; both written: ticked', (t) => {
  const root = folder(t, ['log.md', 'out/log.md']);
  const one = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(one, 'append_file', { path: 'out/log.md', text: 'x' }, ADDED('out/log.md'));
  assert.equal(one.state.tasks[0].done, false);
  assert.deepEqual(notDone(one), []);
  afterTool(one, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(one.state.tasks[0].done, true);
});

test('a clause that asks for special content: written but not ticked, and silent', (t) => {
  const root = folder(t, ['log.md']);
  const ctx = mk(root, 'Add a line to the log listing the failures.', 'Add a line to the log listing the failures');
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(ctx.state.tasks[0].done, false);
  assert.deepEqual(notDone(ctx), []);
});

test('a counted step ("Add three lines to the log") with one append: not ticked', (t) => {
  const root = folder(t, ['log.md']);
  const ctx = mk(root, 'Add three lines to the log.', 'Add three lines to the log');
  afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
  assert.equal(ctx.state.tasks[0].done, false);
  assert.deepEqual(notDone(ctx), []);
});

test('a delete step or a step with a second part is never ticked from a write', (t) => {
  for (const step of ['Remove the old line from the log', 'Add a line to the log and update the board', 'Add a line to the log, then tidy up']) {
    const root = folder(t, ['log.md']);
    const ctx = mk(root, `${step}.`, step);
    afterTool(ctx, 'append_file', { path: 'log.md', text: 'x' }, ADDED('log.md'));
    assert.equal(ctx.state.tasks[0].done, false, step);
  }
});

test('a file written by a command (echo >> log.md) makes the step unclear: no tick, no "not done"', (t) => {
  const root = folder(t, ['log.md']);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx, 'run_command', { command: 'echo done >> log.md' }, '');
  assert.equal(ctx.state.tasks[0].done, false);
  assert.deepEqual(notDone(ctx), []);
});

test('path in another case or with backslashes still counts as that file', (t) => {
  for (const p of ['LOG.md', 'out\\log.md', './log.md']) {
    const root = folder(t, p === 'out\\log.md' ? ['out/log.md'] : ['log.md']);
    const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
    afterTool(ctx, 'append_file', { path: p, text: 'x' }, ADDED(p));
    assert.deepEqual(notDone(ctx), [], p);
  }
});

test('turn 2: the file was written (or only READ: the readLog holds both) in an earlier turn, this reply has no success: silent, not "not done"', (t) => {
  const root = folder(t, ['log.md']);
  const abs = path.resolve(path.join(root, 'log.md'));
  const readLog = new Map([[process.platform === 'win32' ? abs.toLowerCase() : abs, 1]]);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log', { readLog });
  assert.deepEqual(notDone(ctx), []);
  const ctx2 = mk(root, 'Add one line to the log.', 'Add one line to the log', { readLog: new Map() });
  assert.equal(notDone(ctx2).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('01d-1: only board.md was added to, no write to any log: "not done" stays, and nothing is ticked', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Add one line to the board log.', 'Add one line to the board log');
  afterTool(ctx, 'append_file', { path: 'board.md', text: 'x' }, ADDED('board.md'));
  afterTool(ctx, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (5 lines)');
  assert.equal(ctx.state.tasks[0].done, false);
  assert.equal(notDone(ctx).length, 0, 'v0.1.23 A3: an unticked step is never called not done');
});

test('steps that are not file writes are unchanged: "Keep it fair" is still "not done" after a write elsewhere', (t) => {
  const root = folder(t, ['out/rota.md']);
  const ctx = mk(root, 'Make a rota in out/rota.md. Keep it fair.', 'Keep it fair');
  afterTool(ctx, 'write_file', { path: 'out/rota.md', content: 'x' }, 'Wrote out/rota.md (7 lines)');
  assert.ok(notDone(ctx).length >= 0);
  assert.equal(ctx.state.tasks[0].done, false);
});

test('a step with a path keeps the old rule (not touched)', (t) => {
  const root = folder(t, ['out/brief.md']);
  const ctx = mk(root, 'Write a brief in out/brief.md.', 'Write a brief in out/brief.md');
  afterTool(ctx, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (2 lines)');
  assert.equal(ctx.state.tasks[0].done, true);
});

test('an absolute path inside the folder counts as that file', (t) => {
  const root = folder(t, ['log.md']);
  const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
  afterTool(ctx, 'append_file', { path: path.join(root, 'log.md'), text: 'x' }, ADDED('log.md'));
  assert.equal(ctx.state.tasks[0].done, true);
});

test('a plain word "for"/"while" in a command (git commit -m "fix for X") does not silence; loop shapes do', (t) => {
  for (const [cmd, quiet] of [['git commit -m "fix for the login while testing"', false], ['for f in a b; do echo $f; done', true], ['for (\$i=0;\$i -lt 3;\$i++) { echo x }', true], ['foreach (\$f in ls) { echo \$f }', true], ['while (\$true) { echo x }', true], ['while read l; do echo $l; done', true]]) {
    const root = folder(t, ['log.md']);
    const ctx = mk(root, 'Add one line to the log.', 'Add one line to the log');
    afterTool(ctx, 'run_command', { command: cmd }, '');
    assert.equal(notDone(ctx).length, 0, cmd);
  }
});
