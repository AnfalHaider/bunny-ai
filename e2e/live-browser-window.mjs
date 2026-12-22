// 0.1.21 L2, in a REAL Bunny window: a browser step that arrives while the person is reading another chat is kept (never run in the other chat's panel). On return only a step that
// LOOKS or says where it goes (open, read, capture...) runs; one that ACTS (click, type...) never runs; delete/archive/quit while held leave nothing waiting; a short debug timer ends it.
// Invented profile (BUNNY_DATA_DIR + --user-data-dir in temp folders, BUNNY_FAKE_UPSTREAM=1), a scripted model on 127.0.0.1:5823, test pages on 127.0.0.1:5822. No real site, no key.
// Run:  node e2e/live-browser-window.mjs   (opens Bunny windows for a couple of minutes; run it alone). Exit 0 = all checks held.
import { _electron } from 'playwright';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs'; import { join, resolve } from 'node:path';
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP ?? process.env.TMPDIR ?? '.';
const DATA = mkdtempSync(join(T, 'lbw-d-')); const USER = mkdtempSync(join(T, 'lbw-u-'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1', BUNNY_BROWSER_HOLD_MS: '20000' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = []; const check = (name, ok) => { results.push([name, Boolean(ok)]); console.log(ok ? 'SEEN    ' : 'NOT SEEN', name); };

const pages = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }).end(q.url.startsWith('/b') ? '<h1>PAGE-B-MOVED</h1>' : '<h1>PAGE-A-CARROTS</h1><a href="/b">next</a><button>press</button>'); }).listen(5822, '127.0.0.1');
let release = null; let gate = new Promise((r) => { release = r; });
let modelRequests = 0; const toolResults = [];
const frame = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const call = (name, args) => frame({ tool_calls: [{ index: 0, id: `c_${Date.now()}`, function: { name, arguments: JSON.stringify(args) } }] });
const STEP2 = { read: ['browser_read', {}], open: ['browser_open', { url: 'http://127.0.0.1:5822/a?held=1' }], click: ['browser_click', { ref: 2 }], capture: ['browser_read', {}] };
const model = http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[{"id":"scripted"}]}'); return; }
    modelRequests += 1;
    const body = JSON.parse(raw);
    const asked = String([...body.messages].reverse().find((m) => m.role === 'user')?.content ?? '');
    const kind = /job-(\w+)/.exec(asked)?.[1] ?? 'read';
    const tools = body.messages.filter((m) => m.role === 'tool');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    if (tools.length === 0) { res.end(`${call('browser_open', { url: 'http://127.0.0.1:5822/a' })}data: [DONE]\n\n`); return; }
    // a click is first done once while the person is here (read for the numbers, click, allow the site for this chat), so the held one is not stopped by a permission card
    if (kind === 'click' && tools.length === 1) { res.end(`${call('browser_read', {})}data: [DONE]\n\n`); return; }
    if (kind === 'click' && tools.length === 2) { res.end(`${call('browser_click', { ref: 2 })}data: [DONE]\n\n`); return; }
    if (tools.length === (kind === 'click' ? 3 : 1)) { res.write(frame({ content: 'Opened. Now waiting a moment. ' })); await gate; res.end(`${call(...(kind === 'click' ? ['browser_click', { ref: 2 }] : STEP2[kind]))}data: [DONE]\n\n`); return; }
    toolResults.push(String(tools.at(-1).content).slice(0, 400));
    res.end(`${frame({ content: 'Browser job finished.' })}data: [DONE]\n\n`);
  });
}).listen(5823, '127.0.0.1');

