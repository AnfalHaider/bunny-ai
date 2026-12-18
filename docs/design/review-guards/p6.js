part('wd', 'W5', 'Words only: Smart and its help',
  'Smart no longer needs a git folder, because Rewind and checkpoints work without git. Only the sentences change.',
  pair(
    line('<b>Smart:</b> Runs on its own in a git folder you trusted, with a check on each risky action; asks elsewhere.') + line('<b>Help:</b> Auto needs a git folder.'),
    line('<b>Smart:</b> Works on its own in folders you trust. Asks when it isn’t sure.') + line('<b>Help:</b> Smart works in any folder you trust. Rewind undoes Bunny’s file edits, with or without git; it can’t undo what a command did.'),
    '', 'Words for Security and the Chief to confirm.', false));

var dx = [
  ['Mode names', ['Ask first · Accept edits · Smart · Do it all · Plan (the spec’s words; recommended)', 'Keep the old names and only fix Manual / Ask each time'], 'Names only; protection does not change.'],
  ['One trust card', ['Trust does Auto, instruction files and the folder mark together (recommended)', 'Ask the three separately, as today'], 'Security: HIGH.'],
  ['“For this chat” answers', ['Gone for commands, edits and connectors; kept for computer use and browser clicks (recommended)', 'Keep it as a fourth button everywhere'], 'Fewer buttons; saved rules are visible.'],
  ['Protected files', ['Ask in every mode; the check cannot allow them (recommended)', 'Ask only in Ask first and Accept edits'], 'Security: HIGH.'],
  ['Addresses and memory', ['Ask for unlisted addresses, and for unasked memory, in every mode (recommended)', 'Ask only in Ask first and Accept edits'], 'Security: HIGH.']
];
out += `<section class="part" id="dec"><div class="ph2"><span class="num">?</span><h2>What the owner decides</h2></div><p class="why">My recommendation is first in each line.</p>${dx.map((d, i) => `<div class="dec"><div class="n">${i + 1}</div><div><b>${d[0]}</b><div class="opts">${d[1].map((o, j) => `<span class="tag ${j ? '' : 'acc'}">${o}</span>`).join('')}</div><div class="small dim" style="margin-top:6px">${d[2]}</div></div></div>`).join('')}<p class="small dim">Unchanged: the request guard, phone and device limits, own-address checks, install cards, the second-model check, sending always asks, deny rules win.</p></section>`;
document.getElementById('app').innerHTML = out;
var tb = document.getElementById('theme'), modes = ['system', 'light', 'dark'], mix = 0;
tb.addEventListener('click', () => { mix = (mix + 1) % 3; var m = modes[mix]; if (m === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', m); tb.textContent = 'Theme: ' + m; });
