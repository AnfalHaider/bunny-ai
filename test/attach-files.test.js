import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAttachPicker, MAX_ATTACH_BYTES, MAX_ATTACH_FILES } from '../electron/attach-files.js';
import { createStartFolders } from '../electron/start-folder.js';
import { fakeEvent, strictWindowOf } from './support/electron-fakes.mjs';

// E12 follow-up: the Attach button's own chooser. Invented files in a temporary folder.
const root = mkdtempSync(join(tmpdir(), 'bunny-attach-'));
const docs = join(root, 'Documents'); const work = join(root, 'work'); const last = join(root, 'last');
for (const d of [docs, work, last]) mkdirSync(d);
test.after(() => rmSync(root, { recursive: true, force: true }));
const CHAT = 'c'.repeat(8) + '-' + 'c'.repeat(4) + '-' + 'c'.repeat(4) + '-' + 'c'.repeat(4) + '-' + 'c'.repeat(12);
const file = (dir, name, bytes) => { const p = join(dir, name); writeFileSync(p, bytes); return p; };
function make({ picks, folder = null, allowed = true }) {
  let kept; const shown = [];
  const startFolders = createStartFolders({ read: () => kept, write: (v) => { kept = v; }, documents: () => docs });
  const pick = createAttachPicker({
    dialog: { showOpenDialog: async (_w, o) => { shown.push(o); return picks.length ? { canceled: false, filePaths: picks } : { canceled: true, filePaths: [] }; } },
    startFolders, windowOf: strictWindowOf, allowedSender: () => allowed, chatFolder: async () => folder,
  });
  return { pick, shown, startFolders };
}

test('opens in Documents the first time, then the folder last attached from; a chat with a work folder starts there', async () => {
  const a = file(last, 'notes.txt', 'hello'); const c = make({ picks: [a] });
  await c.pick(fakeEvent(), CHAT); await c.pick(fakeEvent(), CHAT);
  assert.deepEqual(c.shown.map((o) => o.defaultPath), [docs, last]);
  assert.deepEqual(c.shown[0].properties, ['openFile', 'multiSelections']);
  const inChat = make({ picks: [a], folder: work });
  await inChat.pick(fakeEvent(), CHAT);
  assert.equal(inChat.shown[0].defaultPath, work, "the chat's work folder");
  const noChat = make({ picks: [a], folder: work });
  await noChat.pick(fakeEvent(), 'not-an-id');
  assert.equal(noChat.shown[0].defaultPath, docs, 'a chat id that is not an id is not looked up');
});

test('returns names, kinds and the bytes (never a path); skips links-not-plain, over-size and unreadable files by name; at most 8; a cancel is no files', async () => {
  const png = file(work, 'pic.PNG', Buffer.from([1, 2, 3])); const txt = file(work, 'a.txt', 'hi'); const big = join(work, 'big.pdf');
  writeFileSync(big, Buffer.alloc(8)); // the size is judged by lstat, so a stand-in says it is too large
  const c = make({ picks: [png, txt, big, join(work, 'gone.txt')] });
  const base = c.pick;
  const pick = (await import('../electron/attach-files.js')).createAttachPicker({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [png, txt, big, join(work, 'gone.txt')] }) },
    startFolders: c.startFolders, windowOf: strictWindowOf, allowedSender: () => true, chatFolder: async () => null,
    lstat: async (p, o) => (p === big ? { isSymbolicLink: () => false, isFile: () => true, size: MAX_ATTACH_BYTES + 1 } : (await import('node:fs/promises')).lstat(p, o)),
  });
  const got = await pick(fakeEvent(), CHAT);
  assert.deepEqual(got.files.map((f) => [f.name, f.mime, f.bytes.length]), [['pic.PNG', 'image/png', 3], ['a.txt', '', 2]]);
  assert.ok(got.files.every((f) => !('path' in f) && f.bytes instanceof Uint8Array));
  assert.deepEqual(got.skipped, ['big.pdf is over 30 MB', 'gone.txt could not be read']);
  assert.deepEqual(await make({ picks: [] }).pick(fakeEvent(), CHAT), { ok: true, files: [] });
  void base;
  const many = Array.from({ length: 12 }, (_, i) => file(work, `m${i}.txt`, 'x'));
  assert.equal((await make({ picks: many }).pick(fakeEvent(), CHAT)).files.length, MAX_ATTACH_FILES);
});

