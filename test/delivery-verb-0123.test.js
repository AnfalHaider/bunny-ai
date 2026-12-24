/**
 * v0.1.23: a DELIVERY verb at the start of a step ("Report in out/r.md") counts like a write for a file Bunny wrote.
 * A step that also asks for content ("every failure", "with its cause") is not proved by the file: no tick and no "not done" (the one nudge that exists).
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
const WROTE = (f) => `Wrote ${f} (26 lines)`;

test('"Report in out/r.md" and the file is written: ticked, no "not done"', (t) => {
  const root = folder(t, ['out/seed.md']);
  const ctx = mk(root, 'Run the tests. Report in out/r.md.', 'Report in out/r.md');
  fs.writeFileSync(path.join(root, 'out/r.md'), 'x\n');
  afterTool(ctx, 'write_file', { path: 'out/r.md', content: 'x' }, WROTE('out/r.md'));
  assert.equal(ctx.state.tasks[0].done, true);
  assert.deepEqual(notDone(ctx), []);
});

test('"Report in out/r.md" and nothing was written: no step is called not done; the missing named file is what is said (v0.1.23 A3)', (t) => {
  const root = folder(t, ['out/seed.md']);
  const ctx = mk(root, 'Report in out/r.md.', 'Report in out/r.md');
  afterTool(ctx, 'read_file', { path: 'out/seed.md' }, '1: x');
  assert.equal(notDone(ctx).length, 0);
  assert.ok(gaps(ctx).some((g) => /out\/r\.md does not exist/.test(g)), JSON.stringify(gaps(ctx)));
});

test('"Report every failure with its cause in out/r.md": the file is not proof: no tick, no "not done"', (t) => {
  const root = folder(t, ['out/seed.md']);
  const ctx = mk(root, 'Report every failure with its cause in out/r.md.', 'Report every failure with its cause in out/r.md');
  fs.writeFileSync(path.join(root, 'out/r.md'), 'x\n');
  afterTool(ctx, 'write_file', { path: 'out/r.md', content: 'x' }, WROTE('out/r.md'));
  assert.equal(ctx.state.tasks[0].done, false);
  assert.deepEqual(notDone(ctx), []);
});

test('"every" without a clause word is a demand too ("Summarise each failure in out/r.md")', (t) => {
  const root = folder(t, ['out/seed.md']);
  const ctx = mk(root, 'Summarise each failure in out/r.md.', 'Summarise each failure in out/r.md');
  fs.writeFileSync(path.join(root, 'out/r.md'), 'x\n');
  afterTool(ctx, 'write_file', { path: 'out/r.md', content: 'x' }, WROTE('out/r.md'));
  assert.equal(ctx.state.tasks[0].done, false);
  assert.deepEqual(notDone(ctx), []);
});

test('the words as nouns are not delivery verbs: "Check the list in out/l.md" and "The log is in out/l.md" are not ticked by a write', (t) => {
  for (const step of ['Check the list in out/l.md', 'The log goes in out/l.md', 'A note about out/l.md']) {
    const root = folder(t, ['out/seed.md']);
    const ctx = mk(root, `${step}.`, step);
    fs.writeFileSync(path.join(root, 'out/l.md'), 'x\n');
    afterTool(ctx, 'write_file', { path: 'out/l.md', content: 'x' }, WROTE('out/l.md'));
    assert.equal(ctx.state.tasks[0].done, false, step);
  }
});

test('other delivery verbs at the start: "Summarise the results in out/r.md", "Document the setup in out/r.md" are ticked by the write', (t) => {
  for (const step of ['Summarise the results in out/r.md', 'Document the setup in out/r.md', 'Then list the open items in out/r.md']) {
    const root = folder(t, ['out/seed.md']);
    const ctx = mk(root, `${step}.`, step);
    fs.writeFileSync(path.join(root, 'out/r.md'), 'x\n');
    afterTool(ctx, 'write_file', { path: 'out/r.md', content: 'x' }, WROTE('out/r.md'));
    assert.equal(ctx.state.tasks[0].done, true, step);
  }
});

// the write branch needs a write verb, or a delivery verb with no read verb in the step
test('a delivery verb with a read verb in the same step ("List the files you read in out/l.md") is the read branch as before: a write does not tick it', (t) => {
  for (const step of ['List the files you read in out/l.md', 'Summarise what you looked at and review it in out/l.md']) {
    const root = folder(t, ['out/seed.md']);
    const ctx = mk(root, `${step}.`, step);
    fs.writeFileSync(path.join(root, 'out/l.md'), 'x\n');
    afterTool(ctx, 'write_file', { path: 'out/l.md', content: 'x' }, WROTE('out/l.md'));
    assert.equal(ctx.state.tasks[0].done, false, step);
  }
});

// review (LOW): a file the step only names as the SOURCE ("in board.md", "from board.md") is an input: reading it ticks the step, as before the delivery-verb change
test('"List the open items in board.md" after board.md was read: ticked, no "not done" (the file is the source, not the output)', (t) => {
  for (const [step, typed] of [['List the open items in board.md', 'List the open items in board.md.']]) {
    const root = folder(t, ['board.md']);
    const ctx = mk(root, typed, step);
    afterTool(ctx, 'read_file', { path: 'board.md' }, '1: # x');
    assert.deepEqual(notDone(ctx), [], step); assert.equal(ctx.state.tasks[0].done, true, step);
  }
});

test('a delivery step that names a source and an output is done once the output is written; the source alone does not tick it', (t) => {
  const root = folder(t, ['board.md']);
  const ctx = mk(root, 'List the open items in board.md in out/r.md.', 'List the open items in board.md in out/r.md');
  afterTool(ctx, 'read_file', { path: 'board.md' }, '1: # x');
  assert.equal(ctx.state.tasks[0].done, false, 'read the source only: the output is not there');
  fs.mkdirSync(path.join(root, 'out'), { recursive: true }); fs.writeFileSync(path.join(root, 'out/r.md'), 'x\n');
  afterTool(ctx, 'write_file', { path: 'out/r.md', content: 'x' }, WROTE('out/r.md'));
  assert.equal(ctx.state.tasks[0].done, true);
});

// review (MEDIUM): a read file is an input only when the step also has a read word; reading alone never ticks a step that asks for a file to be written
test('"Log the result in CHANGELOG.md", "Export the totals to out/data.csv", "Report the failures in out/r.md": reading the file does not tick them', (t) => {
  for (const [step, file] of [['Log the result in CHANGELOG.md', 'CHANGELOG.md'], ['Export the totals to out/data.csv', 'out/data.csv'], ['Report the failures in out/r.md', 'out/r.md']]) {
    const root = folder(t, [file]);
    const ctx = mk(root, `${step}.`, step);
    afterTool(ctx, 'read_file', { path: file }, '1: # x');
    assert.equal(ctx.state.tasks[0].done, false, step);
  }
});

const made = (ctx, texts) => { ctx.state.tasks = texts.map((x) => ({ text: x, done: false, state: 'doing' })); (ctx.state.b ??= { tools: 0, written: [], readFiles: [], ran: 0, shots: 0, doingAt: {}, wroteAt: {}, refused: {}, forced: false, nudged: false }).bunnyMade = new Set(texts.map((x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())); };
const stepsNotDone = (ctx) => gaps(ctx).filter((g) => /step not done/.test(g));
test('steps Bunny made from the request about how a written DOCUMENT reads are never ticked and, since v0.1.23 A3, never called "not done"', (t) => {
  const root = folder(t, ['board.md', 'log.md']);
  const ctx = mk(root, 'Put the open items at the very top and update the same file.', 'x'); made(ctx, ['put the open items at the very top', 'Update the same file']);
  afterTool(ctx, 'read_file', { path: 'board.md' }, '1: x');
  assert.equal(stepsNotDone(ctx).length, 0, 'v0.1.23 A3: never called not done');
  afterTool(ctx, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (11 lines)');
  assert.deepEqual(stepsNotDone(ctx), [], JSON.stringify(gaps(ctx)));
});
test('the rule is narrow: the model\'s own step, a step naming the log, a code step, a step about a function, and a code file written are never ticked, and never called "not done" either', (t) => {
  const root = folder(t, ['board.md', 'log.md']);
  const own = mk(root, 'Update the same file.', 'Update the same file'); afterTool(own, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (11 lines)');
  assert.equal(stepsNotDone(own).length, 0, 'v0.1.23 A3: never called not done');
  for (const step of ['Add a line to the log', 'Update the log', 'Update the readme', 'Change the function to validate input', 'Change the handler to check the token']) {
    const c = mk(root, `${step}.`, 'x'); made(c, [step]); afterTool(c, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (11 lines)');
    assert.equal(stepsNotDone(c).length, 0, step);
  }
  const code = mk(root, 'Update the same file.', 'x'); made(code, ['Update the same file']); afterTool(code, 'write_file', { path: 'src/app.js', content: 'x' }, 'Wrote src/app.js (3 lines)');
  assert.equal(stepsNotDone(code).length, 0, 'v0.1.23 A3: never called not done');
  const doc = mk(root, 'Update the same file.', 'x'); made(doc, ['Update the same file']); afterTool(doc, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (3 lines)'); afterTool(doc, 'write_file', { path: 'src/app.js', content: 'x' }, 'Wrote src/app.js (3 lines)');
  assert.equal(stepsNotDone(doc).length, 0, 'v0.1.23 A3: never called not done');
  const v = mk(root, 'Bump the version to 2.0.0.', 'Bump the version to 2.0.0'); afterTool(v, 'write_file', { path: 'notes.md', content: 'x' }, 'Wrote notes.md (1 lines)');
  assert.equal(stepsNotDone(v).length, 0, 'v0.1.23 A3: never called not done');
});
test('taskUpdate records the steps Bunny adds from the request (and only those) as made by Bunny', async (t) => {
  const { taskUpdate } = await import('../src/server/harness/checklist.js');
  const root = folder(t, ['board.md']);
  const ctx = mk(root, 'Read board.md. Put the open items at the very top. Update the same file.', 'x'); ctx.state.tasks = [];
  const r = taskUpdate(ctx, { tasks: [{ text: 'Read board.md', state: 'doing' }] });
  const added = r.args.tasks.slice(1).map((x) => x.text); assert.ok(added.length >= 1, JSON.stringify(r.args.tasks));
  for (const a of added) assert.ok(ctx.state.b.bunnyMade.has(a.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()), a);
  assert.ok(!ctx.state.b.bunnyMade.has('read board md'), "the model's own step is not marked");
});
