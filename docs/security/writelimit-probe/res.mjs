import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = process.argv[2];
const wl = await import(pathToFileURL(join(dir, 'src/server/writeLimit.js')).href); const lim = await import(pathToFileURL(join(dir, 'src/server/harness/limits.js')).href);
function mk(files) { const r = mkdtempSync(join(tmpdir(), 'sec-wl-')); for (const f of files) { const p = join(r, f); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'x'); } return r; }
const scenarios = [
  ['one top board.md', ['board.md', 'src/app.js', 'out/cleanup.md']],
  ['owner layout: only docs/plans/BOARD.md', ['docs/plans/BOARD.md', 'src/app.js']],
  ['two boards (board.md + board.txt)', ['board.md', 'board.txt', 'src/app.js']],
  ['board.md at top and docs/plans/board.md', ['board.md', 'docs/plans/board.md']],
  ['no board file at all', ['notes.md']],
];
const msgs = ["Don't touch the board itself yet: put what you find in out/cleanup.md", "Don't touch the board: leave config.json, .env, package.json, README.md and data.csv alone"];
for (const msg of msgs) { console.log('\nMSG:', msg);
  for (const [name, files] of scenarios) { const root = mk(files); const rule = lim.resolveFor(wl.foldRule(null, [msg]), root); const all = [...files, 'out/cleanup.md', 'config.json', '.env', 'package.json', 'README.md', 'data.csv'];
    const st = [...new Set(all)].map((f) => `${f}:${rule && wl.writeRefusal(rule, f, f) ? 'R' : 'w'}`).join(' ');
    console.log(' ', name.padEnd(42), st, rule?.unapplied?.length ? '[chip: not enforced]' : '', rule?.resolved?.protectFiles?.length ? `protectFiles=${rule.resolved.protectFiles}` : ''); } }
