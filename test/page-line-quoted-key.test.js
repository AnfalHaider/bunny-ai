/**
 * A key printed in quotes (as a page or a provider prints an object) with its value: the whole value is hidden, also when it holds spaces, and the line is still recognised as one that holds a secret.
 * The values are built from pieces here, so nothing in this file reads as a real credential.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksSecret } from '../src/server/secretLike.js';
import { scrubPageLine } from '../src/server/browserTools.js';

const word = (...parts) => parts.join('');
const PHRASE = `${word('mo', 'on')} ${word('lan', 'tern')} ${word('ri', 'ver')}`;

test('a value with spaces is hidden whole, not only its first word; the rest of the line stays', () => {
  const out = scrubPageLine(`Config rejected: {"password": "${PHRASE}", "user": "ann"}`);
  for (const w of PHRASE.split(' ')) assert.ok(!out.includes(w), `"${w}" is still there: ${out}`);
  assert.match(out, /Config rejected:/);
  assert.match(out, /"user": "ann"/);
  assert.match(out, /\[hidden\]/);
  assert.doesNotMatch(out, /looked like a secret/, 'the line is kept, not swapped for the provider sentence');
});

test('an unquoted value after a quoted key, and a key in single quotes, are hidden too', () => {
  const v = word('Zq', '7pLm', '29xT');
  assert.ok(!scrubPageLine(`{"token": ${v}, "n": 1}`).includes(v));
  assert.ok(!scrubPageLine(`{'secret': '${PHRASE}'}`).includes('lantern'));
  assert.ok(!scrubPageLine(`options = {"api_key" : "${v}"}`).includes(v));
});

test('the shared secret check is not widened: ordinary files with these words in them are not secrets', () => {
  for (const line of ['{"password": "Password"}', '{"secret": false}', '{"token": null}', '"credential": "same-origin"']) assert.equal(looksSecret(line), false, line);
});

test('words that only look similar are left alone in a page line: a longer key name, an empty value, a number', () => {
  for (const line of ['{"tokens": 12, "passwords_checked": true}', '{"password": ""}', '{"secretary": "Ann Lee"}', 'The token expired. Sign in again.', '{"name": "token machine"}']) {
    assert.equal(scrubPageLine(line), line, line);
  }
});
