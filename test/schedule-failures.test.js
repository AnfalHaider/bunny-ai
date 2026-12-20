import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createScheduleStore, PAUSE_AFTER_FAILURES } from '../src/server/scheduler.js';
import { startApp, post } from './helpers.js';

// E4: a scheduled task whose runs keep failing (402, a removed model, a provider gone, an error after some text) is paused after 3 in a row and says so.
const H = { 'content-type': 'application/json' };

test('three failed runs in a row pause the task with the reason, once; a good run clears the count; turning it on again starts afresh', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bunny-sched-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = createScheduleStore({ file: join(dir, 's.json') });
  const s = await store.add({ name: 'nightly', prompt: 'p', providerId: 'openai', model: 'gpt-x' });
  assert.equal(PAUSE_AFTER_FAILURES, 3);
  await store.markRun(s.id, 'failed: 402 You exceeded your current quota', { ok: false });
  await store.markRun(s.id, 'failed: 402 You exceeded your current quota', { ok: false });
  assert.deepEqual([(await store.get(s.id)).enabled, (await store.get(s.id)).failures], [true, 2], 'two failures: still on');
  await store.markRun(s.id, 'all fine');
  assert.deepEqual([(await store.get(s.id)).failures, (await store.get(s.id)).lastFailed], [0, false], 'a good run clears the count');
  for (let i = 0; i < 3; i += 1) await store.markRun(s.id, 'failed: the model "gpt-x" does not exist', { ok: false });
  const paused = await store.get(s.id);
  assert.equal(paused.enabled, false);
  assert.match(paused.pausedReason, /^3 runs in a row failed\. The last: the model "gpt-x" does not exist$/);
  assert.equal(paused.noticeSeen, false, 'the page has not told the person yet');
  assert.ok(paused.pausedAt);
  assert.equal((await store.due(Date.now() + 10 * 3_600_000)).length, 0, 'a paused task is never due');
  await store.update(s.id, { noticeSeen: true });
  assert.equal((await store.get(s.id)).noticeSeen, true);
  await store.update(s.id, { enabled: true });
  const again = await store.get(s.id);
  assert.deepEqual([again.enabled, again.failures, again.pausedAt, again.pausedReason], [true, 0, null, null]);
});

async function model(t, handler) {
  const server = createServer((req, res) => {
    if (req.url.endsWith('/models')) { res.writeHead(200, H); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
    req.resume(); req.on('end', () => handler(req, res));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return `http://127.0.0.1:${server.address().port}/v1`;
}
async function runOnce(t, handler) {
  const { app, base } = await startApp(t, { fake: false });
  const url = await model(t, handler);
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: url });
  await post(base, '/api/schedules', { name: 'nightly', prompt: 'say hi', everyMinutes: 1, providerId: 'openai', model: 'gpt-4o' });
  await app.runDueSchedules();
  return (await (await fetch(`${base}/api/schedules`)).json())[0];
}

test('a 402 from the provider is a failed run: counted, with its words, not "done"', async (t) => {
  const s = await runOnce(t, (_req, res) => { res.writeHead(402, H); res.end('{"error":{"message":"Insufficient credits"}}'); });
  assert.deepEqual([s.lastFailed, s.failures], [true, 1]);
  assert.match(s.lastResult, /^(failed|stopped): The provider answered 402: Insufficient credits/, 'its words, not a bare "done"');
});

test('a run whose answer breaks off part-way (the app keeps the error as the last words) is a failed run, "stopped: reason", not a success', async (t) => {
  const s = await runOnce(t, (_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Half an answer' } }] })}\n\n`);
    setTimeout(() => res.destroy(), 50); // the connection drops part-way
  });
  assert.deepEqual([s.lastFailed, s.failures], [true, 1], JSON.stringify(s.lastResult));
  assert.match(s.lastResult, /^stopped: terminated/);
});

test('a provider that is no longer connected is a failed run, counted', async (t) => {
  const { app, base } = await startApp(t, { fake: false });
  await post(base, '/api/schedules', { name: 'nightly', prompt: 'say hi', everyMinutes: 1, providerId: 'openai', model: 'gpt-4o' });
  await app.runDueSchedules();
  const [s] = await (await fetch(`${base}/api/schedules`)).json();
  assert.deepEqual([s.lastFailed, s.failures, s.lastResult], [true, 1, 'failed: the provider is not connected']);
});

test('a good run is not a failure', async (t) => {
  const s = await runOnce(t, (_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'hi there' } }] })}\n\ndata: [DONE]\n\n`); });
  assert.deepEqual([s.lastFailed, s.failures, s.lastResult], [false, 0, 'hi there']);
});
