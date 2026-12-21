// QA 2026-12-21: native dialogs in the order a person might use them, one real window per run. Invented profile; never captures the screen.
// A: Attach>Cancel, Attach>Pick, welcome "Choose a folder">Pick.  B: "Choose a folder">Pick, then Attach>Pick.
import { _electron } from 'playwright';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'; import { join, resolve } from 'node:path'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util'; const execFileP = promisify(execFile);
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const FILES = mkdtempSync(join(T, 'qa21-ord-f-')); mkdirSync(join(FILES, 'invented-project')); writeFileSync(join(FILES, 'invented-note.txt'), 'a made-up note\n');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dlg = async (title, action, path) => { try { return JSON.parse((await execFileP('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/w0121-dialog.ps1', '-Title', title, '-Action', action, '-Path', path ?? '', '-Shot', 'none'], { encoding: 'utf8', timeout: 90000 })).stdout.trim().split('\n').pop()); } catch (e) { return { error: String(e.stderr ?? e).slice(0, 300) }; } };
const results = []; const row = (id, ok, detail) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   ${JSON.stringify(detail).slice(0, 600)}`); };
async function run(name, steps) {
  const DATA = mkdtempSync(join(T, 'qa21-ord-d-')); const USER = mkdtempSync(join(T, 'qa21-ord-u-')); const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
  let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(2000);
  const log = []; win.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(`${m.type()}: ${m.text().slice(0, 140)}`); }); win.on('pageerror', (e) => log.push('pageerror: ' + e.message.slice(0, 140)));
  const state = () => win.evaluate(() => ({ folder: document.getElementById('folder-text')?.textContent, chips: document.getElementById('pending-files')?.innerText?.replace(/\s+/g, ' '), error: document.getElementById('error')?.textContent }));
  const welcome = () => win.getByRole('button', { name: 'Choose a folder', exact: true }).first();
  const ops = {
    attachCancel: async () => { const c = win.locator('#attach').click(); const d = await dlg('Add files or images', 'cancel', ''); await c; await wait(700); const s = await state(); return { d: { found: d.found, closed: d.closed }, s, ok: d.found && d.closed && !s.chips }; },
    attachPick: async () => { const c = win.locator('#attach').click(); const d = await dlg('Add files or images', 'pick', join(FILES, 'invented-note.txt')); await c; await wait(1500); const s = await state(); return { d: { found: d.found, done: d.done }, s, ok: d.found && /invented-note/.test(s.chips ?? '') && !s.error }; },
    welcomePick: async () => { const present = await welcome().isVisible().catch(() => false); const c = welcome().click({ timeout: 4000 }).catch((e) => String(e).slice(0, 100)); const d = await dlg('Choose a folder to work in', 'pick', join(FILES, 'invented-project')); await c; await wait(3500); const s = await state(); return { present, d: { found: d.found, done: d.done }, s, ok: present && d.found && s.folder === 'invented-project' && !s.error }; },
  };
  for (const st of steps) { const r = await ops[st](); const ok = r.ok; delete r.ok; row(`${name}: ${st}`, ok, { ...r, console: ok ? undefined : log.slice(-6) }); }
  await win.screenshot({ path: join(OUT, `order-${name}.png`) }); await app.close().catch(() => {});
}
await run('A', ['attachCancel', 'attachPick', 'welcomePick']);
await run('B', ['welcomePick', 'attachPick']);
console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`);
