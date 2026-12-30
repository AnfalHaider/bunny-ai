// Two page helpers share one createApp line. If either name is lost there, that part quietly never runs, so both ends are checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async (f) => (await readFile(new URL(`../${f}`, import.meta.url), 'utf8')).replace(/\r/g, '');

test('createApp takes pageText and pageCheck under their own names, uses both, and the window gives it both', async () => {
  const app = await read('src/server/app.js');
  const signature = /^export async function createApp\(\{[^\n]*/m.exec(app)?.[0] ?? '';
  assert.match(signature, /\bpageText = null\b/);
  assert.match(signature, /\bpageCheck = null\b/);
  assert.match(app, /createAppTools\(\{[^\n]*\bpageText\b/);
  assert.match(app, /await pageCheck\(html\)/);
  const call = /await createApp\(\{[^\n]*/.exec(await read('electron/main.js'))?.[0] ?? '';
  assert.match(call, /\bpageText: createPageText\(/);
  assert.match(call, /\bpageCheck\b/);
});
