/** LOCAL-MODELS T1, T2, T3: every model call is counted while it runs, a stopped Bunny local gives LM-18's sentence and starts nothing, and a call for another local model is refused. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { trackLocalCalls } from '../src/server/localCalls.js';

function service({ base = 'http://127.0.0.1:50000/v1', running = 'qwen3-4b' } = {}) {
  const log = [];
  return { log, ownsAddress: (u) => Boolean(base) && String(u).startsWith(base), runningModelId: () => running, beginCall: () => { log.push('begin'); return () => log.push('end'); }, touch: () => log.push('touch') };
}
const chunks = (list) => async function* () { for (const c of list) yield c; };
const all = async (g) => { const out = []; for await (const c of g) out.push(c); return out; };

test('T1: a call to the running local model is counted from its first chunk to its end, touching the server on every chunk, even when the reader stops early', async () => {
  const lm = service();
  const call = trackLocalCalls({ streamChat: chunks(['a', 'b', 'c']), localModels: lm });
  assert.deepEqual(await all(call({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'qwen3-4b' })), ['a', 'b', 'c']);
  assert.deepEqual(lm.log, ['begin', 'touch', 'touch', 'touch', 'end']);
  lm.log.length = 0;
  for await (const c of call({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'qwen3-4b' })) { if (c === 'a') break; } // the reader gives up: the call still ends
  assert.equal(lm.log.at(-1), 'end');
  lm.log.length = 0;
  const boom = trackLocalCalls({ streamChat: async function* () { yield 'x'; throw new Error('upstream failed'); }, localModels: lm });
  await assert.rejects(all(boom({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'qwen3-4b' })), /upstream failed/);
  assert.equal(lm.log.at(-1), 'end', 'a failed call ends too');
});

test('T2: a scheduled run, a helper or another chat that finds Bunny local stopped (no address) gets LM-18\'s sentence and nothing starts', async () => {
  const lm = service({ base: '' });
  let called = false;
  const call = trackLocalCalls({ streamChat: async function* () { called = true; yield 'x'; }, localModels: lm });
  await assert.rejects(all(call({ baseUrl: '', model: 'qwen3-4b' })), (e) => e.code === 'local.notRunning' && e.message === "Bunny local was stopped, so this run didn't use it.");
  assert.equal(called, false);
  assert.deepEqual(lm.log, []);
});

test('T3: a helper that names another local model than the one that runs is refused, not answered by the running model', async () => {
  const lm = service();
  let called = false;
  const call = trackLocalCalls({ streamChat: async function* () { called = true; yield 'x'; }, localModels: lm });
  await assert.rejects(all(call({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'granite-4.1-3b' })), (e) => e.code === 'local.notRunning' && /running another model/.test(e.message));
  assert.equal(called, false);
});

test('a call to any other provider, and a test-mode call, pass through untouched and are not counted', async () => {
  const lm = service();
  const call = trackLocalCalls({ streamChat: chunks(['a']), localModels: lm });
  assert.deepEqual(await all(call({ baseUrl: 'https://api.example.com/v1', model: 'x' })), ['a']);
  assert.deepEqual(await all(call({ baseUrl: '', model: 'x', fake: true })), ['a']);
  assert.deepEqual(lm.log, []);
});

test('F4: a call to Bunny local waits up to 600 seconds for the first words (it reads the whole prompt first); any other call keeps the person\'s setting', async () => {
  const lm = service();
  const seen = [];
  const call = trackLocalCalls({ streamChat: async function* (opts) { seen.push(opts.waitSeconds); yield 'x'; }, localModels: lm });
  await all(call({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'qwen3-4b', waitSeconds: 30 }));
  await all(call({ baseUrl: 'https://api.example.com/v1', model: 'x', waitSeconds: 30 }));
  await all(call({ baseUrl: '', model: 'x', fake: true, waitSeconds: 30 }));
  assert.deepEqual(seen, [600, 30, 30]);
});

test('F4: stop still ends a local call that is waiting', async () => {
  const lm = service();
  const ctl = new AbortController();
  const call = trackLocalCalls({ streamChat: async function* (opts) { await new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(new Error('stopped')))); yield 'x'; }, localModels: lm });
  const run = all(call({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'qwen3-4b', waitSeconds: 30, signal: ctl.signal }));
  setTimeout(() => ctl.abort(), 20);
  await assert.rejects(run, /stopped/);
  assert.equal(lm.log.at(-1), 'end');
});

test('only a call to Bunny local\'s own address is given the fetch without the 300-second give-up; every other call keeps what it had', async () => {
  const lm = service();
  const seen = [];
  const mine = async () => 'x';
  const call = trackLocalCalls({ streamChat: async function* (opts) { seen.push(opts.fetchImpl); yield 'x'; }, localModels: lm });
  await all(call({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'qwen3-4b' }));
  await all(call({ baseUrl: 'https://api.example.com/v1', model: 'x', fetchImpl: mine }));
  await all(call({ baseUrl: 'https://api.example.com/v1', model: 'x' }));
  assert.equal(typeof seen[0], 'function');
  await assert.rejects(seen[0]('http://127.0.0.1:50001/v1/chat/completions', { method: 'POST', body: '{}' }), TypeError); // pinned to the runner's own port (50000 here)
  await assert.rejects(seen[0]('http://127.0.0.1:50000.example.com/x'), TypeError);
  assert.equal(seen[1], mine);
  assert.equal(seen[2], undefined);
});

test('a call to Bunny local is not retried when it stalls, and a stall says what happened in plain words; other calls keep their own behaviour and errors', async () => {
  const lm = service();
  const seen = [];
  const stall = Object.assign(new Error('The provider did not answer in time'), { code: 'chat.stalled' });
  const call = trackLocalCalls({ streamChat: async function* (opts) { seen.push(opts.retryWaits); throw stall; }, localModels: lm });
  await assert.rejects(all(call({ baseUrl: 'http://127.0.0.1:50000/v1', model: 'qwen3-4b' })), (e) => e.code === 'local.stalled' && e.message === 'The model on this PC was still reading after 10 minutes. Try a shorter chat or a smaller model.');
  await assert.rejects(all(call({ baseUrl: 'https://api.example.com/v1', model: 'x' })), (e) => e === stall);
  assert.deepEqual(seen, [[], undefined]);
});

test('through the real streamChat: a stall in a later round (after a tool step) is tried once and ends with the plain words; an online provider keeps its own retries', async () => {
  const { createServer } = await import('node:http');
  const { streamChat } = await import('../src/server/chat.js');
  const line = (o) => `data: ${JSON.stringify(o)}\n\n`;
  const callFrame = line({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'look', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n';
  let requests = 0; const sockets = new Set();
  const srv = createServer((req, res) => { req.resume(); req.on('end', () => { requests += 1; if (requests === 1) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(callFrame); } /* every later request is never answered */ }); });
  srv.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/v1`;
  const lm = service({ base });
  const call = trackLocalCalls({ streamChat, localModels: lm });
  const tools = [{ type: 'function', function: { name: 'look', parameters: {} } }];
  const run = (b, extra = {}) => all(call({ baseUrl: b, model: 'qwen3-4b', messages: [{ role: 'user', content: 'hi' }], tools, runTool: async () => 'seen', stallMs: 400, sleep: async () => {}, ...extra }));
  try {
    await assert.rejects(run(base), (e) => e.code === 'local.stalled' && /still reading after 10 minutes/.test(e.message));
    assert.equal(requests, 2, 'one request for the tool step and one, only one, for the round that stalled');
    // the same stall against an address that is not Bunny local's own keeps the ordinary retries (fetchImpl is the same real server, so only the options differ)
    requests = 0;
    const other = base.replace('127.0.0.1', 'localhost');
    await assert.rejects(run(other, { fetchImpl: (u, init) => fetch(String(u).replace('localhost', '127.0.0.1'), init), retryWaits: [1, 1, 1] }), (e) => e.code === 'chat.stalled');
    assert.ok(requests > 2, `online providers still retry (${requests})`);
  } finally { for (const s of sockets) s.destroy(); srv.close(); }
});
