// QA 2026-12-21: after the Quick ask bar has been opened and closed once, can the main window still record with the mic? (Tech Lead: the bar sets a refuse-everything permission handler on the SHARED default session.)
// Also: the bar itself and a browser-panel page cannot get the mic, camera or notifications. Real Electron window, invented profile, BUNNY_FAKE_UPSTREAM=1.
//   node e2e/w0121-voice-quickask.mjs     (OUT env = picture folder; run on a branch checkout)
import { _electron } from 'playwright';
import http from 'node:http';
import { execFile } from 'node:child_process'; import { promisify } from 'node:util';
import { mkdirSync, mkdtempSync } from 'node:fs'; import { join, resolve } from 'node:path';
const ex = promisify(execFile);
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const env = { ...process.env, BUNNY_DATA_DIR: mkdtempSync(join(T, 'qa21-qa-d-')), BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const row = (id, expected, actual, ok) => { rows.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${String(actual).slice(0, 600)}`); };
const ASK = `(async () => { const out = {}; for (const [k, c] of [['mic', { audio: true }], ['camera', { video: true }]]) { try { const s = await navigator.mediaDevices.getUserMedia(c); out[k] = 'GRANTED'; s.getTracks().forEach((t) => t.stop()); } catch (e) { out[k] = e.name; } }
  try { out.notifications = await Notification.requestPermission(); } catch (e) { out.notifications = 'error ' + e.name; } return JSON.stringify(out); })()`;
const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>asking</title><script>${ASK.replace(/<\/script>/g, '')}.then((v) => { document.title = 'RESULT ' + v; });</script>`); }).listen(5822, '127.0.0.1');
const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + mkdtempSync(join(T, 'qa21-qa-u-'))], env, timeout: 90000 });
let win = await app.firstWindow(); await wait(3500); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(1500);
const mainMic = async (label) => {
  await win.reload(); await win.waitForLoadState('domcontentloaded'); await wait(1800);
  await win.evaluate(() => { window.__rec = []; const MR = window.MediaRecorder; if (!MR.__q) { const start = MR.prototype.start; MR.prototype.start = function () { window.__rec.push('start'); return start.apply(this, arguments); }; MR.__q = true; } });
  await win.locator('#voice').hover(); await win.mouse.down(); await wait(1500);
  const during = await win.evaluate(() => ({ talking: document.getElementById('composer')?.classList.contains('is-talking'), error: document.getElementById('error')?.textContent, rec: window.__rec }));
  await win.mouse.up(); await wait(2500);
  const after = await win.evaluate(() => ({ input: document.getElementById('input')?.value, error: document.getElementById('error')?.textContent }));
  await win.screenshot({ path: join(OUT, `qa-mic-${label}.png`) }); return { during, after };
};
await win.evaluate(() => window.bunnyDesktop.secureWrite('POST', '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000' }));
// 1. before the bar: the mic works in the main window (the control)
const before = await mainMic('before-bar');
row('Q1 before the bar is ever opened: hold the mic in the main window', 'records, and the words land in the box', JSON.stringify(before), before.during.talking && /test transcript/.test(before.after.input ?? ''));
// 2. turn Quick ask on and open the bar with its shortcut
const pref = await win.evaluate(() => window.bunnyDesktop.setPrefs({ quickAskEnabled: true, quickAskShortcut: 'Ctrl+Alt+F11' }));
await wait(1000);
// the shortcut is global: only press it if THIS test window got it (otherwise another Bunny on this PC may hold it, and the key press would reach that one)
const registered = await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Ctrl+Alt+F11'));
if (registered) await ex('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'e2e/w0121-hotkey.ps1']); else console.log('shortcut not held by the test window: not pressed', JSON.stringify(pref));
let bar = null; for (let i = 0; i < 20 && !bar; i++) { await wait(500); bar = await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /quick-ask/.test(x.webContents.getURL())); return w ? w.webContents.getURL().replace(/.*quick-ask/, 'quick-ask') : null; }); }
row('Q2 the bar opens from its shortcut', 'a quick-ask window exists', JSON.stringify({ pref: { quickAskEnabled: pref?.quickAskEnabled, error: pref?.quickAskError }, bar }), Boolean(bar));
if (bar) {
  // the bar itself: mic, camera, notifications
  const barAsk = await app.evaluate(async ({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /quick-ask/.test(x.webContents.getURL())); return w.webContents.executeJavaScript(`(async () => { const out = {}; for (const [k, c] of [['mic', { audio: true }], ['camera', { video: true }]]) { try { const s = await navigator.mediaDevices.getUserMedia(c); out[k] = 'GRANTED'; s.getTracks().forEach((t) => t.stop()); } catch (e) { out[k] = e.name; } } try { out.notifications = await Notification.requestPermission(); } catch (e) { out.notifications = 'error ' + e.name; } return JSON.stringify(out); })()`); });
  row('Q3 the bar itself asks for mic, camera, notifications', 'none granted', barAsk, !/GRANTED|granted/.test(barAsk));
  // close it: Escape twice (the bar's own key handling)
  for (let i = 0; i < 2; i++) { await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /quick-ask/.test(x.webContents.getURL())); if (w) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); } }); await wait(1200); }
  const still = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((x) => /quick-ask/.test(x.webContents.getURL())));
  console.log('bar still open after Escape:', still);
  if (still) await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /quick-ask/.test(x.webContents.getURL())); w?.destroy(); }); // closed by hand if Esc did not
}
// 3. the main window after the bar has been opened and closed once
const afterBar = await mainMic('after-bar');
row('Q4 after the bar was opened and closed: hold the mic in the main window', 'still records, and the words land in the box', JSON.stringify(afterBar), afterBar.during.talking && /test transcript/.test(afterBar.after.input ?? ''));
// 4. a panel page (its own partition)
await win.evaluate(() => { const b = window.bunnyDesktop.browserView; return b.send({ op: 'open', tab: 'bunny-tab-1' }).then(() => b.send({ op: 'rect', tab: 'bunny-tab-1', rect: { x: 300, y: 80, width: 600, height: 400 }, visible: true })).then(() => b.send({ op: 'navigate', tab: 'bunny-tab-1', url: 'http://127.0.0.1:5822/' })); });
await wait(4000);
const panel = await app.evaluate(async ({ webContents }) => { const wc = webContents.getAllWebContents().find((w) => /127\.0\.0\.1:5822/.test(w.getURL())); return wc ? wc.getTitle() : 'no panel page found'; });
row('Q5 a panel page asks for mic, camera, notifications', 'none granted', panel, /RESULT/.test(panel) && !/GRANTED|granted/.test(panel));
await app.close().catch(() => {}); srv.close(); process.exit(rows.every(Boolean) ? 0 : 1);
