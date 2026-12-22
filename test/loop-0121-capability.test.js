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
