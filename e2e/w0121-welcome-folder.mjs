// QA 2026-12-21: the first-run welcome card's "Choose a folder" button, in the real window. What does a click do: does the native dialog open, any console error, any request?
// Then Cancel and Pick (an invented folder) like the folder chip, and the chip shows the folder. Invented profile. No screenshots of the dialog (the script never captures the screen).
import { _electron } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs'; import { join, resolve } from 'node:path'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util'; const execFileP = promisify(execFile);
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const DATA = mkdtempSync(join(T, 'qa21-wf-d-')); const USER = mkdtempSync(join(T, 'qa21-wf-u-')); const FILES = mkdtempSync(join(T, 'qa21-wf-f-')); mkdirSync(join(FILES, 'invented-project'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dlg = async (title, action, path) => { try { return JSON.parse((await execFileP('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/w0121-dialog.ps1', '-Title', title, '-Action', action, '-Path', path ?? '', '-Shot', 'none'], { encoding: 'utf8', timeout: 90000 })).stdout.trim().split('\n').pop()); } catch (e) { return { error: String(e.stderr ?? e).slice(0, 300) }; } };
const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(2000);
const out = { console: [], requests: [] }; win.on('console', (m) => out.console.push(`${m.type()}: ${m.text().slice(0, 140)}`)); win.on('pageerror', (e) => out.console.push('pageerror: ' + e.message.slice(0, 140))); win.on('request', (r) => { if (/\/api\//.test(r.url())) out.requests.push(r.method() + ' ' + r.url().replace(/:\d+/, ':PORT').slice(0, 90)); });
const btn = win.getByRole('button', { name: 'Choose a folder', exact: true }).first();
out.button = { count: await win.getByRole('button', { name: 'Choose a folder', exact: true }).count(), visible: await btn.isVisible().catch(() => false), disabled: await btn.isDisabled().catch(() => null), ariaDisabled: await btn.getAttribute('aria-disabled').catch(() => null), card: (await win.locator('.fr-step').nth(1).getAttribute('class').catch(() => null)) };
// click 1: what happens
let click = btn.click().catch((e) => String(e).slice(0, 120)); out.click1 = await dlg('Choose a folder to work in', 'cancel', ''); await click; await wait(800);
out.after1 = await win.evaluate(() => ({ chip: document.getElementById('folder-text')?.textContent, error: document.getElementById('error')?.textContent }));
if (out.click1.found) { click = btn.click(); out.pick = await dlg('Choose a folder to work in', 'pick', join(FILES, 'invented-project')); await click; await wait(3500); out.afterPick = await win.evaluate(() => ({ chip: document.getElementById('folder-text')?.textContent, error: document.getElementById('error')?.textContent })); }
// after Hide this: the chip
await win.getByText('Hide this', { exact: true }).click({ timeout: 2000 }).catch(() => {}); await wait(500);
click = win.locator('#folder-chip').click().catch(() => {}); out.chipCancel = await dlg('Choose a folder to work in', 'cancel', ''); await click; await wait(600);
click = win.locator('#folder-chip').click().catch(() => {}); out.chipPick = await dlg('Choose a folder to work in', 'pick', join(FILES, 'invented-project')); await click; await wait(3500);
out.afterChip = await win.evaluate(() => ({ chip: document.getElementById('folder-text')?.textContent, error: document.getElementById('error')?.textContent }));
await win.screenshot({ path: join(OUT, 'welcome-folder-after.png') });
console.log(JSON.stringify(out, null, 1));
await app.close().catch(() => {});
