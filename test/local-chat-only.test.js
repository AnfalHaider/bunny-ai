/**
 * F3: "chat only" means no tools. A local model that Bunny marks chat only (its context is below 16384, or an own file whose "Use tools with this model" box is not ticked) gets no tools in the request;
 * with the box ticked and room for 16384 the tools go. The real service, real runtime and real chat route with a stand-in llama-server that keeps the request bodies.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, realpath, readFile, writeFile } from 'node:fs/promises';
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
import { createSessionStore } from '../src/server/sessions.js';
import { makeZip } from './helpers-archives.js';
import { makeGguf } from './helpers-gguf.js';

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
  assert.match(text, /If you cannot do something that was asked, say so\./);
  assert.match(text, FILES_WORDS);
  assert.match(text, /Do not say you will look up, check or verify something first\./);
  assert.match(text, /Never claim you did something you did not do\./);
  assert.match(text, /Always answer in French\./, 'the person\'s instructions stay');
  assert.match(text, /I keep bees/, 'saved memory stays');
  for (const gone of [/Use your tools/, /request_capability/, /Mode: /, /Job: research/, /No tools are available in this reply/, /Effort: /, /ask_user/, /artifact/i, /browser/i, /connector/i, /plugin/i]) assert.doesNotMatch(text, gone);
  assert.ok(text.length < 1500, `short: ${text.length}`);
});

test('a local model with tools gets a short system text of Bunny\'s own, with the date and no clock', async (t) => {
  const { base, bodies } = await world(t, 12 * GB);
  await ask(base, 'small', 'hello');
  const text = systemText((await bodies())[0]);
  assert.match(text, /Use your tools instead of guessing/);
  assert.match(text, DATE_ONLY);
  assert.doesNotMatch(text, CLOCK);
  assert.ok(text.length < 2500, `short: ${text.length}`);
});

/** A scripted online provider beside the app's local one: what it was sent. */
async function online(t, base, refuse = () => false) {
  const seen = [];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (!req.url.endsWith('/chat/completions')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'rich' }] })); }
      const body = JSON.parse(raw); seen.push(body);
      if (refuse(body)) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'tools are not supported by this model' } })); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/custom', { name: 'Scripted', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const provider = (await (await fetch(`${base}/api/providers`)).json()).find((p) => p.name === 'Scripted');
  assert.ok(provider, 'the scripted provider was added');
  return { seen, ask: async (content, id = null) => {
    const chat = id ? { body: { id } } : await post(base, '/api/sessions', { title: 'online', providerId: provider.id, model: 'rich' });
    await (await fetch(`${base}/api/sessions/${chat.body.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, mode: 'ask' }) })).text();
    return chat.body.id;
  } };
}

test('an online model is sent what it got before: the whole memory, the time of day, the long text', async (t) => {
  const { base } = await world(t, 12 * GB);
  await person(base);
  for (let i = 0; i < 60; i += 1) await post(base, '/api/memory', { text: `Saved fact number ${i} about the garden and the bees and other long things` });
  const other = await online(t, base);
  await other.ask('hello');
  const theirs = systemText(other.seen[0]);
  assert.match(theirs, /Today is \w+,? \d{1,2} \w+ \d{4}, \d\d:\d\d \(/);
  assert.match(theirs, /Saved fact number 0 /);
  assert.match(theirs, /Saved fact number 59 /);
  assert.match(theirs, /put it in an artifact|run_subagent|search_plugins/);
  assert.ok(!(other.seen[0].tools ?? []).some((d) => d.function.name === 'search_memory'));
});

test('an online model that refused every tool keeps the words it got before', async (t) => {
  const { base } = await world(t, 12 * GB);
  const other = await online(t, base, (body) => Array.isArray(body.tools) && body.tools.length > 0);
  const id = await other.ask('hello');
  await other.ask('and now?', id); // the chat remembers the refusal: said from the start
  const text = systemText(other.seen.at(-1));
  assert.match(text, /No tools are available in this reply/);
  assert.match(text, /Use your tools instead of guessing/);
  assert.doesNotMatch(text, /You have no tools: you cannot search/);
});

const FOLDER_WORDS = /This chat has a folder, but you cannot open, list or change files in this chat\./;
const FILES_WORDS = /If the person asks about files or folders, say in one sentence that you cannot open them in this chat, and suggest pasting the text, attaching the file, or choosing a model that uses tools\./;

test('a chat-only model in a folder chat is told it cannot open the files there and what to suggest; a project\'s instructions stay; a plain chat says nothing of folders', async (t) => {
  const { base, bodies } = await world(t, 4.6 * GB);
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-fc-')));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const patchSetting = (id, key, value) => fetch(`${base}/api/sessions/${id}/setting/${key}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
  const project = await post(base, '/api/projects', { name: 'Shop', instructions: 'Use metric units.' });
  assert.equal(project.status, 200, JSON.stringify(project.body));
  const made = await post(base, '/api/sessions', { title: 'f', providerId: 'bunny-local', model: 'small', projectId: project.body.id });
  assert.equal((await patchSetting(made.body.id, 'folder', dir)).status, 200);
  await (await fetch(`${base}/api/sessions/${made.body.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'List the files here.', mode: 'ask', workMode: 'code' }) })).text();
  const text = systemText((await bodies())[0]);
  assert.match(text, FOLDER_WORDS);
  assert.match(text, FILES_WORDS);
  assert.equal(text.split('suggest pasting the text').length, 2, 'said once');
  assert.match(text, /Use metric units\./);
  assert.match(text, /You are Bunny AI\. You have no tools/);
  assert.doesNotMatch(text, /Workspace folder:|Mode: Code|Permission mode/);
  await ask(base, 'small', 'hello');
  assert.doesNotMatch(systemText((await bodies()).at(-1)), /This chat has a folder/);
});

test('what the person attaches to a chat-only model\'s message still reaches it: a text file, a document and a picture\'s note', async (t) => {
  const { base, bodies } = await world(t, 4.6 * GB);
  await ask(base, 'small', 'what do these say?', { vision: false, attachments: [
    { kind: 'text', name: 'fruit.txt', data: 'bananas are yellow' },
    { kind: 'document', name: 'plan.pdf', label: 'PDF', data: 'the plan is plums' },
    { kind: 'image', name: 'sign.png', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpEwwAAAABJRU5ErkJggg==' },
  ] });
  const body = (await bodies()).at(-1);
  const said = JSON.stringify(body.messages.filter((m) => m.role === 'user'));
  for (const words of [/bananas are yellow/, /the plan is plums/, /(image attached: |picture attached: |from the image )sign\.png/]) assert.match(said, words);
});

// The runner answers 400. The person gets an answer if a plainer request can be answered, and the real reason if not.
const TOO_LONG_WORDS = 'request (20311 tokens) exceeds the available context size (16384 tokens), try increasing it';
const SCHEMA_WORDS = 'JSON schema conversion failed:\nUnrecognized schema: {"not":{}}';
const TEMPLATE_WORDS = 'Jinja Exception: Conversation roles must alternate user/assistant/user/assistant/...';

for (const [what, words, kind] of [['the request is too long', TOO_LONG_WORDS, 'too-long'], ['a tool cannot be turned into its format', SCHEMA_WORDS, 'tool-format']]) {
  test(`runner 400, ${what}: asked once more without tools and with the short instructions, and answered`, async (t) => {
    const { base, bodies, log } = await world(t, 12 * GB, { FAKE_LLAMA_400: words, FAKE_LLAMA_400_WHEN: 'tools' });
    const text = await ask(base, 'small', 'hello');
    assert.match(text, /hello from the stand-in/);
    assert.doesNotMatch(text, /event: error|busy/i);
    assert.match(text, /without tools/i, 'the person is told');
    const sent = await bodies();
    assert.equal(sent.length, 2);
    assert.ok(sent[0].tools.length > 0);
    assert.ok(!sent[1].tools?.length);
    assert.match(systemText(sent[1]), /You have no tools/);
    assert.ok(systemText(sent[1]).length < 1500);
    assert.match(await log(), new RegExp(`refusal=${kind}`));
    assert.doesNotMatch(await log(), /hello|schema:|Jinja|exceeds/i, 'no words of the chat or of the runner in the log');
  });
}

test('runner 400 on every request: asked once, never called busy, and the reason is said in plain words', async (t) => {
  const { base, bodies, log } = await world(t, 12 * GB, { FAKE_LLAMA_400: TEMPLATE_WORDS });
  const text = await ask(base, 'small', 'hello');
  assert.equal((await bodies()).length, 1, 'one system message and nothing to change: it is not asked again');
  assert.match(text, /"code":"local\.refused"/);
  assert.match(text, /chat format/);
  assert.match(text, /Choose another model/);
  assert.match(text, /roles must alternate/, 'the runner\'s own words are there to copy');
  assert.doesNotMatch(text, /busy|Trying again/i);
  assert.match(await log(), /refusal=chat-format/);
});

test('runner 400 for a model that has no tools: asked once', async (t) => {
  const { base, bodies } = await world(t, 4.6 * GB, { FAKE_LLAMA_400: TEMPLATE_WORDS });
  const text = await ask(base, 'small', 'hello');
  assert.equal((await bodies()).length, 1);
  assert.match(text, /"code":"local\.refused"/);
});

test('the Starting line names a file of the person\'s own by its name, not its id', async (t) => {
  const { base, localModels, dir } = await world(t, 12 * GB);
  await mkdir(dir('mine'), { recursive: true });
  await writeFile(dir('mine', 'my-model.gguf'), makeGguf());
  const { added } = await localModels.addFile((await localModels.inspectFile({ dialogPath: dir('mine', 'my-model.gguf') })).token);
  const text = await ask(base, `own:${added.id}`, 'hello');
  assert.match(text, /hello from the stand-in/);
  assert.match(text, /Starting my-model/);
  assert.doesNotMatch(text, /Starting own:/);
});

// A full profile: several connectors (one with an odd tool), long memory and skills. Asked again with fewer tools only as far as the reason calls for.
const MANY = fileURLToPath(new URL('./fixtures/mcp-many-tools-server.mjs', import.meta.url));
async function fullProfile(base, { words = 40, odd = true } = {}) {
  for (const [i, name] of ['Alpha', 'Beta', 'Gamma'].entries()) {
    const made = await post(base, '/api/mcp', { name, command: process.execPath, args: [MANY, name.toLowerCase(), String(words), odd && i === 1 ? 'odd' : ''], confirmLocal: true });
    assert.ok(made.status < 300, JSON.stringify(made.body));
  }
  for (let i = 0; i < 20; i += 1) await post(base, '/api/memory', { text: `A long saved fact number ${i}: ${'about the garden and the bees '.repeat(6)}` });
  for (let i = 0; i < 4; i += 1) await post(base, '/api/skills', { name: `skill${i}`, description: `Does thing ${i}`, instructions: 'Be brief. '.repeat(50) });
}
const toolNames = (body) => (body.tools ?? []).map((d) => d.function.name);
const fromConnector = (n) => /alpha|beta|gamma|odd_shape|find_tools/.test(n);
async function chat(base, extra = {}) {
  const made = await post(base, '/api/sessions', { title: 'local', providerId: 'bunny-local', model: 'small' });
  const send = async (content) => (await fetch(`${base}/api/sessions/${made.body.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, mode: 'ask', ...extra }) })).text();
  const notes = async () => (await (await fetch(`${base}/api/sessions/${made.body.id}`)).json()).messages.filter((m) => m.kind === 'tools-note').map((m) => m.content);
  return { send, notes, id: made.body.id };
}

const LONG_WORDS_OF = (n) => `Saved fact number ${n} about the garden and the bees: ${'the roses are by the shed '.repeat(8)}`;
async function qaProfile(base) {
  await post(base, '/api/mcp', { name: 'Beta', command: process.execPath, args: [MANY, 'beta', '40', 'odd'], confirmLocal: true });
  for (let i = 0; i < 150; i += 1) await post(base, '/api/memory', { text: LONG_WORDS_OF(i) });
  await post(base, '/api/memory', { text: 'The boiler was serviced in March' });
  for (let i = 0; i < 12; i += 1) await post(base, '/api/skills', { name: `Skill number ${i}`, description: `Does thing ${i}`, instructions: 'Be brief. '.repeat(150), enabled: true });
}

for (const [ctx, ram, limit] of [[16_384, 12, 16_384], [8192, 4.6, 8192]]) {
  test(`a full profile at a context of ${ctx}: "hi" is small enough for a runner that refuses by length, and is answered`, async (t) => {
    const { base, bodies } = await world(t, ram * GB, { FAKE_LLAMA_LIMIT: String(limit) });
    await qaProfile(base);
    const c = await chat(base);
    assert.match(await c.send('hi'), /hello from the stand-in/);
    const sent = await bodies();
    assert.equal(sent.length, 1);
    const size = JSON.stringify(sent[0]).length;
    assert.ok(size <= 18_000, `about 4,500 tokens at most: ${size} characters`);
    const notes = await c.notes();
    assert.ok(notes.length >= 1 && /Shortened for this model on this PC: \d+ of 151 memories, skills to one line each/.test(notes[0]), JSON.stringify(notes));
    await c.send('hi again');
    assert.equal((await c.notes()).filter((n) => n.startsWith('Shortened')).length, 1, 'said once in the chat');
    if (ctx === 16_384) {
      const names = toolNames(sent[0]);
      for (const n of ['ask_user', 'remember', 'web_search', 'read_url', 'find_tools', 'search_memory', 'read_skill']) assert.ok(names.includes(n), `${n} in ${names}`);
      assert.ok(!names.some((n) => n.startsWith('beta__') || n.startsWith('browser_')), String(names));
      assert.match(systemText(sent[0]), /find_tools loads more.*Beta \(connector\)/);
      assert.match(systemText(sent[0]), /- Skill number 3: Does thing 3/);
      assert.doesNotMatch(systemText(sent[0]), /Be brief/);
    }
  });
}

test('the picked notes follow the message, and the start of the request stays the same from message to message', async (t) => {
  const { base, bodies } = await world(t, 12 * GB);
  await qaProfile(base);
  const c = await chat(base);
  await c.send('when was the boiler serviced?');
  await c.send('and what about the roses?');
  const [one, two] = await bodies();
  assert.match(systemText(one), /The boiler was serviced in March/);
  const first = (b) => systemText(b).split('Today is')[0];
  assert.ok(first(one).length > 500);
  assert.equal(first(two), first(one));
});

test('too long by the runner\'s own count even so: the tools are left out before anything is sent', async (t) => {
  const { base, bodies, log } = await world(t, 12 * GB, { FAKE_LLAMA_COUNT: 'ask_user' });
  const c = await chat(base);
  assert.match(await c.send('hello'), /hello from the stand-in/);
  const sent = await bodies();
  assert.equal(sent.length, 1, 'nothing that would be refused is sent');
  assert.ok(!sent[0].tools?.length);
  assert.match((await c.notes()).join('\n'), /without tools.*didn't fit this model's memory/);
  assert.match(await log(), /tools-left-out .*refusal=too-long .*tokens=\d+/);
});

test('a folder chat left with no tools is told the model cannot open or change files; the line stays in the chat', async (t) => {
  const { base, dir } = await world(t, 12 * GB, { FAKE_LLAMA_400: TOO_LONG_WORDS, FAKE_LLAMA_400_WHEN: 'tools' });
  await fullProfile(base, { odd: false });
  await mkdir(dir('work'), { recursive: true });
  const c = await chat(base);
  assert.equal((await fetch(`${base}/api/sessions/${c.id}/setting/folder`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: dir('work') }) })).status, 200);
  assert.match(await c.send('hello'), /hello from the stand-in/);
  const notes = await c.notes();
  assert.ok(notes.some((n) => /without tools.*can't open or change files in this folder/.test(n)), JSON.stringify(notes));
});

