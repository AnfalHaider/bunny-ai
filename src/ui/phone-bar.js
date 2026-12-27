// v0.1.14 PHONE-LAYOUT (the owner approved Design's drawing, phone layout v3): on a phone the chat's top bar is  ☰ · title · chip · ⋯  (and the Workbench button from 390 px), and everything else is in
// the ⋯ menu: a bottom sheet under 480 px, a small menu under the button from 480 to 899 px. The buttons in the menu press the REAL toolbar buttons, so every panel opens exactly as before.
// The devices chip never goes into the menu (the state is never hidden). From 900 px up nothing changes: the menu button is not shown.
const I = {
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  ex: '<path d="M12 4v11M7 10l5 5 5-5M5 19h14"/>',
  bench: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M14 5v14"/>',
  pop: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};
// [icon, label, the real button, where it shows: 'sheet' (a phone only), 'both', 'menu' (the small menu only)]
export const MORE_ITEMS = [
  ['ex', 'Export', '#export', 'sheet'],
  ['bench', 'Workbench', '#rail-toggle', 'sheet'],
  ['pop', 'Open in its own window', '#popout', 'menu'], // a phone cannot show a second window, so only the small menu offers it
];

export function bindPhoneBar(doc = document) {
  const bar = doc.querySelector('.topbar');
  bindBottomBar(doc);
  if (!bar || doc.getElementById('more-button')) return;
  const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;
  const button = doc.createElement('button');
  button.id = 'more-button'; button.type = 'button'; button.className = 'icon-btn more-button';
  button.setAttribute('aria-label', 'More'); button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', 'more-menu');
  button.title = 'More'; button.innerHTML = svg('more');
  bar.append(button);
  const scrim = doc.createElement('div'); scrim.className = 'more-scrim'; scrim.hidden = true;
  const menu = doc.createElement('div'); menu.id = 'more-menu'; menu.className = 'more-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
  const handle = doc.createElement('div'); handle.className = 'more-handle'; menu.append(handle);
  for (const [icon, label, target, where] of MORE_ITEMS) {
    const item = doc.createElement('button');
    item.type = 'button'; item.className = `more-item mi-${where}`; item.setAttribute('role', 'menuitem'); item.dataset.target = target;
    item.innerHTML = `${svg(icon)}<span></span>`; item.lastChild.textContent = label;
    menu.append(item);
  }
  doc.body.append(scrim, menu);
  const close = (focus = false) => { menu.hidden = true; scrim.hidden = true; button.setAttribute('aria-expanded', 'false'); if (focus) button.focus(); };
  const open = () => { menu.hidden = false; scrim.hidden = false; button.setAttribute('aria-expanded', 'true'); [...menu.querySelectorAll('.more-item')].find((i) => i.offsetParent)?.focus(); };
  button.addEventListener('click', (e) => { e.stopPropagation(); if (menu.hidden) open(); else close(); });
  scrim.addEventListener('click', () => close());
  doc.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('#more-menu, #more-button')) close(); });
  menu.addEventListener('click', (e) => {
    const item = e.target.closest('.more-item'); if (!item) return;
    close();
    doc.querySelector(item.dataset.target)?.click(); // the real button: the panel opens exactly as before
  });
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); close(true); } }, true);
  doc.defaultView?.addEventListener('resize', () => { if (!menu.hidden && !button.offsetParent) close(); });
}

// R8: the phone's bottom bar, as drawn: Chats · New · Artifacts · More. It shows on the new-chat screen and over a place, never inside a chat (workbench.css decides, from what is on the page).
// Every button presses the real control, so each place opens exactly as before. "More" lists the places the drawer holds.
export const BAR_ITEMS = [
  ['chats', 'Chats', '<path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4z"/>'],
  ['new', 'New', '<path d="M12 5v14M5 12h14"/>'],
  ['artifacts', 'Artifacts', '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><circle cx="16.5" cy="16.5" r="3.5"/>'],
  ['more', 'More', '<path d="M5 7h14M5 12h14M5 17h14"/>'],
];
export const barIcon = (path) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
// the same places as pages of their own (place-bar.js)
export const PLACE_PAGES = [['Projects', './projects.html'], ['Schedules', './automation.html'], ['Tools', './customize.html'], ['Models', './providers.html'], ['Settings', './settings.html']];
export const PLACE_ITEMS = [['Projects', '#nav-projects'], ['Schedules', '#nav-schedules'], ['Tools', '#nav-tools'], ['Models', '#nav-models'], ['Settings', '#settings-open']];

