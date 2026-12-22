// 0.1.21 L2, in a REAL Bunny window: a browser step that arrives while the person is reading another chat is kept (not run in the other chat's panel), and on return it runs ONCE
// in the right chat on the right page; if the panel's page changed meanwhile it is NOT run (the model is told). Invented profile (BUNNY_DATA_DIR + --user-data-dir in temp folders,
// BUNNY_FAKE_UPSTREAM=1), a scripted model on 127.0.0.1:5823, test pages on 127.0.0.1:5822. No real site, no key.
// Run:  node e2e/live-browser-window.mjs   (opens a Bunny window for about a minute; run it alone). Exit 0 = all checks held.
import { _electron } from 'playwright';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs'; import { join, resolve } from 'node:path';
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP ?? process.env.TMPDIR ?? '.';
const DATA = mkdtempSync(join(T, 'lbw-d-')); const USER = mkdtempSync(join(T, 'lbw-u-'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok) => { results.push([name, Boolean(ok)]); console.log(ok ? 'PASS' : 'FAIL', name); };

const pages = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }).end(q.url.startsWith('/b') ? '<h1>PAGE-B-MOVED</h1>' : '<h1>PAGE-A-CARROTS</h1><a href="/b">next</a>'); }).listen(5822, '127.0.0.1');
let release = null; let gate = new Promise((r) => { release = r; });
const toolResults = []; // what the model was told by each browser step
const frame = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const call = (name, args) => frame({ tool_calls: [{ index: 0, id: `c_${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] });
const model = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[{"id":"scripted"}]}'); return; }
    const body = JSON.parse(raw);
    const tools = body.messages.filter((m) => m.role === 'tool');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (tools.length === 0) { res.end(`${call('browser_open', { url: 'http://127.0.0.1:5822/a' })}data: [DONE]\n\n`); return; }
    if (tools.length === 1) { res.write(frame({ content: 'Opened. Now waiting a moment. ' })); await gate; res.end(`${call('browser_read', {})}data: [DONE]\n\n`); return; }
    toolResults.push(String(tools.at(-1).content).slice(0, 300));
    res.end(`${frame({ content: 'Browser job finished.' })}data: [DONE]\n\n`);
  });
}).listen(5823, '127.0.0.1');

async function scenario(win, app, label, { movePanel }) {
  toolResults.length = 0; gate = new Promise((r) => { release = r; });
  await win.evaluate(async () => { const { sendJSON } = await import('./api.js'); const s = await sendJSON('/api/sessions', 'POST', { title: 'Other chat' }); return s.id; });
  await win.goto(win.url().split('?')[0]); await wait(1500);
  await win.fill('#input', 'do the browser job'); await win.click('#send');
  await win.locator('.msg.assistant .body').last().filter({ hasText: 'Opened. Now waiting' }).waitFor({ timeout: 40000 });
  await wait(1500);
  const aId = new URL(win.url()).searchParams.get('s');
  await win.locator('#sessions .session-link', { hasText: 'Other chat' }).first().click(); await wait(800);
  const urlBefore = await win.evaluate(() => document.querySelector('#browser-url, .browser-url')?.value ?? '');
  release(); await wait(2500);
  const lineText = await win.locator('.busy-line').innerText().catch(() => '');
  check(`${label}: B shows the line saying Bunny is waiting for you (the step is held)`, /waiting for you/.test(lineText) && /browser/.test(lineText));
  check(`${label}: nothing ran while away (the model has not been told a result yet)`, toolResults.length === 0);
  if (movePanel) { // AFTER the step was kept
    await win.fill('#browser-url', 'http://127.0.0.1:5822/b'); await win.press('#browser-url', 'Enter'); } // the person browses in the panel while reading the other chat
  if (movePanel) await wait(1500);
  await win.locator('.busy-line').getByRole('button', { name: 'Open it' }).click();
  await win.locator('#stop').waitFor({ state: 'hidden', timeout: 40000 });
  await wait(500);
  return { aId, urlBefore, told: [...toolResults] };
}

const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
const pid = app.process().pid; console.log('electron pid', pid);
try {
  let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(1500);
  await win.evaluate(async () => { const { sendJSON } = await import('./api.js'); await sendJSON('/api/providers/custom', 'POST', { name: 'Scripted', baseUrl: 'http://127.0.0.1:5823/v1' }); await sendJSON('/api/settings', 'PUT', { modelFilter: 'all' }); localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await win.reload(); await wait(2500);
  await win.click('#picker-button'); await win.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
  await win.evaluate(() => { const s = document.getElementById('permission-mode'); if (s) { s.value = 'auto'; s.dispatchEvent(new Event('change')); } });
  const one = await scenario(win, app, 'same page', { movePanel: false });
  check('same page: the step ran once and read page A (the panel still showed it)', one.told.length === 1 && /PAGE-A-CARROTS/.test(one.told[0]));
  await win.fill('#browser-url', 'http://127.0.0.1:5822/a'); await win.press('#browser-url', 'Enter'); await wait(1500);
  const two = await scenario(win, app, 'page moved', { movePanel: true });
  console.log('TOLD', JSON.stringify(two.told)); check('page moved: the step did NOT run blind; the model was told the panel moved', two.told.length === 1 && /was not run: the browser panel moved/.test(two.told[0]));
} catch (err) { console.log('ERROR', err.message); results.push(['no error', false]); }
await app.close().catch(() => {});
await wait(1500);
try { process.kill(pid, 0); console.log('electron still alive, killing pid', pid); process.kill(pid); } catch { console.log('electron pid', pid, 'is gone'); }
model.close(); pages.close();
rmSync(DATA, { recursive: true, force: true }); rmSync(USER, { recursive: true, force: true });
const bad = results.filter(([, ok]) => !ok); console.log(bad.length ? `FAILED ${bad.length}` : 'ALL PASSED');
process.exit(bad.length ? 1 : 0);
