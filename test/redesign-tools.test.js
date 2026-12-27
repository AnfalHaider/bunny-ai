import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLACES_CATALOG } from '../src/ui/i18n-places.js';

// F8 (spec 45127984): the listed skills and packs, and nothing that was left out.
test('Discover lists our three skills and two packs, each with its full text', () => {
  assert.deepEqual(PLACES_CATALOG.skills.map((s) => s.name), ['Spreadsheet helper', 'Meeting notes', 'Presentation maker']);
  assert.deepEqual(PLACES_CATALOG.plugins.map((p) => [p.name, p.skills.length, p.connectors.length]), [['Web designer', 5, 0], ['Bookkeeping', 4, 0]]);
  for (const s of [...PLACES_CATALOG.skills, ...PLACES_CATALOG.plugins.flatMap((p) => p.skills)]) assert.ok(s.instructions.length > 20, s.name);
  assert.equal(PLACES_CATALOG.plugins[1].description, 'Helps keep records. It is not tax or accounting advice.');
});

test('the Tools page shows them, never lists Notion, Linear, Slack or Playwright, and every entry can be read before Add', () => {
  const page = readFileSync(new URL('../src/ui/customize.html', import.meta.url), 'utf8');
  assert.match(page, /\.\.\.PLACES_CATALOG\.skills/);
  assert.match(page, /\.\.\.PLACES_CATALOG\.plugins/);
  assert.doesNotMatch(page, /notion|linear\.app|slack|playwright/i);
  assert.match(page, /`Read \$\{item\.name\}`/);
});

test('a program on this PC is added from Tools only after the question that shows the command', async () => {
  const { readFileSync } = await import('node:fs');
  const tools = readFileSync(new URL('../src/ui/customize.html', import.meta.url), 'utf8');
  const add = tools.slice(tools.indexOf('async function addProgram'), tools.indexOf("$('cz-skill-form').addEventListener"));
  assert.ok(add.indexOf("askConfirm({ title: ux('confirm.connector.title')") > 0);
  assert.ok(add.indexOf('code: shown') < add.indexOf('confirmLocal: true'), 'asked first, sent after');
  assert.match(add, /\)\)\.ok\) return;/);
});
