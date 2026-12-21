import { expect, test } from '@playwright/test';

// ENGINES-OUT (0.1.19): the group "Left over from Claude Code and Codex" in Settings > Usage and data, built to Design's drawing. The leftovers and the delete are answered by the page's own
// request routes (an invented 770 MB); the real delete is covered by test/engine-leftovers.test.js on an invented profile.
const FOUND = { leftovers: { programs: [{ id: 'claude-code', name: 'Claude Code', bytes: 380e6 }, { id: 'codex', name: 'Codex', bytes: 390e6 }], signIn: true, programBytes: 770e6, bytes: 770e6, any: true } };
const NONE = { leftovers: { programs: [], signIn: false, programBytes: 0, bytes: 0, any: false } };

async function open(page, found, cleanup) {
  await page.route('**/api/engines', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: found }) : r.continue()));
  if (cleanup) await page.route('**/api/engines/cleanup', cleanup);
  await page.goto('/src/ui/settings.html?embed=1&section=usage');
}

for (const [name, size] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1100, height: 760 }]]) {
  test(`the group says what is left, asks first, and signs out before deleting (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    let asked = null;
    await open(page, FOUND, (r) => { asked = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }); });
    await expect(page.locator('#left-head')).toHaveText('Left over from Claude Code and Codex');
    await expect(page.locator('#left-card')).toContainText('Claude Code and Codex were removed from Bunny');
    await expect(page.locator('#left-card')).toContainText('Their downloaded programs (770 MB) and your Claude sign-in are still on this PC');
    await page.locator('#left-delete').click();
    const card = page.locator('.confirm-modal');
    await expect(card).toContainText('Delete Claude Code and Codex from this PC?');
    await expect(card).toContainText('Bunny signs out first, then deletes.');
    await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape'); // Esc is Cancel: nothing was sent
    await expect(card).toHaveCount(0);
    expect(asked).toBeNull();
    await page.locator('#left-delete').click();
    await card.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('#left-card')).toContainText('This section will not show again.');
    expect(asked).toEqual({ confirm: true });
  });
}

test('a failed sign-out deletes nothing and offers Try again and Delete anyway', async ({ page }) => {
  const bodies = [];
  await open(page, FOUND, (r) => { bodies.push(r.request().postDataJSON()); return bodies.length === 1 ? r.fulfill({ status: 409, json: { code: 'engine.signoutFailed', message: "Couldn't sign out of Claude Code, so nothing was deleted." } }) : r.fulfill({ json: { ok: true } }); });
  await page.locator('#left-delete').click();
  await page.locator('.confirm-modal').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#left-card')).toContainText("Couldn't sign out of Claude Code, so nothing was deleted");
  await expect(page.locator('#left-card')).toContainText("Bunny couldn't confirm that Claude Code ended the sign-in");
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete anyway' }).click();
  await expect(page.locator('#left-card')).toContainText('This section will not show again.');
  expect(bodies).toEqual([{ confirm: true }, { confirm: true, anyway: true }]);
});

test('nothing left over: the group is not on the page', async ({ page }) => {
  await open(page, NONE);
  await page.waitForSelector('#storage');
  await expect(page.locator('#left-head')).toBeHidden();
  await expect(page.locator('#left-card')).toBeHidden();
});

test('the nav row has no Engines entry, and the dot follows the leftovers', async ({ page }) => {
  await page.route('**/api/engines', (r) => r.fulfill({ json: FOUND }));
  await page.goto('/');
  await expect(page.locator('#usage-dot')).toBeAttached();
  await expect(page.locator('#settings-nav-list [data-section="engines"]')).toHaveCount(0);
  await expect(page.locator('#engine-chip')).toHaveCount(0);
});

test('only small files left: says so, no sign-in claimed, "Delete these files", no sign-out line', async ({ page }) => {
  let asked = null;
  await open(page, { leftovers: { programs: [], signIn: false, programBytes: 0, bytes: 4000, small: true, any: true } }, (r) => { asked = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }); });
  await expect(page.locator('#left-card')).toContainText('Small files left by Claude Code and Codex (4 KB) are still on this PC');
  await expect(page.locator('#left-card')).not.toContainText('sign-in');
  await page.getByRole('button', { name: 'Delete these files' }).click();
  await expect(page.locator('.confirm-modal')).not.toContainText('signs you out');
  await page.locator('.confirm-modal').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#left-card')).toContainText('This section will not show again.');
  expect(asked).toEqual({ confirm: true });
});

test('the delete confirm is the one app dialog: Cancel (left, focused) and a filled red Delete; the done line has no leading "Deleted. "', async ({ page }) => {
  await open(page, FOUND, (r) => r.fulfill({ json: { ok: true } }));
  await page.locator('#left-delete').click();
  const card = page.locator('.confirm-modal');
  await expect(card).toBeVisible();
  const del = card.getByRole('button', { name: 'Delete', exact: true });
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(del).toHaveClass(/confirm-danger/);
  const look = await page.evaluate(() => {
    const c = document.querySelector('.confirm-modal .confirm-cancel').getBoundingClientRect();
    const d = document.querySelector('.confirm-modal .confirm-danger');
    const m = document.querySelector('.confirm-modal').getBoundingClientRect();
    return { cancelLeftOfDelete: c.right <= d.getBoundingClientRect().left, bg: getComputedStyle(d).backgroundColor, inset: c.left - m.left };
  });
  expect(look.cancelLeftOfDelete).toBe(true);
  expect(look.bg).not.toBe('rgba(0, 0, 0, 0)');
  expect(look.inset).toBeGreaterThan(8);
  await del.click();
  await expect(page.locator('#left-card')).toContainText('were removed from this PC. This section will not show again.');
  await expect(page.locator('#left-card')).not.toContainText('Deleted. ');
});

test('the small-files done line has no leading "Deleted. " either', async ({ page }) => {
  await open(page, { leftovers: { programs: [], signIn: false, programBytes: 0, bytes: 4000, small: true, any: true } }, (r) => r.fulfill({ json: { ok: true } }));
  await page.getByRole('button', { name: 'Delete these files' }).click();
  await page.locator('.confirm-modal').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('#left-card')).toContainText('The small files (4 KB) were removed from this PC.');
  await expect(page.locator('#left-card')).not.toContainText('Deleted. ');
});
