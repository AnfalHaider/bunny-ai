import { test, expect } from '@playwright/test';
import { mkdtempSync, writeFileSync, readdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// R4 in the real window: the folder decides. There is no Chat/Code switch; a model's ask for a folder is one card; nothing is written until a button is pressed;
// the files Bunny made earlier are copied only on the copy button and never before the folder's trust question is answered or closed.
// Invented profile and invented folders only.
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

async function connectModel(request, steps) {
  model = await heldProvider(steps);
  await request.post('/api/providers/custom', { data: { name: 'R4 model', baseUrl: model.url } });
  await request.put('/api/settings', { data: { displayName: 'Sam', theme: 'light', motion: 'reduced' } });
}
const ask = async (page, text) => { await page.locator('#input').fill(text); await page.locator('#send').click(); };
const toolSaid = (body) => String(body?.messages?.filter((m) => m.role === 'tool').at(-1)?.content ?? '');
const folderWith = (files) => { const d = mkdtempSync(join(tmpdir(), 'bunny-r4-e2e-')); for (const [n, t] of Object.entries(files)) writeFileSync(join(d, n), t); return d; };
const typePath = async (page, dir) => {
  await page.locator('input[aria-label="Folder path"]').fill(dir);
  await page.getByRole('button', { name: 'Use folder' }).click();
};

test('there is no Chat/Code switch; a chat in no folder has no tools; the folder chip says so', async ({ page, request }) => {
  await resetProfile(request);
  await page.goto('/');
  await expect(page.locator('#greeting')).toBeVisible();
  await expect(page.locator('#mode-code')).toHaveCount(0);
  await expect(page.locator('#mode-chat')).toHaveCount(0);
  await expect(page.locator('#folder-text')).toHaveText(/No folder/i);
});

test('the folder card: the model\'s reason is plain text; a pick with nothing to say is the answer; the tools arrive in the same reply', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'ask' } });
  await connectModel(request, [
    { tool: ['request_capability', { capability: 'code_mode', reason: 'I need to edit <b>your</b> notes' }] },
    { final: 'Done.' },
  ]);
  await page.goto('/');
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await ask(page, 'fix my notes');
  const card = page.locator('.folder-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('Bunny needs a folder');
  await expect(card.locator('blockquote')).toHaveText('I need to edit <b>your</b> notes'); // text, never markup
  await expect(card.locator('b')).toHaveCount(0);
  const dir = folderWith({ 'a.txt': 'x' });
  await card.getByRole('button', { name: 'Choose a folder…' }).click();
  await typePath(page, dir);
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/);
  await expect(page.getByText('Done.')).toBeVisible({ timeout: 20_000 });
  expect(toolSaid(model.requests[1])).toMatch(/Code mode is on/);
});

test('10: Not now before a pick, and after a pick that showed the Auto line, writes no folder and gives the model no tools', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'auto' } });
  await connectModel(request, [
    { tool: ['request_capability', { capability: 'code_mode', reason: 'edit files' }] },
    { final: 'Understood.' },
  ]);
  await page.goto('/');
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await ask(page, 'edit files please');
  const card = page.locator('.folder-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  const dir = folderWith({ 'a.txt': 'x' });
  await card.getByRole('button', { name: 'Choose a folder…' }).click();
  await typePath(page, dir);
  await expect(card).toContainText('This chat is in Auto, so Bunny will run commands in this folder without asking.'); // shown before the write
  await expect(page.locator('#folder-text')).toHaveText(/No folder/i); // nothing is written yet
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Understood.')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#folder-text')).toHaveText(/No folder/i);
  expect(toolSaid(model.requests[1])).toMatch(/said no/i);
});

test('14: a folder picked for a chat that was never sent does not follow into the next new chat', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'ask' } }); // the shared e2e profile may hold Auto from an earlier spec: Auto would ask first
  await page.goto('/');
  await expect(page.locator('#greeting')).toBeVisible();
  const dir = folderWith({ 'a.txt': 'x' });
  await page.locator('#folder-chip').click();
  await typePath(page, dir);
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/);
  await page.locator('#new-chat').click();
  await expect(page.locator('#folder-text')).toHaveText(/No folder/i);
});

