// The key mark: a chat reply answered with the key proves it, a 401 says it is refused, and nothing is sent only to test it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProviderRegistry, memorySecretStore, defaultProbe } from '../src/providers/connections.js';
import { watchKey } from '../src/server/keyMark.js';
import { keyMarkOf } from '../src/ui/key-mark.js';

const catalog = [
  { id: 'nvidia', name: 'Open', kind: 'apiKey', defaultBaseUrl: 'https://open.test/v1' },
  { id: 'opencode-console', name: 'Zen', kind: 'apiKey', defaultBaseUrl: 'https://zen.test/v1' },
];
const make = async () => {
  const registry = createProviderRegistry({ secrets: memorySecretStore(), catalog, probe: async () => ({ ok: true, keyVerified: false }) });
  await registry.connect('nvidia', { apiKey: 'sk-invented-0001' });
  await registry.connect('opencode-console', { apiKey: 'sk-invented-0009' });
  return registry;
};
const mark = (registry) => { const p = registry.list()[0]; return [p.keyVerified, p.keyRefused]; };

test('the first answered reply verifies the key; a 401 refuses it; 403 and 429 change nothing', async () => {
  const r = await make();
  const ticket = () => r.keyTicket('https://open.test/v1', 'paid-model');
  assert.equal(r.keyAnswered(ticket(), 403), false);
  assert.equal(r.keyAnswered(ticket(), 429), false);
  assert.deepEqual(mark(r), [false, false]);
  assert.equal(r.keyAnswered(ticket(), 200), true);
  assert.equal(r.keyAnswered(ticket(), 200), false); // once
  assert.deepEqual(mark(r), [true, false]);
  assert.equal(r.keyAnswered(ticket(), 401), true);
  assert.deepEqual(mark(r), [false, true]);
});

test('only a provider that refuses a chat without a key can prove one (free models too); neither can a reply sent before the connection changed', async () => {
  const r = await make();
  assert.ok(r.keyTicket('https://open.test/v1', 'x:free'));
  assert.equal(r.keyAnswered(r.keyTicket('https://zen.test/v1'), 200), false);
  assert.equal(r.keyTicket('https://elsewhere.test/v1', 'paid-model'), null);
  const old = r.keyTicket('https://open.test/v1', 'paid-model');
  await r.connect('nvidia', { apiKey: 'sk-invented-0002' });
  assert.equal(r.keyAnswered(old, 200), false);
  assert.deepEqual(mark(r), [false, false]);
});

test('a list that is 404 without a key and 200 with it has accepted the key', async () => {
  const answers = async (url, { headers }) => ({ status: headers.authorization ? 200 : 404 });
  assert.equal((await defaultProbe({ baseUrl: 'https://g.test/v1', apiKey: 'sk-invented-0003' }, answers)).keyVerified, true);
});

test('the chat calls report the first answer and a 401, without any request of their own', async () => {
  const seen = [];
  const registry = { keyTicket: (baseUrl) => ({ baseUrl }), keyAnswered: (t, status) => { seen.push(status); return true; } };
  let saved = 0;
  const wrap = (raw) => watchKey(raw, registry, () => { saved += 1; });
  for await (const d of wrap(async function* ok() { yield 'a'; yield 'b'; })({ baseUrl: 'x', apiKey: 'k', model: 'm' })) assert.ok(d);
  await assert.rejects(async () => { for await (const d of wrap(async function* no() { throw Object.assign(new Error('no'), { status: 401 }); })({ baseUrl: 'x', apiKey: 'k', model: 'm' })) assert.fail(d); });
  for await (const d of wrap(async function* keyless() { yield 'a'; })({ baseUrl: 'x', model: 'm' })) assert.ok(d);
  assert.deepEqual(seen, [200, 401]);
  assert.equal(saved, 2);
});

test('an added provider or one that answers anyone proves nothing, still counts a 401, and says it cannot be checked', async () => {
  const r = await make();
  r.addProvider({ id: 'mine', name: 'Mine', kind: 'apiKey', defaultBaseUrl: 'https://mine.test/v1' });
  await r.connect('mine', { apiKey: 'sk-invented-0007' });
  const of = (id) => r.list().find((p) => p.id === id);
  assert.equal(r.keyAnswered(r.keyTicket('https://mine.test/v1'), 200), false);
  assert.equal(r.keyAnswered(r.keyTicket('https://zen.test/v1'), 200), false);
  assert.deepEqual([of('mine').keyVerified, of('mine').keyCheckable, of('opencode-console').keyCheckable, of('nvidia').keyCheckable], [false, false, false, true]);
  assert.equal(keyMarkOf(of('mine')).text, 'can’t be checked');
  assert.equal(keyMarkOf(of('nvidia')).text, 'not used yet');
  assert.equal(r.keyAnswered(r.keyTicket('https://mine.test/v1'), 401), true);
  assert.equal(keyMarkOf(of('mine')).text, 'key refused');
  assert.equal(keyMarkOf({ status: 'connected', kind: 'apiKey', keyVerified: true }), null);
});

test('where a reply proves nothing, a later answered one still takes "key refused" away', async () => {
  const r = await make();
  const zen = () => r.list().find((p) => p.id === 'opencode-console');
  r.keyAnswered(r.keyTicket('https://zen.test/v1'), 401);
  assert.equal(r.keyAnswered(r.keyTicket('https://zen.test/v1'), 200), true);
  assert.deepEqual([zen().keyRefused, zen().keyVerified, keyMarkOf(zen()).text], [false, false, 'can’t be checked']);
  assert.equal(r.keyAnswered(r.keyTicket('https://zen.test/v1'), 200), false);
});
