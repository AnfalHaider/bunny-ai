import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// "All projects" (in the sidebar's project block) and "All artifacts" (in the Workbench's artifact list) must open their page on screen, in front of the drawer and the
// Workbench, and closing the page returns to the chat. They once loaded the frame but left the page's backdrop hidden: nothing happened on screen.

const SIZES = [['1400', 1400, 900], ['360', 360, 780]];

/** The page is really in front: the backdrop is shown and what sits at the middle of the screen and near the left edge belongs to it, not to a drawer or a pane under it. */
async function expectPageInFront(page, file) {
  const backdrop = page.locator('#settings-backdrop');
  await expect(backdrop).toBeVisible();
  await expect(page.locator('#settings-frame')).toBeVisible();
  await expect(page.locator('#settings-frame')).toHaveAttribute('src', new RegExp(`${file}\\.html`));
  const covered = await page.evaluate(() => [[innerWidth / 2, innerHeight / 2], [12, innerHeight / 2], [innerWidth - 12, innerHeight / 2]].map(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('#settings-backdrop'))));
  expect(covered, 'what is on screen at the middle and both sides is the page').toEqual([true, true, true]);
}

for (const [name, width, height] of SIZES) {
  test.describe(`${name}`, () => {
    test.beforeEach(async ({ page, request }) => {
      await resetProfile(request);
      await page.setViewportSize({ width, height });
    });

    test('All projects opens the Projects page in front, a project opens from it, and closing returns to the chat', async ({ page, request }) => {
      const project = await (await request.post('/api/projects', { data: { name: 'Orchard' } })).json();
      await page.goto('/');
      if (width < 640) await page.locator('#sidebar-toggle').click();
      await page.locator('#nav-projects').click();
      await page.locator('#open-projects-page').click();
      await expectPageInFront(page, 'projects');
      const frame = page.frameLocator('#settings-frame');
      await expect(frame.getByRole('heading', { name: 'Projects' })).toBeVisible();
      await frame.getByRole('button', { name: 'Open Orchard' }).click();
      await expect(frame.locator('#project-chat')).toBeVisible();
      // closing returns to the chat, with the chat's own controls reachable
      await page.locator('#settings-close').click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
      await expect(page.locator('#input')).toBeVisible();
      // and the page's own button starts a chat in the project and returns too
      if (width < 640) await page.locator('#sidebar-toggle').click();
      if (!(await page.locator('#open-projects-page').isVisible())) await page.locator('#nav-projects').click();
      await page.locator('#open-projects-page').click();
      await expectPageInFront(page, 'projects');
      await frame.getByRole('button', { name: 'Open Orchard' }).click();
      await frame.locator('#project-chat').click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
      expect(project.id).toBeTruthy();
    });

    test('All artifacts opens the Artifacts page in front, an artifact opens from it, and closing returns to the chat', async ({ page, request }) => {
      expect((await request.post('/api/artifacts', { data: { title: 'Delivery note', kind: 'markdown', content: 'Leave parcels at the side door.' } })).ok()).toBe(true);
      await page.goto('/');
      if (width < 640) await page.locator('#phone-places [data-place="artifacts"]').click();
      else await page.locator('#artifacts-toggle').click();
      await page.locator('#open-artifacts-page').click();
      await expectPageInFront(page, 'artifacts');
      const frame = page.frameLocator('#settings-frame');
      await expect(frame.locator('.art-card b')).toHaveText(['Delivery note']);
      await page.locator('#settings-close').click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
      await expect(page.locator('#input')).toBeVisible();
      // an artifact named on the page opens in the app and the page goes
      if (width < 640) await page.locator('#phone-places [data-place="artifacts"]').click();
      else if (await page.locator('#open-artifacts-page').count() === 0 || !(await page.locator('#open-artifacts-page').isVisible())) await page.locator('#artifacts-toggle').click();
      await page.locator('#open-artifacts-page').click();
      await expectPageInFront(page, 'artifacts');
      await frame.locator('.art-card').first().click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
      await expect(page.locator('#artifact-view, #artifacts.is-viewing').first()).toBeVisible();
    });
  });
}
