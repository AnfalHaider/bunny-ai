import { pathToFileURL } from 'node:url'; import { join } from 'node:path';
for (const d of process.argv.slice(2)) { const m = await import(pathToFileURL(join(d, 'src/server/writeLimit.js')).href);
const t = (name, s) => { const a = process.hrtime.bigint(); try { m.foldRule(null, [s]); } catch (e) { name += ' (threw ' + e.message.slice(0, 30) + ')'; } console.log(d.padEnd(5), name.padEnd(44), String(s.length).padStart(8), Number((process.hrtime.bigint() - a) / 1000000n), 'ms'); };
for (const n of [2000, 20000]) t("don't + colons", "Don't touch a.js" + ': x'.repeat(n));
for (const n of [2000, 20000]) t("many don'ts", "Don't touch a.js, ".repeat(n));
for (const n of [2000, 20000]) t('colon list of files', "Don't touch these: " + 'a.js, '.repeat(n));
for (const n of [2000, 20000]) t('dashes', "Don't touch x " + ' - write y'.repeat(n));
for (const n of [2000, 20000]) t('long word after colon', "Don't touch x: put " + 'a'.repeat(n));
for (const n of [500, 3000]) t('leave/keep clauses', "Don't touch the board: " + 'leave a.js alone, keep b.js as is, skip c.js; '.repeat(n));
for (const n of [20000, 100000]) t('spaces', "Don't touch" + ' '.repeat(n) + 'a.js');
for (const n of [5000, 20000]) t('path-ish', "Don't touch: " + 'a/'.repeat(n) + 'b.js');
for (const n of [20000, 100000]) t('newlines', "Don't touch the following:" + '\n- a.js'.repeat(n));
}
