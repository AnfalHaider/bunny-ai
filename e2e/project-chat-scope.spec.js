import { test, expect } from '@playwright/test';
import { resetProfile, connectAnthropic, pickFirstModel } from './helpers.js';

// A chat started from a project's page belongs to that project. A plain New chat afterwards does not: not right after, not after a reload, and not on a phone.
// (The sidebar's project filter, which used to carry "the project of the next chat", is gone: nothing hidden decides which project a chat is saved in.)

for (const [name, width, height] of [['1400', 1400, 900], ['360', 360, 780]]) {
  test(`${name}: a chat from a project's page is saved in it; a plain new chat after that is not, also after a reload`, async ({ page, request }) => {
    await resetProfile(request);
    await page.setViewportSize({ width, height });
    await connectAnthropic(page);
    const project = await (await request.post('/api/projects', { data: { name: 'Orchard' } })).json();
    const phone = width < 640;
    const projectsPage = async () => {
      if (phone) await page.locator('#sidebar-toggle').click();
      await page.locator('#nav-projects').click();
      const pg = page.frameLocator('#settings-frame');
      await pg.getByRole('button', { name: 'Open Orchard' }).click();
      await pg.locator('#project-chat').click();
      await expect(page.locator('#settings-backdrop')).toBeHidden();
    };
    const plainNew = async () => { if (phone) await page.locator('#sidebar-toggle').click(); await page.locator('#new-chat').click(); };
    const send = async (text) => {
      await pickFirstModel(page);
      await page.locator('#input').fill(text);
      await page.locator('#send').click();
      await expect(page.locator('.msg.user .body').last()).toHaveText(text);
      await expect(page).toHaveURL(/[?&]s=/); // the chat has its address once the session exists: Stop is hidden before that too, so it is not the signal
      await expect(page.locator('#stop')).toBeHidden({ timeout: 20_000 });
      return new URL(page.url()).searchParams.get('s');
    };
    const projectOf = async (id) => (await (await request.get(`/api/sessions/${id}`)).json()).projectId ?? null;

    await page.goto('/');
    await projectsPage();
    await expect(page.locator('#empty-text')).toContainText('saved in Orchard');
    const first = await send('from the project page');
    expect(await projectOf(first)).toBe(project.id);

    await plainNew();
    const second = await send('a plain new chat');
    expect(await projectOf(second)).toBeNull();

    await page.reload();
    await expect(page.locator('#input')).toBeVisible();
    await plainNew();
    const third = await send('a plain new chat after a reload');
    expect(await projectOf(third)).toBeNull();

    // a project chat that was started but not sent is not carried into the next new chat either
    await projectsPage();
    await plainNew();
    const fourth = await send('plain again');
    expect(await projectOf(fourth)).toBeNull();
  });
}
