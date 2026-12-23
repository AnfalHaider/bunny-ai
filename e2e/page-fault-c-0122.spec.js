import { test, expect } from '@playwright/test';

import { resetProfile } from './helpers.js';

// 0.1.22 page fault (c): the focus trap started one frame after a dialog opened (QA, ux-audit-0119 "5 + 11"). A dialog is trapped in the same task it appears in.
test.beforeEach(async ({ request }) => { await resetProfile(request); });

test('(c) a dialog that appears is trapped at once: focus moves in and the page behind is inert without waiting for a frame', async ({ page }) => {
  await page.goto('/src/ui/index.html');
  await expect(page.locator('html')).toHaveAttribute('data-focus-trap', '1');
  const r = await page.evaluate(async () => {
    window.requestAnimationFrame = () => 0; // no frame will come: only a trap that does not wait for one can pass
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = '<div role="dialog" class="modal"><button id="c-first">First</button><button>Second</button></div>';
    document.body.append(back);
    await new Promise((res) => setTimeout(res, 0));
    return { focusIn: back.contains(document.activeElement), trapped: back.hasAttribute('data-trapped'), behindInert: document.getElementById('app')?.inert === true };
  });
  expect(r.trapped, 'the dialog is trapped in the same task').toBe(true);
  expect(r.focusIn, 'focus is inside the dialog').toBe(true);
  expect(r.behindInert, 'the page behind is inert').toBe(true);
});
