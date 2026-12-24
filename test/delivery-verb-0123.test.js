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

test('"Report in out/r.md" and nothing was written: "not done" stays', (t) => {
  const root = folder(t, ['out/seed.md']);
  const ctx = mk(root, 'Report in out/r.md.', 'Report in out/r.md');
  afterTool(ctx, 'read_file', { path: 'out/seed.md' }, '1: x');
  assert.equal(notDone(ctx).length, 1);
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

test('pilot read: steps copied from the request sentences ("put ... at the very top", "Update the same file", "Change of plan, ...") are never "not done" once a file was written in this reply; a version bump still is', (t) => {
  const root = folder(t, ['board.md', 'log.md']);
  const ctx = mk(root, 'Change of plan, I only want to hand this to the builders and QA. Put the things that need my approval at the very top and put the sprint end date in the first lines. Update the same file.', 'put the things that need my approval at the very top');
  ctx.state.tasks = ['Change of plan, I only want to hand this to the builders and', 'put the things that need my approval at the very top', 'put the sprint end date in the first lines', 'Update the same file'].map((x) => ({ text: x, done: false, state: 'doing' }));
  afterTool(ctx, 'read_file', { path: 'board.md' }, '1: x');
  assert.ok(gaps(ctx).some((g) => /step not done: "put the things/.test(g)), 'nothing written yet: still not done');
  afterTool(ctx, 'write_file', { path: 'out/brief.md', content: 'x' }, 'Wrote out/brief.md (11 lines)');
  assert.deepEqual(gaps(ctx).filter((g) => /step not done/.test(g)), [], JSON.stringify(gaps(ctx)));
  const v = mk(root, 'Bump the version to 2.0.0.', 'Bump the version to 2.0.0'); afterTool(v, 'write_file', { path: 'notes.md', content: 'x' }, 'Wrote notes.md (1 lines)');
  assert.equal(gaps(v).filter((g) => /step not done/.test(g)).length, 1);
});
