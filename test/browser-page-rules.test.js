// When a click, typing or a several-fields call asks or is refused: its own card for fields, website rules for the page's address, long text for another site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { longTextElsewhere } from '../src/server/screenSafety.js';
import { remoteToolBlocked } from '../src/server/remoteAccess.js';
import { browserToolDefinitions } from '../src/server/browserTools.js';

const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const elements = [{ ref: 1, kind: 'link', label: 'More', value: '' }, { ref: 2, kind: 'field', label: 'Name', value: '' }, { ref: 3, kind: 'select', label: 'Size', value: 'S', options: [{ text: 'S', value: 'S' }, { text: 'L', value: 'L' }] }];
const pageAt = (host) => ({ url: `https://${host}/join`, title: 'Join', text: 'Join us', elements });
const read = ['browser_read', {}];
const click = ['browser_click', { ref: 1 }];
const typeOne = (text = 'Ann') => ['browser_type', { ref: 2, text }];
const choose = ['browser_type', { ref: 3, text: 'L' }];
const fill = ['browser_type', { fields: [{ ref: 2, text: 'Ann' }] }];

/** One reply of a scripted model against a scripted panel, on an invented profile. `answer(card)` answers each card; `hosts` are the sites of the reads, in turn. */
async function run(t, calls, { mode = 'ask', say = 'fill the form', rules = [], answer = () => ({ allowed: true }), hosts = [], movedTo = null } = {}) {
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
  if (rules.length) assert.equal((await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: rules, folders: {} }) })).status, 200);
  const folder = await mkdtemp(join(tmpdir(), 'bunny-rules-'));
  const { body: s } = await post(base, '/api/sessions', { title: 'rules', providerId: 'openai', model: 'gpt-4o' });
  const set = (name, value) => fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await set('folder', folder); await set('workMode', 'code'); await set('permissionMode', mode);
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: say, providerId: 'openai', model: 'gpt-4o', workMode: 'code', browserControl: true }) });
  const cards = []; const acted = []; let reads = 0; let host = hosts[0] ?? 'forms.example'; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const event = /^event: (\w+)/m.exec(block)?.[1]; const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event === 'permission') { const card = JSON.parse(data); cards.push(card); await post(base, `/api/sessions/${s.id}/permission/${card.id}`, answer(card)); }
      if (event === 'browser') {
        const ask = JSON.parse(data);
        if (ask.action === 'read') { host = hosts[reads] ?? host; reads += 1; }
        if (ask.action === 'click' || ask.action === 'type') acted.push(ask);
        const moved = movedTo && ask.action === 'click';
        await post(base, `/api/sessions/${s.id}/browser/${ask.id}`, moved ? { moved: true, host: movedTo } : { page: pageAt(host), url: pageAt(host).url });
      }
    }
  }
  return { cards, acted };
}

test('a fields call has its own card: "allow on this site" does not cover it, and no card offers it for one', async (t) => {
  const r = await run(t, [read, typeOne(), read, fill, read, typeOne('Bee')], { answer: (card) => (card.kind ? { allowed: true, kind: true } : { allowed: true }) });
  assert.deepEqual(r.cards.map((c) => [c.title, Boolean(c.kind)]), [['Type into element 2', true], ['Type into elements 2', false]]);
  assert.equal(r.acted.length, 3);
});

for (const mode of ['auto', 'accept']) {
  test(`a fields call asks in ${mode} too, and each time again`, async (t) => {
    const r = await run(t, [read, fill, read, fill, read, typeOne()], { mode });
    assert.deepEqual(r.cards.map((c) => c.title), ['Type into elements 2', 'Type into elements 2']);
    assert.equal(r.acted.length, 3);
  });
}

const rule = (effect) => ({ kind: 'domain', effect, pattern: 'forms.example' });
const actions = [read, click, read, typeOne(), read, choose, read, fill];

