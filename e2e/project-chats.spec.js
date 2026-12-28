import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// The project page shows the project's chats, as drawn: newest first, five until asked for all, and a click opens the chat.
let project;
const chats = [];
test.beforeEach(async ({ request }) => {
  await resetProfile(request);
  project = await (await request.post('/api/projects', { data: { name: 'Orchard' } })).json();
  chats.length = 0;
  for (let i = 1; i <= 7; i += 1) {
    const chat = await (await request.post('/api/sessions', { data: { projectId: project.id } })).json();
    await request.patch(`/api/sessions/${chat.id}`, { data: { title: `Orchard chat ${i}`, projectId: project.id } });
    chats.push(chat);
  }
  await request.patch(`/api/sessions/${chats[6].id}`, { data: { archived: true } });
});

const frame = (page) => page.frameLocator('#settings-frame');
async function openProject(page) {
  await page.goto('/src/ui/index.html');
  await expect(page.locator('#input')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('All projects');
  await page.keyboard.press('Enter');
  await frame(page).getByRole('button', { name: 'Open Orchard' }).click();
}

for (const [width, height] of [[1400, 900], [360, 740]]) {
  test(`${width} px: the project page lists its chats and opens one`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openProject(page);
    const rows = frame(page).locator('#project-chats button');
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText('Orchard chat 6'); // newest first; the archived one is not listed
    await frame(page).locator('#chats-more').click();
    await expect(rows).toHaveCount(6);
    await rows.filter({ hasText: 'Orchard chat 2' }).click();
    await expect(page.locator('#settings-backdrop')).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`s=${chats[1].id}`));
    await expect(page.locator('#input')).toBeVisible();
  });
}

test('opened by its own address, a click still leads to the chat', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/src/ui/projects.html');
  await page.getByRole('button', { name: 'Open Orchard' }).click();
  await page.locator('#project-chats button').filter({ hasText: 'Orchard chat 3' }).click();
  await expect(page).toHaveURL(new RegExp(`index\\.html\\?s=${chats[2].id}`));
});

test('a project with no chats says so', async ({ page, request }) => {
  await request.post('/api/projects', { data: { name: 'Empty one' } });
  await page.goto('/src/ui/projects.html');
  await page.getByRole('button', { name: 'Open Empty one' }).click();
  await expect(page.locator('#chats-none')).toBeVisible();
});
