/**
 * The browser panel: tabs, back / forward / reload, an address bar, a menu,
 * and a "dev server detected" card for the chat's folder.
 *
 * Each tab is an iframe with its own history list (an iframe's own history is
 * not readable across origins, so the panel keeps one). Some sites refuse to be
 * shown inside another app; the panel says so and offers to open them in the
 * person's own browser. The desktop app shows each tab as a real browser view laid over the panel (W6-24: the page loads like a tab, keeps
 * its sign-in, and cannot see Bunny's own cookies); the iframe is what the web build uses.
 */
import { sendJSON } from './api.js';

const $ = (id) => document.getElementById(id);

function normaliseUrl(raw, { search = true } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (/^(https?:|about:|blob:|data:|bunny-artifact:)/i.test(text)) return text;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(text)) return `https://${text}`;
  if (!search) return ''; // a call from the assistant: a file path or a bare word is not a web search (v0.1.20)
  return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`;
}

const isArtifact = (url) => String(url).startsWith('bunny-artifact:');
/** The address an artifact has outside the panel: what Copy link and "open in your browser" give. */
const outside = (url) => (isArtifact(url) ? `${location.origin}/api/artifacts/${url.slice('bunny-artifact://'.length, -1)}/raw` : url);

function label(url) {
  if (!url) return 'New tab';
  if (isArtifact(url)) return 'Artifact';
  if (url.startsWith('blob:')) return 'HTML file';
  try { return new URL(url).host || url; } catch { return url; }
}

/**
 * Is anything answering at this address? A no-cors request resolves for any answer (even an error page)
 * and rejects only when the connection itself fails, which is exactly "the server is not running".
 */
export async function reachable(url, ms = 2500) {
  if (!/^https?:/i.test(url)) return true;
  try { if (new URL(url).origin === location.origin) return true; } catch { return true; } // Bunny's own address: it is up (it is serving this page)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function initBrowserPane({ getFolder, runInTerminal, getChatId = () => null }) {
  const host = $('browser-tabs-content');
  if (!host) return null;
  let tabs = [];
  let active = null;
  let nextId = 1;
  // W6-24: in the desktop app each tab is a view the main process lays over this panel; here its place in the page is an empty box.
  const bridge = typeof window.bunnyDesktop?.browserView?.send === 'function' ? window.bunnyDesktop.browserView : null;
  const OVERLAY = '[role=dialog]:not([hidden]), .modal-backdrop:not([hidden]), .settings-backdrop:not([hidden]), .menu:not([hidden]), .popover:not([hidden]), #slash:not([hidden])';
  let syncQueued = false;
  const lastSent = new Map(); // tab name -> the last rect text sent, so an unchanged panel sends nothing

  /** Tell the main process where the panel is: the active tab's view over it, every other view hidden. A view sits above the page, so it steps aside for a menu or dialog that would overlap it. */
  function syncViews() {
    if (!bridge || syncQueued) return;
    syncQueued = true;
    requestAnimationFrame(() => {
      syncQueued = false;
      for (const t of tabs) {
        const name = t.frame.name;
        let rect = { x: 0, y: 0, width: 0, height: 0 };
        let visible = false;
        if (t.id === active && !t.frame.hidden && t.history[t.index]) {
          const r = t.frame.getBoundingClientRect();
          rect = { x: r.left, y: r.top, width: r.width, height: r.height };
          const covered = [...document.querySelectorAll(OVERLAY)].some((o) => {
            const b = o.getBoundingClientRect();
            return b.width > 0 && b.height > 0 && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
          });
          visible = r.width >= 4 && r.height >= 4 && !covered;
        }
        const key = `${visible}|${Math.round(rect.x)}|${Math.round(rect.y)}|${Math.round(rect.width)}|${Math.round(rect.height)}`;
        if (lastSent.get(name) === key) continue;
        lastSent.set(name, key);
        bridge.send({ op: 'rect', tab: name, rect, visible });
      }
    });
  }

  const current = () => tabs.find((t) => t.id === active);
  const titles = new Map(); // an artifact's address -> its title, shown in place of the address
  const shownName = (tab, url) => (isArtifact(url) ? `Artifact: ${titles.get(url) ?? ''}`.replace(/: $/, '') : null);

  function paintTabs() {
    const bar = $('browser-tabbar');
    bar.replaceChildren();
    for (const tab of tabs) {
      const b = document.createElement('div');
      b.className = `browser-tab${tab.id === active ? ' is-active' : ''}`;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(tab.id === active));
      const name = document.createElement('button');
      name.className = 'browser-tab-name';
      name.textContent = shownName(tab, tab.history[tab.index]) ?? label(tab.history[tab.index]);
      name.title = tab.history[tab.index] || 'New tab';
      name.addEventListener('click', () => select(tab.id));
      const close = document.createElement('button');
      close.className = 'browser-tab-close';
      close.textContent = '×';
      close.setAttribute('aria-label', 'Close tab');
      close.addEventListener('click', (e) => { e.stopPropagation(); closeTab(tab.id); });
      b.append(name, close);
      bar.append(b);
    }
    const add = document.createElement('button');
    add.className = 'icon-btn browser-new';
    add.textContent = '＋';
    add.setAttribute('aria-label', 'New tab');
    add.addEventListener('click', () => newTab());
    bar.append(add);
  }

  function paintBar() {
    const tab = current();
    const url = tab?.history[tab.index] ?? '';
    $('browser-url').value = url.startsWith('blob:') ? (tab.fileName ?? 'HTML file') : shownName(tab, url) ?? url;
    $('browser-back').disabled = !tab || tab.index <= 0;
    $('browser-forward').disabled = !tab || tab.index >= tab.history.length - 1;
    $('browser-reload').disabled = !url;
    for (const t of tabs) t.frame.hidden = t.id !== active || !t.history[t.index];
    const empty = !url;
    $('browser-empty').hidden = !empty;
    $('browser-blocked').hidden = true;
    if (empty) paintDevServer();
    syncViews();
  }

  // Shown in place of the browser's own error page when nothing answers at the address.
  function unreachableNote() {
    let note = $('browser-unreachable');
    if (!note) {
      note = document.createElement('div');
      note.id = 'browser-unreachable';
      note.className = 'browser-blocked';
      note.setAttribute('role', 'status');
      note.hidden = true;
      const text = document.createElement('p');
      const retry = document.createElement('button');
      retry.className = 'btn btn-sm';
      retry.textContent = 'Try again';
      retry.addEventListener('click', () => { const t = current(); if (t) show(t); });
      note.append(text, retry);
      host.append(note);
    }
    return note;
  }

  async function checkReachable(tab) {
    const url = tab.history[tab.index];
    const note = unreachableNote();
    if (!url || !/^https?:/i.test(url)) { note.hidden = true; return true; }
    const ok = await reachable(url);
    if (tab.history[tab.index] !== url || tab.id !== active) return ok; // the person moved on
    note.hidden = ok;
    if (!ok) note.firstChild.textContent = `Could not reach ${url}. Nothing is answering there: the server may not be running yet.`;
    return ok;
  }

  function show(tab) {
    const url = tab.history[tab.index];
    tab.frame.hidden = !url || tab.id !== active;
    if (bridge) {
      // a view loads the address only when it is a new one (selecting a tab again must not reload it)
      if (url && tab.shown !== url) {
        tab.shown = url;
        // an address the panel will not open (Bunny itself, or not a web address) says so, instead of leaving an empty tab
        tab.sent = Promise.resolve(bridge.send({ op: 'navigate', tab: tab.frame.name, url }));
        tab.sent.then((answer) => {
          if (!answer || answer.ok !== false || tab.id !== active) return;
          const note = unreachableNote();
          note.hidden = false;
          note.firstChild.textContent = answer.reason === 'own' ? 'This address is Bunny itself, so it is not opened here.' : 'Only web addresses (http or https) can be opened here.';
          tab.frame.hidden = true;
        }).catch(() => {});
      }
    } else if (url) tab.frame.src = url;
    unreachableNote().hidden = true;
    paintTabs();
    paintBar();
    if (url) checkReachable(tab);
  }

  function newTab(url = '') {
    const frame = document.createElement(bridge ? 'div' : 'iframe');
    frame.className = 'browser-frame';
    if (!bridge) frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads');
    frame.title = 'Browser tab';
    frame.hidden = true;
    const tab = { id: nextId++, frame, history: url ? [url] : [''], index: 0 };
    // The desktop app finds the frame by this name when the model works the page.
    frame.name = `bunny-tab-${tab.id}`;
    host.append(frame);
    if (bridge) tab.made = Promise.resolve(bridge.send({ op: 'open', tab: frame.name }));
    else frame.addEventListener('load', () => checkBlocked(tab));
    tabs.push(tab);
    active = tab.id;
    show(tab);
    return tab;
  }

  function select(id) { active = id; const tab = current(); if (tab) show(tab); }

  function closeTab(id) {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return;
    if (tab.history[tab.index]?.startsWith('blob:')) URL.revokeObjectURL(tab.history[tab.index]);
    if (bridge) { bridge.send({ op: 'close', tab: tab.frame.name }); lastSent.delete(tab.frame.name); }
    tab.frame.remove();
    tabs = tabs.filter((t) => t.id !== id);
    if (!tabs.length) { newTab(); return; }
    if (active === id) active = tabs.at(-1).id;
    show(current());
  }

  /** The person typed or pasted an artifact's address: the app says whether it may open, and where. */
  async function openArtifact(artifactId) {
    try {
      const { url, title } = await sendJSON(`/api/artifacts/${artifactId}/panel`, 'POST', { sessionId: getChatId() });
      titles.set(url, title);
      navigate(url);
    } catch (err) {
      const note = unreachableNote();
      note.hidden = false;
      note.firstChild.textContent = String(err?.message ?? 'No such artifact');
    }
  }

  function navigate(raw) {
    const text = String(raw ?? '').trim();
    if (/^Artifact(:|$)/.test(text) && isArtifact(current()?.history[current().index] ?? '')) return show(current()); // Enter on the name in the bar
    const own = `${location.origin}/api/artifacts/`;
    const pasted = bridge && text.startsWith(own) ? /^([a-f0-9-]{36})\/raw$/.exec(text.slice(own.length))?.[1] : null;
    if (pasted) return void openArtifact(pasted);
    const url = normaliseUrl(raw);
    if (!url) return;
    const tab = current() ?? newTab();
    tab.history = tab.history.slice(0, tab.index + 1).filter(Boolean);
    tab.history.push(url);
    tab.index = tab.history.length - 1;
    show(tab);
  }

  // A cross-origin page that refused to be framed leaves an empty, unreadable frame.
  // Same-origin pages are readable; for others we can only hint after load.
  function checkBlocked(tab) {
    if (tab.id !== active) return;
    let blank = false;
    try {
      const doc = tab.frame.contentDocument;
      blank = Boolean(doc && doc.location.href === 'about:blank' && tab.history[tab.index] !== 'about:blank');
    } catch { blank = false; } // cross-origin and loaded: fine
    $('browser-blocked').hidden = !blank;
  }

  async function paintDevServer() {
    const card = $('browser-devserver');
    card.hidden = true;
    const folder = getFolder();
    if (!folder) return;
    try {
      const { devServer } = await sendJSON('/api/folder/devserver', 'POST', { folder });
      if (!devServer || !$('browser-empty') || $('browser-empty').hidden) return;
      $('devserver-port').textContent = `port ${devServer.port}${devServer.running ? ' · running' : devServer.otherSite ? ' · another site answers there' : ''}`;
      $('devserver-command').textContent = devServer.command;
      const use = $('devserver-use');
      use.textContent = devServer.running ? 'Open it' : 'Run and open';
      use.onclick = async () => {
        if (!devServer.running) {
          await runInTerminal(devServer.command);
          use.textContent = 'Starting…';
          // Open it when something answers on the port, not after a guess: wait up to 40 seconds.
          const address = `http://localhost:${devServer.port}`;
          const until = Date.now() + 40_000;
          while (Date.now() < until && !(await reachable(address, 1500))) await new Promise((r) => setTimeout(r, 800));
          if (await reachable(address, 1500)) navigate(address);
          else use.textContent = 'Not answering yet: check the Terminal';
        } else {
          navigate(`http://localhost:${devServer.port}`);
        }
      };
      card.hidden = false;
    } catch { /* no folder access: no card */ }
  }

  function closeMenu() { const menu = $('browser-menu'); menu.hidden = true; menu.style.translate = ''; $('browser-more').setAttribute('aria-expanded', 'false'); }
  /** Keep the open menu inside the window: at a narrow width it would reach past the edge. */
  function keepMenuInside() {
    const menu = $('browser-menu');
    menu.style.translate = '';
    const box = menu.getBoundingClientRect();
    const margin = 8;
    if (box.left < margin) menu.style.translate = `${Math.round(margin - box.left)}px 0`;
    else if (box.right > window.innerWidth - margin) menu.style.translate = `${Math.round(window.innerWidth - margin - box.right)}px 0`;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('browser-menu').hidden) { closeMenu(); $('browser-more').focus(); } });

  // ---- controls ----
  $('browser-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') navigate(e.target.value); });
  $('browser-go')?.addEventListener('click', () => navigate($('browser-url').value));
  $('browser-back').addEventListener('click', () => { const t = current(); if (t && t.index > 0) { t.index -= 1; show(t); } });
  $('browser-forward').addEventListener('click', () => { const t = current(); if (t && t.index < t.history.length - 1) { t.index += 1; show(t); } });
  $('browser-reload').addEventListener('click', () => {
    const t = current();
    if (!t) return;
    if (bridge) { bridge.send({ op: 'reload', tab: t.frame.name }); return; }
    t.frame.src = 'about:blank';
    setTimeout(() => show(t), 30);
  });
  $('browser-more').addEventListener('click', (e) => {
    e.stopPropagation();
    const menu = $('browser-menu');
    menu.hidden = !menu.hidden;
    $('browser-more').setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) keepMenuInside(); else menu.style.translate = '';
    const url = current()?.history[current().index] ?? '';
    for (const item of menu.querySelectorAll('[data-needs-url]')) item.classList.toggle('is-disabled', !url || url.startsWith('blob:'));
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#browser-menu, #browser-more')) closeMenu(); });
  $('browser-menu').addEventListener('click', async (e) => {
    const item = e.target.closest('[data-browser]');
    if (!item || item.classList.contains('is-disabled')) return;
    const tab = current();
    const url = tab?.history[tab.index] ?? '';
    closeMenu();
    if (item.dataset.browser === 'external') window.open(outside(url), '_blank', 'noopener');
    if (item.dataset.browser === 'copy') await navigator.clipboard?.writeText(outside(url)).catch(() => {});
    if (item.dataset.browser === 'file') $('browser-file').click();
    if (item.dataset.browser === 'clear' && tab) { tab.history = [tab.history[tab.index]].filter(Boolean); tab.index = Math.max(0, tab.history.length - 1); show(tab); }
  });
  $('browser-blocked-open')?.addEventListener('click', () => { const t = current(); if (t) window.open(t.history[t.index], '_blank', 'noopener'); });
  $('browser-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const blob = new Blob([await file.text()], { type: 'text/html' });
    const tab = current() ?? newTab();
    tab.fileName = file.name;
    navigate(URL.createObjectURL(blob));
  });

  // ---- the model working the page (desktop app only past this panel's own origin) ----
  const desktop = () => (typeof window.bunnyDesktop?.browserAct === 'function' ? window.bunnyDesktop : null);

  function loaded(tab, ms = 20_000) {
    return new Promise((resolve) => {
      if (bridge) { // the view says when it has stopped loading
        const timer = setTimeout(() => { tab.waiting = tab.waiting.filter((w) => w !== done); resolve(); }, ms);
        const done = () => { clearTimeout(timer); setTimeout(resolve, 300); };
        tab.waiting = [...(tab.waiting ?? []), done];
        return;
      }
      const done = () => { clearTimeout(timer); tab.frame.removeEventListener('load', done); setTimeout(resolve, 300); };
      const timer = setTimeout(done, ms);
      tab.frame.addEventListener('load', done);
    });
  }

  /** A click inside the page moved it somewhere: keep the address bar and history true. */
  function syncUrl(tab, url) {
    if (!url || url === 'about:blank' || url === tab.history[tab.index] || tab.history[tab.index]?.startsWith('blob:')) return;
    tab.history = tab.history.slice(0, tab.index + 1).filter(Boolean);
    tab.history.push(url);
    tab.index = tab.history.length - 1;
    tab.shown = url; // the view is already there: selecting the tab must not load it again
    paintTabs();
    paintBar();
  }

  /** The panel would not open the address: the tab goes back to what it shows, and the reason is the answer. */
  function refused(tab, answer) {
    for (const w of tab.waiting ?? []) w();
    tab.waiting = [];
    tab.history.splice(tab.index, 1);
    tab.index = Math.max(0, tab.index - 1);
    if (!tab.history.length) tab.history = [''];
    tab.shown = tab.history[tab.index] || undefined; // the view never left that page
    unreachableNote().hidden = true;
    paintTabs();
    paintBar();
    if (answer.reason === 'own') return { error: 'That address is Bunny AI itself, which the browser panel does not open. Nothing was opened.' };
    if (answer.reason === 'scheme') return { error: 'Only http and https pages can be opened. Nothing was opened.' };
    return { error: `The browser panel could not open the page: ${String(answer.error ?? 'it was refused').slice(0, 200)} Nothing was opened.` };
  }

  async function act(action, args = {}) {
    const bridge = desktop();
    if (action === 'open') {
      const url = normaliseUrl(args.url, { search: false });
      if (!/^https?:/i.test(url) && !isArtifact(url)) return { error: 'Only http and https pages can be opened.' };
      if (isArtifact(url) && !bridge) return { error: 'Opening an artifact in the browser panel needs the Bunny AI desktop app.' };
      const tab = current() ?? newTab();
      const ready = loaded(tab);
      tab.shown = undefined; // opening loads the page, also when the tab already has that address
      tab.sent = null;
      tab.failure = null;
      navigate(url);
      if (bridge) { // the desktop app answers at once when it will not open something
        for (const answer of [await tab.made, await tab.sent]) if (answer?.ok === false) return refused(tab, answer);
      }
      await ready;
      if (!(await reachable(url))) return { error: `Could not reach ${url}: nothing is answering there. Start the server first (start_process), wait for it to print its address, then open it again.` };
      if (tab.failure !== null) return { error: `Could not load ${url}: ${tab.failure || 'the page did not load'}.` };
      if (!bridge) return { note: `Opened ${url} in the browser panel. Reading and clicking pages needs the desktop app; use read_url to read it.` };
      action = 'read';
    } else if (action === 'back') {
      const tab = current();
      if (!tab || tab.index <= 0) return { error: 'There is no earlier page in this tab.' };
      const ready = loaded(tab);
      tab.index -= 1;
      show(tab);
      await ready;
      if (!bridge) return { note: 'Went back.' };
      action = 'read';
    }
    if (action === 'compare') { // W6-11: two pages photographed off screen; it needs no open tab
      if (!bridge) return { error: 'Comparing pages needs the Bunny AI desktop app.' };
      return await bridge.browserAct('bunny-compare', 'compare', args);
    }
    const tab = current();
    if (!tab?.history[tab.index]) return { error: 'No page is open in the browser panel. Use browser_open first.' };
    if (!bridge) return { error: 'Working inside pages needs the Bunny AI desktop app.' };
    const answer = await bridge.browserAct(tab.frame.name, action, args);
    if (answer?.page?.url) syncUrl(tab, answer.page.url);
    return answer;
  }

  // ---- the views' own news (desktop app) ----
  if (bridge) {
    const tabNamed = (name) => tabs.find((t) => t.frame.name === name);
    bridge.onEvent((e) => {
      const tab = tabNamed(e.tab);
      if (e.event === 'new-tab') { newTab(e.url); return; } // a page that wanted a new window gets a new tab here
      if (!tab) return;
      if (e.event === 'failed') { // whoever waits for this load is told now
        tab.failure = String(e.description ?? '');
        const waiters = tab.waiting ?? []; tab.waiting = []; for (const w of waiters) w();
      }
      if (e.event === 'navigated') { syncUrl(tab, e.url); if (tab.id === active) unreachableNote().hidden = true; }
      if (e.event === 'title') {
        tab.title = e.title;
        const at = tab.history[tab.index] ?? '';
        if (isArtifact(at)) { if (!titles.has(at)) titles.set(at, String(e.title ?? '').startsWith('bunny-artifact:') ? '' : e.title); paintTabs(); paintBar(); }
      }
      if (e.event === 'loading' && e.loading === false) { const waiters = tab.waiting ?? []; tab.waiting = []; for (const w of waiters) w(); }
      if (e.event === 'navigation-blocked' && tab.id === active) {
        const note = unreachableNote();
        note.hidden = false;
        note.firstChild.textContent = `This page tried to open another address (${e.url}). An artifact may not; to go there, type the address yourself.`;
      }
      if (e.event === 'download-blocked' && tab.id === active) { // a page may not save files by itself: the panel says so
        const note = unreachableNote();
        note.hidden = false;
        note.firstChild.textContent = `This page tried to download ${e.filename ? `"${e.filename}"` : 'a file'}. Downloads from the browser panel are stopped; ask Bunny to fetch it with download_file instead.`;
      }
      if (e.event === 'failed' && tab.id === active) {
        const note = unreachableNote();
        note.hidden = false;
        note.firstChild.textContent = `Could not load ${e.url || 'this page'}: ${e.description || 'the page did not load'}.`;
      }
    });
    // where the panel is: whenever it changes size, appears, hides, or something opens over it
    new ResizeObserver(syncViews).observe(host);
    window.addEventListener('resize', syncViews);
    new MutationObserver(syncViews).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['hidden', 'class', 'open', 'style', 'aria-expanded'] });
    window.addEventListener('pagehide', () => bridge.send({ op: 'closeAll' }));
  }

  newTab();
  return {
    navigate, newTab, act,
    currentUrl: () => current()?.history[current().index] ?? '',
    refresh: () => { if (!current()?.history[current().index]) paintDevServer(); },
  };
}
