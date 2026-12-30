// W6-24: the browser panel's tabs as real browser views (Electron WebContentsView) laid over the panel, instead of iframes.
//
// Why: a site in an iframe can refuse to be framed, frame-bust, and loses its sign-in (third-party cookies in a frame are blocked).
// A view is a top-level page: it loads like a browser tab, and keeps its cookies in a partition of its own, `persist:bunny-browser`,
// which Bunny's own pages never share (and the reverse).
//
// What a view is allowed to be (Security's rules, 2026-11-17):
//  - sandboxed, no Node, no preload, no webview tag; web security on; dialogs are the safe kind;
//  - it can load only http(s) pages, and never Bunny's own server (its port on this PC): not by address, not by redirect, not by window.open,
//    and no request from a panel page may reach that port (the partition cancels it, for every kind of request);
//  - a link that wants a new window becomes a new tab in the panel, never a new app window;
//  - it asks for nothing (camera, location, devices...) and is told no; a download is stopped and the panel says so;
//  - only Bunny's own page, in a Bunny window, may command a view, and only the views that page opened.
import { controlView } from './browserAgent.js';
import { pixelDifference, fitBitmap, sideBySide, describeScore } from './pageCompare.js';
import { isBunnyOwn, isRuntimeAddress, isReservedAddressResolved } from '../src/server/ownAddress.js';
import { isLocalHost } from '../src/server/capture.js';
import { scrubPageLine, screenshotFull } from '../src/server/browserTools.js';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isPrivateAddress } from '../src/server/download.js';

/** A page on this computer or a private network (an address, localhost, or a name that only a network inside a building answers to). */
/**
 * W6-11 (Security LOW): the host TEXT is not enough (192.168.1.1.nip.io is a public name that answers with a private address). A name is resolved and every address it gives is checked,
 * so the check is on what the window would connect to. (A name that changes its answer between this check and the connection is the one case left; the windows have no cookies
 * and no storage, and see only what they fetch.)
 */
export async function isLanAddressResolved(url, resolve = (host) => lookup(host, { all: true })) {
  if (isLanAddress(url)) return true;
  try {
    const host = new URL(String(url)).hostname.replace(/^\[|\]$/g, '');
    if (/^[0-9.]+$/.test(host) || host.includes(':')) return false; // an address, already judged above
    const answers = await resolve(host);
    return answers.length === 0 || answers.some((a) => isPrivateAddress(a.address));
  } catch { return true; } // a name that cannot be resolved is not fetched
}
export const isLanAddress = (url) => {
  try {
    const host = new URL(String(url)).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return isLocalHost(host) || /[.](local|lan|internal|home|corp|intranet|localdomain)$/.test(host) || (!host.includes('.') && !host.includes(':'));
  } catch { return true; }
};

export const PARTITION = 'persist:bunny-browser';

/** SIGN-IN-ONCE: how long a cookie that the site meant to end with the window is kept, like a browser's "continue where you left off". */
export const SESSION_COOKIE_DAYS = 30;

/**
 * SIGN-IN-ONCE: cookies without an expiry ("session cookies") are dropped by Electron when the app closes, so a site that signs in with one asks for the
 * password again after every restart. A browser that continues where it left off keeps them. Every session cookie the panel's partition receives is set
 * again with an expiry, so it is written to disk like any other. Only the panel's own partition is given here (never Bunny's own session), and the
 * person can end it all with "Clear browsing data". Returns the function that stops it (for tests).
 * @param {{ cookies: { on: Function, set: Function, removeListener?: Function } }} ses  the panel's session
 */