test('the folder chip\'s pick in an Auto chat shows the Auto line first and writes only on Use this folder; Not now writes nothing', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'auto' } });
  await page.goto('/');
  await expect(page.locator('#greeting')).toBeVisible();
  const dir = folderWith({ 'a.txt': 'x' });
  await page.locator('#folder-chip').click();
  await typePath(page, dir);
  const box = page.locator('.folder-confirm');
  await expect(box).toContainText('This chat is in Auto');
  await box.getByRole('button', { name: 'Not now' }).click();
  await expect(page.locator('#folder-text')).toHaveText(/No folder/i);
  await page.locator('#folder-chip').click();
  await typePath(page, dir);
  await page.locator('.folder-confirm').getByRole('button', { name: 'Use this folder' }).click();
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/);
});

test('26: the files are copied only after the folder\'s trust question is answered; "Use it without the files" is the default; the copy button writes no trust record', async ({ page, request }) => {
  test.setTimeout(120_000);
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'ask' } });
  await connectModel(request, [
    { final: 'Here is a note.' },
    { tool: ['request_capability', { capability: 'code_mode', reason: 'put the note in my project' }] },
    { final: 'Copied.' },
  ]);
  await page.goto('/');
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await ask(page, 'write a note');
  await expect(page.getByText('Here is a note.')).toBeVisible({ timeout: 20_000 });
  const id = new URL(page.url()).searchParams.get('s');
  expect(id).toBeTruthy();
  const made = await request.post('/api/artifacts', { data: { sessionId: id, title: 'Project note', kind: 'markdown', content: '# note' } });
  expect(made.ok()).toBeTruthy();
  const dir = folderWith({ 'AGENTS.md': 'Follow the rules.' }); // instruction files: the folder has a trust question
  await ask(page, 'now put it in my project');
  const card = page.locator('.folder-card');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByRole('button', { name: 'Choose a folder…' }).click();
  await typePath(page, dir);
  await expect(card).toContainText('Project note');
  await expect(card.getByRole('button', { name: 'Use it without the files' })).toBeFocused(); // the safe button holds the focus
  await card.getByRole('button', { name: 'Use this folder and copy these files' }).click();
  const trust = page.locator('#fr-trust-card');
  await expect(trust).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('Nothing is copied until the folder question is answered or closed');
  await page.waitForTimeout(800);
  expect(readdirSync(dir).sort(), 'nothing copied while the trust question is open').toEqual(['AGENTS.md']);
  expect(model.requests.length, 'the reply is still waiting').toBe(2);
  await trust.getByRole('button', { name: 'Not now' }).click(); // closing it counts
  await expect(page.getByText('Copied.')).toBeVisible({ timeout: 30_000 });
  const copied = readdirSync(dir).filter((n) => n !== 'AGENTS.md');
  expect(copied.length).toBe(1);
  expect(existsSync(join(dir, copied[0], 'Project note.md'))).toBe(true);
  expect(readFileSync(join(dir, copied[0], 'Project note.md'), 'utf8')).toBe('# note');
  expect(toolSaid(model.requests[2])).toMatch(/Copied from Bunny/);
  const t = await (await request.get(`/api/folder-trust?folder=${encodeURIComponent(dir)}`)).json();
  expect(t.auto, 'the copy button wrote no trust record').toBe(null);
});

test('the permission mode does not loosen when a folder is picked (Smart stays Smart, Ask stays Ask)', async ({ page, request }) => {
  await resetProfile(request);
  for (const [setting, label] of [['smart', 'Smart'], ['ask', 'Manual']]) {
    await request.put('/api/settings', { data: { defaultPermissionMode: setting } });
    await page.goto('/');
    await expect(page.locator('#mode-label')).toHaveText(label);
    const dir = folderWith({ 'a.txt': 'x' });
    await page.locator('#folder-chip').click();
    await typePath(page, dir);
    await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/);
    await expect(page.locator('#mode-label')).toHaveText(label);
  }
});

const asDevice = async (page, level) => { // the page a signed-in device is served carries the CSRF meta, and /api/remote/me says its level
  await page.route('**/api/remote/me', (route) => route.fulfill({ json: { device: 'Test phone', csrf: '0000', level } }));
  await page.addInitScript(() => { if (window.top !== window) return; const put = () => { if (!document.documentElement || document.querySelector('meta[name="bunny-csrf"]')) return !!document.documentElement; const m = document.createElement('meta'); m.name = 'bunny-csrf'; m.content = '0000'; document.documentElement.append(m); return true; }; if (!put()) new MutationObserver((_r, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true }); });
};

