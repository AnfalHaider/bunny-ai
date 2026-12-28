import { test, expect } from '@playwright/test';
import { resetProfile, connectAndChat } from './helpers.js';

// UX-AUDIT 0.1.19, items 1, 2 and 9 (Design's drawings, docs/design/review-audit-0119/index.html): the one confirm dialog, Settings over the chat, the first-run card.
// Invented profile only (resetProfile + the fake upstream the e2e server runs with).

test.beforeEach(async ({ request }) => { await resetProfile(request); await request.put('/api/settings', { data: { firstRunDone: false } }); }); // after resetProfile (which starts a test past the first-run card): this file is about that card

const chooseProgram = async (where) => {
  await where.locator('#cz-add').click();
  await where.locator('#cz-add-menu [data-add="connector"]').click();
  await where.locator('#cz-where-local').check();
};
const programForm = async (page) => { await page.goto('/src/ui/customize.html'); await chooseProgram(page); };

test('1: Delete project asks in the app\'s own dialog: Cancel (left, focused) and a red "Delete project"; Cancel keeps it', async ({ page, request }) => {
  page.on('dialog', () => { throw new Error('a system confirm box was used'); });
  const created = await (await request.post('/api/projects', { data: { name: 'Carrot shop' } })).json();
  await page.goto('/');
  await page.locator('#nav-projects').click(); // the Projects row opens the page; the project's form is on it
  const pg = page.frameLocator('#settings-frame');
  await pg.getByRole('button', { name: 'Open Carrot shop' }).click();
  const form = pg.locator('#project-form-host .project-form');
  await form.getByRole('button', { name: 'Delete project' }).click();
  const dlg = pg.locator('.confirm-modal');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Delete the project “Carrot shop”?');
  await expect(dlg.getByRole('button', { name: 'Cancel' })).toBeFocused();
  const [cancelBox, goBox] = await Promise.all([dlg.getByRole('button', { name: 'Cancel' }).boundingBox(), dlg.locator('.confirm-go').boundingBox()]);
  expect(cancelBox.x, 'Cancel is on the left').toBeLessThan(goBox.x);
  expect(await dlg.locator('.confirm-go').evaluate((b) => getComputedStyle(b).backgroundColor), 'the destructive button is solid').not.toBe('rgba(0, 0, 0, 0)');
  await page.keyboard.press('Escape'); // Esc is Cancel
  await expect(dlg).toHaveCount(0);
  expect((await (await request.get('/api/projects')).json()).some((p) => p.id === created.id)).toBe(true); // Cancel kept it
  await form.getByRole('button', { name: 'Delete project' }).click();
  await pg.locator('.confirm-modal .confirm-go').click();
  await expect(pg.getByRole('button', { name: 'Open Carrot shop' })).toHaveCount(0);
  expect((await (await request.get('/api/projects')).json()).some((p) => p.id === created.id)).toBe(false);
});

test('1: Delete artifact names the action on the button', async ({ page }) => {
  await connectAndChat(page, 'make me something');
  await page.locator('.msg.assistant .msg-actions button[data-act="more"]').last().click(); await page.getByRole('menuitem', { name: 'Save as artifact' }).click();
  await expect(page.locator('#artifact-view')).toBeVisible();
  await page.locator('#artifact-view').getByRole('button', { name: 'Artifact menu' }).click(); // Delete moved into the artifact's one menu
  await page.locator('#artifact-view').getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.locator('.confirm-modal .confirm-go')).toHaveText('Delete artifact');
  await page.locator('.confirm-modal .confirm-go').click();
  await expect(page.locator('#artifact-count')).toHaveText('0');
});

test('1: the connector dialog shows the program in a code block, and Cancel adds nothing', async ({ page, request }) => {
  await programForm(page);
  await page.locator('#mcp-local-name').fill('Notes');
  await page.locator('#mcp-local-command').fill('npx -y @example/notes-server --root C:\\Users\\Sam\\notes');
  await page.locator('#cz-connector-form button[type="submit"]').click();
  const dlg = page.locator('.confirm-modal');
  await expect(dlg).toContainText('This connector runs a program on your computer:');
  await expect(dlg.locator('pre.confirm-code')).toHaveText('npx -y @example/notes-server --root C:\\Users\\Sam\\notes');
  await expect(dlg.locator('.confirm-go')).toHaveText('Add connector');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toHaveCount(0);
  const list = await (await request.get('/api/mcp')).json();
  expect(JSON.stringify(list)).not.toContain('Notes');
});

test('2: "No models available" and Add a provider open Settings → Providers over the chat, and the draft stays', async ({ page }) => {
  await page.request.put('/api/settings', { data: { firstRunDone: true } }); // not a first run: the box is on, and the chip and button are the old doors
  await page.goto('/');
  await page.locator('#input').fill('a draft that must survive');
  await page.locator('#picker-button, #model-button, .picker-btn').first().click({ trial: true }).catch(() => {});
  const chip = page.locator('text=No models available').first();
  if (await chip.count()) await chip.click(); else await page.locator('.first-run button', { hasText: 'Add a key' }).click();
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await expect(page).toHaveURL(/index\.html$/); // the chat page was not replaced
  await expect.poll(() => page.locator('#settings-frame').getAttribute('src')).toContain('providers.html');
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings-backdrop')).toBeHidden();
  await expect(page.locator('#input')).toHaveValue('a draft that must survive');
});

