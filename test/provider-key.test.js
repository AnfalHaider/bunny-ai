// F7: test the connection and change the key.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createProviderRegistry, memorySecretStore, defaultProbe } from '../src/providers/connections.js';
import { discoverModels } from '../src/providers/discovery.js';
import { isWindowOnlyRoute } from '../src/server/windowOnly.js';
import { startApp, post, json } from './helpers.js';

const OLD = 'sk-old-key-000000001111';
const NEW = 'sk-new-key-000000002222';

async function connected(probe) {
  const secrets = memorySecretStore();
  const registry = createProviderRegistry({ secrets, probe });
  await registry.connect('openai', { apiKey: OLD });
  return { registry, secrets, row: () => registry.list().find((p) => p.id === 'openai') };
}
const accepts = async () => ({ ok: true, keyVerified: true });

test('a rejected new key leaves the old one stored and the provider connected', async () => {
  let reject = false;
  const c = await connected(async () => { if (reject) throw new Error('boom ' + NEW); return { ok: true, keyVerified: true }; });
  reject = true;
  await assert.rejects(c.registry.replaceKey('openai', NEW), (e) => !e.message.includes(NEW));
  assert.equal(c.secrets.get('provider:openai'), OLD);
  assert.equal(c.row().status, 'connected');
  await assert.rejects(c.registry.test('openai'));
});

test('a key that cannot be checked is saved only on the second press; a store failure keeps the old one', async () => {
  let verified = true;
  const c = await connected(async () => ({ ok: true, keyVerified: verified }));
  assert.equal((await c.registry.test('openai')).message, 'Connected. The key was accepted.');
  assert.equal(c.row().keyVerified, true);
  verified = false;
  assert.match((await c.registry.test('openai')).message, /does not check keys/);
  assert.deepEqual(await c.registry.replaceKey('openai', NEW), { saved: false, unverified: true });
  assert.equal(c.secrets.get('provider:openai'), OLD);
  const res = await c.registry.replaceKey('openai', NEW, { unverified: true });
  assert.equal(res.saved, true);
  assert.equal(c.secrets.get('provider:openai'), NEW);
  assert.ok(!JSON.stringify(res).includes(NEW));
  c.secrets.set = () => { throw new Error('disk'); };
  await assert.rejects(c.registry.replaceKey('openai', OLD, { unverified: true }), { code: 'secret.failed' });
  assert.equal(c.secrets.get('provider:openai'), NEW);
});

test('a redirect is never followed with the key: the second host is not asked', async (t) => {
  const seen = [];
  const listen = (handler) => new Promise((ok) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => ok(s)); });
  const other = await listen((req, res) => { seen.push(req.headers.authorization ?? ''); res.end('{"data":[]}'); });
  const first = await listen((req, res) => {
    if (!req.headers.authorization) { res.statusCode = 401; return res.end(); }
    res.writeHead(302, { location: `http://127.0.0.1:${other.address().port}/models` }); return res.end();
  });
  t.after(() => { first.close(); other.close(); });
  const baseUrl = `http://127.0.0.1:${first.address().port}`;
  await assert.rejects(defaultProbe({ baseUrl, apiKey: NEW }), { message: 'The provider sent us elsewhere' });
  await assert.rejects(discoverModels({ baseUrl, apiKey: NEW }), { message: 'The provider sent us elsewhere' });
  assert.deepEqual(seen, []);
});

test('the two routes: an address in the body is ignored, no answer holds a key, and the desktop app wants the window', async (t) => {
  const asked = [];
  const probe = async (c) => { asked.push(c.baseUrl); return { ok: true, keyVerified: true }; };
  const w = await startApp(t, { probe });
  await post(w.base, '/api/providers/openai/connect', { apiKey: OLD });
  const put = await json(w.base, '/api/providers/openai/key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apiKey: NEW, baseUrl: 'https://elsewhere.example/v1' }) });
  assert.equal(put.status, 200);
  assert.equal(put.body.saved, true);
  assert.ok(!JSON.stringify(put.body).includes(NEW));
  const tested = await post(w.base, '/api/providers/openai/test', { baseUrl: 'https://elsewhere.example/v1' });
  assert.equal(tested.status, 200);
  assert.ok(asked.every((u) => !u.includes('elsewhere')), asked.join(' '));
  assert.equal(isWindowOnlyRoute('PUT', '/api/providers/openai/key'), true);
  assert.equal(isWindowOnlyRoute('POST', '/api/providers/openai/test'), true);
  const desktop = await startApp(t, { probe, folderPickerOnly: true });
  assert.equal((await post(desktop.base, '/api/providers/openai/test', {})).status, 403);
});

test('a Disconnect pressed while a test or a new key is still out is not undone by it', async () => {
  let release = null;
  const c = await connected(async () => { if (release === 'hold') await new Promise((ok) => { release = ok; }); return { ok: true, keyVerified: true }; });
  release = 'hold';
  const testing = c.registry.test('openai');
  await new Promise((ok) => setImmediate(ok));
  await c.registry.disconnect('openai');
  release();
  await testing;
  assert.equal(c.row().status, 'disconnected');

  await c.registry.connect('openai', { apiKey: OLD });
  release = 'hold';
  const replacing = c.registry.replaceKey('openai', NEW);
  await new Promise((ok) => setImmediate(ok));
  const gone = c.registry.disconnect('openai');
  release();
  await Promise.all([replacing, gone]);
  assert.equal(c.row().status, 'disconnected');
  assert.equal(c.secrets.get('provider:openai'), null);
});
