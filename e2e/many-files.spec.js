import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// A message holds 8 files: the ones past that are named when they are picked, not dropped in silence. Invented profile.
const files = (from, count) => Array.from({ length: count }, (_, i) => ({ name: `note-${from + i}.txt`, mimeType: 'text/plain', buffer: Buffer.from('x') }));

test('files past the eighth are named at once, in one pick or over two', async ({ page, request }) => {
  await resetProfile(request);
  await page.goto('/');
  await page.locator('#file-input').setInputFiles(files(1, 5));
  await expect(page.locator('#pending-files')).toContainText('note-5.txt');
  await page.locator('#file-input').setInputFiles(files(6, 5));
  await expect(page.locator('#error')).toContainText('note-9.txt, note-10.txt');
  await expect(page.locator('#pending-files')).toContainText('note-8.txt');
  await expect(page.locator('#pending-files')).not.toContainText('note-9.txt');
});
