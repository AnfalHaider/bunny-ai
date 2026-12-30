/** The words of a reply are kept while it is written: after a crash or a quit they are in the chat, marked as stopped. Invented data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createDrafts, INTERRUPTED } from '../src/server/drafts.js';
import { createSessionStore } from '../src/server/sessions.js';
import { startApp, post } from './helpers.js';

const temp = async (t) => { const d = await mkdtemp(join(tmpdir(), 'bunny-draft-')); t.after(() => rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return d; };
async function chat(t) {
  const dir = await temp(t);
  const sessions = createSessionStore({ dir: join(dir, 'sessions') });
  const { id } = await sessions.create({ title: 'x' });
  await sessions.append(id, { role: 'user', content: 'Tell me.' });
  return { dir, sessions, id, drafts: createDrafts(join(dir, 'drafts')) };
}
const last = async (sessions, id) => (await sessions.get(id)).messages.at(-1);

test('words kept for a reply that never ended come back as a stopped reply, once', async (t) => {
  const { dir, sessions, id, drafts } = await chat(t);
  await drafts.begin(id, { model: 'm', providerId: 'p' });
  drafts.words(id, 'Half of');
  drafts.words(id, 'Half of the answer');
  await drafts.settled(id);
  await createDrafts(join(dir, 'drafts')).recover(sessions);
  const [m, note] = (await sessions.get(id)).messages.slice(-2);
  assert.deepEqual([note.kind, note.closed], ['error', true], 'the card hangs on this note');
  assert.deepEqual([m.role, m.kind, m.content, m.model, m.providerId], ['assistant', 'partial', 'Half of the answer', 'm', 'p']);
  await createDrafts(join(dir, 'drafts')).recover(sessions);
  assert.equal((await sessions.get(id)).messages.length, 3);
});

test('a reply that had no words yet leaves a line saying so; one that ended leaves nothing', async (t) => {
  const { dir, sessions, id, drafts } = await chat(t);
  await drafts.begin(id, {});
  await createDrafts(join(dir, 'drafts')).recover(sessions);
  assert.deepEqual([(await last(sessions, id)).kind, (await last(sessions, id)).content], ['error', INTERRUPTED]);
  await drafts.begin(id, {});
  drafts.words(id, 'late words');
  await drafts.done(id);
  drafts.words(id, 'after the end');
  await sleep(1300);
  assert.deepEqual(await readdir(join(dir, 'drafts')), []);
});

test('words already in the chat are not added again, and a removed chat is passed over', async (t) => {
  const { dir, sessions, id, drafts } = await chat(t);
  await sessions.append(id, { role: 'assistant', content: 'Saved already.' });
  await drafts.begin(id, {});
  drafts.words(id, 'Saved already.');
  await drafts.settled(id);
  await drafts.begin('00000000-0000-0000-0000-000000000000', {});
  await createDrafts(join(dir, 'drafts')).recover(sessions);
  assert.equal((await sessions.get(id)).messages.length, 2);
  assert.deepEqual(await readdir(join(dir, 'drafts')), []);
});

test('while a reply is coming in its words are on disk; the next start puts them in the chat; a finished reply leaves no draft', async (t) => {
  const dataDir = await temp(t);
  const j = { 'content-type': 'application/json' };
  let hold = true; let release;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      if (!raw || !JSON.parse(raw).messages) { res.writeHead(200, j); res.end('{}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'The first half' } }] })}\n\n`);
      release = () => res.end('data: [DONE]\n\n');
      if (!hold) release();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false, dataDir });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'draft', providerId: 'openai', model: 'gpt-4o' });
  const send = () => fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o' }) }).then((r) => r.text());

  const first = send();
  await sleep(1800);
  const second = await startApp(t, { fake: false, dataDir }); // as if Bunny had been closed here and started again
  const body = await (await fetch(`${second.base}/api/sessions/${s.id}`)).json();
  assert.equal(body.messages.at(-2).kind, 'partial');
  assert.equal(body.messages.at(-2).content, 'The first half');
  release(); await first;

  hold = false; await send();
  assert.deepEqual(await readdir(join(dataDir, 'drafts')), []);
});
