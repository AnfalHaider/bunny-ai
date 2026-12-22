/**
 * v0.1.21 piece L1 (the harness, from five live runs on a small model): the checklist ticks from Bunny's own evidence, a step the model shortened is still the same step,
 * "do not use any tools" means no tools and no open steps, a second identical read says so, a question the person was unsure of is not asked again, whole clauses stay whole,
 * and "a rules file" goes to AGENTS.md. General rules only; nothing here recognises a test.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { extractChecklist, buildChecklist, taskUpdate, tickFromEvidence, gaps, finishCheck } from '../src/server/harness/checklist.js';
import { afterTool } from '../src/server/harness/afterTool.js';
import { askGate, answered, forgetAnswers } from '../src/server/harness/askGate.js';
import { checkArgs } from '../src/server/harness/toolArgs.js';

function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-l1-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
const mk = (root, typed, extra = {}) => ({ chatId: `chat-${Math.random()}`, workMode: 'code', permissionMode: 'smart', root, typed: [].concat(typed), state: { checklist: [], tasks: [], asked: [], sources: [], limits: null, approvals: {} }, ...extra });
const steps = (...texts) => texts.map((text, i) => ({ text, done: false, state: i === 0 ? 'doing' : 'todo' }));
const write = (root, rel, text = 'x') => { const full = path.join(root, rel); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text); };

test('1: a step is ticked from evidence: the file it names was written and is on disk; the check then has nothing to say', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Read notes.md and write a short spec in out/spec.md.');
  ctx.state.checklist = buildChecklist(ctx);
  ctx.state.tasks = steps('Read notes.md', 'Write a short spec in out/spec.md', 'Tell me what is left');
  write(root, 'notes.md'); write(root, 'out/spec.md', '# spec');
  afterTool(ctx, 'read_file', { path: 'notes.md' }, 'notes text');
  afterTool(ctx, 'write_file', { path: 'out/spec.md', content: '# spec' }, 'Wrote out/spec.md');
  assert.deepEqual(ctx.state.tasks.map((s) => s.done), [true, true, false]);
  assert.equal(ctx.state.tasksTicked, true, 'the caller is told the list changed');
  assert.ok(!gaps(ctx).some((g) => /spec\.md|Read notes|short spec/.test(g)), `no false gap: ${gaps(ctx)}`);
  assert.doesNotMatch(String(finishCheck(ctx).note ?? ''), /spec\.md/);
});

test('1: evidence needs the work: a file that was not written by a tool, or a command that never ran, ticks nothing', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Fix it.');
  ctx.state.tasks = steps('Write out/a.md', 'Run the tests', 'Save a note');
  write(root, 'out/a.md', 'was already there');
  afterTool(ctx, 'list_files', {}, 'out/a.md');
  assert.equal(tickFromEvidence(ctx), false);
  afterTool(ctx, 'run_command', { command: 'npm test' }, 'ok');
  afterTool(ctx, 'remember', { text: 'x' }, 'Saved');
  assert.deepEqual(ctx.state.tasks.map((s) => s.done), [false, true, true]);
});

test('1: a step is not ticked twice over: "run the tests again" needs a second run', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'x');
  ctx.state.tasks = steps('Run the tests', 'Fix src/a.js', 'Run the tests again');
  afterTool(ctx, 'run_command', { command: 'npm test' }, 'fail');
  assert.deepEqual(ctx.state.tasks.map((s) => s.done), [true, false, false]);
  afterTool(ctx, 'run_command', { command: 'npm test' }, 'ok');
  assert.equal(ctx.state.tasks[2].done, true);
});

test('2: a step the model shortened or reworded is still the same step: our wording stays and the update is accepted', () => {
  const ctx = mk('/x', 'Set up this repo for me: put the rules from rules-source.md into the rules file.');
  ctx.state.tasks = steps('Set up this repo for me: put the rules from rules-source.md into AGENTS.md', 'Run the tests');
  const r = taskUpdate(ctx, { tasks: [{ text: 'Set up this repo for me', state: 'doing' }, { text: 'Run the tests', state: 'todo' }] });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.args.tasks[0].text, 'Set up this repo for me: put the rules from rules-source.md into AGENTS.md', 'our wording is kept');
  const r2 = taskUpdate(ctx, { tasks: [{ text: 'put the rules from rules-source.md into AGENTS.md', state: 'doing' }, { text: 'run tests', state: 'todo' }] });
  assert.equal(r2.error, undefined, r2.error);
  const r3 = taskUpdate(ctx, { tasks: [{ text: 'Totally different thing', state: 'doing' }] });
  assert.match(r3.error, /removed, reworded or reopened/, 'a step that is really gone is still refused');
});

test('2: a step Bunny ticked from evidence stays done when the model sends the list without ticking it', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'x');
  ctx.state.tasks = steps('Write out/a.md', 'Say what is left');
  write(root, 'out/a.md');
  afterTool(ctx, 'write_file', { path: 'out/a.md' }, 'Wrote out/a.md');
  const r = taskUpdate(ctx, { tasks: [{ text: 'Write out/a.md', state: 'doing' }, { text: 'Say what is left', state: 'todo' }] });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.args.tasks[0].done, true);
});

test('3: "do not use any tools" is noticed: the reply gets no tools, no open steps, no checklist', () => {
  for (const text of ['Do not use any tools. Just answer: what is in the repo?', "Don't use tools for this, answer from what you know.", 'Answer without tools.']) {
    const ctx = mk('/x', text);
    assert.deepEqual(buildChecklist(ctx), []);
    assert.equal(ctx.state.noTools, true, text);
  }
  const ctx = mk('/x', 'Use the tools to read notes.md.');
  buildChecklist(ctx);
  assert.notEqual(ctx.state.noTools, true);
});

test('4: the second identical read says nothing changed and what comes next', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'x');
  ctx.state.tasks = steps('Read notes.md', 'Write out/a.md');
  assert.equal(afterTool(ctx, 'read_file', { path: 'notes.md' }, 'same text'), undefined, 'the first read adds nothing');
  const note = afterTool(ctx, 'read_file', { path: 'notes.md' }, 'same text');
  assert.match(note, /unchanged since you read it/i);
  assert.match(note, /Write out\/a\.md/, 'the next open step is named');
  assert.equal(afterTool(ctx, 'read_file', { path: 'notes.md' }, 'changed text'), undefined, 'a changed file is a new read');
});

test('6: a question the person was unsure of is not asked again in new words; they are told to move on', () => {
  const ctx = mk(undefined, 'x');
  forgetAnswers(ctx.chatId);
  assert.equal(askGate(ctx, { question: 'Which database should the notes app use for storing the notes?' }), null);
  answered(ctx, { question: 'Which database should the notes app use for storing the notes?' }, { choices: ['Not sure yet'], text: '' });
  const again = askGate(ctx, { question: 'What database would you like for storing notes in the app?' });
  assert.match(again.error, /not sure/i);
  assert.match(again.error, /another topic|decide/i);
  assert.equal(askGate(ctx, { question: 'What colour should the buttons be?' }), null, 'a different topic is fine');
});

test('7: a clause that carries its own action stays whole instead of falling apart into a verb', () => {
  const items = extractChecklist(["Anything that needs the owner's approval, list separately and do not act on. Write a short spec in out/spec.md."]);
  const texts = items.map((i) => i.text);
  assert.ok(texts.some((x) => /needs the owner's approval, list separately/.test(x)), `whole clause kept: ${texts}`);
  assert.ok(!texts.includes('list separately'), 'no fragment');
  assert.ok(texts.some((x) => /short spec/.test(x)));
});

test('8: "a rules file" goes to AGENTS.md (the existing one when there is one), unless the person named another file', (t) => {
  const root = folder(t);
  const ctx = mk(root, 'Put the rules from rules-source.md into a rules file.');
  const def = { function: { name: 'write_file', parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } } };
  const refused = checkArgs('write_file', { path: 'rules.txt', content: 'x' }, def, ctx);
  assert.match(refused.error, /AGENTS\.md/);
  assert.deepEqual(checkArgs('write_file', { path: 'AGENTS.md', content: 'x' }, def, ctx).args, { path: 'AGENTS.md', content: 'x' });
  const named = mk(root, 'Put the rules into team-rules.txt.');
  assert.ok(checkArgs('write_file', { path: 'team-rules.txt', content: 'x' }, def, named).args, 'a file the person named is theirs');
  write(root, 'AGENTS.md', 'old');
  assert.match(checkArgs('write_file', { path: 'rules.md', content: 'x' }, def, ctx).error, /edit the existing AGENTS\.md/i);
});

// ---- item 5 ----
import { createServer } from 'node:http';
import { stripPlanJson, streamChat } from '../src/server/chat.js';
import { dropRepeatedParagraphs } from '../src/server/repeatedText.js';

test('5: a plan written as JSON text is cut out of what is shown; other JSON and code stay', () => {
  assert.equal(stripPlanJson('Here is the plan: [{"text":"Read a","state":"doing"},{"text":"Write b","state":"todo"}] Going on.'), 'Here is the plan:  Going on.');
  const keep = 'The list is [1, 2, 3] and {"a": 1} and [{"name": "x", "value": 2}].';
  assert.equal(stripPlanJson(keep), keep);
  assert.equal(stripPlanJson('Done.\n\n[{"text":"a with ] bracket","done":true}]\n\nBye.'), 'Done.\n\nBye.');
});

test('5: a plan JSON streamed in small pieces is never shown, and the text around it is', async (t) => {
  const pieces = ['Plan: [', '{"te', 'xt":"Read a","sta', 'te":"doing"}]', ' then I work.'];
  const server = createServer((req, res) => {
    req.on('data', () => {});
    req.on('end', () => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(pieces.map((c) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`).join('') + 'data: [DONE]\n\n'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const tools = [{ type: 'function', function: { name: 'update_tasks', description: 'plan', parameters: { type: 'object', properties: {} } } }];
  let shown = '';
  for await (const d of streamChat({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: 'm', messages: [{ role: 'user', content: 'go' }], tools, runTool: async () => 'ok' })) shown += d;
  assert.doesNotMatch(shown, /"text"|"state"|\[\{/);
  assert.match(shown, /^Plan:/);
  assert.match(shown, /then I work\.$/);
});

test('5: a Changed/Checked/Left summary written two or three times in one reply is shown once, the last', () => {
  const one = 'Changed: out/spec.md.\n\nChecked: read it back.\n\nLeft: nothing.';
  const text = `Started.\n\n${one}\n\nOne more thing to check.\n\nChanged: out/spec.md and notes.md.\n\nChecked: read both back.\n\nLeft: the index.`;
  const out = dropRepeatedParagraphs(text);
  assert.equal((out.match(/Changed:/g) ?? []).length, 1);
  assert.match(out, /Changed: out\/spec\.md and notes\.md\./);
  assert.match(out, /Left: the index\./);
  assert.match(out, /Started\./);
  assert.match(out, /One more thing to check\./);
  assert.equal(dropRepeatedParagraphs(one), one, 'one summary is left alone');
});
