import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post, json } from './helpers.js';

// W2 (guards spec 2026-12-09, S-H1): a scheduled run never waits for a card, is never offered the tools that always ask, and one schedule runs once at a time.
const H = { 'content-type': 'application/json' };

/** A model stand-in that makes the calls it is given, one per request, then says done. `delayMs` slows each answer. */
async function scripted(t, steps, delayMs = 0) {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, H); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = steps[seen.length - 1];
      const delta = step ? { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] } : { content: 'done' };
      setTimeout(() => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`); }, delayMs);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1` };
}
const toolAnswers = (seen) => seen.slice(1).map((r) => String(r.messages.filter((m) => m.role === 'tool').at(-1)?.content ?? ''));
const toolNames = (request) => (request.tools ?? []).map((d) => d.function?.name);

test('S-H1: a scheduled run is never offered the tools that always ask, and a call to one is refused as not offered', async (t) => {
  const { base } = await startApp(t, { fake: false });
  const model = await scripted(t, [{ name: 'create_tool', args: { name: 'x', description: 'd', code: 'y' } }, { name: 'schedule_task', args: { name: 'again', prompt: 'p', every_minutes: 5 } }]);
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: model.url });
  const { body: s } = await post(base, '/api/sessions', { title: 'nightly' });
  await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: H, body: JSON.stringify({ content: 'run', providerId: 'openai', model: 'gpt-4o', workMode: 'chat', scheduledTask: 'nightly' }) })).text();
  const offered = new Set(toolNames(model.seen[0]));
  for (const n of ['create_tool', 'install_from_github', 'install_plugin', 'install_skill', 'add_connector', 'add_skill', 'schedule_task', 'request_capability']) assert.equal(offered.has(n), false, `${n} must not be offered to a scheduled run`);
  assert.equal([...offered].some((n) => /^(computer_|browser_)/.test(n)), false, 'no computer or browser tool');
  const got = toolAnswers(model.seen);
  assert.match(got[0], /not available in this reply/);
  assert.match(got[1], /not available in this reply/);
});

test('S-H1: a scheduled run whose call asks does not wait: it is answered no at once, the run finishes, and its result names what was skipped', async (t) => {
  const { app, base } = await startApp(t, { fake: false });
  const model = await scripted(t, [{ name: 'remember', args: { text: 'a thing' } }]);
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: model.url });
  const rules = await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: H, body: JSON.stringify({ global: [{ kind: 'tool', effect: 'ask', pattern: 'remember' }] }) });
  assert.equal(rules.status, 200, await rules.clone().text());
  await post(base, '/api/schedules', { name: 'nightly', prompt: 'note something', everyMinutes: 1, providerId: 'openai', model: 'gpt-4o', permissionMode: 'auto' });
  const started = Date.now();
  const results = await app.runDueSchedules();
  assert.ok(Date.now() - started < 10_000, 'it did not wait for an answer');
  assert.equal(results.length, 1);
  assert.equal(results[0].skipped.length, 1);
  const [schedule] = await (await fetch(`${base}/api/schedules`)).json();
  assert.match(schedule.lastResult, /Skipped: .*It needed your answer; nobody was there\./);
  assert.equal((await json(base, '/api/memory').catch(() => ({ body: [] }))).body?.length ?? 0, 0, 'nothing was saved');
});

test('S-H1: two ticks 0 ms apart with a slow run start the run once', async (t) => {
  const { app, base } = await startApp(t, { fake: false });
  const model = await scripted(t, [], 600);
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: model.url });
  await post(base, '/api/schedules', { name: 'slow', prompt: 'wait', everyMinutes: 1, providerId: 'openai', model: 'gpt-4o' });
  const [a, b] = await Promise.all([app.runDueSchedules(), app.runDueSchedules()]);
  assert.equal(a.length + b.length, 1, 'one run in all');
  assert.equal(model.seen.length, 1, 'the model was asked once');
  assert.equal((await (await fetch(`${base}/api/sessions`)).json()).filter((x) => x.title === 'slow').length, 1);
});
