/**
 * A chat counts as answering until its reply is saved: a page whose connection broke reads the chat once it stops
 * answering, and must find the part that was written. The save of that part is held here, to look in between.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { createRequire, syncBuiltinESMExports } from 'node:module';

const fsp = createRequire(import.meta.url)('node:fs/promises');
const realWriteFile = fsp.writeFile;
let release;
let held;
const holding = new Promise((resolve) => { held = resolve; });
const gate = new Promise((resolve) => { release = resolve; });
fsp.writeFile = async (file, data, ...rest) => {
  if (String(data).includes('"kind": "partial"')) { held(); await gate; }
  return realWriteFile(file, data, ...rest);
};
syncBuiltinESMExports();
const { startApp, json, post } = await import('./helpers.js'); // after the wrap: the app takes the held writeFile

/** A model that says one thing and never ends. */
async function endless(t) {
  const server = createServer((req, res) => {
    if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'm' }] })); }
    req.resume();
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Half an answer.' } }] })}\n\n`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}/v1`;
}

test('after the connection drops, the chat is answering until the part that was written is saved', { timeout: 20_000 }, async (t) => {
  t.after(() => release());
  const { base } = await startApp(t);
  const { body: made } = await post(base, '/api/providers/custom', { name: 'Endless', baseUrl: await endless(t) });
  const { body: chat } = await post(base, '/api/sessions', {});
  const providerId = made.id ?? made.provider?.id;
  assert.ok(providerId, JSON.stringify(made));

  await new Promise((resolve, reject) => {
    const sent = request(`${base}/api/sessions/${chat.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let seen = '';
      res.on('data', (chunk) => { seen += chunk; if (seen.includes('Half an answer.')) { sent.destroy(); resolve(); } });
    });
    sent.on('error', reject);
    sent.end(JSON.stringify({ content: 'a question', providerId, model: 'm' }));
  });
  await holding;

  const read = async () => (await json(base, `/api/sessions/${chat.id}`)).body;
  assert.equal((await read()).answering, true, 'the part is not saved yet');
  release();
  let after = await read();
  for (let i = 0; after.answering && i < 100; i += 1) { await new Promise((r) => setTimeout(r, 50)); after = await read(); }
  assert.equal(after.answering, undefined);
  assert.ok(after.messages.some((m) => m.role === 'assistant' && String(m.content).includes('Half an answer.')), 'the read that says finished has the part');
});
