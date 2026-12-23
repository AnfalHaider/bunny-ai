import { pathToFileURL } from 'node:url'; import { join } from 'node:path';
const f = (await import(pathToFileURL(join('rel2', 'src/server/repeatedText.js')).href)).dropRepeatedParagraphs;
const t = (name, s) => { const a = process.hrtime.bigint(); const o = f(s); console.log(name.padEnd(48), String(s.length).padStart(7), Number((process.hrtime.bigint() - a) / 1000000n) + ' ms', '-> out', o.length); };
t('3000 groups x 30 chars', ('Changed: a.b\n\nChecked: x\n\n').repeat(3000));
t('800 groups, each 100 words unique', Array.from({ length: 600 }, (_, i) => 'Changed: ' + Array.from({ length: 12 }, (_, j) => `w${i}x${j}.js`).join(' ') + '\n\nChecked: ok\n\n').join(''));
t("many Bunny's check lines", ("Changed: a\n\nBunny's check: " + 'x '.repeat(20)).repeat(1300));
t('Not checked + 199-char words, 400 groups', Array.from({ length: 230 }, () => 'Not checked: ' + 'q'.repeat(199) + '\n\nChanged: ' + 'z'.repeat(199) + '\n\n').join(''));
t('stray paragraphs x 5000', 'Changed: a\n\n' + 'Short heading\n\n'.repeat(5000) + 'Changed: b\n\nChecked: c');
t('newline run 99k after Changed:', 'Changed:' + '\n'.repeat(99000) + 'Changed:');
t('mixed spaces newlines 99k', 'Not checked: a' + ' \n \n'.repeat(24000) + 'Changed: x\n\nChanged: y');
// behaviour still dedupes
const two = 'Changed: a.js fixed\n\nChecked: ran tests\n\nLeft: nothing\n\nChanged: a.js fixed\n\nChecked: ran tests\n\nLeft: nothing';
console.log('dedupe works:', f(two).split('Changed:').length - 1, 'group(s) left');
