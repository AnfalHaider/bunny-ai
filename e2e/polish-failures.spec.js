import { test, expect } from '@playwright/test';
import { bench } from './bench.js';
import { createServer } from 'node:http';
import { resetProfile } from './helpers.js';

// v0.1.19 polish: a control that fails says so in plain words and shows what is really true (S2 phone access Turn off, S3 trusted-folder Remove, S4 program Stop, N3 Open in your browser).
// The routes are made to fail by the page's own network layer (invented profile, nothing real is touched).
test.describe.configure({ mode: 'serial' });

const frame = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
let server; let port; let shortMode = false;
test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"scripted"}]}'); return; }
      if (shortMode) { // a low credit: the full request is refused (402), a smaller one is answered and stops at its limit
        const body = JSON.parse(raw || '{}');
        if (body.max_tokens > 2000) { res.writeHead(402, { 'content-type': 'application/json' }); res.end(`{"error":{"message":"This request's maximum cost exceeds your available credits. Add credits, or lower max_tokens or prompt size"}}`); return; }
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`${frame({ content: 'Half an answer' })}data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] })}\n\ndata: [DONE]\n\n`);
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`${frame({ content: 'Hello.' })}data: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
test.afterAll(async () => { await new Promise((r) => { server.closeAllConnections?.(); server.close(r); }); });
test.beforeEach(async ({ request }) => {
  shortMode = false;
  await resetProfile(request);
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: 'all' } });
  expect((await request.post('/api/providers/custom', { data: { name: 'Scripted', baseUrl: `http://127.0.0.1:${port}/v1` } })).ok()).toBeTruthy();
});
test.afterEach(async ({ request }) => {
  for (const p of (await (await request.get('/api/providers')).json()).filter((x) => x.custom)) await request.delete(`/api/providers/${p.id}`);
  await request.put('/api/settings', { data: { modelFilter: null } });
});

const fail = (route, message) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'test.failed', message }) });

test('S2: turning phone access off that fails says so and the chip still shows it is on', async ({ page }) => {
  const on = { enabled: true, url: 'http://192.168.1.24:52814/', signedIn: 0, autoChats: [], devices: [], hasPasscode: true, notOpened: '' };
  await page.route('**/api/remote', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: on }) : fail(r, 'The network went away')));
  await page.addInitScript(() => { window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => ({}) }; });
  await page.goto('/src/ui/index.html');
  await expect(page.locator('#remote-chip')).toContainText('Open to devices');
  await page.locator('#remote-chip').click();
  await page.locator('#remote-panel').getByRole('button', { name: 'Turn off' }).click();
  await expect(page.locator('#status')).toContainText("Couldn't turn off access: The network went away. It is still on.");
  await expect(page.locator('#remote-chip')).toContainText('Open to devices'); // the real state, not a quiet "off"
});

test('S3: a trusted folder that cannot be removed says so, and stays in the list', async ({ page }) => {
  const folder = 'C:\\invented\\project';
  await page.route('**/api/folder-trust', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { folders: [{ folder, auto: true }] } }) : fail(r, 'The file is locked')));
  await page.goto('/src/ui/settings.html?embed=1&section=permissions');
  const list = page.locator('#trusted-folders');
  await expect(list).toContainText(folder);
  await list.getByRole('button', { name: /Stop trusting/ }).first().click();
  await expect(list.getByRole('alert')).toContainText(`Couldn't stop trusting ${folder}: The file is locked. It is still trusted.`);
  await expect(list).toContainText(folder);
  await expect(list.getByRole('button', { name: /Stop trusting/ })).toHaveCount(1);
});

test('N3: "Open in your browser" that fails says so', async ({ page }) => {
  await page.addInitScript(() => { window.bunnyDesktop = { getPrefs: async () => ({}), setPrefs: async () => ({}), openInBrowser: async () => { throw new Error('No browser is set up'); } }; });
  await page.goto('/src/ui/settings.html?embed=1&section=devices'); // the row is in Phone and browser since R7
  await page.locator('#open-browser').click();
  await expect(page.locator('#open-browser-pointer')).toContainText("Couldn't open your browser: No browser is set up.");
});

