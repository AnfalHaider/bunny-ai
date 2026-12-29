/**
 * F3: "chat only" means no tools. A local model that Bunny marks chat only (its context is below 16384, or an own file whose "Use tools with this model" box is not ticked) gets no tools in the request;
 * with the box ticked and room for 16384 the tools go. The real service, real runtime and real chat route with a stand-in llama-server that keeps the request bodies.
 */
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

async function world(t, freeRam) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bunny-fm-')));
  const d = (...p) => join(root, ...p);
  for (const p of ['data', 'home', 'win']) await mkdir(d(p), { recursive: true });
  const rules = createFolderRules({ dataDir: d('data'), home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
  const places = createPlaces({ dataDir: d('data'), rules, home: d('home') });
  const store = createStore({ dataDir: d('data'), places, rules, lock: async () => true });
  const localModels = createRealLocalModels({
    dataDir: d('data'), list: LIST, pins: PINS, fetchImpl: hub, trial: async () => true, gpuInfo: async () => null, rules, places, store, home: d('home'),
    pc: async () => ({ totalRam: 16 * GB, freeRam, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }),
    launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH, FAKE_LLAMA_BODIES: d('bodies.jsonl') } }),
  });
  const { base } = await startApp(t, { dataDir: d('data'), localModels, fake: false });
  t.after(async () => { await localModels.stopAll(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await localModels.setUp(); await until(async () => (await localModels.status()).installed);
  for (const e of LIST) { await localModels.download(e.id, { useDefault: true }); await until(async () => (await localModels.status()).models.find((m) => m.id === e.id).state === 'ready'); }
  await fetch(`${base}/api/local-models`); // the card's own read: Bunny local counts as connected now
  return { base, localModels, bodies: async () => (await readFile(d('bodies.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}
async function say(base, model, content) {
  const made = await post(base, '/api/sessions', { title: 'local', providerId: 'bunny-local', model });
  const res = await fetch(`${base}/api/sessions/${made.body.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, mode: 'ask' }) });
  return { status: res.status, text: await res.text() };
}

test('F3: a model that is chat only on this PC (the context is under 16384) gets no tools in the request; the person is not told in an error', async (t) => {
  const { base, localModels, bodies } = await world(t, 4.6 * GB); // 16384 is too big here, 8192 fits: chat only
  const picked = (await localModels.pickerModels()).find((m) => m.id === 'small');
  assert.equal(picked.toolsOk, false);
  assert.equal(picked.contextLength, 8192);
  const got = await say(base, 'small', 'hello');
  assert.match(got.text, /hello from the stand-in/);
  const sent = await bodies();
  assert.equal(sent.length >= 1, true);
  for (const body of sent) {
    assert.ok(!body.tools || body.tools.length === 0, `no tools: ${JSON.stringify(body.tools)?.slice(0, 80)}`);
    assert.ok(!body.tool_choice);
  }
});

test('F3: with room for 16384 or more the same model gets its tools', async (t) => {
  const { base, localModels, bodies } = await world(t, 12 * GB);
  const picked = (await localModels.pickerModels()).find((m) => m.id === 'small');
  assert.equal(picked.toolsOk, true);
  assert.ok(picked.contextLength >= 16384);
  const got = await say(base, 'small', 'hello');
  assert.match(got.text, /hello from the stand-in/);
  const sent = await bodies();
  assert.ok(sent.some((b) => Array.isArray(b.tools) && b.tools.length > 0), 'tools were sent');
});

test('F3 fails closed: when the list lookup for a local model fails, or the model is not in it, no tools are sent', async (t) => {
  const { base, localModels, bodies } = await world(t, 12 * GB); // room for tools: they would be sent if the lookup worked
  const real = localModels.pickerModels.bind(localModels);
  let failing = false;
  localModels.pickerModels = async (...a) => { if (failing) throw new Error('the list could not be read'); return real(...a); };
  const made = await post(base, '/api/sessions', { title: 'local', providerId: 'bunny-local', model: 'small' });
  failing = true;
  const res = await fetch(`${base}/api/sessions/${made.body.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'hello', mode: 'ask' }) });
  await res.text();
  failing = false;
  const sent = await bodies();
  assert.ok(sent.length >= 1, 'the model was still asked: a lookup that fails does not stop the chat');
  for (const body of sent) assert.ok(!body.tools || body.tools.length === 0, `no tools: ${JSON.stringify(body.tools)?.slice(0, 80)}`);
});

const put = async (base, path, body) => (await fetch(`${base}${path}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status;
const systemText = (body) => body.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
const DATE_ONLY = /Today is \w+,? \d{1,2} \w+ \d{4}\. /;
const CLOCK = /Today is [^.]*\d\d:\d\d/;
async function person(base) {
  assert.equal(await put(base, '/api/settings', { callName: 'Sam', instructions: 'Always answer in French.' }), 200);
  assert.equal((await post(base, '/api/memory', { text: 'I keep bees' })).status < 300, true);
}
async function ask(base, model, content, extra = {}) {
  const made = await post(base, '/api/sessions', { title: 'local', providerId: 'bunny-local', model });
  const res = await fetch(`${base}/api/sessions/${made.body.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, mode: 'ask', ...extra }) });
  return res.text();
}

test('a chat-only local model gets one short system text of Bunny\'s own (date without the clock, the name, what it cannot do) and the person\'s instructions and memory; nothing that speaks of tools', async (t) => {
  const { base, bodies } = await world(t, 4.6 * GB);
  await person(base);
  await ask(base, 'small', 'what is a hive?', { job: 'research' });
  const sent = await bodies();
  assert.ok(sent.length >= 1);
  const text = systemText(sent[0]);
  assert.match(text, DATE_ONLY);
  assert.doesNotMatch(text, CLOCK);
  assert.match(text, /likes to be called Sam\./);
  assert.match(text, /You are Bunny AI\. You have no tools: you cannot search, read pages or files, run commands, save anything or check anything\./);
  assert.match(text, /Do not say you will look up, check or verify something first\./);
  assert.match(text, /Never claim you did something you did not do\./);
  assert.match(text, /Always answer in French\./, 'the person\'s instructions stay');
  assert.match(text, /I keep bees/, 'saved memory stays');
  for (const gone of [/Use your tools/, /request_capability/, /Mode: /, /Job: research/, /No tools are available in this reply/, /Effort: /, /ask_user/, /artifact/i, /browser/i, /connector/i, /plugin/i]) assert.doesNotMatch(text, gone);
  assert.ok(text.length < 1500, `short: ${text.length}`);
});

test('a local model with tools keeps the full system text, with the date and no clock', async (t) => {
  const { base, bodies } = await world(t, 12 * GB);
  await ask(base, 'small', 'hello');
  const text = systemText((await bodies())[0]);
  assert.match(text, /Use your tools instead of guessing/);
  assert.match(text, DATE_ONLY);
  assert.doesNotMatch(text, CLOCK);
});

test('an online model\'s system text still carries the time of day', async (t) => {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (!req.url.endsWith('/chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'rich' }] })); }
      seen.push(JSON.parse(raw));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false, discover: async () => [{ id: 'rich' }] });
  const made = await post(base, '/api/providers/custom', { name: 'Scripted', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const provider = (await (await fetch(`${base}/api/providers`)).json()).find((p) => p.name === 'Scripted');
  assert.ok(provider, JSON.stringify(made.body));
  const chat = await post(base, '/api/sessions', { title: 'online', providerId: provider.id, model: 'rich' });
  await (await fetch(`${base}/api/sessions/${chat.body.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'hello', mode: 'ask' }) })).text();
  assert.match(systemText(seen[0]), /Today is \w+,? \d{1,2} \w+ \d{4}, \d\d:\d\d \(/);
});
