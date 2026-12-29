/** The yes to a warning counts for one download: forgotten on Not now, on closing the card, and when the start fails; searched models keep no yes at all. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createConfirmations } from '../src/ui/local-confirm.js';

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');

test('a confirmation is kept until it is forgotten or cleared, and only for the id it was given for', () => {
  const c = createConfirmations();
  c.give('a'); assert.equal(c.has('a'), true); assert.equal(c.has('b'), false);
  c.forget('a'); assert.equal(c.has('a'), false);
  c.give('a'); c.give('b'); c.clear(); assert.equal(c.size, 0);
});

test('the card forgets the yes on Not now, on a failed start, on a new warning, on a started download, and when it is closed', async () => {
  const src = await read('../src/ui/local-models.js');
  assert.match(src, /button\('Not now', \(\) => \{ if \(chooseFor\) confirmed\.forget\(chooseFor\); chooseFor = null;/, 'Not now on the folder card');
  assert.match(src, /else \{ notice = err\.message \?\? 'That did not work\.'; confirmed\.forget\(id\); \}/, 'a start that does not go through');
  assert.match(src, /err\.code === 'local\.confirm'\) \{ warnFor = id; chooseFor = null; notice = ''; confirmed\.forget\(id\); \}/, 'the server asks again');
  assert.match(src, /warnFor = null; confirmed\.forget\(id\); \}/, 'a download that started');
  assert.match(src, /onclick: \(\) => \{ open = !open; if \(!open\) \{ confirmed\.clear\(\); warnFor = null; chooseFor = null; \} paint\(\); \}/, 'closing the card');
  assert.match(src, /const ok = confirmed\.has\(id\); confirmed\.forget\(id\);/, 'keeping the model in the app folder uses it once');
  assert.ok(!/new Set\(\)/.test(src.split('createConfirmations()')[1].split('\n')[0]), 'one holder only');
});

test('the search screen keeps no yes: the warning card is shown for every Download, and Not now on the folder card leaves nothing behind', async () => {
  const src = await read('../src/ui/local-search.js');
  assert.ok(!/confirmed\s*=|confirmed\.add|new Set\(\)/.test(src), 'no stored confirmation');
  assert.match(src, /\{ warnKey = r\.key; chooseKey = null; paint\(\); \}/, 'Download always opens the warning');
  assert.match(src, /button\('Not now', \(\) => \{ chooseKey = null; paint\(\); \}\)/);
});

test('the warning card: Cancel is the filled button and Download is plain, on the list and on the search; a result shows the short fit word, the sentence only once', async () => {
  const list = await read('../src/ui/local-models.js');
  const search = await read('../src/ui/local-search.js');
  assert.match(list, /startDownload\(m\.id\); \}, 'btn'\), button\('Cancel', \(\) => \{ warnFor = null; paint\(\); \}, 'btn btn-primary'\)/);
  assert.match(search, /button\('Download', \(\) => download\(r\.key\), 'btn'\), button\('Cancel', \(\) => \{ warnKey = null; paint\(\); \}, 'btn btn-primary'\)/);
  assert.match(search, /textContent: r\.tooBig \? 'Too big' : SHORT\[r\.fit\] \?\? 'Fits'/);
  assert.ok(!/textContent: r\.tooBig \? 'Too big' : r\.fitText/.test(search), 'the pill no longer carries the sentence');
  assert.match(search, /`\$\{r\.fitText\.replace\(\/\[\.\\s\]\+\$\/, ''\)\}\. This is an estimate until the file is here\.`/);
  const css = await read('../src/ui/app.css');
  assert.match(css, /\.lm-warn-list \{[^}]*list-style: disc;[^}]*gap: 6px;[^}]*font-size: 13\.5px;/, 'the warning\'s points have their marks, a gap and the card\'s text size');
});

test('a listed row without a recorded tool result shows the check: progress, Cancel, Check tools, and "Checked on this PC"', async () => {
  const src = await read('../src/ui/local-models.js');
  assert.match(src, /m\.needsCheck && m\.state === 'ready'/);
  assert.match(src, /Checking tools… \(\$\{c\.done\} of \$\{c\.total\}\) · chat works now/);
  assert.match(src, /checkCall\('\/check-cancel', m\.id\)/);
  assert.match(src, /button\('Check tools', \(\) => checkCall\('\/check', m\.id\)/);
  assert.match(src, /Checked on this PC\. A model that passes can still be fooled\./);
});
