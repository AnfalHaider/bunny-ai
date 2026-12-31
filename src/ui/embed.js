/**
 * Panel mode for the settings-style pages.
 *
 * The Settings window in the chat page shows these pages inside an iframe:
 *   settings.html?embed=1&section=appearance   one section of Settings
 *   providers.html?embed=1                     the whole Providers page
 * In panel mode the page drops its own title and back links, and when a
 * section is named, every other <section data-section> is hidden.
 */
import { installFocusTrap } from './focus-trap.js';
import { bindPlaceBar } from './place-bar.js';

/**
 * Marks the page "phone" when the app's window is narrow. A page in a frame asks the window around it, so a narrow frame on a PC keeps the PC layout.
 * `bunny:phone` is sent when the mark changes.
 */
function markPhone() {
  let outer = window;
  try { if (window.parent.location.origin === location.origin) outer = window.parent; } catch { /* a frame of another origin: this window answers */ }
  const narrow = outer.matchMedia?.('(max-width: 760px)');
  const mark = () => { document.documentElement.classList.toggle('phone', Boolean(narrow?.matches)); document.dispatchEvent(new Event('bunny:phone')); };
  narrow?.addEventListener?.('change', mark);
  mark();
}

export function applyEmbed() {
  markPhone();
  const params = new URLSearchParams(location.search);
  if (params.get('embed') !== '1') {
    // a page opened by its own address on a phone: the way back is at the top, and a button's size
    const links = document.querySelector('main.page .page-links');
    if (links && window.matchMedia?.('(max-width: 760px)').matches) {
      links.parentElement.prepend(links);
      links.style.cssText = 'display:flex;flex-wrap:wrap;gap:var(--sp-4);margin:0 0 var(--sp-8)';
      for (const n of [...links.childNodes]) if (n.nodeType === 3) n.remove(); // the dot between two links: the buttons need none
      for (const a of links.querySelectorAll('a')) a.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;padding:0 var(--sp-5);border:1px solid var(--line);border-radius:var(--r-md);font-size:var(--fs-base)';
    }
    bindPlaceBar(document);
    return false;
  }
  document.documentElement.classList.add('embedded');
  const section = params.get('section');
  if (section) {
    for (const node of document.querySelectorAll('section[data-section]')) {
      if (node.dataset.section !== section) node.hidden = true;
    }
  }
  // Esc closes Settings even when focus is inside this page: the key never reaches the chat page from inside a frame, so it is forwarded
  // (unless something here already used it: a menu, a dialog, a field cancelling its own edit).
  // A dialog open in this page takes the Esc: it closes the dialog, not Settings. Whether one is open is read BEFORE the dialog's own handler runs (capture phase),
  // because that handler may close it at once and the key would then look free. The focus trap closes a dialog that has no Esc handler of its own.
  installFocusTrap(document);
  let dialogOpenAtEsc = false;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dialogOpenAtEsc = Boolean([...document.querySelectorAll('.modal-backdrop')].some((b) => !b.hidden && b.getClientRects().length)); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && !dialogOpenAtEsc) window.parent.postMessage({ type: 'bunny:escape' }, location.origin);
  });
  // Links that would navigate away open in the parent window instead.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || a.target === '_blank' || a.getAttribute('href').startsWith('#')) return;
    e.preventDefault();
    window.parent.postMessage({ type: 'bunny:navigate', href: a.getAttribute('href') }, location.origin);
  });
  return true;
}
