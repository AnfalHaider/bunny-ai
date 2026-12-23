// UX-AUDIT 5: every dialog keeps focus inside itself. One helper for every backdrop (the window's own and the ones built on the fly):
// when a `.modal-backdrop` opens, focus moves into it, Tab stays inside, the page behind is `inert`, Esc closes it (when the dialog did not already handle Esc),
// and when it closes focus goes back to what opened it. A dialog with no Esc handler of its own marks its way out with data-esc (or is a confirm dialog).
//
// It watches the page instead of being called by each dialog, so a dialog added later is covered without anyone remembering to.

const BACKDROP = '.modal-backdrop';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])';

const isOpen = (el) => el.isConnected && !el.hidden && el.getClientRects().length > 0;
const tabbables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden]') && el.getClientRects().length > 0);

/** The open backdrop on top (the last one in the page). */
export const topBackdrop = (doc = document) => [...doc.querySelectorAll(BACKDROP)].filter(isOpen).pop() ?? null;

/** Install once per document. Returns a function that removes it (for tests). */
export function installFocusTrap(doc = document) {
  const win = doc.defaultView;
  /** @type {{ backdrop: Element, opener: Element|null, inerted: Element[] }[]} */
  let stack = [];
  // what had focus outside every dialog: a dialog that moves focus into itself at once (before the page is looked at again) must still hand it back to this
  let lastOutside = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;

  const makeInert = (backdrop) => {
    const inerted = [];
    for (let node = backdrop; node && node !== doc.body && node.parentElement; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || sibling.inert || /^(SCRIPT|STYLE|LINK)$/.test(sibling.tagName)) continue;
        if (sibling.contains(backdrop)) continue;
        // another open dialog under this one is already inert, and must stay so when this one closes
        sibling.inert = true; inerted.push(sibling);
      }
    }
    return inerted;
  };

  const open = (backdrop) => {
    if (stack.some((s) => s.backdrop === backdrop)) return;
    const here = doc.activeElement && doc.activeElement !== doc.body && !doc.activeElement.closest(BACKDROP) ? doc.activeElement : null;
    const opener = here ?? lastOutside;
    const entry = { backdrop, opener, inerted: makeInert(backdrop) };
    stack.push(entry);
    backdrop.setAttribute('data-trapped', '1');
    const dialog = backdrop.querySelector('[role="dialog"], .modal, .palette, .settings-window') ?? backdrop;
    if (dialog.getAttribute('role') === 'dialog' && !dialog.hasAttribute('aria-modal')) dialog.setAttribute('aria-modal', 'true');
    if (!backdrop.contains(doc.activeElement)) {
      const first = backdrop.querySelector('[autofocus]') ?? tabbables(dialog).find((el) => el.tagName !== 'IFRAME') ?? null;
      if (first) first.focus();
      else { if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1'); dialog.focus(); }
    }
  };

  const close = (entry) => {
    stack = stack.filter((s) => s !== entry);
    for (const el of entry.inerted) el.inert = false;
    entry.backdrop.removeAttribute?.('data-trapped');
    const back = entry.opener;
    if (back && back.isConnected && !back.closest('[hidden]') && !back.inert) { try { back.focus(); } catch { /* it cannot take focus any more */ } }
  };

  const sync = () => {
    for (const entry of [...stack].reverse()) if (!isOpen(entry.backdrop)) close(entry);
    for (const backdrop of doc.querySelectorAll(BACKDROP)) if (isOpen(backdrop)) open(backdrop);
  };

  let queued = false;
  // v0.1.22: a dialog that appears (added, or shown) is trapped in the same task, not a frame later; every other change still waits for the frame
  const isDialogChange = (m) => m.type === 'childList' ? [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.(BACKDROP) || n.querySelector?.(BACKDROP))) : Boolean(m.target.matches?.(BACKDROP));
  const observer = new win.MutationObserver((records) => { if (records.some(isDialogChange)) { sync(); return; } if (queued) return; queued = true; win.requestAnimationFrame(() => { queued = false; sync(); }); }); // the rest: once per frame, however many changes a streaming reply makes
  observer.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });

  const onKey = (e) => {
    const top = stack.at(-1)?.backdrop;
    if (!top) return;
    if (e.key === 'Tab') {
      const items = tabbables(top);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0]; const last = items.at(-1);
      const active = doc.activeElement;
      if (!top.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    } else if (e.key === 'Escape' && !e.defaultPrevented) {
      // a dialog that does not handle Esc itself: press its Cancel / Close
      // (after the other Esc handlers had their turn: if the dialog is still open then, nobody closed it)
      win.setTimeout(() => {
        if (!isOpen(top)) return;
        // the way out is found by what it is, not by the words on it (those change with the language): a button marked data-esc, or the confirm dialog's own Cancel;
        // the English words are only the last resort for an older dialog that carries neither
        const way = top.querySelector('button[data-esc], button.confirm-cancel')
          ?? [...top.querySelectorAll('button')].find((b) => /^(cancel|close|not now)$/i.test((b.textContent ?? '').trim()) || /^(close|cancel)/i.test(b.getAttribute('aria-label') ?? ''));
        if (way) way.click();
      }, 0);
    }
  };
  doc.addEventListener('keydown', onKey);
  // focus that escapes (a click on something outside) comes back in
  const onFocusIn = (e) => { if (!e.target.closest?.(BACKDROP)) lastOutside = e.target; const top = stack.at(-1)?.backdrop; if (top && !top.contains(e.target)) { const f = tabbables(top)[0]; if (f) f.focus(); } };
  doc.addEventListener('focusin', onFocusIn);
  sync();
  doc.documentElement.dataset.focusTrap = '1'; // installed: a test (or a script) can wait for this before it moves focus

  return () => { observer.disconnect(); doc.removeEventListener('keydown', onKey); doc.removeEventListener('focusin', onFocusIn); for (const s of [...stack]) close(s); };
}
