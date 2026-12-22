import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { browserOpenError, browserToolDefinitions, describeBrowserTool, screenshotWidth } from '../src/server/browserTools.js';
import { createPanelGuard, PANEL_PAGE_ERROR } from '../src/server/computer.js';
import { createPreviewStore, FILE_PAGE_ERROR, resolveRequest } from '../src/server/previewServer.js';
import { createProcessStore, describeInputStep, inputCard, promptAtEnd, redactInputArgs } from '../src/server/processes.js';

// v0.1.20 piece E: commands that ask (process_input), a local preview (preview_folder), widths for screenshots, no file:// search, no desktop fallback. Invented folders and programs only.
const dir = async (t, files = {}) => {
  const d = await mkdtemp(join(tmpdir(), 'bunny-e-'));
  t.after(() => rm(d, { recursive: true, force: true }));
  for (const [rel, body] of Object.entries(files)) { await mkdir(join(d, rel, '..'), { recursive: true }); await writeFile(join(d, rel), body); }
  return d;
};
const get = (url, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
  const req = http.request(url, { method, headers }, (res) => { let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body })); });
  req.on('error', reject); req.end();
});

// a request line exactly as written (the URL parser would tidy "/../" away)
const raw = (url, path, { token = true } = {}) => new Promise((resolve, reject) => {
  const u = new URL(url);
  const lead = token ? u.pathname.replace(/\/$/, '') : '';
  const req = http.request({ host: u.hostname, port: u.port, path: `${lead}${path}`, method: 'GET' }, (res) => { let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body })); });
  req.on('error', reject); req.end();
});

// ---- process_input ----
test('a prompt at the end of a program\'s output is recognised; ordinary output and finished lines are not', () => {
  for (const t of ['Starting pairing\nEnter pairing code: ', 'Password: ', 'Continue? [y/N] ', 'Paste the verification code: ', 'Press Enter to continue']) assert.ok(promptAtEnd(t), t);
  for (const t of ['', 'Listening on http://127.0.0.1:3000\n', 'Compiled in 3s\n', 'done']) assert.equal(promptAtEnd(t), '', t);
  assert.equal(promptAtEnd('Enter pairing code: '), 'Enter pairing code:');
});

test('process_input: a running program that asks is reported as waiting, the answer reaches it, and the text is kept nowhere', async (t) => {
  const d = await dir(t, { 'ask.mjs': "process.stdout.write('Enter pairing code: '); process.stdin.once('data', (b) => { process.stdout.write(`\\nGot ${b.toString().trim().length} characters\\n`); process.exit(0); }); setTimeout(() => process.exit(3), 20000);" });
  const store = createProcessStore();
  t.after(() => store.stopAll());
  const p = store.start({ command: 'x', cwd: d, owner: 'chat1', interactive: true, launch: { file: process.execPath, args: [join(d, 'ask.mjs')], env: process.env } });
  const first = await store.settle(p.id, 'chat1', 8);
  assert.equal(first.running, true);
  assert.match(first.waiting, /Enter pairing code:/, 'it says it is waiting, in place of hanging');
  assert.throws(() => store.write(p.id, 'other-chat', '1'), /No program called/, 'only the chat that started it');
  assert.throws(() => store.write(p.id, 'chat1', 'a\nb'), /one line/);
  const SECRET = 'q7Z-482913-secret';
  store.write(p.id, 'chat1', SECRET, { secret: true });
  const end = Date.now() + 8000;
  let r;
  do { await new Promise((ok) => setTimeout(ok, 200)); r = store.read(p.id, 'chat1'); } while (r.running && Date.now() < end);
  assert.equal(r.running, false);
  assert.equal(r.exitCode, 0);
  assert.match(store.log(p.id).output, /Got 17 characters/);
  assert.ok(!store.log(p.id).output.includes(SECRET), 'the text is not in the output the model reads');
  assert.throws(() => store.write(p.id, 'chat1', 'again'), /finished/);
});

