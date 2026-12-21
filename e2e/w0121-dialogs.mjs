// QA 2026-12-21: the native file dialogs in the real Electron window (Attach, Choose folder): open, pick, cancel. Invented profile + invented files.
import { _electron } from 'playwright';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'; import { join, resolve } from 'node:path'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util'; const execFileP = promisify(execFile);
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const DATA = mkdtempSync(join(T, 'qa21-dl-d-')); const USER = mkdtempSync(join(T, 'qa21-dl-u-')); const FILES = mkdtempSync(join(T, 'qa21-dl-f-'));
writeFileSync(join(FILES, 'invented-note.txt', ), 'a made-up note for the attach test\n'); mkdirSync(join(FILES, 'invented-project'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dlg = async (title, action, path, shot) => { try { return JSON.parse((await execFileP('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/w0121-dialog.ps1', '-Title', title, '-Action', action, '-Path', path ?? '', '-Shot', shot], { encoding: 'utf8', timeout: 90000 })).stdout.trim().split('\n').pop()); } catch (e) { return { error: String(e.message).slice(0, 200) }; } };
const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(2000);
const out = {}; out.net = []; win.on('response', (r) => { if (/folder|session/.test(r.url())) out.net.push(r.request().method() + ' ' + r.url().replace(/:\d+/, ':PORT').slice(0, 90) + ' ' + r.status()); }); win.on('console', (m) => { if (m.type() === 'error') out.net.push('console: ' + m.text().slice(0, 100)); });
let click; if (process.env.ONLY !== "folder") {
// ATTACH: cancel
click = win.locator("#attach").click(); out.attachCancel = await dlg('Add files or images', 'cancel', '', join(OUT, 'attach-dialog-cancel.png')); await click; await wait(800);
out.attachCancel.after = await win.evaluate(() => ({ error: document.getElementById('error')?.textContent, chips: document.querySelectorAll('[class*=attach], [class*=chip]').length, text: document.getElementById('composer')?.innerText?.slice(0, 120) }));
// ATTACH: pick
click = win.locator('#attach').click(); out.attachPick = await dlg('Add files or images', 'pick', join(FILES, 'invented-note.txt'), join(OUT, 'attach-dialog-pick.png')); await click; await wait(1500);
out.attachPick.after = await win.evaluate(() => ({ error: document.getElementById('error')?.textContent, composerText: document.getElementById('composer')?.innerText?.replace(/\s+/g, ' ').slice(0, 200), hasName: (document.getElementById('pending-files')?.innerText ?? '').includes('invented-note'), chips: document.getElementById('pending-files')?.innerText }));
await win.screenshot({ path: join(OUT, 'attach-after-pick.png') });
}
// CHOOSE FOLDER (Code mode)
if (process.env.ONLY !== 'attach') {
const folderBtn = async () => { const w = win.getByRole('button', { name: 'Choose a folder', exact: true }); return (await w.count()) && (await w.first().isVisible()) ? w.first() : win.locator('#folder-chip'); };
await win.locator('#mode-code').click(); await wait(900); await win.screenshot({ path: join(OUT, 'code-mode-before-folder.png') }); out.folderBtn = await win.evaluate(() => ({ chip: !!document.getElementById('folder-chip'), vis: document.getElementById('folder-chip')?.offsetParent !== null, dis: document.getElementById('folder-chip')?.disabled }));
click = (await folderBtn()).click(); out.folderCancel = await dlg('Choose a folder to work in', 'cancel', '', join(OUT, 'folder-dialog-cancel.png')); await click; await wait(800);
out.folderCancel.after = await win.evaluate(() => ({ folderText: document.getElementById('folder-text')?.textContent, error: document.getElementById('error')?.textContent }));
click = (await folderBtn()).click(); out.folderPick = await dlg('Choose a folder to work in', 'pick', join(FILES, 'invented-project'), join(OUT, 'folder-dialog-pick.png')); await click; await wait(4000);
out.folderPick.after = await win.evaluate(() => ({ folderText: document.getElementById('folder-text')?.textContent, error: document.getElementById('error')?.textContent }));
await win.screenshot({ path: join(OUT, 'folder-after-pick.png') });
}
console.log(JSON.stringify(out, null, 1));
await app.close().catch(() => {});
