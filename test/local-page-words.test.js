// The offline models page as approved (docs/design/review-offline-models-1230): tint on the three settings groups, plain words, and the narrow layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async (p) => (await readFile(new URL(p, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const page = await read('../src/ui/local-models.js');
const css = await read('../src/ui/app.css');

test('the words on the page are the approved ones', async () => {
  for (const words of ["textContent: 'Managed by Bunny'", 'Ready. Runs on your ', '`Memory: ${', '`Graphics card: ${', "seg(1, 'Graphics card'", "slow: 'Slower'",
    'To open it, use the Bunny window.', 'Chats with a model on this PC never leave it. Downloads come only from Hugging Face and GitHub.']) assert.ok(page.includes(words), words);
  for (const gone of ['This PC: ', 'graphics card (Vulkan)', "textContent: 'Managed' }", "Show in folder: Bunny's window only"]) assert.ok(!page.includes(gone), gone);
  assert.ok((await read('../src/ui/local-search.js')).includes("slow: 'Slower'"));
  assert.ok((await read('../src/server/localFit.js')).includes("'Part on your graphics card, part in memory: slower'"));
});

test('three settings groups are tinted, and a narrow screen puts Download beside the name', () => {
  assert.equal(page.match(/group lm-group[^']* lm-tint'/g)?.length, 3);
  assert.match(page, /class: 'lm-lic'/);
  assert.match(css, /\.lm-tint \{ background: color-mix\(in srgb, var\(--accent\) 7%, transparent\); \}/);
  assert.match(css, /@media \(max-width: 520px\) \{[^@]*\.lm-head \.lm-acts \{ grid-column: 2; grid-row: 1; \}/);
});
