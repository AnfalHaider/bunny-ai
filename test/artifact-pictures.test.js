// The still picture of an html artifact: taken by the page check, kept by id, served as a PNG, gone with its artifact or chat. The window is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPictureStore, MAX_PICTURE_BYTES, MAX_PICTURES } from '../src/server/artifactPictures.js';
import { createPageCheck } from '../electron/pageCheck.js';
import { isWindowOnlyRoute } from '../src/server/windowOnly.js';
import { remotePolicy } from '../src/server/remoteAccess.js';
import { startApp, post, json } from './helpers.js';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (n = 20) => Buffer.concat([Buffer.from(SIGNATURE), Buffer.alloc(n)]);
const uuid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const art = (n, versions = 1) => ({ id: uuid(n), versions: Array(versions).fill({ content: 'x' }) });
const temp = async (t) => { const d = await mkdtemp(join(tmpdir(), 'bunny-pic-')); t.after(() => rm(d, { recursive: true, force: true })); return d; };

test('one picture an artifact, for its newest version, under its id; a private one is never on disk', async (t) => {
  const dir = await temp(t);
  const store = createPictureStore({ dir });
  await store.put(art(1), png());
  await store.put(art(1, 2), png(30));
  assert.equal(await store.get(uuid(1), 1), null);
  assert.equal((await store.get(uuid(1), 2)).length, 38);
  assert.equal((await store.get(uuid(1))).length, 38);
  await store.put(art(2), png(), { memoryOnly: true });
  assert.ok(await store.get(uuid(2)));
  assert.deepEqual((await readdir(dir)).filter((f) => f.endsWith('.png')), [`${uuid(1)}.png`]);
  assert.equal(await createPictureStore({ dir }).get(uuid(2)), null);
  assert.ok(await createPictureStore({ dir }).get(uuid(1)));
  await store.put(art(3), Buffer.concat([png(), Buffer.alloc(MAX_PICTURE_BYTES)]));
  await store.put(art(4), Buffer.from('<html>'));
  assert.equal(await store.get(uuid(3)), null);
  assert.equal(await store.get(uuid(4)), null);
  assert.equal(await store.tried(art(3)), true, 'not made again and again');
  assert.equal(await store.tried(art(3, 2)), false);
  await store.drop(art(1, 2));
  assert.equal(await store.get(uuid(1)), null);
  assert.equal(await store.tried(art(1, 2)), true);
  assert.equal((await readdir(dir)).filter((f) => f.endsWith('.png')).length, 0);
  assert.equal(await store.get('../x'), null);
});

test(`at most ${MAX_PICTURES} pictures are kept, the oldest going first`, async (t) => {
  const dir = await temp(t);
  const store = createPictureStore({ dir });
  for (let n = 1; n <= MAX_PICTURES + 2; n += 1) await store.put(art(n), png());
  assert.equal((await readdir(dir)).filter((f) => f.endsWith('.png')).length, MAX_PICTURES);
  assert.equal(await store.get(uuid(1)), null);
  assert.ok(await store.get(uuid(MAX_PICTURES + 2)));
});

function desk({ size = { width: 1000, height: 700 }, bytes = () => 100 } = {}) {
  const sizes = [];
  const image = (s) => ({ getSize: () => s, isEmpty: () => false, resize: (to) => { sizes.push(to); return image(to); }, toPNG: () => png(bytes(s)) });
  const windows = [];
  class BrowserWindow {
    constructor(o) {
      this.o = o; windows.push(this);
      this.webContents = { on() {}, once() {}, setWindowOpenHandler() {}, executeJavaScriptInIsolatedWorld: async () => [], capturePage: async () => image(size) };
    }
    async loadURL() {}
    destroy() {}
  }
  const fromPartition = () => ({ protocol: { handle() {}, unhandle() {} }, webRequest: { onBeforeRequest() {} }, setProxy: async () => {}, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {} });
  return { BrowserWindow, fromPartition, sizes, windows };
}

