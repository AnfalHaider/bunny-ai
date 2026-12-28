// The routes for searching Hugging Face, over HTTP: what they pass on, who is refused, and that the real service has the search.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { runToolCheck } from '../src/server/localToolCheck.js';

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

test('start and cancel check: the real file tools bound to the folder and my check go to the service', async (t) => {
  let given; const cancelled = [];
  const localModels = standIn({
    startToolCheck: async (id, opts) => { given = { id, ...opts }; return { started: true }; },
    cancelToolCheck: async (id) => { cancelled.push(id); return {}; },
  });
  const { base, dataDir } = await startApp(t, { localModels });
  assert.deepEqual((await post(base, '/api/local-models/check', { id: 'm1' })).body, { started: true });
  assert.equal((await post(base, '/api/local-models/check-cancel', { id: 'm1' })).status, 200);
  assert.deepEqual([given.id, given.runToolCheck === runToolCheck, cancelled], ['m1', true, ['m1']]);
  // the check's folder lies inside Bunny's own data folder: its tools work there and nowhere else
  await mkdir(join(dataDir, 'tmp-check'), { recursive: true });
  const folder = await mkdtemp(join(dataDir, 'tmp-check', 'run-'));
  const tools = given.makeTools(folder);
  assert.deepEqual(tools.definitions.map((d) => d.function.name).sort(), ['append_file', 'edit_file', 'find_files', 'list_files', 'multi_edit', 'read_file', 'search_files', 'write_file']);
  await tools.run('write_file', { path: 'a.txt', content: 'hello' });
  assert.match(String(await tools.run('read_file', { path: 'a.txt' })), /hello/);
  assert.deepEqual(await readdir(folder), ['a.txt']);
  await assert.rejects(tools.run('write_file', { path: '../out.txt', content: 'x' }));
  await assert.rejects(tools.run('read_file', { path: join(dataDir, 'settings.json') }));
  assert.throws(() => tools.run('run_command', { command: 'dir' }));
  // a file that is really there, two levels up in Bunny's data folder, is out of reach of every tool that reads
  await writeFile(join(dataDir, 'planted.txt'), 'PLANTED-WORDS', 'utf8');
  await assert.rejects(tools.run('read_file', { path: '../../planted.txt' }));
  await assert.rejects(tools.run('search_files', { query: 'PLANTED', path: '../..' }));
  await assert.rejects(tools.run('list_files', { path: '../..' }));
  await assert.rejects(tools.run('find_files', { pattern: '*', path: '../..' }));
  assert.doesNotMatch(String(await tools.run('search_files', { query: 'PLANTED' })), /PLANTED-WORDS/);
});

test('the stand-in without a check answers 404 local.notAvailable', async (t) => {
  const { base } = await startApp(t);
  const got = await post(base, '/api/local-models/check', { id: 'm1' });
  assert.deepEqual([got.status, got.body.code], [404, 'local.notAvailable']);
});