test('S4: a program that does not stop says so, and its Stop button stays', async ({ page }) => {
  await page.route(/\/api\/processes\?sessionId=/, (r) => r.fulfill({ json: [{ id: 'p1', command: 'npm run dev', running: true }] }));
  await page.route('**/api/processes/p1/log', (r) => r.fulfill({ json: { command: 'npm run dev', output: 'listening', running: true } }));
  await page.route('**/api/processes/p1/stop', (r) => fail(r, 'Access is denied'));
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await page.goto('/');
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
  await page.locator('#input').fill('hello'); await page.locator('#send').click();
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await bench(page, 'terminal');
  await page.locator('.terminal-tab', { hasText: 'npm run dev' }).click();
  const stop = page.getByRole('button', { name: 'Stop npm run dev' });
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(page.locator('#status')).toContainText('The program did not stop: Access is denied. It is still running.');
  await expect(page.getByRole('button', { name: 'Stop npm run dev' })).toBeVisible(); // it is still running, so the button is still there
});

test('Short answer: the Continue line is on the latest short answer only, and Continue sends "continue" without touching what is typed in the box', async ({ page }) => {
  shortMode = true;
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await page.goto('/');
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
  const say = async (text) => { await page.locator('#input').fill(text); await page.locator('#send').click(); await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 }); };
  await say('hello');
  const lines = page.locator('.short-answer');
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText('Short answer: your Scripted credit is low, so Bunny had less room. Continue or switch model.');
  await say('and again');
  await expect(lines).toHaveCount(1); // the first one lost its line: only the latest short answer has it
  const latest = page.locator('.msg.assistant').last();
  await expect(latest.locator('.short-answer')).toHaveCount(1);
  // a draft in the box is not touched by Continue, and "continue" itself is what is sent
  await page.locator('#input').fill('my unsent draft');
  await lines.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.msg.user').last()).toContainText('continue', { timeout: 20_000 });
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#input')).toHaveValue('my unsent draft');
  await expect(lines).toHaveCount(1);
  await expect(page.locator('.msg.assistant').last().locator('.short-answer')).toHaveCount(1);
});

test('N4: a folder that fails the check is said so and is not added to a skill', async ({ page, request }) => {
  for (const sk of await (await request.get('/api/skills')).json()) await request.delete(`/api/skills/${sk.id}`);
  await request.post('/api/skills', { data: { name: 'Code reviewer', description: 'Reviews a change', instructions: 'x', enabled: true } });
  await page.route('**/api/folder/check', (r) => fail(r, 'That folder is not there'));
  let patched = false;
  await page.route(/\/api\/skills\/[^/]+$/, (r) => { if (r.request().method() === 'PATCH') patched = true; return r.continue(); });
  await page.goto('/src/ui/customize.html');
  await page.getByRole('tab', { name: 'Skills' }).click();
  const row = page.locator('.cz-row', { hasText: 'Code reviewer' });
  await row.getByRole('button', { name: /^More for/ }).click();
  await row.getByRole('menuitem', { name: 'Only in a folder…' }).click();
  await page.locator('.confirm-modal input').fill('C:\\invented\\gone'); // Bunny's own question (UX-AUDIT), not the system prompt
  await page.locator('.confirm-go').click();
  await expect(page.locator('#cz-note')).toContainText('That folder is not there');
  expect(patched).toBe(false);
  await expect(row).not.toContainText('Only in:');
});

test('The stopped report\'s Continue sends "continue" and leaves what is typed in the box alone', async ({ page, request }) => {
  const at = new Date().toISOString();
  const { id } = await (await request.post('/api/sessions', { data: { title: 'stopped', messages: [
    { id: 'u-1', role: 'user', kind: 'text', content: 'go', at },
    { id: 's-1', role: 'assistant', kind: 'tool_call', tool: 'Read src/a.js', status: 'done', content: '', result: 'ok', at },
    { id: 'p-1', role: 'assistant', kind: 'partial', content: 'I was in the middle of', at },
  ] } })).json();
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('bunny.modelAuto', '0'); localStorage.setItem('bunny.workMode', 'chat'); });
  await page.goto(`/src/ui/index.html?s=${id}`);
  await page.locator('#picker-button').click();
  await page.locator('.picker-panel .picker-item:not(.picker-auto)').first().click();
  const report = page.locator('.stopped-report');
  await expect(report).toBeVisible();
  await page.locator('#input').fill('my unsent draft');
  await report.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.msg.user').last()).toContainText('continue', { timeout: 20_000 });
  await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
  await expect(page.locator('#input')).toHaveValue('my unsent draft');
});
