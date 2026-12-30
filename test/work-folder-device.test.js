// A chat on a whole drive is used on the PC only: a signed-in device reads nothing of its folder. Every folder here is invented inside a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { startApp, post } from './helpers.js';

const J = { 'content-type': 'application/json' };
const PASS = 'correct horse battery staple';

/** A device signed in over the LAN at `level`; returns device(method, path). */
async function makeDevice(t, app, base, level) {
  const on = await (await fetch(`${base}/api/remote`, { method: 'PUT', headers: J, body: JSON.stringify({ enabled: true, passcode: PASS }) })).json();
  t.after(() => app.remote.disable());
  const url = new URL(on.url); const host = url.host;
  const lan = (method, path, headers, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: url.hostname, port: url.port, path, method, headers: { ...(body ? J : {}), ...headers } }, (res) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers })); });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  const signin = await lan('POST', '/api/remote/signin', { host, origin: `http://${host}` }, { passcode: PASS });
  const cookie = String(signin.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const page = await lan('GET', '/src/ui/index.html', { host, cookie });
  const csrf = /name="bunny-csrf" content="([a-f0-9]+)"/.exec(page.text)[1];
  const id = app.remote.list().at(-1).id;
  assert.equal((await fetch(`${base}/api/remote/devices/${id}/level`, { method: 'PATCH', headers: J, body: JSON.stringify({ level }) })).status, 200);
  const device = (method, path, body) => lan(method, path, { host, cookie, origin: `http://${host}`, 'x-bunny-csrf': csrf }, body);
  device.setLevel = async (next) => { assert.equal((await fetch(`${base}/api/remote/devices/${id}/level`, { method: 'PATCH', headers: J, body: JSON.stringify({ level: next }) })).status, 200); };
  return device;
}

test('a device reads nothing of the folder of a chat on a whole drive; the window still does', async (t) => {
  const drive = await mkdtemp(join(tmpdir(), 'bunny-drive-'));
  t.after(() => rm(drive, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(drive, 'note.txt'), 'kept');
  const { app, base } = await startApp(t, { fake: false, lanAddress: '127.0.0.1', folderRules: { roots: { own: [], held: [], profiles: null }, isDrive: (f) => basename(f).toLowerCase() === basename(drive).toLowerCase() } });
  const chat = (await post(base, '/api/sessions', { title: 'd' })).body;
  assert.equal((await fetch(`${base}/api/sessions/${chat.id}/setting/folder`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: drive }) })).status, 200);
  const routes = ['files', 'file?path=note.txt', 'changes', 'rewind?to=none', 'folder-rules'];
  const device = await makeDevice(t, app, base, 'chats');
  for (const level of ['chats', 'everything']) {
    await device.setLevel(level);
    for (const route of routes) {
      const res = await device('GET', `/api/sessions/${chat.id}/${route}`);
      assert.equal(res.status, 403, `${level} ${route}: ${res.text.slice(0, 120)}`);
      assert.match(res.text, /folder\.wholeDrive|request\.windowOnly/, `${level} ${route}`);
      assert.doesNotMatch(res.text, /kept|note\.txt/);
    }
    const undo = await device('POST', `/api/sessions/${chat.id}/checkpoints/${chat.id}/restore`); // undo of one reply writes files
    assert.equal(undo.status, 403, `${level} restore: ${undo.text.slice(0, 120)}`);
    assert.match(undo.text, /folder\.wholeDrive|request\.windowOnly/);
  }
  assert.match(await (await fetch(`${base}/api/sessions/${chat.id}/files`)).text(), /note\.txt/);
});

// Every route under /api/sessions/<id>/. A route added to the server fails this test until it is listed here and so tried.
const UNDER_A_CHAT = {
  'project-memory': [''], 'project-context': [''], 'allow-kinds': ['', '/all', '/1'], permission: ['/ID'], steps: ['/ID'], changes: [''], files: [''], file: ['?path=note.txt'], commit: [''], rewind: ['', '?to=none'],
  checkpoints: ['/ID/restore'], question: ['/ID'], capability: ['/ID'], browser: ['/ID'], made: ['/ID'], setting: ['/folder', '/permissionMode'], 'folder-rules': ['', '/diff', '/follow', '/read-again', '/ask-again'],
  confine: ['', '/remove'], stop: [''], fork: [''], suggest: [''], compact: [''], export: ['', '?format=json'], messages: ['', '/ID'], 'quick-reply': [''],
};
const FOLDER_ROUTES = ['changes', 'files', 'file', 'rewind', 'checkpoints', 'folder-rules', 'confine', 'commit'];

test('every route under a whole-drive chat gives a device a refusal or nothing of the folder', async (t) => {
  const source = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  const served = [...source.matchAll(/api\\\/sessions\\\/\(\[a-f0-9-\]\{36\}\)\\\/(\([a-z|-]+\)|[a-z-]+)/g)].flatMap((m) => m[1].replace(/[()]/g, '').split('|'));
  assert.deepEqual([...new Set(served)].sort(), Object.keys(UNDER_A_CHAT).sort(), 'list the new route above');
  const drive = await mkdtemp(join(tmpdir(), 'bunny-drive-'));
  t.after(() => rm(drive, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  await writeFile(join(drive, 'note.txt'), 'kept');
  const { app, base } = await startApp(t, { fake: false, lanAddress: '127.0.0.1', folderRules: { roots: { own: [], held: [], profiles: null }, isDrive: (f) => basename(f).toLowerCase() === basename(drive).toLowerCase() } });
  const chat = (await post(base, '/api/sessions', { title: 'd' })).body;
  const putFolder = async () => assert.equal((await fetch(`${base}/api/sessions/${chat.id}/setting/folder`, { method: 'PATCH', headers: J, body: JSON.stringify({ value: drive }) })).status, 200);
  await putFolder();
  const device = await makeDevice(t, app, base, 'everything');
  const said = new RegExp(`${basename(drive)}|note\\.txt|kept`, 'i');
  // a chat's own record carries its folder's path to a device, as GET /api/sessions/<id> does; nothing else of the folder may be in an answer
  const withoutRecordFolder = (text) => { try { const { folder, ...rest } = JSON.parse(text); return JSON.stringify(rest); } catch { return text; } };
  const open = [];
  for (const [name, tails] of Object.entries(UNDER_A_CHAT)) {
    for (const tail of tails) {
      for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
        const route = `${name}${tail.replace('ID', chat.id)}`;
        const res = await device(method, `/api/sessions/${chat.id}/${route}`, method === 'GET' ? undefined : {});
        if (FOLDER_ROUTES.includes(name) && res.status < 400) open.push(`${method} ${name}${tail} ${res.status}`);
        else if (res.status !== 403 && said.test(withoutRecordFolder(res.text))) open.push(`${method} ${name}${tail} ${res.status} names the folder: ${res.text.slice(0, 80)}`);
        if ((await (await fetch(`${base}/api/sessions/${chat.id}`)).json()).folder !== drive) {
          if (!(method === 'PATCH' && route === 'setting/folder')) open.push(`${method} ${name}${tail} ${res.status} changed the chat's folder`); // a device on Everything may change a chat's folder (the owner, 2026-12-27)
          await putFolder();
        }
      }
    }
  }
  assert.deepEqual(open, []);
});
