// QA 2026-12-21: hold-to-talk mic in the real Electron window, invented profile. Does it produce text, show an error, or fail silently?
import { _electron } from 'playwright';
import { mkdirSync, mkdtempSync } from 'node:fs'; import { join, resolve } from 'node:path';
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const DATA = mkdtempSync(join(T, 'qa21-mic-d-')); const USER = mkdtempSync(join(T, 'qa21-mic-u-'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(2000);
console.log('electron', await app.evaluate(({ app: a }) => a.getVersion()), 'chrome', await win.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]));
// 1. does the API exist, and does a microphone exist at all?
const pre = await win.evaluate(async () => {
  const has = { SpeechRecognition: !!window.SpeechRecognition, webkitSpeechRecognition: !!window.webkitSpeechRecognition };
  let devices = []; try { devices = (await navigator.mediaDevices.enumerateDevices()).map((d) => d.kind); } catch (e) { devices = ['error ' + e.message]; }
  let gum; try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); gum = 'granted, ' + s.getAudioTracks().length + ' track'; s.getTracks().forEach((t) => t.stop()); } catch (e) { gum = e.name + ': ' + e.message; }
  return { has, inputKinds: devices.filter((k) => k === 'audioinput').length, devices, gum, micButton: !!document.getElementById('voice') };
});
console.log('PRE', JSON.stringify(pre));
// 2. press and hold the real mic button; log what the recognition object does
await win.evaluate(() => {
  window.__mic = []; const R = window.SpeechRecognition ?? window.webkitSpeechRecognition; if (!R) return;
  const orig = R.prototype.start; R.prototype.start = function () { const rec = this; for (const ev of ['start', 'audiostart', 'speechstart', 'result', 'error', 'end', 'nomatch']) rec.addEventListener(ev, (e) => window.__mic.push(ev + (e.error ? ':' + e.error : '') + (e.message ? ' (' + e.message + ')' : ''))); window.__mic.push('start() called'); return orig.apply(this, arguments); };
});
const mic = win.locator('#voice'); const box = await mic.boundingBox(); console.log('mic button box', JSON.stringify(box));
await win.screenshot({ path: join(OUT, 'mic-before.png') });
await mic.hover(); await win.mouse.down(); await wait(3500);
const during = await win.evaluate(() => ({ talking: document.getElementById('composer')?.classList.contains('is-talking'), live: document.getElementById('voice')?.classList.contains('is-live'), status: document.getElementById('status')?.textContent, error: document.getElementById('error')?.textContent, events: window.__mic }));
await win.screenshot({ path: join(OUT, 'mic-during.png') });
await win.mouse.up(); await wait(2500);
const after = await win.evaluate(() => ({ talking: document.getElementById('composer')?.classList.contains('is-talking'), status: document.getElementById('status')?.textContent, error: document.getElementById('error')?.textContent, input: document.getElementById('input')?.value, events: window.__mic }));
await win.screenshot({ path: join(OUT, 'mic-after.png') });
console.log('DURING', JSON.stringify(during)); console.log('AFTER', JSON.stringify(after));
await app.close().catch(() => {});
