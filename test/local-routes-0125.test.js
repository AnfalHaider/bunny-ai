// The local models routes hand on what the page sends: the person's "keep it on C:" and "I read the warning", and Cancel of a file check. A stand-in service, over HTTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp, post } from './helpers.js';

test('download passes useDefault and confirmed only when they are exactly true; check-cancel reaches the service', async (t) => {
  const calls = [];
  const known = {
    download: async (id, opts) => { calls.push(['download', id, opts]); return { ok: true }; },
    cancelCheck: async () => { calls.push(['cancelCheck']); return { ok: true }; },
  };
  const localModels = new Proxy(known, { get: (o, k) => o[k] ?? (k === 'then' ? undefined : () => undefined) });
  const { base } = await startApp(t, { localModels });
  const one = await post(base, '/api/local-models/download', { id: 'tiny' }); assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal((await post(base, '/api/local-models/download', { id: 'tiny', useDefault: true, confirmed: true })).status, 200);
  assert.equal((await post(base, '/api/local-models/download', { id: 'tiny', useDefault: 'yes', confirmed: 1 })).status, 200);
  assert.equal((await post(base, '/api/local-models/places/check-cancel', {})).status, 200);
  assert.deepEqual(calls, [
    ['download', 'tiny', { useDefault: false, confirmed: false }],
    ['download', 'tiny', { useDefault: true, confirmed: true }],
    ['download', 'tiny', { useDefault: false, confirmed: false }],
    ['cancelCheck'],
  ]);
});