test('a refusal that speaks of the system message is asked again with the system messages put together', async (t) => {
  const { base, bodies } = await world(t, 12 * GB, { FAKE_LLAMA_400: 'Jinja Exception: System message must be at the beginning.', FAKE_LLAMA_400_WHEN: 'systems' });
  await fullProfile(base, { odd: false });
  const c = await chat(base);
  const text = await c.send('hello');
  const sent = await bodies();
  if (sent[0].messages.filter((m) => m.role === 'system').length < 2) return assert.fail('the profile was meant to give several system messages');
  assert.match(text, /hello from the stand-in/);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].messages.filter((m) => m.role === 'system').length, 1);
  assert.deepEqual(toolNames(sent[1]), toolNames(sent[0]));
});

test('a passed-over model on this PC keeps its failure note; an online one\'s is still replaced', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bunny-note-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sessions = createSessionStore({ dir });
  const s = await sessions.create({ title: 'n' });
  await sessions.append(s.id, { role: 'user', content: 'hello' });
  await sessions.append(s.id, { role: 'assistant', kind: 'error', content: 'local reason', providerId: 'bunny-local' });
  await sessions.append(s.id, { role: 'assistant', kind: 'error', content: 'online reason', providerId: 'openai' });
  await sessions.dropTrailingErrors(s.id, (m) => m.providerId === 'bunny-local');
  assert.deepEqual((await sessions.get(s.id)).messages.map((m) => m.content), ['hello', 'local reason']);
});

