/** A message typed while a reply runs waits and is sent when the reply ends; after a Stop or a failure it goes back to the box. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWaitLine } from '../src/ui/wait-line.js';

function world() {
  const w = { busy: true, chat: 'a', failed: false, box: '', files: [], sent: [], shown: null };
  w.line = createWaitLine({
    busy: () => w.busy, chat: () => w.chat, failed: () => w.failed,
    send: (text, files) => w.sent.push([text, files]),
    putBack: (text, files) => { w.box = w.box ? `${text}\n${w.box}` : text; w.files.push(...files); },
    show: (held) => { w.shown = held?.text ?? null; },
  });
  return w;
}

test('it waits while the reply runs, then goes once; a second one joins it', () => {
  const w = world();
  w.line.add('first', []); w.line.add('and this', ['f']);
  assert.equal(w.shown, 'first\nand this');
  w.line.ended();
  assert.deepEqual(w.sent, []);
  w.busy = false; w.line.ended(); w.line.ended();
  assert.deepEqual(w.sent, [['first\nand this', ['f']]]);
  assert.equal(w.shown, null);
});

test('after a failure or a Stop it goes back to the box, above what was typed since, and nothing is sent', () => {
  const w = world();
  w.line.add('held', ['f']); w.box = 'draft';
  w.busy = false; w.failed = true; w.line.ended();
  assert.deepEqual([w.sent, w.box, w.files, w.shown], [[], 'held\ndraft', ['f'], null]);
  w.line.add('again', []); w.line.takeBack();
  assert.equal(w.box, 'again\nheld\ndraft');
});

test('it is never sent into another chat; a chat made by the first message takes it', () => {
  const w = world();
  w.chat = null; w.line.add('next', []);
  w.chat = 'made'; w.line.bind('made'); w.busy = false; w.line.ended();
  assert.equal(w.sent.length, 1);
  w.busy = true; w.line.add('mine', []);
  w.chat = 'other'; w.busy = false; w.line.ended();
  assert.equal(w.sent.length, 1);
});

test('switch chat while it waits, then the reply ends: nothing goes into the other chat', () => {
  const w = world();
  w.line.add('for a', []);
  assert.equal(w.line.leave().chat, 'a');
  w.chat = 'b'; w.busy = false; w.line.ended();
  assert.deepEqual([w.sent, w.shown], [[], null]);
});

test('a message typed in another chat is never joined to one that waited elsewhere', () => {
  const w = world();
  w.line.add('for a', ['x']); w.chat = 'b'; w.line.add('for b', []);
  assert.deepEqual([w.line.held().text, w.line.held().files, w.line.held().chat], ['for b', [], 'b']);
});

test('deleted chat or a new chat with no id: dropped, never sent elsewhere', () => {
  const w = world();
  w.chat = null; w.line.add('unmade', []);
  w.chat = 'other'; w.busy = false; w.line.ended();
  assert.deepEqual(w.sent, []);
  w.line.leave();
  assert.equal(w.line.held(), null);
  w.line.bind('late');
  assert.equal(w.line.held(), null);
});

test('every change of chat goes through the one place, and a private chat is its own (source guard)', () => {
  const src = readFileSync(new URL('../src/ui/chat.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const body = (name) => src.slice(src.indexOf(name), src.indexOf('\n}\n', src.indexOf(name)));
  assert.match(body('async function openSession('), /leaveWaitLine\(\);\n  state\.sessionId = id;/);
  assert.match(body('function startNewChat('), /leaveWaitLine\(\);/);
  assert.equal([...src.matchAll(/state\.sessionId = /g)].length, 3, 'a new way of changing chat must call leaveWaitLine or bind');
  assert.match(src, /state\.incognito \? 'private'/);
  assert.match(body('function leaveWaitLine('), /was\.chat === 'private'\) return;/);
});
