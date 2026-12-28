// Search of Hugging Face for model files: what is sent, what is kept from the answers, and the limits. Stand-in answers only; nothing here reaches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalSearch } from '../src/server/localSearch.js';

const REV = 'a'.repeat(40);
const sum = (c) => c.repeat(64);
const file = (rfilename, size = 1000, sha = sum('b')) => ({ rfilename, size, lfs: { sha256: sha, size } });
const listing = (id, over = {}) => ({
  id, sha: REV, gated: false, private: false, pipeline_tag: 'text-generation',
  tags: ['gguf', 'license:apache-2.0', 'base_model:acme/tiny', 'base_model:quantized:acme/tiny'],
  cardData: { license: 'apache-2.0', base_model: 'acme/tiny' },
  gguf: { architecture: 'qwen2', context_length: 32768 },
  siblings: [file('README.md'), file('tiny-Q8_0.gguf', 8000), file('tiny-Q4_K_M.gguf', 4000), file('tiny-Q2_K.gguf', 2000)],
  ...over,
});
const answer = (status, body, headers = {}) => ({ status, headers, body: (async function* () { yield Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)); })() });

/** A stand-in Hugging Face: `repos` by id; the search answers their ids. `calls` keeps every request. */
function hub(repos, { search, at } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    calls.push({ url, headers: init.headers });
    const special = at?.(u);
    if (special) return special;
    if (u.pathname === '/api/models') return answer(200, search ?? Object.keys(repos).map((id) => ({ id })));
    const id = decodeURIComponent(u.pathname.slice('/api/models/'.length));
    return repos[id] ? answer(200, repos[id]) : answer(404, { error: 'Repository not found' });
  };
  return { fetchImpl, calls };
}
const make = (h, over = {}) => createLocalSearch({ fetchImpl: h.fetchImpl, architectures: ['qwen2', 'llama'], clock: () => 0, ...over });

test('a search sends the typed words and fixed filters to huggingface.co, with no token, and returns one result per repo', async () => {
  const h = hub({ 'bob/Tiny-GGUF': listing('bob/Tiny-GGUF') });
  const got = await make(h).search('  tiny model & more  ');
  const first = new URL(h.calls[0].url);
  assert.equal(first.origin + first.pathname, 'https://huggingface.co/api/models');
  assert.deepEqual([...first.searchParams], [['search', 'tiny model & more'], ['filter', 'gguf'], ['limit', '20']]);
  assert.equal(h.calls[1].url, 'https://huggingface.co/api/models/bob/Tiny-GGUF?blobs=true');
  for (const c of h.calls) assert.deepEqual(Object.keys(c.headers).sort(), ['accept', 'user-agent']);
  assert.deepEqual(got, [{ repo: 'bob/Tiny-GGUF', uploader: 'bob', revision: REV, file: 'tiny-Q4_K_M.gguf', size: 4000, sha256: sum('b'), licence: 'apache-2.0', baseModel: 'acme/tiny', architecture: 'qwen2', contextLength: 32768, uncensoredHint: false, gated: false }]);
});

test('files(repo) lists every usable file, largest first, without asking again; unusable files are left out', async () => {
  const siblings = [file('m-Q4_K_M.gguf', 4000), file('m-Q8_0.gguf', 8000), file('m-00001-of-00002.gguf'), file('mmproj-m.gguf'), file('sub/m.gguf'), file('..gguf.exe'), file('a b.gguf'),
    { rfilename: 'nohash.gguf', size: 10 }, file('badhash.gguf', 10, 'zz'), file('zero.gguf', 0), file('huge.gguf', 1e15)];
  const h = hub({ 'bob/M-GGUF': listing('bob/M-GGUF', { siblings }) });
  const s = make(h);
  await s.search('m');
  const n = h.calls.length;
  assert.deepEqual((await s.files('bob/M-GGUF')).map((f) => f.file), ['m-Q8_0.gguf', 'm-Q4_K_M.gguf']);
  assert.equal(h.calls.length, n);
});

test('the default file is Q4_K_M, else the next smaller one, else the smallest', async () => {
  const pick = async (names) => (await make(hub({ 'a/b': listing('a/b', { siblings: names.map(([f, size]) => file(f, size)) }) })).search('x'))[0].file;
  assert.equal(await pick([['m-Q8_0.gguf', 8], ['m-Q3_K_M.gguf', 3], ['m-q4_k_m.gguf', 4]]), 'm-q4_k_m.gguf');
  assert.equal(await pick([['m-Q8_0.gguf', 8], ['m-Q3_K_M.gguf', 3], ['m-Q2_K.gguf', 2]]), 'm-Q3_K_M.gguf');
  assert.equal(await pick([['m-Q8_0.gguf', 8], ['m-F16.gguf', 16]]), 'm-Q8_0.gguf');
});

test('gated, private, unknown-architecture, other-task and commit-less repos are not shown', async () => {
  const bad = { 'a/gated': { gated: 'auto' }, 'a/private': { private: true }, 'a/arch': { gguf: { architecture: 'mystery' } }, 'a/noarch': { gguf: undefined },
    'a/image': { pipeline_tag: 'text-to-image' }, 'a/nocommit': { sha: 'main' }, 'a/nofile': { siblings: [file('README.md')] }, 'a/other': { id: 'else/where' } };
  const repos = Object.fromEntries(Object.entries(bad).map(([id, over]) => [id, listing(id, over)]));
  repos['a/good'] = listing('a/good', { pipeline_tag: undefined });
  const got = await make(hub(repos)).search('x');
  assert.deepEqual(got.map((r) => r.repo), ['a/good']);
});