for (const mode of ['ask', 'auto']) {
  test(`a Never rule for the page's address stops click, type, a list choice and fields (${mode})`, async (t) => {
    const r = await run(t, actions, { mode, rules: [rule('deny')] });
    assert.equal(r.acted.length, 0);
  });
  test(`an Ask rule for the page's address asks before each of them, and a No stops it (${mode})`, async (t) => {
    const r = await run(t, actions, { mode, rules: [rule('ask')], answer: () => ({ allowed: false }) });
    assert.equal(r.acted.length, 0);
    assert.equal(r.cards.length, 4);
    for (const c of r.cards) assert.match(c.detail, /Asked because of your rule/);
  });
}

test('a yes to the Ask rule does not stand in for the card that shows what will be typed', async (t) => {
  const r = await run(t, [read, fill], { rules: [rule('ask')] });
  assert.equal(r.cards.length, 2);
  assert.match(r.cards[1].detail, /"Name": "Ann"/);
  assert.equal(r.acted.length, 1);
});

test('an Allow rule for a website does not take the card away from typing on it', async (t) => {
  const r = await run(t, [read, typeOne()], { rules: [rule('allow')] });
  assert.equal(r.cards.length, 1);
});

test('a page that moved to a site with a Never rule is not acted on again', async (t) => {
  const r = await run(t, [read, click], { movedTo: 'blocked.example', rules: [{ kind: 'domain', effect: 'deny', pattern: 'blocked.example' }] });
  assert.equal(r.acted.length, 1); // the call that found the page had moved; no second one
  assert.equal(r.cards.length, 1); // the click's own card; none asking to do it there
});

const LONG = 'a'.repeat(201);

test('Auto asks before a long text for a site the messages do not name', async (t) => {
  const r = await run(t, [read, typeOne(LONG)], { mode: 'auto' });
  assert.equal(r.cards.length, 1);
  assert.match(r.cards[0].detail, /long text/);
});

test('Auto does not ask for a long text on the site the person named, nor for a short one', async (t) => {
  assert.equal((await run(t, [read, typeOne(LONG)], { mode: 'auto', say: 'fill the form on forms.example' })).cards.length, 0);
  assert.equal((await run(t, [read, typeOne('a'.repeat(200))], { mode: 'auto' })).cards.length, 0);
});

test('Auto asks before a long text after a page from another site was read, also on the named one', async (t) => {
  const r = await run(t, [read, read, typeOne(LONG)], { mode: 'auto', say: 'copy it to forms.example', hosts: ['source.example', 'forms.example'] });
  assert.equal(r.cards.length, 1);
});

test('short pieces on one site add up in a reply: the one that passes 200 asks, and a yes starts the count again', async (t) => {
  const piece = () => typeOne('a'.repeat(80));
  const r = await run(t, [read, piece(), read, piece(), read, piece(), read, piece()], { mode: 'auto' });
  assert.equal(r.cards.length, 1);
  assert.equal(r.acted.length, 4);
  assert.match(r.cards[0].detail, /long text/);
});

test('a no to that card adds nothing to the count', async (t) => {
  const piece = (n) => typeOne('a'.repeat(n));
  const r = await run(t, [read, piece(150), read, piece(80), read, piece(40)], { mode: 'auto', answer: () => ({ allowed: false }) });
  assert.equal(r.cards.length, 1);
  assert.equal(r.acted.length, 2);
});

test('which text counts as long and from elsewhere', () => {
  const at = (more) => longTextElsewhere({ text: LONG, host: 'forms.example', turns: ['open https://www.forms.example/join'], hostsRead: ['forms.example'], ...more });
  assert.equal(at(), false);
  assert.equal(at({ turns: ['open notforms.example'] }), true);
  assert.equal(at({ turns: ['open forms.example.org'] }), true);
  assert.equal(at({ host: null }), true);
  assert.equal(at({ hostsRead: ['forms.example', 'other.example'] }), true);
  assert.equal(at({ text: 'short', turns: [] }), false);
});

test('a paired device is given none of the browser tools', () => {
  for (const d of browserToolDefinitions()) assert.equal(remoteToolBlocked(d.function.name), true, d.function.name);
});
