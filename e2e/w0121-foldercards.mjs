// QA 2026-12-21 (0.1.19): the Working folder card, the folder-trust card and "What this chat was given" with instruction files in the folder: file names must read as words, not squashed round badges
// (.fr-n collision with the first-run card). Invented profile, invented folder, a scripted stand-in model, Chromium. Shots: 375 and 1280, light and dark.
//   node e2e/w0121-foldercards.mjs <outDir>
import { createServer } from 'node:http'; import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join, resolve } from 'node:path'; import { pathToFileURL } from 'node:url'; import { chromium } from 'playwright';
process.env.BUNNY_FAKE_UPSTREAM = '1';
const root = process.cwd(); const imp = (p) => import(pathToFileURL(resolve(root, p)).href);
const { createApp } = await imp('src/server/app.js'); const { memorySecretStore } = await imp('src/providers/connections.js');
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true }); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = []; const row = (id, expected, actual, ok) => { rows.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}\n   expected: ${expected}\n   actual:   ${String(actual).slice(0, 600)}`); };
const model = createServer((req, res) => { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"scripted"}]}'); return; } res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello.' } }] })}\n\ndata: [DONE]\n\n`); }); });
await new Promise((r) => model.listen(0, '127.0.0.1', r));
const folder = mkdtempSync(join(tmpdir(), 'qa21-folder-')); writeFileSync(join(folder, 'AGENTS.md'), '# House rules\nUse tabs.\n'); writeFileSync(join(folder, 'CLAUDE.md'), '# More rules\nShort answers.\n'); writeFileSync(join(folder, 'notes.txt'), 'x\n');
const app = await createApp({ secretStore: memorySecretStore(), localGuard: true, folderPickerOnly: false, dataDir: mkdtempSync(join(tmpdir(), 'qa21-fc-')), fake: true });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`;
const api = (path, method = 'GET', body) => app.adminFetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
await api('/api/providers/custom', 'POST', { name: 'Scripted', baseUrl: `http://127.0.0.1:${model.address().port}/v1` }); await api('/api/settings', 'PUT', { modelFilter: 'all' });
const browser = await chromium.launch();
const squashed = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && (cs.borderRadius === '50%' || r.width <= 26) && (e.textContent ?? '').trim().length > 3 && !/^[\d.]+ ?(B|KB)$/.test((e.textContent ?? '').trim()); }).map((e) => `${e.className}: ${(e.textContent ?? '').trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}px`).slice(0, 5), sel);
try {
  for (const [w, h] of [[375, 800], [1280, 800]]) for (const scheme of ['light', 'dark']) {
    const tag = `${w}-${scheme}`; const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, isMobile: w < 800, hasTouch: w < 800 }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message.slice(0, 100)));
    await page.goto(base + '/'); await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'code'); }); await page.goto(base + '/'); await page.waitForSelector('#greeting'); await wait(800);
    if (w < 800 && (await page.locator('#new-chat').isVisible().catch(() => false))) await page.locator('#sidebar-toggle').click({ timeout: 1500 }).catch(() => {});
    await page.locator('#picker-button').dispatchEvent('click'); await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().dispatchEvent('click');
    await page.locator('#mode-code').dispatchEvent('click'); if (!(await page.getByRole('dialog', { name: 'Choose a folder' }).count())) await page.locator('#folder-chip').click();
    await page.locator('input[aria-label="Folder path"]').fill(folder); await page.getByRole('button', { name: 'Use folder' }).click(); await wait(800);
    await page.locator('#input').fill('hello'); await page.locator('#send').click(); await wait(2500);
    // the folder-trust card(s)
    const cards = await page.locator('.msg .card, [role=group]').count(); await page.screenshot({ path: join(OUT, `trust-card-${tag}.png`), fullPage: false });
    const trustBad = await squashed(page, '.fr-step-n, .fr-n, .fr-tab, .fr-chip, .fr-name');
    row(`trust/instructions card @${tag}`, 'no file name or chip is squeezed into a round badge', JSON.stringify({ cards, trustBad, errs }), trustBad.length === 0);
    await page.getByRole('button', { name: 'Follow them' }).first().click({ timeout: 2000 }).catch(() => {}); await wait(900);
    await page.screenshot({ path: join(OUT, `follow-dialog-${tag}.png`) });
    const fd = page.locator('[role=dialog]').last(); await fd.getByText('Read', { exact: true }).first().click({ timeout: 2000 }).catch(() => {}); await wait(600); await fd.getByRole('button', { name: 'Follow them' }).click({ timeout: 2000 }).catch(() => {}); await wait(1000);
    await page.keyboard.press('Escape'); await wait(300);
    // the Working folder card
    await page.locator('#folder-chip').click().catch(() => {}); await wait(900); await page.screenshot({ path: join(OUT, `working-folder-card-${tag}.png`) });
    const txt = (await page.locator('[role=dialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const wfBad = await squashed(page, '[role=dialog] *');
    row(`Working folder card @${tag}`, 'AGENTS.md and CLAUDE.md read as words; nothing squashed', JSON.stringify({ txt: txt.slice(0, 260), wfBad }), /AGENTS\.md/.test(txt) && wfBad.length === 0);
    // "What this chat was given" via View what was read
    const view = page.locator('[role=dialog]').last().getByText('View', { exact: true }); let gaveBad = ['(button not found)'];
    if (await view.count()) { await view.first().click(); await wait(800); await page.screenshot({ path: join(OUT, `what-chat-was-given-${tag}.png`) }); gaveBad = await squashed(page, '.folder-rules-modal *'); const mt = (await page.getByRole('dialog', { name: 'What this chat was given' }).innerText().catch(() => '')).replace(/\s+/g, ' '); row(`What this chat was given @${tag}`, 'the file tabs read as words; nothing squashed', JSON.stringify({ mt: mt.slice(0, 200), gaveBad }), gaveBad.length === 0 && /AGENTS\.md|Nothing was read/.test(mt)); }
    else row(`What this chat was given @${tag}`, 'View what was read is reachable', 'button not found in the Working folder card (shot: working-folder-card)', false);
    await ctx.close();
  }
} finally { await browser.close(); app.server.close(); model.close(); }
console.log(`${rows.filter((r) => r.ok).length}/${rows.length} rows passed`); process.exit(0);
