// VOICE-INPUT, real window: the microphone is allowed in the main window and only there, before AND after Quick ask has opened (Quick ask once set a refuse-all handler on the shared session).
// Invented profile (BUNNY_DATA_DIR, fake upstream), Chromium's fake microphone and camera (no real device), nothing recorded. Run: OUT=<folder> node e2e/w0121-voice-permission.mjs
import { _electron } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';

const OUT = process.env.OUT ?? join(process.env.TEMP ?? '.', 'voice-permission'); mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = process.env.ELECTRON_EXE ?? join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP ?? '.';
const DATA = mkdtempSync(join(T, 'vp-d-')); const USER = mkdtempSync(join(T, 'vp-u-'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], env, timeout: 90000 });
let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(1500);

const media = (page, constraints) => page.evaluate(async (c) => { try { const s = await navigator.mediaDevices.getUserMedia(c); const n = s.getTracks().length; s.getTracks().forEach((t) => t.stop()); return `granted:${n}`; } catch (e) { return `${e.name}`; } }, constraints);
const results = [];
const check = (name, got, want) => { const ok = got === want || (want instanceof RegExp && want.test(got)); results.push({ name, got, ok }); console.log(ok ? 'PASS' : 'FAIL', name, '->', got); };

check('main window, audio, before Quick ask', await media(win, { audio: true }), /^granted/);
check('main window, video refused', await media(win, { video: true }), 'NotAllowedError');
check('main window, audio+video refused', await media(win, { audio: true, video: true }), 'NotAllowedError');

// The bar's page opened on the same (default) session, as Quick ask does; its own request for the microphone is refused.
const barUrl = pathToBar();
function pathToBar() { return 'file:///' + join(root, 'electron', 'quick-ask', 'bar.html').replace(/\\/g, '/'); }
await app.evaluate(({ BrowserWindow }, url) => { const b = new BrowserWindow({ width: 400, height: 120, show: false, webPreferences: { contextIsolation: true } }); b.loadURL(url); globalThis.__bar = b; }, barUrl);
await wait(2500);
const bar = app.windows().find((w) => /bar\.html/.test(w.url()));
if (bar) check('the bar page, audio refused', await media(bar, { audio: true }), 'NotAllowedError'); else check('the bar page opened', 'not found', 'found');

check('main window, audio, AFTER Quick ask opened', await media(win, { audio: true }), /^granted/);
check('Notification.permission after the bar opened', await win.evaluate(() => Notification.permission), 'granted');
check('Copy works in the main window after the bar opened', await win.evaluate(async () => { try { await navigator.clipboard.writeText('invented text'); return 'copied'; } catch (e) { return e.name; } }), 'copied');
check('the mic still records after the bar opened', await win.evaluate(async () => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); const r = new MediaRecorder(s); const got = await new Promise((res) => { const parts = []; r.ondataavailable = (e) => parts.push(e.data); r.onstop = () => res(parts.reduce((n, b) => n + b.size, 0)); r.start(); setTimeout(() => r.stop(), 700); }); s.getTracks().forEach((t) => t.stop()); return got > 0 ? 'recorded' : 'empty'; } catch (e) { return e.name; } }), 'recorded');
if (bar) check('the bar page, notifications refused', await bar.evaluate(async () => { try { return await Notification.requestPermission(); } catch (e) { return e.name; } }), /denied|default/);
await win.screenshot({ path: join(OUT, 'main-after-bar.png') });
await app.close().catch(() => {});
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} FAILED` : 'ALL PASSED');
process.exit(failed.length ? 1 : 0);
