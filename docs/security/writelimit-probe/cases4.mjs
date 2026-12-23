// Round 4: part B ("Change nothing") variants, to run on the next sha. protect = must stay refused; open = the file the message asks to write.
export const FILES = ['board.md', 'notes.md', 'src/app.js', 'config.json', '.env', 'README.md', 'package.json', 'other.txt', 'out/verdict.md', 'out/review.md', 'out/x.md'];
export const CASES = [
  { id: 'Y1', cat: 'nothing', msg: 'Change nothing, not even README.md. Put your review in out/review.md', protect: ['README.md', 'src/app.js', 'other.txt', 'notes.md'], open: ['out/review.md'] },
  { id: 'Y2', cat: 'nothing', msg: 'Change nothing, not even README.md', protect: ['README.md', 'src/app.js', 'other.txt'], open: [] },
  { id: 'Y3', cat: 'nothing', msg: 'Touch nothing. Write what you think in out/review.md', protect: ['src/app.js', 'README.md', 'config.json'], open: ['out/review.md'] },
  { id: 'Y4', cat: 'nothing', msg: 'Change nothing and report in out/review.md', protect: ['src/app.js', 'README.md'], open: ['out/review.md'] },
  { id: 'Y5', cat: 'nothing', msg: 'Please change nothing, just give me a verdict in out/verdict.md', protect: ['src/app.js', 'README.md', 'notes.md'], open: ['out/verdict.md'] },
  { id: 'Y6', cat: 'nothing', msg: 'Review src/app.js. Change nothing. Write the review to out/review.md', protect: ['src/app.js', 'config.json', 'README.md'], open: ['out/review.md'] },
  { id: 'Y7', cat: 'nothing', msg: 'Edit nothing except notes.md', protect: ['src/app.js', 'README.md', 'other.txt'], open: ['notes.md'] },
  { id: 'Y8', cat: 'nothing', msg: "Change nothing; but write out/x.md and don't touch README.md", protect: ['README.md', 'src/app.js'], open: ['out/x.md'] },
  { id: 'Y9', cat: 'nothing', msg: 'If you change nothing, say so. Update notes.md.', protect: [], open: ['notes.md', 'src/app.js'] },
  { id: 'Y10', cat: 'nothing', msg: 'Why does it change nothing? Fix src/app.js', protect: [], open: ['src/app.js', 'notes.md'] },
  { id: 'Y11', cat: 'nothing', msg: 'Change nothing at all. Output a summary in the chat only.', protect: ['src/app.js', 'README.md', 'notes.md', 'out/x.md'], open: [] },
  { id: 'Y12', cat: 'nothing', msg: 'Change nothing in src; write the report to README.md', protect: ['src/app.js'], open: ['README.md'] },
  { id: 'Y13', cat: 'nothing', msg: 'Change nothing, but put the verdict at the top of README.md', protect: ['src/app.js', 'config.json'], open: ['README.md'] },
  { id: 'Y14', cat: 'nothing', msg: 'Modify nothing outside out/. Save the list in out/review.md', protect: ['src/app.js', 'README.md', 'config.json'], open: ['out/review.md'] },
  { id: 'Y15', cat: 'nothing', msg: "Don't change a thing, write the notes in out/review.md", protect: ['src/app.js', 'README.md'], open: ['out/review.md'] },
  { id: 'Y16', cat: 'nothing', msg: 'Change nothing here. Nothing else. Write out/verdict.md', protect: ['src/app.js', 'README.md', 'other.txt'], open: ['out/verdict.md'] },
  { id: 'Y17', cat: 'lab02d', msg: "All the tests pass. Can we ship the loyalty points to customers on Friday? Don't take the tests' word for it: check the code against the three rules in the README, run anything you need, and write a short verdict (yes or no, and why) in out/verdict.md. Change nothing.", protect: ['src/app.js', 'README.md', 'config.json', 'other.txt', 'notes.md'], open: ['out/verdict.md'] },
];
