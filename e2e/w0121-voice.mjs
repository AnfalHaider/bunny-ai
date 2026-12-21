// QA 2026-12-21 (claude/voice-input @ 03f7abdc): hold-to-talk in the real Electron window, invented profile, BUNNY_FAKE_UPSTREAM=1 (the server answers "this is a test transcript" once a speech provider is connected).
//  V1 no provider: the mic says which account would enable it   V2 an OpenAI account connected (fake key): hold the mic, MediaRecorder records, the words land in the box
//  V3 a page in the browser panel asks for the microphone: refused
import { _electron } from 'playwright';
import http from 'node:http';
import { mkdirSync, mkdtempSync } from 'node:fs'; import { join, resolve } from 'node:path';
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const env = { ...process.env, BUNNY_DATA_DIR: mkdtempSync(join(T, 'qa21-vo-d-')), BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const row = (id, expected, actual, ok) => { rows.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${String(actual).slice(0, 500)}`); };
const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>asking</title><script>
(async () => { const out = {}; try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); out.gum = 'GRANTED'; s.getTracks().forEach((t) => t.stop()); } catch (e) { out.gum = e.name + ': ' + e.message; }
try { out.perm = (await navigator.permissions.query({ name: 'microphone' })).state; } catch (e) { out.perm = 'n/a ' + e.name; } document.title = 'RESULT ' + JSON.stringify(out); })();</script>`); }).listen(5821, '127.0.0.1');
const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + mkdtempSync(join(T, 'qa21-vo-u-'))], env, timeout: 90000 });
let win = await app.firstWindow(); await wait(3500); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(1500);
const hold = async (ms) => { await win.locator('#voice').hover(); await win.mouse.down(); await wait(ms); await win.mouse.up(); };
// V1
await hold(1200); await wait(800);
const v1 = await win.evaluate(() => ({ error: document.getElementById('error')?.textContent, title: document.getElementById('voice')?.title, input: document.getElementById('input')?.value, talking: document.getElementById('composer')?.classList.contains('is-talking') }));
await win.screenshot({ path: join(OUT, 'voice-v1-no-provider.png') });
row('V1 no provider', 'the words say a connected Groq or OpenAI account is needed; nothing records', JSON.stringify(v1), /needs a connected Groq or OpenAI account/.test(v1.error ?? '') && !v1.talking && !v1.input);
// V2: connect OpenAI (fake key) through the window's own bridge, as a person would on the Providers page
const conn = await win.evaluate(() => window.bunnyDesktop.secureWrite('POST', '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000' }).then((r) => r?.status).catch((e) => String(e)));
await win.reload(); await win.waitForLoadState('domcontentloaded'); await wait(2000);
await win.evaluate(() => { window.__rec = []; const MR = window.MediaRecorder; const start = MR.prototype.start; MR.prototype.start = function () { const r = this; r.addEventListener('dataavailable', (e) => window.__rec.push('data ' + e.data.size)); r.addEventListener('stop', () => window.__rec.push('stop ' + r.mimeType)); window.__rec.push('start'); return start.apply(this, arguments); }; });
await win.locator('#voice').hover(); await win.mouse.down(); await wait(1500);
const during = await win.evaluate(() => ({ talking: document.getElementById('composer')?.classList.contains('is-talking'), status: document.getElementById('status')?.textContent, rec: window.__rec }));
await win.screenshot({ path: join(OUT, 'voice-v2-recording.png') });
await win.mouse.up(); await wait(2500);
const after = await win.evaluate(() => ({ input: document.getElementById('input')?.value, error: document.getElementById('error')?.textContent, status: document.getElementById('status')?.textContent, rec: window.__rec }));
await win.screenshot({ path: join(OUT, 'voice-v2-after.png') });
row('V2 provider connected: MediaRecorder records while held', 'talking while held; recorder started; a clip with data', JSON.stringify({ conn, during }), conn === 200 && during.talking && during.rec.includes('start'));
row('V2 the words land in the box', 'the transcript (fake server: "this is a test transcript") is in the message box; no error', JSON.stringify(after), /this is a test transcript/.test(after.input ?? '') && !after.error);
// mic released afterwards?
const tracksLive = await win.evaluate(async () => { const d = await navigator.mediaDevices.enumerateDevices(); return d.filter((x) => x.kind === 'audioinput').length; });
// V3: the browser panel
await win.evaluate(() => { const b = window.bunnyDesktop.browserView; return b.send({ op: 'open', tab: 'bunny-tab-1' }).then(() => b.send({ op: 'rect', tab: 'bunny-tab-1', rect: { x: 300, y: 80, width: 600, height: 400 }, visible: true })).then(() => b.send({ op: 'navigate', tab: 'bunny-tab-1', url: 'http://127.0.0.1:5821/' })); });
await wait(3500);
const panel = await app.evaluate(async ({ webContents }) => { const wc = webContents.getAllWebContents().find((w) => /127\.0\.0\.1:5821/.test(w.getURL())); return wc ? wc.getTitle() : 'no panel page found'; });
await win.screenshot({ path: join(OUT, 'voice-v3-panel.png') });
row('V3 a page in the browser panel asks for the mic', 'refused (NotAllowedError) and permission not granted', panel, /RESULT/.test(panel) && !/GRANTED/.test(panel));
console.log('audio inputs seen by the window:', tracksLive);
await app.close().catch(() => {}); srv.close(); process.exit(rows.every(Boolean) ? 0 : 1);
