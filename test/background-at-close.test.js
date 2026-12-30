/** A program still running when Bunny closed gets one line in its chat at the next start, and is asked about before it is started again. Invented folder, scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startApp, post } from './helpers.js';
import { createDrafts } from '../src/server/drafts.js';
import { createSessionStore } from '../src/server/sessions.js';
import { finishedSteps, stepSig } from '../src/server/finishedSteps.js';

const j = { 'content-type': 'application/json' };
const clear = { recursive: true, force: true, maxRetries: 30, retryDelay: 200 };
const STAY = { command: 'node -e "setTimeout(()=>{},30000)"', wait_seconds: 1 };
const sig = stepSig('start_process', STAY);

async function folder(t, name) { const d = await mkdtemp(join(tmpdir(), name)); t.after(() => rm(d, clear)); return d; }
async function store(t) {
  const dir = await folder(t, 'bunny-bg-');
  const sessions = createSessionStore({ dir: join(dir, 'sessions') });
  const { id } = await sessions.create({ title: 'x' });
  await sessions.append(id, { role: 'user', content: 'start it' });
  await sessions.append(id, { role: 'assistant', content: 'Started.' });
  const at = join(dir, 'drafts');
  const lines = async () => (await sessions.get(id)).messages.filter((m) => m.unfinished);
  return { dir, at, sessions, id, drafts: createDrafts(at), lines, start: () => createDrafts(at).recover(sessions) };
}
const bg = async (dataDir) => (await readdir(join(dataDir, 'drafts')).catch(() => [])).filter((n) => n.endsWith('.bg'));

test('closed by Bunny: marked at once, one line, once; the same call is asked about next', async (t) => {
  const w = await store(t);
  const key = w.drafts.program(w.id, { unfinished: 'Start node server.js', sig, command: true });
  w.drafts.programStopped(w.id, key);
  await w.start(); await w.start();
  const [line, ...more] = await w.lines();
  assert.equal(more.length, 0);
  assert.equal(line.kind, 'error');
  assert.equal(line.content, 'Bunny was closed while this command was still running, and asked it to stop: Start node server.js. It may not have finished.');
  await w.sessions.append(w.id, { role: 'user', content: 'and start it again' });
  assert.equal(finishedSteps((await w.sessions.get(w.id)).messages, 'and start it again').get(sig)?.may, true);
  await w.sessions.dropAfterLastUser(w.id);
  await w.sessions.dropTrailingErrors(w.id);
  assert.equal((await w.lines()).length, 1, 'Retry keeps the line');
});

test('not closed normally: it says the command may still be running; a bad, large or ended record says nothing', async (t) => {
  const w = await store(t);
  w.drafts.program(w.id, { unfinished: 'Start x', sig, command: true });
  w.drafts.programEnded(w.id, w.drafts.program(w.id, { unfinished: 'ended', sig }));
  await writeFile(join(w.at, `${w.id}.big.bg`), JSON.stringify({ unfinished: 'too big', sig, pad: 'p'.repeat(2000) }));
  await writeFile(join(w.at, `${w.id}.bad.bg`), '{');
  await writeFile(join(w.at, 'no-such-chat.a.bg'), JSON.stringify({ unfinished: 'gone', sig }));
  await w.start();
  assert.deepEqual((await w.lines()).map((m) => m.content), ['Bunny ended unexpectedly while this command was running: Start x. It may not have finished, and it may still be running.']);
  assert.deepEqual(await readdir(w.at), []);
  for (let i = 0; i < 50; i += 1) w.drafts.note(w.id, { unfinished: 's', sig });
  assert.equal(w.drafts.program(w.id, { unfinished: 'over', sig }), null, 'one cap of 50 with the step notes');
});

async function world(t, script, chat = {}) {
  const dataDir = await folder(t, 'bunny-bgdata-'); const dir = await folder(t, 'bunny-bgwork-');
  const started = await startApp(t, { fake: false, dataDir });
  t.after(() => started.app.processes.stopAll());
  const { base } = started;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; }
      const next = script(body.messages);
      const delta = typeof next === 'string' ? { content: next } : { tool_calls: next.map(([name, args], i) => ({ index: i, id: `c${body.messages.length}-${i}`, function: { name, arguments: JSON.stringify(args) } })) };
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: s } = await post(base, '/api/sessions', { title: 'bg', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'ask', ...chat });
  async function say(content) {
    const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
    const reader = res.body.getReader(); const decoder = new TextDecoder(); let text = ''; let seen = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break; text += decoder.decode(value, { stream: true });
      const all = [...text.matchAll(/event: permission\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
      for (const card of all.slice(seen)) { seen += 1; await post(base, `/api/sessions/${s.id}/permission/${card.id}`, { allowed: true }); }
    }
    return text;
  }
  return { base, dataDir, s, say, app: started.app };
}
const once = (calls) => (messages) => (messages.at(-1).role === 'tool' ? 'done' : calls);

test("a helper's program that outlives the reply is recorded, and the quit marks it before it returns", { timeout: 60000 }, async (t) => {
  const w = await world(t, (messages) => {
    if (messages.at(-1).role === 'tool') return 'done';
    return String(messages.findLast((m) => m.role === 'user').content).includes('TASK-A') ? [['start_process', STAY]] : [['run_subagent', { title: 'A', task: 'TASK-A' }]];
  });
  await w.say('start it');
  const [name, ...more] = await bg(w.dataDir);
  assert.equal(more.length, 0);
  const record = async () => JSON.parse(await readFile(join(w.dataDir, 'drafts', name), 'utf8'));
  assert.deepEqual(Object.keys(await record()).sort(), ['command', 'sig', 'unfinished']);
  assert.equal((await record()).sig, sig);
  const quit = w.app.processes.stopAll();
  assert.equal((await record()).stopped, true, 'written before stopAll returns');
  await quit;
  assert.deepEqual(await bg(w.dataDir), [name], 'kept for the next start');
});

test('ended, stopped by the model, a private chat and a deleted chat leave no record', { timeout: 60000 }, async (t) => {
  let call = [['start_process', { command: 'node -e "0"', wait_seconds: 5 }]];
  const w = await world(t, (messages) => (messages.at(-1).role === 'tool' ? 'done' : call));
  const gone = async () => { for (let i = 0; i < 50 && (await bg(w.dataDir)).length; i += 1) await sleep(100); return bg(w.dataDir); };
  await w.say('run');
  assert.deepEqual(await gone(), [], 'finished by itself');
  call = [['start_process', STAY]];
  await w.say('start it');
  assert.equal((await bg(w.dataDir)).length, 1);
  const id = w.app.processes.list(w.s.id).find((p) => p.running).id;
  call = [['stop_process', { id }]];
  await w.say('stop it');
  assert.deepEqual(await gone(), [], 'stopped by the model');
  call = [['start_process', STAY]];
  await w.say('start it once more please');
  assert.equal((await bg(w.dataDir)).length, 1);
  await fetch(`${w.base}/api/sessions/${w.s.id}`, { method: 'DELETE' });
  assert.deepEqual(await bg(w.dataDir), [], 'chat deleted');

  const p = await world(t, once([['start_process', STAY]]), { incognito: true });
  await mkdir(join(p.dataDir, 'drafts'), { recursive: true });
  await p.say('start it');
  assert.equal(p.app.processes.list(p.s.id).length, 1);
  assert.deepEqual(await bg(p.dataDir), [], 'private chat');
});
