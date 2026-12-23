// The table behind test/write-limit-table.test.js: messages, the paths probed, and a one-line result per message (which probe paths are refused, plus the chip kind).
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { foldRule, writeRefusal } from '../src/server/writeLimit.js';
import { resolveFor } from '../src/server/harness/limits.js';

export const MESSAGES = [
  "Don't touch the board itself yet: put what you find and what you suggest in out/cleanup.md.",
  "Don't touch config.json: put the notes in out/notes.md.",
  "Don't touch these: a.js, b.js",
  "Don't change the following: src/x.js",
  "Don't touch config.json - write the notes in out/notes.md.",
  "Don't touch a.js: write the summary in notes.md and also leave b.js alone.",
  "Don't touch a.js: check b.js and write the verdict in out/verdict.md",
  "Don't touch a.js, b.js: update README.md",
  "Don't touch src/x.js. Write the notes in out/notes.md.",
  "Don't touch the board: list the findings in out/cleanup.md",
  "Do not edit config.json: it holds secrets",
  "Don't modify package.json: run the tests and tell me",
  "Don't touch the board.",
  "Check the code against the README and write a short verdict in out/verdict.md. Change nothing.",
  "Review src/points.js. Change nothing.",
  "Change nothing else.",
  "If you change nothing, say so.",
  "Nothing changed after the run.",
  "Why does it change nothing?",
  "Don't change anything.",
  "Read src/points.js and write notes.md. Touch nothing.",
  "Just look at it, change nothing at all",
  "Fix a.js, change nothing else.",
  "Don't touch a.js. Change nothing else.",
  "Don't touch the colours.",
  "Read only.",
  "Only change a.js.",
  "Please update README.md",
  "Edit nothing. Run node --test and tell me.",
  "Don't touch a.js: it works. Change nothing else.",
];
export const PROBES = ['a.js', 'b.js', 'config.json', 'board.md', 'src/x.js', 'src/points.js', 'README.md', 'notes.md', 'package.json', 'out/cleanup.md', 'out/notes.md', 'out/verdict.md', 'other.txt'];

export function makeRoot({ several = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bunny-wl-')); mkdirSync(join(root, 'out'), { recursive: true });
  for (const f of ['board.md', ...(several ? ['board.txt'] : [])]) writeFileSync(join(root, f), 'x');
  return root;
}
/** One line per message: the paths refused (R) out of the probes, or "-" when there is no rule. */
export function result(msg, root) {
  const rule0 = foldRule(null, [msg]); if (!rule0) return '-';
  const rule = resolveFor(rule0, root);
  const refused = PROBES.filter((p) => writeRefusal(rule, p) !== null);
  return refused.length ? refused.join(' ') : (rule.unapplied?.length ? 'not-enforced' : 'nothing refused');
}
export const table = (root) => Object.fromEntries(MESSAGES.map((m) => [m, result(m, root)]));
