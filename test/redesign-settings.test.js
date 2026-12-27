// R7: the settings page holds the ten sections of the approved drawing, and every new string is in i18n-places.js (English only, owner 2026-11-24).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PLACES_STRINGS } from '../src/ui/i18n-places.js';
import { matches } from '../src/ui/settings-search.js';
import { weekDays } from '../src/ui/usage-week.js';

const html = await readFile(new URL('../src/ui/settings.html', import.meta.url), 'utf8');

test('Settings has the ten sections, in the drawing order, and the old names still open the right one', () => {
  assert.deepEqual([...html.matchAll(/<section data-section="([a-z]+)"/g)].map((m) => m[1]),
    ['profile', 'appearance', 'bunny', 'permissions', 'code', 'capabilities', 'desktop', 'devices', 'usage', 'about']);
  assert.match(html, /OLD_SECTIONS = \{ models: 'code', quickask: 'desktop' \}/);
});

test('every places.* string of the page is in the table, with the words the page shows', () => {
  const used = [...html.matchAll(/data-i18n="(places\.[^"]+)"[^>]*>([^<]*)/g)];
  assert.ok(used.length > 60);
  for (const [, key, words] of used) assert.equal(PLACES_STRINGS.en[key], words, key);
});

test('what a person must know before Auto shows at the choice, not only under "More about this"', () => {
  assert.match(html, /id="auto-warning"[^>]*hidden>In Auto, commands run without asking, and a command can read anything your Windows account can, Bunny's saved keys included\.</);
});

test('switching off a protection says what is lost, in a status line, on first load and on change', () => {
  for (const id of ['judge-off-warning', 'confine-off-warning']) assert.match(html, new RegExp(`id="${id}" role="status"[^>]* hidden>Off: `));
  assert.match(html, /\$\('judge-off-warning'\)\.hidden = document\.querySelector\('\[data-cap="autoJudgeEnabled"\]'\)\.checked;/);
  assert.match(html, /\$\('confine-off-warning'\)\.hidden = \$\('confine-commands'\)\.value !== 'off';/);
  assert.match(html, /bindCapabilities\(settings\);\s+paintOffWarnings\(\);/);
});

test('search matches every word, in any order, and nothing else', () => {
  assert.equal(matches('Wait for a first reply', 'reply WAIT'), true);
  assert.equal(matches('Wait for a first reply', 'wait theme'), false);
  assert.equal(matches('anything', '  '), true);
});

test('the week chart: seven days ending today, "not counted" before counting began, never zero there', () => {
  const week = weekDays({ '2026-12-26': { messages: 2, tokens: 30 } }, '2026-12-25', new Date(2026, 11, 27, 0, 1));
  assert.deepEqual(week.map((d) => d.key), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  assert.deepEqual(week.map((d) => d.tokens), [null, null, null, null, 0, 30, 0]);
  assert.deepEqual(weekDays({}, undefined).map((d) => d.counted), Array(7).fill(false));
});
