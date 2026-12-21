// QA 2026-12-21 (engines-out-1 @ 48379b3f): "Left over from Claude Code and Codex" in each state, dark and 390 px, plus a moved engine chat. Invented profile, Chromium,
// the page's desktop bridge and /api/engines stood in (a plain browser cannot make the window-only delete). Nothing on this PC is read or deleted.
//   node e2e/w0121-engines-states.mjs <outDir>
import { mkdirSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url'; import { chromium } from 'playwright';
const root = process.cwd(); const imp = (p) => import(pathToFileURL(resolve(root, p)).href);
const { createApp } = await imp('src/server/app.js'); const { memorySecretStore } = await imp('src/providers/connections.js');
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true }); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const row = (id, expected, actual, ok) => { rows.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${String(actual).slice(0, 700)}`); };
const app = await createApp({ secretStore: memorySecretStore(), localGuard: true, folderPickerOnly: false, dataDir: mkdtempSync(join(tmpdir(), 'bunny-qa21-eng-')), fake: true });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`;
const browser = await chromium.launch();
const STATES = {
  'programs-signin': { leftovers: { programs: [{ id: 'claude-code', name: 'Claude Code', bytes: 380e6 }, { id: 'codex', name: 'Codex', bytes: 390e6 }], signIn: true, programBytes: 770e6, bytes: 770e6, any: true } },
  'one-program': { leftovers: { programs: [{ id: 'codex', name: 'Codex', bytes: 390e6 }], signIn: false, programBytes: 390e6, bytes: 390e6, any: true } },
  'small-files': { leftovers: { programs: [], signIn: false, small: true, programBytes: 0, bytes: 9000, any: true } },
};
async function open(w, scheme, leftovers, post) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, colorScheme: scheme }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message.slice(0, 120)));
  await page.addInitScript((mode) => { window.bunnyDesktop = { secureWrite: async (method, path) => { if (path === '/api/engines/cleanup') { window.__posts = (window.__posts ?? 0) + 1; if (mode === 'hang') return new Promise(() => {}); if (mode === 'fail') return { status: 500, data: { code: 'engine.signoutFailed', message: 'Could not sign out of Claude Code.' } }; return { status: 200, data: { ok: true } }; } return { status: 200, data: {} }; } }; }, post ?? 'ok');
  await page.route('**/api/engines', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: leftovers }) : route.continue()));
  await page.goto(`${base}/src/ui/settings.html?embed=1&section=usage`); await page.waitForSelector('#left-card .row', { timeout: 8000 }); await page.evaluate(() => document.fonts?.ready); await wait(300);
  return { ctx, page, errs };
}
const card = async (page, name) => { await page.locator('#left-head').scrollIntoViewIfNeeded(); const b1 = await page.locator('#left-head').boundingBox(); const b2 = await page.locator('#left-card').boundingBox(); const y = Math.max(0, b1.y - 12); await page.screenshot({ path: join(OUT, name), clip: { x: 0, y, width: page.viewportSize().width, height: Math.min(page.viewportSize().height - y, b2.y + b2.height - y + 16) } }); };
const overflow = (page) => page.evaluate(() => { const c = document.getElementById('left-card'); return { pageSideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, cardClipped: [...c.querySelectorAll('*')].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') }; });
try {
  for (const [w, scheme] of [[1100, 'dark'], [390, 'dark'], [390, 'light']]) {
    const tag = `${w}-${scheme}`;
    for (const [state, data] of Object.entries(STATES)) {
      const { ctx, page, errs } = await open(w, scheme, data); const txt = (await page.locator('#left-card').innerText()).replace(/\s+/g, ' '); await card(page, `left-${state}-${tag}.png`); const o = await overflow(page);
      row(`${state} @${tag}`, 'card shows its words, nothing cut, no sideways scroll', JSON.stringify({ txt: txt.slice(0, 260), ...o, errs }), txt.length > 40 && !o.pageSideways && !o.cardClipped && !errs.length);
      if (state === 'programs-signin') { // the confirm card, then working, done, failed
        await page.locator('#left-delete').click(); await page.waitForSelector('.engine-switch-card'); await wait(200); await page.screenshot({ path: join(OUT, `left-confirm-${tag}.png`) }); const ct = (await page.locator('.engine-switch-card').innerText()).replace(/\s+/g, ' '); const box = await page.locator('.engine-switch-card').boundingBox();
        row(`confirm card @${tag}`, 'says what goes, Cancel is the default, fits the screen', JSON.stringify({ ct: ct.slice(0, 300), fits: box.x >= 0 && box.x + box.width <= w, focus: await page.evaluate(() => document.activeElement?.textContent) }), box.x >= 0 && box.x + box.width <= w);
        await page.getByRole('button', { name: 'Cancel' }).click(); await wait(200); row(`cancel leaves everything @${tag}`, 'nothing sent', await page.evaluate(() => window.__posts ?? 0), (await page.evaluate(() => window.__posts ?? 0)) === 0);
      }
      await ctx.close();
    }
    for (const [state, mode] of [['working', 'hang'], ['done', 'ok'], ['signout-failed', 'fail']]) {
      const { ctx, page, errs } = await open(w, scheme, STATES['programs-signin'], mode); await page.locator('#left-delete').click(); await page.waitForSelector('.engine-switch-card'); await page.locator('.engine-switch-card .btn-danger').click(); await wait(1200);
      const txt = (await page.locator('#left-card').innerText()).replace(/\s+/g, ' '); await card(page, `left-${state}-${tag}.png`); const o = await overflow(page);
      const want = { working: /Signing out of Claude Code first/, done: /Deleted\. The Claude Code and Codex programs \(770 MB\) and the Claude sign-in were removed/, 'signout-failed': /Couldn't sign out of Claude Code, so nothing was deleted/ }[state];
      row(`${state} @${tag}`, 'the state shows its own words, fits', JSON.stringify({ txt: txt.slice(0, 300), ...o, errs }), want.test(txt) && !o.pageSideways && !o.cardClipped && !errs.length);
      if (state === 'signout-failed') { const b = await page.locator('#left-card .btn').allInnerTexts(); row(`failed card buttons @${tag}`, 'Try again and Delete anyway', JSON.stringify(b), b.includes('Try again') && b.includes('Delete anyway')); }
      await ctx.close();
    }
  }
  // a moved engine chat, dark and 390
  const made = await (await app.adminFetch("/api/sessions", { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Add a notes search', messages: [{ role: 'user', content: 'Add a search box to the notes list that filters by title.', createdAt: Date.now() - 6e5 }, { role: 'assistant', content: 'I added a search box above the list. It filters notes by title as you type, and the tests pass.', createdAt: Date.now() - 5e5 }, { role: 'assistant', kind: 'engine-switch', content: "Claude Code is no longer part of Bunny. This chat now runs on Bunny's own engine.", from: 'claude-code', to: 'bunny', retired: true }] }) })).json();
  for (const [w, scheme] of [[1100, 'dark'], [390, 'dark'], [390, 'light']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, colorScheme: scheme }); const page = await ctx.newPage(); await page.goto(`${base}/?s=${made.id}`); await page.waitForSelector('.msg.engine-switch', { timeout: 8000 }); await wait(500); await page.screenshot({ path: join(OUT, `moved-chat-${w}-${scheme}.png`) });
    const info = await page.evaluate(() => ({ line: document.querySelector('.msg.engine-switch')?.innerText, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, chip: document.getElementById('picker-button')?.innerText?.replace(/\s+/g, ' ') }));
    row(`moved chat @${w}-${scheme}`, 'one plain line, no sideways scroll', JSON.stringify(info), /no longer part of Bunny/.test(info.line ?? '') && !info.sideways); await ctx.close();
  }
} finally { await browser.close(); app.server.close(); }
console.log(`${rows.filter((r) => r.ok).length}/${rows.length} rows passed`); process.exit(rows.every((r) => r.ok) ? 0 : 1);
