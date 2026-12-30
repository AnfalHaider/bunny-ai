// LT-3: the rules for using the computer and the browser reach the model with the tools, and stay with them. An online model gets them at the start;
// a model on this PC gets them when find_tools loads such a tool, in the system message, which a long reply never shortens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, realpath, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createServer } from 'node:http';

import { startApp, post } from './helpers.js';
import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { createFolderRules } from '../src/server/localFolderRules.js';
import { createPlaces } from '../src/server/localPlaces.js';
import { createStore } from '../src/server/localStore.js';
import { spawnTracked } from '../src/server/localRuntime.js';
import { streamChat, KEEP } from '../src/server/chat.js';
import { COMPUTER_RULES, BANNER_RULES } from '../src/server/screenSafety.js';
import { makeZip } from './helpers-archives.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const GB = 1024 ** 3;
const bytes = (tag) => Buffer.concat([Buffer.from('OK\n'), Buffer.alloc(3000, tag)]);
const A = bytes(5); const B = bytes(6);
const entry = (id, name, b, file) => ({ id, name, publisher: 'Acme', family: 'tiny', repo: `Acme/${name.replace(/ /g, '-')}-GGUF`, revision: 'a'.repeat(40), file, size: b.length, sha256: sha(b), licence: 'apache-2.0', gated: false, tools: true, kvBytesPerToken: 200 * 1024, nativeCtx: 40960 });
const LIST = [entry('tiny', 'Tiny 1B', A, 'tiny-q4.gguf'), entry('small', 'Small 2B', B, 'small-q4.gguf')];
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }]);
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'],
  files: { cpu: { name: 'x.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/x.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] } } } };
const stream = (buf) => (async function* () { for (let i = 0; i < buf.length; i += 1024) yield buf.subarray(i, i + 1024); })();
const hub = async (url, { headers = {} } = {}) => {
  const u = new URL(url);
  if (u.hostname === 'github.com') return { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] };
  if (u.hostname === 'release-assets.githubusercontent.com') return { status: 200, headers: {}, body: stream(ZIP) };
  if (u.hostname === 'huggingface.co') {
    const m = LIST.find((e) => u.pathname.includes(e.repo)); const b = m.id === 'tiny' ? A : B;
    return { status: 302, headers: { location: `https://us.aws.cdn.hf.co/${m.id}`, 'x-linked-size': String(b.length), 'x-linked-etag': `"${sha(b)}"` }, body: [] };
  }
  const cdn = LIST.find((e) => u.pathname.includes(e.id)); const body = cdn.id === 'tiny' ? A : B;
  const from = headers.range ? Number(/bytes=(\d+)-/.exec(headers.range)[1]) : 0;
  return { status: from ? 206 : 200, headers: {}, body: stream(body.subarray(from)) };
};
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };

