// 0.1.21 L2: a browser step the window holds (the person is reading another chat) waits for them; one 'close' listener per reply, not one per waiting step
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post } from './helpers.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function run(t, { steps, onAsk, tool = 'browser_screenshot', args = () => '{}', event = 'browser' }) {
  let calls = 0;
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      calls += 1; seen.push(raw);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = calls <= steps ? { tool_calls: [{ index: 0, id: `c${calls}`, function: { name: tool, arguments: args(calls) } }] } : { content: 'All done.' };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'Hold' });
  await fetch(`${base}/api/sessions/${session.id}/setting/permissionMode`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: 'auto' }) });
  const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'look', providerId: 'openai', model: 'gpt-4o', browserControl: true, vision: true }) });
  const reader = res.body.getReader();
  let buffer = ''; let text = '';
  const answered = new Set();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += new TextDecoder().decode(value);
    for (const m of buffer.matchAll(new RegExp(`event: ${event}\ndata: (.*)\\n`, 'g'))) {
      const ask = JSON.parse(m[1]);
      if (answered.has(ask.id)) continue;
      answered.add(ask.id);
      await onAsk(base, session.id, ask);
    }
    text = buffer;
    if (process.env.DBG) console.log(buffer.slice(-300).replace(/\n/g,'|'));
  }
  return { text, calls, seen };
}

test('a browser step the window holds is kept (200 holding), then answered later, and the reply goes on', async (t) => {
  const seen = [];
  const out = await run(t, { steps: 1, onAsk: async (base, sid, ask) => {
    seen.push((await post(base, `/api/sessions/${sid}/browser/${ask.id}`, { holding: true })).body);
    await new Promise((r) => setTimeout(r, 300));
    seen.push((await post(base, `/api/sessions/${sid}/browser/${ask.id}`, { note: 'Screenshot taken.', image: PNG })).status);
  } });
  assert.deepEqual(seen, [{ ok: true, holding: true }, 200]);
  assert.match(out.text, /All done/);
});

test('waiting questions in one reply add at most one close listener to the reply (3 questions vs none: the old code added one each)', async (t) => {
  const { ServerResponse } = await import('node:http');
  const original = ServerResponse.prototype.once;
  let closes = 0;
  ServerResponse.prototype.once = function patched(event, ...rest) { if (event === 'close' && /\/messages$/.test(this.req?.url ?? '')) closes += 1; return original.call(this, event, ...rest); };
  t.after(() => { ServerResponse.prototype.once = original; });
  const ask = (n) => ({ steps: n, tool: 'ask_user', event: 'question', args: (k) => JSON.stringify({ question: `Question number ${k}?`, choices: [{ label: 'Yes' }, { label: 'No' }] }),
    onAsk: async (base, sid, a) => { await post(base, `/api/sessions/${sid}/question/${a.id}`, { choices: ['Yes'] }); } });
  closes = 0; await run(t, ask(0)); const base = closes;
  closes = 0; const out = await run(t, ask(3)); const withThree = closes;
  assert.match(out.text, /All done/);
  assert.ok(withThree - base <= 1, `3 questions added ${withThree - base} close listeners (none: ${base})`);
});

test('the waiting steps share one close hook per reply (no res.once close per card, browser step, capability or question)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /res\.once\('close', \(\) => pending(Permissions|Browser|Capabilities|Questions)/);
  assert.equal((src.match(/off = whenClosed\(/g) ?? []).length, 4); // permission, browser, capability, question
});

test('H1: a step can be held once; a second holding is refused (409), the 30 minutes do not restart', async (t) => {
  const codes = [];
  await run(t, { steps: 1, onAsk: async (base, sid, ask) => {
    codes.push((await post(base, `/api/sessions/${sid}/browser/${ask.id}`, { holding: true })).status);
    codes.push((await post(base, `/api/sessions/${sid}/browser/${ask.id}`, { holding: true })).status);
    await post(base, `/api/sessions/${sid}/browser/${ask.id}`, { note: 'ok', image: PNG });
  } });
  assert.deepEqual(codes, [200, 409]);
});

test('H2: Stop ends a held step at once (the stream ends well before the hold would)', async (t) => {
  const started = Date.now();
  const stopped = [];
  await run(t, { steps: 1, onAsk: async (base, sid, ask) => {
    await post(base, `/api/sessions/${sid}/browser/${ask.id}`, { holding: true });
    stopped.push((await post(base, `/api/sessions/${sid}/stop`, {})).body);
  } });
  assert.equal(stopped[0]?.stopped, true);
  assert.ok(Date.now() - started < 20_000, 'the held step did not keep the reply waiting');
});

test('a held step nobody comes back for ends with a plain message to the model (short timer for the test)', async (t) => {
  process.env.BUNNY_BROWSER_HOLD_MS = '400';
  t.after(() => { delete process.env.BUNNY_BROWSER_HOLD_MS; });
  const out = await run(t, { steps: 1, onAsk: async (base, sid, ask) => { await post(base, `/api/sessions/${sid}/browser/${ask.id}`, { holding: true }); await new Promise((r) => setTimeout(r, 1500)); } });
  assert.match(out.text, /All done/);
  assert.match(out.seen.at(-1), /did not come back to this chat within 30 minutes/);
});

test('deleting a chat while one of its browser steps is held ends the reply and the chat stays deleted', async (t) => {
  let sid = null; let listed = null;
  const out = await run(t, { steps: 1, onAsk: async (base, id, ask) => {
    sid = id;
    await post(base, `/api/sessions/${id}/browser/${ask.id}`, { holding: true });
    const del = await fetch(`${base}/api/sessions/${id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    await new Promise((r) => setTimeout(r, 1500));
    listed = (await (await fetch(`${base}/api/sessions?archived=1`)).json()).some((s) => s.id === id);
  } });
  assert.ok(sid);
  assert.equal(listed, false, 'the deleted chat came back');
  assert.doesNotMatch(out.text, /All done/);
});
