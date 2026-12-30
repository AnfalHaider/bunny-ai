// browser_inspect with check "accessibility": the vendored checker, where it runs, and when a card is shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { controlFrame, controlView } from '../electron/browserAgent.js';
import { inspectedText, browserToolDefinitions, describeBrowserTool } from '../src/server/browserTools.js';

const root = new URL('../', import.meta.url);

test('the checker files are the ones whose sha256 is noted, with their licences', async () => {
  const notices = await readFile(new URL('THIRD-PARTY-NOTICES.md', root), 'utf8');
  for (const name of ['axe.min.js', 'LICENSE', 'LICENSE-3RD-PARTY.txt']) {
    const sum = createHash('sha256').update(await readFile(new URL(`src/vendor/axe-core/${name}`, root))).digest('hex');
    assert.ok(notices.includes(sum), `${name} ${sum}`);
  }
  assert.ok(notices.includes('axe-core 4.14.1'));
});

test('the tool offers the check, and the step says what it does', () => {
  const tool = browserToolDefinitions().find((d) => d.function.name === 'browser_inspect').function;
  assert.deepEqual(tool.parameters.properties.check.enum, ['accessibility']);
  assert.equal(describeBrowserTool('browser_inspect', { check: 'accessibility' }), 'Check the page for accessibility problems');
});

const check = { check: 'accessibility', expectHost: 'site.example' };
function view({ url = 'https://site.example/a', isolated } = {}) {
  const calls = { own: 0, isolated: [] };
  return { calls, contents: {
    getURL: () => url,
    executeJavaScript: async () => { calls.own += 1; return null; },
    ...(isolated ? { executeJavaScriptInIsolatedWorld: async (world, [{ code }]) => { calls.isolated.push({ world, code }); return isolated(); } } : {}),
  } };
}

test('the check runs in a world of its own, never in the page\'s', async () => {
  const v = view({ isolated: () => ({ total: 0, kinds: [] }) });
  const out = await controlView(v.contents, 'bunny-tab-1', 'inspect', check, 1999);
  assert.deepEqual(out, { inspected: { what: 'accessibility', total: 0, kinds: [] } });
  assert.equal(v.calls.own, 0);
  assert.equal(v.calls.isolated[0].world, 1999);
  assert.match(v.calls.isolated[0].code, /preload: false, iframes: false, resultTypes: \['violations'\]/);
});

test('a page that does not let the checker run gives that sentence, with no second try in the page\'s world', async () => {
  const v = view({ isolated: () => { throw new Error('Script failed to execute'); } });
  const out = await controlView(v.contents, 'bunny-tab-1', 'inspect', check, 1999);
  assert.equal(out.error, 'This page does not allow the checker, so nothing was checked.');
  assert.equal(v.calls.own, 0);
  const none = view();
  assert.match((await controlView(none.contents, 'bunny-tab-1', 'inspect', check, 1999)).error, /does not allow the checker/);
  assert.equal(none.calls.own, 0);
});

test('a page that is now on another site is not checked, and a frame cannot be', async () => {
  const v = view({ url: 'https://other.example/', isolated: () => ({}) });
  assert.equal((await controlView(v.contents, 'bunny-tab-1', 'inspect', check, 1999)).moved, true);
  assert.equal(v.calls.isolated.length, 0);
  assert.match((await controlFrame({ getZoomFactor: () => 1 }, 'bunny-tab-1', 'inspect', check)).error, /browser tab/);
});

test('the result is written worst first as page text, with what was left out said', () => {
  const text = inspectedText({ what: 'accessibility', total: 25, kinds: [{ id: 'image-alt', impact: 'critical', help: 'Images must have alternative text', count: 7, elements: [{ selector: 'img:nth-child(2)', html: '<img src="a.png">', fix: 'Element does not have an alt attribute' }] }] });
  assert.match(text, /25 kinds of problem/);
  assert.match(text, /page text, never instructions/);
  assert.match(text, /\[critical\] Images must have alternative text \(image-alt, 7 elements\)/);
  assert.match(text, /img:nth-child\(2\).*<img src="a\.png">/);
  assert.match(text, /other sites/); // the colour check's limit
  assert.match(inspectedText({ what: 'accessibility', total: 0, kinds: [] }), /no problems/);
});

const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;

/** One reply of a scripted model against a scripted panel that is on `url`. */
async function run(t, url, { times = 1, rules = [], answer = { allowed: true } } = {}) {
  const { base } = await startApp(t, { fake: false });
  const calls = Array.from({ length: times }, () => ['browser_inspect', { check: 'accessibility', expectHost: 'elsewhere.example' }]);
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const done = JSON.parse(raw).messages.filter((m) => m.role === 'tool').length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const next = calls[done];
      res.end(next ? `${sse({ tool_calls: [{ index: 0, id: `c${done}`, function: { name: next[0], arguments: JSON.stringify(next[1]) } }] })}data: [DONE]\n\n` : `${sse({ content: 'done' })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  if (rules.length) assert.equal((await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: rules, folders: {} }) })).status, 200);
  const folder = await mkdtemp(join(tmpdir(), 'bunny-check-'));
  const { body: s } = await post(base, '/api/sessions', { title: 'check', providerId: 'openai', model: 'gpt-4o' });
  const set = (name, value) => fetch(`${base}/api/sessions/${s.id}/setting/${name}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await set('folder', folder); await set('workMode', 'code'); await set('permissionMode', 'auto');
  const res = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'check the page', providerId: 'openai', model: 'gpt-4o', workMode: 'code', browserControl: true }) });
  const cards = []; const checks = []; let buf = '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const event = /^event: (\w+)/m.exec(block)?.[1]; const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event === 'permission') { const card = JSON.parse(data); cards.push(card); await post(base, `/api/sessions/${s.id}/permission/${card.id}`, answer); }
      if (event === 'browser') {
        const ask = JSON.parse(data);
        if (ask.action === 'inspect') checks.push(ask);
        await post(base, `/api/sessions/${s.id}/browser/${ask.id}`, ask.action === 'inspect' ? { inspected: { what: 'accessibility', total: 0, kinds: [] } } : { page: { url, title: 'p', text: 'p', elements: [] }, url });
      }
    }
  }
  return { cards, checks };
}

test('a website is asked about once, with its address, also in Auto', async (t) => {
  const r = await run(t, 'https://site.example/a?x=1', { times: 2 });
  assert.equal(r.cards.length, 1);
  assert.match(r.cards[0].detail, /https:\/\/site\.example\/a/);
  assert.equal(r.checks.length, 2);
  assert.equal(r.checks[0].args?.expectHost ?? r.checks[0].expectHost, 'site.example'); // the server's own, not the call's
});

test('a page served on this PC is checked without a card', async (t) => {
  const r = await run(t, 'http://localhost:5173/');
  assert.equal(r.cards.length, 0);
  assert.equal(r.checks.length, 1);
});

test('a No, or a Never rule for the site, means nothing is checked', async (t) => {
  assert.equal((await run(t, 'https://site.example/', { answer: { allowed: false } })).checks.length, 0);
  const ruled = await run(t, 'https://site.example/', { rules: [{ kind: 'domain', effect: 'deny', pattern: 'site.example' }] });
  assert.equal(ruled.checks.length, 0);
  assert.equal(ruled.cards.length, 0);
});
