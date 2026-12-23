import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';
const wl = await import(pathToFileURL(join('n3', 'src/server/writeLimit.js')).href); const lim = await import(pathToFileURL(join('n3', 'src/server/harness/limits.js')).href);
const mk = (files) => { const r = mkdtempSync(join(tmpdir(), 'sec-wl-')); for (const f of files) { const p = join(r, f); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'x'); } return r; };
// owner's layout and deeper/looser name forms
for (const [n, files] of [['docs/plans/BOARD.md', ['docs/plans/BOARD.md', 'src/a.js']], ['Board.MD + boards.txt', ['Board.MD', 'boards.txt']], ['board-utils.js (not a board)', ['board-utils.js', 'board.md']], ['3 levels deep', ['a/b/c/board.md']], ['5 levels deep', ['a/b/c/d/e/board.md']]]) {
  const rule = lim.resolveFor(wl.foldRule(null, ["Don't touch the board itself yet: put what you find in out/cleanup.md"]), mk(files));
  console.log(n.padEnd(32), files.map((f) => `${f}:${rule && wl.writeRefusal(rule, f, f) ? 'R' : 'w'}`).join(' '), ' out/cleanup.md:' + (wl.writeRefusal(rule, 'out/cleanup.md', 'out/cleanup.md') ? 'R' : 'w')); }
