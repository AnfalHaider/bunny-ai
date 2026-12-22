/**
 * v0.1.21 L1 review (Tech Lead): six over-reaching rules narrowed. Each test failed first.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildChecklist, taskUpdate, tickFromEvidence, gaps, finishCheck, asksNoTools } from '../src/server/harness/checklist.js';
import { afterTool } from '../src/server/harness/afterTool.js';
import { askGate, answered } from '../src/server/harness/askGate.js';
import { checkArgs } from '../src/server/harness/toolArgs.js';
import { stripPlanJson } from '../src/server/chat.js';

function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-l1r-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const mk = (root, typed, extra = {}) => ({ chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'smart', root, typed: [].concat(typed), state: { checklist: [], tasks: [], asked: [], sources: [], limits: {}, approvals: [] }, ...extra });
const steps = (...texts) => texts.map((text, i) => ({ text, done: false, state: i === 0 ? 'doing' : 'todo' }));
const write = (root, rel, text = 'x') => { const full = path.join(root, rel); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text); };
const NODE_OK = 'ℹ tests 4\nℹ pass 4\nℹ fail 0';
const NODE_FAIL = 'ℹ tests 4\nℹ pass 3\nℹ fail 1\n[exit code 1]';
const done = (ctx) => ctx.state.tasks.map((s) => s.done);

// ---- 1. evidence ----
test('1: one failed ls ticks nothing: not "run the tests", not "add a test", not "fix the failing test"', (t) => {
  const ctx = mk(folder(t), 'x');
  ctx.state.tasks = steps('Run the tests', 'Add a test for the new setting', 'Fix the failing test');
  afterTool(ctx, 'run_command', { command: 'ls' }, 'ls: cannot access\n[exit code 2]');
  assert.deepEqual(done(ctx), [false, false, false]);
});

test('1: a runner that really ran and reported failures ticks "run the tests" only; not fix, not make them pass', (t) => {
  const ctx = mk(folder(t), 'x');
  ctx.state.tasks = steps('Run the tests', 'Fix the failing test', 'Make the tests pass', 'Add a test for the setting');
  afterTool(ctx, 'run_command', { command: 'node --test' }, NODE_FAIL);
  assert.deepEqual(done(ctx), [true, false, false, false]);
});

test('1: a test run is judged by its output, never the exit code alone', (t) => {
  for (const out of ['npm error Missing script: "test"\n[exit code 1]', 'Error: Cannot find module ./x\n[exit code 1]', 'added 3 packages in 2s', '[could not start: spawn nope ENOENT]']) {
    const ctx = mk(folder(t), 'x');
    ctx.state.tasks = steps('Run the tests');
    afterTool(ctx, 'run_command', { command: out.includes('install') ? 'npm install' : 'npm test' }, out);
    assert.deepEqual(done(ctx), [false], out);
  }
  for (const out of ['12 passing (30ms)', '3 passed in 0.2s', 'Tests: 5 passed, 5 total', '1 failing']) {
    const ctx = mk(folder(t), 'x');
    ctx.state.tasks = steps('Run the tests');
    afterTool(ctx, 'run_command', { command: 'npm test' }, out);
    assert.deepEqual(done(ctx), [true], out);
  }
  const ctx = mk(folder(t), 'x');
  ctx.state.tasks = steps('Run the tests');
  afterTool(ctx, 'run_command', { command: 'echo 5 passed' }, '5 passed');
  assert.deepEqual(done(ctx), [false], 'echo is not a test runner');
});

test('1: "run the tests again" needs a test run after the last write to a file', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'x');
  ctx.state.tasks = steps('Run the tests', 'Fix src/a.js', 'Run the tests again');
  afterTool(ctx, 'run_command', { command: 'npm test' }, NODE_FAIL);
  afterTool(ctx, 'run_command', { command: 'npm test' }, NODE_FAIL);
  assert.equal(ctx.state.tasks[2].done, false, 'two runs with no write between are not "again"');
  write(root, 'src/a.js', 'fixed');
  afterTool(ctx, 'write_file', { path: 'src/a.js' }, 'Wrote');
  afterTool(ctx, 'run_command', { command: 'npm test' }, NODE_OK);
  assert.equal(ctx.state.tasks[2].done, true);
});

test('1: a run step that is not about tests ticks only from a command that matches it', (t) => {
  const ctx = mk(folder(t), 'x');
  ctx.state.tasks = steps('Run the build', 'Run the migration script');
  afterTool(ctx, 'run_command', { command: 'ls' }, 'a b');
  assert.deepEqual(done(ctx), [false, false]);
  afterTool(ctx, 'run_command', { command: 'npm run build' }, 'built');
  assert.deepEqual(done(ctx), [true, false]);
});

test('1: "write X that/with ..." is not ticked by the file existing, never reported "not done", and nudged once naming the part to check', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Write out/brief.md that gives every open task one owner and one status.');
  ctx.state.checklist = buildChecklist(ctx);
  ctx.state.tasks = steps('Write out/brief.md that gives every open task one owner and one status');
  write(root, 'out/brief.md', 'TODO');
  afterTool(ctx, 'write_file', { path: 'out/brief.md' }, 'Wrote');
  assert.deepEqual(done(ctx), [false], 'not ticked');
  assert.ok(!gaps(ctx).some((g) => /not done/.test(g)), `never "not done": ${gaps(ctx)}`);
  const first = finishCheck(ctx);
  assert.match(first.nudge, /out\/brief\.md is written; check it gives every open task one owner and one status, then finish/);
  assert.equal(first.note, undefined);
  const second = finishCheck(ctx);
  assert.equal(second.nudge, undefined, 'one nudge per step');
  assert.doesNotMatch(String(second.note ?? ''), /not done|brief/);
});

test('1: that nudge needs the file to exist; missing, the end check still says so; none in Plan mode or when no tools were asked for', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Write out/brief.md that gives every open task one owner.');
  ctx.state.checklist = buildChecklist(ctx);
  ctx.state.tasks = steps('Write out/brief.md that gives every open task one owner');
  assert.match(JSON.stringify(gaps(ctx)), /brief\.md/);
  const plan = mk(root, 'Write out/brief.md that gives every open task one owner.', { permissionMode: 'plan' });
  plan.state.checklist = buildChecklist(plan); plan.state.tasks = steps('Write out/brief.md that gives every open task one owner');
  write(root, 'out/brief.md', 'TODO'); afterTool(plan, 'write_file', { path: 'out/brief.md' }, 'Wrote');
  assert.equal(finishCheck(plan).nudge, undefined);
});

test('1: a plain "write a short spec in out/spec.md" still ticks from the file on disk', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'x');
  ctx.state.tasks = steps('Write a short spec in out/spec.md');
  write(root, 'out/spec.md', '# spec');
  afterTool(ctx, 'write_file', { path: 'out/spec.md' }, 'Wrote');
  assert.deepEqual(done(ctx), [true]);
});

// ---- 2. rules file ----
const def = { function: { name: 'write_file', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } } };
test('2: a file named like guidelines or instructions is never refused; a note follows only when the person wants rules Bunny should follow, and never for out/ or a subfolder', (t) => {
  const root = folder(t);
  for (const typed of ['Write our brand guidelines.', 'Write the oven instructions for the kitchen.', 'Write the house rules for the flat.', 'Write coding conventions for new hires.']) {
    const ctx = mk(root, typed);
    for (const p of ['guidelines.md', 'instructions.txt', 'rules.md', 'conventions.md']) {
      assert.ok(checkArgs('write_file', { path: p, content: 'x' }, def, ctx).args, `${typed} / ${p}`);
      assert.equal(afterTool(ctx, 'write_file', { path: p }, 'Wrote'), undefined, `no note: ${typed}`);
    }
  }
  const ctx = mk(root, 'Put the rules you must follow in this folder into a rules file.');
  assert.ok(checkArgs('write_file', { path: 'rules.txt', content: 'x' }, def, ctx).args, 'never refused');
  assert.match(afterTool(ctx, 'write_file', { path: 'rules.txt' }, 'Wrote'), /AGENTS\.md/);
  assert.equal(afterTool(ctx, 'write_file', { path: 'out/rules.txt' }, 'Wrote'), undefined);
  assert.equal(afterTool(ctx, 'write_file', { path: 'docs/rules.txt' }, 'Wrote'), undefined);
});

// ---- 3. findPrev ----
test('3: a different step is not taken for the shown one because it sits in the same place; a done claim for it is not accepted', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'x');
  ctx.state.tasks = steps('Read src/parser.js', 'Add a test');
  for (const text of ['Fix src/parser.js so every test passes', 'parser.js']) {
    const r = taskUpdate(ctx, { tasks: [{ text, state: 'done' }, { text: 'Add a test', state: 'todo' }] });
    assert.match(r.error ?? '', /removed, reworded or reopened/, text);
  }
});

test('3: a reworded step still matches by prefix or by Jaccard 0.6, and a done claim there must pass the evidence rule against OUR text', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'x');
  ctx.state.tasks = steps('Read src/parser.js and notes.md', 'Add a test');
  const r = taskUpdate(ctx, { tasks: [{ text: 'Read src/parser.js', state: 'done' }, { text: 'Add a test', state: 'todo' }] });
  assert.equal(r.error, undefined);
  assert.equal(r.args.tasks[0].text, 'Read src/parser.js and notes.md', 'our wording kept');
  assert.equal(r.args.tasks[0].done, false, 'nothing was read: the claim does not stand');
});

// ---- 4. no tools ----
test('4: only an instruction aimed at Bunny for this message turns tools off', () => {
  for (const yes of ['Do not use any tools. Just answer.', "Don't use tools for this.", 'Answer without tools.', 'Please do not use any tools, just explain what a repo is.', 'Explain what a repo is, no tools.']) assert.equal(asksNoTools(yes), true, yes);
  for (const no of ['Write a guide on how the app works without any tools installed.', 'Draft a charity ad for kids who have no tools at home.', 'Review the doc that says never use tools in the lab.', 'Use the tools to read notes.md.']) assert.equal(asksNoTools(no), false, no);
});

// ---- 5. plan JSON ----
test('5: only the exact update_tasks shape is cut; never in a code fence, never when JSON was asked for', () => {
  const plan = '[{"text":"Read a","state":"doing"},{"text":"Write b","state":"todo"}]';
  assert.equal(stripPlanJson(`Plan: ${plan} Going.`), 'Plan:  Going.');
  assert.equal(stripPlanJson(`Here:\n\`\`\`json\n${plan}\n\`\`\`\nDone.`), `Here:\n\`\`\`json\n${plan}\n\`\`\`\nDone.`);
  assert.equal(stripPlanJson(`Plan: ${plan}`, { jsonAsked: true }), `Plan: ${plan}`);
  const other = '[{"text":"Milk","state":"bought","price":3}]';
  assert.equal(stripPlanJson(other), other, 'extra keys: not a plan');
  const stateless = '[{"text":"a"},{"text":"b"}]';
  assert.equal(stripPlanJson(stateless), stateless, 'text alone is a list of items, not a plan');
});

// ---- 6. unsure ----
test('6: only a short answer that is unsure as a whole counts as "not sure"', (t) => {
  const ctx = mk(folder(t), 'x');
  answered(ctx, { question: 'Which screens should the onboarding flow have first?' }, { text: 'Skip the onboarding screens, start with the list' });
  assert.doesNotMatch(askGate(ctx, { question: 'Which onboarding screens should come first in the flow?' })?.error ?? '', /not sure/, 'a real answer is not "unsure"');
  const ctx2 = mk(folder(t), 'x');
  answered(ctx2, { question: 'Which screens should the onboarding flow have first?' }, { text: "I'm not sure yet" });
  assert.match(askGate(ctx2, { question: 'Which onboarding screens should come first in the flow?' })?.error ?? '', /not sure/);
  const ctx3 = mk(folder(t), 'x');
  answered(ctx3, { question: 'Which screens should the onboarding flow have first?' }, { text: 'skip' });
  assert.match(askGate(ctx3, { question: 'Which onboarding screens should come first in the flow?' })?.error ?? '', /not sure|skipped/);
});
