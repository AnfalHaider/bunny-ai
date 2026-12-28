import { test, expect } from '@playwright/test';
import { resetProfile, connectAnthropic } from './helpers.js';

// Every way into the Projects and Artifacts pages opens the page on screen, in front of the drawer and the Workbench, and closing it returns to the chat.
// (Before 0.1.24 "All projects" and "All artifacts" loaded the frame but left the page's backdrop hidden.)

const SIZES = [['1400', 1400, 900], ['360', 360, 780]];

/** The page is really in front: the backdrop is shown and what sits at the middle of the screen and near both sides belongs to it, not to a drawer or a pane under it. */
async function expectPageInFront(page, file) {
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await expect(page.locator('#settings-frame')).toBeVisible();
  await expect(page.locator('#settings-frame')).toHaveAttribute('src', new RegExp(`${file}\\.html`));
  const covered = await page.evaluate(() => [[innerWidth / 2, innerHeight / 2], [12, innerHeight / 2], [innerWidth - 12, innerHeight / 2]].map(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('#settings-backdrop'))));
  expect(covered, 'what is on screen at the middle and both sides is the page').toEqual([true, true, true]);
}

for (const [name, width, height] of SIZES) {
  const phone = width < 640;
  test.describe(`${name}`, () => {
    test.beforeEach(async ({ page, request }) => {
      await resetProfile(request);
      await page.setViewportSize({ width, height });
    });

    const ways = [
      ['the sidebar row', async (page) => { if (phone) await page.locator('#sidebar-toggle').click(); await page.locator('#nav-projects').click(); }],
      ['Search everything', async (page) => { await page.keyboard.press('Control+k'); await page.locator('#palette-input').fill('Projects'); await page.locator('.palette-item', { hasText: 'Open the Projects page' }).first().click(); }],
      ...(phone ? [['the phone bar (More, Projects)', async (page) => { await page.locator('#phone-places [data-place="more"]').click(); await page.locator('#places-menu .menu-item', { hasText: 'Projects' }).click(); }]] : []),
    ];
    for (const [way, go] of ways) {
      test(`Projects opens its page in front from ${way}; a project opens and starts a chat from it; closing returns to the chat`, async ({ page, request }) => {
        await connectAnthropic(page);
        await request.post('/api/projects', { data: { name: 'Orchard' } });
        await page.goto('/');
        await go(page);
        await expectPageInFront(page, 'projects');
        const pg = page.frameLocator('#settings-frame');
        await expect(pg.getByRole('heading', { name: 'Projects' })).toBeVisible();
        await pg.getByRole('button', { name: 'Open Orchard' }).click();
        await expect(pg.locator('#project-chat')).toBeVisible();
        await page.locator('#settings-close').click();
        await expect(page.locator('#settings-backdrop')).toBeHidden();
        await expect(page.locator('#input')).toBeVisible();
        // and again: the page's own button starts a chat saved in the project and returns to the chat
        await go(page);
        await expectPageInFront(page, 'projects');
        await pg.getByRole('button', { name: 'Open Orchard' }).click();
        await pg.locator('#project-chat').click();
        await expect(page.locator('#settings-backdrop')).toBeHidden();
        await expect(page.locator('#empty-text')).toContainText('saved in Orchard');
        // the next plain new chat is in no project
        if (phone) await page.locator('#phone-places [data-place="new"]').click(); else await page.locator('#new-chat').click();
        await expect(page.locator('#empty-text')).not.toContainText('saved in');
      });
    }

    test('Artifacts opens its page in front from the sidebar row (the phone bar on a phone), and an artifact opens from it', async ({ page, request }) => {
      expect((await request.post('/api/artifacts', { data: { title: 'Delivery note', kind: 'markdown', content: 'Leave parcels at the side door.' } })).ok()).toBe(true);
      await page.goto('/');
      const open = async () => { if (phone) await page.locator('#phone-places [data-place="artifacts"]').click(); else await page.locator('#artifacts-toggle').click(); };
      await open();
      await expectPageInFront(page, 'artifacts');
      const pg = page.frameLocator('#settings-frame');
      await expect(pg.locator('.art-card b')).toHaveText(['Delivery note']);
      await page.locator('#settings-close').click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
      await expect(page.locator('#input')).toBeVisible();
      await open();
      await expectPageInFront(page, 'artifacts');
      await pg.locator('.art-card').first().click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
      await expect(page.locator('#artifact-view')).toBeVisible();
    });

    test('the Workbench\'s Artifacts tab keeps the side panel, and "All artifacts" there opens the page in front', async ({ page, request }) => {
      expect((await request.post('/api/artifacts', { data: { title: 'Delivery note', kind: 'markdown', content: 'Leave parcels at the side door.' } })).ok()).toBe(true);
      await page.goto('/');
      if (phone) { await page.locator('#more-button').click(); await page.getByRole('menuitem', { name: 'Workbench' }).click(); } else await page.locator('#rail-toggle').click();
      await page.locator('.wb-tab[data-view="artifacts"]').click();
      await expect(page.locator('#artifacts')).toBeVisible();
      await page.locator('#open-artifacts-page').click();
      await expectPageInFront(page, 'artifacts');
      await page.locator('#settings-close').click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
      await expect(page.locator('#input')).toBeVisible();
    });
  });
}
