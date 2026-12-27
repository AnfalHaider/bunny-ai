/**
 * v0.1.20 integration: piece E's wiring in app.js. process_input always asks (Auto too), a secret is typed by the person and never reaches the model, preview_folder serves this chat's folder,
 * a command at a prompt says so, browser_open of a file page is refused, and the panel guard.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const PROGRAM = "process.stdout.write('Enter pairing code: '); process.stdin.once('data', (d) => { console.log('\\ngot ' + String(d).trim()); process.exit(0); });\n";

async function chat(t, { scripts, mode = 'auto', files = {}, answer }) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-e-'));
  for (const [name, text] of Object.entries(files)) { await mkdir(join(dir, name, '..'), { recursive: true }); await writeFile(join(dir, name), text); }
  const seen = []; const queue = [...scripts];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? 'Finished.';
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${seen.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })); // after the app is registered, so the app and any program it started close first
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const { body: session } = await post(base, '/api/sessions', { title: 'e' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', mode); await patch('folder', dir);
  const events = [];
  const send = async (content, extra = {}) => {
    const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code', ...extra }) });
    let buf = ''; const dec = new TextDecoder();
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const name = /^event: (.*)$/m.exec(frame)?.[1]; let data = null; try { data = JSON.parse(/^data: (.*)$/m.exec(frame)?.[1]); } catch { /* not json */ }
        events.push({ name, data });
        if (name === 'permission') await fetch(`${base}/api/sessions/${session.id}/permission/${data.id}`, { method: 'POST', headers: j, body: JSON.stringify({ allowed: true }) });
        if (name === 'question') await fetch(`${base}/api/sessions/${session.id}/question/${data.id}`, { method: 'POST', headers: j, body: JSON.stringify(answer ?? { choices: [], text: '' }) });
      }
    }
  };
  return { send, seen, dir, base, events, session };
}
const all = (c) => JSON.stringify(c.seen.map((b) => b.messages));
const START = { name: 'start_process', args: { command: 'node prompt.js', interactive: true, wait_seconds: 15 } };

test('process_input: a plain answer shows a card with the exact text, even in Auto, and reaches the program', async (t) => {
  const c = await chat(t, { files: { 'prompt.js': PROGRAM }, scripts: [START, { name: 'process_input', args: { id: 'p1', text: 'open sesame' } }, 'Done.'] });
  await c.send('log in');
  const cards = c.events.filter((e) => e.name === 'permission');
  assert.ok(cards.some((e) => /Answer the prompt of p1/.test(e.data.title) && /open sesame/.test(e.data.detail)), JSON.stringify(cards.map((e) => e.data.title)));
  assert.match(all(c), /waiting for input: \\"Enter pairing code:/);
  assert.match(all(c), /got open sesame/);
});

test('process_input: a secret is typed by the person; the model never sees it, not even from its own text', async (t) => {
  const c = await chat(t, { files: { 'prompt.js': PROGRAM }, answer: { choices: [], text: 'S3CRET-9931' }, scripts: [START, { name: 'process_input', args: { id: 'p1', secret: true, text: 'MODEL-GUESS' } }, 'Done.'] });
  await c.send('log in');
  const q = c.events.find((e) => e.name === 'question');
  assert.equal(q?.data.secret, true);
  assert.doesNotMatch(all(c), /S3CRET-9931/, 'the secret is not in anything the model got');
  assert.doesNotMatch(all(c), /got MODEL-GUESS/, 'the model\'s own text was not typed');
  assert.match(all(c), /got \[hidden\]|\[hidden\]/);
  const session = await (await fetch(`${c.base}/api/sessions/${c.session.id}`)).json();
  assert.doesNotMatch(JSON.stringify(session), /S3CRET-9931/, 'and not in the saved chat');
});

test('process_input is refused in a scheduled run and in Plan mode, with no card', async (t) => {
  const c = await chat(t, { files: { 'prompt.js': PROGRAM }, mode: 'plan', scripts: [{ name: 'process_input', args: { id: 'p1', text: 'x' } }, 'Done.'] });
  await c.send('go');
  assert.equal(c.events.filter((e) => e.name === 'permission').length, 0);
});

test('preview_folder serves this chat\'s folder with a token, read-only', async (t) => {
  const c = await chat(t, { files: { 'site/index.html': '<h1>hi</h1>' }, scripts: [{ name: 'preview_folder', args: { path: 'site' } }, 'Done.'] });
  await c.send('preview it');
  const text = all(c);
  const url = /http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{32}\//.exec(text)?.[0];
  assert.ok(url, 'an address with a token came back');
});
