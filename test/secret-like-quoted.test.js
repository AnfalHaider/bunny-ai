/**
 * A key printed in quotes (as a page or a provider prints an object) with its value: the whole value is hidden, also when it holds spaces, and the line is still recognised as one that holds a secret.
 * The values are built from pieces here, so nothing in this file reads as a real credential.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksSecret, redactSecrets } from '../src/server/secretLike.js';

const word = (...parts) => parts.join('');
const PHRASE = `${word('mo', 'on')} ${word('lan', 'tern')} ${word('ri', 'ver')}`;

test('a quoted key with a quoted value is recognised', () => {
  for (const key of ['password', 'passwd', 'pwd', 'secret', 'token', 'api_key', 'apiKey', 'api-key', 'credential', 'authorization']) {
    assert.equal(looksSecret(`{"${key}": "${word('Zq', '7pLm', '29xT')}"}`), true, key);
    assert.equal(looksSecret(`{'${key}':'${word('Zq', '7pLm', '29xT')}'}`), true, `${key} in single quotes`);
  }
});

test('a value with spaces is hidden whole, not only its first word; the rest of the line stays', () => {
  const out = redactSecrets(`Config rejected: {"password": "${PHRASE}", "user": "ann"}`);
  for (const w of PHRASE.split(' ')) assert.ok(!out.includes(w), `"${w}" is still there: ${out}`);
  assert.match(out, /Config rejected:/);
  assert.match(out, /"user": "ann"/);
  assert.match(out, /\[hidden\]/);
  assert.doesNotMatch(out, /looked like a secret/, 'the line is kept, not swapped for the provider sentence');
});

test('an unquoted value after a quoted key, and a key in single quotes, are hidden too', () => {
  const v = word('Zq', '7pLm', '29xT');
  assert.ok(!redactSecrets(`{"token": ${v}, "n": 1}`).includes(v));
  assert.ok(!redactSecrets(`{'secret': '${PHRASE}'}`).includes('lantern'));
  assert.ok(!redactSecrets(`options = {"api_key" : "${v}"}`).includes(v));
});

test('words that only look similar are left alone: a longer key name, an empty value, a number', () => {
  for (const line of ['{"tokens": 12, "passwords_checked": true}', '{"password": ""}', '{"secretary": "Ann Lee"}', 'The token expired. Sign in again.', '{"name": "token machine"}']) {
    assert.equal(looksSecret(line), false, line);
    assert.equal(redactSecrets(line), line, line);
  }
});

test('what the shared patterns caught before is still caught', () => {
  const key = word('sk', '-', 'abcd1234efgh5678ijkl');
  assert.equal(looksSecret(`error with ${key}`), true);
  assert.ok(!redactSecrets(`error with ${key}`).includes('abcd1234'));
  assert.equal(looksSecret(`password=${word('Zq', '7pLm', '29xT')}`), true);
  assert.equal(looksSecret('plain words about carrots'), false);
});