export function keepSessionCookies(ses, { days = SESSION_COOKIE_DAYS, now = () => Date.now(), topSites = () => [] } = {}) {
  const onChanged = (_event, cookie, _cause, removed) => {
    if (removed || !cookie?.session || !cookie.name) return; // a deleted cookie stays deleted; a cookie that already has an expiry is kept by Electron itself
    // CHIPS (partitioned) cookies belong to one top-level site and are set by an embedded third party. Electron's cookies.set cannot carry the partition (and its cookie object
    // does not say which cookies have one), so setting one again would turn it into a cookie every site can read. A partitioned cookie is always Secure and SameSite=None, so a cookie
    // of that shape is kept only when it is the page the person is on: its host IS a top-level page the panel loaded, or its domain is a parent of one (.example.com for www.example.com).
    // No "same site" guess is made (sibling sites such as foo.github.io and bar.github.io are different sites). A single sign-on cookie is kept because the sign-in page itself is
    // a top-level navigation. An embedded third party's cookie is left alone: it ends with the window, as before.
    if (cookie.partitionKey) return;
    if (cookie.secure && cookie.sameSite === 'no_restriction') {
      const domain = String(cookie.domain ?? '').replace(/^\./, '').toLowerCase();
      if (!domain || ![...topSites()].some((h) => { const top = String(h).toLowerCase(); return top === domain || top.endsWith(`.${domain}`); })) return;
    }
    const host = String(cookie.domain ?? '').replace(/^\./, '');
    if (!host) return;
    const details = {
      url: `${cookie.secure ? 'https' : 'http'}://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}${cookie.path || '/'}`,
      name: cookie.name, value: cookie.value, path: cookie.path || '/',
      secure: Boolean(cookie.secure), httpOnly: Boolean(cookie.httpOnly),
      ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
      ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {}),
      expirationDate: Math.floor(now() / 1000) + days * 86_400,
    };
    Promise.resolve(ses.cookies.set(details)).catch(() => { /* a cookie that cannot be kept ends with the window, as before */ });
  };
  ses.cookies.on('changed', onChanged);
  return () => ses.cookies.removeListener?.('changed', onChanged);
}
const TAB = /^bunny-tab-\d+$/;
const MAX_VIEWS = 12;
const MAX_PROBLEMS = 20; // G1: what a page reports about itself, kept since its last load: at most this many lines of this many characters
const PROBLEM_CHARS = 200;
const FULL_PAGE_CAP = 6000; // G2: the tallest whole-page picture, in page pixels
const FULL_PICTURE_BYTES = 4.5 * 1024 * 1024; // a picture bigger than this (as base64, about 3.4 MB of picture) is taken again at half size: some providers allow about 5 MB an image, and the answer to the server may not pass 12 MB
const ISOLATED_WORLD = 1999; // the page cannot redefine the functions the model's actions use

/** Only http and https may be loaded or navigated to: never file:, javascript:, data:, blob:, chrome:, devtools:, view-source: ... */
export function allowedUrl(value) {
  try { const u = new URL(String(value)); return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password; } catch { return false; }
}

// One definition of Bunny's own server for the app and the panel (src/server/ownAddress.js).
export { isBunnyOwn };

/** A page of the panel may be loaded as a page: http(s), and not Bunny itself. */
export const loadable = (url, ownPort) => allowedUrl(url) && !isBunnyOwn(url, ownPort) && !isRuntimeAddress(url); // and never the model runtime's port (LM-17)

// An artifact of a chat is shown at bunny-artifact://<its id>/, answered here from memory, so the panel never has to load Bunny's own server.
// The page is sandboxed into an origin of its own: no cookies, storage, connections, form posts or frames. https scripts, styles and pictures load.
const ARTIFACT_URL = /^bunny-artifact:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/$/;
export const artifactId = (url) => (ARTIFACT_URL.test(String(url ?? '')) ? String(url).slice('bunny-artifact://'.length, -1) : null);
const ARTIFACT_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "sandbox allow-scripts allow-forms; connect-src 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; worker-src 'none'",
};

/**
 * May this request leave a panel page? Pages need http(s) and websockets, and small inline things (data: and blob: images, fonts...);
 * a TOP-LEVEL page or frame must be http(s). Nothing may reach Bunny's own port, and nothing may be file:, chrome:, devtools:, view-source: ...
 */
