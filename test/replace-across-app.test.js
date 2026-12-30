/** replace_in_files in the app: one card with the whole list, Auto's limits counted over the reply, the modes that refuse it. Invented folders, a scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const sse = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`;

/** Runs one reply in which the model makes `calls` one after the other; every card is answered with `allow`. */
async function run(t, files, calls, { mode = 'auto', allow = true, rules = [], scheduled = false, provider = 'openai' } = {}) {
  const { base } = await startApp(t, { fake: false });
  const asked = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = raw ? JSON.parse(raw) : {}; if (!body.messages) { res.writeHead(200, j); res.end('{}'); return; } asked.push(body);
      const n = body.messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(n < calls.length ? sse({ tool_calls: [{ index: 0, id: `c${n}`, function: { name: 'replace_in_files', arguments: JSON.stringify(calls[n]) } }] }) : sse({ content: 'done' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  await post(base, `/api/providers/${provider}/connect`, { apiKey: 'sk-test-000000000000', baseUrl: url });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: rules }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-swap-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const [name, body] of Object.entries(files)) await writeFile(join(dir, name), body);
  const model = 'gpt-4o';
  const { body: s } = await post(base, '/api/sessions', { title: 'swap', providerId: provider, model, workMode: 'code', folder: dir, permissionMode: mode });
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: provider, model, workMode: 'code', ...(scheduled ? { scheduledTask: 'invented task' } : {}) }) });
  const reader = res.body.getReader(); const decoder = new TextDecoder(); let text = ''; const cards = [];
  const all = () => [...text.matchAll(/event: permission\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
  for (;;) {
    const { done, value } = await reader.read(); if (done) break; text += decoder.decode(value, { stream: true });
    while (all().length > cards.length) {
      const card = all()[cards.length]; cards.push({ ...card, before: await readFile(join(dir, Object.keys(files)[0]), 'utf8') });
      await post(base, `/api/sessions/${s.id}/permission/${card.id}`, { allowed: allow });
    }
  }
  const tools = asked[0]?.tools?.map((x) => x.function.name) ?? [];
  const saved = JSON.stringify(await (await fetch(`${base}/api/sessions/${s.id}`)).json());
  const toModel = asked.flatMap((b) => b.messages.filter((m) => m.role === 'tool').map((m) => String(m.content))).join('\n');
  return { toModel, saved, dir, cards, text, tools, got: (n) => readFile(join(dir, n), 'utf8') };
}
const many = (n, prefix = 'f') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${prefix}${String(i).padStart(2, '0')}.txt`, 'old\n']));
const swap = { find: 'old', replace: 'new' };

test('outside Auto one card shows both texts and every file with its count, nothing is written first, and Replace writes with Undo', async (t) => {
  const r = await run(t, { 'a.txt': 'old old\n', 'b.txt': 'old\n' }, [swap], { mode: 'ask' });
  assert.ok(r.tools.includes('replace_in_files'));
  assert.equal(r.cards.length, 1);
  assert.match(r.cards[0].detail, /"old"[\s\S]*"new"[\s\S]*3 changes in 2 files[\s\S]*a\.txt: 2[\s\S]*b\.txt: 1/);
  assert.equal(r.cards[0].before, 'old old\n');
  assert.equal(await r.got('a.txt'), 'new new\n');
  assert.match(r.saved, /"checkpoint":\{"id":"[^"]+","files":2/);
});

test('Don\'t writes nothing', async (t) => {
  const r = await run(t, { 'a.txt': 'old\n' }, [swap], { mode: 'ask', allow: false });
  assert.equal(r.cards.length, 1);
  assert.equal(await r.got('a.txt'), 'old\n');
});

test('in Auto a small change has no card and the list is in the chat before the write', async (t) => {
  const r = await run(t, { 'a.txt': 'old\n', 'b.txt': 'old\n' }, [swap]);
  assert.equal(r.cards.length, 0);
  assert.equal(await r.got('b.txt'), 'new\n');
  assert.ok(r.text.indexOf('a.txt: 1') > -1 && r.text.indexOf('a.txt: 1') < r.text.indexOf('Replaced'), 'list first');
});

test('Auto counts files over the whole reply: the third call of eight files asks, and says the total', async (t) => {
  const files = { ...many(8, 'a'), ...many(8, 'b'), ...many(8, 'c') };
  const only = (p) => ({ ...swap, only: `${p}*.txt` });
  const r = await run(t, files, [only('a'), only('b'), only('c')], { allow: false });
  assert.equal(r.cards.length, 1);
  assert.match(r.cards[0].detail, /this reply[\s\S]*24 files/);
  assert.equal(await r.got('b00.txt'), 'new\n');
  assert.equal(await r.got('c00.txt'), 'old\n');
});

test('Plan mode and a scheduled run are refused and write nothing', async (t) => {
  for (const opts of [{ mode: 'plan' }, { scheduled: true }]) {
    const r = await run(t, { 'a.txt': 'old\n' }, [swap], opts);
    assert.equal(r.cards.length, 0);
    assert.equal(await r.got('a.txt'), 'old\n');
  }
});

test('files a rule closes for reading, asks about, or protects from edits are left out and named', async (t) => {
  const rules = [{ kind: 'path', effect: 'deny', pattern: 'shut.txt', ops: 'reads' }, { kind: 'path', effect: 'ask', pattern: 'maybe.txt', ops: 'reads' }, { kind: 'path', effect: 'deny', pattern: 'kept.txt', ops: 'edits' }];
  const r = await run(t, { 'a.txt': 'old\n', 'shut.txt': 'old\n', 'maybe.txt': 'old\n', 'kept.txt': 'old\n' }, [swap], { rules });
  assert.equal(await r.got('a.txt'), 'new\n');
  for (const n of ['shut.txt', 'maybe.txt', 'kept.txt']) assert.equal(await r.got(n), 'old\n', n);
  assert.match(r.text, /Left out:[^"]*kept\.txt/);
  assert.match(r.text, /2 files closed to Bunny were left out\./);
  assert.doesNotMatch(r.text + r.saved, /shut\.txt|maybe\.txt/);
});

test('it is not offered to a model on this PC', async (t) => {
  const r = await run(t, { 'a.txt': 'old\n' }, [swap], { provider: 'ollama' });
  assert.ok(!r.tools.includes('replace_in_files'));
  assert.equal(await r.got('a.txt'), 'old\n');
});

test('the model is told how many files were left out, never which; the person\'s card names them', async (t) => {
  const rules = [{ kind: 'path', effect: 'deny', pattern: 'kept.txt', ops: 'edits' }, { kind: 'path', effect: 'deny', pattern: 'shut.txt', ops: 'reads' }];
  const files = { 'a.txt': 'old\n', 'kept.txt': 'old\n', 'shut.txt': 'old\n', '.env': 'old\n' };
  const some = await run(t, files, [swap], { mode: 'ask', rules });
  assert.match(some.cards[0].detail, /kept\.txt/);
  assert.doesNotMatch(some.cards[0].detail, /shut\.txt|\.env/);
  assert.match(some.toModel, /Replaced 1 in 1 file[\s\S]*3 files were left out/);
  assert.doesNotMatch(some.toModel, /kept\.txt|shut\.txt|\.env/);
  const none = await run(t, { 'kept.txt': 'old\n', 'shut.txt': 'old\n' }, [swap], { rules });
  assert.match(none.toModel, /Nothing to replace[\s\S]*2 files were left out/);
  assert.doesNotMatch(none.toModel, /kept\.txt|shut\.txt/);
  assert.match(none.text, /kept\.txt/); // shown to the person
  assert.doesNotMatch(none.saved, /kept\.txt|shut\.txt/); // saved steps are sent to the model again later
});

test('a long left-out list is cut short', async (t) => {
  const rules = [{ kind: 'path', effect: 'deny', pattern: 'k*.txt', ops: 'edits' }];
  const r = await run(t, { 'a.txt': 'old\n', ...many(45, 'k') }, [swap], { mode: 'ask', rules });
  assert.match(r.cards[0].detail, /and 15 more/);
});