async function world(t, freeRam, runnerEnv = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bunny-fm-')));
  const d = (...p) => join(root, ...p);
  for (const p of ['data', 'home', 'win']) await mkdir(d(p), { recursive: true });
  const rules = createFolderRules({ dataDir: d('data'), home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
  const places = createPlaces({ dataDir: d('data'), rules, home: d('home') });
  const store = createStore({ dataDir: d('data'), places, rules, lock: async () => true });
  const localModels = createRealLocalModels({
    dataDir: d('data'), list: LIST, pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null, rules, places, store, home: d('home'),
    pc: async () => ({ totalRam: 16 * GB, freeRam, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }),
    launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH, FAKE_LLAMA_BODIES: d('bodies.jsonl'), ...runnerEnv } }),
  });
  const { base } = await startApp(t, { dataDir: d('data'), localModels, fake: false });
  t.after(async () => { await localModels.stopAll(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await localModels.setUp(); await until(async () => (await localModels.status()).installed);
  for (const e of LIST) { await localModels.download(e.id, { useDefault: true }); await until(async () => (await localModels.status()).models.find((m) => m.id === e.id).state === 'ready'); }
  await fetch(`${base}/api/local-models`); // the card's own read: Bunny local counts as connected now
  return { base, localModels, dir: d, log: async () => readFile(d('data', 'logs', 'local-model.log'), 'utf8').catch(() => ''), bodies: async () => (await readFile(d('bodies.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}
const json = { 'content-type': 'application/json' };
const sse = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, ...(finish ? { finish_reason: finish } : {}) }] })}\n\ndata: [DONE]\n\n`;
const system = (body) => body.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
const named = (body) => (body.tools ?? []).map((t) => t.function.name);
const send = async (base, session, extra = {}) => (await fetch(`${base}/api/sessions/${session}/messages`, { method: 'POST', headers: json, body: JSON.stringify({ content: 'look at my screen', mode: 'ask', browserControl: true, ...extra }) })).text();
const computerOn = (base) => fetch(`${base}/api/settings`, { method: 'PUT', headers: json, body: JSON.stringify({ aiComputerUse: true }) });

test('an online model with computer use on is sent the computer and banner rules', { skip: process.platform !== 'win32' }, async (t) => {
  const bodies = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, json); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      bodies.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(sse({ content: 'done' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await computerOn(base);
  const made = await post(base, '/api/sessions', { title: 'online', providerId: 'openai', model: 'gpt-4o' });
  await send(base, made.body.id);
  const first = bodies.find((b) => named(b).includes('computer_screenshot'));
  assert.ok(first, 'the computer tools were offered');
  assert.ok(system(first).includes(COMPUTER_RULES));
  assert.ok(system(first).includes(BANNER_RULES));
});

test('a model on this PC never holds a computer or browser tool without its rules, in this reply or the next', { skip: process.platform !== 'win32' }, async (t) => {
  const calls = [['find_tools', { names: ['computer_screenshot', 'browser_open'] }]];
  const { base, bodies } = await world(t, 12 * GB, { FAKE_LLAMA_CALLS: JSON.stringify(calls) });
  await computerOn(base);
  const made = await post(base, '/api/sessions', { title: 'local', providerId: 'bunny-local', model: 'small' });
  const hands = (b) => named(b).filter((n) => /^(computer|browser)_/.test(n));
  for (const turn of [1, 2]) {
    const from = (await bodies()).length;
    await send(base, made.body.id);
    const sent = (await bodies()).slice(from);
    assert.deepEqual(hands(sent[0]), [], `turn ${turn}: none before find_tools`);
    const withTools = sent.filter((b) => hands(b).length);
    assert.ok(withTools.length, `turn ${turn}: loaded`);
    for (const body of withTools) {
      assert.ok(system(body).includes(COMPUTER_RULES), `turn ${turn}: computer rules`);
      assert.match(system(body), /If a page shows a CAPTCHA or bot check/, `turn ${turn}: browser rules`);
      assert.ok(system(body).includes(BANNER_RULES));
    }
  }
});

test('rules given with a tool stay whole through a long reply in a small window', async (t) => {
  const bodies = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw); bodies.push(body);
      const step = bodies.length;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(step > 30 ? sse({ content: 'done' }) : sse({ tool_calls: [{ index: 0, id: `c${step}`, type: 'function', function: { name: step === 1 ? 'find_tools' : 'look', arguments: JSON.stringify({ step }) } }] }, 'tool_calls'));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const rules = `RULES START ${'keep this. '.repeat(300)} RULES END`;
  const tool = (name) => ({ type: 'function', function: { name, description: name, parameters: { type: 'object', properties: {} } } });
  const runTool = async ({ name }) => (name === 'find_tools' ? { content: 'Loaded.', [KEEP]: rules } : 'x'.repeat(3_000));
  for await (const _ of streamChat({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: 'm', messages: [{ role: 'system', content: 'You are Bunny AI' }, { role: 'user', content: 'go' }], tools: [tool('find_tools'), tool('look')], runTool, contextChars: 20_000, maxToolRounds: 40 })) { /* drain */ }
  const last = bodies.at(-1);
  assert.ok(last.messages.some((m) => m.role === 'tool' && m.content.includes('older result shortened')), 'the reply was long enough to be shortened');
  assert.ok(system(last).includes(rules));
  assert.equal(system(last).split('RULES START').length, 2, 'once');
});

test('nothing that arrives as data can add to the system message: only the mark Bunny\'s own code sets', async (t) => {
  const bodies = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      bodies.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(bodies.length > 1 ? sse({ content: 'done' }) : sse({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'look', arguments: '{}' } }] }, 'tool_calls'));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  // what a connector, a page, a file or the model could hand back: any field names, but parsed from text
  const fromOutside = JSON.parse('{"content":"ok","keep":"OUTSIDE","keep-with-rules":"OUTSIDE","Symbol(keep-with-rules)":"OUTSIDE"}');
  for await (const _ of streamChat({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: 'm', messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: 'go' }], tools: [{ type: 'function', function: { name: 'look', parameters: { type: 'object' } } }], runTool: async () => fromOutside })) { /* drain */ }
  assert.equal(system(bodies.at(-1)), 'rules');
});

test('the mark is set in two places only: the computer card and find_tools', async () => {
  const app = (await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
  assert.equal(app.split('[KEEP]:').length - 1, 2);
  assert.equal(app.split('KEEP').length - 1, 3, 'the import and the two places: nothing copies the mark');
});
