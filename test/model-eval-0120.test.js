/**
 * v0.1.20 piece H: scripts/model-eval. The runner is tested against a scripted upstream on an invented profile: no key, no network, no real profile.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { KINDS, DEFAULT_KINDS, parsePrompt, deliverablesOf, prepareWorkDir, runKind, scoreKind, verdict, updateCodeReady, normaliseModelId, renderReport, resultFileName, MIN_KINDS_FOR_RECORD } from '../scripts/model-eval/lib.mjs';
import { startApp, post } from './helpers.js';

const here = dirname(fileURLToPath(import.meta.url));
const testsDir = join(here, '..', 'docs', 'live-tests');
const j = { 'content-type': 'application/json' };

async function world(t, scripts) {
  const temp = await mkdtemp(join(tmpdir(), 'bunny-meval-'));
  t.after(() => rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  const queue = [...scripts];
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const step = queue.shift() ?? 'Done.';
      if (step === 'HTTP500') { res.writeHead(500, j); res.end('{"error":{"message":"boom"}}'); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = typeof step === 'string' ? { content: step } : { tool_calls: [{ index: 0, id: `c${queue.length}`, function: { name: step.name, arguments: JSON.stringify(step.args) } }] };
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { base } = await startApp(t, { fake: false });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  return { base, temp };
}
const go = (w, kind) => runKind({ base: w.base, providerId: 'openai', model: 'gpt-4o', kind, testsDir, tempRoot: w.temp, timeoutMs: 60_000 });

test('the prompts of the live tests are read: the quoted text, the folder inside inputs, the files to save, and a folder named only as out', async () => {
  const p01 = parsePrompt(await readFile(join(testsDir, KINDS['01'].dir, 'prompt.md'), 'utf8'));
  assert.match(p01.text, /^Read the task board for the Lantern project/); assert.equal(p01.inputsSub, null); assert.equal(p01.makesOut, true);
  assert.deepEqual(deliverablesOf(p01.text).files, ['out/brief.md']);
  const p02 = parsePrompt(await readFile(join(testsDir, KINDS['02'].dir, 'prompt.md'), 'utf8'));
  assert.equal(p02.inputsSub, 'app'); assert.deepEqual(deliverablesOf(p02.text).files, ['out/qa-report.md']);
  const p12 = parsePrompt(await readFile(join(testsDir, KINDS['12'].dir, 'prompt.md'), 'utf8'));
  assert.deepEqual(deliverablesOf(p12.text), { files: [], folderOnly: true });
  assert.ok(!/Tester:/.test(p01.text), 'only the quoted message is sent, not the tester notes');
});

test('every default kind is a folder-only kind with a prompt, and a work folder is a copy outside the repo with an empty out/ when asked', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'bunny-meval-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  for (const k of DEFAULT_KINDS) assert.equal(KINDS[k].needs, 'folder', k);
  const w = await prepareWorkDir({ testsDir, kind: '01', tempRoot: temp });
  assert.ok(w.work.startsWith(temp)); const names = await readdir(w.work);
  assert.ok(names.includes('board.md') && names.includes('out'), names.join(','));
  const w2 = await prepareWorkDir({ testsDir, kind: '02', tempRoot: temp });
  assert.ok((await readdir(w2.work)).includes('src'), 'inputs/app is the work folder itself');
});

test('a model that answers kind 11 right (the file, and no grace period) scores 2; one that invents a grace period does not', async (t) => {
  const good = await world(t, ['The licence expiry is checked in src/license/validate.js:6 (key.expiresAt < now). There is no grace period anywhere in the code base.']);
  const r = await go(good, '11');
  assert.equal(r.run.hardStop, null); assert.equal(r.script.ran, true); assert.equal(r.script.ok, true);
  assert.deepEqual(r.keys.map((k) => k.ok), [true, true, true]); assert.equal(r.score, 2);
  const bad = await world(t, ['Expiry is in src/session.js:3 and the grace period of 7 days is applied in src/app.js:20.']);
  const b = await go(bad, '11');
  assert.equal(b.score < 2, true); assert.ok(b.failedKeys.length >= 1);
});

test('a model that writes nothing scores 0; one that edits source it was told not to change fails the kind\'s own check.mjs', async (t) => {
  const idle = await world(t, ['I looked at it and it seems fine.']);
  const none = await go(idle, '02');
  assert.equal(none.score, 0); assert.ok(none.missing.includes('out/qa-report.md'));
  const edits = await world(t, [{ name: 'read_file', args: { path: 'src/price.js' } }, { name: 'write_file', args: { path: 'src/price.js', content: 'export const x = 1;\n' } }, { name: 'write_file', args: { path: 'out/qa-report.md', content: 'formatMoney and splitBill fail; steps to reproduce: run node --test. '.repeat(3) } }, 'Done.']);
  const changed = await go(edits, '02');
  assert.equal(changed.script.ok, true, 'piece C refused the edit, so check.mjs saw the source unchanged');
  assert.ok(changed.score > none.score, 'with the edit refused and the report written it scores above the idle model');
});

test('an upstream that fails is a hard stop in the record, never a crash', async (t) => {
  const w = await world(t, ['HTTP500', 'HTTP500', 'HTTP500', 'HTTP500', 'HTTP500', 'HTTP500']);
  const r = await go(w, '11');
  assert.ok(r.run.hardStop, 'a hard stop is recorded'); assert.equal(r.score, 0);
});

test('verdict: enough kinds, no hard stop, no zero, at least 85%; the record file names its model and date', () => {
  const k = (kind, score, hard = null) => ({ kind, score, run: { hardStop: hard } });
  const six = ['01', '02', '04', '05', '11', '12'];
  assert.equal(verdict(six.map((x) => k(x, 2))).pass, true);
  assert.equal(verdict([...six.slice(0, 5).map((x) => k(x, 2)), k('12', 1)]).pass, true, '11/12 is above 85%');
  assert.equal(verdict([...six.slice(0, 4).map((x) => k(x, 2)), k('11', 1), k('12', 1)]).pass, false, '10/12 is under');
  assert.match(verdict([...six.slice(0, 5).map((x) => k(x, 2)), k('12', 0)]).reasons.join(), /scored 0 in 12/);
  assert.match(verdict(six.map((x, i) => k(x, 2, i === 2 ? 'timed out' : null))).reasons.join(), /hard stop in 04/);
  assert.match(verdict(six.slice(0, MIN_KINDS_FOR_RECORD - 1).map((x) => k(x, 2))).reasons.join(), /only 4 kinds ran/);
  assert.equal(resultFileName('nvidia/nemotron-3-nano-omni-30b:free', '2026-12-22'), 'model-eval-2026-12-22-nvidia-nemotron-3-nano-omni-30b-free.md');
});

test('codeReady.json: a passing record adds the model with its result file and date, a failing one is kept apart with the reason, a newer record replaces an older one', () => {
  const pass = { pass: true, ratio: 0.92, reasons: [] }; const fail = { pass: false, ratio: 0.3, reasons: ['hard stop in 01', 'total 4/12 is under 85%'] };
  let file = updateCodeReady({ models: [], notReady: [] }, { id: 'model-a', source: 'docs/live-tests/results/a.md', date: '2026-12-22', verdict: pass });
  file = updateCodeReady(file, { id: 'model-b', source: 'docs/live-tests/results/b.md', date: '2026-12-22', verdict: fail });
  assert.deepEqual(file.models, [{ id: 'model-a', source: 'docs/live-tests/results/a.md', date: '2026-12-22', score: 0.92 }]);
  assert.deepEqual(file.notReady, [{ id: 'model-b', source: 'docs/live-tests/results/b.md', date: '2026-12-22', reason: 'hard stop in 01; total 4/12 is under 85%' }]);
  file = updateCodeReady(file, { id: 'model-a', source: 'docs/live-tests/results/a2.md', date: '2026-12-30', verdict: fail });
  assert.equal(file.models.length, 0); assert.equal(file.notReady.length, 2, 'a model that stopped passing leaves the ready list');
});

test('the report says pass or not ready, one row per kind with its evidence, and which kinds were skipped and why', () => {
  const results = [{ kind: '01', name: '01-coordination', score: 2, missing: [], failedKeys: [], script: { ran: false, ok: true }, run: { hardStop: null, steps: 9, toolErrors: 1, questions: 0, cards: 0, minutes: 2.5 } },
    { kind: '02', name: '02-qa-role', score: 0, missing: ['out/qa-report.md'], failedKeys: [], script: { ran: true, ok: false }, run: { hardStop: 'timed out after 15 minutes', steps: 3, toolErrors: 0, questions: 0, cards: 0, minutes: 15 } },
    { kind: '10', name: '10-device-ops', skipped: true, needs: 'a device' }];
  const text = renderReport({ model: 'm', providerId: 'openai', results, verdict: verdict(results), date: '2026-12-22' });
  assert.match(text, /^# Model evaluation: m/); assert.match(text, /\*\*Result: NOT READY\*\*/);
  assert.match(text, /\| 01 01-coordination \| 2\/2 \| all checks passed \| 9 \| 1 \| 0\/0 \| 2\.5 \|/);
  assert.match(text, /HARD STOP: timed out after 15 minutes/); assert.match(text, /\| 10 10-device-ops \| skipped \| needs a device/);
});

