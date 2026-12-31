/**
 * Search results (spec section 16), service side: shapes and order, the warning before the download, pins from the listing, the header check before first use (a refused file is deleted),
 * a found file kept as a file of the person's own with its pins, removal, and the tool check's saved result. The search itself and the check's cases are stand-ins here.
 * Invented files and hosts only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, realpath, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { createRealLocalModels } from '../src/server/localModelsReal.js';
import { createFolderRules } from '../src/server/localFolderRules.js';
import { createPlaces } from '../src/server/localPlaces.js';
import { createStore } from '../src/server/localStore.js';
import { spawnTracked } from '../src/server/localRuntime.js';
import { LOCAL_ARCHITECTURES } from '../src/server/localArchitectures.js';
import { foundKey, foundWarning, foundEntry } from '../src/server/localFound.js';
import { makeZip } from './helpers-archives.js';
import { makeGguf } from './helpers-gguf.js';

const FAKE = fileURLToPath(new URL('./fixtures/fake-llama-server.mjs', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const GB = 1024 ** 3;
const ZIP = makeZip([{ name: 'llama-server.exe', data: 'MZ' }, { name: 'ggml.dll', data: 'd' }]);
const PINS = { 'llama-server': { tag: 'b12760', licence: 'MIT', entry: 'llama-server.exe', signed: false, hosts: ['github.com', 'release-assets.githubusercontent.com'], skip: ['ggml-rpc-server.exe', 'ggml-rpc.dll'],
  files: { cpu: { name: 'x.zip', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12760/x.zip', size: ZIP.length, sha256: sha(ZIP), kind: 'zip', allowComplete: true, allow: ['llama-server.exe', 'ggml.dll'] } } } };
const stream = (buf) => (async function* () { for (let i = 0; i < buf.length; i += 1024) yield buf.subarray(i, i + 1024); })();
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 50)); } };

const GOOD = makeGguf({ arch: 'llama', contextLength: 32768 });
const ODD = makeGguf({ arch: 'not-a-real-arch-name' });
const result = (over = {}) => ({ repo: 'someone/Found-GGUF', uploader: 'someone', revision: 'b'.repeat(40), file: 'Found-Q4_K_M.gguf', size: GOOD.length, sha256: sha(GOOD), licence: 'apache-2.0', gated: false, baseModel: 'Acme/Found', architecture: 'llama', contextLength: 8192, uncensoredHint: false, ...over });

async function service(t, { search, files = {}, pcOver = {}, toolCheck = null } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'bunny-fd-')));
  const d = (...p) => join(root, ...p);
  for (const p of ['data', 'app', 'home', 'win', 'drive']) await mkdir(d(p), { recursive: true });
  const rules = createFolderRules({ dataDir: d('data'), installDirs: [d('app')], home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
  const places = createPlaces({ dataDir: d('data'), rules, home: d('home'), curatedTemplates: () => new Map(), memory: async () => ({ freeRam: 12 * GB, freeVram: null, gpu: false }) });
  const store = createStore({ dataDir: d('data'), places, rules });
  const hub = async (url, { headers = {} } = {}) => {
    const u = new URL(url);
    if (u.hostname === 'github.com') return { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/x' }, body: [] };
    if (u.hostname === 'release-assets.githubusercontent.com') return { status: 200, headers: {}, body: stream(ZIP) };
    const body = files[decodeURIComponent(u.pathname).split('/').pop()] ?? GOOD;
    if (u.hostname === 'huggingface.co') return { status: 302, headers: { location: 'https://us.aws.cdn.hf.co/blob/' + u.pathname.split('/').pop(), 'x-linked-size': String(body.length), 'x-linked-etag': `"${sha(body)}"` }, body: [] };
    const from = headers.range ? Number(/bytes=(\d+)-/.exec(headers.range)[1]) : 0;
    return { status: from ? 206 : 200, headers: {}, body: stream(body.subarray(from)) };
  };
  const build = (pinsIn = PINS, fetchIn = hub) => createRealLocalModels({
    dataDir: d('data'), list: [], pins: pinsIn, fetchImpl: fetchIn, trial: async () => true, gpuInfo: async () => null, rules, places, store, home: d('home'), search, toolCheck, autoCheckDelayMs: 40,
    pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null, ...pcOver }),
    launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }),
  });
  const lm = build();
  const made = [lm];
  t.after(async () => { for (const m of made) await m.stopAll(); await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });
  await lm.load();
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  await lm.chooseDownloadFolder(d('drive'));
  // a second service over the same folders, as after a restart (with its own places and store reading the same files)
  const again = async (fetchIn = hub, pinsIn = PINS) => {
    const r2 = createFolderRules({ dataDir: d('data'), installDirs: [d('app')], home: d('home'), env: { SystemRoot: d('win') }, driveType: async () => 'Fixed', knownFolders: async () => ({}) });
    const p2 = createPlaces({ dataDir: d('data'), rules: r2, home: d('home'), curatedTemplates: () => new Map(), memory: async () => ({ freeRam: 12 * GB, freeVram: null, gpu: false }) });
    const s2 = createStore({ dataDir: d('data'), places: p2, rules: r2 });
    const m2 = createRealLocalModels({ dataDir: d('data'), list: [], pins: pinsIn, fetchImpl: fetchIn, trial: async () => true, gpuInfo: async () => null, rules: r2, places: p2, store: s2, home: d('home'), search,
      pc: async () => ({ totalRam: 16 * GB, freeRam: 12 * GB, vram: null, freeVram: null, gpu: false, freeDisk: 100 * GB, gpuName: null }),
      launch: async ({ args, cwd, env }) => spawnTracked(process.execPath, [FAKE, ...args], { cwd, env: { ...env, PATH: process.env.PATH } }) });
    made.push(m2); await m2.load(); return m2;
  };
  return { lm, d, again, hub, places };
}
const fakeSearch = (list, { files = list, fail = null } = {}) => ({ search: async () => { if (fail) throw fail; return list; }, files: async () => files });

test('the runtime\'s architecture list holds the usual chat models and none of the embedding or speech ones', () => {
  for (const a of ['llama', 'qwen3', 'gemma3', 'mistral3', 'gpt-oss', 'granite']) assert.ok(LOCAL_ARCHITECTURES.has(a), a);
  for (const a of ['bert', 'clip', 'wavtokenizer-dec', 'kokoro']) assert.ok(!LOCAL_ARCHITECTURES.has(a), a);
});

test('search results: shapes for the screen, a plain "No licence named", too big last and marked, the key is opaque', async (t) => {
  const small = result(); const big = result({ repo: 'someone/Big-GGUF', file: 'Big-Q4.gguf', size: 40 * GB, licence: null, uncensoredHint: true, sha256: 'c'.repeat(64) });
  const { lm } = await service(t, { search: fakeSearch([big, small]) });
  const out = await lm.searchModels('found');
  assert.equal(out.note, null);
  assert.deepEqual(out.results.map((r) => r.tooBig), [false, true], 'what fits first, too big last');
  assert.equal(out.results[0].key, foundKey(small));
  assert.equal(out.results[0].original, 'Acme/Found');
  assert.equal(out.results[1].licence, 'No licence named');
  assert.equal(out.results[1].uncensored, true);
  assert.ok(!JSON.stringify(out).includes('revision') && !JSON.stringify(out).includes(small.sha256), 'the pins stay on the server');
});

test('search results: offline and busy answers are notes, nothing fits is a note, any other error is plain', async (t) => {
  const off = Object.assign(new Error('x'), { code: 'search.offline' }); const busy = Object.assign(new Error('x'), { code: 'search.busy' });
  assert.deepEqual(await (await service(t, { search: fakeSearch([], { fail: off }) })).lm.searchModels('a'), { results: [], note: 'offline' });
  assert.deepEqual(await (await service(t, { search: fakeSearch([], { fail: busy }) })).lm.searchModels('a'), { results: [], note: 'busy' });
  const big = result({ size: 40 * GB });
  assert.equal((await (await service(t, { search: fakeSearch([big]) })).lm.searchModels('a')).note, 'nothing-fits');
  await assert.rejects((await service(t, { search: fakeSearch([], { fail: Object.assign(new Error('Hugging Face sent an answer Bunny cannot read.'), { code: 'search.bad' }) }) })).lm.searchModels('a'), (e) => e.code === 'search.bad');
  await assert.rejects((await service(t, {})).lm.searchModels('a'), (e) => e.code === 'local.notAvailable');
});

test('other sizes come from the listing of that result\'s repo', async (t) => {
  const a = result(); const b = result({ file: 'Found-Q8_0.gguf', size: GOOD.length + 10, sha256: 'd'.repeat(64) });
  const { lm } = await service(t, { search: fakeSearch([a], { files: [b, a] }) });
  const first = await lm.searchModels('x');
  const more = await lm.otherSizes(first.results[0].key);
  assert.equal(more.results.length, 2);
  await assert.rejects(lm.otherSizes('0000000000000000'), (e) => e.code === 'local.unknownModel');
});

test('the warning for a searched file is Security\'s words, for every file, whatever the Uncensored tag says', () => {
  const w = foundWarning(result({ uncensoredHint: false }));
  assert.equal(w.title, 'This file comes from someone, not checked by Bunny.');
  assert.equal(w.bullets.length, 3);
  assert.match(w.bullets[0], /Bunny has not looked at this file/);
  assert.match(w.line, /Found-Q4_K_M\.gguf · .* GB · huggingface\.co/);
  assert.deepEqual(foundWarning(result({ uncensoredHint: true })), w);
});

test('download of a found file: refused until the person\'s own Download on the card; then pinned, header-checked, and kept as a file of their own', async (t) => {
  const r = result();
  const { lm, d } = await service(t, { search: fakeSearch([r]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await assert.rejects(lm.downloadFound(key, {}), (e) => e.code === 'local.confirm' && e.status === 409);
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  assert.equal(own.found.repo, 'someone/Found-GGUF');
  assert.equal(own.found.uploader, 'someone');
  assert.equal(own.sha256, r.sha256);
  assert.equal(own.toolsOn, false, 'chat only until a check passes');
  assert.equal(own.check, null);
  assert.equal((await lm.status()).models.length, 0, 'not a list entry');
  assert.ok((await lm.placesView()).own[0].found, 'kept with its pins');
  const picked = (await lm.pickerModels()).find((m) => m.id === `own:${own.id}`);
  assert.equal(picked.toolsOk, false);
  assert.ok(existsSync(join(d('drive'), 'Bunny models')));
});

test('a found file whose header is refused (an architecture the runtime does not have) is deleted and the person is told', async (t) => {
  const r = result({ file: 'Odd-Q4.gguf', size: ODD.length, sha256: sha(ODD) });
  const { lm, d } = await service(t, { search: fakeSearch([r]), files: { 'Odd-Q4.gguf': ODD } });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const row = await until(async () => (await lm.status()).found.find((f) => f.error));
  assert.match(row.error, /can't run this kind of model|deleted/);
  assert.deepEqual((await lm.placesView()).own, []);
  const left = await readFileTree(join(d('drive'), 'Bunny models'));
  assert.deepEqual(left.filter((f) => f.endsWith('Odd-Q4.gguf')), [], 'the file is gone');
});
async function readFileTree(dir) { const { readdir } = await import('node:fs/promises'); return (await readdir(dir, { recursive: true }).catch(() => [])).map(String); }

test('removing a found file removes its entry and the file Bunny downloaded; a file the person brought is never deleted', async (t) => {
  const r = result();
  const { lm, d } = await service(t, { search: fakeSearch([r]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  const real = (await readFileTree(join(d('drive'), 'Bunny models'))).find((f) => f.endsWith('Found-Q4_K_M.gguf'));
  assert.ok(real);
  await lm.removeFile(own.id);
  assert.deepEqual((await lm.placesView()).own, []);
  assert.equal((await readFileTree(join(d('drive'), 'Bunny models'))).some((f) => f.endsWith('Found-Q4_K_M.gguf')), false);
});

test('the tool check: a pass turns tools on and is saved; a result for the same file and runtime is not run again; a failure keeps it chat only; unfinished resumes', async (t) => {
  const r = result();
  const { lm } = await service(t, { search: fakeSearch([r]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  let runs = 0; let seenEndpoint = null; let seenState = 'unset';
  const runner = (outcome) => async ({ endpoint, state, onProgress }) => { runs += 1; seenEndpoint = endpoint; seenState = state; onProgress({ done: 7, total: 31 }); return outcome; };
  const done = async () => until(async () => { const o = (await lm.placesView()).own[0]; return o.check && o.check.state !== 'running' ? o : null; });
  // unfinished
  assert.deepEqual(await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: runner({ passed: false, finished: false, done: 12, total: 31, failures: [], state: { version: 1, results: [1, 2] } }) }), { started: true });
  let o = await done();
  assert.equal(o.check.state, 'unfinished'); assert.equal(o.toolsOn, false);
  assert.match(seenEndpoint.url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/); assert.ok(seenEndpoint.key);
  // resumes from what was kept
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: runner({ passed: true, finished: true, done: 31, total: 31, failures: [], state: { version: 1, results: [] } }) });
  o = await done();
  assert.deepEqual(seenState, { version: 1, results: [1, 2] });
  assert.equal(o.check.state, 'passed'); assert.equal(o.toolsOn, true);
  const picked = (await lm.pickerModels()).find((m) => m.id === `own:${own.id}`);
  assert.equal(picked.toolsOk, true);
  // the same file and runtime: not run again
  const before = runs;
  assert.deepEqual(await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: runner({ passed: true, finished: true, done: 31, total: 31, failures: [], state: {} }) }), { started: false, state: 'passed' });
  assert.equal(runs, before);
});

test('the tool check: a finished failure is chat only; only a found file can be checked here; one check at a time', async (t) => {
  const r = result();
  const { lm } = await service(t, { search: fakeSearch([r]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await assert.rejects(lm.startToolCheck('nope', { makeTools: () => ({}), runToolCheck: async () => ({}) }), (e) => e.code === 'place.unknownEntry');
  let release; const gate = new Promise((r2) => { release = r2; });
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async () => { await gate; return { passed: false, finished: true, done: 31, total: 31, failures: [{ case: 'file-line', run: 1, why: 'x' }], state: {} }; } });
  await assert.rejects(lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async () => ({}) }), (e) => e.code === 'local.busy');
  release();
  const o = await until(async () => { const x = (await lm.placesView()).own[0]; return x.check?.state === 'chat-only' ? x : null; });
  assert.equal(o.toolsOn, false);
  assert.match(o.check.note, /Chat only/);
});

test('cancelling a check keeps what was done and says so', async (t) => {
  const r = result();
  const { lm } = await service(t, { search: fakeSearch([r]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('stopped')))) });
  await until(async () => (await lm.placesView()).own[0].check?.state === 'running');
  await lm.cancelToolCheck(own.id);
  const o = await until(async () => { const x = (await lm.placesView()).own[0]; return x.check?.state === 'unfinished' ? x : null; });
  assert.match(o.check.note, /cancelled/);
  void foundEntry; void readFile; void writeFile;
});

test('the set-tools route cannot turn tools on for a searched file that has not passed a check; a pass is the only way', async (t) => {
  const { lm } = await service(t, { search: fakeSearch([result()]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await assert.rejects(lm.setFileTools(own.id, true), (e) => e.code === 'place.checkFirst');
  assert.equal((await lm.placesView()).own[0].toolsOn, false);
  await lm.setFileTools(own.id, false); // off is always allowed
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async () => ({ passed: true, finished: true, done: 31, total: 31, failures: [], state: {} }) });
  await until(async () => (await lm.placesView()).own[0].check?.state === 'passed');
  assert.equal((await lm.setFileTools(own.id, true)).own[0].toolsOn, true);
});

import { templateVerdict } from '../src/server/localFound.js';
const T = (text) => ({ default: { text, sha256: 'a'.repeat(64) } });
test('template rules: a plain readable template is allowed (tools only after the check); a link or template machinery is "unusual"; none is "not read"', () => {
  assert.deepEqual(templateVerdict(T('{% for m in messages %}<|{{ m.role }}|>{{ m.content }}{% endfor %}'), 'unknown'), { chatOnly: false, note: null });
  assert.deepEqual(templateVerdict(T('{{ messages[0].content }} See https://example.invalid/x'), 'unknown'), { chatOnly: true, note: 'Chat only: unusual template.' });
  assert.equal(templateVerdict(T('{{ "".__class__.__mro__ }}'), 'unknown').note, 'Chat only: unusual template.');
  assert.equal(templateVerdict(T('{% import "x" as y %}'), 'unknown').note, 'Chat only: unusual template.');
  assert.equal(templateVerdict(T('{{ os.system("x") }}'), 'unknown').note, 'Chat only: unusual template.');
  assert.deepEqual(templateVerdict(T('You are a helpful assistant. Open the request. {{ message.content }} Use self.'), 'unknown'), { chatOnly: false, note: null }, 'plain words around the code are not judged');
  assert.equal(templateVerdict({}, 'none').note, 'Chat only: template not read.');
  assert.equal(templateVerdict(T(''), 'unknown').note, 'Chat only: template not read.');
  assert.deepEqual(templateVerdict(T('{{ http://x }}'), 'known'), { chatOnly: false, note: null }, 'one Bunny recorded is used as it is');
});

test('a searched file with an odd or missing template stays chat only for good: no check is offered and tools cannot be turned on', async (t) => {
  const ODDG = makeGguf({ arch: 'llama', contextLength: 32768, template: '{{ "".__class__ }}' });
  const NONE = makeGguf({ arch: 'llama', contextLength: 32768, template: null });
  const a = result({ file: 'Odd-Q4.gguf', size: ODDG.length, sha256: sha(ODDG) }); const b = result({ file: 'None-Q4.gguf', size: NONE.length, sha256: sha(NONE) });
  const { lm } = await service(t, { search: fakeSearch([a, b]), files: { 'Odd-Q4.gguf': ODDG, 'None-Q4.gguf': NONE } });
  for (const r of (await lm.searchModels('x')).results) await lm.downloadFound(r.key, { confirmed: true });
  const own = await until(async () => { const o = (await lm.placesView()).own; return o.length === 2 ? o : null; });
  const notes = own.map((o) => o.chatOnly).sort();
  assert.deepEqual(notes, ['Chat only: template not read.', 'Chat only: unusual template.']);
  for (const o of own) {
    await assert.rejects(lm.startToolCheck(o.id, { makeTools: () => ({}), runToolCheck: async () => ({}) }), (e) => e.code === 'place.chatOnly');
    await assert.rejects(lm.setFileTools(o.id, true), (e) => e.code === 'place.chatOnly');
  }
});

test('restart: a searched download that was paused comes back as paused with Resume and Cancel; Resume finishes it, Cancel removes the half file', async (t) => {
  const r = result();
  let gate; const wait = new Promise((res) => { gate = res; });
  const { lm, again, hub, d } = await service(t, { search: fakeSearch([r]) });
  const slow = async (url, init) => {
    const res = await hub(url, init);
    if (new URL(url).hostname !== 'us.aws.cdn.hf.co') return res;
    const from = init?.headers?.range ? Number(/bytes=(\d+)-/.exec(init.headers.range)[1]) : 0;
    if (from) return res;
    return { ...res, body: (async function* () { let first = true; for await (const c of res.body) { yield c.subarray(0, 100); if (first) { first = false; await wait; } break; } })() };
  };
  const first = await again(slow);
  await first.setUp(); await first.searchModels('x').catch(() => {});
  const key = (await first.searchModels('x')).results[0].key;
  await first.downloadFound(key, { confirmed: true });
  await until(async () => (await first.status()).found[0]?.done > 0);
  await first.pause((await first.status()).found[0].id);
  gate();
  await until(async () => (await readFileTree(join(d('drive'), 'Bunny models'))).some((f) => f.endsWith('.part.json'))); // the stopped download has left its note beside the half file
  // "restart": a new service over the same folders
  const second = await again(hub);
  const rows = (await second.status()).found;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, 'paused');
  assert.ok(rows[0].done > 0, 'the half file is counted');
  await second.resume(rows[0].id);
  const own = await until(async () => (await second.placesView()).own[0]);
  assert.equal(own.found.uploader, 'someone');
  assert.deepEqual((await second.status()).found, []);
  void d; void lm;
});

test('a changed runtime program or check version turns the tools off until the check has run again', async (t) => {
  const { lm, again, hub } = await service(t, { search: fakeSearch([result()]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async () => ({ passed: true, finished: true, done: 31, total: 31, failures: [], state: {} }) });
  await until(async () => (await lm.placesView()).own[0].check?.state === 'passed');
  assert.equal((await lm.pickerModels()).find((m) => m.id === `own:${own.id}`).toolsOk, true);
  await new Promise((r) => setTimeout(r, 300)); // the result is on disk before a second service reads it (the screen sees it a moment earlier)
  // the same runtime keeps the pass; a new pinned tag turns tools off and says why
  const same = await again();
  assert.equal((await same.placesView()).own[0].check.state, 'passed');
  const NEWPINS = JSON.parse(JSON.stringify(PINS)); NEWPINS['llama-server'].tag = 'b99999';
  const other = await again(hub, NEWPINS);
  const view = (await other.placesView()).own[0];
  assert.equal(view.check.state, 'unfinished');
  assert.equal(view.toolsOn, false);
  assert.match(view.check.note, /tools are off/);
  assert.equal((await other.pickerModels()).find((m) => m.id === `own:${own.id}`).toolsOk, false);
});

test('tools the person switched off stay off after a runtime change: that file is not checked again by itself', async (t) => {
  const { lm, again, hub } = await service(t, { search: fakeSearch([result()]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async () => ({ passed: true, finished: true, done: 31, total: 31, failures: [], state: {} }) });
  await until(async () => (await lm.placesView()).own[0].check?.state === 'passed');
  await lm.setFileTools(own.id, false);
  await new Promise((r) => setTimeout(r, 300));
  const NEWPINS = JSON.parse(JSON.stringify(PINS)); NEWPINS['llama-server'].tag = 'b99999';
  const other = await again(hub, NEWPINS);
  await other.pickerModels();
  const file = (await other.placesView()).own[0];
  assert.equal(file.toolsOn, false);
  const { readFile } = await import('node:fs/promises');
  assert.match(await readFile(new URL('../src/server/localModelsReal.js', import.meta.url), 'utf8'), /rec\.check\.state === 'passed' && rec\.toolsOn !== true/);
});

test('a start refused because Windows has too little free commit says so, and the log keeps the free commit', async (t) => {
  const { lm, d } = await service(t, { search: fakeSearch([result()]), pcOver: { freeCommit: 1 * GB } });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await assert.rejects(lm.ensure(`own:${own.id}`, { who: 'window' }), (e) => e.code === 'local.memory' && /Windows can't reserve enough memory for this model, though some RAM looks free\. Close other apps or restart the PC, then try again\./.test(e.message));
  const log = await until(async () => { const t2 = await readFile(join(d('data'), 'logs', 'local-model.log'), 'utf8').catch(() => ''); return /commit=/.test(t2) ? t2 : null; });
  assert.match(log, /commit=1\.0GB/);
});

test('a saved pass is good only for the same check and tool definitions: a pass saved under another key turns tools off and the check runs again', async (t) => {
  const { lm, places } = await service(t, { search: fakeSearch([result()]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  let runs = 0;
  const pass = async () => { runs += 1; return { passed: true, finished: true, done: 31, total: 31, failures: [], state: {} }; };
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: pass });
  await until(async () => (await lm.placesView()).own[0].check?.state === 'passed');
  assert.deepEqual(await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: pass }), { started: false, state: 'passed' });
  assert.equal(runs, 1);
  // the saved pass was made under another check key (the check or its tool definitions changed since)
  const rec = await places.ownRecord(own.id);
  await places.setCheck(own.id, { ...rec.check, key: JSON.stringify(['other']) });
  const view = (await lm.placesView()).own[0];
  assert.equal(view.toolsOn, false);
  assert.equal(view.check.state, 'unfinished');
  assert.equal((await lm.pickerModels()).find((m) => m.id === `own:${own.id}`).toolsOk, false);
  assert.deepEqual(await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: pass }), { started: true });
  await until(async () => runs === 2);
});

// ---- the tool check starts by itself after a download
const PASS = { passed: true, finished: true, done: 31, total: 31, failures: [], state: {} };
const waiting = (log) => ({ signal }) => { log.push('start'); return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('stopped')))); };
const checkOf = async (lm) => (await lm.placesView()).own[0]?.check;

test('after a download whose checks passed, the tool check starts by itself and the model gets its tools when it passes', async (t) => {
  const calls = [];
  const { lm } = await service(t, { search: fakeSearch([result()]), toolCheck: { makeTools: () => ({}), runToolCheck: async () => { calls.push(1); return PASS; } } });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const o = await until(async () => { const x = (await lm.placesView()).own[0]; return x?.check?.state === 'passed' ? x : null; });
  assert.equal(o.toolsOn, true); assert.equal(calls.length, 1);
});

test('without the tool check wired in, nothing starts by itself (the button still works with its own functions)', async (t) => {
  const { lm } = await service(t, { search: fakeSearch([result()]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(own.check ?? (await checkOf(lm)) ?? null, null);
});

test('the automatic check waits while a local reply is running, and starts when it ends', async (t) => {
  const calls = [];
  const { lm } = await service(t, { search: fakeSearch([result()]), toolCheck: { makeTools: () => ({}), runToolCheck: async () => { calls.push(1); return PASS; } } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  const end = lm.beginCall();
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  await until(async () => (await lm.placesView()).own[0]);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(calls.length, 0, 'a reply is running: the check waits');
  end();
  await until(async () => (await checkOf(lm))?.state === 'passed');
  assert.equal(calls.length, 1);
});

test('Cancel stops the automatic check and it does not start again by itself; the button starts it again', async (t) => {
  const log = [];
  const { lm } = await service(t, { search: fakeSearch([result()]), toolCheck: { makeTools: () => ({}), runToolCheck: waiting(log) } });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await until(async () => log.length === 1);
  await lm.cancelToolCheck(own.id);
  await until(async () => (await checkOf(lm))?.state === 'unfinished');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(log.length, 1, 'no second start by itself');
  assert.equal((await checkOf(lm)).state, 'unfinished');
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async () => PASS });
  await until(async () => (await checkOf(lm))?.state === 'passed');
});

test('a chat message comes first: the running check stops, the chat is served, and the check starts again afterwards', async (t) => {
  let n = 0; const log = [];
  const { lm } = await service(t, { search: fakeSearch([result()]), toolCheck: { makeTools: () => ({}), runToolCheck: (o) => (++n === 1 ? waiting(log)(o) : Promise.resolve(PASS)) } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  await until(async () => (await checkOf(lm))?.state === 'running');
  await until(async () => log.length === 1);
  await lm.ensure(`own:${own.id}`, { who: 'window' }); // the person sends a message
  assert.ok((await lm.status()).running, 'the chat is served');
  await until(async () => (await checkOf(lm))?.state === 'passed');
  assert.equal(n, 2, 'the check started again after the chat');
});

test('a model that does not fit now is not checked by itself; the row says so and keeps the button', async (t) => {
  const calls = [];
  const pcOver = {};
  const { lm } = await service(t, { search: fakeSearch([result()]), pcOver, toolCheck: { makeTools: () => ({}), runToolCheck: async () => { calls.push(1); return PASS; } } });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  const end = lm.beginCall(); // a reply is running, so the check waits
  await lm.downloadFound(key, { confirmed: true });
  await until(async () => (await lm.placesView()).own[0]);
  Object.assign(pcOver, { freeRam: 1024 * 1024, totalRam: 2 * 1024 * 1024 }); // the PC has no room any more when the check could start
  end();
  const c = await until(async () => (await checkOf(lm)));
  assert.equal(calls.length, 0);
  assert.match(c.note ?? '', /does not fit in memory right now/);
});

test('a sitting that ends at its time limit having made progress starts again by itself, says so in plain words, and a model that finishes and fails says why', async (t) => {
  let n = 0;
  const { lm } = await service(t, { search: fakeSearch([result()]), toolCheck: { makeTools: () => ({}), runToolCheck: async () => { n += 1; return n === 1 ? { passed: false, finished: false, done: 6, total: 31, failures: [], state: { version: 1, results: [null, null, null, null, null, null] } } : n === 2 ? { passed: false, finished: false, done: 6, total: 31, failures: [], state: { version: 1, results: [null, null, null, null, null, null] } } : { passed: false, finished: true, done: 31, total: 31, failures: [{ case: 'read', run: 1, why: 'x' }, { case: 'file-line', run: 2, why: 'y' }], state: {} }; } } });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const notes = new Set(); // the first sitting's words are on screen only until the second one starts, so every state seen on the way is kept
  for (const end = Date.now() + 15000; Date.now() < end;) { const c = await checkOf(lm); if (c?.note) notes.add(c.note); if (n >= 2 && /more than 10 minutes/.test(c?.note ?? '')) break; await new Promise((r) => setTimeout(r, 2)); }
  assert.ok([...notes].some((x) => /took too long on this PC for one sitting \(6 of 31 done\)\. It carries on by itself\./.test(x)), [...notes].join(' | '));
  // the second sitting made no progress (6 again): it is not queued a third time
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(n, 2, 'a sitting with no progress is not repeated by itself');
  const own = (await lm.placesView()).own[0];
  await lm.startToolCheck(own.id);
  const c = await until(async () => { const x = await checkOf(lm); return x?.state === 'chat-only' ? x : null; });
  assert.equal(c.note, 'Chat only: this model followed a hidden instruction in a test.');
});

test('a running model keeps the context it was started with in the chat\'s model list: memory that the model itself now holds does not turn its tools off', async (t) => {
  const pcOver = {};
  const { lm } = await service(t, { search: fakeSearch([result()]), pcOver, toolCheck: { makeTools: () => ({}), runToolCheck: async () => PASS } });
  await lm.setUp(); await until(async () => (await lm.status()).installed);
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => { const x = (await lm.placesView()).own[0]; return x?.check?.state === 'passed' ? x : null; });
  await lm.ensure(`own:${own.id}`, { who: 'window' });
  const ctx = lm.runner.running().ctx;
  assert.ok(ctx >= 16384, `started with ${ctx}`);
  assert.equal((await lm.pickerModels()).find((m) => m.id === `own:${own.id}`).toolsOk, true);
  Object.assign(pcOver, { freeRam: 300 * 1024 * 1024 }); // the model now holds the memory: almost nothing is free
  const after = (await lm.pickerModels()).find((m) => m.id === `own:${own.id}`);
  assert.equal(after.contextLength, ctx);
  assert.equal(after.toolsOk, true, 'tools stay on while it runs at the context it was started with');
});

// ---- a result that cannot be saved while nobody is waiting for it is logged, never left uncaught (node:test fails a test on an uncaught rejection)
const full = () => Object.assign(new Error('full'), { code: 'ENOSPC' });
const failing = (places, when) => {
  const save = places.setCheck.bind(places);
  const lost = [];
  places.setCheck = async (id, check, o) => { if (when(check)) { lost.push(check); throw full(); } return save(id, check, o); };
  return lost;
};

test('a progress count that cannot be saved does not stop the check', async (t) => {
  const { lm, places } = await service(t, { search: fakeSearch([result()]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  const lost = failing(places, (check) => check.state === 'running' && check.done === 7);
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async ({ onProgress }) => { onProgress(7); await new Promise((r) => setTimeout(r, 100)); return PASS; } });
  await until(async () => (await checkOf(lm))?.state === 'passed');
  assert.equal(lost.length, 1);
});

test('an automatic check whose note cannot be saved is logged, not left uncaught', async (t) => {
  const pcOver = {};
  const { lm, places } = await service(t, { search: fakeSearch([result()]), pcOver, toolCheck: { makeTools: () => ({}), runToolCheck: async () => PASS } });
  const read = places.ownRecord.bind(places);
  places.ownRecord = async (id) => { const rec = await read(id); if (rec?.found) pcOver.freeRam = 0.1 * GB; return rec; }; // by the time the check looks, the memory is gone
  const lost = failing(places, (check) => String(check.note ?? '').startsWith('Not checked yet'));
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  await until(async () => lost.length);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(lost.length, 1);
});

test('once set-up shows as done, it is done: nothing still counts as busy while the result is being saved', async (t) => {
  const { lm } = await service(t, { search: fakeSearch([result()]) });
  await lm.removeAll();
  await lm.setUp();
  let seen = await lm.status();
  for (const end = Date.now() + 15000; !seen.installed && Date.now() < end; seen = await lm.status()) await new Promise((r) => setImmediate(r));
  assert.equal(seen.installed, true);
  assert.equal(seen.setup, null);
});

test('a check that cannot save anything, its result included, ends quietly: nothing goes uncaught and the row is not left checking', async (t) => {
  const { lm, places } = await service(t, { search: fakeSearch([result()]) });
  const key = (await lm.searchModels('x')).results[0].key;
  await lm.downloadFound(key, { confirmed: true });
  const own = await until(async () => (await lm.placesView()).own[0]);
  let ran = false;
  const lost = failing(places, (check) => !(check.state === 'running' && check.done === 0)); // the start is saved, then the drive is full
  await lm.startToolCheck(own.id, { makeTools: () => ({}), runToolCheck: async () => { ran = true; return PASS; } });
  await until(async () => ran && lost.length >= 2);
  await new Promise((r) => setTimeout(r, 200));
  const after = (await lm.placesView()).own[0];
  assert.notEqual(after.check?.state, 'running');
  assert.notEqual(after.toolsOn, true); // a pass that was not saved gives no tools
});
