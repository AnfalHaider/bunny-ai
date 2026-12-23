import { pathToFileURL } from 'node:url'; import { join } from 'node:path';
const m = await import(pathToFileURL(join('rel', 'src/server/repeatedText.js')).href); const f = m.dropRepeatedParagraphs;
const t = (name, s) => { const a = process.hrtime.bigint(); f(s); console.log(name.padEnd(46), String(s.length).padStart(8), 'chars', Number((process.hrtime.bigint() - a) / 1000000n), 'ms'); };
for (const n of [2000, 20000, 60000]) { t('Not checked + many newlines', 'Changed: x\n\n' + 'Not checked: a' + '\n'.repeat(n)); }
for (const n of [2000, 20000]) { t('many "Not checked:" lines then Changed', ('Not checked: a\n').repeat(n) + 'Changed: z'); }
for (const n of [2000, 20000]) { t('"Changed:" x n, no newlines', 'Changed: a '.repeat(n)); }
for (const n of [500, 3000]) { t('n groups of 4 parts', ('Changed: a b.js\n\nChecked: c\n\nLeft: nothing\n\n').repeat(n)); }
for (const n of [20000, 100000]) { t('spaces/newline mix', 'Changed:' + ' \n'.repeat(n)); }
