import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

/**
 * LT-3 F5: after a screenshot, a computer_click is no longer refused as blind, and it still asks in Manual and Accept edits
 * (and Deny keeps it from happening). The screen is scripted: nothing here touches this computer's real screen.
 */
const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function setup(t) {
  const clicks = [];
  const computer = {
    capture: async () => ({ fullPath: join(tmpdir(), 'bunny-f5-none.png'), data: PNG, width: 1280, height: 720, shownWidth: 1280, shownHeight: 720, scale: 1 }),
    click: async (_id, args) => { clicks.push(args); return { ok: true }; },
    type: async () => ({ ok: true }), key: async () => ({ ok: true }), scroll: async () => ({ ok: true }),
    screenshot: async () => ({}), wait: async () => ({}), reset: async () => ({}), getSession: async () => ({}),
  };
  const readScreen = async () => [{ text: 'Notes', x: 90, y: 90, width: 40, height: 20 }];
  const { base } = await startApp(t, { fake: false, computer, readScreen });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw);
      const tools = body.messages.filter((m) => m.role === 'tool').length;
      const call = (name, args) => sse({ tool_calls: [{ index: 0, id: `c${tools}`, function: { name, arguments: JSON.stringify(args) } }] }) + 'data: [DONE]\n\n';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (tools === 0) res.end(call('computer_screenshot', {}));
      else if (tools === 1) res.end(call('computer_click', { x: 100, y: 100 }));
      else res.end(sse({ content: 'done' }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  return { base, clicks };
}

async function run(base, mode, answer) {
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ autoJudgeEnabled: false, aiComputerUse: true }) });
  const folder = await mkdtemp(join(tmpdir(), 'bunny-f5-'));
  const { body: s } = await post(base, '/api/sessions', { title: 'f5', providerId: 'openai', model: 'gpt-4o' });
  const set = (name, value) => fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await set('folder', folder); await set('workMode', 'code'); await set('permissionMode', mode);
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'look at the screen and click the Notes icon', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  const asked = []; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      if (/^event: permission/m.test(block)) {
        const card = JSON.parse(/^data: (.*)$/m.exec(block)[1]); asked.push(card);
        await fetch(`${base}/api/sessions/${s.id}/permission/${card.id}`, { method: 'POST', headers: j, body: JSON.stringify({ allowed: answer }) });
      }
    }
  }
  const saved = await (await fetch(`${base}/api/sessions/${s.id}`)).json();
  return { asked, steps: saved.messages.filter((m) => m.kind === 'tool_call') };
}

for (const mode of ['ask', 'accept']) {
  for (const answer of [false, true]) {
    test(`F5: ${mode === 'ask' ? 'Manual' : 'Accept edits'}: a click after a screenshot asks (answer ${answer ? 'Allow' : 'Deny'}), says what is at that point, and ${answer ? 'clicks only then' : 'does not click'}`, { skip: process.platform !== 'win32' && 'computer tools are Windows only' }, async (t) => {
      const { base, clicks } = await setup(t);
      const r = await run(base, mode, answer);
      assert.equal(r.asked.length, 1, `cards: ${r.asked.map((c) => c.title).join(' | ')}`);
      assert.match(r.asked[0].title, /Click at 100, 100/);
      assert.match(JSON.stringify(r.asked[0]), /Nearest text on the screen: \\?"Notes\\?"/);
      assert.equal(clicks.length, answer ? 1 : 0);
      assert.equal(r.steps.some((s) => /Click at 100, 100/.test(s.tool) && s.status === 'denied' && /Look first/.test(s.result ?? '')), false, 'it was not refused as blind');
    });
  }
}
