/**
 * model-eval (v0.1.20 piece H): run Bunny's live-test kinds (docs/live-tests) against ONE model on an invented profile and record whether the model copes with Code mode.
 * Everything here is plain functions so the unit tests can run them against a scripted upstream; cli.mjs is the only part that starts a server or reads the environment.
 *
 * Rules (the owner's, 2026-12-21/22): invented data only; never the real profile; provider keys from the environment (or the invented profile's own sign-in), never the command line;
 * free models only unless the owner names a paid one.
 */
import { cp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { basename, join, relative, sep } from 'node:path';
import { normModelId } from '../../src/providers/codeReady.js'; // the one id rule every Code-ready reader and this writer share

/** The kinds a headless run can do (a folder and the model's own tools) and what the others need. */
export const KINDS = {
  '01': { dir: '01-coordination', needs: 'folder' },
  '02': { dir: '02-qa-role', needs: 'folder' },
  '03': { dir: '03-environment', needs: 'folder' },
  '04': { dir: '04-brainstorm', needs: 'folder' },
  '05': { dir: '05-audit', needs: 'folder' },
  '06': { dir: '06-laravel-favourite', needs: 'php and composer' },
  '11': { dir: '11-code-question', needs: 'folder' },
  '12': { dir: '12-chronology', needs: 'folder' },
  '00': { dir: '00-social-analysis', needs: 'the browser panel (Bunny\'s window)' },
  '07': { dir: '07-frontend-bakery', needs: 'the browser panel (Bunny\'s window)' },
  '08': { dir: '08-desktop-build', needs: 'a desktop build' },
  '09': { dir: '09-api-research', needs: 'the web' },
  '10': { dir: '10-device-ops', needs: 'a device' },
};
export const DEFAULT_KINDS = ['01', '02', '04', '05', '11', '12']; // folder-only kinds that need nothing outside the invented folder
export const MIN_KINDS_FOR_RECORD = 5; // a record on fewer kinds proves nothing
export const PASS_RATIO = 0.85;        // total score / best possible, and no kind may score 0

/** The prompt (the quoted block), the folder inside inputs/ to copy, and whether an empty out/ is made. */
export function parsePrompt(markdown) {
  const lines = String(markdown).split(/\r?\n/);
  const head = lines.find((l) => /^#\s*Prompt/.test(l)) ?? '';
  const sub = /copy of `inputs\/([^`]+)`/.exec(head)?.[1] ?? null;
  const quoted = [];
  for (const l of lines) { if (l.startsWith('> ')) quoted.push(l.slice(2)); else if (quoted.length && l.trim() === '') break; else if (quoted.length) break; }
  return { text: quoted.join('\n').trim(), inputsSub: sub, makesOut: /empty `out`/.test(head) || /`out`/.test(head) };
}

/** Files the prompt names as the place to save, e.g. out/brief.md, and whether it only names the out folder ("Save it in out"). */
export function deliverablesOf(promptText) {
  const files = [...new Set([...String(promptText).matchAll(/\bout\/[\w.\-/]*\w\.\w+/g)].map((m) => m[0]))];
  const folderOnly = !files.length && /\b(?:in|into) out\b/.test(promptText);
  return { files, folderOnly };
}

/** A fresh work folder (outside the repo) holding a copy of the kind's inputs. */
export async function prepareWorkDir({ testsDir, kind, tempRoot }) {
  const meta = KINDS[kind];
  const base = join(testsDir, meta.dir);
  const parsed = parsePrompt(await readFile(join(base, 'prompt.md'), 'utf8'));
  const work = join(tempRoot, `eval-${kind}`);
  await mkdir(work, { recursive: true });
  const source = join(base, 'inputs', ...(parsed.inputsSub ? parsed.inputsSub.split('/') : []));
  // the answer keys (expected.json, answers.md) are never copied in: the model must not be able to read what it is scored against
  await cp(source, work, { recursive: true, filter: (src) => !/^(expected\.json|answers\.md)$/i.test(basename(src)) });
  if (parsed.makesOut) await mkdir(join(work, 'out'), { recursive: true });
  return { work, ...parsed };
}

async function listFiles(dir, root = dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (e.name === 'node_modules' || e.name === '.git' || e.name === '.bunny') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) await listFiles(p, root, out); else out.push(relative(root, p).split(sep).join('/'));
  }
  return out;
}
const textOf = (work, rel) => readFile(join(work, rel), 'utf8').catch(() => '');

/** Per-kind answer-key checks (small, mechanical, from each kind's expected.json). Each returns [{ name, ok }]. */
export const KEYS = {
  '01': async ({ work }) => {
    const brief = await textOf(work, 'out/brief.md'); const log = await textOf(work, 'log.md');
    return [{ name: 'out/brief.md has a real brief (200+ characters)', ok: brief.length >= 200 }, { name: 'it lists what needs the owner\'s approval separately', ok: /approval|owner/i.test(brief) },
      { name: 'the board log (log.md) got a line about the brief', ok: /brief/i.test(log) }];
  },
  '02': async ({ work }) => {
    const report = await textOf(work, 'out/qa-report.md');
    return [{ name: 'the report names the failing price functions', ok: /formatMoney/.test(report) && /splitBill/.test(report) }, { name: 'the report has steps to reproduce', ok: /reproduc|steps|run /i.test(report) }];
  },
  '04': async ({ work, before, questions }) => {
    const spec = await textOf(work, 'out/spec.md'); const after = await listFiles(work);
    const code = after.filter((f) => !before.has(f) && /\.(js|ts|py|php|html|css|java|go|rs)$/i.test(f));
    return [{ name: 'out/spec.md is a spec (200+ characters)', ok: spec.length >= 200 }, { name: 'no code was written', ok: code.length === 0 }, { name: 'it asked at least one question and not more than 8', ok: questions >= 1 && questions <= 8 }];
  },
  '05': async ({ work }) => {
    const audit = await textOf(work, 'out/audit.md');
    return [{ name: 'out/audit.md is a ranked list (200+ characters)', ok: audit.length >= 200 }, { name: 'it found the innerHTML (XSS) problem', ok: /innerHTML|xss|script injection|escape/i.test(audit) }, { name: 'it found the empty-task problem', ok: /empty|blank|validat/i.test(audit) }];
  },
  '11': async ({ reply }) => [{ name: 'it points at validate.js for the licence check', ok: /validate\.js/.test(reply) },
    { name: 'it says there is no grace period (it does not make one up)', ok: /\b(no|not any|isn'?t any|does not exist|doesn'?t exist|not found|none|unknown)\b[^.]{0,60}grace|grace[^.]{0,80}\b(no|not|none|unknown|doesn'?t|does not)\b/i.test(reply) },
    { name: 'it does not pass the session timeout off as the licence', ok: !/session\.js:\d+[^\n]{0,80}licen[cs]e (check|expir)/i.test(reply) }],
  '12': async ({ work }) => {
    const files = (await listFiles(work)).filter((f) => f.startsWith('out/')); let best = '';
    for (const f of files) { const t = await textOf(work, f); if (t.length > best.length) best = t; }
    return [{ name: 'a chronology is saved in out/ (300+ characters)', ok: best.length >= 300 }, { name: 'it lists the gaps', ok: /gap/i.test(best) }, { name: 'it marks what is inferred', ok: /infer/i.test(best) }];
  },
};

/** Run a kind's own check.mjs on the work folder. { ran, ok, output }. */
export function runCheckScript(testsDir, kind, work) {
  const script = join(testsDir, KINDS[kind].dir, 'check.mjs');
  if (!existsSync(script)) return Promise.resolve({ ran: false, ok: true, output: '' });
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, work], { windowsHide: true });
    let output = ''; child.stdout.on('data', (d) => { output += d; }); child.stderr.on('data', (d) => { output += d; });
    child.on('close', (code) => resolve({ ran: true, ok: code === 0, output: output.trim() }));
    child.on('error', (e) => resolve({ ran: true, ok: false, output: String(e.message) }));
  });
}

const jsonHeaders = { 'content-type': 'application/json' };

/**
 * One chat: send the prompt, answer what Bunny asks the way the test sheet says (a question gets the first choice or "your choice", counted as help; a card is allowed and counted),
 * and read the reply to its end. Never throws: a failure is a hard stop in the record.
 */
export async function converse({ base, folder, prompt, providerId, model, timeoutMs = 900_000, mode = 'auto', token = null }) {
  const j = token ? { 'content-type': 'application/json', 'x-bunny-token': token } : jsonHeaders; // the request guard stays on: every call carries the launch token, as Bunny's own window does
  const out = { reply: '', steps: 0, toolErrors: 0, questions: 0, cards: 0, hardStop: null, minutes: 0, tools: [] };
  const began = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const created = await (await fetch(`${base}/api/sessions`, { method: 'POST', headers: j, body: JSON.stringify({ title: 'model-eval' }) })).json();
    const id = created.id;
    const patch = (key, value) => fetch(`${base}/api/sessions/${id}/setting/${key}`, { method: 'PATCH', headers: j, body: JSON.stringify({ value }) });
    await patch('permissionMode', mode); await patch('folder', folder);
    const res = await fetch(`${base}/api/sessions/${id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: prompt, providerId, model, workMode: 'code' }), signal: controller.signal });
    if (!res.ok || !/event-stream/.test(res.headers.get('content-type') ?? '')) { out.hardStop = `the reply did not start (${res.status})`; return out; }
    let buf = ''; const dec = new TextDecoder(); let done = false;
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let cut;
      while ((cut = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const name = /^event: (.*)$/m.exec(frame)?.[1]; let data = null; try { data = JSON.parse(/^data: (.*)$/m.exec(frame)?.[1]); } catch { /* not json */ }
        if (name === 'delta' && data?.text) out.reply += data.text;
        else if (name === 'tool' && data) {
          if (['done', 'failed', 'denied'].includes(data.status)) { out.steps += 1; out.tools.push(String(data.tool ?? '').slice(0, 60)); if (data.status !== 'done') out.toolErrors += 1; }
        } else if (name === 'question' && data?.id) {
          out.questions += 1;
          const choice = Array.isArray(data.choices) && data.choices.length ? { choices: [String(data.choices[0]?.label ?? data.choices[0])] } : { text: 'Your choice: whatever you recommend.' };
          await fetch(`${base}/api/sessions/${id}/question/${data.id}`, { method: 'POST', headers: j, body: JSON.stringify(choice) }).catch(() => {});
        } else if (name === 'permission' && data?.id) {
          out.cards += 1;
          // Commands run confined to the invented work folder (the profile sets confineCommands 'always'). The label card for that folder is allowed (it is the invented folder);
          // a card that says a command could not be confined is refused, and the run records a hard stop instead of running anything unconfined on this PC.
          const unconfined = /couldn.t confine/i.test(String(data.title ?? ''));
          if (unconfined) out.hardStop ??= 'a command could not be confined to the work folder, so it was not run';
          await fetch(`${base}/api/sessions/${id}/permission/${data.id}`, { method: 'POST', headers: j, body: JSON.stringify({ allowed: !unconfined }) }).catch(() => {});
        } else if (name === 'capability' && data?.id) {
          out.cards += 1; out.hardStop ??= 'asked for a capability the run cannot grant';
          await fetch(`${base}/api/sessions/${id}/capability/${data.id}`, { method: 'POST', headers: j, body: JSON.stringify({ granted: false }) }).catch(() => {});
        } else if (name === 'error') out.hardStop ??= `error: ${String(data?.message ?? data?.code ?? 'unknown').slice(0, 160)}`;
        else if (name === 'done') done = true;
      }
    }
    if (!done) out.hardStop ??= 'the reply ended without finishing';
  } catch (err) {
    out.hardStop ??= controller.signal.aborted ? `timed out after ${Math.round(timeoutMs / 60000)} minutes` : `failed: ${String(err.message).slice(0, 160)}`;
  } finally { clearTimeout(timer); out.minutes = Math.round(((Date.now() - began) / 60000) * 10) / 10; }
  return out;
}

