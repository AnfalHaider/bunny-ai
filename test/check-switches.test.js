/** For measuring: each end check and plan rule can be turned off by name. Nothing that protects a file or asks the person is among them. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CHECKS, isOff, unknownChecks } from '../src/server/harness/switches.js';
import { startApp, post } from './helpers.js';

const set = (t, value) => { const before = process.env.BUNNY_CHECKS_OFF; process.env.BUNNY_CHECKS_OFF = value; t.after(() => { if (before === undefined) delete process.env.BUNNY_CHECKS_OFF; else process.env.BUNNY_CHECKS_OFF = before; }); };

test('one name turns off one check, and a name that is not a check is reported', (t) => {
  set(t, 'no-write, named-files  nowrite');
  assert.equal(isOff('no-write'), true);
  assert.equal(isOff('named-files'), true);
  assert.equal(isOff('links'), false);
  assert.deepEqual(unknownChecks(), ['nowrite']);
  for (const n of ['overwrite', 'limits', 'ask', 'permission']) assert.equal(CHECKS.includes(n), false, n);
});

/** Everything the model was sent, for one message whose answers are plain words. */
async function sent(t, content) {
  const { base } = await startApp(t, { fake: false });
  const bodies = [];
  const j = { 'content-type': 'application/json' };
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      if (!raw || !JSON.parse(raw).messages) { res.writeHead(200, j); res.end('{}'); return; }
      bodies.push(raw);
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Sure.' } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/settings`, { method: 'PUT', headers: j, body: JSON.stringify({ modelFilter: 'all' }) });
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'bunny-switch-'))); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(dir, 'a.txt'), 'One\n');
  const { body: s } = await post(base, '/api/sessions', { title: 'switch', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
  await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content, providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) })).text();
  return bodies;
}

const CASES = [
  ['no-write', 'Change the word One to Two in a.txt.', /No file was written or changed/],
  ['named-files', 'Write a short summary of a.txt and save it in out/summary.md.', /these are not there/],
];
for (const [name, ask, words] of CASES) {
  test(`${name}: sent back by default, not when it is off`, async (t) => {
    set(t, '');
    assert.match((await sent(t, ask)).slice(1).join(''), words);
    set(t, name);
    assert.doesNotMatch((await sent(t, ask)).slice(1).join(''), words);
  });
}

test('with every check off the reply is not sent back at all', async (t) => {
  set(t, CHECKS.join(','));
  const all = await sent(t, 'Change the word One to Two in a.txt, run the tests and save a note in out/note.md.');
  assert.equal(all.length, 1);
});