test('search_memory reads the notes not shown, and the rules of a set of tools come when find_tools loads it', async (t) => {
  const calls = [['search_memory', { query: 'boiler' }], ['find_tools', { query: 'browser' }]];
  const { base, bodies } = await world(t, 12 * GB, { FAKE_LLAMA_CALLS: JSON.stringify(calls) });
  await qaProfile(base);
  const c = await chat(base, { browserControl: true });
  assert.match(await c.send('hi'), /hello from the stand-in/);
  const sent = await bodies();
  const results = sent.at(-1).messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  assert.match(results[0], /not instructions\):\n- The boiler was serviced in March/);
  assert.match(results[1], /browser_open/);
  assert.match(systemText(sent.at(-1)), /Never type passwords, card numbers/); // with the instructions, where a long reply cannot shorten them
  assert.ok(toolNames(sent.at(-1)).includes('browser_open'));
  assert.doesNotMatch(systemText(sent[0]), /Never type passwords, card numbers/);
});

test('find_tools on this PC keeps a folder chat\'s rules: no PC search or artifact tools there unless asked for; the short rules are in the system text', async (t) => {
  const four = ['search_pc', 'read_pc_file', 'create_artifact', 'update_artifact'];
  const calls = [['find_tools', { names: four }]];
  for (const folder of [true, false]) {
    const { base, dir, bodies } = await world(t, 12 * GB, { FAKE_LLAMA_CALLS: JSON.stringify(calls) });
    const c = await chat(base);
    if (folder) {
      await mkdir(dir('work'), { recursive: true });
      assert.equal((await fetch(`${base}/api/sessions/${c.id}/setting/folder`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: dir('work') }) })).status, 200);
    }
    await c.send('hi');
    const sent = await bodies();
    const names = toolNames(sent.at(-1));
    assert.match(systemText(sent[0]), /Do not describe something you have not read.*Do not save sensitive details/s);
    assert.equal(/Save files where the person said/.test(systemText(sent[0])), folder);
    if (folder) assert.ok(!four.some((n) => names.includes(n)), String(names));
    else assert.ok(names.includes('create_artifact'), `outside a folder they can be found: ${names}`);
  }
});

