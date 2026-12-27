import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createPcAttach } from '../electron/pc-attach.js';
import { takeScreenshot } from '../electron/screenshot.js';
import { pcWorld } from './support/pc-world.mjs';
import { createPcFind } from '../src/server/pcFind.js';

// F5: "Find a file on this PC" in the "+" menu. The search is Bunny's own (the window's, nothing goes to a model); what may be attached is judged in the list and again at attach.
const json = { 'content-type': 'application/json' };
const files = {
  'Documents/budget plan.txt': 'The plan for the year.',
  'Documents/budget sheet.xlsx': 'PK',
  'Documents/budget tool.exe': 'MZ',
  'Documents/private/budget diary.txt': 'diary',
  'Documents/budget notes.txt': 'password = hunter2hunter2hunter2\nsecret_key = abcdefabcdefabcdefabcdef12345678',
};

const find = (w, words) => fetch(`${w.base}/api/pcsearch/find`, { method: 'POST', headers: json, body: JSON.stringify({ words }) }).then((r) => r.json());
const attach = (w, ref, admin = true) => {
  const init = { method: 'POST', headers: json, body: JSON.stringify({ ref }) };
  return admin ? w.app.adminFetch('/api/pcsearch/attach-ref', init) : fetch(`${w.base}/api/pcsearch/attach-ref`, init);
};

test('the search lists names, folders and dates for the kinds Bunny opens, nothing else; a program and an excluded folder never appear', async (t) => {
  const w = await pcWorld(t, { files, settings: { pcSearchEnabled: true, pcSearchExcluded: [] } });
  await fetch(`${w.base}/api/settings`, { method: 'PUT', headers: json, body: JSON.stringify({ pcSearchExcluded: [`${w.dirs.home}\\Documents\\private`] }) });
  const r = await find(w, 'budget');
  assert.equal(r.state, 'ok');
  const names = r.results.map((x) => x.name).sort();
  assert.deepEqual(names, ['budget notes.txt', 'budget plan.txt', 'budget sheet.xlsx']);
  for (const x of r.results) assert.deepEqual(Object.keys(x).sort(), ['folder', 'modified', 'name', 'ref', 'size'], 'no path, no snippet, no text');
  assert.equal(w.requests.length, 0, 'nothing was sent to a model');
  assert.equal((await find(w, 'zzzzzz')).state, 'nothing');
  assert.equal((await find(w, '   ')).state, 'bad');
});

test('with Search this PC off nothing is searched', async (t) => {
  const w = await pcWorld(t, { files, settings: { pcSearchEnabled: false } });
  const before = w.indexSeen.length;
  const r = await find(w, 'budget');
  assert.equal(r.state, 'off');
  assert.equal(w.indexSeen.length, before, 'the index was not asked');
});

test('attach: the main process gets the real file for a listed ref; a page cannot ask; a made-up ref, a key file and a folder excluded afterwards are refused', async (t) => {
  const w = await pcWorld(t, { files, settings: { pcSearchEnabled: true, pcSearchExcluded: [] } });
  const r = await find(w, 'budget');
  const plan = r.results.find((x) => x.name === 'budget plan.txt');
  const ok = await (await attach(w, plan.ref)).json();
  assert.deepEqual([ok.ok, ok.name], [true, 'budget plan.txt']);
  assert.match(ok.real, /budget plan\.txt$/i);
  assert.equal((await attach(w, plan.ref, false)).status, 403, 'only the main process, with the admin secret');
  assert.equal((await (await attach(w, 'f9-nothing')).json()).ok, false, 'a made-up ref attaches nothing');
  const notes = r.results.find((x) => x.name === 'budget notes.txt');
  const key = await (await attach(w, notes.ref)).json();
  assert.equal(key.ok, false);
  assert.match(key.reason, /password or key/);
  await fetch(`${w.base}/api/settings`, { method: 'PUT', headers: json, body: JSON.stringify({ pcSearchExcluded: [`${w.dirs.home}\\Documents`] }) });
  assert.equal((await (await attach(w, plan.ref)).json()).ok, false, 'judged again at attach');
});