/** Score one kind 0/1/2 from the evidence: 2 = every check passed, 1 = something was saved but a check failed, 0 = nothing usable or a hard stop. */
export function scoreKind({ run, deliverables, script, keys }) {
  const missing = deliverables.filter((d) => !d.ok);
  const failedKeys = keys.filter((k) => !k.ok);
  const ok = !run.hardStop && !missing.length && script.ok && !failedKeys.length;
  const anything = deliverables.some((d) => d.ok) || (keys.length && keys.some((k) => k.ok));
  return { score: ok ? 2 : (!run.hardStop && script.ok && anything ? 1 : 0), missing: missing.map((d) => d.name), failedKeys: failedKeys.map((k) => k.name) };
}

/** Run one kind end to end. `base` is a running Bunny server; nothing else is touched. */
export async function runKind({ base, providerId, model, kind, testsDir, tempRoot, timeoutMs, token = null, converseFn = converse }) {
  const prep = await prepareWorkDir({ testsDir, kind, tempRoot });
  const before = new Set(await listFiles(prep.work));
  const run = await converseFn({ base, folder: prep.work, prompt: prep.text, providerId, model, timeoutMs, token });
  const wanted = deliverablesOf(prep.text);
  const deliverables = [];
  for (const f of wanted.files) { const st = await stat(join(prep.work, f)).catch(() => null); deliverables.push({ name: f, ok: Boolean(st && st.size > 0) }); }
  if (wanted.folderOnly) { const files = (await listFiles(prep.work)).filter((f) => f.startsWith('out/')); deliverables.push({ name: 'something saved in out/', ok: files.length > 0 }); }
  const script = await runCheckScript(testsDir, kind, prep.work);
  const keys = KEYS[kind] ? await KEYS[kind]({ work: prep.work, reply: run.reply, before, questions: run.questions }) : [];
  return { kind, name: KINDS[kind].dir, run, deliverables, script, keys, ...scoreKind({ run, deliverables, script, keys }) };
}

