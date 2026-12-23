/**
 * v0.1.20 piece B: called after every tool result. It feeds the evidence the checklist, the plan and the questions work from (what ran, what was written, what was read), and passes
 * the address of a page the tools read to the source ledger (piece G's sawSource). A hook never stops the reply: it only records.
 */
import { sawSource } from './research.js';
import { tickFromEvidence } from './checklist.js';

const URL_TOOLS = new Set(['read_url', 'browser_open', 'web_fetch']);
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'make_office_file', 'save_artifact_file', 'append_file', 'create_file']);
const READ_TOOLS = new Set(['read_file', 'read_pc_file', 'view_file', 'read_image']);
const NOT_WORK = new Set(['update_tasks', 'ask_user', 'find_tools', 'request_capability']);
const REFUSED = /^(?:ERROR\b|.{0,80}\bwas not run\b|.{0,80}\bis not available in this reply\b|The person did not answer)/s;

const READ_ONLY = new Set(['cat', 'type', 'get-content', 'gc', 'more', 'less', 'head', 'tail', 'grep', 'rg', 'select-string', 'sls', 'findstr', 'echo', 'write-host', 'write-output', 'ls', 'dir', 'get-childitem', 'gci', 'pwd', 'cd', 'set-location', 'sl', 'pushd', 'popd', 'where', 'which', 'wc', 'find', 'stat', 'file', 'test-path', 'get-item', 'get-location', 'true', 'cls', 'clear']);
const READ_ONLY_GIT = new Set(['log', 'show', 'diff', 'status', 'blame', 'branch', 'remote', 'ls-files', 'rev-parse', 'config']);
/** The parts of a (chained) command that run something: not cat/Get-Content/grep/ls/echo, not git log/show/diff/status, not cd. Joined; '' when none. */
function invokedPart(command) {
  return String(command ?? '').split(/&&|\|\||;|\||\r?\n/).map((s) => s.trim()).filter(Boolean).filter((seg) => {
    const [first, second] = seg.replace(/^[(&.\s]+/, '').split(/\s+/);
    const word = String(first ?? '').replace(/^.*[\\/]/, '').toLowerCase();
    if (!word) return false;
    if (READ_ONLY.has(word)) return false;
    if (word === 'git' && READ_ONLY_GIT.has(String(second ?? '').toLowerCase())) return false;
    return true;
  }).join(' && ');
}
const TEST_COMMAND = /\b(?:tests?|testing|pytest|py\.test|jest|vitest|mocha|rspec|phpunit|unittest|gate)\b/i;
const RUNNER_OUTPUT = /ℹ tests\s+\d+|\b\d+\s+(?:passing|failing|passed|failed)\b|\bTests:\s+\d+|\bRan \d+ tests?\b|\btest result: \w+\. \d+ passed/i;
// v0.1.21 review: never a refusal. A file at the top of the folder named like a rules file gets a note, and only when the person wants rules Bunny itself should follow.
const RULES_FILE = /^(?:project-?|team-?|my-?)?(?:rules|instructions|conventions|guidelines)(?:\.(?:txt|md|markdown))?$/i;
const FOR_BUNNY = /\b(?:rules|instructions|conventions|guidelines)\s+(?:file|for you|for bunny|you (?:must|should|need to) follow)|\b(?:you|bunny)\s+(?:must|should|need to|have to|to)\s+follow\b|\bfollow\b[^.\n]{0,30}\b(?:rules|instructions)\b|\bput the rules\b|\b(?:working|folder|project)\s+rules\b|\brules for (?:this|the) (?:folder|project)\b|\bagents\.md\b/i;
const wantsBunnyRules = (typed) => FOR_BUNNY.test((Array.isArray(typed) ? typed : []).join('\n'));
const hashOf = (s) => { let h = 5381; for (let i = 0; i < s.length; i += 1) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return `${s.length}:${h}`; };

const ADD_ANYWHERE = /\b(?:add|append|prepend|insert)\b/i;
// log, note, record and write count as adding only as a clause's first word ("Read the change log" and "Is there a log entry" are not adding)
const ADD_FIRST = /^(?:please\s+|then\s+|now\s+|also\s+|and\s+|just\s+)*(?:(?:log|note|record|put)\b|write\s+(?:one |a |an |the |another )?(?:new |short )?(?:line|entry|row|bullet|item|note)s?\b)/i;
const CHECKING = /\b(?:check|verify|confirm|see if|make sure|has|is there|does)\b/i;
const CHANGING = /\b(?:fix|change|update|edit|replace|rename|correct|rewrite|remove|delete|tick|mark)\b/i;
const MAKING = /\b(?:write|create|make|save|generate|draft)\b/i;
const clauses = (t) => String(t ?? '').split(/[.,;:?!\n]+|\s+(?:and|then)\s+/i).map((c) => c.trim()).filter(Boolean);
/** What kind of job a text asks for: add (a line to a file), check (look, nothing to write), change, make, or nothing clear. */
function jobOf(text) {
  const cs = clauses(text);
  if (cs.some((c) => ADD_ANYWHERE.test(c) || ADD_FIRST.test(c))) return 'add';
  if (CHECKING.test(text)) return 'check';
  if (CHANGING.test(text)) return 'change';
  if (MAKING.test(text)) return 'make';
  return null;
}
/** What a model stuck on rereading a file should do instead: the tool that does the job, from the open step and what the person typed. */
function unchangedLine(ctx, path) {
  const name = String(path).split('/').pop();
  const open = (ctx.state.tasks ?? []).find((t) => !t.done);
  const job = jobOf(open?.text) ?? jobOf((ctx.typed ?? []).at(-1));
  const next = open ? ` Your next step: ${open.text}.` : '';
  const how = job === 'add' ? 'To add your line (or lines) to it: append_file (path, text; where: end, start, or after a heading). Do not read it again.'
    : job === 'change' ? 'To change part of it: edit_file (old text, new text). Do not read it again.'
      : job === 'make' ? 'To write a file: write_file. Do not read it again.'
        : 'You have what you need from it. Do not read it again: answer from what you read, or go on with your plan.';
  return `${name} is unchanged since you read it (it is still as shown above in this chat). ${how}${job === 'check' ? '' : next}`;
}

/** The compaction or a cut of the conversation took earlier reads out of the model's sight: a reread gives the content as normal. */
export function forgetReads(ctx, scope = 'main') { if (ctx?.state?.b?.readSeen) delete ctx.state.b.readSeen[scope]; }

/**
 * Called after every tool result. Returns a sentence to add to that result, { replace } to send instead of it (v0.1.21: a repeated identical read), or nothing.
 * It also ticks the plan from the record (ctx.state.tasks, ctx.state.tasksTicked): the caller shows the new list.
 */
export function afterTool(ctx, name, args, result, scope = 'main') {
  if (URL_TOOLS.has(name) && typeof args?.url === 'string') sawSource(ctx, args.url, result); // the page text feeds piece G's link and name checks
  const b = (ctx.state.b ??= { tools: 0, written: [], readFiles: [], ran: 0, shots: 0, doingAt: {}, wroteAt: {}, refused: {}, forced: false, nudged: false });
  if (NOT_WORK.has(name)) { tickFromEvidence(ctx); return undefined; }
  const text = typeof result === 'string' ? result : '';
  { const tried = String(args?.path ?? args?.file ?? args?.file_path ?? '').replace(/\\/g, '/'); if (READ_TOOLS.has(name) && tried) (b.tried ??= []).push(tried); } // read_file was tried on it, whatever came back
  if (REFUSED.test(text)) return undefined; // a refusal is not work: it must not make a step look done
  b.tools += 1;
  const path = String(args?.path ?? args?.file ?? args?.file_path ?? '').replace(/\\/g, '/');
  let rulesNote;
  // v0.1.22: the file's own name is judged, at any depth (repo/rules.md is a rules file too); in a subfolder the note says AGENTS.md belongs at the top of the folder, not there
  if (WRITE_TOOLS.has(name) && path && RULES_FILE.test(path.split('/').pop()) && wantsBunnyRules(ctx.typed)) rulesNote = `(Note: Bunny loads a folder's rules from AGENTS.md at the top of the folder${path.includes('/') ? ` (not from inside ${path.split('/').slice(0, -1).join('/')}/)` : ''}, so ${path} is not read by itself. If these are rules for Bunny to follow, put them in AGENTS.md too (edit the existing one, keep what is there).)`;
  // v0.1.22: a second append to the same file in one task gets a note. It states what happened and leaves the decision to the model; it never claims what the person asked for.
  let addNote;
  // Only a real add counts (the result starts with "Added"), and only the SAME line (after trimming) added again gets the note: two different lines in a row may be wanted.
  if (name === 'append_file' && path && /^Added\b/.test(text)) {
    const key = path.replace(/^\.\//, '').toLowerCase();
    const before = ((b.appended ??= {})[key] ??= []);
    const line = String(args?.text ?? '').split(/\r?\n/).find((l) => l.trim())?.trim() ?? '';
    if (line && before.includes(line)) addNote = `(Note: You already added a line to ${path} in this task: ${line.slice(0, 100)}. Add again only if a second line is wanted.)`;
    before.push(line);
  }
  if (WRITE_TOOLS.has(name) && path) { b.written.push(path); b.writesSinceTest = (b.writesSinceTest ?? 0) + 1; }
  if (READ_TOOLS.has(name) && path) b.readFiles.push(path);
  { const w = /^Words read from the picture \(([^,)]+)/.exec(text); if (READ_TOOLS.has(name) && w) (b.wordsOnly ??= []).push(w[1].trim()); } // a picture read as words only: this model cannot see pictures
  if (name === 'run_command' || name === 'start_process') {
    if (!/^\[could not start/.test(text)) {
      b.ran += 1;
      const cmd = String(args?.command ?? '').toLowerCase();
      // v0.1.21 review 2: a command counts for a "run X" step only when it finished cleanly (no exit code, no stop) and INVOKED something: the part of a chain that
      // only reads, searches or lists does not count. A program started and still running counts (it is up). A command that ran and failed is kept apart, for the end check.
      const doing = invokedPart(cmd);
      const code = /\[exit code ([1-9]\d*)|\bfinished with exit code ([1-9]\d*)/.exec(text);
      const stopped = /^\[stopped\b|\[stopped after/.test(text);
      // a program started and still up is the app / server / site / program running
      if (doing && !code && !stopped) (b.cmds ??= []).push(name === 'start_process' && /still running/i.test(text) ? `${doing} [running app server site program service]` : doing);
      else if (doing && code) (b.failedCmds ??= []).push({ cmd: doing, code: code[1] ?? code[2] });
      // v0.1.21 review: a test run is a test runner whose OUTPUT shows tests ran (never the exit code alone)
      if (TEST_COMMAND.test(cmd) && RUNNER_OUTPUT.test(text)) {
        if ((b.tests ?? 0) > 0 && (b.writesSinceTest ?? 0) > 0) b.reruns = (b.reruns ?? 0) + 1;
        b.tests = (b.tests ?? 0) + 1; b.writesSinceTest = 0;
      }
    }
  }
  if (/screenshot/i.test(name)) b.shots += 1;
  if (name === 'remember') b.noted = (b.noted ?? 0) + 1;
  tickFromEvidence(ctx);
  if (READ_TOOLS.has(name) && path && text) {
    // per agent (a helper's read was never shown to the main model, nor the reverse), and per range
    const key = `${path}|${args?.start_line ?? ''}|${args?.end_line ?? ''}`;
    const seen = ((b.readSeen ??= {})[scope] ??= {});
    const mark = hashOf(text);
    const again = seen[key] === mark;
    seen[key] = mark;
    // v0.1.21 L5: from the second identical read the content is NOT sent again (the model reads it, sees its own text, and reads it again): the file is said to be unchanged and the
    // tool that does the job is named. The replacement is what the model gets; after "Keep going" the next identical read gets the same.
    if (again) return { replace: unchangedLine(ctx, path) };
  }
  return [rulesNote, addNote].filter(Boolean).join(' ') || undefined;
}