test('9: the first run shows the card with three steps, the box is off until a model is connected, and Hide this removes it for good', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#first-run');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Your chats stay on this PC.');
  await expect(page.locator('#empty')).toContainText('I run on your PC.'); // R8: the drawing's sentence sits under the greeting
  await expect(card.locator('.fr-step')).toHaveCount(3);
  await expect(card.getByRole('button', { name: 'Use a model on this PC' })).toBeVisible();
  await expect(page.locator('#input')).toBeDisabled();
  await expect(page.locator('#input')).toHaveAttribute('placeholder', 'Connect a model to start…');
  await expect(page.locator('#greeting')).toContainText('I’m Bunny'); // R8: the drawing's greeting
  await card.getByRole('button', { name: 'Hide this' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#first-run')).toHaveCount(0);
  const settings = await (await page.request.get('/api/settings')).json();
  expect(settings.firstRunDone).toBe(true);
});

test('9: after a model is connected in Settings the card moves to its next step, a prompt chip fills the box, and the first send ends the card', async ({ page }) => {
  await page.goto('/');
  await page.locator('#first-run').getByRole('button', { name: 'Add a key' }).click();
  const frame = page.frameLocator('#settings-frame');
  await frame.locator('#available .row').first().waitFor();
  await frame.getByRole('button', { name: 'Connect Anthropic' }).click();
  await frame.locator('#f-anthropic-apiKey').fill('sk-test-000000000000');
  await frame.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(frame.locator('#connected')).toContainText('Anthropic');
  await page.locator('#settings-close').click();
  await expect(page.locator('#settings-backdrop')).toBeHidden();
  const card = page.locator('#first-run');
  await expect(card).toContainText('Connected');
  await expect(page.locator('#input')).toBeEnabled();
  await card.locator('.fr-prompt').first().click();
  await expect(page.locator('#input')).toHaveValue('Explain what this folder is for');
  await page.locator('#send').click();
  await expect(page.locator('#first-run')).toHaveCount(0);
  await expect(page.locator('.msg.user .body').last()).toHaveText('Explain what this folder is for');
});

test('5: Esc pressed while focus is inside the Settings frame closes Settings (the key is forwarded from the frame); a dialog inside the frame takes the Esc first', async ({ page }) => {
  await page.request.put('/api/settings', { data: { firstRunDone: true } });
  await page.goto('/src/ui/index.html');
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  const frame = page.frameLocator('#settings-frame');
  await frame.locator('body').click();
  await frame.locator('input, select, button, textarea').first().focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settings-backdrop')).toBeHidden();
  // a confirm inside the frame: Esc cancels the confirm, and Settings stays
  await expect(page.locator('#input')).toBeFocused(); // the first close has finished and given focus back
  await page.keyboard.press('Control+,');
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await page.evaluate(() => document.querySelector('#nav-tools').click()); // Tools is a sidebar page since R6
  const auto = page.frameLocator('#settings-frame');
  await chooseProgram(auto);
  await auto.locator('#mcp-local-name').fill('Notes');
  await auto.locator('#mcp-local-command').fill('npx -y @example/notes-server');
  await auto.locator('#cz-connector-form button[type="submit"]').click();
  await expect(auto.locator('.confirm-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(auto.locator('.confirm-modal')).toHaveCount(0);
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await page.keyboard.press('Escape'); // now nothing is open inside the frame: Esc closes Settings
  await expect(page.locator('#settings-backdrop')).toBeHidden();
});

test('i18n: the confirm dialog speaks the page language (Spanish)', async ({ page }) => {
  await page.goto('/src/ui/index.html');
  const words = await page.evaluate(async () => {
    const m = await import('/src/ui/ux-words.js');
    document.documentElement.lang = 'es';
    return [m.ux('confirm.cancel'), m.ux('confirm.deleteChat.go'), m.ux('confirm.deleteProject.many', { n: 3 })];
  });
  expect(words).toEqual(['Cancelar', 'Eliminar chat', 'Sus 3 chats se conservan, en Todos los chats.']);
});

test('1: Enter on a freshly opened confirm cancels, and so does a click outside the card (the safe answer is the default)', async ({ page, request }) => {
  await programForm(page);
  const open = async () => {
    await page.locator('#mcp-local-name').fill('Notes');
    await page.locator('#mcp-local-command').fill('npx -y @example/notes-server "C:\\My Notes"');
    await page.locator('#mcp-local-env').fill('API_KEY=sk-abc123\nREGION=eu-west\nAUTH_TOKEN=xyz');
    await page.locator('#cz-connector-form button[type="submit"]').click();
    await expect(page.locator('.confirm-modal')).toBeVisible();
  };
  await open();
  // N1: the code block shows the settings and the command exactly as they will run, with the argument that has a space quoted
  await expect(page.locator('.confirm-code')).toHaveText('API_KEY=••••c123\nREGION=eu-west\nAUTH_TOKEN=••••\nnpx -y @example/notes-server "C:\\My Notes"'); // a secret-looking name: dots and the last 4; a short one: dots only; other values exact
  await expect(page.locator('.confirm-modal')).not.toContainText('sk-abc123');
  await page.keyboard.press('Enter'); // Cancel has the focus
  await expect(page.locator('.confirm-modal')).toHaveCount(0);
  await open();
  await page.locator('.confirm-backdrop').click({ position: { x: 4, y: 4 } }); // outside the card
  await expect(page.locator('.confirm-modal')).toHaveCount(0);
  expect(JSON.stringify(await (await request.get('/api/mcp')).json())).not.toContain('Notes');
});

test('5: the trap\'s Esc finds the way out by data-esc or .confirm-cancel, not by English words: a Spanish dialog with no Esc handler of its own closes', async ({ page }) => {
  await page.goto('/src/ui/index.html');
  await expect(page.locator('html[data-focus-trap="1"]')).toBeAttached();
  await page.evaluate(() => {
    document.documentElement.lang = 'es';
    window.__closed = [];
    const make = (id, cls, attrs, label) => {
      const back = document.createElement('div'); back.className = 'modal-backdrop'; back.id = id;
      const card = document.createElement('div'); card.setAttribute('role', 'dialog'); card.className = 'modal';
      const act = document.createElement('button'); act.textContent = 'Eliminar todo'; act.addEventListener('click', () => window.__closed.push('ACTION'));
      const way = document.createElement('button'); way.textContent = label; if (cls) way.className = cls; for (const k of attrs) way.setAttribute(k, '');
      way.addEventListener('click', () => { window.__closed.push(id); back.remove(); });
      card.append(act, way); back.append(card); document.body.append(back);
    };
    make('es-a', '', ['data-esc'], 'Cerrar');
  });
  await expect(page.locator('#es-a[data-trapped]')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.__closed)).toEqual(['es-a']);
  await page.evaluate(() => {
    const back = document.createElement('div'); back.className = 'modal-backdrop'; back.id = 'es-b';
    const card = document.createElement('div'); card.setAttribute('role', 'dialog'); card.className = 'modal';
    const way = document.createElement('button'); way.className = 'confirm-cancel'; way.textContent = 'Cancelar';
    way.addEventListener('click', () => { window.__closed.push('es-b'); back.remove(); });
    const act = document.createElement('button'); act.textContent = 'Hecho'; act.addEventListener('click', () => window.__closed.push('ACTION'));
    card.append(act, way); back.append(card); document.body.append(back);
  });
  await expect(page.locator('#es-b[data-trapped]')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.__closed)).toEqual(['es-a', 'es-b']); // never the action button
});

test('5: a dialog open inside a Settings page takes the Esc (closes the dialog, not Settings), whether it has its own handler or not', async ({ page }) => {
  await page.request.put('/api/settings', { data: { firstRunDone: true } });
  await page.goto('/src/ui/index.html');
  await page.keyboard.press('Control+,');
  await page.evaluate(() => document.querySelector('#nav-tools').click()); // Tools is a sidebar page since R6
  const frame = page.frameLocator('#settings-frame');
  await chooseProgram(frame);
  await frame.locator('#mcp-local-name').waitFor();
  const inFrame = (fn, arg) => page.frames().find((f) => /customize\.html/.test(f.url())).evaluate(fn, arg);
  // 1) a dialog with its own Esc handler that closes it at once and does not stop the key
  await inFrame(() => {
    const back = document.createElement('div'); back.className = 'modal-backdrop'; back.id = 'own';
    const card = document.createElement('div'); card.setAttribute('role', 'dialog'); card.className = 'modal'; card.innerHTML = '<button id="own-b">x</button>';
    back.append(card); document.body.append(back);
    back.addEventListener('keydown', (e) => { if (e.key === 'Escape') back.remove(); });
    document.getElementById('own-b').focus();
  });
  await page.keyboard.press('Escape');
  await expect(frame.locator('#own')).toHaveCount(0);
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  // 2) a dialog with no Esc handler: the trap closes it through its data-esc button
  await inFrame(() => {
    const back = document.createElement('div'); back.className = 'modal-backdrop'; back.id = 'plain';
    const card = document.createElement('div'); card.setAttribute('role', 'dialog'); card.className = 'modal';
    const b = document.createElement('button'); b.setAttribute('data-esc', ''); b.textContent = 'Cerrar'; b.addEventListener('click', () => back.remove());
    card.append(b); back.append(card); document.body.append(back); b.focus();
  });
  await expect(frame.locator('#plain[data-trapped]')).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(frame.locator('#plain')).toHaveCount(0);
  await expect(page.locator('#settings-backdrop')).toBeVisible();
  await page.keyboard.press('Escape'); // nothing open: Settings closes
  await expect(page.locator('#settings-backdrop')).toBeHidden();
});