test('process_input card and log: a secret is masked, and no text is ever put in a log line or the saved arguments', () => {
  const secret = { id: 'p3', text: 'hunter2-482913', secret: true };
  const card = inputCard(secret);
  assert.ok(!JSON.stringify(card).includes('hunter2') && /hidden, 14 characters/.test(card.shown));
  assert.equal(inputCard({ id: 'p3', text: 'yes' }).shown, 'yes');
  for (const a of [secret, { id: 'p3', text: 'yes' }]) {
    assert.ok(!describeInputStep(a).includes(a.text) || a.text === 'yes' && !describeInputStep(a).includes('yes)'), describeInputStep(a));
    assert.deepEqual(redactInputArgs(a), { id: 'p3', secret: Boolean(a.secret), text: '[not kept]' });
  }
  assert.ok(!describeInputStep(secret).includes('482913'));
});

// ---- preview_folder ----
test('preview_folder: serves files of the folder on 127.0.0.1 with the right types, GET and HEAD only, and stops', async (t) => {
  const d = await dir(t, { 'index.html': '<p>home</p>', 'style.css': 'p{color:red}', 'img/a.svg': '<svg/>', 'site/index.html': '<p>sub</p>', '.secret': 'x' });
  const store = createPreviewStore();
  t.after(() => store.closeAll());
  const { url, port } = await store.open({ owner: 'c1', root: d });
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/, 'a random 128-bit token in the address');
  assert.equal((await raw(url, '/', { token: false })).status, 404, 'no token, no page');
  assert.equal((await raw(url, '/', { token: false }).then(() => raw(`http://127.0.0.1:${port}/${'0'.repeat(32)}/`, '/', { token: false }))).status, 404, 'a wrong token');
  assert.equal(store.portFor('c1'), port); assert.equal(store.portFor('c2'), null);
  const home = await get(url);
  assert.equal(home.status, 200); assert.equal(home.body, '<p>home</p>'); assert.match(home.headers['content-type'], /text\/html/);
  assert.match((await get(`${url}style.css`)).headers['content-type'], /text\/css/);
  assert.match((await get(`${url}img/a.svg`)).headers['content-type'], /image\/svg/);
  assert.equal((await get(`${url}site/`)).body, '<p>sub</p>', 'a folder serves its index.html');
  assert.equal((await get(`${url}img/`)).status, 404, 'no listing');
  assert.equal((await get(`${url}.secret`)).status, 404, 'no dot-files');
  for (const m of ['POST', 'PUT', 'DELETE']) assert.equal((await get(url, { method: m })).status, 405, m);
  assert.equal((await get(url, { method: 'HEAD' })).status, 200);
  assert.equal((await get(url, { headers: { host: 'evil.example' } })).status, 403, 'a name that points here from another site is refused');
  await store.closeFor('c1');
  await assert.rejects(get(url), /ECONNREFUSED|socket hang up|ECONNRESET/, 'no listener is left behind');
  assert.deepEqual(store.list(), []);
});

