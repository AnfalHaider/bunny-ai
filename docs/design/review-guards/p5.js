var modeMenu = `<div class="menu"><div class="hd">How much should Bunny ask?</div>${mi('Smart', 'Works on its own in folders you trust. Asks when it isn’t sure.', 1, 'smart', '1')}${mi('Ask first', 'Asks before every change and command.', 0, 'ask', '2')}${mi('Accept edits', 'File edits go through. Commands still ask.', 0, 'acc', '3')}${mi('Do it all', 'Runs most things without asking. A second model checks risky actions; protected files, new addresses and sending still ask.', 0, 'all', '4')}${mi('Plan', 'Makes a plan. Changes nothing until you agree.', 0, 'plan', '5')}</div>`;
var modelMenu = `<div class="menu"><div class="hd">Model</div>${mi('Auto', 'Best model for the job', 0, '')}${mi('Bunny Code', '200K · good with code', 1, '')}<div class="hd">Effort</div><div style="padding:2px 10px 6px"><span class="seg"><span>Low</span><span class="on">Medium</span><span>High</span><span>Max</span></span></div></div>`;
part('w7', 'W2-7', 'One mode control, with plain names',
  'Today the permission mode is one of four small controls under the box, and the same mode is “Manual” in the menu and “Ask each time” in Settings. Proposed: one chip with a coloured dot, the same five names everywhere, and effort moved into the model chip’s menu. Stored values don’t change, so nothing migrates.',
  pair(
    composer(chip('<span style="color:var(--warn)">●</span> Auto · Bunny Code (offline)'), chip('Smart', '', 1) + '<span class="sep">|</span>' + chip('Medium', '', 1) + '<span class="sep">|</span>' + chip('Auto · Chat', '', 1)) + `<div class="menu"><div class="hd">Mode</div>${mi('Smart', 'Runs on its own in a git folder you trusted…', 1, '', '1')}${mi('Auto', 'Runs what you allowed without asking…', 0, '', '2')}${mi('Manual', 'Always ask before making changes', 0, '', '3')}${mi('Accept edits', 'File edits go through, commands still ask', 0, '', '4')}${mi('Plan', 'Agree a plan before any change', 0, '', '5')}</div>`,
    composer(chip('Bunny Code'), chip('Smart', 'smart', 1)) + modeMenu + modelMenu,
    'Four controls, and “Manual” versus “Ask each time”.',
    'Ask first · Accept edits · Smart · Do it all · Plan: the same words in the menu, Settings, help and card reasons. Do it all is amber, as the far end.') +
  `<h3>Settings › Permissions, same words</h3>${stage(set(row('How much should Bunny ask?', 'For new chats. You can change it for one chat under the message box.', chip('Smart'))))}`);

part('w8', 'W2-8', 'Smart says why it’s asking',
  'Today an untrusted folder or a check that is off silently turns Smart into Ask. Proposed: the chip reads “Smart · asking”, and opening it gives one line and the button that fixes it.',
  pair(
    composer(chip('Bunny Code'), chip('Smart', '', 1)) + line('Nothing says Smart is asking. A card just appears.'),
    composer(chip('Bunny Code'), chip('Smart · asking', 'smart', 1)) + `<div class="menu"><div class="hd">Why Smart is asking</div><div style="padding:4px 10px">${ban('This folder isn’t trusted yet. ' + B('Trust it', 'lnk'), 'info')}</div><div class="ft">Or: “This chat has no folder yet · Choose a folder”, “Bunny’s check is off. Turn it on”, or “On a phone, Smart asks.” One shows at a time.</div></div>`,
    '', 'The four lines are the spec’s four reasons; each appears alone.'));

var run = ban('<b>Working in the background:</b> 2 helpers · 1 schedule running ' + B('Stop all background work', 'sm'), 'info');
part('w9', 'W2-9', 'Stop for background work',
  'Today Stop ends the reply; helpers and running schedules have no Stop of their own. Proposed: a Stop in a helper’s chat, “Stop all background work” in the sidebar, and a Stop beside a running schedule.',
  pair(
    msg('Fix the failing test and start the app.') + line('Helper “find-callers” running…') + composer(chip('Bunny Code'), chip('Smart', '', 1), '■', true) + line('Stop ends the reply only.'),
    `<div class="menu"><div class="hd">Sidebar</div>${mi('notes-app · Fix the failing test', 'Working', 0, '')}${mi('Helper · find-callers', 'Working · background', 0, '')}<div class="ft" style="border-top:none">${run}</div></div>` + stage(msg('Helper “find-callers”') + line('Reading 14 files…') + composer(chip('Bunny Code'), '<span class="small dim">Background helper</span>', '■', true)) + set(row('Morning summary', 'Every day, 08:00 · <b>running now</b>', B('Stop', 'sm')) + row('Tidy notes', 'Every day, 18:00 · next run today 18:00')),
    '',
    '<b>Stop all background work</b> ends every background helper and every running schedule, and says what it ended.'));
