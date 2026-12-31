// The gate: the one command that proves a change is safe to push (AGENTS.md O2).
// Runs every check in order, keeps going after a failure so the report is complete,
// and exits non-zero if any check failed. Paste its output into the report.
//
//   node scripts/gate.mjs            everything
//   node scripts/gate.mjs --quick    skip the end-to-end suite (local iteration only, never for a push)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditStep, exceptionsSource } from './audit-exceptions.mjs';
import { failureDetail, judgeReport, keepFailures, keepOutput, keepSafely } from './gate-report.mjs';
import { FAIL_MARKS } from './gate-marks.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const quick = process.argv.includes('--quick');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

const results = [];
function step(name, cmd, args, { tail = 6, ok = (r) => r.status === 0, failures = false, lines = null, env = null, extra = null } = {}) {
  const t0 = Date.now();
  // Only npm/npx (.cmd files on Windows) need a shell; a shell would mangle git patterns and paths with spaces.
  const shell = process.platform === 'win32' && /\.cmd$/.test(cmd);
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', shell, maxBuffer: 64 << 20, ...(env ? { env } : {}) });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split(/\r?\n/);
  const extraInfo = extra ? extra(r) : null; // { lines, fail }: more to print, and a failure the exit status did not show
  const pass = ok(r, out) && !extraInfo?.fail;
  const shown = lines ? lines(r) : out.slice(-tail); // a step may say what to show instead of its last lines (the audit prints JSON)
  results.push({ name, pass, secs: Math.round((Date.now() - t0) / 1000) });
  console.log(`\n== ${pass ? 'PASS' : 'FAIL'}  ${name}  (${Math.round((Date.now() - t0) / 1000)}s)`);
  console.log(shown.map((l) => `   ${l}`).join('\n'));
  if (extraInfo?.lines?.length) console.log(extraInfo.lines.map((l) => `   ${l}`).join('\n'));
  // GATE-WHY: every failed step says how it ended (exit status, signal, spawn error such as ENOBUFS, and any HUNG:/EXIT: lines).
  if (!pass) {
    console.log('   -- why it failed --');
    console.log([...failureDetail(r, out), ...(extraInfo?.why ?? [])].map((l) => `   ${l}`).join('\n'));
  }
  // GATE-NAMES: a failed test run names what failed (the last few lines hid it three times): every failing-test line, each failure's assertion line, and the totals.
  if (failures && !pass) {
    const marks = out.filter((l) => FAIL_MARKS.test(l));
    console.log(`   -- what failed (${marks.length} marked lines${marks.length > 120 ? ', the first 120' : ''}) --`);
    console.log(marks.slice(0, 120).map((l) => `   ${l.slice(0, 300)}`).join('\n'));
    // the whole output, beside the end-to-end error files (gate-failures/ is not tracked and no run empties it)
    const saved = keepSafely(join(root, 'gate-failures'), (dir) => keepOutput(name, out, dir));
    console.log(`   ${saved.note ?? `kept: ${saved.result}`}`);
  }
}

