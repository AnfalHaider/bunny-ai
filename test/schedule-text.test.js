import { test } from 'node:test';
import assert from 'node:assert/strict';
import { everyText } from '../src/ui/schedule-text.js';

test('design-pass2 13: 60 is "every hour", 1440 "every day", 10080 "every week", other multiples of 60 "every N hours", else "every N min"', () => {
  assert.deepEqual([60, 1440, 10080, 120, 180, 480, 45, 1, 90].map((m) => everyText(m)),
    ['every hour', 'every day', 'every week', 'every 2 hours', 'every 3 hours', 'every 8 hours', 'every 45 min', 'every 1 min', 'every 90 min']);
});

test('design-pass2 13: the words exist in all four languages and the numbers fill in', () => {
  assert.equal(everyText(60, 'es'), 'cada hora');
  assert.equal(everyText(1440, 'fr'), 'tous les jours');
  assert.equal(everyText(180, 'es'), 'cada 3 horas');
  assert.equal(everyText(45, 'fr'), 'toutes les 45 min');
  assert.equal(everyText(60, 'ar'), 'كل ساعة');
  assert.equal(everyText(120, 'ar'), 'كل 2 ساعات');
  assert.equal(everyText('abc'), 'every abc min', 'a value that is not a number is shown as it came, never NaN');
});
