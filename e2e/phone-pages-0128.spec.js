// 0.1.28: the approved phone pages (open project, Schedules, empty Artifacts and Projects). The PC layout stays as it was.
import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

const PHONE = { width: 390, height: 844 };
const PC = { width: 1280, height: 800 };
const box = (locator) => locator.boundingBox();

const makeProject = (request) => request.post('/api/projects', { data: { name: 'Invented bakery', instructions: 'Answer in short sentences.' } });
const openProject = async (page) => {
  await page.goto('/src/ui/projects.html');
  await page.getByRole('button', { name: 'Open Invented bakery' }).click();
};

test('phone: an open project has one top row, All projects and Settings, and its fields are named', async ({ page, request }) => {
  await resetProfile(request);
  await makeProject(request);
  await page.setViewportSize(PHONE);
  await openProject(page);
  const all = page.getByRole('button', { name: '← All projects' });
  const settings = page.getByRole('link', { name: 'Settings' });
  await expect(page.getByRole('link', { name: /Back to chat/ })).toBeHidden();
  const [a, s] = [await box(all), await box(settings)];
  expect(a.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(a.y - s.y), 'one row').toBeLessThanOrEqual(1);
  expect(s.x + s.width, 'Settings at the right edge').toBeGreaterThan(PHONE.width - 40);
  const form = page.locator('#project-form-host .project-form');
  await expect(form.getByText('Project name', { exact: true })).toBeVisible();
  await expect(form.getByText('Standing instructions (optional)', { exact: true })).toBeVisible();
  await all.click();
  await expect(page.getByRole('link', { name: /Back to chat/ }), 'the list keeps its own top row').toBeVisible();
});

test('phone: Save and Cancel show only after a change, above the bar, and cover no field at the end of the page', async ({ page, request }) => {
  await resetProfile(request);
  await makeProject(request);
  await page.setViewportSize(PHONE);
  await openProject(page);
  const form = page.locator('#project-form-host .project-form');
  const save = form.getByRole('button', { name: 'Save' });
  const cancel = form.getByRole('button', { name: 'Cancel' });
  const remove = form.getByRole('button', { name: 'Delete project' });
  await expect(save).toBeHidden();
  await expect(cancel).toBeHidden();
  await expect(remove).toBeVisible();
  const words = form.getByLabel('Project instructions');
  await words.fill('Answer in short sentences. Mention the opening hours.');
  await expect(save).toBeVisible();
  await expect(cancel).toBeVisible();
  const barTop = await page.locator('#phone-places').evaluate((el) => el.getBoundingClientRect().top);
  const held = await box(save);
  expect(held.height).toBeGreaterThanOrEqual(44);
  await expect(form.locator('.pm-savebar'), 'the save bar has its top line').toHaveCSS('border-top-width', '1px');
  expect(held.y + held.height, 'above the phone bar').toBeLessThanOrEqual(barTop + 1);
  await words.fill('Answer in short sentences.');
  await expect(save, 'back to what was saved').toBeHidden();
  await form.getByLabel('Project name').fill('Invented bakery two');
  await remove.scrollIntoViewIfNeeded();
  expect((await box(remove)).y, 'Delete is at the end, under Save').toBeGreaterThan((await box(save)).y);
  await save.click();
  await expect(page.locator('#projects-said')).toHaveText('Project saved');
  await expect(save).toBeHidden();
});

test('PC: the project page is as it was, with Save always there and no extra labels', async ({ page, request }) => {
  await resetProfile(request);
  await makeProject(request);
  await page.setViewportSize(PC);
  await openProject(page);
  const form = page.locator('#project-form-host .project-form');
  await expect(form.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(form.getByText('Project name', { exact: true })).toBeHidden();
  await expect(page.locator('.prj-bar #all-projects')).toBeVisible();
});

test('phone: a schedule has Run now, a switch that says On or Off, and its menu, each 44 px high', async ({ page, request }) => {
  await resetProfile(request);
  await request.post('/api/schedules', { data: { name: 'Invented morning note', prompt: 'Summarise the notes.', everyMinutes: 60 } });
  await page.setViewportSize(PHONE);
  await page.goto('/src/ui/automation.html');
  const row = page.locator('#schedule-list .tr-row');
  const parts = [row.getByRole('button', { name: 'Run Invented morning note now' }), row.locator('label.switch'), row.locator('.tr-mn')];
  const boxes = [];
  for (const part of parts) boxes.push(await box(part));
  for (const b of boxes) expect(b.height).toBeGreaterThanOrEqual(44);
  expect(boxes[2].width).toBeGreaterThanOrEqual(44);
  expect(boxes[0].width, 'Run now takes the room').toBeGreaterThan(120);
  await expect(row.locator('label.switch span')).toBeVisible();
  await expect(row.locator('label.switch span')).toHaveText('On');
  await row.locator('label.switch input').click();
  await expect(row.locator('label.switch span')).toHaveText('Off');
});

test('phone: Start a chat on empty Artifacts shows its words on the button, light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto('/src/ui/artifacts.html');
    const link = page.locator('#art-start');
    await expect(link).toBeVisible();
    const paint = await link.evaluate((n) => ({ words: getComputedStyle(n).color, behind: getComputedStyle(n).backgroundColor }));
    expect(paint.words, colorScheme).not.toBe(paint.behind);
  }
});

test('phone: empty Artifacts offers Start a chat, and empty Projects says where to make one', async ({ page, request }) => {
  await resetProfile(request);
  await page.setViewportSize(PHONE);
  await page.goto('/src/ui/artifacts.html');
  const start = page.getByRole('link', { name: 'Start a chat' });
  await expect(start).toBeVisible();
  expect((await box(start)).height).toBeGreaterThanOrEqual(44);
  await start.click();
  await expect(page).toHaveURL(/index\.html$/);
  await page.goto('/src/ui/projects.html');
  await expect(page.locator('#project-list')).toHaveText('No projects yet. Make your first with “New project” above.');
  await page.setViewportSize(PC);
  await page.goto('/src/ui/artifacts.html');
  await expect(page.locator('#art-said')).toContainText('Nothing saved yet.');
  await expect(start).toBeHidden();
});