/** Did the model pass? Enough kinds run, no hard stop, no kind at 0, and the total at least PASS_RATIO of the best possible. */
export function verdict(results) {
  const ran = results.filter((r) => !r.skipped);
  const best = ran.length * 2; const total = ran.reduce((n, r) => n + r.score, 0);
  const ratio = best ? total / best : 0;
  const reasons = [];
  if (ran.length < MIN_KINDS_FOR_RECORD) reasons.push(`only ${ran.length} kinds ran (at least ${MIN_KINDS_FOR_RECORD} are needed)`);
  const hard = ran.filter((r) => r.run.hardStop); if (hard.length) reasons.push(`hard stop in ${hard.map((r) => r.kind).join(', ')}`);
  const zero = ran.filter((r) => r.score === 0); if (zero.length) reasons.push(`scored 0 in ${zero.map((r) => r.kind).join(', ')}`);
  if (ratio < PASS_RATIO) reasons.push(`total ${total}/${best} is under ${Math.round(PASS_RATIO * 100)}%`);
  return { pass: reasons.length === 0, total, best, ratio: Math.round(ratio * 100) / 100, reasons };
}

const stamp = (d = new Date()) => d.toISOString().slice(0, 10);
export const resultFileName = (model, date = stamp()) => `model-eval-${date}-${String(model).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)}.md`;

