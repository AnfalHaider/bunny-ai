/**
 * The native file dialogs, in the REAL Electron window (invented profile: a temp data folder, BUNNY_FAKE_UPSTREAM=1, a temp user-data folder; nothing real is touched).
 * The unit tests of 0.1.18 passed a fake windowOf that took anything, so "windowOf(event)" (Electron wants the WebContents, event.sender) shipped and Attach failed with
 * "The file chooser didn't open". This drives the real window and the real main process:
 *   - dialog.showOpenDialog / showSaveDialog are replaced IN THE MAIN PROCESS by stand-ins that return a chosen invented file and record what window they were given
 *     (a real BrowserWindow, or the bug is back);
 *   - Attach: click the paperclip, the chosen file appears in the composer;
 *   - Save as for a made file: the page calls desk.made.save(chat, file), the made file lands at the chosen path with the same bytes.
 *
 *   node e2e/real-window-dialogs.mjs        exits 0 when every row passes, 1 otherwise
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright';

const root = process.cwd();
const electronPath = createRequire(join(root, 'package.json'))('electron');
const DATA = mkdtempSync(join(tmpdir(), 'bunny-dlg-data-')); const USER = mkdtempSync(join(tmpdir(), 'bunny-dlg-user-')); const FILES = mkdtempSync(join(tmpdir(), 'bunny-dlg-files-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = [];
const row = (id, expected, actual, ok) => { rows.push({ id, ok: Boolean(ok) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${actual}`); };

const CHAT = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'; const MADE = '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a';
const NOTE = join(FILES, 'invented-note.txt'); writeFileSync(NOTE, 'a made-up note for the attach test\n');
const MADE_BYTES = Buffer.from('PK invented docx bytes');
mkdirSync(join(DATA, 'made', CHAT), { recursive: true });
writeFileSync(join(DATA, 'made', CHAT, `${MADE}.docx`), MADE_BYTES); writeFileSync(join(DATA, 'made', CHAT, `${MADE}.json`), JSON.stringify({ name: 'Invented report.docx' }));
const SAVED = join(FILES, 'saved copy.docx');

let app = null;
try {
  const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' };
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  app = await _electron.launch({ executablePath: electronPath, args: [root, `--user-data-dir=${USER}`], env, timeout: 90_000 });
  let win = await app.firstWindow(); await win.waitForLoadState('domcontentloaded'); await wait(2500);
  win = app.windows().find((w) => /^http/.test(w.url())) ?? win;
  await win.waitForLoadState('domcontentloaded'); await wait(1500);

  // the stand-ins live in the main process; each records whether it was given a real BrowserWindow
  await app.evaluate(({ dialog }, { note, saved }) => {
    globalThis.__dialogs = [];
    const real = (w) => Boolean(w) && typeof w.getBounds === 'function' && typeof w.webContents?.id === 'number';
    dialog.showOpenDialog = async (w, opts) => { globalThis.__dialogs.push({ kind: 'open', title: opts?.title, realWindow: real(w) }); return { canceled: false, filePaths: [note] }; };
    dialog.showSaveDialog = async (w, opts) => { globalThis.__dialogs.push({ kind: 'save', title: opts?.title, realWindow: real(w) }); return { canceled: false, filePath: saved }; };
  }, { note: NOTE, saved: SAVED });
  const seen = () => app.evaluate(() => globalThis.__dialogs);

  // ATTACH
  await win.locator('#attach').click();
  await win.locator('[data-plus="files"]').click();
  await wait(1500);
  const text = await win.evaluate(() => ({ error: document.getElementById('error')?.textContent ?? '', hasName: document.body.innerText.includes('invented-note') }));
  const dlg = (await seen()).filter((d) => d.kind === 'open');
  row('D1 Attach opens the chooser with a real window and the chosen file appears in the composer', 'one open dialog, given a real BrowserWindow; the file name shown; no "chooser did not open" error', JSON.stringify({ dlg, text }), dlg.length === 1 && dlg[0].realWindow && text.hasName && !/chooser/i.test(text.error));

  // SAVE AS (a made file in a chat with no folder): the page's own bridge call
  const answer = await win.evaluate(async ([chat, file]) => window.bunnyDesktop?.made?.save(chat, file), [CHAT, MADE]);
  const saves = (await seen()).filter((d) => d.kind === 'save');
  const landed = existsSync(SAVED) && readFileSync(SAVED).equals(MADE_BYTES);
  row('D2 Save as for a made file opens the dialog with a real window and the file lands at the chosen path', 'ok:true saved:true, one save dialog given a real BrowserWindow, same bytes at the path', JSON.stringify({ answer, saves, landed }), answer?.ok === true && answer.saved === true && saves.length === 1 && saves[0].realWindow && landed);
} catch (e) {
  row('script', 'no error', String(e?.stack ?? e).slice(0, 400), false);
} finally {
  await app?.close().catch(() => {});
  for (const d of [DATA, USER, FILES]) rmSync(d, { recursive: true, force: true });
}
const bad = rows.filter((r) => !r.ok);
console.log(`\n${rows.length - bad.length} of ${rows.length} passed`);
process.exit(bad.length ? 1 : 0);
