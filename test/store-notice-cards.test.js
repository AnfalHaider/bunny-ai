/** The words of the card for a saved file that was set aside. */

import test from 'node:test';
import assert from 'node:assert/strict';

import { LANGUAGES, t } from '../src/ui/i18n.js';

globalThis.window = { matchMedia: undefined }; // the page's modules look for a window as they load
const { noticeCards } = await import('../src/ui/store-notices.js');

const say = (key) => t(key, 'en');
const row = (what, file) => ({ what, file, setAside: `${file}.unreadable-2026-12-31-090500` });
const KINDS = ['memory', 'projects', 'skills', 'schedules', 'usage', 'account', 'connectors', 'model folders'];

test('one file: its own title, what Bunny did, and where the old file is', () => {
  const [card] = noticeCards([row('memory', 'memory.json')], say);
  assert.equal(card.title, 'Your saved memory could not be read');
  assert.equal(card.body, "Bunny started with an empty list. Nothing was deleted: the old file is kept in Bunny's data folder as");
  assert.equal(card.file, 'memory.json.unreadable-2026-12-31-090500');
});

test('two files make two cards; three fold into one that lists them', () => {
  const rows = [row('memory', 'memory.json'), row('projects', 'projects.json'), row('schedules', 'schedules.json')];
  assert.equal(noticeCards(rows.slice(0, 2), say).length, 2);
  const [card, ...rest] = noticeCards(rows, say);
  assert.equal(rest.length, 0);
  assert.equal(card.title, '3 saved files were set aside');
  assert.deepEqual(card.list.map((line) => line.label), ['Memory', 'Projects', 'Scheduled tasks']);
  assert.equal(card.list[0].file, rows[0].setAside);
});

test('nothing set aside, no card', () => {
  assert.deepEqual(noticeCards([], say), []);
});

test('every kind has its words in every language', () => {
  for (const { code } of LANGUAGES) {
    for (const what of KINDS) {
      const [card] = noticeCards([row(what, 'x.json')], (key) => { const text = t(key, code); assert.notEqual(text, key, `${code} ${key}`); if (code !== 'en') assert.notEqual(text, t(key, 'en'), `${code} ${key} is English`); return text; });
      assert.ok(card.title && card.body);
    }
  }
});
