import { test, expect } from '@playwright/test';
import { resetProfile } from './helpers.js';

// A primary button that is a link inside a page (.page a sets the link colour) keeps the button's words readable, in light and dark.
const look = (el) => { const s = getComputedStyle(el); return { color: s.color, ground: s.backgroundColor }; };

for (const scheme of ['light', 'dark']) {
  test(`${scheme}: a primary link button's words differ from its background, as a primary button's do`, async ({ page, request }) => {
    await resetProfile(request);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/src/ui/artifacts.html');
    const start = page.getByRole('link', { name: 'Start a chat' });
    await expect(start).toBeVisible();
    // any primary link in any .page, not only this one: compared with a real button beside it
    await page.evaluate(() => { document.querySelector('.page').insertAdjacentHTML('beforeend', '<button class="btn btn-primary" id="probe-button">x</button><a class="btn btn-primary" id="probe-link" href="#">x</a>'); });
    const button = await page.locator('#probe-button').evaluate(look);
    expect(button.color).not.toBe(button.ground);
    for (const link of [start, page.locator('#probe-link')]) expect(await link.evaluate(look)).toEqual(button);
  });
}
