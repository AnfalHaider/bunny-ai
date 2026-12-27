// Open one Workbench tab the way a person does: the Workbench button (in the ⋯ menu on the narrowest phones), then the tab.
export async function bench(page, view) {
  const tab = page.locator(`#wb-tabs [data-view="${view}"]`);
  if (!(await tab.isVisible())) {
    const button = page.locator('#rail-toggle');
    if (await button.isVisible()) await button.click();
    else {
      await page.locator('#more-button').click();
      await page.locator('#more-menu').getByRole('menuitem', { name: 'Workbench' }).click();
    }
  }
  await tab.click();
}
