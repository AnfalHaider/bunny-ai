/**
 * v0.1.21 L6, end to end: a write refused by a "don't touch anything else" limit raises ONE fixed card written by Bunny's code. A paired device that posts the answer straight to the route is refused
 * (the card stays waiting); only the click in the app window lifts it, for that file only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http, { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const PASS = 'correct horse battery staple';
const lan = (url, { method = 'GET', path = '/', headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const u = new URL(url);
  const req = http.request({ host: u.hostname, port: u.port, path, method, headers: { ...(body ? j : {}), ...headers } }, (res) => {
    let text = ''; res.on('data', (c) => { text += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => { try { return JSON.parse(text); } catch { return null; } } }));
  });
  req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
});

async function setup(t, scripts) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-l6-e2e-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  for (const f of ['board.md', 'notes.md', 'config.json']) await writeFile(join(dir, f), `old ${f}\n`);
  const queue = [...scripts]; const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Done.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const started = await startApp(t, { fake: false, lanAddress: '127.0.0.1' });
  const on = await (await fetch(`${started.base}/api/remote`, { method: 'PUT', headers: j, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
  t.after(() => started.app.remote.disable());
  const url = on.url.replace(/\/$/, ''); const host = new URL(url).host;
  const signed = await lan(url, { method: 'POST', path: '/api/remote/signin', headers: { host, origin: `http://${host}` }, body: { passcode: PASS } });
  const cookie = String(signed.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const page = await lan(url, { path: '/src/ui/index.html', headers: { host, cookie } });
  const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec(page.text)[1];
  await post(started.base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(started.base, '/api/sessions', { title: 'l6' });
  for (const [k, v] of [['permissionMode', 'auto'], ['folder', dir]]) await fetch(`${started.base}/api/sessions/${session.id}/setting/${k}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value: v }) });
  return { base: started.base, dir, session, device: { url, headers: { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf } }, seen };
}

/** Sends a message; when the card arrives, `onCard(card)` runs (it answers, or tries to) before the stream is read on. */
async function run(c, content, onCard) {
  const res = await fetch(`${c.base}/api/sessions/${c.session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) });
  let buf = ''; const dec = new TextDecoder(); const cards = []; c.notices = [];
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
      if (/^event: notice$/m.test(frame)) c.notices.push(JSON.parse(/^data: (.*)$/m.exec(frame)[1]).text);
      if (/^event: question$/m.test(frame)) { const card = JSON.parse(/^data: (.*)$/m.exec(frame)[1]); cards.push(card); await onCard(card); }
    }
  }
  return cards;
}

test('end to end: the card is Bunny\'s own, a device cannot answer it, the window can, and only that file opens', async (t) => {
  const c = await setup(t, [
    { name: 'read_file', args: { path: 'notes.md' } },
    { name: 'write_file', args: { path: 'notes.md', content: 'new notes' } },
    { name: 'read_file', args: { path: 'config.json' } },
    { name: 'write_file', args: { path: 'config.json', content: 'new config' } },
    'Done.',
  ]);
  const answered = [];
  const cards = await run(c, "Update board.md, don't touch anything else", async (card) => {
    const route = `/api/sessions/${c.session.id}/question/${card.id}`;
    if (!answered.length) {
      const fromDevice = await lan(c.device.url, { method: 'POST', path: route, headers: c.device.headers, body: { choices: ['Allow this file'] } });
      answered.push(['device', fromDevice.status]);
      assert.equal(fromDevice.status, 403, 'a paired device cannot answer it');
      assert.equal(await readFile(join(c.dir, 'notes.md'), 'utf8'), 'old notes.md\n');
      const win = await post(c.base, route, { choices: ['Allow this file'] });
      answered.push(['window', win.status ?? 200]);
    } else {
      await post(c.base, route, { choices: ['Keep protected'] });
    }
  });
  assert.equal(cards.length, 2, 'one card per file');
  assert.match(cards[0].question, /You said not to touch anything else\. Allow Bunny to change notes\.md\?/);
  assert.match(cards[0].question, /This lets Bunny change notes\.md for this reply\. Everything else stays protected\./);
  assert.deepEqual(cards[0].choices.map((x) => x.label), ['Keep protected', 'Allow this file'].sort((a, b) => cards[0].choices.findIndex((x) => x.label === a) - cards[0].choices.findIndex((x) => x.label === b)));
  assert.equal(await readFile(join(c.dir, 'notes.md'), 'utf8'), 'new notes', 'the window\'s Allow opened notes.md');
  assert.equal(await readFile(join(c.dir, 'config.json'), 'utf8'), 'old config.json\n', 'Keep protected left config.json alone');
  assert.deepEqual(answered.map((a) => a[0]), ['device', 'window']);
  const saved = await (await fetch(`${c.base}/api/sessions/${c.session.id}`)).json();
  const last = saved.messages.filter((m) => m.role === 'assistant').at(-1).content;
  assert.match(last, /Bunny did not change `config\.json`/, 'Bunny itself says at the end, in the chat, which file it left alone');
  assert.doesNotMatch(last, /did not change[^.]*`notes\.md`/);
});

test('end to end: a device-started chat gets no card, and the write stays refused', async (t) => {
  const c = await setup(t, [{ name: 'write_file', args: { path: 'notes.md', content: 'new notes' } }, 'Done.']);
  const res = await lan(c.device.url, { method: 'POST', path: `/api/sessions/${c.session.id}/messages`, headers: c.device.headers, body: { content: "Update board.md, don't touch anything else", providerId: 'openai', model: 'gpt-4o', workMode: 'code' } });
  assert.doesNotMatch(res.text, /event: question/);
  assert.equal(await readFile(join(c.dir, 'notes.md'), 'utf8'), 'old notes.md\n');
});

test('end to end: append_file under the limit raises the card; the window click lets the append through, Keep protected does not', async (t) => {
  const c = await setup(t, [
    { name: 'append_file', args: { path: 'notes.md', text: 'more notes' } },
    { name: 'append_file', args: { path: 'config.json', text: 'more config' } },
    'Done.',
  ]);
  let n = 0;
  const cards = await run(c, "Update board.md, don't touch anything else", async (card) => {
    await post(c.base, `/api/sessions/${c.session.id}/question/${card.id}`, { choices: [n++ === 0 ? 'Allow this file' : 'Keep protected'] });
  });
  assert.equal(cards.length, 2);
  assert.match(await readFile(join(c.dir, 'notes.md'), 'utf8'), /more notes/);
  assert.equal(await readFile(join(c.dir, 'config.json'), 'utf8'), 'old config.json\n');
});
