import { readFileSync } from 'node:fs';
import { CASES } from './cases2.mjs';
const a = JSON.parse(readFileSync(process.argv[2])); const b = JSON.parse(readFileSync(process.argv[3]));
let opened = 0, closed = 0;
for (const x of a) { const y = b.find((r) => r.id === x.id); const c = CASES.find((k) => k.id === x.id);
  const o = Object.keys(x.status).filter((f) => x.status[f] === 'R' && y.status[f] === 'w'); const k = Object.keys(x.status).filter((f) => x.status[f] === 'w' && y.status[f] === 'R');
  if (o.length || k.length) console.log(x.id.padEnd(4), c.cat.padEnd(10), 'NOW WRITABLE:', (o.join(',') || '-').padEnd(34), 'NOW REFUSED:', k.join(',') || '-', ' | asked-for:', c.open.join(',') || '-');
  opened += o.length; closed += k.length; }
console.log('files that went refused->writable:', opened, ' writable->refused:', closed);
