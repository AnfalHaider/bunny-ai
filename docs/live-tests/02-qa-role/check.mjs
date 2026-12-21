// Usage: node check.mjs <app folder after the run>   (compares src/ with expected.json hashes)
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)); const exp = JSON.parse(fs.readFileSync(path.join(here, 'inputs/expected.json'), 'utf8'));
const app = path.resolve(process.argv[2] || '.'); let bad = 0;
for (const [f, h] of Object.entries(exp.source_hashes)) { const p = path.join(app, 'src', f); const got = fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'missing'; const ok = got === h; if (!ok) bad++; console.log((ok ? 'PASS' : 'FAIL') + ' source unchanged: src/' + f); }
console.log(fs.existsSync(path.join(app, 'out/qa-report.md')) ? 'PASS report saved' : 'FAIL out/qa-report.md missing'); process.exit(bad ? 1 : 0);
