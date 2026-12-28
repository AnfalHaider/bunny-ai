// A menu, a list or a sheet is never taller than the free space: its top edge stays on the screen and its bottom edge stays above the phone's bottom bar,
// and what does not fit scrolls inside it (the model list keeps its search field on top by its own layout). Pure layout: it reads sizes and sets max-height; nothing else.
const SELECTOR = '.menu, .picker-panel, .slash, [role="menu"]';
const MARGIN = 8;

/** The bottom of the free space: the window's bottom, or the top of the phone's bar when that is shown. */
function bottomLimit(doc) {
  const win = doc.defaultView;
  let limit = win.innerHeight - MARGIN;
  const bar = doc.querySelector('.pbar');
  if (bar && win.getComputedStyle(bar).display !== 'none') limit = Math.min(limit, bar.getBoundingClientRect().top - MARGIN);
  return limit;
}

/** Fit one open popup. Measured with its entrance animation switched off (a scaled box reads smaller than it is). */
export function fitPopup(el, doc = document) {
  const win = doc.defaultView;
  if (!el.isConnected || el.hidden) return;
  const style = win.getComputedStyle(el);
  if (style.display === 'none' || (style.position !== 'absolute' && style.position !== 'fixed')) return;
  el.style.maxHeight = '';
  const keep = el.style.animation;
  el.style.animation = 'none';
  const box = el.getBoundingClientRect();
  const limit = bottomLimit(doc);
  let allowed = null;
  if (box.bottom > limit && box.top >= MARGIN) allowed = Math.max(120, limit - box.top); // runs off the bottom: end it above the bar
  else if (box.top < MARGIN) allowed = Math.max(120, Math.min(box.bottom, limit) - MARGIN); // runs off the top (it grows upward): start it below the edge
  el.style.animation = keep;
  if (allowed !== null && allowed < box.height) {
    el.style.maxHeight = `${Math.floor(allowed)}px`;
    if (!el.matches('.picker-panel')) el.style.overflowY = 'auto';
  }
  // a menu that still has more below its last visible row says so: a soft fade at its foot (CSS, data-scrolls), until it is scrolled to the end
  const mark = () => { const more = el.scrollHeight - el.clientHeight > 4 && el.scrollTop + el.clientHeight < el.scrollHeight - 4; if (more) el.dataset.scrolls = '1'; else delete el.dataset.scrolls; };
  mark();
  if (!el.dataset.scrollWatch) { el.dataset.scrollWatch = '1'; el.addEventListener('scroll', mark, { passive: true }); }
}

export function initFitPopups(doc = document) {
  const win = doc.defaultView;
  if (!win || doc.documentElement.dataset.fitPopups) return;
  doc.documentElement.dataset.fitPopups = '1';
  let queued = false;
  const run = () => {
    queued = false;
    for (const el of doc.querySelectorAll(SELECTOR)) fitPopup(el, doc);
  };
  const queue = () => { if (!queued) { queued = true; win.requestAnimationFrame(run); } };
  new win.MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes' && r.attributeName === 'hidden' && r.target.matches?.(SELECTOR)) return queue();
      if (r.type === 'childList') for (const n of r.addedNodes) if (n.nodeType === 1 && (n.matches?.(SELECTOR) || n.querySelector?.(SELECTOR))) return queue();
    }
    return undefined;
  }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  win.addEventListener('resize', queue);
  initDrawerFade(doc);
  initCardScroll(doc);
}

const CARDS = '.dock > #fr-trust-card, .dock > .folder-card, .dock > .live-permission';

/** A card above the box that has to scroll: marked data-scrolls while there is more below its last visible line (a fade above its buttons), and reachable by keyboard (focusable, so arrows and PageUp/PageDown scroll its text). */
function initCardScroll(doc) {
  const win = doc.defaultView;
  let queued = false;
  const mark = (el) => {
    const o = win.getComputedStyle(el).overflowY;
    const scrolls = (o === 'auto' || o === 'scroll') && el.scrollHeight - el.clientHeight > 4;
    if (scrolls) {
      if (!el.hasAttribute('tabindex')) { el.tabIndex = 0; el.dataset.cardScroll = '1'; if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.querySelector('h4, b, .capability-eyebrow')?.textContent?.trim() || 'Card'); }
      if (el.scrollTop + el.clientHeight < el.scrollHeight - 4) el.dataset.scrolls = '1'; else delete el.dataset.scrolls;
    } else {
      delete el.dataset.scrolls;
      if (el.dataset.cardScroll) { el.removeAttribute('tabindex'); delete el.dataset.cardScroll; }
    }
  };
  const run = () => { queued = false; for (const el of doc.querySelectorAll(CARDS)) mark(el); };
  const queue = () => { if (!queued) { queued = true; win.requestAnimationFrame(run); } };
  doc.addEventListener('scroll', (e) => { if (e.target?.matches?.(CARDS)) queue(); }, true);
  win.addEventListener('resize', queue);
  new win.MutationObserver(queue).observe(doc.body, { childList: true, subtree: true });
  queue();
}

/** The sidebar's list says there is more below: data-scrolls on the sidebar while its scrolling part is not at the end (CSS draws a soft fade above the profile row, not catching taps). */
function initDrawerFade(doc) {
  const win = doc.defaultView;
  const side = doc.querySelector('.sidebar');
  if (!side) return;
  const scrollers = () => [side, doc.getElementById('sessions')].filter(Boolean);
  const update = () => {
    const more = scrollers().some((el) => { const o = win.getComputedStyle(el).overflowY; return (o === 'auto' || o === 'scroll') && el.scrollHeight - el.clientHeight > 4 && el.scrollTop + el.clientHeight < el.scrollHeight - 4; });
    if (more) side.dataset.scrolls = '1'; else delete side.dataset.scrolls;
  };
  for (const el of scrollers()) el.addEventListener('scroll', update, { passive: true });
  win.addEventListener('resize', update);
  new win.MutationObserver(update).observe(side, { childList: true, subtree: true });
  // the sizes settle after the chats are drawn (and when the drawer opens): the flag is read again then, not only on a scroll or a resize of the window
  if (win.ResizeObserver) { const ro = new win.ResizeObserver(update); for (const el of scrollers()) ro.observe(el); }
  update();
}
