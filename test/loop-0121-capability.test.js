/**
 * v0.1.21 L4 (measured in the lab: asked to look at three chat screenshots in the work folder, the model asked for computer use, was refused,
 * then told the person the pictures "cannot be read" and asked them to type them out. It never tried read_file.)
 * General rules: a tool Bunny already has gets named instead of a card; a refusal says what can still be done; "cannot be read" and "please type it out"
 * are checked against what was tried; the descriptions say what each tool is for; a words-only picture read says so.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { finishCheck } from '../src/server/harness/checklist.js';
import { alreadyHave, stillCan, unreadClaim, picturesWordsResult } from '../src/server/capabilityHelp.js';
import { askGate } from '../src/server/harness/askGate.js';
import { afterTool } from '../src/server/harness/afterTool.js';
import { CAPABILITIES } from '../src/server/agentTools.js';
import { workspaceToolDefinitions } from '../src/server/workspace.js';

function folder(t, files = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bunny-l4-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), 'x'); }
  return root;
}
const OFFERED = ['read_file', 'list_files', 'search_files', 'read_url', 'run_command'];

test('1: computer use asked for to look at pictures in the folder is answered with the tool and the paths, no card', (t) => {
  const root = folder(t, ['chat-1.png', 'chat-2.png', 'chat-3.png']);
  const r = alreadyHave({ capability: 'computer_use', reason: 'I need to look at the three chat screenshots', typed: ['Look at the three chat screenshots in the work folder and write a timeline.'], root, offered: OFFERED });
  assert.match(r, /read_file/);
  assert.match(r, /chat-1\.png/);
  assert.match(r, /pictures/i);
});

test('1: a named document or page is also covered; an app on screen, or a missing tool, is not', (t) => {
  const root = folder(t, ['plan.pdf']);
  assert.match(alreadyHave({ capability: 'custom_tools', reason: 'read plan.pdf', typed: ['Summarise plan.pdf'], root, offered: OFFERED }), /read_file[^]*plan\.pdf/);
  assert.match(alreadyHave({ capability: 'computer_use', reason: 'see https://example.com/a', typed: ['What does https://example.com/a say?'], root, offered: OFFERED }), /read_url[^]*https:\/\/example\.com\/a/);
  assert.equal(alreadyHave({ capability: 'computer_use', reason: 'click the Save button in Notepad', typed: ['Open Notepad and click Save'], root, offered: OFFERED }), null);
  assert.equal(alreadyHave({ capability: 'computer_use', reason: 'read plan.pdf', typed: ['read plan.pdf'], root, offered: ['list_files'] }), null, 'read_file is not on');
  assert.equal(alreadyHave({ capability: 'code_mode', reason: 'read plan.pdf', typed: ['read plan.pdf'], root, offered: OFFERED }), null, 'only the capabilities that can be replaced');
  assert.equal(alreadyHave({ capability: 'computer_use', reason: 'read missing.png', typed: ['read missing.png'], root, offered: OFFERED }), null, 'a file that is not there');
});

test('2: a refusal names what can still be done, from the tools really on', () => {
  const text = stillCan(['read_file', 'list_files', 'read_url', 'run_command', 'update_tasks']);
  assert.match(text, /read_file/);
  assert.match(text, /read_url/);
  assert.doesNotMatch(text, /write_file|search_pc|update_tasks/);
  assert.equal(stillCan(['update_tasks']), '');
});

test('3: a reply that says a file cannot be read, with read_file never tried on it, gets one nudge naming the file', (t) => {
  const root = folder(t, ['chat-1.png', 'chat-2.png']);
  const reply = 'The pictures cannot be read without computer_use. Please type out chat-1.png for me.';
  const n = unreadClaim({ text: reply, typed: ['Look at the chat screenshots in the folder'], root, tried: [] });
  assert.match(n, /chat-1\.png/);
  assert.match(n, /read_file/);
  assert.equal(unreadClaim({ text: reply, typed: ['x'], root, tried: ['chat-1.png'] }), null, 'tried');
  assert.equal(unreadClaim({ text: 'Here is the timeline.', typed: ['x'], root, tried: [] }), null, 'no claim');
  assert.equal(unreadClaim({ text: 'I cannot read minds.', typed: ['x'], root, tried: [] }), null, 'no file in play');
});

test('3: a question asking the person to type out a file in the folder is refused until read_file was tried on it', (t) => {
  const root = folder(t, ['chat-1.png']);
  const ctx = { chatId: 'c-l4', root, typed: ['look at the screenshots'], state: { b: { readFiles: [], tried: [] } } };
  const r = askGate(ctx, { question: 'Can you type out what chat-1.png says?' });
  assert.match(r.error, /read_file/);
  assert.match(r.error, /chat-1\.png/);
  afterTool({ ...ctx, state: ctx.state }, 'read_file', { path: 'chat-1.png' }, 'Picture: chat-1.png\nThe words in the picture:\nhello');
  assert.equal(askGate(ctx, { question: 'Can you type out what chat-1.png says?' }), null);
  assert.equal(askGate({ ...ctx, state: { b: { readFiles: [], tried: [] } } }, { question: 'Which colour should the header be?' }), null, 'other questions untouched');
});

test('3: read_file tried and refused still counts as tried', (t) => {
  const ctx = { chatId: 'c-l4b', root: folder(t, ['a.png']), typed: ['x'], state: {} };
  afterTool(ctx, 'read_file', { path: 'a.png' }, 'ERROR: this model cannot look at pictures');
  assert.deepEqual(ctx.state.b.tried, ['a.png']);
});

test('4: the descriptions say what each is for', () => {
  assert.match(CAPABILITIES.computer_use, /apps on (?:the )?screen/i);
  assert.match(CAPABILITIES.computer_use, /not for files/i);
  const d = workspaceToolDefinitions().find((x) => x.function.name === 'read_file').function.description;
  assert.match(d, /pictures/i);
  assert.match(d, /words in/i);
});

test('5: a picture read that returns only recognised words says so, so the model cites them as read and not as seen', () => {
  const r = picturesWordsResult('shot.png, 40x30', 'Hello\nWorld', { vision: false });
  assert.match(r, /^Words read from the picture/);
  assert.match(r, /not a description/i);
  assert.match(r, /Hello\nWorld/);
  assert.doesNotMatch(r, /^ERROR/);
  assert.equal(picturesWordsResult('shot.png, 40x30', '', { vision: false }), null, 'no words: the existing message stands');
});

// ---- Tech Lead's L4 corrections ----

test('L4 fix 1: a real need (an action, an app, how something renders) is never withheld', (t) => {
  const root = folder(t, ['chat-1.png', 'notes.txt', 'report.pdf', 'a.png']);
  const cases = [
    ['open chat-1.png in Paint and crop it', 'computer_use'],
    ['take a screenshot of the app and save it here', 'computer_use'],
    ['fill in the settings form, the values are in notes.txt', 'computer_use'],
    ['build a tool that resizes every png', 'custom_tools'],
    ['print report.pdf', 'computer_use'],
    ['see if example.com looks right in Edge', 'computer_use'],
  ];
  for (const [need, capability] of cases) assert.equal(alreadyHave({ capability, reason: need, typed: [need], root, offered: OFFERED }), null, need);
  assert.ok(alreadyHave({ capability: 'computer_use', reason: 'read report.pdf', typed: ['Summarise report.pdf'], root, offered: OFFERED }), 'a pure read is still answered');
});

test('L4 fix 1: at most once per capability per reply: a second request gets the card', (t) => {
  const root = folder(t, ['a.png']);
  const seen = new Set();
  const ask = { capability: 'computer_use', reason: 'look at a.png', typed: ['look at a.png'], root, offered: OFFERED, seen };
  assert.ok(alreadyHave(ask));
  assert.equal(alreadyHave(ask), null);
  assert.ok(alreadyHave({ ...ask, capability: 'custom_tools' }), 'another capability has its own turn');
});

test('L4 fix 2: only a request for a file\'s CONTENT is refused; real decisions about the file are asked', (t) => {
  const root = folder(t, ['chat-1.png', 'report.pdf']);
  const ctx = { chatId: 'c-l4c', root, typed: ['x'], state: { b: { readFiles: [], tried: [] } } };
  for (const q of ['Should I copy chat-1.png into out/?', 'Do you want me to share report.pdf with Dana?', 'Shall I delete chat-1.png afterwards?']) {
    assert.equal(askGate({ ...ctx, state: { b: { readFiles: [], tried: [] } } }, { question: q }), null, q);
  }
  for (const q of ['Can you type out what chat-1.png says?', 'Please paste the text of report.pdf', 'Could you transcribe chat-1.png?', 'Tell me what chat-1.png says', 'Can you describe what is in chat-1.png?']) {
    assert.match(askGate({ ...ctx, state: { b: { readFiles: [], tried: [] } } }, { question: q })?.error ?? '', /read_file/, q);
  }
});

test('L4 fix 3: a words-only picture read keeps its tick, the reply gets one fixed line listing the files once, and a "how it looks" step is not ticked from words', (t) => {
  const root = folder(t, ['chat-1.png', 'chat-2.png']);
  const words = (n) => `Words read from the picture (${n}, 40x30): this is text recognised in it by Bunny, not a description of the picture. Cite these words as read.\nhello`;
  const ctx = { chatId: 'c-l4d', root, workMode: 'code', permissionMode: 'smart', typed: ['Read the chat screenshots and describe the layout'], state: { checklist: [], tasks: [{ text: 'Read chat-1.png', done: false, state: 'doing' }, { text: 'Describe the layout of chat-2.png', done: false, state: 'todo' }], asked: [], sources: [] } };
  afterTool(ctx, 'read_file', { path: 'chat-1.png' }, words('chat-1.png'));
  afterTool(ctx, 'read_file', { path: 'chat-2.png' }, words('chat-2.png'));
  assert.deepEqual(ctx.state.tasks.map((s) => s.done), [true, false], 'read ticks; how it looks does not tick from words');
  const fin = finishCheck(ctx);
  assert.match(fin.note, /Bunny read only the words in chat-1\.png, chat-2\.png; this model cannot see pictures/);
  assert.doesNotMatch(String(finishCheck(ctx).note ?? ''), /read only the words/, 'once');
  const none = { ...ctx, chatId: 'c-l4e', state: { checklist: [], tasks: [], asked: [], sources: [] } };
  assert.doesNotMatch(String(finishCheck(none).note ?? ''), /read only the words/, 'no picture read, no line');
});

// ---- Tech Lead's second round ----
test('L4: "my screen" is about the screen; "look at the screenshots in the folder" is not', (t) => {
  const root = folder(t, ['chat-1.png', 'chat-2.png']);
  const base = { capability: 'computer_use', root, offered: OFFERED };
  assert.equal(alreadyHave({ ...base, reason: 'see what is on my screen', typed: ['compare chat-1.png with what\'s on my screen'] }), null);
  assert.ok(alreadyHave({ ...base, reason: 'read the screenshots', typed: ['look at the screenshots in the folder'] }));
});

test('L4: a question about "report.pdf" asking for its content is caught past the dot', (t) => {
  const root = folder(t, ['report.pdf']);
  const ctx = { chatId: 'c-dot', root, typed: ['x'], state: { b: { readFiles: [], tried: [] } } };
  assert.match(askGate(ctx, { question: 'What does report.pdf say? Please tell me.' })?.error ?? '', /read_file/);
});

test('L4: the words-only line is for a person who asked about pictures, not for a typo fix where the model opened one itself', () => {
  const words = 'Words read from the picture (chat-1.png, 40x30): this is text recognised in it by Bunny, not a description of the picture. Cite these words as read.\nhello';
  const mk = (typed, tasks = [], id = 'c-w') => ({ chatId: id, root: null, workMode: 'code', permissionMode: 'smart', typed, state: { checklist: [], tasks, asked: [], sources: [] } });
  const a = mk(['Fix the typo in notes.txt'], [], 'c-w1');
  afterTool(a, 'read_file', { path: 'chat-1.png' }, words);
  assert.doesNotMatch(String(finishCheck(a, 'Fixed the typo.').note ?? ''), /read only the words/);
  assert.match(String(finishCheck(a, 'I looked at chat-1.png too.').note ?? ''), /read only the words in chat-1\.png/, 'the reply names the picture');
  const b = mk(['What do the screenshots say?'], [], 'c-w2');
  afterTool(b, 'read_file', { path: 'chat-1.png' }, words);
  assert.match(String(finishCheck(b, 'They say hello.').note ?? ''), /read only the words/);
  const c = mk(['Check chat-1.png'], [], 'c-w3');
  afterTool(c, 'read_file', { path: 'chat-1.png' }, words);
  assert.match(String(finishCheck(c, 'ok').note ?? ''), /read only the words/, 'the person named it');
});
