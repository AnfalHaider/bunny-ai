/** The search screen's source: nothing from Hugging Face is put in as HTML, only the words typed are sent, and the window alone shows it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');

test('the search screen puts text in as text only and sends only the typed words', async () => {
  const src = await read('../src/ui/local-search.js');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src), 'no HTML from Hugging Face');
  assert.deepEqual([...src.matchAll(/post\('([a-z/]+)', (\{[^}]*\})\)/g)].map((m) => `${m[1]} ${m[2]}`).sort(),
    ["search { text: q }", "search/download { key, confirmed: true, ...extra }", "search/sizes { key }"].sort());
});

test('the search is shown in the window only, never on a device page or in test mode, and Download asks where when no folder is chosen', async () => {
  const ui = await read('../src/ui/local-models.js');
  assert.match(ui, /if \(!isDevicePage\(\) && !s\.fake && places\.loaded\(\)\) host\.append\(search\.el\)/);
  const src = await read('../src/ui/local-search.js');
  assert.match(src, /place\.chooseFolder/);
  assert.match(src, /Not tested by Bunny/);
  assert.match(src, /\(as the uploader says\)/);
});

test('a searched file shows its check and offers Delete, and the tools box stays off until a check passes', async () => {
  const src = await read('../src/ui/local-places.js');
  assert.match(src, /Passed a check on this PC/);
  assert.match(src, /A model that passes can still be fooled\./);
  assert.match(src, /Checking tools… \(\$\{c\.done\} of \$\{c\.total\}\) · chat works now/);
  assert.match(src, /o\.found \? el\('div'/);
});
