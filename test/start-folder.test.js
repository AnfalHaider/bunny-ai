import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStartFolders } from '../electron/start-folder.js';
import { createMadeFile } from '../electron/made-file.js';
import { createQuickAsk } from '../electron/quick-ask.js';

// E12: every file chooser opens at the folder last used in THAT chooser, first time in Documents (never Downloads); invented folders only.
const root = mkdtempSync(join(tmpdir(), 'bunny-start-'));
const docs = join(root, 'Documents'); const work = join(root, 'work'); const other = join(root, 'other');
for (const d of [docs, work, other]) mkdirSync(d);
test.after(() => rmSync(root, { recursive: true, force: true }));
const store = () => { let kept; return { read: () => kept, write: (v) => { kept = v; }, documents: () => docs, get kept() { return kept; } }; };

test('first time: Documents; then the folder last used in that chooser, kept apart per chooser', () => {
  const s = store(); const f = createStartFolders(s);
  assert.equal(f.startIn('folder'), docs);
  f.remember('folder', work, { isDirectory: true });
  f.remember('open-file', join(other, 'a.txt'));
  assert.equal(f.startIn('folder'), work, 'a picked folder is itself the start');
  assert.equal(f.startIn('open-file'), other, "a picked file's folder is the start");
  assert.equal(f.startIn('save-made'), docs, 'another chooser is unaffected');
});

test('a remembered folder that is gone, a relative one, an unknown chooser and junk are not used', () => {
  const s = store(); const f = createStartFolders(s);
  f.remember('folder', join(root, 'gone'), { isDirectory: true });
  assert.equal(f.startIn('folder'), docs, 'a folder that no longer exists is skipped');
  f.remember('folder', 'relative/dir', { isDirectory: true }); f.remember('folder', 42); f.remember('nope', work, { isDirectory: true });
  assert.deepEqual(s.kept, { folder: join(root, 'gone') });
  assert.throws(() => f.startIn('nope'));
  assert.equal(createStartFolders({ ...s, read: () => 'junk' }).startIn('folder'), docs);
});

test("the current chat's folder comes first when it is there; a path that is not absolute or gone is ignored", () => {
  const f = createStartFolders(store());
  assert.equal(f.startIn('open-file', work), work);
  assert.equal(f.startIn('open-file', join(root, 'gone')), docs);
  assert.equal(f.startIn('open-file', '../x'), docs);
});

test('Save as: opens in the last folder saved to (first time Documents) with the file name, and remembers where it went', async () => {
  const f = createStartFolders(store()); const opened = [];
  const m = createMadeFile({
    shell: {}, dialog: { showSaveDialog: async (_w, o) => { opened.push(o.defaultPath); return { canceled: false, filePath: join(work, 'Report.docx') }; } },
    copyFile: async () => {}, resolve: async () => ({ ok: true, real: 'C:/d/x.docx', name: 'Report.docx' }), allowedSender: () => true, windowOf: () => ({}), startFolders: f,
  });
  const id = (c) => c.repeat(8) + '-' + c.repeat(4) + '-' + c.repeat(4) + '-' + c.repeat(4) + '-' + c.repeat(12);
  await m.save({}, id('a'), id('b')); await m.save({}, id('a'), id('b'));
  assert.deepEqual(opened, [join(docs, 'Report.docx'), join(work, 'Report.docx')]);
});

test('Quick ask, Add a file: the dialog starts in the last folder used there', async () => {
  const f = createStartFolders(store()); const handlers = new Map(); const seen = []; const file = join(other, 'n.txt'); writeFileSync(file, 'hi');
  const win = { isDestroyed: () => false, webContents: { sender: true, setWindowOpenHandler() {}, on() {}, session: { setPermissionRequestHandler() {} } }, on() {}, once() {}, loadFile() {}, setAlwaysOnTop() {}, setBounds() {}, show() {}, focus() {}, hide() {}, destroy() {} };
  const api = createQuickAsk({
    BrowserWindow: function Win() { return win; }, globalShortcut: { register: () => true, unregister() {} },
    screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    desktopCapturer: {}, ipcMain: { handle: (n, fn) => handlers.set(n, fn) }, onSubmit: async () => true, startFolders: f,
    dialog: { showOpenDialog: async (_w, o) => { seen.push(o.defaultPath); return { canceled: false, filePaths: [file] }; } },
  });
  api.open();
  const event = { sender: win.webContents, senderFrame: { url: 'file:///x/quick-ask/bar.html' } };
  await handlers.get('quickask:pickFile')(event); await handlers.get('quickask:pickFile')(event);
  assert.deepEqual(seen, [docs, other]);
});

test('main.js: no file or folder chooser is opened without a start folder (the Downloads item)', async () => {
  const { readFile } = await import('node:fs/promises');
  const main = await readFile(new URL('../electron/main.js', import.meta.url), 'utf8');
  const calls = main.split('\n').filter((l) => /showOpenDialog\(|showSaveDialog\(/.test(l));
  assert.ok(calls.length >= 2);
  for (const l of calls) assert.match(l, /defaultPath: startFolders\.startIn\(/, l.trim().slice(0, 80));
});
