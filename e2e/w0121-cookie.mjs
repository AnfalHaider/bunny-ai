// QA 2026-12-21: does a cookie set in the browser panel (partition persist:bunny-browser) survive closing and reopening Bunny?
// Invented profile: BUNNY_DATA_DIR + --user-data-dir in temp folders, BUNNY_FAKE_UPSTREAM=1, a local test page on 127.0.0.1:5820. No real site, no password.
import { _electron } from 'playwright';
import http from 'node:http';
import { mkdirSync, mkdtempSync } from 'node:fs'; import { join, resolve } from 'node:path';
const OUT = process.env.OUT; mkdirSync(OUT, { recursive: true });
const root = resolve('.'); const exe = join(root, 'node_modules/electron/dist/electron.exe'); const T = process.env.TEMP;
const DATA = mkdtempSync(join(T, 'qa21-ck-d-')); const USER = mkdtempSync(join(T, 'qa21-ck-u-'));
const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const seen = []; // Cookie headers the test page received
const srv = http.createServer((q, r) => {
  const ck = q.headers.cookie || '';
  if (q.url.startsWith('/set')) { r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': ['qa_persist=keepme; Max-Age=86400; Path=/', 'qa_session=gone?; Path=/'] }).end('<h1>cookie set</h1>'); }
  else { seen.push({ url: q.url, cookie: ck }); r.writeHead(200, { 'content-type': 'text/html' }).end('<h1>read</h1><p id=c>' + ck + '</p>'); }
}).listen(5820, '127.0.0.1');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(label, url, shot) {
  const app = await _electron.launch({ executablePath: exe, args: [root, '--user-data-dir=' + USER], env, timeout: 90000 });
  let win = await app.firstWindow(); await wait(3000); win = app.windows().find((w) => /^http/.test(w.url())) ?? win; await win.waitForLoadState('domcontentloaded'); await wait(1500);
  const tab = 'bunny-tab-1';
  const a = await win.evaluate(async ([t, u]) => { const b = window.bunnyDesktop.browserView; const o = await b.send({ op: 'open', tab: t }); await b.send({ op: 'rect', tab: t, rect: { x: 300, y: 80, width: 600, height: 400 }, visible: true }); const n = await b.send({ op: 'navigate', tab: t, url: u }); return { o, n }; }, [tab, url]);
  await wait(2500);
  const cookies = await app.evaluate(async ({ session }) => (await session.fromPartition('persist:bunny-browser').cookies.get({})).map((c) => ({ name: c.name, value: c.value, session: c.session, domain: c.domain, exp: c.expirationDate ? 'set' : 'none' })));
  const bunnyCookies = await app.evaluate(async ({ session }) => (await session.defaultSession.cookies.get({})).map((c) => c.name));
  if (shot) await win.screenshot({ path: join(OUT, shot) });
  console.log(label, JSON.stringify({ navigate: a, panelCookies: cookies, bunnyOwnCookies: bunnyCookies }));
  await app.close().catch(() => {}); await wait(2500);
  return cookies;
}
const c1 = await run('RUN1 (set)', 'http://127.0.0.1:5820/set', 'cookie-run1.png');
const c2 = await run('RUN2 (reopen, read)', 'http://127.0.0.1:5820/read', 'cookie-run2.png');
console.log('SERVER SAW', JSON.stringify(seen));
const persisted = c2.some((c) => c.name === 'qa_persist' && c.value === 'keepme'); const sess = c2.some((c) => c.name === 'qa_session');
const sentBack = seen.some((s) => /qa_persist=keepme/.test(s.cookie));
console.log('RESULT persistent cookie survived restart:', persisted, '| sent back to the page after restart:', sentBack, '| session-only cookie survived:', sess);
srv.close(); process.exit(persisted && sentBack ? 0 : 1);