test('the check takes the picture itself, at most 640 by 400 and 300 KB, and none of a page over 1 MB', async () => {
  const d = desk();
  const out = await createPageCheck(d)('<p>x</p>');
  assert.deepEqual([...out.picture.subarray(0, 8)], SIGNATURE);
  assert.deepEqual(d.sizes[0], { width: 571, height: 400 });
  assert.equal(d.windows[0].o.webPreferences.offscreen, true);
  const heavy = desk({ bytes: (s) => (s.width > 400 ? MAX_PICTURE_BYTES + 1 : 10) });
  assert.ok((await createPageCheck(heavy)('<p>x</p>')).picture.length <= MAX_PICTURE_BYTES);
  assert.equal((await createPageCheck(desk({ bytes: () => MAX_PICTURE_BYTES + 1 }))('<p>x</p>')).picture, null);
  assert.equal((await createPageCheck(desk())(`<p>${'x'.repeat(1024 * 1024)}</p>`)).picture, null);
});

const doc = '<!doctype html><p>q</p>';
async function app(t, pageCheck = async () => ({ ok: true, text: 'fine', picture: png() })) {
  const made = await startApp(t, { folderPickerOnly: true, pageCheck });
  const { base } = made;
  const { body: chat } = await post(base, '/api/sessions', { title: 'pictures' });
  const create = (title, sessionId = chat.id, kind = 'html', content = doc) => made.app.artifacts.create({ sessionId, title, kind, content });
  const window = async () => (await made.app.adminFetch('/api/artifacts/pictures', { method: 'POST' })).json();
  const picture = (id, q = '') => fetch(`${base}/api/artifacts/${id}/picture${q}`);
  return { ...made, create, window, picture };
}

test('older artifacts get their picture when the window asks, newest first, one a call, a failed one once', async (t) => {
  let fail = true;
  const seen = [];
  const a = await app(t, async (html) => { seen.push(html); if (fail) { fail = false; throw new Error('loop'); } return { ok: true, text: '', picture: png() }; });
  const older = await a.create('older');
  await new Promise((r) => setTimeout(r, 5));
  const newer = await a.create('newer');
  await a.create('note', undefined, 'markdown', 'hello');
  await a.create('left over from a chat that is gone', '00000000-0000-0000-0000-00000000dead'); // it may have been a private one
  assert.deepEqual(await a.window(), { made: null, left: 1 });
  assert.deepEqual(await a.window(), { made: older.id, left: 0 });
  assert.deepEqual(await a.window(), { made: null, left: 0 });
  assert.equal(seen.length, 2);
  assert.equal((await a.picture(newer.id)).status, 404);
  const res = await a.picture(older.id, '?v=1');
  assert.equal(res.status, 200);
  assert.deepEqual([res.headers.get('content-type'), res.headers.get('x-content-type-options'), res.headers.get('content-security-policy')], ['image/png', 'nosniff', "default-src 'none'"]);
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer()).subarray(0, 8)], SIGNATURE);
  const none = await a.picture(older.id, '?v=2');
  assert.deepEqual([none.status, await none.text()], [404, '']);
  await a.app.adminFetch(`/api/artifacts/${older.id}`, { method: 'DELETE' });
  assert.equal((await a.picture(older.id)).status, 404);
  assert.equal((await readdir(join(a.dataDir, 'artifact-pictures'))).some((f) => f.endsWith('.png')), false);
});

test('a private chat\'s picture is served but not on disk; a deleted chat takes its pictures with it', async (t) => {
  const a = await app(t);
  const { body: hidden } = await (async () => post(a.base, '/api/sessions', { title: 'p', incognito: true }))();
  const secret = await a.create('secret', hidden.id);
  await a.window();
  assert.equal((await a.picture(secret.id)).status, 200);
  assert.equal((await readdir(join(a.dataDir, 'artifact-pictures')).catch(() => [])).some((f) => f.endsWith('.png')), false);
  await a.app.adminFetch(`/api/sessions/${hidden.id}`, { method: 'DELETE' });
  assert.equal((await a.picture(secret.id)).status, 404);
});

test('only the window asks for pictures to be made; a device may read one as it reads the artifact', async (t) => {
  const a = await app(t);
  const res = await fetch(`${a.base}/api/artifacts/pictures`, { method: 'POST' });
  assert.equal(res.status, 403);
  assert.equal(isWindowOnlyRoute('POST', '/api/artifacts/pictures'), true);
  assert.equal(remotePolicy('POST', '/api/artifacts/pictures'), false);
  assert.equal(remotePolicy('GET', `/api/artifacts/${uuid(1)}/picture`), true);
  assert.equal((await json(a.base, `/api/artifacts/${uuid(1)}/picture`)).status, 404);
});
