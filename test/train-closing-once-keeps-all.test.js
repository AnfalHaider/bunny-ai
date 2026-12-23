import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRepeatedParagraphs as once } from '../src/server/repeatedText.js';

const count = (t) => (t.match(/Changed\s*:/g) ?? []).length;

test('a file name in an earlier summary is kept even when it is short', () => {
  const raw = 'Changed: edited app.py, config.yaml and README.md\nChecked: ran the tests\n\nChanged: edited config.yaml and README.md\nChecked: ran the tests';
  const out = once(raw);
  assert.equal(count(out), 1);
  assert.match(out, /app\.py/);
});
test('a number or an amount in an earlier summary is kept too', () => {
  const raw = 'Changed: paid the invoice of 750 to Dana\nChecked: read the bill\n\nChanged: paid the invoice to Dana\nChecked: read the bill';
  const out = once(raw);
  assert.equal(count(out), 1);
  assert.match(out, /750/);
});
test('different items with a heading before the next group are left exactly as they are', () => {
  const raw = 'File a.js\nChanged: renamed foo to bar in the module\nChecked: tests pass\n\nFile b.js\nChanged: renamed baz to qux in the helper\nChecked: tests pass';
  assert.equal(once(raw), raw);
});
test('a plain repeat is still cut to one summary', () => {
  const g = 'Changed: edited config.yaml.\nChecked: ran the tests.';
  assert.equal(count(once(`${g}\n\n${g}`)), 1);
});