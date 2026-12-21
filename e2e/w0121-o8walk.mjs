/**
 * QA v0.1.15 final walk: every page and view at phone widths 360/375/390/412/720 and desktop 1024/1280/1920, light and dark, on Bunny's real server in Chromium (invented profile).
 * Per view: no sideways scroll, no visible button/input/select cut off at the right or left edge, no page error, no console error.
 *   BUNNY_FAKE_UPSTREAM=1 node e2e/w0115-pagewalk.mjs <outDir>
 */
process.env.BUNNY_FAKE_UPSTREAM = '1';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const root = process.cwd(); const imp = (p) => import(pathToFileURL(resolve(root, p)).href);
const { createApp } = await imp('src/server/app.js'); const { memorySecretStore } = await imp('src/providers/connections.js');
const OUT = process.argv[2] ?? join(process.cwd(), 'pagewalk-out'); mkdirSync(OUT, { recursive: true }); const NL = String.fromCharCode(10);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const flat = (s) => String(s ?? '').replace(/\s+/g, ' ');
const row = (id, expected, actual, ok) => { rows.push({ id, expected, actual: flat(actual).slice(0, 1200), ok: Boolean(ok) }); console.log((ok ? 'PASS' : 'FAIL') + '  ' + id + NL + '   expected: ' + expected + NL + '   actual:   ' + flat(actual).slice(0, 700)); };
const bunny = await createApp({ dataDir: mkdtempSync(join(tmpdir(), 'bunny-w0115pw-')), fake: true, secretStore: memorySecretStore(), localGuard: true, folderPickerOnly: false });
await new Promise((r) => bunny.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${bunny.server.address().port}`;
const api = async (path, method = 'GET', body) => { const r = await bunny.adminFetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* x */ } return { status: r.status, json: j }; };
// a few invented chats, one archived, one project, one skill and connector so the lists are not empty
for (const t of ['Trip to Lisbon', 'Tax questions', 'Garden plan']) await api('/api/sessions', 'POST', { title: t });
const arch = (await api('/api/sessions', 'POST', { title: 'Old archived chat' })).json; await api(`/api/sessions/${arch.id}`, 'PATCH', { archived: true }).catch(() => {});
await api('/api/projects', 'POST', { name: 'Home projects' }).catch(() => {});
await api('/api/skills', 'POST', { name: 'house-style', description: 'Write in plain words.', body: 'Keep it short.', enabled: true }).catch(() => {});
await api('/api/mcp', 'POST', { name: 'Own address QA', url: 'http://my-very-long-connector-hostname.example-company-internal.test/some/long/path/mcp', enabled: false }).catch(() => {});
const SECTIONS = ['profile', 'appearance', 'bunny', 'quickask', 'capabilities', 'models', 'permissions', 'code', 'desktop', 'usage', 'about'];
const WIDTHS = [['w360', 360, 740, true], ['w375', 375, 780, true], ['w390', 390, 780, true], ['w412', 412, 840, true], ['w720', 720, 900, true], ['w1024', 1024, 800, false], ['w1280', 1280, 800, false], ['w1920', 1920, 1000, false]];
const measure = (page) => page.evaluate(() => { const vw = innerWidth; const cut = [...document.querySelectorAll('button, input, select, textarea, a')].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); if (!(r.width > 2 && r.height > 2) || cs.visibility === 'hidden' || cs.display === 'none') return false; for (let p = e.parentElement; p; p = p.parentElement) { const ps = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(ps.overflowX) && p !== document.body && p !== document.documentElement) { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1 && pr.left >= -1 && (r.right > pr.right + 1 || r.left < pr.left - 1)) return false; } } return r.right > vw + 2 || r.left < -2; }).slice(0, 5).map((e) => (e.id || e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 28)); return { vw, sideways: document.documentElement.scrollWidth > vw + 1, cut }; });
try {
  const browser = await chromium.launch();
  const ONLY = (process.argv[3] ?? '').split(',').filter(Boolean); const SCHEMES = (process.argv[4] ?? 'light,dark').split(',');
  for (const scheme of SCHEMES) for (const [wname, w, h, mobile] of WIDTHS.filter((x) => !ONLY.length || ONLY.includes(x[0]))) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, isMobile: mobile && w < 800, hasTouch: mobile && w < 800 }); const page = await ctx.newPage(); page.setDefaultTimeout(2500); const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror ' + String(e.message).slice(0, 100))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console ' + m.text().slice(0, 100)); });
    const bad = []; const seenViews = [];
    const check = async (view) => { await wait(500); const m = await measure(page); seenViews.push(view); if (/^(w375|w720|w1280)$/.test(wname)) await page.screenshot({ path: join(OUT, `${wname}-${scheme}-${view}.png`), fullPage: !/^(chat|sidebar|code-mode)$/.test(view) }).catch(() => {}); if (m.sideways || m.cut.length) bad.push({ view, sideways: m.sideways, cut: m.cut }); };
    await page.goto(base + '/'); await wait(1800);
    const sidebarShown = async () => (await page.locator('#new-chat').isVisible().catch(() => false));
    const openSidebar = async () => { if (!(await sidebarShown())) { await page.locator('#sidebar-toggle').click({ timeout: 3000 }).catch(() => {}); await wait(500); } };
    await check('chat');
    await openSidebar(); await check('sidebar');
    if (await sidebarShown()) {
      await page.locator('#artifacts-toggle').click().catch(() => {}); await check('artifacts'); await page.locator('#artifacts-toggle').click().catch(() => {});
      await openSidebar(); await page.locator('#archived-toggle').click().catch(() => {}); await check('archived'); await page.locator('#archived-toggle').click().catch(() => {});
      await openSidebar(); await page.locator('#search').fill('lisbon').catch(() => {}); await check('search'); await page.locator('#search').fill('').catch(() => {});
      await openSidebar(); await page.locator('#import').click().catch(() => {}); await check('import'); await page.locator('#import-cancel').click().catch(() => {}); await page.keyboard.press('Escape');
    }
    await page.locator('#mode-code').click({ timeout: 2000 }).catch(() => {}); await check('code-mode'); await page.locator('#mode-chat').click({ timeout: 2000 }).catch(() => {});
    for (const tab of ['connectors', 'skills', 'plugins']) { await page.goto(`${base}/src/ui/customize.html?embed=1&tab=${tab}`); await wait(900); await page.getByRole('tab', { name: new RegExp('^' + tab, 'i') }).click({ timeout: 1500 }).catch(() => {}); await check('customize-' + tab); }
    for (const pg of ['providers', 'automation', 'signin', 'offline']) { await page.goto(`${base}/src/ui/${pg}.html${pg === 'signin' || pg === 'offline' ? '' : '?embed=1'}`); await wait(700); await check('page-' + pg); }
    for (const s of SECTIONS) { await page.goto(`${base}/src/ui/settings.html?embed=1&section=${s}`); await wait(500); await check('settings-' + s); if (/w375|w1280/.test(wname) && scheme === 'dark') await page.screenshot({ path: join(OUT, `pw-${wname}-${scheme}-${s}.png`), fullPage: true }).catch(() => {}); }
    if (/w375|w1280/.test(wname)) { await page.goto(base + '/'); await wait(1200); await page.screenshot({ path: join(OUT, `pw-${wname}-${scheme}-chat.png`) }).catch(() => {}); }
    row(`PW ${wname} ${scheme}`, 'every view loads with no sideways scroll, nothing cut off at an edge, no page or console error', JSON.stringify({ views: seenViews.length, problems: bad, errors: [...new Set(errs)].slice(0, 5) }), bad.length === 0 && errs.length === 0);
    await ctx.close();
  }
  await browser.close();
} catch (e) { console.log('SCRIPT ERROR', e?.stack ?? e); rows.push({ id: 'script', expected: '', actual: String(e), ok: false }); }
writeFileSync(join(OUT, 'pagewalk.json'), JSON.stringify(rows, null, 1));
const bad = rows.filter((x) => !x.ok); console.log(NL + (rows.length - bad.length) + ' of ' + rows.length + ' passed; failed: ' + bad.map((x) => x.id).join(' | '));
try { await bunny.close?.(); bunny.server.close(); } catch { /* x */ }
process.exit(0);
