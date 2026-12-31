import { test, expect } from '@playwright/test';
import { bench } from './bench.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetProfile } from './helpers.js';
import { heldProvider } from './pictures/held-provider.mjs';

// F3 in the real window: the Changes tab has Commit when the folder is a git repository; the dialog lists the files Bunny changed, asks for a message,
// commits only the ticked files and says nothing was pushed. Invented repository, invented identity.
let model;
test.afterEach(async () => { await model?.close().catch(() => {}); model = null; });

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

test('Commit in the Changes tab commits the ticked file and nothing is pushed', async ({ page, request }) => {
  await resetProfile(request);
  const dir = mkdtempSync(join(tmpdir(), 'bunny-f3-e2e-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Pat');
  git(dir, 'config', 'user.email', 'pat@example.test');
  writeFileSync(join(dir, 'keep.txt'), 'one\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first');
  model = await heldProvider([{ tool: ['write_file', { path: 'note.txt', content: 'hello\n' }] }, { final: 'Written.' }]);
  await request.post('/api/providers/custom', { data: { name: 'F3 model', baseUrl: model.url } });
  const made = await (await request.post('/api/sessions', { data: { title: 'commit chat', folder: dir, permissionMode: 'accept' } })).json();
  await page.goto(`/?s=${made.id}`);
  await page.waitForFunction(() => document.documentElement.dataset.started === '1'); // the page's start is through: a send before it finds no model
  await page.locator('#input').fill('write a note');
  await page.locator('#send').click();
  await expect(page.getByText('Written.')).toBeVisible({ timeout: 30_000 });
  await bench(page, 'diff');
  await page.locator('#commit-open').click();
  const dialog = page.getByRole('dialog', { name: 'Commit changes' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Nothing is pushed.');
  await expect(dialog.locator('.commit-row', { hasText: 'note.txt' })).toBeVisible();
  await dialog.getByLabel('Commit message').fill('Add the note');
  await dialog.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect(dialog).toContainText('Nothing was pushed.');
  expect(git(dir, 'log', '--format=%s', '-1')).toBe('Add the note');
  expect(git(dir, 'show', '--name-only', '--format=', 'HEAD')).toBe('note.txt');
});
