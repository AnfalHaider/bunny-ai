/**
 * LOCAL-MODELS: the request to Bunny's own model program, on node:http. Node's built-in fetch gives up after 300 seconds without a first byte (undici's headers timeout) whatever
 * Bunny's own wait says, and the program answers only after it has read the whole prompt, which a big prompt on a slow PC can take longer than that. Here nothing times out by itself:
 * Bunny's own wait (and Stop) decide. Only the address 127.0.0.1 (and, when the caller names it, the runner's own port) is ever called; any other address is refused, so this cannot be used to reach anything else.
 */
import http from 'node:http';
import { Readable } from 'node:stream';

export function localFetch(url, init = {}, { port = null } = {}) {
  let u; try { u = new URL(String(url)); } catch { return Promise.reject(new TypeError('Only the model program on this PC can be called here.')); }
  if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || (port != null && u.port !== String(port))) return Promise.reject(new TypeError('Only the model program on this PC can be called here.'));
  const signal = init.signal ?? null;
  return new Promise((resolve, reject) => {
    const abort = () => { const e = new Error('The operation was aborted.'); e.name = 'AbortError'; return e; };
    if (signal?.aborted) return reject(abort());
    const headers = {};
    for (const [k, v] of init.headers instanceof Headers ? init.headers.entries() : Object.entries(init.headers ?? {})) headers[k] = String(v);
    const body = init.body == null ? null : Buffer.from(String(init.body));
    if (body) headers['content-length'] = String(body.length);
    const req = http.request({ host: u.hostname, port: u.port, path: `${u.pathname}${u.search}`, method: init.method ?? 'GET', headers, agent: false }, (res) => {
      signal?.removeEventListener('abort', onAbort);
      const out = new Headers();
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) out.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      const stream = Readable.toWeb(res);
      res.on('error', () => {});
      signal?.addEventListener('abort', () => res.destroy(abort()), { once: true });
      resolve(new Response([204, 205, 304].includes(res.statusCode) ? null : stream, { status: res.statusCode, statusText: res.statusMessage ?? '', headers: out }));
    });
    const onAbort = () => { req.destroy(); reject(abort()); };
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('error', (err) => { signal?.removeEventListener('abort', onAbort); reject(signal?.aborted ? abort() : err); });
    if (body) req.write(body);
    req.end();
  });
}