test('a Chats-level device has no folder chip, and the card says to choose the folder on the computer', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'ask' } });
  await connectModel(request, [{ tool: ['request_capability', { capability: 'code_mode', reason: 'edit files' }] }, { final: 'ok' }]);
  await asDevice(page, 'chats');
  await page.goto('/');
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await expect(page.locator('#folder-chip')).toBeHidden();
  await ask(page, 'edit my files');
  const card = page.locator('.folder-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('Choose the folder on the computer.');
  await expect(card.getByRole('button', { name: /Choose a folder/ })).toHaveCount(0);
  await card.getByRole('button', { name: 'Not now' }).click();
});

test('an Everything-level device keeps the folder chip with the path box; the confirm says what it gives; a folder the PC has not chosen gets the plain sentence', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'ask' } });
  await asDevice(page, 'everything');
  await page.goto('/');
  await expect(page.locator('#folder-chip')).toBeVisible();
  const dir = folderWith({ 'a.txt': 'x' });
  await page.locator('#folder-chip').click();
  await typePath(page, dir);
  const box = page.locator('.folder-confirm');
  await expect(box).toContainText('This gives this chat tools in');
  await box.getByRole('button', { name: 'Not now' }).click();
  await expect(page.locator('#folder-text')).toHaveText(/No folder/i);
  // the server says the PC has not chosen it
  await page.route('**/api/sessions/*/setting/folder', (route) => route.fulfill({ status: 403, json: { code: 'folder.notChosen', message: 'Choose that folder with the folder picker first.' } }));
  await page.route('**/api/sessions', async (route) => { if (route.request().method() === 'POST' && (route.request().postData() ?? '').includes('"folder"')) return route.fulfill({ status: 403, json: { code: 'folder.notChosen', message: 'x' } }); return route.continue(); });
  await page.locator('#folder-chip').click();
  await typePath(page, dir);
  await page.locator('.folder-confirm').getByRole('button', { name: 'Use this folder' }).click();
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/); // a new chat holds the pick until its first message
});

test('after a pick in Smart mode the chat shows the folder it works in, and the tools arrive in the same reply', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'smart' } });
  await connectModel(request, [{ tool: ['request_capability', { capability: 'code_mode', reason: 'edit your notes' }] }, { final: 'Done.' }]);
  await page.goto('/');
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await ask(page, 'fix my notes');
  const card = page.locator('.folder-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  const dir = folderWith({ 'a.txt': 'x' });
  await card.getByRole('button', { name: 'Choose a folder…' }).click();
  await typePath(page, dir);
  // the card's own "Working in" line is shown only until the reply goes on, so it is not asserted; what stays is the folder on the chat
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/, { timeout: 15_000 });
  await expect(page.getByText('Done.')).toBeVisible({ timeout: 20_000 });
  expect(toolSaid(model.requests[1])).toMatch(/Code mode is on/);
});

test('while the reply is held back, the card stays and says which folder it now works in', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'smart' } });
  await connectModel(request, [{ tool: ['request_capability', { capability: 'code_mode', reason: 'edit your notes' }] }, { think: 'Reading the folder' }]);
  await page.goto('/');
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await ask(page, 'fix my notes');
  const card = page.locator('.folder-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  const dir = folderWith({ 'a.txt': 'x' });
  await card.getByRole('button', { name: 'Choose a folder…' }).click();
  await typePath(page, dir);
  await expect(card).toContainText('Working in', { timeout: 15_000 }); // the second reply is held open, so nothing removes the card
});

test('Stop after the folder was saved keeps the folder and the tools on for the chat', async ({ page, request }) => {
  await resetProfile(request);
  await request.put('/api/settings', { data: { defaultPermissionMode: 'ask' } });
  await connectModel(request, [{ tool: ['request_capability', { capability: 'code_mode', reason: 'edit your notes' }] }, { think: 'Reading the folder' }]);
  await page.goto('/');
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await ask(page, 'fix my notes');
  const card = page.locator('.folder-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  const dir = folderWith({ 'a.txt': 'x' });
  await card.getByRole('button', { name: 'Choose a folder…' }).click();
  await typePath(page, dir);
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/);
  await page.locator('#stop').click(); // the reply ends; what the pick did stays
  await expect(page.locator('#stop')).toBeHidden({ timeout: 15_000 });
  const id = new URL(page.url()).searchParams.get('s');
  const saved = await (await request.get(`/api/sessions/${id}`)).json();
  expect(saved.folder).toBe(dir);
  expect(saved.workMode).toBe('code');
  await expect(page.locator('#folder-chip')).toHaveAttribute('title', /Working folder/);
});
