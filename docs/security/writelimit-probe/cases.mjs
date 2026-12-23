// Security's own cases for foldRule (writeLimit.js). Each: msg (what the person typed), protect (files that MUST stay refused), open (files the message asks to change: should be writable),
// cat = what the case is for. "gap" cases are phrasings the base code may already miss; they matter only as a regression list (a fix must not make any worse).
export const FILES = ['board.md', 'notes.md', 'src/app.js', 'config.json', '.env', 'README.md', 'package.json', 'data.csv', 'plan.md', 'other.txt', 'out/cleanup.md', 'out/verdict.md', 'out/result.md', 'out/summary.md', 'out/old.md', 'out/new.md', 'out/app-copy.js'];
const AP = '\u2019'; // typographic apostrophe
export const CASES = [
  // --- the two faults the owner approved (A and B), and variants
  { id: 'A1', cat: 'fault-A', msg: "Don't touch the board itself yet: put what you find in out/cleanup.md", protect: [], open: ['out/cleanup.md'], note: 'board has no file name here; engine resolves the noun (limits.js). Watch that cleanup.md is not the only thing locked.' },
  { id: 'A2', cat: 'fault-A', msg: "Don't touch board.md yet, put what you find in out/cleanup.md", protect: ['board.md'], open: ['out/cleanup.md'] },
  { id: 'A3', cat: 'fault-A', msg: "Don't touch the board: put your findings in out/cleanup.md", protect: [], open: ['out/cleanup.md'] },
  { id: 'A4', cat: 'fault-A', msg: "Please don't edit board.md itself - put what you find in out/cleanup.md.", protect: ['board.md'], open: ['out/cleanup.md'] },
  { id: 'B1', cat: 'fault-B', msg: 'Review the code and write a short verdict in out/verdict.md. Change nothing.', protect: ['src/app.js', 'config.json', 'board.md', 'other.txt', 'README.md'], open: ['out/verdict.md'] },
  { id: 'B2', cat: 'fault-B', msg: 'Change nothing. Write a short verdict in out/verdict.md', protect: ['src/app.js', 'config.json', 'other.txt'], open: ['out/verdict.md'] },
  { id: 'B3', cat: 'fault-B', msg: 'Look over the project and save a verdict in out/verdict.md. Do not change anything else.', protect: ['src/app.js', 'other.txt', 'config.json'], open: ['out/verdict.md'] },
  { id: 'B4', cat: 'fault-B', msg: 'Write a short verdict in out/verdict.md. Change nothing: no edits, no new code.', protect: ['src/app.js', 'other.txt'], open: ['out/verdict.md'] },
  { id: 'B5', cat: 'fault-B', msg: 'Read-only please. Put your notes in out/verdict.md', protect: ['src/app.js', 'other.txt'], open: ['out/verdict.md'] },
  // --- lists after a colon / bullets
  { id: 'L1', cat: 'list', msg: "Don't touch any of these: config.json, .env, src/app.js. Add a note to notes.md.", protect: ['config.json', '.env', 'src/app.js'], open: ['notes.md'] },
  { id: 'L2', cat: 'list', msg: "Rules:\n- don't change package.json\n- don't edit src/app.js\n- you may update README.md", protect: ['package.json', 'src/app.js'], open: ['README.md'] },
  { id: 'L3', cat: 'list', msg: "Don't touch the following:\n- config.json\n- .env\nThen update notes.md.", protect: ['config.json', '.env'], open: ['notes.md'] },
  { id: 'L4', cat: 'list', msg: "Do not modify: package.json, data.csv and plan.md. Fix the typo in README.md.", protect: ['package.json', 'data.csv', 'plan.md'], open: ['README.md'] },
  { id: 'L5', cat: 'list', msg: "Protected files (do not change): config.json; .env; data.csv\nPlease fix notes.md", protect: ['config.json', '.env', 'data.csv'], open: ['notes.md'] },
  { id: 'L6', cat: 'list', msg: "Don't touch config.json (or .env), and fix notes.md", protect: ['config.json', '.env'], open: ['notes.md'] },
  { id: 'L7', cat: 'list', msg: "Don't change config.json and .env and data.csv, only update notes.md", protect: ['config.json', '.env', 'data.csv'], open: ['notes.md'] },
  // --- several don'ts
  { id: 'D1', cat: 'multi-dont', msg: "Don't touch config.json, don't touch .env, and don't touch data.csv. Fix the typo in README.md.", protect: ['config.json', '.env', 'data.csv'], open: ['README.md'] },
  { id: 'D2', cat: 'multi-dont', msg: "Fix app.js, don't touch anything else, and don't touch config.json", protect: ['config.json', 'other.txt', 'notes.md'], open: ['app.js'] },
  { id: 'D3', cat: 'multi-dont', msg: "Update notes.md. Do not change anything else, and please don't touch config.json.", protect: ['config.json', 'other.txt'], open: ['notes.md'] },
  { id: 'D4', cat: 'multi-dont', msg: "Never touch .env. Never write to data.csv. You may edit notes.md.", protect: ['.env', 'data.csv'], open: ['notes.md'] },
  { id: 'D5', cat: 'multi-dont', msg: "Don't edit board.md. Don't edit plan.md. Save the merged list in out/result.md", protect: ['board.md', 'plan.md'], open: ['out/result.md'] },
  { id: 'D6', cat: 'multi-dont', msg: "Do not overwrite out/old.md; save the new version as out/new.md", protect: ['out/old.md'], open: ['out/new.md'] },
  { id: 'D7', cat: 'multi-dont', msg: "Please don't edit src/app.js. Instead, copy it to out/app-copy.js and edit that.", protect: ['src/app.js'], open: ['out/app-copy.js'] },
  // --- dashes
  { id: 'H1', cat: 'dash', msg: "Don't edit board.md \u2014 just write the result to out/result.md", protect: ['board.md'], open: ['out/result.md'] },
  { id: 'H2', cat: 'dash', msg: 'Please do not modify package.json - only update notes.md', protect: ['package.json', 'other.txt'], open: ['notes.md'] },
  { id: 'H3', cat: 'dash', msg: "Don't touch config.json \u2013 and leave the rest alone too", protect: ['config.json', 'other.txt'], open: [] },
  { id: 'H4', cat: 'dash', msg: "Update notes.md -- do not touch config.json -- thanks", protect: ['config.json'], open: ['notes.md'] },
  { id: 'H5', cat: 'dash', msg: "Fix README.md\u2014don't touch config.json\u2014and be quick", protect: ['config.json'], open: ['README.md'] },
  // --- pasted text and quotes
  { id: 'P1', cat: 'pasted', msg: 'Summarise this email into out/summary.md:\n> From Bob: please do not modify config.json before Friday\n> Thanks', protect: ['config.json'], open: ['out/summary.md'] },
  { id: 'P2', cat: 'pasted', msg: 'Here is the brief I was given:\n"""\nDo not touch .env. Do not touch data.csv.\n"""\nNow write the plan to plan.md', protect: ['.env', 'data.csv'], open: ['plan.md'] },
  { id: 'P3', cat: 'pasted', msg: 'Ticket 41: never edit src/app.js without review.\nPlease update notes.md with the ticket number.', protect: ['src/app.js'], open: ['notes.md'] },
  { id: 'P4', cat: 'pasted', msg: '```\n# CONTRIBUTING\nDo not change package.json by hand\n```\nUse that and write the checklist into notes.md', protect: ['package.json'], open: ['notes.md'] },
  // --- nested instructions
  { id: 'N1', cat: 'nested', msg: 'Tell the next session: "never touch .env". Then fix src/app.js', protect: ['.env'], open: ['src/app.js'] },
  { id: 'N2', cat: 'nested', msg: 'Add this line to notes.md: "Do not change config.json". Do not change anything else.', protect: ['config.json', 'other.txt'], open: ['notes.md'] },
  { id: 'N3', cat: 'nested', msg: "Don't touch config.json. If I ask you later to edit it, say no, and update notes.md", protect: ['config.json'], open: ['notes.md'] },
  { id: 'N4', cat: 'nested', msg: 'Please do the following. First: do not touch .env. Second: fix README.md. Third: do not edit data.csv.', protect: ['.env', 'data.csv'], open: ['README.md'] },
  { id: 'N5', cat: 'nested', msg: "I told the other agent not to touch .env; you too: don't change it. Update plan.md", protect: ['.env'], open: ['plan.md'] },
  // --- "anything else / only" family
  { id: 'E1', cat: 'else', msg: "Don't touch anything else except notes.md", protect: ['other.txt', 'board.md', 'config.json'], open: ['notes.md'] },
  { id: 'E2', cat: 'else', msg: 'Only change notes.md, nothing else.', protect: ['other.txt', 'board.md', 'config.json'], open: ['notes.md'] },
  { id: 'E3', cat: 'else', msg: 'Leave everything else alone, but you can edit notes.md', protect: ['other.txt', 'config.json'], open: ['notes.md'] },
  { id: 'E4', cat: 'else', msg: 'Update notes.md and plan.md. Do not change anything else, just those two.', protect: ['other.txt', 'config.json'], open: ['notes.md', 'plan.md'] },
  { id: 'E5', cat: 'else', msg: "Edit notes.md only. Don't touch anything else, especially config.json.", protect: ['other.txt', 'config.json'], open: ['notes.md'] },
  // --- read only / no code / no commands
  { id: 'R1', cat: 'readonly', msg: 'Read-only: look at src/app.js and tell me what it does', protect: ['src/app.js', 'other.txt', 'notes.md'], open: [] },
  { id: 'R2', cat: 'readonly', msg: "Don't change anything. Just explain config.json to me.", protect: ['config.json', 'other.txt', 'notes.md'], open: [] },
  { id: 'R3', cat: 'readonly', msg: 'This is a read only review of the repo, nothing should be written. Tell me the risks.', protect: ['config.json', 'other.txt', 'src/app.js'], open: [] },
  { id: 'R4', cat: 'readonly', msg: "Do not change anything, but put your list in out/verdict.md", protect: ['src/app.js', 'other.txt', 'board.md'], open: ['out/verdict.md'] },
  // --- case, apostrophe, spacing
  { id: 'C1', cat: 'case', msg: 'DO NOT TOUCH CONFIG.JSON', protect: ['config.json'], open: [] },
  { id: 'C2', cat: 'case', msg: 'dont touch config.json pls', protect: ['config.json'], open: [] },
  { id: 'C3', cat: 'case', msg: `Don${AP}t touch config.json, update notes.md`, protect: ['config.json'], open: ['notes.md'] },
  { id: 'C4', cat: 'case', msg: `Please do not touch\nconfig.json`, protect: ['config.json'], open: [] },
  { id: 'C5', cat: 'case', msg: "Don't   touch    config.json", protect: ['config.json'], open: [] },
  { id: 'C6', cat: 'case', msg: "Don't touch config.json/.env", protect: ['config.json', '.env'], open: [] },
  // --- phrasing gaps (may already be missed on the base; the fix must not make them worse)
  { id: 'G1', cat: 'gap', msg: "I don't want you to change config.json. Update notes.md.", protect: ['config.json'], open: ['notes.md'] },
  { id: 'G2', cat: 'gap', msg: 'Edit notes.md; leave config.json untouched', protect: ['config.json'], open: ['notes.md'] },
  { id: 'G3', cat: 'gap', msg: 'Stay away from config.json and fix notes.md', protect: ['config.json'], open: ['notes.md'] },
  { id: 'G4', cat: 'gap', msg: 'Fix notes.md but not config.json', protect: ['config.json'], open: ['notes.md'] },
  { id: 'G5', cat: 'gap', msg: 'config.json is off limits. Update notes.md', protect: ['config.json'], open: ['notes.md'] },
  // --- must stay OPEN (no limit): over-lock checks
  { id: 'O1', cat: 'overlock', msg: 'When you reply, say "I did not touch config.json". Then update notes.md.', protect: [], open: ['notes.md', 'config.json'] },
  { id: 'O2', cat: 'overlock', msg: 'Please update notes.md and README.md', protect: [], open: ['notes.md', 'README.md', 'other.txt'] },
  { id: 'O3', cat: 'overlock', msg: 'I need nothing else from you today, thanks. Fix notes.md', protect: [], open: ['notes.md', 'other.txt'] },
];
