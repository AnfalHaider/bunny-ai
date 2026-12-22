// 0.1.21 L2: a browser step the window holds (the person is reading another chat) waits for them; one 'close' listener per reply, not one per waiting step
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post } from './helpers.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function run(t, { steps, onAsk, tool = 'browser_screenshot', args = () => '{}', event = 'browser' }) {
  let calls = 0;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      calls += 1;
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
  return { text, calls };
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

test('twelve waiting questions in one reply add no close listeners: no MaxListenersExceededWarning', async (t) => {
  const warnings = [];
  const on = (w) => warnings.push(w.name);
  process.on('warning', on);
  t.after(() => process.off('warning', on));
  const out = await run(t, { steps: 12, tool: 'ask_user', event: 'question', args: (n) => JSON.stringify({ question: `Question number ${n}?`, choices: [{ label: 'Yes' }, { label: 'No' }] }),
    onAsk: async (base, sid, ask) => { await post(base, `/api/sessions/${sid}/question/${ask.id}`, { choices: ['Yes'] }); } });
  assert.match(out.text, /All done/);
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!warnings.includes('MaxListenersExceededWarning'), warnings.join());
});

test('the waiting steps share one close hook per reply (no res.once close per card, browser step, capability or question)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /res\.once\('close', \(\) => pending(Permissions|Browser|Capabilities|Questions)/);
  assert.equal((src.match(/off = whenClosed\(/g) ?? []).length, 4); // permission, browser, capability, question
});
