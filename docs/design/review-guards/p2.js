part('w2', 'W2-2', 'Three answers: Allow once, Don’t ask again, Don’t',
  'Today a card has up to four buttons, “for this chat” disappears with the chat, and the saved-rule choice is a small tick most people never see. Proposed: the middle button saves an ordinary Allow rule for this folder, which then shows in Settings › Permissions.',
  pair(
    card(`<h4>Allow: Run npm test?</h4><pre class="code">npm test</pre><div class="acts">${B('Allow once', 'pri')}${B('Allow npm test for this chat', 'ghost')}${B('Allow for this chat', 'ghost')}${B('Don’t allow', 'ghost')}</div><label class="chk"><span class="tick"></span><span>Also save as a rule for this folder<br><span class="sub">Saves exactly: Allow npm test*</span></span></label>`, 'acc'),
    permCard('Run <code>npm test</code> in notes-app?', 'npm test', 'npm test', '“Don’t ask again” saves an Allow rule for this folder. Take it back in Settings › Permissions.'),
    '<b>Four buttons and a hidden tick.</b>',
    '<b>Three buttons.</b> The button names the pattern exactly as the rule will be saved. Same limits as today: a fixed program list, or the exact command, never the folder root.') +
  `<h3>After the answer, and where the rule lives</h3><div class="grid2">` +
  sm('Right after', line('Allowed <code>npm test</code>. <b>Rule saved:</b> Allow <code>npm test</code> in notes-app · ' + B('Undo', 'lnk'))) +
  sm('Settings › Permissions', set(`<div class="row"><div><div class="nm">${T('Allow', 'ok')} <code>npm test</code></div><div class="ds">notes-app · from a card, 9 Dec</div></div>${B('Remove', 'sm')}</div><div class="row"><div><div class="nm">${T('Allow', 'ok')} <code>git status*</code></div><div class="ds">notes-app · from a card, 8 Dec</div></div>${B('Remove', 'sm')}</div>`)) +
  sm('A pattern too broad for Do it all', card(`<h4>Run <code>npm run x</code> in notes-app?</h4><div class="acts">${B('Allow once', 'pri')}${B('Don’t ask again for <code>npm run *</code> in this folder')}${B('Don’t', 'ghost')}</div><div class="sub"><b>A rule this wide is not used in Do it all</b>: the check still looks at each command.</div>`, 'acc'), 'The card says so, as the spec asks.') +
  sm('Still “for this chat”', card(`<h4>Click “Download” on example.org?</h4><div class="acts">${B('Allow once', 'pri')}${B('Allow on example.org for this chat')}${B('Don’t', 'ghost')}</div><div class="sub">Computer use and browser clicks stay per chat, as in Claude.</div>`, 'acc')) +
  `</div>`);