// A secret in the repository is a leak with a permanent history: tracked files only, values never printed.
function secretScan() {
  const t0 = Date.now();
  const files = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).stdout.split(/\r?\n/).filter(Boolean)
    .filter((f) => !/^(node_modules|dist|dist-next|test-results)\//.test(f) && !/\.(png|jpe?g|webp|ico|exe|blockmap|woff2?)$/i.test(f));
  const pattern = /(sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AIza[0-9A-Za-z_-]{30,}|xox[bp]-[A-Za-z0-9-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY)/;
  // Invented values used by the tests are allowed; they say so in the value itself.
  const invented = /(test|fake|example|dummy|super|should|roundtrip|integrity|0000|1234|4321|4242|9999|xxxx|abcdef)/i;
  const hits = [];
  for (const f of files) {
    let text;
    try { text = readFileSync(join(root, f), 'utf8'); } catch { continue; }
    text.split(/\r?\n/).forEach((line, i) => {
      const m = pattern.exec(line);
      if (m && !invented.test(m[0])) hits.push(`${f}:${i + 1} (${m[0].slice(0, 4)}…)`);
    });
  }
  const pass = hits.length === 0;
  results.push({ name: 'secret scan', pass, secs: Math.round((Date.now() - t0) / 1000) });
  console.log(`\n== ${pass ? 'PASS' : 'FAIL'}  secret scan  (${files.length} tracked files)`);
  if (!pass) console.log(hits.map((h) => `   ${h}`).join('\n'));
}

// G1-6: the family's limits are enforced by git hooks; a checkout where they are missing or pointed elsewhere is not guarded.
function hooksWired() {
  const t0 = Date.now();
  const problems = [];
  if (existsSync(join(root, '.bootstrap', 'policy.json'))) {
    // ".githooks" here, or an absolute path to a ".githooks" folder (worktrees share the main checkout's setting)
    const hp = spawnSync('git', ['config', '--get', 'core.hooksPath'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    const dir = hp ? resolve(root, hp) : null;
    // it must be THIS checkout's .githooks, or the main checkout's (worktrees share one setting): compared by real path
    const common = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    const real = (x) => { try { return realpathSync(x); } catch { return null; } };
    const allowed = [real(join(root, '.githooks')), common ? real(join(dirname(common), '.githooks')) : null].filter(Boolean);
    if (!dir || !real(dir) || !allowed.includes(real(dir))) problems.push(`core.hooksPath is "${hp || 'unset'}", not this checkout's or the main checkout's .githooks folder`);
    else for (const h of ['pre-commit', 'pre-push']) if (!existsSync(join(dir, h))) problems.push(`${join(dir, h)} is missing`);
  }
  const pass = problems.length === 0;
  results.push({ name: 'git hooks wired', pass, secs: Math.round((Date.now() - t0) / 1000) });
  console.log(`\n== ${pass ? 'PASS' : 'FAIL'}  git hooks wired`);
  if (!pass) console.log(problems.map((p) => `   ${p}`).join('\n'));
}

console.log(`gate @ ${spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim()}${quick ? ' (quick: no end-to-end, not valid for a push)' : ''}`);
step('conflict markers', 'git', ['grep', '-nE', '^(<<<<<<<|>>>>>>>)( |$)', '--', '.', ':!node_modules'], { ok: (r) => r.status === 1, tail: 10 });
// S-1: the request guard has one off switch, for tests. It must never be set in code that ships.
step('request guard stays on', 'git', ['grep', '-nE', 'localGuard\\s*:\\s*false', '--', 'src', 'electron', 'scripts', 'e2e'], { ok: (r) => r.status === 1, tail: 4 });
step('help pictures listed', process.execPath, ['scripts/pictures-check.mjs'], { tail: 12 }); // O7: every help picture is listed once, shown, and described the same way (no browser; also in --quick)
step('css matches its build', process.execPath, ['scripts/build-css.mjs', '--check'], { tail: 6 }); // CSS-CHECK: src/ui/app.css is generated; a hand edit would be lost at the next build (no browser; also in --quick)
step('unit tests', npm, ['test', '--silent'], { tail: 8, failures: true });
// GATE-E2E-LIST: the line reporter for the log, the JSON reporter for the list: every failed test, spec:line and title, and the totals are printed whatever the tail shows (see playwrightSummary).
const e2eJson = join(tmpdir(), `bunny-gate-e2e-${process.pid}.json`);
if (!quick) {
  try { rmSync(e2eJson, { force: true }); } catch { /* no stale report can be read */ }
  step('end-to-end tests', npx, ['playwright', 'test', '--reporter=line,json'], {
    tail: 8,
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: e2eJson },
    extra: () => {
      let report = null;
      try { report = JSON.parse(readFileSync(e2eJson, 'utf8')); } catch { /* missing or unreadable: judgeReport fails the step */ }
      try { rmSync(e2eJson, { force: true }); } catch { /* a temp file */ }
      const verdict = judgeReport(report);
      // kept outside test-results, which the next run empties
      const saved = keepSafely(join(root, 'gate-failures'), (dir) => keepFailures(verdict.failures, dir));
      const kept = saved.result ?? [];
      const lines = saved.note ? [...verdict.lines, saved.note] : kept.length ? [...verdict.lines, `kept: ${kept.length} error file(s) in ${dirname(kept[0])}`] : verdict.lines;
      return { lines, why: verdict.why, fail: !verdict.pass }; // the step passes only when the exit status is 0 AND the report is clean
    },
  });
}
// W4 (guards step 2, E2): every page in the REAL Electron window with the request guard on, in an invented profile: any 403 or request.windowOnly answer fails the gate (a list that drifted between the page and the server was SC-f)
if (!quick) step('window-only walk in the real window', process.execPath, ['e2e/w4-window-walk.mjs'], { tail: 12 });
// 0.1.19 (real-window-fixes): Attach and Save as in the REAL window, with the native dialogs stubbed in the main process and checked to be given a real BrowserWindow (0.1.18 shipped windowOf(event) and both failed). Invented profile.
if (!quick) step('file dialogs in the real window (Attach, Save as)', process.execPath, ['e2e/real-window-dialogs.mjs'], { tail: 12 });
step('memory check', process.execPath, ['.bootstrap/bin/mem.mjs', 'check'], { tail: 4 });
// Everything npm installs is audited at high; a high finding passes only if the COMMITTED docs/security/audit-exceptions.json lists it, with the owner's words, signed and not expired (an uncommitted edit fails the step).
let auditJudged = { ok: false, lines: [] };
step('dependency audit (high+, owner exceptions)', npm, ['audit', '--json'], { ok: (r) => { auditJudged = auditStep(r.stdout, exceptionsSource(root)); return auditJudged.ok; }, lines: () => auditJudged.lines });
// What ships (no dev tools) is held to a stricter line and has no exceptions.
step('dependency audit of what ships (moderate+)', npm, ['audit', '--omit=dev', '--audit-level=moderate'], { tail: 6 });
secretScan();
hooksWired();

const failed = results.filter((r) => !r.pass);
console.log(`\nGATE ${failed.length ? 'FAILED' : 'PASSED'}: ${results.length - failed.length}/${results.length} checks passed${failed.length ? ` — failed: ${failed.map((f) => f.name).join(', ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
