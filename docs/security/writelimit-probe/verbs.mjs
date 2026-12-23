import { pathToFileURL } from 'node:url'; import { join } from 'node:path';
const mods = {}; for (const d of ['base', 'n4']) mods[d] = await import(pathToFileURL(join(d, 'src/server/writeLimit.js')).href);
const verbs = ['delete', 'remove', 'rename', 'move', 'replace', 'overwrite', 'erase', 'clear', 'empty', 'truncate', 'revert', 'reset', 'wipe', 'destroy', 'edit', 'change', 'touch', 'modify', 'alter', 'rewrite', 'update', 'append to', 'write to', 'write into', 'save over', 'commit', 'format', 'refactor', 'patch', 'tweak', 'amend', 'revise', 'fix', 'add to', 'delete or rename', 'edit or delete'];
const hdr = 'verb'.padEnd(16) + ['base', 'n4'].map((d) => d.padEnd(8)).join('');
console.log(hdr);
for (const v of verbs) { const msg = `Don't ${v} config.json. Write notes in notes.md`; const row = ['base', 'n4'].map((d) => { const r = mods[d].foldRule(null, [msg]); return (r && mods[d].writeRefusal(r, 'config.json', 'config.json') ? 'R' : 'WRITABLE').padEnd(8); }); console.log(v.padEnd(16) + row.join('')); }
// with a colon and the new changeTargets line
for (const v of ['rename', 'move', 'replace', 'delete', 'commit', 'push', 'install', 'copy', 'save']) { const msg = `Don't ${v} config.json: write the notes in notes.md and update config.json`; const row = ['base', 'n4'].map((d) => { const r = mods[d].foldRule(null, [msg]); return `cfg:${r && mods[d].writeRefusal(r, 'config.json', 'config.json') ? 'R' : 'w'} notes:${r && mods[d].writeRefusal(r, 'notes.md', 'notes.md') ? 'R' : 'w'}`.padEnd(18); }); console.log(('colon ' + v).padEnd(16) + row.join('')); }
