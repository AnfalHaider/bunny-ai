// Prints the checklist the harness builds for each live-test prompt (docs/live-tests/*/prompt.md): node scripts/show-checklists.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { extractChecklist } from '../src/server/harness/checklist.js';

for (const dir of readdirSync('docs/live-tests', { withFileTypes: true }).filter((d) => d.isDirectory())) {
  const text = readFileSync(`docs/live-tests/${dir.name}/prompt.md`, 'utf8');
  const messages = [...text.matchAll(/^> (.+)$/gm)].map((m) => m[1]);
  console.log(`\n== ${dir.name}`);
  for (const i of extractChecklist(messages.slice(-1))) console.log(`  ${i.kind.padEnd(10)} ${i.path ?? i.text}`);
}