export function bindBottomBar(doc = document) {
  if (!doc.getElementById('new-chat') || doc.getElementById('phone-places')) return;
  const nav = doc.createElement('nav'); nav.id = 'phone-places'; nav.className = 'pbar'; nav.setAttribute('aria-label', 'Places');
  const sheet = doc.createElement('div'); sheet.id = 'places-menu'; sheet.className = 'places-menu'; sheet.setAttribute('role', 'menu'); sheet.setAttribute('aria-label', 'Places'); sheet.hidden = true;
  const press = (selector) => doc.querySelector(selector)?.click();
  const openDrawer = () => { if (!doc.getElementById('app')?.classList.contains('sidebar-open')) press('#sidebar-toggle'); };
  const chats = chatsPage(doc, openDrawer);
  const leave = () => { // whatever place is open is closed first
    if (doc.getElementById('settings-backdrop')?.hidden === false) press('#settings-close');
    if (doc.getElementById('artifacts')?.hidden === false) press('#artifacts-toggle');
    chats.close({ back: false });
    doc.getElementById('app')?.classList.remove('sidebar-open');
  };
  const closeSheet = () => { sheet.hidden = true; nav.querySelector('[data-place="more"]').setAttribute('aria-expanded', 'false'); };
  for (const [id, label, path] of BAR_ITEMS) {
    const b = doc.createElement('button'); b.type = 'button'; b.dataset.place = id;
    b.innerHTML = `${barIcon(path)}<span></span>`;
    b.lastChild.textContent = label;
    if (id === 'more') { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'places-menu'); }
    nav.append(b);
  }
  for (const [label, target] of PLACE_ITEMS) {
    const item = doc.createElement('button'); item.type = 'button'; item.className = 'menu-item'; item.setAttribute('role', 'menuitem'); item.textContent = label;
    item.addEventListener('click', (e) => {
      e.stopPropagation(); closeSheet(); leave();
      if (target === '#nav-projects') { openDrawer(); if (doc.getElementById('projects')?.hidden !== false) press(target); } // projects open inside the drawer
      else press(target);
    });
    sheet.append(item);
  }
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    e.stopPropagation(); // the page's "a click outside closes the drawer" must not undo this one
    const id = b.dataset.place;
    if (id === 'more') { if (sheet.hidden) leave(); sheet.hidden = !sheet.hidden; b.setAttribute('aria-expanded', String(!sheet.hidden)); if (!sheet.hidden) sheet.firstElementChild.focus(); return; }
    closeSheet();
    if (id === 'chats' && chats.isOpen()) return;
    leave();
    if (id === 'chats') chats.open();
    else if (id === 'new') press('#new-chat');
    else press('#artifacts-toggle');
  });
  doc.addEventListener('click', (e) => { if (!sheet.hidden && !e.target.closest('#places-menu')) closeSheet(); });
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) { e.stopPropagation(); closeSheet(); nav.querySelector('[data-place="more"]').focus(); } }, true);
  doc.body.append(sheet, nav);
  // A place is a modal dialog, and what is outside a dialog cannot be pressed: the bar goes inside while one is open.
  const place = doc.getElementById('settings-backdrop');
  const View = doc.defaultView;
  const frame = doc.getElementById('settings-frame');
  const mark = () => {
    const open = place && !place.hidden;
    const artifacts = open ? /artifacts\.html/.test(frame?.getAttribute('src') ?? '') : doc.getElementById('artifacts')?.hidden === false;
    for (const [id, on] of [['artifacts', artifacts], ['more', open && !artifacts]]) {
      const b = nav.querySelector(`[data-place="${id}"]`);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
  };
  if (View?.MutationObserver) {
    const watch = new View.MutationObserver((records) => { if (records.some((r) => r.target === place && r.attributeName === 'hidden')) { closeSheet(); (place.hidden ? doc.body : place).append(sheet, nav); } mark(); });
    for (const [el, attr] of [[place, 'hidden'], [frame, 'src'], [doc.getElementById('artifacts'), 'hidden']]) if (el) watch.observe(el, { attributes: true, attributeFilter: [attr] });
  }
  if (View && new View.URLSearchParams(View.location.search).get('open') === 'chats') View.setTimeout(() => { if (View.matchMedia('(max-width: 760px)').matches) chats.open(); }, 0);
}