async function launch() {
  const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
  let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(1500);
  win.on('pageerror', (e) => console.log('(pageerror)', String(e.message).slice(0, 200)));
  win.on('console', (m) => { if (m.type() === 'error') console.log('(console)', m.text().slice(0, 200)); });
  return { app, win, pid: app.process().pid };
}
async function setup(win) {
  await win.evaluate(async () => { const { sendJSON } = await import('./api.js'); await sendJSON('/api/providers/custom', 'POST', { name: 'Scripted', baseUrl: 'http://127.0.0.1:5823/v1' }); await sendJSON('/api/settings', 'PUT', { modelFilter: 'all' }); localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await win.reload(); await wait(2500);
  await win.click('#picker-button'); await win.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
  await win.evaluate(() => { const s = document.getElementById('permission-mode'); if (s) { s.value = 'auto'; s.dispatchEvent(new Event('change')); } });
}
const newChat = (win, title) => win.evaluate(async (t) => { const { sendJSON } = await import('./api.js'); return (await sendJSON('/api/sessions', 'POST', { title: t })).id; }, title);
async function startAndHold(win, kind, otherTitle) {
  toolResults.length = 0; gate = new Promise((r) => { release = r; });
  await newChat(win, otherTitle);
  await win.goto(win.url().split('?')[0]); await wait(1500);
  await win.fill('#input', `do the browser job-${kind}`); await win.click('#send');
  if (kind !== 'click') await win.locator('.msg.assistant .body').last().filter({ hasText: 'Opened. Now waiting' }).waitFor({ timeout: 40000 });
  if (kind === 'click') { await win.getByRole('button', { name: /Allow actions on 127.0.0.1 in this chat/ }).click({ timeout: 40000 }); await win.locator('.msg.assistant .body').last().filter({ hasText: 'Opened. Now waiting' }).waitFor({ timeout: 40000 }); }
  await wait(1200);
  const aId = new URL(win.url()).searchParams.get('s');
  await win.locator('#sessions .session-link', { hasText: otherTitle }).first().click(); await wait(800);
  const panelBefore = await win.inputValue('#browser-url').catch(() => '');
  release(); await wait(2500); // the step arrives while the person is in B
  console.log('(info)', kind, 'busy line:', JSON.stringify(await win.locator('.busy-line').innerText().catch(() => '-')), 'url', win.url().slice(-8));
  return { aId, panelBefore };
}
const openIt = (win) => win.locator('.busy-line').getByRole('button', { name: 'Open it' }).click();
const finish = async (win) => { for (let i = 0; i < 60 && toolResults.length === 0; i += 1) await wait(500); await win.locator('#stop').waitFor({ state: 'hidden', timeout: 40000 }); await wait(500); };
const goPanel = async (win, url) => { await win.fill('#browser-url', url); await win.press('#browser-url', 'Enter'); await wait(1500); };

const pids = [];
try {
  let { app, win, pid } = await launch(); pids.push(pid); globalThis.__win = win; console.log('electron pid', pid);
  await setup(win);

  // 1 + 2: a step arrives while the person is in B: B is untouched, its line names A; back in A a held READ runs once on the right page
  let run = await startAndHold(win, 'read', 'Other one');
  check('1. B\'s browser pane did not change while A\'s step arrived', (await win.inputValue('#browser-url').catch(() => '')) === run.panelBefore);
  const line = await win.locator('.busy-line').innerText().catch(() => '');
  check('1. B\'s line names A and says Bunny is waiting for the person in the browser', /waiting for you/.test(line) && /browser/.test(line) && /New chat|do the browser job/.test(line));
  check('1. nothing ran while away (the model has been told no result)', toolResults.length === 0);
  await openIt(win); await finish(win);
  check('2. back within a minute: a held read ran ONCE, in A, on the right page', toolResults.length === 1 && /PAGE-A-CARROTS/.test(toolResults[0]));

  // 2b: a held OPEN runs on return
  await goPanel(win, 'http://127.0.0.1:5822/b');
  run = await startAndHold(win, 'open', 'Other two'); await openIt(win); await finish(win);
  console.log('(info) open result', JSON.stringify(toolResults)); check('2. a held open runs on return (it says where it goes) and loads page A', toolResults.length === 1 && /PAGE-A-CARROTS/.test(toolResults[0]));

  // 2c: a held CLICK never runs; the model gets the plain message and the reply carries on
  await goPanel(win, 'http://127.0.0.1:5822/a');
  run = await startAndHold(win, 'click', 'Other three'); await openIt(win); await finish(win);
  console.log('(info) click result', JSON.stringify(toolResults));
  check('2. a held click gets "held while the person was in another chat… Take a fresh capture, then act." and the reply carries on', toolResults.length === 1 && /held while the person was in another chat; the page may have changed\. Take a fresh capture, then act\./.test(toolResults[0]));
  check('2. the reply finished after that', /Browser job finished/.test(await win.locator('#messages').innerText()));

  // 3: A's pane moved to another page of the same site while away: still nothing is clicked
  run = await startAndHold(win, 'click', 'Other four');
  await goPanel(win, 'http://127.0.0.1:5822/b');
  await openIt(win); await finish(win);
  check('3. pane moved to another page while away: nothing was clicked (the model was told)', toolResults.length === 1 && /Take a fresh capture, then act/.test(toolResults[0]) && !/PAGE-B-MOVED/.test(toolResults[0]));

  // 4: delete A while held, then (second run) archive A while held: nothing left waiting
  const startedAt = modelRequests;
  run = await startAndHold(win, 'read', 'Other five');
  await win.evaluate(async (id) => { const { sendJSON } = await import('./api.js'); await sendJSON(`/api/sessions/${id}`, 'DELETE'); }, run.aId);
  await wait(3000); await win.evaluate(() => window.dispatchEvent(new Event('focus')));
  const gone = await win.evaluate(async (id) => { const { getJSON } = await import('./api.js'); return (await getJSON('/api/sessions?archived=1')).some((s) => s.id === id); }, run.aId);
  console.log('(info) delete: gone', gone, 'requests', modelRequests - startedAt, JSON.stringify(toolResults));
  check('4. delete while held: the chat is gone and the model was not asked again', !gone && modelRequests === startedAt + 2 && toolResults.length === 0);
  await goPanel(win, 'http://127.0.0.1:5822/a');
  const before2 = modelRequests;
  run = await startAndHold(win, 'read', 'Other six');
  await win.evaluate(async (id) => { const { sendJSON } = await import('./api.js'); await sendJSON(`/api/sessions/${id}`, 'PATCH', { archived: true }); }, run.aId);
  await wait(3000);
  console.log('(info) archive: requests', modelRequests - before2, JSON.stringify(toolResults));
  check('4. archive while held: the model was not asked again and nothing runs in B', modelRequests === before2 + 2 && toolResults.length === 0);

  // 5: a short timer (20 s in this debug run): the person never returns; the model says it carried on without the step
  await goPanel(win, 'http://127.0.0.1:5822/a');
  run = await startAndHold(win, 'read', 'Other seven'); await wait(24000);
  check('5. short timer: the model was told the person did not come back and the step was not done', toolResults.length === 1 && /did not come back to this chat/.test(toolResults[0]));
  await win.locator('#send').waitFor({ state: 'visible' }); await wait(500);
  check('5. and Send came back in B by itself', await win.locator('#send').isEnabled());

  // 7: quit while a step is held, restart: A shows as stopped (nothing waiting, nothing running)
  gate = new Promise((r) => { release = r; }); toolResults.length = 0;
  run = await startAndHold(win, 'read', 'Other eight');
  await app.close().catch(() => {}); await wait(2500);
  ({ app, win, pid } = await launch()); pids.push(pid);
  await win.goto(`${win.url().split('?')[0]}?s=${run.aId}`); await wait(3000);
  const stopVisible = await win.locator('#stop').isVisible().catch(() => false);
  const text = await win.locator('#messages').innerText();
  check('7. after quit and restart, A opens, nothing is running or waiting (no Stop button, Send works)', !stopVisible && (await win.locator('#send').isEnabled()) && /do the browser job/.test(text));
  console.log('(info) A after restart shows:', JSON.stringify(text.slice(0, 300)));
  await app.close().catch(() => {});
} catch (err) { console.log('ERROR', err.message.split('\n')[0], '|', (err.stack.match(/live-browser-window.mjs:(\d+)/g) || []).slice(0,2).join(' ')); try { console.log('(sidebar)', JSON.stringify(await globalThis.__win.locator('#sessions').innerText()), 'modelRequests', modelRequests, JSON.stringify(toolResults).slice(0,300)); console.log('(page)', JSON.stringify((await globalThis.__win.locator('#messages').innerText()).slice(-400)), '| busy:', await globalThis.__win.locator('.busy-line').innerText().catch(() => '-'), '| status:', await globalThis.__win.locator('#status').innerText()); } catch {} results.push(['no error', false]); }
await wait(1500);
for (const pid of pids) { try { process.kill(pid, 0); console.log('electron still alive, killing pid', pid); process.kill(pid); } catch { console.log('electron pid', pid, 'is gone'); } }
model.close(); pages.close();
rmSync(DATA, { recursive: true, force: true }); rmSync(USER, { recursive: true, force: true });
const bad = results.filter(([, ok]) => !ok); console.log(bad.length ? `NOT SEEN: ${bad.length}` : 'ALL SEEN');
process.exit(bad.length ? 1 : 0);
