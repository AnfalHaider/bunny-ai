// The phone bar on a Places page opened by its own address (inside the app, phone-bar.js puts the same bar over the place).
// Every entry is a plain link, so the browser's Back keeps working. The bar shows at 760px and narrower only.
import { BAR_ITEMS, PLACE_PAGES, barIcon } from './phone-bar.js';

const CSS = `
.pbar, .places-menu { display: none; }
@media (max-width: 760px) {
  .pbar { display: grid; grid-template-columns: repeat(4, 1fr); position: fixed; inset: auto 0 0; height: calc(62px + env(safe-area-inset-bottom, 0px)); padding-bottom: env(safe-area-inset-bottom, 0px); background: var(--surface); border-top: 1px solid var(--line); z-index: var(--z-menu); }
  .pbar a, .pbar button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-width: 0; border: 0; background: none; font: inherit; font-size: var(--fs-xs); color: var(--text-dim); text-decoration: none; cursor: pointer; }
  .pbar svg { width: 20px; height: 20px; }
  .pbar [aria-current="page"] { color: var(--accent); font-weight: 700; }
  .places-menu:not([hidden]) { display: flex; flex-direction: column; position: fixed; right: var(--sp-4); bottom: calc(66px + env(safe-area-inset-bottom, 0px)); min-width: 180px; padding: var(--sp-3); background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-xl); box-shadow: var(--shadow-lg, 0 8px 24px rgba(0,0,0,.2)); z-index: calc(var(--z-menu) + 1); }
  .places-menu a { display: flex; align-items: center; min-height: 44px; padding: 0 var(--sp-5); color: var(--text); text-decoration: none; }
  .places-menu a[aria-current="page"] { color: var(--accent); font-weight: 700; }
  html:not(.embedded) main.page { padding-bottom: calc(62px + var(--sp-16) + env(safe-area-inset-bottom, 0px)); } /* on main, not body: the body is one window tall, so its padding adds nothing to the scroll */
  html:not(.embedded) .art-toasts, html:not(.embedded) .art-bar { bottom: calc(62px + var(--sp-4) + env(safe-area-inset-bottom, 0px)); } /* Artifacts: the Undo message and the Select bar stand above the bar, not under it */
}
@media (max-width: 760px) and (max-height: 500px) {
  .pbar { height: 46px; flex-direction: row; }
  .pbar a, .pbar button { flex-direction: row; gap: var(--sp-3); }
  .places-menu:not([hidden]) { bottom: 50px; max-height: calc(100dvh - 60px); overflow-y: auto; }
  html:not(.embedded) main.page { padding-bottom: calc(46px + var(--sp-16)); }
  html:not(.embedded) .art-toasts, html:not(.embedded) .art-bar { bottom: calc(46px + var(--sp-4)); }
}`;

export function bindPlaceBar(doc = document, page = doc.location.pathname.split('/').pop()) {
  if (!['projects.html', 'automation.html', 'customize.html', 'providers.html', 'artifacts.html'].includes(page) || doc.getElementById('phone-places')) return;
  const style = doc.createElement('style'); style.textContent = CSS; doc.head.append(style);
  const nav = doc.createElement('nav'); nav.id = 'phone-places'; nav.className = 'pbar'; nav.setAttribute('aria-label', 'Places');
  const sheet = doc.createElement('div'); sheet.id = 'places-menu'; sheet.className = 'places-menu'; sheet.hidden = true;
  const current = page === 'artifacts.html' ? 'artifacts' : 'more';
  const hrefs = { chats: './index.html?open=chats', new: './index.html', artifacts: './artifacts.html' };
  let more;
  for (const [id, label, path] of BAR_ITEMS) {
    const b = doc.createElement(hrefs[id] ? 'a' : 'button');
    if (hrefs[id]) b.href = hrefs[id]; else b.type = 'button';
    b.dataset.place = id;
    b.innerHTML = `${barIcon(path)}<span></span>`;
    b.lastChild.textContent = label;
    if (id === current) b.setAttribute('aria-current', 'page');
    if (id === 'more') { more = b; b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'places-menu'); }
    nav.append(b);
  }
  for (const [label, href] of PLACE_PAGES) {
    const a = doc.createElement('a'); a.href = href; a.textContent = label;
    if (href === `./${page}`) a.setAttribute('aria-current', 'page');
    sheet.append(a);
  }
  const show = (on) => { sheet.hidden = !on; more.setAttribute('aria-expanded', String(on)); };
  more.addEventListener('click', (e) => { e.stopPropagation(); show(sheet.hidden); if (!sheet.hidden) sheet.firstElementChild.focus(); });
  doc.addEventListener('click', (e) => { if (!sheet.hidden && !e.target.closest('#places-menu')) show(false); });
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) { show(false); more.focus(); } });
  doc.body.append(sheet, nav);
}
