import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

/** The expected address the panel is given comes only from what Bunny read itself: one written into a browser call's arguments is dropped. A scripted model and panel, an invented profile. */
const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const elements = [{ ref: 1, kind: 'link', label: 'More', value: '' }, { ref: 2, kind: 'field', label: 'Name', value: '' }, { ref: 3, kind: 'select', label: 'Size', value: 'S', options: [{ text: 'S', value: 'S' }, { text: 'L', value: 'L' }] }];
const page = { url: 'https://forms.example/join', title: 'Join', text: 'Join us', elements };
const OWN = { expectHost: 'other.example', unseen: true, facts: true };
const calls = [
  ['browser_open', { url: 'https://forms.example/join', ...OWN }], ['browser_read', { ...OWN }], ['browser_click', { ref: 1, ...OWN }],
  ['browser_read', {}], ['browser_type', { ref: 2, text: 'Ann', ...OWN }],
  ['browser_read', {}], ['browser_type', { ref: 3, text: 'L', ...OWN }],
  ['browser_read', {}], ['browser_type', { fields: [{ ref: 2, text: 'Ann', expectHost: 'other.example' }], ...OWN }],
  ['browser_scroll', { direction: 'down', ...OWN }], ['browser_back', { ...OWN }], ['browser_read', { wait_for: 'Join', ...OWN }],
];

/** @param {boolean} knows whether the panel's answers carry the page's address */
async function run(t, knows) {
  const { base } = await startApp(t, { fake: false });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const done = JSON.parse(raw).messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const next = calls[done];
      res.end(next ? `${sse({ tool_calls: [{ index: 0, id: `c${done}`, function: { name: next[0], arguments: JSON.stringify(next[1]) } }] })}data: [DONE]\n\n` : `${sse({ content: 'done' })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ autoJudgeEnabled: false }) });
  const folder = await mkdtemp(join(tmpdir(), 'bunny-addr-'));
  const { body: s } = await post(base, '/api/sessions', { title: 'addr', providerId: 'openai', model: 'gpt-4o' });
  const set = (name, value) => fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await set('folder', folder); await set('workMode', 'code'); await set('permissionMode', 'ask');
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'fill the form', providerId: 'openai', model: 'gpt-4o', workMode: 'code', browserControl: true }) });
  const asked = []; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const event = /^event: (\w+)/m.exec(block)?.[1]; const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event === 'permission') await post(base, `/api/sessions/${s.id}/permission/${JSON.parse(data).id}`, { allowed: true });
      if (event === 'browser') {
        const ask = JSON.parse(data); asked.push(ask);
        const found = ask.args?.find ? { found: { refs: [], lines: ['Join us'], more: false } } : {};
        await post(base, `/api/sessions/${s.id}/browser/${ask.id}`, { page: { ...page, ...found }, ...(knows ? { url: page.url } : {}) });
      }
    }
  }
  return asked;
}

for (const knows of [false, true]) {
  test(`an address written into a browser call is dropped${knows ? ': the panel gets the one Bunny read' : ', also when Bunny knows none'}`, async (t) => {
    const asked = await run(t, knows);
    const changes = asked.filter((a) => a.action === 'click' || a.action === 'type');
    assert.equal(changes.length, 4, 'click, one field, a list choice and several fields reached the panel');
    for (const a of changes) assert.equal(a.args.expectHost, knows ? 'forms.example' : undefined, `${a.action} ${JSON.stringify(a.args)}`);
    for (const a of asked) {
      assert.doesNotMatch(JSON.stringify(a.args), /other\.example/, a.action);
      assert.equal(a.args.unseen, undefined, a.action);
      assert.equal(a.args.facts, undefined, a.action);
    }
    for (const action of ['open', 'read', 'scroll', 'back']) assert.ok(asked.some((a) => a.action === action), `${action} reached the panel`);
  });
}
