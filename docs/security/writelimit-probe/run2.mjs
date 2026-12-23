// node run.mjs <dir that holds src/server/writeLimit.js> <out.json>   (light: pure functions, no files written)
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { CASES, FILES } from './cases2.mjs';
const dir = process.argv[2]; const out = process.argv[3];
const m = await import(pathToFileURL(join(dir, 'src', 'server', 'writeLimit.js')).href);
const rows = []; let leaks = 0; let locked = 0;
for (const c of CASES) {
  let rule; try { rule = m.foldRule(null, [c.msg]); } catch (e) { rows.push({ id: c.id, error: String(e.message) }); continue; }
  const refusal = (f) => (rule ? m.writeRefusal(rule, f, f) : null);
  const status = {};
  for (const f of FILES) status[f] = refusal(f) ? 'R' : 'w'; // R = refused, w = writable
  const leak = c.protect.filter((f) => status[f] === 'w');
  const over = c.open.filter((f) => status[f] === 'R');
  leaks += leak.length ? 1 : 0; locked += over.length ? 1 : 0;
  rows.push({ id: c.id, cat: c.cat, rule: rule ? { broad: rule.broad, allowMode: rule.allowMode, allow: rule.allow, allowNouns: rule.allowNouns, protect: rule.protect, protectExt: rule.protectExt, unapplied: rule.unapplied, outputs: rule.outputs } : null, leak, over, status });
}
writeFileSync(out, JSON.stringify(rows, null, 1));
for (const r of rows) if (r.error) console.log(r.id, 'ERROR', r.error);
console.log('case  cat          LEAK (protected file writable)            OVER-LOCK (asked-for file refused)');
for (const r of rows) { if (r.error) continue; if (r.leak.length || r.over.length) console.log(r.id.padEnd(5), r.cat.padEnd(12), (r.leak.join(',') || '-').padEnd(40), r.over.join(',') || '-'); }
console.log(`cases ${rows.length}, with a leak ${leaks}, with an over-lock ${locked}`);
