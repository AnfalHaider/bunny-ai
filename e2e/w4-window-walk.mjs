/**
 * W4 (guards step 2, E2): the real-window check. Opens every page in the REAL Electron window with the request guard ON, in an invented profile (a temp data folder, BUNNY_FAKE_UPSTREAM=1,
 * a temp user-data folder; nothing real is touched), and FAILS on any 403 or any `request.windowOnly` answer the pages cause by themselves. Pages: chat, Code, every Settings section,
 * Customize, Automation, Providers, and the window-only reads the Projects, device-Activity and local-model screens make (through the page's own client, so the shared list and Electron's main agree).
 * A control proves the guard is really on: the same kind of write over plain HTTP with the page's token IS refused 403.
 *
 *   node e2e/w4-window-walk.mjs            exits 0 when every page loaded without a 403, 1 otherwise
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright';

const root = process.cwd();
const electronPath = createRequire(join(root, 'package.json'))('electron'); // the electron package exports the path of its program
const DATA = mkdtempSync(join(tmpdir(), 'bunny-w4-data-')); const USER = mkdtempSync(join(tmpdir(), 'bunny-w4-user-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const refusals = [];
const row = (id, expected, actual, ok) => { rows.push({ id, ok: Boolean(ok) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${actual}`); };

const SETTINGS_SECTIONS = ['profile', 'appearance', 'bunny', 'capabilities', 'models', 'permissions', 'code', 'engines', 'usage', 'quickask', 'desktop', 'about'];
let app = null; let win = null; let origin = '';
try {
  const env = { ...process.env, BUNNY_DATA_DIR: DATA, BUNNY_FAKE_UPSTREAM: '1' };
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  app = await _electron.launch({ executablePath: electronPath, args: [root, `--user-data-dir=${USER}`], env, timeout: 90_000 });
  win = await app.firstWindow(); await win.waitForLoadState('domcontentloaded'); await wait(2500);
  origin = new URL(win.url()).origin;
  // every answer to every request any page of the window makes (main frame and the iframes of the Settings pages)
  app.context().on('response', async (res) => {
    const url = res.url();
    if (!url.startsWith(origin)) return;
    let said = '';
    if (res.status() === 403 || (res.status() >= 400 && /\/api\//.test(url))) { try { said = (await res.text()).slice(0, 160); } catch { /* gone */ } }
    if (res.status() === 403 || /request\.windowOnly/.test(said)) refusals.push({ status: res.status(), method: res.request().method(), url: url.replace(origin, ''), said });
  });
  const visit = async (id, url, settle = 1800) => {
    const before = refusals.length;
    await win.goto(`${origin}${url}`); await wait(settle);
    const mine = refusals.slice(before);
    row(id, 'loads with no 403 and no request.windowOnly answer', mine.length ? JSON.stringify(mine) : 'clean', mine.length === 0);
  };

  await visit('P1 chat', '/src/ui/index.html', 2500);
  await win.evaluate(() => { localStorage.setItem('bunny.workMode', 'code'); });
  await visit('P2 Code mode', '/src/ui/index.html', 2500);
  for (const s of SETTINGS_SECTIONS) await visit(`S ${s}`, `/src/ui/settings.html?embed=1&section=${s}`, 1500);
  await visit('C Customize (connectors)', '/src/ui/customize.html', 1800);
  await visit('A Automation', '/src/ui/automation.html', 1800);
  await visit('V Providers', '/src/ui/providers.html', 1800);

  // the window-only reads some screens make, through the page's own client (so the shared list and Electron's main must agree)
  await win.goto(`${origin}/src/ui/index.html`); await wait(1500);
  for (const [id, path] of [['R1 Projects list', '/api/projects'], ['R2 device Activity list', '/api/remote/log'], ['R3 local models', '/api/local-models'], ['R4 local model places', '/api/local-models/places'], ['R5 settings', '/api/settings'], ['R6 providers', '/api/providers'], ['R7 skills', '/api/skills'], ['R8 connectors', '/api/mcp'], ['R9 schedules', '/api/schedules']]) {
    const before = refusals.length;
    const out = await win.evaluate(async (p) => { try { const m = await import('/src/ui/api.js'); const v = await m.getJSON(p); return { ok: true, kind: Array.isArray(v) ? 'list' : typeof v }; } catch (err) { return { ok: false, message: String(err.message).slice(0, 160), code: err.code }; } }, path);
    const mine = refusals.slice(before);
    row(id, `${path} answers through the page's own client, with no window-only refusal`, JSON.stringify({ out, refused: mine }), mine.length === 0 && out.code !== 'request.windowOnly' && (out.ok || /^local\.notAvailable$/.test(out.code ?? ''))); // the invented profile has no real Bunny local: that one answer is not a refusal
  }

  // the control: the guard IS on. The same kind of write over plain HTTP with the page's own token is refused.
  const control = await win.evaluate(async () => {
    const token = document.querySelector('meta[name="bunny-token"]')?.content ?? '';
    const res = await fetch('/api/hooks', { method: 'POST', headers: { 'content-type': 'application/json', 'x-bunny-token': token }, body: JSON.stringify({ name: 'control', event: 'x', command: 'echo' }) });
    return { status: res.status, body: (await res.json().catch(() => ({}))).code ?? '' };
  });
  row('G0 control: a window-only write over plain HTTP is refused (the request guard is on)', '403 request.windowOnly', JSON.stringify(control), control.status === 403 && /windowOnly/.test(control.body));
} catch (err) {
  row('E0 the walk itself ran to the end', 'no crash', String(err?.message ?? err).slice(0, 300), false);
} finally {
  try { await Promise.race([app?.close(), wait(15_000)]); } catch { /* closed */ }
  try { rmSync(DATA, { recursive: true, force: true }); rmSync(USER, { recursive: true, force: true }); } catch { /* temp */ }
}
const bad = rows.filter((r) => !r.ok);
console.log(`\n${rows.length - bad.length}/${rows.length} pages and reads clean${bad.length ? `; FAILED: ${bad.map((r) => r.id).join(', ')}` : ''}`);
process.exit(bad.length ? 1 : 0);
