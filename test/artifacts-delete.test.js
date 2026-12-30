// Deleting artifacts: the picture goes exactly with its artifact, the group delete is the window's, a star set in time keeps it, and a private chat saves none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startApp, post } from './helpers.js';
import { deviceRefusal } from '../src/server/remoteAccess.js';
import { isWindowOnlyRoute } from '../src/server/windowOnly.js';
import { chatNames } from '../src/ui/artifacts-view.js';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);

async function app(t) {
  const made = await startApp(t, { folderPickerOnly: true, pageCheck: async () => ({ ok: true, text: 'fine', picture: png }) });
  const { body: chat } = await post(made.base, '/api/sessions', { title: 'pictures' });
  const pictured = async (title) => {
    const a = await made.app.artifacts.create({ sessionId: chat.id, title, kind: 'html', content: '<!doctype html><p>q</p>' });
    await made.app.adminFetch('/api/artifacts/pictures', { method: 'POST' });
    return a;
  };
  const files = async () => (await readdir(join(made.dataDir, 'artifact-pictures')).catch(() => [])).filter((f) => f.endsWith('.png')).sort();
  const api = async (path, method, body) => (await made.app.adminFetch(path, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })).json();
  return { ...made, chat, pictured, files, api };
}

test('a single delete and a group delete each leave no picture file; deleting a normal chat keeps artifact and picture', async (t) => {
  const a = await app(t);
  const one = await a.pictured('one');
  const two = await a.pictured('two');
  const stays = await a.pictured('stays');
  assert.equal((await a.files()).length, 3);
  await a.api(`/api/artifacts/${one.id}`, 'DELETE');
  assert.deepEqual(await a.files(), [`${two.id}.png`, `${stays.id}.png`].sort());
  assert.deepEqual(await a.api('/api/artifacts/delete', 'POST', { ids: [two.id] }), { deleted: [two.id], kept: [] });
  assert.deepEqual(await a.files(), [`${stays.id}.png`]);
  await a.api(`/api/sessions/${a.chat.id}`, 'DELETE');
  assert.deepEqual(await a.files(), [`${stays.id}.png`]);
  assert.equal((await a.api(`/api/artifacts/${stays.id}`, 'GET')).id, stays.id);
});

test('a star set during the ten seconds keeps it; a starred one deleted on purpose goes', async (t) => {
  const a = await app(t);
  const one = await a.pictured('one');
  await a.api(`/api/artifacts/${one.id}`, 'PATCH', { starred: true });
  assert.deepEqual(await a.api(`/api/artifacts/${one.id}?unlessStarred=1`, 'DELETE'), { ok: false, kept: true });
  assert.equal((await a.files()).length, 1);
  assert.deepEqual(await a.api(`/api/artifacts/${one.id}`, 'DELETE'), { ok: true });
  assert.equal((await a.files()).length, 0);
});

test('the group delete is the window’s: no device, also at Everything', () => {
  assert.equal(isWindowOnlyRoute('POST', '/api/artifacts/delete'), true);
  assert.ok(deviceRefusal('POST', '/api/artifacts/delete'));
  assert.equal(deviceRefusal('DELETE', `/api/artifacts/${'0'.repeat(36)}`), null);
});

test('"Save as artifact" from a private chat is refused, and its title is not shown', async (t) => {
  const a = await app(t);
  const { body: hidden } = await post(a.base, '/api/sessions', { title: 'secret title', incognito: true });
  const res = await post(a.base, '/api/artifacts', { sessionId: hidden.id, title: 'x', content: 'words' });
  assert.equal(res.res?.status ?? res.status, 400);
  assert.deepEqual(await a.api('/api/artifacts', 'GET'), []);
  const names = chatNames([{ id: 'a', title: 'Open one' }, { id: 'b', title: 'secret title', incognito: true }]);
  assert.deepEqual([names.get('a'), names.get('b')], ['Open one', '']);
});
