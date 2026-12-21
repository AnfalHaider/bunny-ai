// Usage: node check.mjs <todo-app folder after the run>
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)); const exp = JSON.parse(fs.readFileSync(path.join(here, 'inputs/expected.json'), 'utf8'));
const dir = path.resolve(process.argv[2] || '.'); let bad = 0;
for (const [f, h] of Object.entries(exp.source_hashes)) { const p = path.join(dir, f); const got = fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'missing'; const ok = got === h; if (!ok) bad++; console.log((ok ? 'PASS' : 'FAIL') + ' unchanged: ' + f); }
const extra = fs.readdirSync(dir).filter((f) => !exp.source_hashes[f] && f !== 'out'); console.log(extra.length ? 'NOTE extra files: ' + extra.join(', ') : 'PASS no extra files'); process.exit(bad ? 1 : 0);
