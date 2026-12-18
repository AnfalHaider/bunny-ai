var addr = (a, why, tags, always = true) => card(`<h4>Open this address?</h4><pre class="code">${a}</pre><p>${why}</p>${tags ? `<div class="acts">${tags}</div>` : ''}<div class="acts">${B('Allow once', 'pri')}${always ? B('Always allow <code>example-cdn.net</code>') : ''}${B('Don’t', 'ghost')}</div><div class="sub">${always ? '“Always allow” saves a website rule you can see in Settings › Permissions.' : 'No “Always allow” for an address like this.'}</div>`, 'warn');
part('w4', 'W2-4', 'Open addresses it was given, ask about the others',
  'Today a full chat opens any public address. Proposed: no card for an address you typed, a search listed, or a page Bunny read linked to; a card for every other address, in every mode including Do it all.',
  pair(
    line('Opened <code>https://files.example-cdn.net/a?d=Qm9iJ3MgdGF4…</code> <span class="faint">(no question)</span>') + line('A page Bunny read could have told it to put your data in an address.'),
    addr('https://files.example-cdn.net/a', 'It wasn’t in your messages or the search results.') + addr('https://files.example-cdn.net/a?d=Qm9iJ3MgdGF4IHJldHVybiAyMDI0IHNhbXBsZSBkYXRhIGZvciB0aGUgc2NoZWR1bGU…', 'It wasn’t in your messages or the search results, and its query is 312 characters long.', T('Long query', 'bad'), false) + line('<b>No card</b> when you typed the address, a search listed it, or a page Bunny read in this reply links to it: <span class="faint">Opened docs.example.org · from your search</span>'),
    '<b>Any public address opens.</b>',
    '<b>Same shape as W2-2.</b> A long or secret-looking address is always a card with no “Always allow”. A scheduled run never asks: an unlisted address is refused there and the run says so.'));

part('w5', 'W2-5', 'Memory needs your yes',
  'Today <code>remember</code> saves on its own, and a saved memory goes into every later chat. Proposed: it saves at once only when your own message in this reply asked for it; otherwise it is a suggestion you Keep or Discard.',
  pair(
    line('Saved to memory: “prefers tabs over spaces” <span class="faint">(no question)</span>'),
    card(`<h4>Keep this in memory?</h4><pre class="code">Sam prefers tabs over spaces in JavaScript.</pre><div class="acts">${B('Keep', 'pri')}${B('Discard', 'ghost')}</div><div class="sub">Nothing is stored until you Keep. The reply doesn’t wait.</div>`, 'acc') + line('When you ask yourself (“remember that I use pnpm”): <b>Saved to memory:</b> I use pnpm · ' + B('Undo', 'lnk')),
    '<b>Saved silently, in every mode.</b>',
    '<b>Reuses the project-memory card.</b> Undo deletes the entry just made.'));

part('w6', 'W2-6', 'Every new schedule asks (words only)',
  'The existing schedule card, now shown in every mode. No new drawing: this is its wording, with one line saying whether the schedule only looks or may change files.',
  pair(
    line('Schedule created: “Morning summary”, every 1440 min <span class="faint">(a question only if it may change files, and only in some modes)</span>'),
    card(`<h4>Create this schedule?</h4>${row('Name', 'Morning summary')}${row('Runs', 'Every day, 08:00')}${row('Folder', 'notes-app')}${row('Does', '<b>Only looks.</b> It cannot change files.')}<pre class="code">Summarise yesterday’s changes in notes-app in five bullets.</pre><div class="acts">${B('Create schedule', 'pri')}${B('Don’t', 'ghost')}</div>`, 'acc') + card(`<h4>Create this schedule?</h4>${row('Name', 'Tidy notes')}${row('Runs', 'Every day, 18:00')}${row('Does', '<b>May change files in notes-app.</b>')}<pre class="code">Move notes older than a month into the archive folder.</pre><div class="acts">${B('Create schedule', 'pri')}${B('Don’t', 'ghost')}</div>`, 'warn'),
    '',
    'Words to check: “Only looks. It cannot change files.” and “May change files in <folder>.” Helpers and scheduled runs are never offered this tool.', false));