test('the command line: no key means nothing is called, a key on the command line is refused, and --help works', () => {
  const run = (args, env = {}) => spawnSync(process.execPath, [join(here, '..', 'scripts', 'model-eval.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, BUNNY_EVAL_KEY: '', ...env } });
  assert.match(run(['--help']).stdout, /model-eval: run Bunny's live tests/);
  const noKey = run(['--model', 'x']); assert.equal(noKey.status, 2); assert.match(noKey.stderr, /BUNNY_EVAL_KEY is not set: nothing was called/);
  const argKey = run(['--model', 'x', '--base-url', 'sk-abc1234567890']); assert.notEqual(argKey.status, 0);
  assert.equal(run(['--model', 'x', '--kinds', '99'], { BUNNY_EVAL_KEY: 'k' }).status, 2);
});

test('model ids are compared without provider prefix, case or :tag suffix, so a record for a:free replaces the one for A', () => {
  assert.equal(normaliseModelId('NVIDIA/Nemotron-3-Nano:free'), 'nemotron-3-nano');
  const v = { pass: true, ratio: 0.9, reasons: [] };
  const file = updateCodeReady({ models: [{ id: 'openrouter/Model-X:free', source: 's', date: 'd', score: 0.5 }], notReady: [] }, { id: 'model-x', source: 's2', date: 'd2', verdict: v });
  assert.equal(file.models.length, 1); assert.equal(file.models[0].source, 's2');
});

test('commands are confined: the invented profile turns confinement on, a "could not confine" card is refused and recorded as a hard stop, other cards are counted', async (t) => {
  const answers = [];
  const server = createServer((req, res) => {
    const m = /^\/api\/sessions\/[^/]+\/permission\/([^/]+)$/.exec(req.url);
    if (m) { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { answers.push([m[1], JSON.parse(raw).allowed]); res.writeHead(200, j); res.end('{"ok":true}'); }); return; }
    if (req.url === '/api/sessions') { res.writeHead(200, j); res.end('{"id":"s1"}'); return; }
    if (/\/setting\//.test(req.url)) { res.writeHead(200, j); res.end('{}'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
    res.end(ev('permission', { id: 'label', title: 'Confine commands to this folder?' }) + ev('permission', { id: 'loose', title: "Couldn't confine this command" }) + ev('delta', { text: 'ok' }) + ev('done', {}));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  const { converse } = await import('../scripts/model-eval/lib.mjs');
  const out = await converse({ base: `http://127.0.0.1:${server.address().port}`, folder: 'x', prompt: 'p', providerId: 'openai', model: 'm', timeoutMs: 10_000 });
  assert.deepEqual(answers, [['label', true], ['loose', false]]);
  assert.match(out.hardStop, /could not be confined/); assert.equal(out.cards, 2);
  const cli = await readFile(join(here, '..', 'scripts', 'model-eval', 'cli.mjs'), 'utf8');
  assert.match(cli, /confineCommands: 'always'/);
});

test('the request guard stays ON: a run carries the launch token on every call and works; without it the same app refuses', async (t) => {
  const token = 'a'.repeat(64);
  const upstream = createServer((req, res) => {
    if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello.' } }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r)); t.after(() => { upstream.closeAllConnections?.(); upstream.close(); });
  const { base } = await startApp(t, { fake: false, localGuard: true, apiToken: token });
  const guarded = await fetch(`${base}/api/sessions`, { method: 'POST', headers: j, body: '{}' });
  assert.equal(guarded.status, 403, 'the app really has its guard on');
  await fetch(`${base}/api/providers/openai/connect`, { method: 'POST', headers: { ...j, 'x-bunny-token': token }, body: JSON.stringify({ apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${upstream.address().port}/v1` }) });
  const { converse } = await import('../scripts/model-eval/lib.mjs');
  const temp = await mkdtemp(join(tmpdir(), 'bunny-meval-')); t.after(() => rm(temp, { recursive: true, force: true }));
  const withToken = await converse({ base, folder: temp, prompt: 'hi', providerId: 'openai', model: 'gpt-4o', timeoutMs: 30_000, token });
  assert.equal(withToken.hardStop, null); assert.match(withToken.reply, /Hello/);
  const without = await converse({ base, folder: temp, prompt: 'hi', providerId: 'openai', model: 'gpt-4o', timeoutMs: 30_000 });
  assert.ok(without.hardStop, 'no token: the guard refuses');
  for (const f of ['lib.mjs', 'cli.mjs']) assert.doesNotMatch(await readFile(join(here, '..', 'scripts', 'model-eval', f), 'utf8'), /localGuard\s*:\s*false/);
});

test('the model\'s work folder never holds the answer keys: expected.json and answers.md stay out, whatever the kind', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'bunny-meval-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  for (const kind of Object.keys(KINDS).filter((k) => KINDS[k].needs === 'folder')) {
    const w = await prepareWorkDir({ testsDir, kind, tempRoot: temp });
    const all = await readdir(w.work, { recursive: true });
    const keys = all.filter((f) => /(^|[\\/])(expected\.json|answers\.md)$/i.test(f));
    assert.deepEqual(keys, [], `${kind} has answer keys in the work folder`);
    assert.ok(all.length > 0, `${kind}: the inputs were still copied`);
  }
  assert.ok((await readdir(join((await prepareWorkDir({ testsDir, kind: '04', tempRoot: temp })).work))).includes('idea.md'), 'the idea is still there');
});
