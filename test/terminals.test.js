/**
 * Several terminals a chat: at most 5 open per chat and 20 in all of Bunny, refused before a shell starts.
 * The "shell" here is Node itself waiting on its input, so nothing depends on PowerShell.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { createTerminalStore } from '../src/server/terminal.js';
import { remotePolicy } from '../src/server/remoteAccess.js';
import { startApp, post, json } from './helpers.js';

const shell = process.execPath;
function store(t) {
  const s = createTerminalStore();
  t.after(() => s.stopAll());
  return { s, open: (owner = null) => s.create({ shell, owner }) };
}
const chatWords = /^This chat already has 5 terminals\. Close one to open another\.$/;
const allWords = /^Bunny already has 20 terminals open\. Close one to open another\.$/;

test('a chat has at most 5 open terminals; another chat is not affected, and nothing running is closed', (t) => {
  const { s, open } = store(t);
  const chat = randomUUID();
  const first = Array.from({ length: 5 }, () => open(chat).id);
  assert.throws(() => open(chat), { code: 'terminal.limit', message: chatWords });
  assert.deepEqual(s.list(), first, 'the refused one started nothing and closed nothing');
  open(randomUUID());
  s.kill(first[0]);
  open(chat);
});

test('Bunny has at most 20 open terminals, those without a chat included', (t) => {
  const { s, open } = store(t);
  for (let i = 0; i < 3; i += 1) { const chat = randomUUID(); for (let k = 0; k < 5; k += 1) open(chat); }
  for (let i = 0; i < 5; i += 1) open(null); // no per-chat limit without a chat
  assert.throws(() => open(null), { code: 'terminal.limit', message: allWords });
  assert.throws(() => open(randomUUID()), { message: allWords });
  assert.equal(s.list().length, 20);
});

test('a shell that has ended does not count', async (t) => {
  const { s, open } = store(t);
  const chat = randomUUID();
  for (let i = 0; i < 4; i += 1) open(chat);
  const done = s.create({ shell: 'hostname', owner: chat }).id; // prints one line and ends
  for (let i = 0; i < 100 && !s.read(done).text.includes('[process exited]'); i += 1) await new Promise((r) => setTimeout(r, 50));
  open(chat);
});

test('a terminal with no chat can be given to one, within its limit; one that has a chat cannot be moved', (t) => {
  const { s, open } = store(t);
  const chat = randomUUID();
  const early = open(null).id;
  assert.equal(s.adopt(early, chat).ok, true);
  assert.equal(s.adopt(early, randomUUID()).ok, false, 'already a chat’s own');
  for (let k = 0; k < 4; k += 1) open(chat);
  assert.equal(s.adopt(open(null).id, chat).ok, false, 'the chat is full');
  assert.equal(s.killOwned(chat), 5, 'the adopted one ends with its chat');
});

test('the route refuses in words, and adopts only into a chat that exists', async (t) => {
  const app = await startApp(t);
  t.after(() => app.app.terminals.stopAll());
  const made = (await post(app.base, '/api/sessions', { title: 'x', providerId: 'offline', model: 'offline' })).body;
  const create = () => post(app.base, '/api/terminal/create', { shell, sessionId: made.id });
  const early = (await post(app.base, '/api/terminal/create', { shell })).body;
  for (let k = 0; k < 4; k += 1) assert.equal((await create()).status, 200);
  assert.equal((await post(app.base, '/api/terminal/adopt', { id: early.id, sessionId: randomUUID() })).status, 404);
  assert.equal((await post(app.base, '/api/terminal/adopt', { id: early.id, sessionId: made.id })).status, 200);
  const full = await create();
  assert.equal(full.status, 409);
  assert.equal(full.body.code, 'terminal.limit');
  assert.match(full.body.message, chatWords);
  assert.equal((await json(app.base, '/api/terminal/list')).body.terminals.length, 5);
});

test('a signed-in device still has no terminal call, the new one included', () => {
  for (const path of ['create', 'write', 'read', 'resize', 'kill', 'list', 'adopt']) {
    for (const method of ['GET', 'POST']) assert.equal(remotePolicy(method, `/api/terminal/${path}`), false, `${method} ${path}`);
  }
});
