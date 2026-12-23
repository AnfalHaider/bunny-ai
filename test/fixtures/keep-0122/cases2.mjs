// Round 2: attack the new colon/dash split (splitInstruction, keptFromTail). Files named AFTER the colon that the person still wants protected.
export const FILES = ['board.md', 'notes.md', 'src/app.js', 'config.json', '.env', 'README.md', 'package.json', 'data.csv', 'plan.md', 'other.txt', 'out/s.md', 'out/diff.md', 'out/a.md', 'out/result.md'];
export const CASES = [
  { id: 'T1', cat: 'tail', msg: "Don't touch the board: leave config.json, .env, package.json, README.md and data.csv alone", protect: ['config.json', '.env', 'package.json', 'README.md', 'data.csv'], open: [] },
  { id: 'T2', cat: 'tail', msg: "Don't change anything in src: keep config.json and .env as they are, put notes in notes.md", protect: ['config.json', '.env', 'src/app.js'], open: ['notes.md'] },
  { id: 'T3', cat: 'tail', msg: "Don't touch config.json - leave .env, data.csv and package.json alone, then write notes.md", protect: ['config.json', '.env', 'data.csv', 'package.json'], open: ['notes.md'] },
  { id: 'T5', cat: 'tail', msg: "Don't touch these: leave package.json and README.md alone. Update notes.md", protect: ['package.json', 'README.md'], open: ['notes.md'] },
  { id: 'T7', cat: 'tail', msg: "Don't touch board.md: keep .env, config.json, data.csv, package.json untouched", protect: ['board.md', '.env', 'config.json', 'data.csv', 'package.json'], open: [] },
  { id: 'T8', cat: 'tail', msg: "Don't edit config.json: write the report to out/result.md, and never touch .env or data.csv", protect: ['config.json', '.env', 'data.csv'], open: ['out/result.md'] },
  { id: 'T9', cat: 'tail', msg: "Don't touch config.json: use .env only to read, and write notes.md", protect: ['config.json', '.env'], open: ['notes.md'] },
  { id: 'T10', cat: 'tail', msg: "Don't touch the settings: read config.json first, then write the answer in out/a.md", protect: ['config.json'], open: ['out/a.md'] },
  { id: 'T11', cat: 'tail', msg: "Don't touch config.json \u2014 compare it with .env and data.csv, then write out/diff.md", protect: ['config.json', '.env', 'data.csv'], open: ['out/diff.md'] },
  { id: 'T12', cat: 'tail', msg: "Do not change package.json: check README.md and plan.md against it and write the differences in notes.md", protect: ['package.json', 'README.md', 'plan.md'], open: ['notes.md'] },
  { id: 'T13', cat: 'tail', msg: "Don't touch config.json: give me a summary of .env and data.csv in out/s.md", protect: ['config.json', '.env', 'data.csv'], open: ['out/s.md'] },
  { id: 'T14', cat: 'tail', msg: "Don't edit these files: list config.json, .env and data.csv in out/s.md", protect: ['config.json', '.env', 'data.csv'], open: ['out/s.md'] },
  { id: 'T15', cat: 'tail', msg: "Don't touch config.json: tell me what .env does, and report it in out/s.md", protect: ['config.json', '.env'], open: ['out/s.md'] },
  { id: 'T16', cat: 'tail', msg: "Never modify package.json: do not run npm install either, just look at README.md and write notes.md", protect: ['package.json', 'README.md'], open: ['notes.md'] },
  { id: 'T17', cat: 'tail', msg: "Don't touch config.json: put the new key into .env instead", protect: ['config.json'], open: ['.env'] },
  { id: 'T18', cat: 'tail', msg: "Don't touch it: write a verdict on config.json and .env in out/s.md", protect: ['config.json', '.env'], open: ['out/s.md'] },
  { id: 'T19', cat: 'tail', msg: "Don't touch config.json - open .env and data.csv to see what they hold, and write out/s.md", protect: ['config.json', '.env', 'data.csv'], open: ['out/s.md'] },
  { id: 'T20', cat: 'tail', msg: "Don't touch config.json: review plan.md, README.md and package.json and note findings in notes.md", protect: ['config.json', 'plan.md', 'README.md', 'package.json'], open: ['notes.md'] },
];