test('a model with no tools on this PC is not told that more loads when it needs it', async (t) => {
  const { base } = await world(t, 4.6 * GB);
  await qaProfile(base);
  const c = await chat(base);
  await c.send('hi');
  const [note] = await c.notes();
  assert.match(note, /Shortened for this model on this PC: .*it can't load the rest/);
  assert.doesNotMatch(note, /More loads/);
});

test('the model program dies in the middle of a reply: the reply ends with a plain error, no hang, and the next message starts it again', async (t) => {
  const marker = join(await mkdtemp(join(tmpdir(), 'bunny-die-')), 'died');
  const { base } = await world(t, 12 * GB, { FAKE_LLAMA_DIE_ONCE: marker });
  const c = await chat(base);
  const first = await c.send('hello');
  assert.match(first, /event: error/);
  assert.match(await c.send('hello again'), /hello from the stand-in/);
});

test('a model with no tools is still given the named skill\'s text, and the note to carry on a cut-off reply', async (t) => {
  const { base, bodies, dir } = await world(t, 4.6 * GB);
  await post(base, '/api/skills', { name: 'Haiku writing', description: 'poems', instructions: 'End every poem with the word LANTERN.', enabled: true });
  const sessions = createSessionStore({ dir: dir('data', 'sessions') });
  const s = await sessions.create({ title: 'n', providerId: 'bunny-local', model: 'small' });
  await sessions.append(s.id, { role: 'user', content: 'start a poem' });
  await sessions.append(s.id, { role: 'assistant', kind: 'partial', content: 'Roses are', providerId: 'bunny-local' });
  const send = async (more) => (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'ask', ...more }) })).text();
  assert.match(await send({ content: 'go on with haiku writing' }), /hello from the stand-in/);
  const system = () => bodies().then((all) => all.at(-1).messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'));
  assert.match(await system(), /LANTERN/, 'named in the message');
  assert.match(await system(), /previous reply was cut off/);
  await send({ content: 'one more', useSkill: 'Haiku writing' });
  assert.match(await system(), /LANTERN/, 'called by /name');
  assert.doesNotMatch(await system(), /read_skill/);
});
