// Serves ./site on 127.0.0.1:5810 for the test. Run: node serve.mjs
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site');
http.createServer((q, r) => { let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith(path.sep) || (fs.existsSync(p) && fs.statSync(p).isDirectory())) p = path.join(p, 'index.html'); if (!p.startsWith(root) || !fs.existsSync(p)) { r.writeHead(404).end('not found'); return; } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(p)); }).listen(5810, '127.0.0.1', () => console.log('serving http://127.0.0.1:5810/'));