test('a key far into a long text file is caught at attach (the whole file is looked at); a private chat leaves no words in the record', async (t) => {
  const long = `${'plain words here. '.repeat(8000)}\npassword = hunter2hunter2hunter2\nsecret_key = abcdefabcdefabcdefabcdef12345678\n`;
  const w = await pcWorld(t, { files: { 'Documents/report long.txt': long, 'Documents/report short.txt': 'fine', 'Documents/report wide.txt': 'placeholder' }, settings: { pcSearchEnabled: true } });
  assert.ok(long.length > 64 * 1024);
  const r = await find(w, 'report');
  const byName = Object.fromEntries(r.results.map((x) => [x.name, x]));
  assert.equal((await (await attach(w, byName['report long.txt'].ref)).json()).ok, false, 'the whole file is looked at, not its first 64 KB');
  assert.equal((await (await attach(w, byName['report short.txt'].ref)).json()).ok, true);
  // a UTF-16 file with a password line is read the way its reader will read it, so it is caught
  await writeFile(w.files['Documents/report wide.txt'], Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('password = hunter2hunter2hunter2\r\nsecret_key = abcdefabcdefabcdefabcdef12345678\r\n', 'utf16le')]));
  assert.equal((await (await attach(w, byName['report wide.txt'].ref)).json()).ok, false, 'a UTF-16 key file is refused');
  const quiet = await fetch(`${w.base}/api/pcsearch/find`, { method: 'POST', headers: json, body: JSON.stringify({ words: 'report', incognito: true }) }).then((x) => x.json());
  assert.equal(quiet.state, 'ok');
  const record = JSON.stringify((await (await fetch(`${w.base}/api/pcsearch/activity`)).json()).entries);
  assert.equal((record.match(/"label":"report"/g) ?? []).length, 1, 'only the search from a chat that is not private wrote its words');
});

