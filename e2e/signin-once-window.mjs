// SIGN-IN-ONCE, in a real Bunny window (extends QA's e2e/w0121-cookie.mjs): a cookie set WITHOUT an expiry in the browser panel (partition persist:bunny-browser)
// survives closing and reopening Bunny and is sent back to the site; "Clear browsing data" then removes it; Bunny's own session is never touched.
// Invented profile: BUNNY_DATA_DIR + --user-data-dir in temp folders, BUNNY_FAKE_UPSTREAM=1, a local test page on 127.0.0.1:5821. No real site, no password.
// Run:  node e2e/signin-once-window.mjs   (opens Bunny windows for about a minute; run it alone). Exit 0 = all checks held.
import { _electron } from 'playwright';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs'; import { join, resolve } from 'node:path';
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP ?? process.env.TMPDIR ?? '.';
const DATA = mkdtempSync(join(T, 'sio-d-')); const USER = mkdtempSync(join(T, 'sio-u-'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const seen = []; // the Cookie header of every page request the test site received
const srv = http.createServer((q, r) => {
  const ck = q.headers.cookie || '';
  // the top-level page (127.0.0.1) sets an ordinary session cookie and a Secure SameSite=None one (a single-sign-on shape); an iframe of ANOTHER site (localhost) sets the same shape (the shape of an embedded third party's partitioned cookie)
  if (q.url.startsWith('/set')) r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': ['sio_persist=keep; Max-Age=86400; Path=/', 'sio_session=signed-in; Path=/; HttpOnly', 'sio_sso=ok; Path=/; Secure; SameSite=None'] }).end('<h1>cookie set</h1><iframe src="http://localhost:5821/embed" width="50" height="50"></iframe>');
  else if (q.url.startsWith('/embed')) r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': ['sio_embed=third; Path=/; Secure; SameSite=None'] }).end('<p>embed</p>');
  else { seen.push({ url: q.url, cookie: ck }); r.writeHead(200, { 'content-type': 'text/html' }).end('<h1>read</h1>'); }
}).listen(5821, '127.0.0.1');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok) => { results.push([name, Boolean(ok)]); console.log(ok ? 'PASS' : 'FAIL', name); };

async function run(label, url, then = null) {
  const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
  let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(1500);
  const send = (msg) => win.evaluate((m) => window.bunnyDesktop.browserView.send(m), msg);
  if (url) {
    await send({ op: 'open', tab: 'bunny-tab-1' }); await send({ op: 'rect', tab: 'bunny-tab-1', rect: { x: 300, y: 80, width: 600, height: 400 }, visible: true });
    await send({ op: 'navigate', tab: 'bunny-tab-1', url }); await wait(2500);
  }
  const cookies = () => app.evaluate(async ({ session }) => (await session.fromPartition('persist:bunny-browser').cookies.get({})).map((c) => ({ name: c.name, value: c.value, session: c.session })));
  const ownCookies = () => app.evaluate(async ({ session }) => (await session.defaultSession.cookies.get({})).map((c) => c.name));
  const before = await cookies();
  const extra = then ? await then({ send, cookies, ownCookies, wait }) : null;
  console.log(label, JSON.stringify({ panelCookies: before, extra }));
  await app.close().catch(() => {}); await wait(2500);
  return { before, extra };
}

const run1 = await run('RUN1 (the site sets a cookie with an expiry and one without)', 'http://127.0.0.1:5821/set');
check('run 1: the site\'s session cookie arrived in the panel', run1.before.some((c) => c.name === 'sio_session'));
check('run 1: the Secure SameSite=None cookie arrived (a local http page may set Secure cookies)', run1.before.some((c) => c.name === 'sio_sso'));
console.log('(info) the embedded other-site cookie in run 1:', run1.before.some((c) => c.name === 'sio_embed'));
const run2 = await run('RUN2 (Bunny reopened, the site is visited again)', 'http://127.0.0.1:5821/read');
check('run 2: the cookie with an expiry survived the restart', run2.before.some((c) => c.name === 'sio_persist' && c.value === 'keep'));
check('run 2: the cookie WITHOUT an expiry survived the restart (sign-in once)', run2.before.some((c) => c.name === 'sio_session' && c.value === 'signed-in'));
check('run 2: the first-party Secure SameSite=None cookie (single sign-on shape) survived too', run2.before.some((c) => c.name === 'sio_sso' && c.value === 'ok'));
check('run 2: the embedded other-site Secure SameSite=None cookie did NOT survive (it is not widened)', !run2.before.some((c) => c.name === 'sio_embed'));
check('run 2: the site was sent both cookies after the restart', seen.some((s) => /sio_session=signed-in/.test(s.cookie) && /sio_persist=keep/.test(s.cookie)));
const run3 = await run('RUN3 (Clear browsing data)', null, async ({ send, cookies, ownCookies }) => {
  const own0 = await ownCookies();
  const cleared = await send({ op: 'clearData' });
  return { cleared, after: await cookies(), own0, own1: await ownCookies() };
});
check('run 3: "clearData" answered ok', run3.extra.cleared?.ok === true);
check('run 3: the panel has no cookies left', run3.extra.after.length === 0);
check('run 3: Bunny\'s own session cookies are unchanged', JSON.stringify(run3.extra.own0) === JSON.stringify(run3.extra.own1));
seen.length = 0;
const run4 = await run('RUN4 (reopened after clearing)', 'http://127.0.0.1:5821/read');
check('run 4: nothing came back after clearing and a restart', !run4.before.some((c) => c.name.startsWith('sio_')) && seen.every((s) => !/sio_/.test(s.cookie)));
srv.close();
try { rmSync(DATA, { recursive: true, force: true }); rmSync(USER, { recursive: true, force: true }); } catch { /* temp folders only */ }
const bad = results.filter(([, ok]) => !ok);
console.log(bad.length ? `FAILED: ${bad.map(([n]) => n).join('; ')}` : 'ALL CHECKS HELD');
process.exit(bad.length ? 1 : 0);