// SB7, the drawn Chats page: on a phone, "Chats" (and the back arrow of a chat) shows the sidebar's own list as a full page. There is no second list: the same rows, menus, states and search.
// The browser's Back and Esc close it. What a device may see is whatever the list already shows it.
export function chatsPage(doc, openDrawer) {
  const View = doc.defaultView;
  const app = doc.getElementById('app');
  const side = app?.querySelector('.sidebar');
  const none = { open: () => openDrawer(), close: () => {}, isOpen: () => false };
  if (!app || !side || !View?.history) return none;
  const search = side.querySelector('search');
  const title = doc.createElement('h1'); title.className = 'chats-title'; title.tabIndex = -1; title.textContent = 'Chats';
  side.prepend(title);
  const isOpen = () => app.classList.contains('chats-page');
  const mark = (on) => { const b = doc.querySelector('#phone-places [data-place="chats"]'); if (on) b?.setAttribute('aria-current', 'page'); else b?.removeAttribute('aria-current'); };
  let searchWasHidden = true;
  const shut = () => { // the page's own dress comes off; the list is left as the drawer shows it
    app.classList.remove('chats-page', 'sidebar-open');
    mark(false);
    const box = doc.getElementById('search');
    if (box?.value) { box.value = ''; box.dispatchEvent(new View.Event('input', { bubbles: true })); }
    if (search) search.hidden = searchWasHidden;
  };
  const open = () => {
    if (isOpen()) return;
    openDrawer();
    app.classList.add('chats-page');
    mark(true);
    if (search) { searchWasHidden = search.hidden; search.hidden = false; }
    View.history.pushState({ bunnyChats: true }, '', View.location.href);
    title.focus();
  };
  // a chat was chosen (or the list closed some other way): our history entry becomes an ordinary one
  const settle = () => { if (View.history.state?.bunnyChats) View.history.replaceState(null, '', View.location.href); };
  const close = ({ back = true } = {}) => {
    if (!isOpen()) return;
    if (back && View.history.state?.bunnyChats) { View.history.back(); return; } // the popstate below closes it
    settle(); shut();
  };
  View.addEventListener('popstate', (e) => { if (isOpen()) { e.stopImmediatePropagation(); shut(); doc.getElementById('chats-back')?.focus(); } }, true); // the chat underneath has not changed
  side.addEventListener('click', (e) => {
    if (!isOpen() || !e.target.closest('a, #new-chat, #incognito')) return;
    settle(); // before the chat is opened and writes its own address
    if (e.target.closest('#new-chat, #incognito')) View.setTimeout(shut, 0); // a new chat does not close the drawer by itself
  }, true);
  new View.MutationObserver(() => { if (isOpen() && !app.classList.contains('sidebar-open')) { settle(); shut(); } }).observe(app, { attributes: true, attributeFilter: ['class'] });
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen() && !e.defaultPrevented && ![...doc.querySelectorAll('.menu')].some((m) => m.getClientRects().length && View.getComputedStyle(m).visibility !== 'hidden')) { e.stopPropagation(); close(); } }, true);
  View.matchMedia?.('(max-width: 760px)').addEventListener?.('change', (q) => { if (!q.matches) close({ back: false }); });
  const bar = doc.querySelector('.topbar');
  if (bar && !doc.getElementById('chats-back')) {
    const back = doc.createElement('button');
    back.type = 'button'; back.id = 'chats-back'; back.className = 'icon-btn chats-back'; back.title = 'All chats'; back.setAttribute('aria-label', 'All chats');
    back.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
    back.addEventListener('click', (e) => { e.stopPropagation(); open(); });
    bar.prepend(back);
  }
  return { open, close, isOpen };
}
