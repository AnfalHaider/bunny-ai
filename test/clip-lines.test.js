/** Long output is cut at line ends, and never inside a character. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clip } from '../src/server/clip.js';

const parts = (out) => out.split(/\n… \(\d+ characters left out\) …\n/);
const half = (s) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

test('the start and the end are whole lines', () => {
  const lines = Array.from({ length: 400 }, (_, i) => `line ${i} of the build output`);
  const out = clip(lines.join('\n'), 2000);
  const [head, tail] = parts(out);
  for (const line of [...head.split('\n'), ...tail.split('\n')]) assert.ok(lines.includes(line), `not a whole line: ${line}`);
  assert.ok(head.startsWith('line 0 ') && tail.endsWith('line 399 of the build output'));
  assert.ok(out.length <= 2000);
});

test('no size leaves half a character', () => {
  for (const text of ['\u{1F430}'.repeat(3000), `a${'\u{1F430}'.repeat(3000)}`]) {
    for (let max = 200; max < 216; max += 1) {
      const out = clip(text, max);
      assert.ok(!half(out), `half a character at ${max}`);
      assert.ok(out.length <= max);
    }
  }
});

test('one very long line is still cut to size, and the count says what was left out', () => {
  const text = `START ${'x'.repeat(5000)} END`;
  const out = clip(text, 1000);
  const [head, tail] = parts(out);
  assert.ok(head.length > 200 && tail.length > 600, 'no line end to use: both ends are kept at full size');
  assert.ok(out.includes(`(${text.length - head.length - tail.length} characters left out)`));
});

test('snapping to a line end gives up at most about 1,000 characters at each end', () => {
  const text = `${'a'.repeat(7000)}\n${'b'.repeat(120_000)}\n${'c'.repeat(20_000)}`;
  const out = clip(text, 50_000);
  assert.ok(out.length >= 47_900, `only ${out.length} of 50,000 kept`);
});

test('a line end far from the cut is not used: most of the room is not thrown away', () => {
  const text = `first\n${'y'.repeat(5000)}\nlast`;
  const [head, tail] = parts(clip(text, 1000));
  assert.ok(head.length > 200 && tail.length > 600);
});
