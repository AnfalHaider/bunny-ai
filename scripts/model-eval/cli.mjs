#!/usr/bin/env node
/**
 * node scripts/model-eval.mjs --model <id> [--base-url <https://.../v1>] [--kinds 01,02,04,05,11,12 | --all] [--write-code-ready] [--timeout-min 15]
 *
 * Starts Bunny's server in this process on an INVENTED profile (a fresh temp folder; the real profile is never read), connects ONE OpenAI-compatible endpoint with the key from the
 * environment (BUNNY_EVAL_KEY; the key is never taken from the command line), runs the chosen live-test kinds, and writes:
 *   docs/live-tests/results/model-eval-<date>-<model>.md      the record
 *   src/providers/codeReady.json                              (only with --write-code-ready) the model joins `models` on a passing record, else `notReady` with the reason
 * Free models only, unless the owner names a paid one. Without BUNNY_EVAL_KEY nothing is called: use --help.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS, DEFAULT_KINDS, runKind, verdict, renderReport, resultFileName, updateCodeReady, readCodeReady, writeCodeReady } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HELP = `model-eval: run Bunny's live tests against one model on an invented profile.
  --model <id>            the model id as the provider lists it (required)
  --base-url <url>        an OpenAI-compatible endpoint (default https://openrouter.ai/api/v1)
  --kinds 01,02,...       kinds to run (default ${DEFAULT_KINDS.join(',')}); --all tries every kind and skips the ones that need more than a folder
  --timeout-min <n>       minutes allowed per kind (default 15)
  --write-code-ready      record the verdict in src/providers/codeReady.json
The key is read from BUNNY_EVAL_KEY (never from an argument). Nothing runs without it.`;

function parse(argv) {
  const out = { kinds: DEFAULT_KINDS, timeoutMin: 15 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]; const next = () => argv[++i];
    if (a === '--model') out.model = next(); else if (a === '--base-url') out.baseUrl = next(); else if (a === '--kinds') out.kinds = String(next()).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--all') out.all = true; else if (a === '--timeout-min') out.timeoutMin = Number(next()); else if (a === '--write-code-ready') out.write = true; else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`unknown argument ${a}`);
    if (/^(sk-|nvapi-|or-|Bearer )/i.test(String(argv[i]))) throw new Error('a key must be in BUNNY_EVAL_KEY, never on the command line');
  }
  return out;
}

const args = parse(process.argv.slice(2));
if (args.help || !args.model) { console.log(HELP); process.exit(args.help ? 0 : 2); }
const key = process.env.BUNNY_EVAL_KEY;
if (!key) { console.error('BUNNY_EVAL_KEY is not set: nothing was called. (A key in the environment is the only way in.)'); process.exit(2); }
for (const k of args.kinds) if (!KINDS[k]) { console.error(`unknown kind ${k}`); process.exit(2); }

const { createApp } = await import('../../src/server/app.js');
const { memorySecretStore } = await import('../../src/providers/connections.js');
const tempRoot = await mkdtemp(join(tmpdir(), 'bunny-model-eval-'));
const dataDir = join(tempRoot, 'profile'); await mkdir(dataDir, { recursive: true });
// A weak model's commands must not run loose on this PC: every command runs confined to the invented work folder (Windows low-rights mode); where that is not possible the run stops.
if (process.platform !== 'win32') { console.error('model-eval runs commands only where they can be confined to the work folder (Windows). Nothing was called.'); process.exit(2); }
await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ autoJudgeEnabled: false, confineCommands: 'always' }));
const { makeToken } = await import('../../src/server/requestGuard.js');
const token = makeToken(); // the request guard stays ON: this run is a client of the app like Bunny's own window, with the launch token on every call
const app = await createApp({ dataDir, secretStore: memorySecretStore(), apiToken: token });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const baseUrl = args.baseUrl ?? 'https://openrouter.ai/api/v1';
const connected = await fetch(`${base}/api/providers/openai/connect`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bunny-token': token }, body: JSON.stringify({ apiKey: key, baseUrl }) });
if (!connected.ok) { console.error(`could not connect the endpoint: ${connected.status}`); process.exit(2); }

const testsDir = join(root, 'docs', 'live-tests');
const kinds = args.all ? Object.keys(KINDS).sort() : args.kinds;
const results = [];
for (const kind of kinds) {
  if (KINDS[kind].needs !== 'folder') { results.push({ kind, name: KINDS[kind].dir, skipped: true, needs: KINDS[kind].needs }); continue; }
  console.error(`kind ${kind} ${KINDS[kind].dir} ...`);
  const r = await runKind({ base, providerId: 'openai', model: args.model, kind, testsDir, tempRoot, timeoutMs: args.timeoutMin * 60_000, token });
  console.error(`  score ${r.score}/2${r.run.hardStop ? ` (hard stop: ${r.run.hardStop})` : ''}`);
  results.push(r);
}
const v = verdict(results);
const date = new Date().toISOString().slice(0, 10);
const resultsDir = join(testsDir, 'results'); await mkdir(resultsDir, { recursive: true });
const file = join(resultsDir, resultFileName(args.model, date));
await writeFile(file, renderReport({ model: args.model, providerId: 'openai', results, verdict: v, date }), 'utf8');
if (args.write) {
  const target = join(root, 'src', 'providers', 'codeReady.json');
  await writeCodeReady(target, updateCodeReady(await readCodeReady(target), { id: args.model, source: relative(root, file).split('\\').join('/'), date, verdict: v }));
}
console.log(`${v.pass ? 'PASS' : 'NOT READY'} ${v.total}/${v.best}${v.reasons.length ? `: ${v.reasons.join('; ')}` : ''}\n${relative(root, file)}`);
await new Promise((r) => { app.server.close(() => r()); app.server.closeAllConnections?.(); });
await rm(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
process.exit(v.pass ? 0 : 1);
