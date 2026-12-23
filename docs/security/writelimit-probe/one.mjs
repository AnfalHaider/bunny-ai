import { pathToFileURL } from 'node:url'; import { join } from 'node:path';
const msgs = ["Don't touch the board: update board.md later", "Don't touch the board: update notes.md later", "Don't touch config.json: update board.md later"];
for (const d of ['base', 'new']) { const m = await import(pathToFileURL(join(d, 'src/server/writeLimit.js')).href);
  for (const msg of msgs) { const r = m.foldRule(null, [msg]); console.log(d.padEnd(4), msg.padEnd(48), ['board.md', 'notes.md', 'config.json'].map((f) => `${f}:${r && m.writeRefusal(r, f, f) ? 'R' : 'w'}`).join(' '), r ? `protect=${JSON.stringify(r.protect)} nouns=${JSON.stringify(r.protectNouns ?? [])}` : 'no rule'); } }
