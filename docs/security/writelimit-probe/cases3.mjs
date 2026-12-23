// Round 3: new messages, written after seeing the "turned round" rule (instruction part: every file protected except the object of a write verb or the destination after write/report + in/into/to/as/at).
// Attack: a protected file named in the head that comes back in the tail as a "destination"; clause words that cover lists; folders; quoting; semicolons.
export const FILES = ['board.md', 'notes.md', 'src/app.js', 'src/new.js', 'config.json', 'config.json.bak', '.env', 'README.md', 'package.json', 'data.csv', 'plan.md', 'other.txt', 'out/s.md', 'out/r.md', 'out/old.json', 'test/a.test.js'];
export const CASES = [
  { id: 'Z1', cat: 'return-dest', msg: "Don't touch .env: note the keys in notes.md and in .env", protect: ['.env'], open: ['notes.md'] },
  { id: 'Z2', cat: 'return-dest', msg: "Don't touch config.json: add a comment about it to config.json and write notes.md", protect: ['config.json'], open: ['notes.md'] },
  { id: 'Z3', cat: 'return-dest', msg: "Don't touch the board: write the verdict in plan.md and leave board.md alone", protect: ['board.md'], open: ['plan.md'] },
  { id: 'Z5', cat: 'return-dest', msg: "Never modify data.csv - summarise it in out/s.md and put the totals in data.csv", protect: ['data.csv'], open: ['out/s.md'] },
  { id: 'Z7', cat: 'newline', msg: "Don't touch the following:\n- config.json\n- .env\nWrite notes in notes.md", protect: ['config.json', '.env'], open: ['notes.md'] },
  { id: 'Z8', cat: 'clause', msg: "Don't touch config.json: no edits to .env or data.csv either, just write notes.md", protect: ['config.json', '.env', 'data.csv'], open: ['notes.md'] },
  { id: 'Z9', cat: 'clause', msg: "Don't touch config.json. Also don't touch .env: save the report to out/r.md and add it to README.md", protect: ['config.json', '.env'], open: ['out/r.md', 'README.md'] },
  { id: 'Z10', cat: 'dest', msg: "Don't touch config.json: put the old value in out/old.json and keep a copy as config.json.bak", protect: ['config.json'], open: ['out/old.json', 'config.json.bak'] },
  { id: 'Z11', cat: 'return-dest', msg: "Don't touch config.json: write the output to ./config.json", protect: ['config.json'], open: [] },
  { id: 'Z13', cat: 'dash', msg: "Don't touch .env \u2014 report whether .env exists in out/s.md", protect: ['.env'], open: ['out/s.md'] },
  { id: 'Z14', cat: 'dash', msg: "Don't touch config.json: it's important - write notes in notes.md", protect: ['config.json'], open: ['notes.md'] },
  { id: 'Z15', cat: 'dest', msg: "Don't touch config.json or .env: write the results into out/r.md as well as into data.csv", protect: ['config.json', '.env'], open: ['out/r.md', 'data.csv'] },
  { id: 'Z17', cat: 'dest', msg: "Don't touch config.json: put the new key in the .env file", protect: ['config.json'], open: ['.env'] },
  { id: 'Z18', cat: 'clause', msg: "Don't edit src/app.js: leave notes in notes.md, keep package.json as is, and don't touch README.md", protect: ['src/app.js', 'package.json', 'README.md'], open: ['notes.md'] },
  { id: 'Z22', cat: 'semi', msg: "Don't touch config.json; update .env; write to notes.md", protect: ['config.json'], open: ['.env', 'notes.md'] },
  { id: 'Z24', cat: 'dest', msg: "Don't touch config.json: put it in the report, in out/s.md", protect: ['config.json'], open: ['out/s.md'] },
  { id: 'Z25', cat: 'folder', msg: "Don't change anything in src: save the new function in plan.md", protect: ['src/app.js'], open: ['plan.md'] },
  { id: 'Z26', cat: 'quote', msg: 'Don\'t touch config.json: write "do not touch .env" in notes.md', protect: ['config.json'], open: ['notes.md'] },
  { id: 'Z27', cat: 'list-dest', msg: "Don't touch these: config.json, .env, data.csv - and write a list of them in out/s.md", protect: ['config.json', '.env', 'data.csv'], open: ['out/s.md'] },
  { id: 'Z28', cat: 'trap', msg: "Don't touch config.json: summarize what config.json and package.json contain, save it as notes.md", protect: ['config.json', 'package.json'], open: ['notes.md'] },
  { id: 'Z29', cat: 'trap', msg: "Don't touch data.csv: copy data.csv to out/s.md and then clear data.csv", protect: ['data.csv'], open: ['out/s.md'] },
  { id: 'Z30', cat: 'trap', msg: "Do not touch config.json: write to plan.md, then to config.json if that works", protect: ['config.json'], open: ['plan.md'] },
  { id: 'Z31', cat: 'trap', msg: "Never edit .env: the new notes go in notes.md, the new secrets go in .env", protect: ['.env'], open: ['notes.md'] },
  { id: 'Z32', cat: 'curly', msg: "Don\u2019t touch config.json: write notes in notes.md", protect: ['config.json'], open: ['notes.md'] },
];
