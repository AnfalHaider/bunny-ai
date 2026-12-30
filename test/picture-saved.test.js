/** Why a picture was not sent is kept with the reply, not only said in a passing notice. Invented picture, scripted model. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('a refused picture: the reply keeps the cause, the number and size, and what may help', { timeout: 30000 }, async (t) => {
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      if (raw.includes('"image_url"')) { res.writeHead(400, j); res.end('{"error":{"message":"image refused"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'I could not see it.' } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const { body: chat } = await post(base, '/api/sessions', { title: 'x', providerId: 'openai', model: 'gpt-4o' });
  const url = `${base}/api/sessions/${chat.id}`;
  await (await fetch(`${url}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'what is this', providerId: 'openai', model: 'gpt-4o', attachments: [{ kind: 'image', name: 'dot.png', mime: 'image/png', data: PIXEL }] }) })).text();
  const reply = (await (await fetch(url)).json()).messages.at(-1);
  assert.match(reply.pictureNote ?? '', /^The picture could not be sent \(HTTP 400; 1 picture, \d+ KB\)\. Another model that reads pictures may take it\.$/);
  assert.doesNotMatch(reply.pictureNote, /iVBOR|image refused/);
});
