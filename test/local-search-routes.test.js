// The routes for searching Hugging Face, over HTTP: what they pass on, who is refused, and that the real service has the search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp, post } from './helpers.js';

const standIn = (known) => new Proxy(known, { get: (o, k) => o[k] ?? (k === 'then' ? undefined : () => undefined) });

test('search, other sizes and download pass on only what they should', async (t) => {
  const calls = [];
  const localModels = standIn({
    searchModels: async (text, opts) => { calls.push(['search', text, opts.signal instanceof AbortSignal]); return { results: [], note: null }; },
    otherSizes: async (key) => { calls.push(['sizes', key]); return { results: [], note: null }; },
    downloadFound: async (key, opts) => { calls.push(['download', key, opts]); return { added: true }; },
  });
  const { base } = await startApp(t, { localModels });
  const at = (p, b) => post(base, `/api/local-models/${p}`, b);
  assert.deepEqual((await at('search', { text: 'tiny' })).body, { results: [], note: null });
  await at('search', { text: { a: 1 } });
  await at('search/sizes', { key: 'k1' });
  await at('search/download', { key: 'k1', confirmed: true, useDefault: 'yes', path: 'C:/x' });
  assert.deepEqual(calls, [['search', 'tiny', true], ['search', '', true], ['sizes', 'k1'], ['download', 'k1', { useDefault: false, confirmed: true }]]);
});

test('the stand-in without a search answers 404 local.notAvailable', async (t) => {
  const { base } = await startApp(t);
  const got = await post(base, '/api/local-models/search', { text: 'x' });
  assert.deepEqual([got.status, got.body.code], [404, 'local.notAvailable']);
});

test('the real service is given the search (nothing typed sends nothing)', async (t) => {
  const { base } = await startApp(t, { fake: false });
  const got = await post(base, '/api/local-models/search', { text: '' });
  assert.deepEqual([got.status, got.body], [200, { results: [], note: null }]);
});