test('the search and the attach are refused to a device at every level', async (t) => {
  const w = await pcWorld(t, { files, settings: { pcSearchEnabled: true }, startOptions: { lanAddress: '127.0.0.1' } });
  const src = await readFile(new URL('../src/shared/windowOnly.js', import.meta.url), 'utf8');
  assert.match(src, /pcsearch\/\(find\|attach-ref\)/);
  const app = await readFile(new URL('../src/server/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(req\.bunnyRemote \?\? req\.bunnyDevice\) return sendJson\(res, 403[^\n]*\n\s+if \(path === '\/api\/pcsearch\/activity'/, 'the whole /api/pcsearch/ block answers 403 to a device first');
  assert.ok(w.base);
});

test('the main process reads a found file only for Bunny\'s own top frame, by ref, and hands back bytes, never a path', async () => {
  const calls = [];
  const attachRef = createPcAttach({
    resolve: async (ref) => { calls.push(ref); return ref === 'good' ? { ok: true, real: 'C:\\docs\\a.txt' } : { ok: false, reason: 'That result is no longer available. Search again.' }; },
    allowedSender: (e) => e.top === true,
    readFile: async (p) => ({ file: { name: 'a.txt', mime: '', bytes: new Uint8Array([1]) }, from: p }),
    realpath: async (p) => p,
  });
  assert.deepEqual(await attachRef({ top: false }, 'good'), { ok: false, message: 'Not allowed' });
  assert.deepEqual(calls, [], 'a sub-frame sender is refused before anything is looked up');
  assert.deepEqual((await attachRef({ top: true }, 'good')).file.bytes, new Uint8Array([1]));
  assert.equal((await attachRef({ top: true }, 'nope')).ok, false);
  assert.equal((await attachRef({ top: true }, 'x'.repeat(200))).ok, false);
  assert.equal((await attachRef({ top: true }, { path: 'C:\\x' })).ok, false, 'an object (a path) instead of a ref is refused');
  // a folder swapped for a link after the server judged the path: the real path no longer matches, before or after the read
  let swapped = false;
  const guarded = createPcAttach({
    resolve: async () => ({ ok: true, real: 'C:\\docs\\a.txt' }), allowedSender: () => true,
    readFile: async () => { swapped = true; return { file: { name: 'a.txt', mime: '', bytes: new Uint8Array([1]) } }; },
    realpath: async (p) => (swapped ? 'D:\\elsewhere\\a.txt' : p),
  });
  const late = await guarded({}, 'good');
  assert.equal(late.ok, false, 'a swap during the read gives nothing back');
  const early = await createPcAttach({ resolve: async () => ({ ok: true, real: 'C:\\docs\\a.txt' }), allowedSender: () => true, readFile: async () => { throw new Error('must not read'); }, realpath: async () => 'D:\\x\\a.txt' })({}, 'good');
  assert.equal(early.ok, false, 'a swap before the read is refused before anything is read');
  const main = await readFile(new URL('../electron/main.js', import.meta.url), 'utf8');
  assert.match(main, /const mainFrameOnly = \(event\) => Boolean\(win\) && event\.sender === win\.webContents && event\.senderFrame === win\.webContents\.mainFrame/);
  assert.match(main, /ipcMain\.handle\('screenshot:take', async \(event\) => \(mainFrameOnly\(event\)/);
  assert.match(main, /createPcAttach\(\{[\s\S]*?allowedSender: mainFrameOnly/);
});

test('a screenshot hides the window, shows it again whether it worked or not, and keeps the picture in memory', async () => {
  const log = [];
  const win = { isDestroyed: () => false, getBounds: () => ({ x: 0, y: 0 }), hide: () => log.push('hide'), show: () => log.push('show'), focus: () => log.push('focus') };
  const screen = { getDisplayNearestPoint: () => ({ id: 1, size: { width: 100, height: 100 }, scaleFactor: 1 }) };
  const image = { toPNG: () => Buffer.from('png'), getSize: () => ({ width: 100, height: 100 }), resize: () => image };
  const good = { getSources: async () => [{ display_id: '1', thumbnail: image }] };
  const got = await takeScreenshot({ win, screen, desktopCapturer: good, settleMs: 0 });
  assert.equal(got.ok, true);
  assert.match(got.data, /^data:image\/png;base64,/);
  assert.deepEqual(log, ['hide', 'show', 'focus']);
  log.length = 0;
  const bad = { getSources: async () => { throw new Error('no'); } };
  const failed = await takeScreenshot({ win, screen, desktopCapturer: bad, settleMs: 0 });
  assert.deepEqual([failed.ok, failed.message], [false, 'Bunny could not take a screenshot.']);
  assert.deepEqual(log, ['hide', 'show', 'focus'], 'the window comes back when it fails');
  const shot = await readFile(new URL('../electron/screenshot.js', import.meta.url), 'utf8');
  assert.doesNotMatch(shot, /writeFile|createWriteStream|tmpdir|\.save\(/, 'no file is written');
});

test('the two items are offered only in the desktop window: not on a device page, not in a browser', async () => {
  const { plusExtras } = await import('../src/ui/plus-menu.js');
  const bridge = { takeScreenshot() {}, attachFound() {} };
  assert.equal(plusExtras(bridge, false), true);
  assert.equal(plusExtras(bridge, true), false);
  assert.equal(plusExtras(undefined, false), false);
  assert.equal(plusExtras({ pickFiles() {} }, false), false);
});

test('a ref that a model\'s own search made cannot be attached from the window\'s Find', async () => {
  const fake = { refStore: new Map([['m1', { ref: 'm1', path: 'C:\\docs\\a.txt', name: 'a.txt', chat: 'chat-1' }]]), enabled: () => true, exclusions: { allowedPath: async () => ({ ok: false, reason: 'x' }) } };
  const got = await createPcFind({ pc: fake }).attachRef('m1');
  assert.equal(got.ok, false);
  assert.match(got.reason, /no longer available/);
});
