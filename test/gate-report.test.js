import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { failureDetail, keepOutput, keepSafely } from '../scripts/gate-report.mjs';

test('a plain failure shows the exit status and no signal', () => {
  const d = failureDetail({ status: 1, signal: null }, []);
  assert.deepEqual(d, ['exit status: 1', 'signal: none']);
});

test('ENOBUFS shows the spawn error and the maxBuffer line', () => {
  const error = Object.assign(new Error('spawnSync npm.cmd ENOBUFS'), { code: 'ENOBUFS' });
  const d = failureDetail({ status: null, signal: 'SIGTERM', error }, []);
  assert.ok(d.includes('exit status: none') && d.includes('signal: SIGTERM'));
  assert.ok(d.some((l) => l.startsWith('spawn error: ENOBUFS')));
  assert.ok(d.some((l) => /maxBuffer/.test(l)));
});

test('a HUNG line is kept with the lines after it', () => {
  const d = failureDetail({ status: 1 }, ['ok', 'HUNG: "x" printed nothing for 4 minutes. The last thing it printed:', 'tail line']);
  assert.ok(d.some((l) => l.startsWith('HUNG:')));
  assert.ok(d.includes('tail line'));
  assert.ok(!d.includes('ok'));
});

test('an EXIT line is kept', () => {
  const line = 'EXIT: "all other unit tests, in parallel" ended with code 1, signal none';
  assert.ok(failureDetail({ status: 1 }, ['x', line]).includes(line));
});

test('a passing result gives exactly the two first lines and no spawn error', () => {
  const d = failureDetail({ status: 0 }, ['fine']);
  assert.deepEqual(d, ['exit status: 0', 'signal: none']);
});

test('a HUNG line keeps the 20 lines after it (the list of tests still running reaches the report), and no more', () => {
  const out = ['HUNG: "x" printed nothing for 4 minutes.', ...Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)];
  const d = failureDetail({ status: 1 }, out);
  assert.ok(d.includes('line 20'));
  assert.ok(!d.includes('line 21'));
});

test('the whole output of a failed step is kept in a file of its own, every line', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bunny-gate-kept-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = Array.from({ length: 500 }, (_, i) => `line ${i + 1}`);
  const file = keepOutput('unit tests', out, join(dir, 'run'));
  assert.equal(file, join(dir, 'run', 'unit-tests.txt'));
  assert.equal(readFileSync(file, 'utf8'), `${out.join('\n')}\n`);
});

const scratch = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bunny-gate-kept-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('only the newest ten kept folders stay; anything else in there is left alone', (t) => {
  const root = scratch(t);
  mkdirSync(join(root, 'my-notes'));
  for (let day = 1; day <= 13; day++) keepSafely(root, (dir) => keepOutput('unit tests', ['x'], dir), { now: new Date(Date.UTC(2026, 0, day)) });
  const names = readdirSync(root).sort();
  assert.equal(names.length, 11);
  assert.ok(names.includes('my-notes'));
  assert.equal(names[0], '2026-01-04T00-00-00-000Z');
  assert.equal(names[9], '2026-01-13T00-00-00-000Z');
});

test('a disk that refuses the write gives a note and never throws, so the failed step stays as it was judged', (t) => {
  const root = join(scratch(t), 'a-file');
  writeFileSync(root, 'not a folder');
  const kept = keepSafely(root, (dir) => keepOutput('unit tests', ['x'], dir));
  assert.equal(kept.result, null);
  assert.match(kept.note, /^not kept: [A-Z]+$/);
});

test('nothing to keep is not a failure to keep', (t) => {
  assert.deepEqual(keepSafely(join(scratch(t), 'none'), () => []), { result: [], note: null });
});

test('kept output is ignored by git and is not packed into the app', () => {
  const at = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.ok(at('.gitignore').split(/\r?\n/).includes('gate-failures/'));
  const packed = JSON.parse(at('package.json')).build.files.filter((p) => !p.startsWith('!'));
  assert.deepEqual(packed.filter((p) => p.startsWith('*') || p.startsWith('gate-failures')), []);
});