export function requestAllowed({ url, resourceType }, ownPort) {
  let u;
  try { u = new URL(String(url)); } catch { return false; }
  if (isBunnyOwn(url, ownPort) || isRuntimeAddress(url)) return false;
  const isPage = resourceType === 'mainFrame' || resourceType === 'subFrame';
  if (isPage) return (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password;
  return ['http:', 'https:', 'ws:', 'wss:', 'data:', 'blob:'].includes(u.protocol);
}

/**
 * Is this IPC message from Bunny's own page, in a Bunny window? (The panel's own views are never allowed to command anything.)
 * @param {{sender: object, senderFrame?: object}} event
 * @param {(url: string) => boolean} isOwn
 * @param {(sender: object) => object | null} windowOf  the Bunny window that has this page as its own web contents, or null
 */
export function senderAllowed(event, isOwn, windowOf) {
  const sender = event?.sender;
  const frame = event?.senderFrame;
  if (!sender || !frame) return false;
  if (!windowOf(sender)) return false; // not the page of a Bunny window (a view, a pop-up, anything else)
  if (frame !== sender.mainFrame) return false; // not a frame inside the page
  return isOwn(String(frame.url ?? ''));
}

/**
 * @param {object} o
 * @param {Function} o.WebContentsView  Electron's class (a fake in tests)
 * @param {object} o.session            Electron's session module (fromPartition)
 * @param {(sender: object) => object | null} o.getWindow  the Bunny window of a page (has contentView, getContentBounds)
 * @param {() => string | number | null} o.getOwnPort  the port of Bunny's own server
 */
export function createBrowserViews({ WebContentsView, session, getWindow, getOwnPort = () => null, siteAllows = () => true, BrowserWindow = null, nativeImage = null, resolveName = (host) => lookup(host, { all: true }), debuggerTimeoutMs = 15_000, artifactPage = async () => null }) {
  const views = new Map(); // tab name -> { view, owner, window, visible }
  const watched = new WeakSet(); // pages already watched for leaving
  let partitionReady = false;
  const topHosts = new Set(); // SIGN-IN-ONCE: the sites of the top-level pages the panel has loaded (newest last)
  const noteTop = (url) => { try { const h = new URL(String(url)).hostname; if (h) { topHosts.delete(h); topHosts.add(h); if (topHosts.size > 50) topHosts.delete(topHosts.values().next().value); } } catch { /* not an address */ } };
  const ownPort = () => String(getOwnPort() ?? '');

  function prepareSession() {
    if (partitionReady) return;
    const ses = session.fromPartition(PARTITION);
    // The page asks for nothing: no camera, microphone, location, notifications, clipboard, MIDI, devices, screen capture...
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    for (const picker of ['select-hid-device', 'select-serial-port', 'select-usb-device']) {
      ses.on?.(picker, (event, _details, callback) => { event.preventDefault?.(); callback?.(''); });
    }
    ses.protocol?.handle('bunny-artifact', async (request) => {
      const id = request.method === 'GET' ? artifactId(request.url) : null;
      const html = id ? await Promise.resolve(artifactPage(id)).catch(() => null) : null;
      return typeof html === 'string' ? new Response(html, { headers: ARTIFACT_HEADERS }) : new Response('', { status: 404 });
    });
    // Every request of a panel page: only what a page may fetch, and never Bunny's own server.
    // PG1-c: and the person's website rules, for EVERY request (frames, scripts, fetch and XHR, images), not only the address the tab was sent to.
    ses.webRequest?.onBeforeRequest(async (details, callback) => {
      if (String(details.url).startsWith('bunny-artifact:')) { // only the page of a tab Bunny's own window sent there
        callback({ cancel: !(details.resourceType === 'mainFrame' && [...views.values()].some((e) => e.artifact === details.url && e.view.webContents.id === details.webContentsId)) });
        return;
      }
      if (!requestAllowed(details, ownPort()) || !siteAllows(details)) { callback({ cancel: true }); return; }
      callback({ cancel: await isReservedAddressResolved(details.url) }); // LM-17: a name that resolves to this PC's loopback, at Bunny's or the runtime's port, is refused too
    });
    // G1: a script, picture or style sheet that did not load (a refused connection, a name that does not resolve) or that answered with an error status never reaches the page's console, so the panel's own
    // session reports it. Matched to the view by its web contents; an aborted request (the page moved on) is not a failure.
    const viewOf = (id) => [...views.values()].find((e) => e.view.webContents?.id === id);
    ses.webRequest?.onErrorOccurred?.((details) => {
      if (!details || details.error === 'net::ERR_ABORTED' || details.error === 'net::ERR_BLOCKED_BY_CLIENT' || !loadable(String(details.url ?? ''), ownPort())) return; // Bunny's own refusals and its own addresses are not the page's news
      viewOf(details.webContentsId)?.note?.(`Could not load ${String(details.url ?? '')}: ${String(details.error ?? 'failed').replace(/^net::/, '')}`);
    });
    ses.webRequest?.onCompleted?.((details) => {
      if (!details || !(details.statusCode >= 400) || !loadable(String(details.url ?? ''), ownPort())) return;
      viewOf(details.webContentsId)?.note?.(`${String(details.url ?? '')} answered ${Number(details.statusCode)}${details.resourceType && details.resourceType !== 'mainFrame' ? ` (${String(details.resourceType).slice(0, 20)})` : ''}`);
    });
    // No silent downloads: stopped, and the panel says so (the model can use download_file).
    ses.on?.('will-download', (event, item, contents) => {
      event.preventDefault?.();
      try { item.cancel?.(); } catch { /* nothing to cancel */ }
      const entry = [...views.entries()].find(([, e]) => e.view.webContents === contents);
      if (entry) emit(entry[1], entry[0], { event: 'download-blocked', filename: String(item?.getFilename?.() ?? '').slice(0, 120) });
    });
    if (ses.cookies?.on) keepSessionCookies(ses, { topSites: () => topHosts }); // SIGN-IN-ONCE: this partition only
    partitionReady = true;
  }

  /** The panel's sign-ins and cookies, site storage and cache are all removed: this partition only, never Bunny's own session. */
  async function clearBrowsingData() {
    try {
      const ses = session.fromPartition(PARTITION);
      await ses.clearStorageData();
      await ses.clearCache?.();
      return { ok: true };
    } catch (err) { return { ok: false, error: String(err?.message ?? err) }; }
  }

  const isView = (contents) => [...views.values()].some((e) => e.view.webContents === contents);
  /** main.js's own guard must not run on these pages (it sends every link to the person's browser). */
  const ownsSession = (ses) => Boolean(ses) && ses === session.fromPartition(PARTITION);

  function emit(entry, tab, payload) {
    try { if (!entry.owner.isDestroyed?.()) entry.owner.send('browser:view-event', { tab, ...payload }); } catch { /* the window is gone */ }
  }

  const canBack = (contents) => contents.navigationHistory?.canGoBack?.() ?? contents.canGoBack?.() ?? false;
  const canForward = (contents) => contents.navigationHistory?.canGoForward?.() ?? contents.canGoForward?.() ?? false;

  function wire(entry, tab) {
    const contents = entry.view.webContents;
    // G1: the page's own errors (a thrown error, a script or picture that did not load, a frame that failed) are kept for the model's next read or screenshot. They are the page's words: one flat line each, cut, never run.
    entry.problems = [];
    const note = (text) => {
      const line = scrubPageLine(text, PROBLEM_CHARS); // no query or fragment of an address, nothing secret-shaped
      if (line && entry.problems.length < MAX_PROBLEMS && !entry.problems.includes(line)) entry.problems.push(line);
    };
    entry.note = note;
    // Electron gives one event object (level 'error', message, lineNumber, sourceId); older builds gave (event, level 3, message, line, sourceId)
    contents.on('console-message', (event, level, message, lineNumber, sourceId) => {
      const modern = typeof event?.message === 'string';
      const isError = modern ? event.level === 'error' : Number(level) === 3;
      if (!isError) return;
      const at = scrubPageLine(String((modern ? event.sourceId : sourceId) ?? ''), 400); // the address without its query, before the tail is taken
      const row = modern ? event.lineNumber : lineNumber;
      note(`${modern ? event.message : message}${at ? ` (${at.slice(-80)}${row ? `:${row}` : ''})` : ''}`);
    });
    // a new page has committed (not a download, an empty answer or a blocked address, which never commit; not the error page shown for a page that failed): what the last one said is over
    contents.on('did-navigate', (_event, url, code) => {
      if (/^chrome-error:/i.test(String(url ?? ''))) return;
      entry.problems.length = 0;
      if (entry.artifact && String(url) === entry.artifact) contents.navigationHistory?.clear?.(); // no earlier page for its script to go back to
      if (Number(code) >= 400) note(`${String(url ?? '')} answered ${Number(code)}`); // the page's own answer, noted after the old page's lines are gone
    });
    // A page that wants a new window gets a new tab in the panel (when the address is fine), never a new app window.
    contents.setWindowOpenHandler(({ url }) => {
      if (loadable(url, ownPort())) emit(entry, tab, { event: 'new-tab', url });
      return { action: 'deny' };
    });
    const guardNavigation = (event, url) => {
      // a page of an artifact goes nowhere by itself (a link, a script, a refresh, a form): it could carry typed text out, with the person's sign-ins. Only Bunny's window sends the tab on.
      if (entry.artifact) {
        event.preventDefault();
        const to = scrubPageLine(String(url ?? ''), PROBLEM_CHARS);
        note(`This page tried to open another address, which an artifact may not: ${to}`);
        emit(entry, tab, { event: 'navigation-blocked', url: to });
        return;
      }
      if (!loadable(url, ownPort())) event.preventDefault(); else if (event.isMainFrame !== false) noteTop(url);
    };
    contents.on('will-navigate', guardNavigation);
    contents.on('will-redirect', guardNavigation);
    contents.on('will-frame-navigate', guardNavigation);
    // a page may not lock the panel with "are you sure you want to leave": the leave goes ahead
    contents.on('will-prevent-unload', (event) => event.preventDefault());
    const navigated = (url) => emit(entry, tab, { event: 'navigated', url, title: contents.getTitle?.() ?? '', canGoBack: canBack(contents), canGoForward: canForward(contents) });
    contents.on('did-navigate', (_e, url) => { noteTop(url); navigated(url); });
    contents.on('did-navigate-in-page', (_e, url, isMainFrame) => { if (isMainFrame !== false) navigated(url); });
    contents.on('page-title-updated', (_e, title) => emit(entry, tab, { event: 'title', title: String(title ?? '').slice(0, 200) }));
    contents.on('did-start-loading', () => emit(entry, tab, { event: 'loading', loading: true }));
    contents.on('did-stop-loading', () => emit(entry, tab, { event: 'loading', loading: false }));
    // -3 is "aborted": the page moved on before it finished, which is not a failure.
    contents.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (code !== -3) note(`Could not load ${String(url ?? '').slice(0, 120)}: ${description}`);
      if (isMainFrame && code !== -3) emit(entry, tab, { event: 'failed', url: String(url ?? ''), code, description: String(description ?? '') });
    });
    contents.on('select-bluetooth-device', (event, _devices, callback) => { event.preventDefault?.(); callback?.(''); });
  }

  function own(sender, tab) {
    const entry = views.get(tab);
    return entry && entry.owner === sender ? entry : null;
  }

  /** Where the panel is, in the page's pixels, to window pixels inside the window's content area: whole numbers, never outside it. */
  function clamp(sender, win, rect) {
    const zoom = sender.getZoomFactor?.() ?? 1;
    const bounds = win.getContentBounds();
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const edge = (start, size, limit) => { // the part of [start, start + size] that is inside [0, limit]
      const from = Math.max(0, Math.min(Math.round(num(start) * zoom), limit));
      const to = Math.max(0, Math.min(Math.round((num(start) + Math.max(0, num(size))) * zoom), limit));
      return [from, Math.max(0, to - from)];
    };
    const [x, width] = edge(rect.x, rect.width, bounds.width);
    const [y, height] = edge(rect.y, rect.height, bounds.height);
    return { x, y, width, height };
  }

  function drop(tab) {
    const entry = views.get(tab);
    if (!entry) return;
    views.delete(tab);
    try { entry.window?.contentView?.removeChildView?.(entry.view); } catch { /* already off */ }
    try { entry.view.webContents.close?.(); } catch { /* already closed */ }
  }

  /**
   * One command from Bunny's page. `sender` is the page's webContents (main.js has already checked it is Bunny's own page in a Bunny window).
   * @returns {{ok: boolean, error?: string}}
   */
  function handle(sender, msg) {
    const op = String(msg?.op ?? '');
    const win = getWindow(sender);
    if (!win) return { ok: false, error: 'No window.' };
    if (op === 'clearData') return clearBrowsingData(); // SIGN-IN-ONCE: Settings, "Clear browsing data"
    if (op === 'closeAll') { for (const [tab, e] of [...views]) if (e.owner === sender) drop(tab); return { ok: true }; }
    if (op === 'hideAll') { for (const e of views.values()) if (e.owner === sender) { e.visible = false; e.view.setVisible(false); } return { ok: true }; }
    const tab = String(msg?.tab ?? '');
    if (!TAB.test(tab)) return { ok: false, error: 'Not a browser tab.' };

    if (op === 'open') {
      if (views.has(tab)) return own(sender, tab) ? { ok: true } : { ok: false, error: 'That tab belongs to another page.' };
      if (views.size >= MAX_VIEWS) return { ok: false, error: 'Too many tabs are open.' };
      if (msg.url !== undefined && !loadable(msg.url, ownPort()) && !artifactId(msg.url)) return { ok: false, reason: isBunnyOwn(msg.url, ownPort()) ? 'own' : 'scheme', error: 'Only http and https pages can be opened, and not Bunny AI itself.' };
      prepareSession();
      const view = new WebContentsView({
        webPreferences: {
          partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
          webSecurity: true, allowRunningInsecureContent: false, navigateOnDragDrop: false, safeDialogs: true, spellcheck: true,
        },
      });
      const entry = { view, owner: sender, window: win, visible: false, artifact: artifactId(msg.url) ? String(msg.url) : null };
      views.set(tab, entry);
      wire(entry, tab);
      view.setVisible(false);
      win.contentView.addChildView(view);
      // when Bunny's page goes away (window closed, or the page reloaded or went elsewhere) its views go with it: nothing is left floating over a page that cannot see it
      if (!watched.has(sender)) {
        watched.add(sender);
        const closeOwn = () => { for (const [t, e] of [...views]) if (e.owner === sender) drop(t); };
        sender.once?.('destroyed', () => { watched.delete(sender); closeOwn(); });
        sender.on?.('did-navigate', closeOwn);
      }
      if (msg.url !== undefined && !entry.artifact) noteTop(msg.url);
      if (msg.url !== undefined) view.webContents.loadURL(String(msg.url)).catch(() => {}); // a failure arrives as a did-fail-load event
      return { ok: true };
    }

    const entry = own(sender, tab);
    if (!entry) return { ok: false, error: 'The browser tab is not open.' };
    const contents = entry.view.webContents;

    if (op === 'navigate') {
      const artifact = artifactId(msg.url);
      if (!artifact && !loadable(msg.url, ownPort())) return { ok: false, reason: isBunnyOwn(msg.url, ownPort()) ? 'own' : 'scheme', error: 'Only http and https pages can be opened, and not Bunny AI itself.' };
      entry.artifact = artifact ? String(msg.url) : null;
      if (!artifact) noteTop(msg.url);
      contents.loadURL(String(msg.url)).catch(() => {});
      return { ok: true };
    }
    if (op === 'rect') {
      const next = clamp(sender, win, msg.rect ?? {});
      const show = msg.visible !== false && next.width >= 4 && next.height >= 4;
      entry.view.setBounds(next);
      entry.visible = show;
      entry.view.setVisible(show);
      return { ok: true };
    }
    if (op === 'show' || op === 'hide') { entry.visible = op === 'show'; entry.view.setVisible(entry.visible); return { ok: true }; }
    if (op === 'back') { if (canBack(contents)) { if (contents.navigationHistory?.goBack) contents.navigationHistory.goBack(); else contents.goBack(); } return { ok: true }; }
    if (op === 'forward') { if (canForward(contents)) { if (contents.navigationHistory?.goForward) contents.navigationHistory.goForward(); else contents.goForward(); } return { ok: true }; }
    if (op === 'reload') { contents.reload(); return { ok: true }; }
    if (op === 'stop') { contents.stop(); return { ok: true }; }
    if (op === 'close') { drop(tab); return { ok: true }; }
    return { ok: false, error: 'Unknown command.' };
  }

  /**
   * G2: the whole page as one picture. The page is laid out at the width asked for (its own size, not the panel's), photographed from the top to the bottom (at most FULL_PAGE_CAP pixels), and put back.
   * The commands are fixed; the model sends only true or false. When the debugger cannot be attached (developer tools are open) the ordinary screenshot is taken and the answer says so.
   */
  const within = (promise, what) => {
    let timer;
    return Promise.race([Promise.resolve(promise), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took more than ${Math.round(debuggerTimeoutMs / 1000)} seconds`)), debuggerTimeoutMs); })]).finally(() => clearTimeout(timer));
  };
  /** A picture taken in the page, given up on when the page does not answer (a stuck one must not hold the pictures after it). */
  const shot = async (contents, tab, args) => {
    try { return await within(controlView(contents, tab, 'screenshot', args, ISOLATED_WORLD), 'Taking the picture'); } catch (err) { return { error: `The picture could not be taken: ${String(err?.message ?? err).slice(0, 160)}` }; }
  };
  async function fullPage(entry, tab, args) {
    const contents = entry.view.webContents;
    const wanted = Number(args?.width);
    if (wanted && ![390, 768, 1280].includes(wanted)) return { error: 'width must be 390, 768 or 1280.' };
    const bounds = typeof entry.view.getBounds === 'function' ? entry.view.getBounds() : { width: 1000, height: 800 };
    const width = wanted || Math.min(1280, Math.max(320, Number(bounds.width) || 1000));
    const viewHeight = Math.max(400, Number(bounds.height) || 800);
    const dbg = contents.debugger;
    let attached = false;
    try {
      dbg.attach('1.3');
      attached = true;
    } catch {
      const plain = await shot(contents, tab, { ...args, width: undefined, full: undefined });
      return plain?.note ? { ...plain, note: `${plain.note} (the whole page could not be taken: developer tools are using the page)` } : plain;
    }
    try {
      // mobile: false on purpose: the page is laid out exactly `width` wide (a page with no viewport tag would otherwise be laid out at 980 and scaled)
      await within(dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width, height: viewHeight, deviceScaleFactor: 1, mobile: false }), 'Setting the page width');
      await new Promise((r) => setTimeout(r, 400)); // the page lays out again
      // what only appears when scrolled to has its chance: the page is walked once (a time limit of its own, then the old place is back) before it is looked at and photographed
      let walked = false;
      let unseen = [];
      if (args?.unseen === true) {
        try { walked = (await within(controlView(contents, tab, 'walk', {}, ISOLATED_WORLD), 'Scrolling through the page'))?.walked === true; } catch { walked = false; }
        try { unseen = (await within(controlView(contents, tab, 'unseen', { whole: true }, ISOLATED_WORLD), 'Looking at the page'))?.unseen ?? []; } catch { unseen = []; }
      }
      // measured after the walk: what was revealed may have changed the page's height
      const metrics = await within(dbg.sendCommand('Page.getLayoutMetrics'), 'Measuring the page');
      const total = Math.max(1, Math.ceil(Number(metrics?.cssContentSize?.height ?? metrics?.contentSize?.height) || viewHeight));
      // G4: the facts are measured at this width, as for the width pictures
      let facts = [];
      if (args?.facts === true) { try { facts = (await within(controlView(contents, tab, 'facts', {}, ISOLATED_WORLD), 'Measuring the facts'))?.facts ?? []; } catch { facts = []; } }
      const height = Math.min(total, FULL_PAGE_CAP);
      const take = async (scale) => (await within(dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true, clip: { x: 0, y: 0, width, height, scale } }), 'Taking the picture')).data;
      let data = String(await take(1));
      let half = false;
      if (data.length > FULL_PICTURE_BYTES) { data = String(await take(0.5)); half = true; }
      const cut = total > FULL_PAGE_CAP ? `, cut at ${FULL_PAGE_CAP} of ${total} px (scroll down and take another picture for the rest)` : '';
      return { image: `data:image/png;base64,${data}`, note: `Screenshot taken and shown in the chat. Full page: ${width} x ${height} px${cut}${half ? ', shown at half size because the picture was very large' : ''}${walked ? '. The page was scrolled through once before the picture, so that what appears on scrolling could show' : ''}.`, ...(facts.length ? { facts } : {}), ...(unseen.length ? { unseen } : {}) };
    } catch (err) {
      return { error: `The whole page could not be taken: ${String(err?.message ?? err).slice(0, 160)}` };
    } finally {
      // the size is put back without waiting for the page to answer (a page that hangs must not hold the debugger), and detaching drops the override in any case
      try { Promise.resolve(dbg.sendCommand('Emulation.clearDeviceMetricsOverride')).catch(() => {}); } catch { /* the view is gone */ }
      if (attached) { try { dbg.detach(); } catch { /* already detached */ } }
    }
  }

  /** The model working a page: the same actions as for a frame (read, click, type, scroll, screenshot), run in a world of their own. */
  async function control(sender, tab, action, args) {
    const entry = own(sender, tab);
    if (!entry) return null; // not a view: the caller falls back to the frame
    if (action !== 'screenshot') return controlNow(entry, tab, action, args);
    // one picture at a time per view: a width picture or a whole-page picture changes the page's size while it is taken, so a second one (another chat sharing the panel) waits its turn
    const turn = (entry.queue ?? Promise.resolve()).catch(() => {}).then(() => controlNow(entry, tab, action, args));
    entry.queue = turn.catch(() => {});
    return turn;
  }

  async function controlNow(entry, tab, action, args) {
    // G1: a read or a screenshot also carries what the page reported about itself (nothing is added when it reported nothing)
    const withProblems = (out) => (out && !out.error && entry.problems?.length && (action === 'read' || action === 'screenshot') ? { ...out, problems: [...entry.problems] } : out);
    if (action === 'screenshot' && screenshotFull(args)) return withProblems(await fullPage(entry, tab, args));
    const width = action === 'screenshot' ? Number(args?.width) : 0;
    if (!width) return withProblems(action === 'screenshot' ? await shot(entry.view.webContents, tab, args) : await controlView(entry.view.webContents, tab, action, args, ISOLATED_WORLD));
    // v0.1.20 piece E: the page at a phone, tablet or desktop width: the view's own size is emulated, photographed and put back (never left emulated, even on an error)
    if (![390, 768, 1280].includes(width)) return { error: 'width must be 390, 768 or 1280.' };
    const contents = entry.view.webContents;
    const bounds = typeof entry.view.getBounds === 'function' ? entry.view.getBounds() : { width, height: 800 };
    const height = Math.max(400, Number(bounds.height) || 800);
    try {
      contents.enableDeviceEmulation?.({ screenPosition: width < 700 ? 'mobile' : 'desktop', screenSize: { width, height }, viewPosition: { x: 0, y: 0 }, viewSize: { width, height }, deviceScaleFactor: 0, scale: 1 });
      await new Promise((r) => setTimeout(r, 400)); // the page lays out again
      const out = await shot(contents, tab, { ...args, width: undefined });
      return withProblems(out?.note ? { ...out, note: `${out.note} (page width ${width}px)` } : out);
    } finally { try { contents.disableDeviceEmulation?.(); } catch { /* the view is gone */ } }
  }

  /**
   * W6-11: compare two pages as pictures. Each address is opened in a hidden, off-screen window of the panel's own partition (same request rules as a tab: http(s) only, never Bunny itself),
   * photographed at each width at the same height, and the two pictures are compared pixel by pixel. Needs the Electron classes (a fake in tests).
   * @returns {Promise<{note?: string, image?: string, images?: string[], error?: string}>}
   */
  async function compare(sender, { a, b, widths } = {}) {
    if (!BrowserWindow || !nativeImage) return { error: 'Comparing pages needs the desktop app.' };
    for (const [label, url] of [['first', a], ['second', b]]) {
      if (!loadable(url, ownPort())) return { error: `The ${label} address must be an http or https page, and not Bunny AI itself.` };
    }
    const list = (Array.isArray(widths) && widths.length ? widths : [1280, 390]).map(Number).filter((w) => Number.isFinite(w) && w >= 320 && w <= 1920).slice(0, 3);
    if (!list.length) return { error: 'widths must be between 320 and 1920 pixels.' };
    // W6-11 (Security): the hidden windows share nothing with the panel: a fresh partition in memory (no cookies, no storage, gone with the comparison), and a page on this
    // computer or a private network is refused unless the panel already has that very page open (the person has seen it).
    const openHosts = new Set([...views.values()].filter((e) => e.owner === sender).map((e) => { try { return new URL(e.view.webContents.getURL()).host.toLowerCase(); } catch { return ''; } }));
    for (const [label, url] of [['first', a], ['second', b]]) {
      if ((await isLanAddressResolved(url, resolveName)) && !openHosts.has(new URL(String(url)).host.toLowerCase())) return { error: `The ${label} address is on this computer or a private network. Open that page in the browser panel first (then it can be compared), or compare pages on the internet.` };
    }
    const partition = `bunny-compare-${randomUUID()}`; // no "persist:" prefix: in memory only
    const ses = session.fromPartition(partition);
    ses.setPermissionRequestHandler((_c, _p, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.webRequest?.onBeforeRequest(async (details, callback) => {
      let host = '';
      try { host = new URL(details.url).host.toLowerCase(); } catch { /* refused below */ }
      if (!requestAllowed(details, ownPort()) || !siteAllows(details)) { callback({ cancel: true }); return; }
      const lan = isLanAddress(details.url) || (/^https?:/i.test(details.url) && (await isLanAddressResolved(details.url, resolveName)));
      callback({ cancel: lan && !openHosts.has(host) });
    });
    const HEIGHT = 800;
    const shoot = async (url, width) => {
      const win = new BrowserWindow({
        show: false, width, height: HEIGHT, useContentSize: true, frame: false, skipTaskbar: true, focusable: false,
        webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, webSecurity: true, allowRunningInsecureContent: false, navigateOnDragDrop: false, safeDialogs: true, offscreen: true },
      });
      try {
        const contents = win.webContents;
        contents.setWindowOpenHandler(() => ({ action: 'deny' }));
        const guard = (event, target) => { if (!loadable(target, ownPort())) event.preventDefault(); };
        contents.on('will-navigate', guard);
        contents.on('will-redirect', guard);
        await Promise.race([
          new Promise((resolve, reject) => { contents.once('did-fail-load', (_e, code, description, _url, isMain) => { if (isMain !== false && code !== -3) reject(new Error(`Could not load ${url}: ${description}`)); }); contents.loadURL(String(url)).then(resolve, () => {}); }),
          new Promise((_, reject) => setTimeout(() => reject(new Error(`${url} took more than 25 seconds to load.`)), 25_000)),
        ]);
        await new Promise((r) => setTimeout(r, 700)); // late scripts and pictures
        const image = (await contents.capturePage()).resize({ width, height: HEIGHT });
        return Buffer.from(image.toBitmap());
      } finally { try { win.destroy(); } catch { /* already gone */ } }
    };
    const lines = [`Compared ${a} with ${b}.`];
    const images = [];
    try {
      for (const width of list) {
        const first = await shoot(a, width);
        const second = await shoot(b, width);
        const diff = pixelDifference(fitBitmap(first, width, HEIGHT, width, HEIGHT), fitBitmap(second, width, HEIGHT, width, HEIGHT), width, HEIGHT);
        lines.push(describeScore(width, diff.score));
        const side = sideBySide(first, second, diff.mask, width, HEIGHT);
        let picture = nativeImage.createFromBitmap(side.bitmap, { width: side.width, height: side.height });
        if (side.width > 1600) picture = picture.resize({ width: 1600 });
        images.push(picture.toDataURL());
      }
    } catch (err) { return { error: String(err?.message ?? err) }; } finally { try { await ses.clearStorageData?.(); } catch { /* nothing kept */ } }
    lines.push('The picture shows the first page, the second page, and where they differ (red).');
    return { note: lines.join('\n'), image: images[0], images };
  }

  return { handle, control, compare, has: (tab) => views.has(tab), isView, ownsSession, count: () => views.size, closeAll: () => { for (const tab of [...views.keys()]) drop(tab); } };
}
