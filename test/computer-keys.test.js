import test from 'node:test';
import assert from 'node:assert/strict';
import { createComputerStore, keysToSendKeys, KEY_CODES, ALLOWED_KEYS_TEXT, MAX_TYPED } from '../src/server/computer.js';

/** S-K1: a key name or a typed text never reaches the PowerShell script text, and only allowed keys run at all. */
function store() {
  const calls = [];
  const run = async (script, env = {}) => { calls.push({ script, env }); return ''; };
  return { calls, computer: createComputerStore({ run }) };
}

const BAD = ["'", "';calc;'", ';', '$(calc)', '`', '{ENTER}', '~', 'x'.repeat(500), 'ab', '', ' ', '^', '%', '+', '{', '(', '..', 'ctrl+s', 'ÿ', '١', 'f13', 'Ｅnter'];

test('S-K1: key names that are not on the list are refused before any PowerShell runs, naming the allowed keys', async () => {
  for (const bad of BAD) {
    const { calls, computer } = store();
    await assert.rejects(() => computer.key('s', { keys: [bad] }), (err) => { assert.match(err.message, /Allowed keys: enter, return, tab/); assert.match(err.message, /a single letter a-z/); return true; }, JSON.stringify(bad));
    await assert.rejects(() => computer.key('s', { keys: ['ctrl', bad] }), /Allowed keys/, `ctrl + ${JSON.stringify(bad)}`);
    assert.equal(calls.length, 0, `PowerShell ran for ${JSON.stringify(bad)}`);
  }
});

test('S-K1: what is refused is not echoed in full (a 500-character name is cut and made printable)', async () => {
  const { computer } = store();
  await assert.rejects(() => computer.key('s', { keys: ['x'.repeat(500)] }), (err) => err.message.length < ALLOWED_KEYS_TEXT.length + 80);
  await assert.rejects(() => computer.key('s', { keys: ["é';calc"] }), (err) => !/[^\x20-\x7e]/.test(err.message));
});

test('S-K1: wrong shapes are refused too (no keys, not a list, too many, a non-string, a modifier after a plain key)', async () => {
  for (const keys of [undefined, null, [], 'enter', {}, [1], [null], [['a']], ['a', 'b', 'c', 'd', 'e', 'f', 'g'], ['a', 'ctrl'], ['tab', 'tab']]) {
    const { calls, computer } = store();
    await assert.rejects(() => computer.key('s', { keys }), /Allowed keys|Say which keys|Only ctrl/, JSON.stringify(keys));
    assert.equal(calls.length, 0);
  }
});

test('S-K1: allowed keys run, and the keys go in the environment, never in the script text', async () => {
  const cases = [[['enter'], '{ENTER}'], [['Return'], '{ENTER}'], [['ctrl', 's'], '^s'], [['CTRL', 'shift', 'T'], '^+t'], [['alt', 'f4'], '%{F4}'], [['a'], 'a'], [['7'], '7'], [['space'], ' '], [['Tab'], '{TAB}'], [['down'], '{DOWN}']];
  for (const [keys, expected] of cases) {
    const { calls, computer } = store();
    await computer.key('s', { keys });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].env.BUNNY_KEYS, expected, JSON.stringify(keys));
    assert.match(calls[0].script, /SendWait\(\$env:BUNNY_KEYS\)/);
    assert.equal(/SendWait\('/.test(calls[0].script), false, 'no literal text in SendWait');
  }
  for (const name of Object.keys(KEY_CODES)) assert.ok(keysToSendKeys([name]).length > 0, name);
});

test('S-K1: typed text goes in the environment too; nothing the model wrote is in the script', async () => {
  const { calls, computer } = store();
  await computer.type('s', { text: "it's $(calc) `x` ;\" {a}\nnext ~+^%()[]" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].env.BUNNY_KEYS, "it's ${(}calc{)} `x` ;\" {{}a{}}{ENTER}next {~}{+}{^}{%}{(}{)}{[}{]}");
  assert.equal(/calc|next|it's/.test(calls[0].script), false);
  assert.match(calls[0].script, /SendWait\(\$env:BUNNY_KEYS\)/);
  await assert.rejects(() => computer.type('s', { text: 'x'.repeat(MAX_TYPED + 1) }), /at most/);
  assert.equal(calls.length, 1);
  await computer.type('s', { text: 'a\u0000b' });
  assert.equal(calls[1].env.BUNNY_KEYS, 'ab', 'a NUL cannot go in an environment variable');
});

test('S-K1: clicks and scrolls take numbers only; a model-given string cannot reach the script', async () => {
  const { calls, computer } = store();
  for (const bad of ['1);calc;(', 'abc', NaN, undefined, Infinity]) {
    await assert.rejects(() => computer.click('s', { x: bad, y: 1 }), /must be a number/);
    await assert.rejects(() => computer.scroll('s', { x: 1, y: bad }), /must be a number/);
  }
  assert.equal(calls.length, 0);
  await computer.click('s', { x: '12.4', y: 30, button: "left';calc;'", count: '2);calc' });
  assert.match(calls[0].script, /Point\(12,30\)/);
  assert.equal(/calc/.test(calls[0].script), false);
  await computer.scroll('s', { x: 5, y: 6, direction: "up';calc", amount: '3);calc' });
  assert.equal(/calc/.test(calls[1].script), false);
});

test('S-K1: file paths and sizes also travel in the environment (reset has no input at all)', async () => {
  const { calls, computer } = store();
  await computer.reset('s');
  assert.equal(/\$env:|calc/.test(calls[0].script), false);
  await computer.capture({ maxWidth: '900' }).catch(() => {}); // the stub prints nothing, so it ends in "could not be captured": only the call matters
  const cap = calls.at(-1);
  assert.match(cap.script, /\$env:BUNNY_FULL/);
  assert.equal(cap.env.BUNNY_MAXW, '900');
  assert.equal(/bunny-screen-/.test(cap.script), false, 'no path in the script text');
  await assert.rejects(() => computer.capture({ maxWidth: '1;calc' }), /must be a number/);
});

test('S-K1 follow-up: the Windows key is refused in words and never sent; it is not on the allowed list', async () => {
  assert.equal('win' in KEY_CODES, false);
  assert.equal(/\bwin\b/.test(ALLOWED_KEYS_TEXT), false);
  for (const keys of [['win'], ['Win', 'r'], ['ctrl', 'win'], ['windows'], ['super'], ['meta'], ['cmd', 'a']]) {
    const { calls, computer } = store();
    await assert.rejects(() => computer.key('s', { keys }), /The Windows key can't be pressed/, JSON.stringify(keys));
    assert.equal(calls.length, 0);
  }
  const { calls, computer } = store();
  await computer.key('s', { keys: ['ctrl', 'alt', 'shift', 'a'] });
  assert.equal(calls[0].env.BUNNY_KEYS, '^%+a');
});