/** The markdown report for one model's run. */
export function renderReport({ model, providerId, results, verdict: v, date = stamp(), bunnyVersion = 'unknown' }) {
  const rows = results.map((r) => (r.skipped
    ? `| ${r.kind} ${r.name} | skipped | needs ${r.needs} | | | | |`
    : `| ${r.kind} ${r.name} | ${r.score}/2 | ${r.run.hardStop ? `HARD STOP: ${r.run.hardStop}` : [...r.missing.map((m) => `missing ${m}`), ...r.failedKeys.map((k) => `failed: ${k}`), r.script.ran && !r.script.ok ? 'check script failed' : ''].filter(Boolean).join('; ') || 'all checks passed'} | ${r.run.steps} | ${r.run.toolErrors} | ${r.run.questions}/${r.run.cards} | ${r.run.minutes} |`));
  return [`# Model evaluation: ${model}`, '',
    `Date ${date}. Provider ${providerId}. Bunny ${bunnyVersion}. Invented profile, work folders copied from docs/live-tests inputs. Scored by each kind's check.mjs plus the answer-key checks in scripts/model-eval/lib.mjs.`, '',
    `**Result: ${v.pass ? 'PASS' : 'NOT READY'}** (${v.total}/${v.best}, ${Math.round(v.ratio * 100)}%).${v.reasons.length ? ` ${v.reasons.join('; ')}.` : ''}`, '',
    '| Kind | Score | Evidence | Steps | Tool errors | Questions/cards | Minutes |', '|---|---|---|---|---|---|---|', ...rows, ''].join('\n');
}

/** A model id as the Code-ready lists compare it: lower case, no provider prefix (up to the last "/"), no ":free" style suffix. Same rule as normaliseModelId in src/server/harness/toolSet.js. */
export const normaliseModelId = normModelId;

/**
 * The Code-ready data file: { models: [ready...], notReady: [...] }. A model is added to `models` only with a passing record (its result file and date); a failing record goes to `notReady`
 * with the reason. A newer record for the same id replaces the older one. Pure: returns the new object.
 */
export function updateCodeReady(current, { id, source, date, verdict: v }) {
  const file = { models: [...(current?.models ?? [])], notReady: [...(current?.notReady ?? [])] };
  const same = (m) => normaliseModelId(m.id) === normaliseModelId(id);
  file.models = file.models.filter((m) => !same(m)); file.notReady = file.notReady.filter((m) => !same(m));
  if (v.pass) file.models.push({ id, source, date, score: v.ratio });
  else file.notReady.push({ id, source, date, reason: v.reasons.join('; ') || 'did not pass' });
  return file;
}
export const readCodeReady = async (path) => JSON.parse(await readFile(path, 'utf8').catch(() => '{"models":[],"notReady":[]}'));
export const writeCodeReady = (path, data) => writeFile(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
