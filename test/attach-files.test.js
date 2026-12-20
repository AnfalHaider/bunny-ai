import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAttachPicker, MAX_ATTACH_BYTES, MAX_ATTACH_FILES } from '../electron/attach-files.js';
import { createStartFolders } from '../electron/start-folder.js';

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
    startFolders, windowOf: () => ({}), allowedSender: () => allowed, chatFolder: async () => folder,
  });
  return { pick, shown, startFolders };
}

test('opens in Documents the first time, then the folder last attached from; a chat with a work folder starts there', async () => {
  const a = file(last, 'notes.txt', 'hello'); const c = make({ picks: [a] });
  await c.pick({}, CHAT); await c.pick({}, CHAT);
  assert.deepEqual(c.shown.map((o) => o.defaultPath), [docs, last]);
  assert.deepEqual(c.shown[0].properties, ['openFile', 'multiSelections']);
  const inChat = make({ picks: [a], folder: work });
  await inChat.pick({}, CHAT);
  assert.equal(inChat.shown[0].defaultPath, work, "the chat's work folder");
  const noChat = make({ picks: [a], folder: work });
  await noChat.pick({}, 'not-an-id');
  assert.equal(noChat.shown[0].defaultPath, docs, 'a chat id that is not an id is not looked up');
});

test('returns names, kinds and the bytes (never a path); skips links-not-plain, over-size and unreadable files by name; at most 8; a cancel is no files', async () => {
  const png = file(work, 'pic.PNG', Buffer.from([1, 2, 3])); const txt = file(work, 'a.txt', 'hi'); const big = join(work, 'big.pdf');
  writeFileSync(big, Buffer.alloc(8)); // the size is judged by lstat, so a stand-in says it is too large
  const c = make({ picks: [png, txt, big, join(work, 'gone.txt')] });
  const base = c.pick;
  const pick = (await import('../electron/attach-files.js')).createAttachPicker({
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [png, txt, big, join(work, 'gone.txt')] }) },
    startFolders: c.startFolders, windowOf: () => ({}), allowedSender: () => true, chatFolder: async () => null,
    lstat: async (p) => (p === big ? { isSymbolicLink: () => false, isFile: () => true, size: MAX_ATTACH_BYTES + 1 } : (await import('node:fs/promises')).lstat(p)),
  });
  const got = await pick({}, CHAT);
  assert.deepEqual(got.files.map((f) => [f.name, f.mime, f.bytes.length]), [['pic.PNG', 'image/png', 3], ['a.txt', '', 2]]);
  assert.ok(got.files.every((f) => !('path' in f) && f.bytes instanceof Uint8Array));
  assert.deepEqual(got.skipped, ['big.pdf is over 30 MB', 'gone.txt could not be read']);
  assert.deepEqual(await make({ picks: [] }).pick({}, CHAT), { ok: true, files: [] });
  void base;
  const many = Array.from({ length: 12 }, (_, i) => file(work, `m${i}.txt`, 'x'));
  assert.equal((await make({ picks: many }).pick({}, CHAT)).files.length, MAX_ATTACH_FILES);
});

test('only Bunny\'s own window may ask; the window, preload and page are wired to it; the other file inputs are left as they are', async () => {
  const c = make({ picks: [file(work, 'z.txt', 'z')], allowed: false });
  assert.deepEqual(await c.pick({}, CHAT), { ok: false, message: 'Not allowed' });
  assert.equal(c.shown.length, 0, 'no dialog for a page that is not ours');
  const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(src('../electron/main.js'), /ipcMain\.handle\('dialog:pickFiles'/);
  assert.match(src('../electron/preload.cjs'), /pickFiles: \(sessionId\) => ipcRenderer\.invoke\('dialog:pickFiles'/);
  assert.match(src('../src/ui/chat.js'), /desktop\.pickFiles\(state\.sessionId\)/);
  assert.match(src('../src/ui/chat.js'), /\$\('file-input'\)\.click\(\)/, 'a browser still uses the page input');
});