test('preview_folder: nothing outside the root is ever served: .., encoded .., absolute and drive paths, symlinks and junctions that leave it', async (t) => {
  const outside = await dir(t, { 'private.txt': 'TOP SECRET' });
  const d = await dir(t, { 'index.html': 'ok', 'inner/page.html': 'inner' });
  let linked = false;
  try { await symlink(outside, join(d, 'link'), 'junction'); linked = true; } catch { /* cannot make links here */ }
  const store = createPreviewStore();
  t.after(() => store.closeAll());
  const { url } = await store.open({ owner: 'c1', root: d });
  for (const p of ['/../', '/../../x', '..%2f..%2fetc', '%2e%2e/%2e%2e/x', '/..\\..\\x', '/C:/Windows/win.ini', '//etc/passwd', '/inner/../../x', '/%00', '/a%5cb']) {
    const r = await raw(url, p.startsWith('/') ? p : `/${p}`);
    assert.ok(r.status === 404 || r.status === 400 || r.status === 403, `${p} -> ${r.status}`);
    assert.ok(!r.body.includes('TOP SECRET'));
  }
  if (linked) assert.equal((await get(`${url}link/private.txt`)).status, 404, 'a junction out of the folder is refused');
  assert.equal(resolveRequest(d, '/../x'), null);
  // a subfolder root: only inside it
  const sub = await store.open({ owner: 'c2', root: d, sub: 'inner' });
  assert.equal((await get(`${sub.url}page.html`)).body, 'inner');
  assert.equal((await get(`${sub.url}index.html`)).status, 404, 'the parent folder is out of the root');
  await assert.rejects(store.open({ owner: 'c3', root: d, sub: '..' }), /not a folder inside/);
  await assert.rejects(store.open({ owner: 'c3', root: d, sub: outside }), /not a folder inside/);
});

test('preview_folder: one server per chat (a new open replaces the old), and it closes after the idle time', async (t) => {
  const d = await dir(t, { 'index.html': 'ok' });
  const store = createPreviewStore({ idleMs: 150 });
  t.after(() => store.closeAll());
  const a = await store.open({ owner: 'c1', root: d });
  const b = await store.open({ owner: 'c1', root: d });
  assert.equal(store.list().length, 1);
  await assert.rejects(get(a.url), /ECONNREFUSED|socket hang up|ECONNRESET/);
  assert.equal((await get(b.url)).status, 200);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(store.portFor('c1'), null, 'closed when idle');
});

// ---- browser ----
test('browser_open of a file page or a bare path gets the error that points to preview_folder, never a search; web addresses pass', () => {
  for (const u of ['file:///C:/Work/site/index.html', 'C:\\Work\\site\\index.html', 'C:/Work/index.html', './index.html', '../site/index.html', '/home/x/index.html', 'index.html', 'site/style.css', '~/page.html', '\\\\server\\share\\a.html']) {
    assert.equal(browserOpenError({ url: u }), FILE_PAGE_ERROR, u);
  }
  assert.match(FILE_PAGE_ERROR, /file pages cannot be opened\. Next step: preview_folder, then browser_open the address it returns/);
  for (const u of ['http://127.0.0.1:5811/', 'https://example.com/a.html', 'localhost:3000/', '127.0.0.1:8080/index.html', 'example.com/page.html']) assert.equal(browserOpenError({ url: u }), null, u);
  assert.match(browserOpenError({ url: '' }), /needs an address/);
});

test('browser_screenshot takes the width presets 390, 768 and 1280 and nothing else', () => {
  assert.deepEqual(screenshotWidth({}), {});
  assert.deepEqual(screenshotWidth({ width: 390 }), { width: 390 });
  assert.deepEqual(screenshotWidth({ width: '1280' }), { width: 1280 });
  assert.match(screenshotWidth({ width: 500 }).error, /width must be one of 390, 768, 1280/);
  const def = browserToolDefinitions().find((d) => d.function.name === 'browser_screenshot').function;
  assert.deepEqual(def.parameters.properties.width.enum, [390, 768, 1280]);
  assert.match(def.description, /not computer_screenshot/);
  assert.equal(describeBrowserTool('browser_screenshot', { width: 390 }), 'Take a screenshot of the page at 390 px wide');
});

test('computer_screenshot is refused for a page the panel shows in this reply, and allowed again after it', () => {
  const g = createPanelGuard();
  assert.equal(g.refusal('c1'), null);
  g.mark('c1');
  assert.equal(g.refusal('c1'), PANEL_PAGE_ERROR);
  assert.equal(g.refusal('c2'), null, 'per chat');
  assert.match(PANEL_PAGE_ERROR, /^ERROR: use browser_screenshot for the page/);
  g.clear('c1');
  assert.equal(g.refusal('c1'), null);
});

