// A reply that is cut off before a tool is called is not the end (G6a). Invented folder, scripted provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { streamChat } from '../src/server/chat.js';
import { lessThinkingBody } from '../src/providers/thinking.js';
import { startApp, post } from './helpers.js';

const j = { 'content-type': 'application/json' };
const line = (o) => `data: ${JSON.stringify(o)}\n\n`;
const DONE = 'data: [DONE]\n\n';
const cut = (content) => line({ choices: [{ delta: { content }, finish_reason: 'length' }] }) + DONE;
const open = (content) => line({ choices: [{ delta: { content } }] }); // the stream closes: no finish reason, no [DONE]
const bare = (content) => open(content) + DONE; // [DONE] and no finish reason
const said = (content) => line({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + DONE;
const call = (name, args) => line({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c-${name}`, function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }] }) + DONE;
const NOTE = /cut off before a tool was called\. Do the next step now; write a long file in parts: write_file, then append_file\./;
const LINE = /This answer was cut off at the length limit\./;
const tools = [{ type: 'function', function: { name: 'look', parameters: {} } }];

async function direct(frames, extra = {}) {
  const bodies = [];
  const fetchImpl = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(frames[bodies.length - 1] ?? said('end'), { status: 200 });
  };
  let out = '';
  let error = null;
  try {
    for await (const d of streamChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl, tools, runTool: async () => 'seen', retryWaits: [], ...extra })) out += d;
  } catch (err) { error = err; }
  return { bodies, out, error };
}
const goOn = { onCutOff: () => ({ again: true }) };

test('text cut at the limit: the words stay, one note goes to the model, and it goes on', async () => {
  const r = await direct([cut('Now the page. '), call('look', {}), said('Done.')], goOn);
  assert.equal(r.error, null);
  assert.equal(r.bodies.length, 3);
  assert.match(r.bodies[1].messages.at(-1).content, NOTE);
  assert.equal(r.bodies[1].messages.at(-2).content.trim(), 'Now the page.');
  assert.match(r.out, /Now the page\. \n\nDone\./);
});

test('a stream that ends with neither a finish reason nor [DONE] goes on', async () => {
  const r = await direct([open('Now I'), said('Done.')], goOn);
  assert.equal(r.bodies.length, 2);
  assert.match(r.bodies[1].messages.at(-1).content, NOTE);
});

test('[DONE] with no finish reason ends as before, also with no line break after it', async () => {
  for (const frames of [bare('All done.'), open('All done.') + 'data: [DONE]']) {
    const r = await direct([frames], goOn);
    assert.equal(r.bodies.length, 1);
    assert.equal(r.out, 'All done.');
  }
});

test('four cut rounds in a row: the error for running out of room', async () => {
  const r = await direct([cut('a'), cut('b'), cut('c'), cut('d')], goOn);
  assert.equal(r.bodies.length, 4);
  assert.equal(r.error?.code, 'chat.tooLong');
});

test('a round whose calls ran starts the count again', async () => {
  const r = await direct([cut('a'), cut('b'), cut('c'), call('look', {}), cut('d'), said('Done.')], { ...goOn, maxToolRounds: 10 });
  assert.equal(r.error, null);
  assert.equal(r.bodies.length, 6);
});

test('the other answer is one line on the reply, and nothing more is asked', async () => {
  const r = await direct([cut('Half')], { onCutOff: () => ({ line: 'This answer was cut off at the length limit.' }) });
  assert.equal(r.bodies.length, 1);
  assert.match(r.out, /^Half\n\nThis answer was cut off at the length limit\.$/);
});

test('Stop: nothing more is asked', async () => {
  const stop = new AbortController();
  const bodies = [];
  const fetchImpl = async (_u, init) => { bodies.push(JSON.parse(init.body)); return new Response(cut('Half'), { status: 200 }); };
  for await (const _ of streamChat({ baseUrl: 'http://x', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl, tools, runTool: async () => 'seen', signal: stop.signal, ...goOn })) stop.abort();
  assert.equal(bodies.length, 1);
});

test('an error frame in the stream is an error, not a finished reply', async () => {
  const r = await direct([open('Half') + line({ error: { message: 'upstream fell over', code: 502 } }) + DONE], goOn);
  assert.equal(r.bodies.length, 1);
  assert.equal(r.error?.code, 'chat.http');
  assert.equal(r.error?.status, 502);
  assert.match(r.error.message, /upstream fell over/);
});

test('the last round says how it ended', async () => {
  const ends = [];
  await direct([said('ok')], { onFinish: (e) => ends.push(e) });
  await direct([open('ok')], { onFinish: (e) => ends.push(e) });
  assert.equal(ends[0].finish, 'stop');
  assert.equal(ends[1].unended, true);
});

async function app(t, script, { folder = true, settings = null } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-cut-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const seen = [];
  const queue = [...script];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      seen.push(JSON.parse(raw));
      const step = queue.shift() ?? said('Finished.');
      if (step.refuse) { res.writeHead(400, j); res.end(JSON.stringify({ error: { message: step.refuse } })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(step);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  if (settings) await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify(settings) });
  const { body: session } = await post(base, '/api/sessions', { title: 'cut' });
  const patch = (key, value) => fetch(`${base}/api/sessions/${session.id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
  await patch('permissionMode', 'auto');
  if (folder) await patch('folder', dir);
  const res = await fetch(`${base}/api/sessions/${session.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'Build a page', providerId: 'openai', model: 'gpt-4o', ...(folder ? { workMode: 'code' } : {}) }) });
  const stream = await res.text();
  const notices = [...stream.matchAll(/^event: notice\ndata: (.*)$/gm)].map((m) => JSON.parse(m[1]).text);
  const messages = (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).messages;
  return { dir, seen, notices, last: messages.at(-1) };
}

test('with a folder: the cut reply goes on and writes, the person is told, and 16,384 tokens are asked for', async (t) => {
  const c = await app(t, [cut('Now the page. '), call('write_file', { path: 'index.html', content: '<p>hi</p>' }), said('Done.')]);
  assert.equal(await readFile(join(c.dir, 'index.html'), 'utf8'), '<p>hi</p>');
  assert.ok(c.notices.some((n) => /cut off/.test(n)), c.notices.join('|'));
  assert.equal(c.seen[0].max_tokens, 16_384);
  assert.doesNotMatch(c.last.content, LINE);
});

test('without a folder: the one line, no second round, and the limit as before', async (t) => {
  const c = await app(t, [cut('Half')], { folder: false });
  assert.equal(c.seen.length, 1);
  assert.match(c.last.content, LINE);
  assert.equal(c.seen[0].max_tokens, 4096);
});

test("the person's own Max tokens is what is asked for", async (t) => {
  const c = await app(t, [said('ok')], { settings: { maxTokens: 3000 } });
  assert.equal(c.seen[0].max_tokens, 3000);
});

test('a model that refuses the larger limit is asked again with the earlier one', async (t) => {
  const c = await app(t, [{ refuse: 'Invalid max_tokens value, the valid range of max_tokens is [1, 8192]' }, said('ok')]);
  assert.deepEqual(c.seen.map((b) => b.max_tokens), [16_384, 4096]);
  assert.match(c.last.content, /ok/);
});

test('less thinking for the one extra try on the super-vl model', () => {
  const nvidia = 'https://integrate.api.nvidia.com/v1';
  const model = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
  assert.deepEqual(lessThinkingBody('nvidia', nvidia, model), { reasoning_effort: 'low' });
  assert.equal(lessThinkingBody('custom-mine', 'http://127.0.0.1:1/v1', model), null);
});

test('a call cut off by a closed stream is never run: written out or as half an argument', async () => {
  const written = open('<tool_call><function=look><parameter=path>half');
  const native = line({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'look', arguments: '{"path":"ha' } }] } }] });
  for (const frames of [written, native]) {
    let ran = 0;
    const r = await direct([frames, said('Done.')], { ...goOn, runTool: async () => { ran += 1; return 'seen'; } });
    assert.equal(ran, 0);
    assert.equal(r.bodies.length, 2);
    assert.match(r.bodies[1].messages.at(-1).content, /cut off in the middle of a tool call, so that call was NOT run/);
  }
});

test('without a folder: a stream that just closes says the reply was cut off; [DONE] with no finish reason does not', async (t) => {
  const closed = await app(t, [open('Half')], { folder: false });
  assert.equal(closed.seen.length, 1);
  assert.match(closed.last.content, /^Half\s+This reply was cut off\. You can ask Bunny to try again\.$/);
  const ended = await app(t, [bare('Half')], { folder: false });
  assert.equal(ended.last.content.trim(), 'Half');
});
