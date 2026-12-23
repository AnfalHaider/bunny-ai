import { pathToFileURL } from 'node:url'; import { join } from 'node:path';
const m = await import(pathToFileURL(join('rel', 'src/server/repeatedText.js')).href); const f = m.dropRepeatedParagraphs;
const t = (name, s) => { const a = process.hrtime.bigint(); f(s); console.log(name.padEnd(46), String(s.length).padStart(8), 'chars', Number((process.hrtime.bigint() - a) / 1000000n), 'ms'); };
for (const n of [20000, 100000]) { const w = 'a'.repeat(n); t('two groups, one very long word', `Changed: ${w}\n\nChecked: x\n\nChanged: y\n\nChecked: z\n\nLeft: nothing`); }
for (const n of [20000, 100000]) { const w = 'a.'.repeat(n); t('two groups, long a.a.a. token', `Changed: ${w}\n\nChecked: x\n\nChanged: ${w}\n\nChecked: z\n\nLeft: nothing`); }
for (const n of [20000, 100000]) { t('digit-letter soup', `Changed: ${'1a'.repeat(n)}\n\nChecked: x\n\nChanged: y\n\nChecked: z`); }
