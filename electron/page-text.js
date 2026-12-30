// read_url: the article of a fetched page (title, author line and text only), found by Mozilla's Readability in a hidden window.
// The page's HTML is only parsed (DOMParser: no script of it runs, nothing in it loads) in a throwaway session whose every other request is cancelled.
import { readFile } from 'node:fs/promises';

export const PAGE_URL = 'bunny-read://page/';
const WORLD = 1001;
const readability = () => readFile(new URL('../src/vendor/readability/Readability.js', import.meta.url), 'utf8');

/**
 * @param {{ BrowserWindow: Function, fromPartition: Function, readSource?: () => Promise<string>, waitMs?: number }} deps
 * @returns {(html: string) => Promise<{ title: string, byline: string, text: string } | null>} null when there is no article or it could not be found
 */
export function createPageText({ BrowserWindow, fromPartition, readSource = readability, waitMs = 10_000 }) {
  let count = 0;
  let source = null;

  return async function pageText(html) {
    let ses;
    let hidden;
    let timer;
    try {
      source ??= await readSource();
      const code = `(() => {\n${source}\nconst doc = new DOMParser().parseFromString(${JSON.stringify(String(html))}, 'text/html');\nconst found = new Readability(doc.cloneNode(true)).parse();\nreturn found ? { title: String(found.title ?? ''), byline: String(found.byline ?? ''), text: String(found.textContent ?? '') } : null;\n})()`;
      ses = fromPartition(`bunny-read-${++count}`); // no "persist:": kept in memory, gone with the app
      ses.protocol.handle('bunny-read', () => new Response('<!doctype html><title>read</title>', { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'" } }));
      ses.webRequest.onBeforeRequest((details, done) => done({ cancel: details.url !== PAGE_URL }));
      hidden = new BrowserWindow({ show: false, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } });
      hidden.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      for (const name of ['will-navigate', 'will-redirect', 'will-frame-navigate']) hidden.webContents.on(name, (event) => event.preventDefault());
      const run = hidden.loadURL(PAGE_URL).then(() => hidden.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]));
      const found = await Promise.race([run, new Promise((resolve) => { timer = setTimeout(resolve, waitMs, null); })]);
      return found ? { title: String(found.title ?? '').slice(0, 300), byline: String(found.byline ?? '').slice(0, 300), text: String(found.text ?? '').slice(0, 200_000) } : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      hidden?.destroy();
      ses?.protocol.unhandle('bunny-read');
    }
  };
}
