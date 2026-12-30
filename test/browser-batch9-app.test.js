import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

/** browser_type with fields, and browser_read with wait_for, through the server: a scripted model and a scripted panel on an invented profile. */
const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const LONG = 'word '.repeat(300).trim(); // longer than a card usually shows
const elements = [{ ref: 1, kind: 'field', label: 'Name', value: '' }, { ref: 2, kind: 'field', label: 'About you', value: '' }, { ref: 3, kind: 'field', label: 'Card number', value: '', sensitive: 'card' }];
const page = { url: 'https://forms.example/join', title: 'Join', text: 'Join us', elements };

async function setup(t, calls) {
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
  return base;
}

async function run(base, mode, allow = true) {
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ autoJudgeEnabled: false }) });
  const folder = await mkdtemp(join(tmpdir(), 'bunny-b9-'));
  const { body: s } = await post(base, '/api/sessions', { title: 'b9', providerId: 'openai', model: 'gpt-4o' });
  const set = (name, value) => fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await set('folder', folder); await set('workMode', 'code'); await set('permissionMode', mode);
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'fill the form', providerId: 'openai', model: 'gpt-4o', workMode: 'code', browserControl: true }) });
  const cards = []; const asked = []; let looks = 0; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const event = /^event: (\w+)/m.exec(block)?.[1]; const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event === 'permission') { const card = JSON.parse(data); cards.push(card); await post(base, `/api/sessions/${s.id}/permission/${card.id}`, { allowed: allow }); }
      if (event === 'browser') {
        const ask = JSON.parse(data); asked.push(ask);
        let answer = { page, url: page.url };
        if (ask.action === 'read' && ask.args?.find) { looks += 1; answer = { page: { ...page, found: { refs: [], lines: looks > 1 ? ['Welcome aboard'] : [], more: false } }, url: page.url }; }
        if (ask.action === 'type') answer = { note: 'Typed into elements 1, 2. Left out: element 3 (card field). Nothing was submitted.', page, url: page.url };
        await post(base, `/api/sessions/${s.id}/browser/${ask.id}`, answer);
      }
    }
  }
  const saved = await (await fetch(`${base}/api/sessions/${s.id}`)).json();
  return { cards, asked, steps: saved.messages.filter((m) => m.kind === 'tool_call') };
}

const fields = [{ ref: 1, text: LONG }, { ref: 2, text: LONG }, { ref: 3, text: 'not-a-number' }];
const calls = [['browser_read', {}], ['browser_type', { fields }]];

test('Manual: one card lists every field with its whole text, and Allow sends exactly that list', async (t) => {
  const r = await run(await setup(t, calls), 'ask');
  assert.equal(r.cards.length, 1, r.cards.map((c) => c.title).join(' | '));
  assert.equal(r.cards[0].title, 'Type into elements 1, 2, 3');
  assert.ok(r.cards[0].detail.includes(`- "About you": "${LONG}"`), 'the whole text is on the card');
  assert.match(r.cards[0].detail, /- "Card number": left out \(card field, never typed into\)/);
  assert.doesNotMatch(r.cards[0].detail, /not-a-number/);
  const typed = r.asked.filter((a) => a.action === 'type');
  assert.equal(typed.length, 1);
  assert.deepEqual(typed[0].args.fields, fields);
  assert.equal(typed[0].args.expectHost, 'forms.example');
});

test('Manual, Deny: nothing is sent to the page', async (t) => {
  const r = await run(await setup(t, calls), 'ask', false);
  assert.equal(r.asked.filter((a) => a.action === 'type').length, 0);
});

test('Plan mode refuses a fields call without asking', async (t) => {
  const r = await run(await setup(t, calls), 'plan');
  assert.equal(r.cards.length, 0);
  assert.equal(r.asked.filter((a) => a.action === 'type').length, 0);
});

test('browser_read with wait_for looks until the words are there, then reads once', async (t) => {
  const r = await run(await setup(t, [['browser_read', { wait_for: 'Welcome' }]]), 'ask');
  assert.deepEqual(r.asked.map((a) => a.args), [{ find: 'Welcome' }, { find: 'Welcome' }, {}]);
  assert.match(r.steps.find((s) => /Wait for "Welcome"/.test(s.tool)).result, /"Welcome" appeared after/);
});
