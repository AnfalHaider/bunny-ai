// R7: the settings page holds the ten sections of the approved drawing, and every new string is in all four languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PLACES_STRINGS } from '../src/ui/i18n-places.js';
import { matches } from '../src/ui/settings-search.js';

const html = await readFile(new URL('../src/ui/settings.html', import.meta.url), 'utf8');

test('Settings has the ten sections, in the drawing order, and the old names still open the right one', () => {
  assert.deepEqual([...html.matchAll(/<section data-section="([a-z]+)"/g)].map((m) => m[1]),
    ['profile', 'appearance', 'bunny', 'permissions', 'code', 'capabilities', 'desktop', 'devices', 'usage', 'about']);
  assert.match(html, /OLD_SECTIONS = \{ models: 'code', quickask: 'desktop' \}/);
});

test('every places.* string of the page is in en, es, fr and ar, and English matches the page', () => {
  const used = [...html.matchAll(/data-i18n="(places\.[^"]+)"[^>]*>([^<]*)/g)];
  assert.ok(used.length > 60);
  for (const [, key, words] of used) assert.equal(PLACES_STRINGS.en[key], words, key);
  const keys = Object.keys(PLACES_STRINGS.en).sort();
  for (const code of ['es', 'fr', 'ar']) assert.deepEqual(Object.keys(PLACES_STRINGS[code]).sort(), keys, code);
});

test('what a person must know before Auto shows at the choice, not only under "More about this"', () => {
  assert.match(html, /id="auto-warning"[^>]*hidden>In Auto, commands run without asking, and a command can read anything your Windows account can, Bunny's saved keys included\.</);
});

test('search matches every word, in any order, and nothing else', () => {
  assert.equal(matches('Wait for a first reply', 'reply WAIT'), true);
  assert.equal(matches('Wait for a first reply', 'wait theme'), false);
  assert.equal(matches('anything', '  '), true);
});
