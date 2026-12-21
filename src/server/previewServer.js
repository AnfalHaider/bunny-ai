/**
 * v0.1.20 piece E: preview_folder. A static, read-only web server for the chat's own folder, so a page the model built can be looked at in the browser panel
 * (a file:// address cannot be opened there).
 *
 *   - listens on 127.0.0.1 only, on a random port; one server per chat; GET and HEAD only; every address starts with a random 128-bit token (Security W1), so a page elsewhere cannot scan for it;
 *   - serves files inside the root and nothing else: no `..`, no absolute or drive paths, no symlink or junction that leaves the root, no directory listing, no dot-files;
 *   - the Host header must be this server's own address (a page on another site cannot reach it by a name that points here);
 *   - closes when the chat's reply ends (closeFor) or after 30 minutes with no request; closeAll() on quit.
 * Nothing is written to disk.
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { realpathSync, statSync, createReadStream, existsSync } from 'node:fs';
import { extname, isAbsolute, join, resolve, sep } from 'node:path';

export const IDLE_MS = 30 * 60 * 1000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.map': 'application/json',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pdf': 'application/pdf', '.xml': 'application/xml; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
};
export const contentType = (file) => TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';

const within = (root, full) => full === root || full.startsWith(root.endsWith(sep) ? root : root + sep);

/**
 * The file a request path maps to, or null. `root` is already a real path. The path is decoded once; `..`, NUL, backslashes, drive letters and dot-files are refused;
 * the file's own real path must also be inside the root (a symlink or junction that leaves it is refused).
 */
export function resolveRequest(root, rawPath) {
  let p;
  try { p = decodeURIComponent(String(rawPath ?? '/').split('?')[0].split('#')[0]); } catch { return null; }
  if (p.includes('\0') || p.includes('\\') || /^\/?[a-z]:/i.test(p) || isAbsolute(p.slice(1))) return null;
  const parts = p.split('/').filter(Boolean);
  if (parts.some((x) => x === '..' || x === '.' || x.startsWith('.'))) return null;
  let full = resolve(root, ...parts);
  if (!within(root, full)) return null;
  try {
    if (statSync(full).isDirectory()) full = join(full, 'index.html');
    const real = realpathSync(full);
    if (!within(root, real) || !statSync(real).isFile()) return null;
    return real;
  } catch { return null; }
}

/** @param {{ idleMs?: number }} [opts] */
export function createPreviewStore({ idleMs = IDLE_MS } = {}) {
  const servers = new Map(); // owner (chat id) -> { server, port, root, timer }

  const closeFor = async (owner) => {
    const s = servers.get(owner);
    if (!s) return false;
    servers.delete(owner);
    clearTimeout(s.timer);
    await new Promise((r) => { s.server.close(() => r()); s.server.closeAllConnections?.(); setTimeout(r, 500); });
    return true;
  };

  /** Start (or restart) the chat's preview. `root` is the chat's folder; `sub` an optional subfolder of it. @returns {{ url: string, port: number, root: string }} */
  async function open({ owner, root, sub = '' }) {
    if (!owner) throw new Error('A preview belongs to a chat.');
    if (!root || !existsSync(root)) throw new Error('There is no folder to preview.');
    const base = realpathSync(root);
    let top = base;
    if (sub && String(sub).trim() && !['.', './'].includes(String(sub).trim())) {
      const text = String(sub).replace(/\\/g, '/');
      const parts = text.split('/').filter(Boolean);
      let ok = null;
      // the same rules as a request: relative, no `..`, no dot-folders, and the real folder must still be inside the root (no symlink out)
      if (!text.includes('\0') && !/^\/|^[a-z]:/i.test(text) && !parts.some((x) => x === '..' || x.startsWith('.'))) {
        try { const cand = realpathSync(resolve(base, ...parts)); if (within(base, cand) && statSync(cand).isDirectory()) ok = cand; } catch { /* not there */ }
      }
      if (!ok) throw new Error(`"${sub}" is not a folder inside this chat's folder.`);
      top = ok;
    }
    await closeFor(owner);
    const token = randomBytes(16).toString('hex'); // 128 bits: the address is not guessable by another page on this computer
    const entry = { port: 0, root: top, token, timer: null, server: null };
    const touch = () => { clearTimeout(entry.timer); entry.timer = setTimeout(() => { closeFor(owner).catch(() => {}); }, idleMs); entry.timer.unref?.(); };
    entry.server = createServer((req, res) => {
      touch();
      const send = (code, body, extra = {}) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...extra }); res.end(body); };
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Read-only preview.', { allow: 'GET, HEAD' });
      const host = String(req.headers.host ?? '').toLowerCase();
      if (host !== `127.0.0.1:${entry.port}` && host !== `localhost:${entry.port}`) return send(403, 'Not this address.');
      const lead = `/${entry.token}/`;
      if (!String(req.url ?? '').startsWith(lead)) return send(404, 'Not found.'); // no token, no page
      const file = resolveRequest(entry.root, `/${String(req.url).slice(lead.length)}`);
      if (!file) return send(404, 'Not found.');
      res.writeHead(200, { 'content-type': contentType(file), 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin' });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    });
    entry.server.on('clientError', (_e, socket) => socket.destroy());
    await new Promise((ok, fail) => { entry.server.once('error', fail); entry.server.listen(0, '127.0.0.1', ok); });
    entry.port = entry.server.address().port;
    servers.set(owner, entry);
    touch();
    return { url: `http://127.0.0.1:${entry.port}/${token}/`, port: entry.port, root: entry.root };
  }

  return {
    open,
    closeFor,
    /** The port this chat may open in the panel, or null. */
    portFor: (owner) => servers.get(owner)?.port ?? null,
    list: () => [...servers.entries()].map(([owner, s]) => ({ owner, port: s.port, root: s.root })),
    closeAll: async () => { for (const owner of [...servers.keys()]) await closeFor(owner); },
  };
}

export const PREVIEW_TOOL_RISK = { preview_folder: 'read' };

export function previewToolDefinition() {
  return {
    type: 'function',
    function: {
      name: 'preview_folder',
      description: 'Serve this chat\'s folder (or a subfolder) for looking at in the browser panel: a read-only web address on this computer, closed when this reply ends. '
        + 'Use it for a page you built (a file:// address cannot be opened); then browser_open the address it returns, and browser_screenshot at width 390 and 1280 to check the layout.',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'A subfolder of the chat\'s folder to serve (default: the folder itself)' } }, required: [] },
    },
  };
}

/** The error a browser_open of a file page gets. */
export const FILE_PAGE_ERROR = 'ERROR: file pages cannot be opened. Next step: preview_folder, then browser_open the address it returns.';