test('process_input W2/W4: a secret the program echoes is taken out of what the model reads; a program not started interactive takes no input and gets end-of-file', async (t) => {
  const d = await dir(t, {
    'echo.mjs': "process.stdout.write('Code: '); process.stdin.once('data', (b) => { process.stdout.write(`\\nyou typed ${b.toString().trim()}\\n`); process.stderr.write(`again ${b.toString().trim()}\\n`); setTimeout(() => process.exit(0), 100); }); setTimeout(() => process.exit(3), 20000);",
    'eof.mjs': "let n = 0; process.stdin.on('data', (b) => { n += b.length; }); process.stdin.on('end', () => { console.log(`eof after ${n}`); process.exit(0); }); setTimeout(() => process.exit(3), 15000);",
  });
  const store = createProcessStore();
  t.after(() => store.stopAll());
  const p = store.start({ command: 'x', cwd: d, owner: 'c', interactive: true, launch: { file: process.execPath, args: [join(d, 'echo.mjs')], env: process.env } });
  await store.settle(p.id, 'c', 6);
  store.write(p.id, 'c', 'tok-559281', { secret: true });
  const end = Date.now() + 8000;
  let all = '';
  let r;
  do { await new Promise((ok) => setTimeout(ok, 200)); r = store.read(p.id, 'c'); all += r.output; } while (r.running && Date.now() < end);
  assert.match(all + store.log(p.id).output, /you typed \[hidden\]/, 'the echo is there, without the secret');
  assert.ok(!all.includes('tok-559281') && !store.log(p.id).output.includes('tok-559281'));
  const q = store.start({ command: 'x', cwd: d, owner: 'c', launch: { file: process.execPath, args: [join(d, 'eof.mjs')], env: process.env } });
  assert.throws(() => store.write(q.id, 'c', 'x'), /interactive: true/);
  const done = await store.settle(q.id, 'c', 8);
  assert.match(done.output, /eof after 0/, 'end-of-file as before');
});

test('process_input W2a/W2b: a secret echoed one character per chunk is never half-visible, and what is read keeps its place', async (t) => {
  const d = await dir(t, {
    'drip.mjs': "process.stdout.write('Code: '); process.stdin.once('data', async (b) => { const s = b.toString().trim(); process.stdout.write('\\nyou typed '); for (const ch of s) { process.stdout.write(ch); await new Promise((r) => setTimeout(r, 120)); } process.stdout.write('\\nafter one\\nafter two\\n'); setTimeout(() => process.exit(0), 200); }); setTimeout(() => process.exit(3), 20000);",
  });
  const store = createProcessStore();
  t.after(() => store.stopAll());
  const SECRET = 'zk4-77310';
  const p = store.start({ command: 'x', cwd: d, owner: 'c', interactive: true, launch: { file: process.execPath, args: [join(d, 'drip.mjs')], env: process.env } });
  await store.settle(p.id, 'c', 6);
  store.write(p.id, 'c', SECRET, { secret: true });
  const seen = [];
  const end = Date.now() + 10000;
  let r;
  do { await new Promise((ok) => setTimeout(ok, 40)); r = store.read(p.id, 'c'); if (r.output) seen.push(r.output); } while ((r.running || store.log(p.id).output.length === 0) && Date.now() < end);
  await new Promise((ok) => setTimeout(ok, 400));
  const last = store.read(p.id, 'c'); if (last.output) seen.push(last.output);
  const all = seen.join('');
  for (let n = 3; n <= SECRET.length; n += 1) for (let i = 0; i + n <= SECRET.length; i += 1) assert.ok(!all.includes(SECRET.slice(i, i + n)), `no fragment "${SECRET.slice(i, i + n)}" of the secret was ever read`);
  assert.match(all, /you typed \[hidden\]/);
  assert.equal((all.match(/after one/g) ?? []).length, 1, 'later output appears once, not skipped and not twice');
  assert.equal((all.match(/after two/g) ?? []).length, 1);
});