test('names that are not a plain owner/repo are never asked for', async () => {
  const h = hub({}, { search: [{ id: '../x' }, { id: 'a/b/c' }, { id: 'a/..' }, { id: 'a/b?x=1' }, { id: 7 }, {}, null] });
  assert.deepEqual(await make(h).search('x'), []);
  assert.equal(h.calls.length, 1);
});

test('a licence and base model that are missing or odd are null; uncensored words are noticed; control characters are stripped', async () => {
  const h = hub({ 'a/Tiny-Abliterated': listing('a/Tiny-Abliterated', { tags: ['gguf'], cardData: { license: 'x‮y\nz', base_model: ['not a repo'] } }), 'a/plain': listing('a/plain', { tags: undefined, cardData: undefined }) });
  const got = await make(h).search('x');
  assert.deepEqual([got[0].uncensoredHint, got[0].licence, got[0].baseModel], [true, 'xyz', null]);
  assert.deepEqual([got[1].uncensoredHint, got[1].licence, got[1].baseModel], [false, null, null]);
});

test('a pasted repo name or link looks at that repo only', async () => {
  for (const typed of ['bob/Tiny-GGUF', 'https://huggingface.co/bob/Tiny-GGUF', 'huggingface.co/bob/Tiny-GGUF/tree/main', 'https://huggingface.co/bob/Tiny-GGUF/blob/main/tiny-Q4_K_M.gguf']) {
    const h = hub({ 'bob/Tiny-GGUF': listing('bob/Tiny-GGUF') });
    assert.equal((await make(h).search(typed)).length, 1, typed);
    assert.deepEqual(h.calls.map((c) => c.url), ['https://huggingface.co/api/models/bob/Tiny-GGUF?blobs=true'], typed);
  }
});

test('nothing typed sends nothing; long words are cut to 100', async () => {
  const h = hub({});
  assert.deepEqual(await make(h).search('   '), []);
  assert.equal(h.calls.length, 0);
  await make(h).search('y'.repeat(500));
  assert.equal(new URL(h.calls[0].url).searchParams.get('search').length, 100);
});

const fails = (promise, code) => assert.rejects(promise, (e) => e.code === code);

test('errors carry a code: offline, busy, tooBig, bad', async () => {
  const one = (special, over) => make(hub({}, { at: special }), over).search('x');
  await fails(one(() => Promise.reject(new Error('getaddrinfo ENOTFOUND'))), 'search.offline');
  await fails(one(() => answer(429, '{}')), 'search.busy');
  await fails(one(() => answer(302, '', { location: 'https://elsewhere.example/' })), 'search.bad');
  await fails(one(() => answer(500, '{}')), 'search.bad');
  await fails(one(() => answer(200, 'not json')), 'search.bad');
  await fails(one(() => answer(200, { not: 'a list' })), 'search.bad');
  await fails(one(() => answer(200, `[${' '.repeat(1024 * 1024)}]`)), 'search.tooBig');
  await fails(make(hub({}, { at: () => answer(200, ' '.repeat(2 * 1024 * 1024 + 1)) })).files('a/b'), 'search.tooBig');
  await fails(make(hub({})).files('a/missing'), 'search.bad');
  await fails(make(hub({})).files('../../x'), 'search.bad');
});

test('a request that gets no answer is ended after the time limit', async () => {
  const hang = (url, { signal }) => new Promise((ok, no) => signal.addEventListener('abort', () => no(signal.reason)));
  await fails(createLocalSearch({ fetchImpl: hang, architectures: [], clock: () => 0, timeoutMs: 20 }).search('x'), 'search.offline');
});

test('Cancel stops the search and is passed on as a cancel, not as an error of Hugging Face', async () => {
  const stop = new AbortController();
  const hang = (url, { signal }) => new Promise((ok, no) => { signal.addEventListener('abort', () => no(signal.reason)); stop.abort(); });
  await assert.rejects(createLocalSearch({ fetchImpl: hang, architectures: [], clock: () => 0 }).search('x', { signal: stop.signal }), (e) => e.name === 'AbortError');
});

test('one request at a time, and the same search is not sent twice', async () => {
  let open = 0; let most = 0;
  const repos = { 'a/one': listing('a/one'), 'a/two': listing('a/two') };
  const h = hub(repos);
  const slow = async (url, init) => { open += 1; most = Math.max(most, open); await new Promise((r) => setTimeout(r, 5)); open -= 1; return h.fetchImpl(url, init); };
  const s = createLocalSearch({ fetchImpl: slow, architectures: ['qwen2'], clock: () => 0 });
  await Promise.all([s.search('x'), s.search('y')]);
  assert.equal(most, 1);
  const n = h.calls.length;
  await s.search('x');
  assert.equal(h.calls.length, n);
});

test('after many requests in five minutes, and after "too many" from Hugging Face, nothing is sent until the time is over', async () => {
  let now = 0;
  const h = hub({});
  const s = make(h, { clock: () => now });
  for (let i = 0; i < 100; i += 1) await s.search(`w${i}`);
  await fails(s.search('more'), 'search.busy');
  assert.equal(h.calls.length, 100);
  now = 5 * 60_000 + 1;
  await s.search('more');
  assert.equal(h.calls.length, 101);

  let limited = true;
  const g = hub({}, { at: () => (limited ? answer(429, '{}') : null) });
  const t = make(g, { clock: () => now });
  await fails(t.search('x'), 'search.busy');
  limited = false;
  await fails(t.search('y'), 'search.busy');
  assert.equal(g.calls.length, 1);
  now += 5 * 60_000 + 1;
  assert.deepEqual(await t.search('y'), []);
});