test('only Bunny\'s own window may ask; the window, preload and page are wired to it; the other file inputs are left as they are', async () => {
  const c = make({ picks: [file(work, 'z.txt', 'z')], allowed: false });
  assert.deepEqual(await c.pick(fakeEvent(), CHAT), { ok: false, message: 'Not allowed' });
  assert.equal(c.shown.length, 0, 'no dialog for a page that is not ours');
  const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(src('../electron/main.js'), /ipcMain\.handle\('dialog:pickFiles'/);
  assert.match(src('../electron/preload.cjs'), /pickFiles: \(sessionId\) => ipcRenderer\.invoke\('dialog:pickFiles'/);
  assert.match(src('../src/ui/chat.js'), /desktop\.pickFiles\(state\.sessionId\)/);
  assert.match(src('../src/ui/chat.js'), /if \(!desktop\?\.pickFiles\) \{ \$\('file-input'\)\.click\(\); return; \}/, 'a browser still uses the page input, straight from the click');
  assert.match(src('../src/ui/chat.js'), /The file chooser didn't open; try again\./);
  assert.doesNotMatch(src('../src/ui/chat.js'), /catch \{ \$\('file-input'\)\.click\(\)/, 'no click after an await');
});

const own = () => ({ ...fakeEvent(), senderFrame: { url: 'app://bunny/index.html' } });
test('Attach reads from the SAME handle it checked: the handle\'s size and kind decide, and at most the limit + 1 is read', async () => {
  const startFolders = createStartFolders({ read: () => undefined, write() {}, documents: () => process.cwd() });
  const handleFor = (stat, content) => ({ stat: async () => stat, read: async (buf, off, len, pos) => { const n = Math.min(len, content.length - pos); content.copy(buf, off, pos, pos + n); return { bytesRead: n }; }, close: async () => {} });
  const regular = { isSymbolicLink: () => false, isFile: () => true, size: 5 };
  const run = async (paths, handles) => createAttachPicker({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: paths }) }, startFolders, windowOf: strictWindowOf, allowedSender: () => true, chatFolder: async () => null,
    lstat: async () => regular, open: async (p) => handles[p],
  })(own(), null);
  const ok = await run(['/x/a.txt'], { '/x/a.txt': handleFor({ isFile: () => true, size: 5 }, Buffer.from('hello')) });
  assert.deepEqual(ok.files.map((f) => [f.name, Buffer.from(f.bytes).toString()]), [['a.txt', 'hello']]);
  const swapped = await run(['/x/b.bin', '/x/c.bin', '/x/d.bin'], {
    '/x/b.bin': handleFor({ isFile: () => false, size: 5 }, Buffer.from('hello')), // the path now opens something that is not a plain file
    '/x/c.bin': handleFor({ isFile: () => true, size: MAX_ATTACH_BYTES + 1 }, Buffer.alloc(1)), // grew after the check by path
    '/x/d.bin': handleFor({ isFile: () => true, size: 2 }, Buffer.alloc(MAX_ATTACH_BYTES + 10)), // says 2 bytes, has more than the limit: read stops at 30 MB + 1 and the file is refused
  });
  assert.deepEqual(swapped.files, []);
  const grew = await run(['/x/e.txt'], { '/x/e.txt': handleFor({ isFile: () => true, size: 2 }, Buffer.from('hello')) }); // grew a little after the check, still under the limit: read whole
  assert.equal(Buffer.from(grew.files[0].bytes).toString(), 'hello');
  assert.deepEqual(swapped.skipped.sort(), ['b.bin is not a plain file', 'c.bin is over 30 MB', 'd.bin is over 30 MB'].sort());
});

test('Attach refuses a file whose device or file id changed between the check by path and the open (swapped in between)', async () => {
  const startFolders = createStartFolders({ read: () => undefined, write() {}, documents: () => process.cwd() });
  const handleFor = (stat, content) => ({ stat: async () => stat, read: async (buf, off, len, pos) => { const n = Math.min(len, content.length - pos); content.copy(buf, off, pos, pos + n); return { bytesRead: n }; }, close: async () => {} });
  const looked = { isSymbolicLink: () => false, isFile: () => true, size: 5n, dev: 7n, ino: 100n };
  const run = (stat) => createAttachPicker({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['/x/a.txt'] }) }, startFolders, windowOf: () => ({}), allowedSender: () => true, chatFolder: async () => null,
    lstat: async () => looked, open: async () => handleFor(stat, Buffer.from('hello')),
  })({ sender: { id: 1 }, senderFrame: { url: 'app://bunny/index.html' } }, null);
  const same = await run({ isFile: () => true, size: 5n, dev: 7n, ino: 100n });
  assert.equal(same.files.length, 1);
  const otherFile = await run({ isFile: () => true, size: 5n, dev: 7n, ino: 101n });
  assert.deepEqual(otherFile.files, []);
  assert.deepEqual(otherFile.skipped, ['a.txt changed while it was being opened']);
  const otherDrive = await run({ isFile: () => true, size: 5n, dev: 8n, ino: 100n });
  assert.deepEqual(otherDrive.files, []);
});

test('regression 0.1.18: the picker hands windowOf the event\'s WebContents (event.sender), never the event itself', async () => {
  const seen = [];
  const startFolders = createStartFolders({ read: () => undefined, write() {}, documents: () => process.cwd() });
  const sender = { id: 7, getOwnerBrowserWindow: () => ({ win: 7 }) };
  const pick = createAttachPicker({ dialog: { showOpenDialog: async (w) => { seen.push(w); return { canceled: true, filePaths: [] }; } }, startFolders, windowOf: (s) => { seen.push(s); return strictWindowOf(s); }, allowedSender: () => true, chatFolder: async () => null });
  await pick({ sender }, null);
  assert.equal(seen[0], sender);
  assert.deepEqual(seen[1], { win: 7 });
  await assert.rejects(() => pick({}, null), /getOwnerBrowserWindow is not a function/, 'a bare event is the bug: the strict fake fails the way Electron does');
});
