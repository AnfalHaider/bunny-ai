/* Bunny AI redesign preview. Plain script: state in S, screens are functions that return HTML, one click handler. */
{
const $ = (q, r = document) => r.querySelector(q), app = $('#app'), layer = $('#layer'), view = $('#view');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, c = '') => `<svg class="i ${c} i-${n}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;
const mark = `<svg class="mk" viewBox="6 2 36 43" aria-hidden="true"><use href="#bunny"/></svg>`;
const btn = (l, a, c = '', i = '') => `<button class="btn ${c}" data-a="${a}">${i && ic(i, 's')}${esc(l)}</button>`;
const ib = (i, l, a, x = '') => `<button class="ib" data-a="${a}" aria-label="${l}" title="${l}" ${x}>${ic(i)}</button>`;
const seg = (o, v, a) => `<span class="seg" role="group">${o.map(x => `<button data-a="${a}:${esc(x)}" aria-pressed="${x === v}">${esc(x)}</button>`).join('')}</span>`;
const sw = (on, a, l) => `<button class="sw" role="switch" aria-checked="${!!on}" aria-label="${esc(l)}" data-a="${a}"></button>`;
const chat = id => CHATS.find(c => c.id === id);
const calm = () => S.set.Motion === 'Reduced' || (S.set.Motion !== 'Full' && matchMedia('(prefers-reduced-motion:reduce)').matches);

let S = {
  r: 'home', side: true, wb: false, full: false, tab: 'Changes', file: 'src/sync.js', diff: 'src/sync.js', art: null, artv: 'Preview',
  model: 'Best pick', job: 'Everyday chat', effort: 'Medium', mode: 'Smart', folder: '', draft: '', att: [], hidden: false, upd: true,
  set: {}, tool: 'Connectors', yours: 'Yours', sched: 'Schedules', q: '', chatq: '', off: [], rules: { Never: ['git push --force*', 'edits in secrets/**'], Ask: ['git push*'], Allow: ['npm test*', 'npm run lint*'] },
  mem: ['Prefers short answers', 'Works on the notes app', 'Writes in British English', 'Likes a plan before big changes'],
  todo: [['Water the carrots', 1], ['Nibble the inbox', 0], ['Hop to the shops', 0]], term: [['npm test', '12 passed, 0 failed (1.8 s)']], proj: 'notes-app', more: false, th: 'system', phone: false
};
SET.forEach(s => s[3].forEach(g => g[1].forEach(r => { if ('TGD'.includes(r[2][0])) S.set[r[0]] = r[2][1]; })));

/* ---------- small pieces ---------- */
const stat = c => ({ need: '<span class="st need" title="Needs you">!</span>', work: '<span class="st" title="Working"><span class="spin"></span></span>', fail: `<span class="st fail" title="Failed">${ic('warn', 's')}</span>`, ok: `<span class="st ok" title="Ready">${ic('check', 's')}</span>` }[c.st] || `<span class="st">${ic('chat', 's')}</span>`);
const row = c => `<div class="chatrow" ${S.r === 'chat/' + c.id ? 'aria-current="page"' : ''}>${stat(c)}<button class="t ell" data-a="go:chat/${c.id}" title="${esc(c.t)}">${esc(c.t)}${c.why ? `<small class="ell">${esc(c.why)}</small>` : ''}</button>${c.pin ? ic('pin', 's') : ''}<button class="ib dots" data-a="pop:row:${c.id}" aria-label="Options for ${esc(c.t)}">${ic('dots', 's')}</button></div>`
  + (c.kids || []).map(k => `<button class="chatrow kid" data-a="go:chat/${k[0]}" ${S.r === 'chat/' + k[0] ? 'aria-current="page"' : ''}>${ic('user', 's')}<span class="ell">${k[1]}</span></button>`).join('');
function chatList() {
  const m = CHATS.filter(c => !c.gone && c.t.toLowerCase().includes(S.chatq.toLowerCase())), sort = S.set['Sort chats by status'];
  const g = sort ? [['Needs you', m.filter(c => c.st === 'need'), 'need'], ['Working', m.filter(c => c.st === 'work')]] : [];
  const rest = m.filter(c => !sort || !['need', 'work'].includes(c.st));
  g.push(['Pinned', rest.filter(c => c.pin)], ['Today', rest.filter(c => c.day === 't' && !c.pin)], ['Yesterday', rest.filter(c => c.day === 'y' && !c.pin)]);
  return g.filter(x => x[1].length).map(x => `<div class="grp ${x[2] || ''}">${x[0]}</div>${x[1].map(row).join('')}`).join('') || `<p class="dim sm" style="padding:14px 9px">${S.chatq ? 'No chat has that in its name.' : 'No chats yet. Start one above.'}</p>`;
}
const NAV = [['projects', 'folder', 'Projects'], ['artifacts', 'shapes', 'Artifacts'], ['schedules', 'clock', 'Schedules'], ['tools', 'plug', 'Tools'], ['models', 'chip', 'Models']];
const side = () => `<aside class="side" aria-label="Menu"><div class="brand">${mark}<span class="grow">Bunny</span>${ib('search', 'Search everything (Ctrl+K)', 'palette')}${ib('side', 'Hide the sidebar (Ctrl+B)', 'side')}</div>
<div class="newrow"><button class="new" data-a="new">${ic('plus')}New chat</button>${ib('hide', 'New private chat: nothing is saved', 'private')}</div>
<nav class="nav" aria-label="Places">${NAV.map(n => `<button data-a="go:${n[0]}" ${S.r.split('/')[0] === n[0] || (S.r.startsWith('project/') && n[0] === 'projects') ? 'aria-current="page"' : ''}>${ic(n[1])}${n[2]}</button>`).join('')}</nav>
<div class="chats" id="chats">${chatList()}</div>
${S.upd ? `<div class="upd">${ic('load', 's')}<span class="grow">Update ready</span><button class="btn q" style="min-height:30px;padding:0 6px" data-a="toast:Bunny would restart now.">Restart</button><button class="ib" style="width:28px;height:28px" data-a="noupd" aria-label="Later">${ic('x', 's')}</button></div>` : ''}
<div class="me"><button data-a="pop:me"><span class="av">S</span><span class="grow">Sam</span></button>${ib('gear', 'Settings (Ctrl+,)', 'go:settings/look')}</div></aside>`;

function hop(n, of, label, still) {
  const w = 46, W = of * w + 24; let p = '';
  for (let i = 0; i < of; i++) { const x = 12 + i * w; p += `<path class="${i < n - 1 ? 'done' : 'next'}" d="M${x} 46Q${x + w / 2} 8 ${x + w} 46"/>`; }
  for (let i = 0; i <= of; i++) p += `<circle class="dot ${i < n ? '' : 'n'}" cx="${12 + i * w}" cy="47" r="4"/>`;
  return `<div class="hop ${still ? 'still' : ''}"><svg class="tr" viewBox="0 0 ${W} 56" width="${W}" role="img" aria-label="Step ${n} of ${of}">${p}<svg x="${(n - 1) * w + 12 - 15}" y="9" width="30" height="36" viewBox="6 2 36 43"><g class="bun"><use href="#bunny"/></g></svg></svg>${label}</div>`;
}
const thumb = id => `<span class="th" aria-hidden="true">${({
  carrot: '<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="#ffe9d6"/><path d="M34 34l22 44c3 5 8 2 7-3L52 26Z" fill="#f07a2c"/><path d="M42 28C34 16 38 10 38 10s8 4 6 15c4-10 12-9 12-9s0 9-10 12Z" fill="#2f8f57"/><g fill="#fff"><rect x="76" y="24" width="68" height="14" rx="7"/><rect x="76" y="44" width="68" height="14" rx="7"/><rect x="76" y="64" width="50" height="14" rx="7"/></g></svg>',
  blurb: '<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="#e9e3fc"/><rect x="42" y="14" width="76" height="100" rx="5" fill="#fff"/><g fill="#6a4fd8"><rect x="52" y="26" width="44" height="7" rx="3"/></g><g fill="#c9c0e2"><rect x="52" y="42" width="56" height="4"/><rect x="52" y="51" width="50" height="4"/><rect x="52" y="60" width="54" height="4"/><rect x="52" y="69" width="34" height="4"/></g></svg>',
  sales: '<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="#221a36"/><g fill="#b3a1ff"><rect x="26" y="60" width="14" height="24" rx="2"/><rect x="48" y="48" width="14" height="36" rx="2"/><rect x="70" y="54" width="14" height="30" rx="2"/><rect x="92" y="36" width="14" height="48" rx="2"/></g><rect x="114" y="20" width="14" height="64" rx="2" fill="#f58a44"/></svg>',
  map: '<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="#dff3ea"/><path d="M50 30h50M112 40v26M98 74H54" stroke="#17704a" stroke-width="2.5" fill="none"/><g fill="#fff" stroke="#17704a" stroke-width="2"><rect x="20" y="18" width="38" height="24" rx="6"/><rect x="96" y="18" width="38" height="24" rx="6"/><rect x="96" y="62" width="38" height="24" rx="6"/><rect x="20" y="62" width="38" height="24" rx="6"/></g></svg>',
  csv: '<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="#fff"/><rect width="160" height="22" fill="#6a4fd8"/><path d="M0 42h160M0 62h160M0 82h160M54 0v100M108 0v100" stroke="#d5cdec" stroke-width="1.5"/></svg>' })[id]}</span>`;

const steps = b => { const s = b.s, v = s.map(x => x[1].split(' ')[0].toLowerCase()); return `<details class="steps" ${S.set['Detail in replies'] === 'Verbose' ? 'open' : ''}><summary>${ic('chev', 's chev')}${esc(s.length === 1 ? s[0][1] : s.length + ' steps: ' + [...new Set(v)].join(', '))}</summary><ol>${s.map(x => `<li>${ic(x[0], 's')}<span>${esc(x[1])}</span>${x[2] ? `<pre>${esc(x[2])}</pre>` : ''}</li>`).join('')}</ol></details>`; };
const plan = p => `<ul class="plan">${p.map(x => `<li class="${x[1]}"><span class="tick">${x[1] === 'ok' ? ic('check', 's') : ''}</span>${esc(x[0])}</li>`).join('')}</ul>`;
const BL = {
  u: b => `<div class="u">${esc(b.t)}</div>`,
  a: (b, _, last) => `<div class="a">${b.h}${last ? `<div class="acts">${ib('copy', 'Copy', 'toast:Copied.')}${ib('redo', 'Answer again', 'again')}${ib('speak', 'Read aloud', 'toast:Bunny reads this aloud.')}${ib('undo', 'Go back to before this', 'rewind')}<span>${esc(b.m || 'Nemotron 3 Nano Omni')}</span></div>` : ''}</div>`,
  steps, plan: b => { const n = b.p.findIndex(x => x[1] === 'now') + 1; return `<div>${hop(n, b.p.length, '', true)}<details ${S.wb ? '' : 'open'}><summary class="row" style="cursor:pointer;margin:4px 0"><b>Step ${n} of ${b.p.length}</b><span class="dim">${esc(b.p[n - 1][0])}</span>${ic('chev', 's chev')}</summary>${plan(b.p)}</details></div>`; },
  files: b => `<div class="box files"><div><b>${b.f.length} files changed</b><span class="end bar">${btn('Look at changes', 'wb:Changes')}${btn('Undo', 'undo', 'q')}</span></div>${b.f.map(f => `<button class="f" data-a="diff:${f[0]}"><span class="mono grow ell">${f[0]}</span><span class="add">+${f[1]}</span><span class="del">−${f[2]}</span></button>`).join('')}</div>`,
  art: b => { const a = ARTS.find(x => x[0] === b.id); return `<button class="box artc" data-a="art:${b.id}">${thumb(b.id)}<span class="grow"><b>${a[1]}</b><br><span class="dim sm">${a[2]}</span></span><span class="btn">Open</span></button>`; },
  ask: b => `<section class="ask" aria-label="Bunny asks"><header>${ic('shield')}${esc(b.t)}</header><div class="in"><pre>${esc(b.c)}</pre><p>${esc(b.w)}</p><div class="bar">${btn('Allow once', 'answer:yes', 'p')}${btn("Don't allow", 'answer:no', 'q')}</div></div></section>`,
  trust: b => `<section class="ask"><header>${ic('folder')}Do you trust this folder?</header><div class="in"><pre>C:\\Documents\\Invoices</pre><p>If you do, Bunny works here without asking each time. A second model still checks risky actions, and you can change this in Settings, Permissions.</p><div class="bar">${btn('Trust this folder', 'trust:yes', 'p')}${btn('Ask me each time', 'trust:no')}</div></div></section>`,
  bad: b => `<div class="note bad">${ic('warn')}<div><p>${esc(b.t)}</p><div class="bar" style="margin-top:8px">${btn('Try again', 'retry', 'p')}${btn('Choose another model', 'pop:model')}</div></div></div>`,
  help: b => `<div class="box files">${b.h.map((h, i) => `<button class="f" data-a="go:chat/h${i + 1}"><span class="st ok">${ic('check', 's')}</span><span class="grow"><b>${h[0]}</b><br><span class="dim">${h[1]}</span></span><span class="dim">${h[2]}</span>${ic('chev', 's')}</button>`).join('')}</div>`,
  live: b => `<div>${hop(b.n, b.of, `<details><summary class="row" style="cursor:pointer"><b aria-live="polite">${esc(b.w)}…</b><span class="dim">Step ${b.n} of ${b.of}, ${b.s}</span>${ic('chev', 's chev')}</summary><div style="margin-top:8px">${plan(b.p.map((x, i) => [x, i < b.n - 1 ? 'ok' : i === b.n - 1 ? 'now' : '']))}${b.th ? `<p class="dim" style="margin-top:8px">${esc(b.th)}</p>` : ''}</div></details>`)}</div>`,
  note: b => `<div class="note">${ic(b.i || 'info')}<span>${esc(b.t)}</span></div>`,
  next: () => ''
};

/* ---------- message box ---------- */
const comp = home => {
  const c = cur(), live = c && c.b.some(b => b.k === 'live'), f = c ? c.folder : S.folder;
  return `<div class="comp">${S.att.length ? `<div class="att">${S.att.map((a, i) => `<span>${esc(a)}<button data-a="unatt:${i}" aria-label="Remove ${esc(a)}">${ic('x', 's')}</button></span>`).join('')}</div>` : ''}
<textarea id="msg" rows="1" aria-label="Message" placeholder="${home ? 'What are we making today?' : f ? 'Ask about or change ' + esc(f) : 'Reply to Bunny'}">${esc(S.draft)}</textarea>
<div class="cr">${ib('plus', 'Add files, pictures or a tool', 'pop:add')}${ib('mic', 'Hold to talk', 'toast:Listening. Let go to stop.')}
<button class="chip" data-a="pop:folder" title="Folder Bunny may work in">${ic('folder')}<span class="lb ell">${esc(f || 'No folder')}</span></button>
<button class="chip" data-a="pop:mode" title="How careful Bunny is">${ic('shield')}<span class="lb">${S.mode}</span></button><span class="grow"></span>
<button class="chip model" data-a="pop:model" title="Model and effort">${home ? '' : `<svg width="18" height="18" viewBox="0 0 20 20" role="img" aria-label="18% of this chat's space used"><circle cx="10" cy="10" r="7.5" fill="none" stroke="var(--line2)" stroke-width="3"/><circle cx="10" cy="10" r="7.5" fill="none" stroke="var(--vi)" stroke-width="3" stroke-dasharray="8.5 47" transform="rotate(-90 10 10)"/></svg>`}<span class="lb ell">${esc(S.model)}</span>${ic('down', 's')}</button>
${live ? `<button class="send" data-a="stop" aria-label="Stop">${ic('stop')}</button>` : `<button class="send" data-a="send" aria-label="Send">${ic('up')}</button>`}</div></div>`;
};
const cur = () => S.r.startsWith('chat/') ? chat(S.r.slice(5)) || helper(S.r.slice(5)) : null;
const helper = id => HELP[id] && { id, t: HELP[id][0], st: 'ok', folder: 'notes-app', helper: 1, b: [{ k: 'u', t: HELP[id][1] }, { k: 'a', h: HELP[id][2] }] };
const burger = () => S.side ? '' : `<span class="no-ph">${ib('side', 'Show the sidebar (Ctrl+B)', 'side')}</span>`;

/* ---------- screens ---------- */
const home = () => `<div class="top">${burger()}<span class="grow"></span></div><div class="home"><div>
<div class="peek"><h1>${S.hidden ? 'Private chat. Nothing is saved.' : 'Hop in, Sam. What\'s on your mind?'}</h1>
<svg viewBox="0 0 150 128" aria-hidden="true"><g class="ear eL"><rect x="38" y="0" width="27" height="78" rx="13.5" fill="#6a4fd8"/><rect x="46" y="11" width="11" height="52" rx="5.5" fill="#cfc2ff"/></g><g class="ear eR"><rect x="84" y="0" width="27" height="78" rx="13.5" fill="#6a4fd8"/><rect x="92" y="11" width="11" height="52" rx="5.5" fill="#cfc2ff"/></g><path d="M18 128c0-42 24-66 57-66s57 24 57 66Z" fill="#6a4fd8"/><g class="lid"><circle cx="54" cy="98" r="5.5" fill="#fff"/><circle cx="96" cy="98" r="5.5" fill="#fff"/></g><path d="M70 107h10l-5 6Z" fill="#ffb68a"/></svg></div>
${comp(true)}
<div class="start">${[['folder', 'Explain what this folder is for'], ['list', 'Draft a plan for my week'], ['globe', 'Compare three things for me, with sources'], ['shapes', 'Make a small web page I can click']].map(x => `<button data-a="fill:${x[1]}">${ic(x[0])}${x[1]}</button>`).join('')}</div>
${chat('publish').st === 'need' && !S.hidden ? `<section class="wait"><h2>Waiting for you</h2><button class="note warn" style="width:100%;align-items:center" data-a="go:chat/publish"><span class="st need">!</span><span class="grow"><b>Publish the fix</b><br>Wants to run git push</span>${ic('chev')}</button></section>` : ''}
</div></div>`;

const chatView = () => {
  const c = cur(); if (!c) return home(); const la = c.b.map(b => b.k).lastIndexOf('a'), nx = c.b.find(b => b.k === 'next');
  return `<div class="top"><span class="only-ph">${ib('back', 'All chats', 'go:chats')}</span>${burger()}<h1 class="ell">${esc(c.t)}</h1>${c.folder ? `<span class="where">${ic('folder', 's')}${esc(c.folder)}${ic('branch', 's')}main</span>` : ''}<span class="grow"></span>
${c.helper ? btn('Back to the main chat', 'go:chat/review', 'q') : ''}${ib('dots', 'Chat options', 'pop:row:' + c.id)}<button class="btn no-ph" data-a="bench" aria-pressed="${S.wb}">${ic('bench')}Workbench</button><span class="only-ph">${ib('bench', 'Workbench', 'bench')}</span></div>
<div class="thread" id="thread" tabindex="-1"><div>${c.b.map((b, i) => BL[b.k](b, i, i === la)).join('')}</div></div>
<div class="dock"><div>${nx && S.set['Suggest next messages'] ? `<div class="sugg">${nx.o.map(o => btn(o, 'say:' + o)).join('')}</div>` : ''}${comp()}</div></div>`;
};
const TABS = ['Overview', 'Changes', 'Files', 'Browser', 'Terminal', 'Artifacts'];
function bench() {
  const c = cur(), work = c && c.folder === 'notes-app';
  const none = (h, p) => `<h2>${h}</h2><p class="dim">${p}</p>`;
  const P = {
    Overview: () => { const p = c.b.find(b => b.k === 'plan' || b.k === 'live'); return `${p ? `<section><h2>Plan</h2>${plan(p.k === 'plan' ? p.p : p.p.map((x, i) => [x, i < p.n - 1 ? 'ok' : i === p.n - 1 ? 'now' : '']))}</section>` : ''}
<section><h2>Where</h2><dl><dt>Folder</dt><dd>${esc(c.folder || 'None')}</dd>${work ? '<dt>Branch</dt><dd>main</dd>' : ''}<dt>Permissions</dt><dd>${S.mode}</dd></dl></section>
<section><h2>Model</h2><dl><dt>Answering</dt><dd>${S.model === 'Best pick' ? (work ? 'Qwen3 Coder' : 'Nemotron 3 Nano Omni') : esc(S.model)}</dd>${S.model === 'Best pick' ? `<dt>Why</dt><dd>Best free model here for ${work ? 'code' : 'chat'}</dd>` : ''}<dt>Effort</dt><dd>${S.effort}</dd><dt>Cost</dt><dd>Free</dd></dl></section>
<section><h2>Space in this chat</h2><div class="meter"><i style="width:18%"></i></div><p class="row sm" style="margin-top:6px">36,000 of 200,000 tokens<button class="btn q end" data-a="toast:Older messages are summarised to free space.">Free up space</button></p></section>
<section><h2>Running programs</h2>${work ? `<div class="row"><span class="spin"></span><span class="grow">npm start, port 3000</span>${btn('Stop', 'toast:Stopped.', 'q')}</div>` : '<p class="dim">Nothing running.</p>'}</section>`; },
    Changes: () => work ? `<div class="row" style="margin-bottom:12px"><b class="grow">2 files, <span class="add">+9</span> <span class="del">−2</span></b>${btn('Undo all', 'undo', 'q')}${btn('Commit', 'commit', 'p')}</div>${Object.keys(DIFF).map(f => `<details class="box" style="margin-bottom:12px;overflow:hidden" ${S.diff === f ? 'open' : ''}><summary class="row" style="padding:10px 12px;cursor:pointer">${ic('chev', 's chev')}<span class="mono grow ell">${f}</span></summary><div class="diff">${DIFF[f].map(l => `<div class="${l[0] === '+' ? 'pl' : l[0] === '-' ? 'mi' : ''}"><span>${l[1]}</span><span>${esc(l[0] + ' ' + l[2])}</span></div>`).join('')}</div></details>`).join('')}` : none('No changes', 'When Bunny edits files in this chat, you can check and undo each change here.'),
    Files: () => work ? `<div class="bar" style="margin-bottom:12px">${Object.keys(FILES).map(f => `<button class="btn mono" data-a="file:${f}" aria-pressed="${S.file === f}">${f}</button>`).join('')}</div><div class="diff" style="border:0">${FILES[S.file].split('\n').map((l, i) => `<div><span>${i + 1}</span><span>${esc(l) || ' '}</span></div>`).join('')}</div>` : none('No folder', 'Pick a folder in the message box to see its files here.'),
    Browser: () => `<div class="url">${ib('back', 'Back', 'toast:Back.')}${ib('redo', 'Reload', 'toast:Reloaded.')}<input class="inp" id="url" aria-label="Address" value="localhost:3000">${ib('dots', 'Browser menu', 'pop:web')}</div><div class="box" style="padding:22px;min-height:300px"><h2 style="font-size:24px">Notes</h2><p class="dim" style="margin-bottom:14px">Notes that keep up with you.</p><div class="list">${['Shopping', 'Ideas for spring', 'Call the plumber'].map(x => `<div class="li"><span class="x n">${x}</span><span class="dim sm">Synced</span></div>`).join('')}</div></div>`,
    Terminal: () => `<div class="term" id="term">${S.term.map(t => `<span class="p">notes-app&gt;</span> ${esc(t[0])}\n<span class="g">${esc(t[1])}</span>\n`).join('\n')}<form id="tform"><span class="p">notes-app&gt;</span><input id="tin" aria-label="Type a command" autocomplete="off" spellcheck="false"></form></div>`,
    Artifacts: () => S.art ? artView(true) : ARTS.map(a => `<button class="box artc" style="width:100%;margin-bottom:10px" data-a="art:${a[0]}">${thumb(a[0])}<span><b>${a[1]}</b><br><span class="dim sm">${a[2]}, ${a[3]}</span></span></button>`).join('')
  };
  return `<aside class="bench" aria-label="Workbench"><div class="tabs"><div role="tablist">${TABS.map(t => `<button class="tab" role="tab" aria-selected="${S.tab === t}" data-a="tab:${t}">${t}</button>`).join('')}</div><span class="no-ph">${ib('wide', S.full ? 'Back beside the chat' : 'Fill the window', 'full')}</span>${ib('x', 'Close', 'bench')}</div><div class="pane" role="tabpanel">${P[S.tab]()}</div></aside>`;
}
function artView(small) {
  const a = ARTS.find(x => x[0] === S.art);
  const body = S.artv === 'Code' ? `<pre class="box" style="padding:14px;white-space:pre-wrap;margin:0">${esc(S.art === 'carrot' ? '<main>\n  <h1>Carrot Tasks</h1>\n  <form id="add">…</form>\n  <ul id="tasks"></ul>\n</main>' : 'The source of ' + a[1])}</pre>`
    : S.art === 'carrot' ? `<div style="background:#ffe9d6;color:#3b1d08;border-radius:16px;padding:26px;min-height:340px"><h2 style="font-size:30px;color:#a8420a">Carrot Tasks</h2><p style="margin:4px 0 16px">${S.todo.filter(t => t[1]).length} of ${S.todo.length} done</p><form id="todo" class="row" style="margin-bottom:12px"><input id="todoin" class="inp" style="background:#fff;color:#3b1d08;border-color:#dba47c" placeholder="What needs to grow?" aria-label="New task"><button class="btn" style="background:#a8420a;border-color:#a8420a;color:#fff">Add</button></form>${S.todo.map((t, i) => `<button class="row" style="padding:8px 0;width:100%;min-height:40px;${t[1] ? 'text-decoration:line-through' : ''}" data-a="todo:${i}"><span class="tick" style="border-color:#a8420a;${t[1] ? 'background:#a8420a;color:#fff' : ''}">${t[1] ? ic('check', 's') : ''}</span>${esc(t[0])}</button>`).join('')}</div>`
      : thumb(S.art).replace('class="th"', 'class="th" style="width:100%;aspect-ratio:16/10;border-radius:16px"');
  return `<div class="row" style="margin-bottom:12px;flex-wrap:wrap">${ib('back', 'All artifacts', small ? 'noart' : 'go:artifacts')}<${small ? 'h2' : 'h1'} class="grow" style="margin:0">${a[1]}</${small ? 'h2' : 'h1'}>${seg(['Preview', 'Code'], S.artv, 'artv')}${ib('dots', 'More', 'pop:art')}</div>${body}`;
}
const page = (t, p, act, body) => `<div class="top"><span class="only-ph">${ib('list', 'Menu', 'drawer')}</span>${burger()}</div><div class="page" tabindex="-1"><div><div class="ph"><div class="grow"><h1>${t}</h1>${p ? `<p>${p}</p>` : ''}</div>${act}</div>${body}</div></div>`;
const PG = {
  home, chats: () => page('Chats', '', ib('hide', 'New private chat', 'private') + btn('New chat', 'new', 'p', 'plus'), `<input class="inp" id="chatq" type="search" placeholder="Search chats" aria-label="Search chats" value="${esc(S.chatq)}"><div id="chats2">${chatList()}</div>`),
  projects: () => page('Projects', 'A project keeps a folder, instructions and chats together.', btn('New project', 'dlg:project', 'p', 'plus'), `<div class="list">${PROJECTS.map(p => `<button class="li" data-a="go:project/${p[0]}"><span class="lg">${ic('folder')}</span><span class="x"><span class="n">${esc(p[1])}</span><p>${esc(p[2])}</p></span><span class="dim">${p[3]}</span>${ic('chev', 's')}</button>`).join('')}</div>`),
  project: id => { const p = PROJECTS.find(x => x[0] === id) || PROJECTS[0], cs = CHATS.filter(c => !c.gone && (c.folder || '').toLowerCase() === p[0].toLowerCase()); return page(esc(p[1]), esc(p[2]), btn('New chat here', 'newin:' + p[0], 'p', 'plus'), `<div class="two"><section><h2 style="font-size:19px;margin-bottom:8px">Chats</h2>${cs.map(row).join('') || '<p class="dim">No chats here yet.</p>'}</section><section style="display:grid;gap:22px;align-content:start"><label style="display:grid;gap:7px"><h2 style="font-size:19px">Instructions</h2><textarea class="inp" id="pinst" rows="5">Run npm test after every change. Keep functions small.</textarea></label><div><h2 style="font-size:19px;margin-bottom:6px">Files Bunny always reads</h2>${['AGENTS.md', 'README.md'].map(f => `<div class="row" style="min-height:36px">${ic('file', 's')}<span class="mono">${f}</span></div>`).join('')}${btn('Add a file', 'toast:The file picker opens here.', 'q', 'plus')}</div><div><h2 style="font-size:19px;margin-bottom:6px">Remembered here</h2><p>Tests use Vitest. Releases happen on Fridays.</p></div></section></div>`); },
  artifacts: () => page('Artifacts', 'Pages, documents, charts and tables Bunny made for you.', '', `<div class="gal">${ARTS.map(a => `<button data-a="artp:${a[0]}">${thumb(a[0])}<b>${a[1]}</b><span class="dim sm">${a[2]}, ${a[3]}</span></button>`).join('')}</div>`),
  artifact: id => { S.art = ARTS.some(a => a[0] === id) ? id : 'carrot'; return `<div class="top"></div><div class="page"><div>${artView()}</div></div>`; },
  schedules: () => page('Schedules', 'Work Bunny does on its own. Each run is saved as a chat.', S.sched === 'Schedules' ? btn('New schedule', 'dlg:sched', 'p', 'plus') : btn('New rule', 'dlg:hook', 'p', 'plus'), `${seg(['Schedules', 'When something happens'], S.sched, 'sched')}<div class="list" style="margin-top:18px">${S.sched === 'Schedules' ? SCHED.map((s, i) => `<div class="li"><span class="x"><span class="n">${esc(s.n)}</span><p>${esc(s.w)}. ${esc(s.p)}</p>${s.l ? `<span class="tag ${s.s}" style="display:inline-block;margin-top:6px;white-space:normal">${esc(s.l)}</span>` : ''}</span>${btn('Run now', 'toast:' + s.n + ' is running. You will find it under Working.')}${sw(s.on, 'schedt:' + i, s.n)}</div>`).join('') : HOOKS.map((h, i) => `<div class="li"><span class="x"><span class="n">${esc(h[0])}</span><p>Run <code>${esc(h[1])}</code></p></span>${sw(h[2], 'hookt:' + i, h[0])}</div>`).join('')}</div>${S.sched === 'Schedules' ? `<p class="dim sm" style="margin-top:14px">Bunny must be running, in its window or in the tray.</p>` : ''}`),
  tools: () => { const d = S.yours === 'Discover', l = (d ? DISCOVER : TOOLS)[S.tool]; return page('Tools', { Connectors: 'Services and programs Bunny can use in your chats.', Skills: 'Instructions Bunny follows when a job needs them.', Plugins: 'Bundles of skills and connectors.' }[S.tool], `<button class="btn p" data-a="pop:addtool">${ic('plus', 's')}Add</button>`, `<div class="bar">${seg(['Connectors', 'Skills', 'Plugins'], S.tool, 'tool')}<span class="end">${seg(['Yours', 'Discover'], S.yours, 'yours')}</span></div><div class="list" style="margin-top:18px">${l.map((t, i) => `<div class="li"><span class="lg">${t[0][0]}</span><span class="x"><span class="n">${esc(t[0])}</span><p>${esc(t[1])}</p></span>${d ? btn('Add', `install:${t[0]}`) : `${t[3] === 'Sign in again' ? btn('Sign in again', 'toast:The sign-in page opens in your browser.') : `<span class="dim">${t[2] ? t[3] : 'Off'}</span>`}${sw(t[2], 'toolt:' + i, t[0])}`}</div>`).join('')}</div><p class="dim sm" style="margin-top:14px">Every connector is checked before it runs, and again at each call.</p>`); },
  models: () => page('Models', 'Where Bunny\'s answers come from.', btn('Add a provider', 'more', 'p', 'plus'), `<div class="list">${PROV.on.map(p => `<div class="li"><span class="lg">${p[0][0]}</span><span class="x"><span class="n">${p[0]}</span><p>${p[1]}</p></span>${p[2] === 'need' ? btn('Change key', 'keydlg') : '<span class="tag ok">Connected</span>'}${ib('dots', 'Options for ' + p[0], 'pop:prov')}</div>`).join('')}</div>
<section class="sec"><h2>On this PC</h2><p class="dim">Free and private. Works with no internet.</p><div class="list" style="margin-top:10px">${PROV.pc.map(p => `<div class="li"><span class="lg">${ic('chip')}</span><span class="x"><span class="n">${p[0]}</span><p>${p[1]}</p></span>${p[2] ? btn('Manage', 'toast:Your downloaded models open here.') : btn('Look again', 'toast:Ollama is still not running.')}</div>`).join('')}</div></section>
<section class="sec"><h2>What Best pick uses right now</h2><dl style="grid-template-columns:1fr auto;max-width:560px">${JOBS.map(j => `<dt>${j[0]}</dt><dd>${j[1]}</dd>`).join('')}</dl></section>
<section class="sec" id="more"><h2>${S.more ? 'Add a provider' : 'More providers'}</h2><div class="list">${PROV.more.slice(0, S.more ? 99 : 4).map(p => `<div class="li"><span class="lg">${p[0][0]}</span><span class="x"><span class="n">${p[0]}</span><p>${p[1]}</p></span>${btn('Connect', 'keydlg')}</div>`).join('')}</div><div class="bar" style="margin-top:14px">${S.more ? '' : btn('Show all ' + PROV.more.length, 'more')}${btn('Use another server', 'custom', 'q')}</div><p class="dim sm" style="margin-top:10px">Keys are encrypted for your Windows account and go only to the provider you chose.</p></section>`),
  settings: id => { const s = SET.find(x => x[0] === id) || SET[1], q = S.q.trim().toLowerCase();
    const res = q ? SET.map(x => [x[1], x[3].flatMap(g => g[1]).filter(r => (r[0] + ' ' + r[1] + ' ' + (r[3] || '')).toLowerCase().includes(q))]).filter(x => x[1].length) : s[3];
    return page('Settings', '', `<input class="inp" id="setq" type="search" style="width:260px" placeholder="Search settings" aria-label="Search settings" value="${esc(S.q)}">`, `<div class="set"><nav aria-label="Settings sections">${SET.map(x => `<button data-a="go:settings/${x[0]}" ${!q && x === s ? 'aria-current="page"' : ''}>${ic(x[2])}${x[1]}</button>`).join('')}</nav><div id="setres">${setRows(res, q)}</div></div>`); }
};
const setRows = (gs, q) => gs.length ? gs.map((g, i) => `<section class="${i ? 'sec' : ''}"><h2 style="font-size:19px">${g[0]}</h2>${g[1].map(srow).join('')}</section>`).join('') : `<p>Nothing in Settings matches "${esc(q)}".</p>`;
function srow(r) {
  const [n, d, c, more] = r, [k, v, o] = c, id = 's-' + n.toLowerCase().replace(/[^a-z0-9]+/g, '-'), key = esc(n), x = S.set[n];
  const W = { T: () => sw(x, 'set:' + key, n), G: () => seg(o, x, 'opt:' + key), D: () => `<select class="inp" id="${id}" data-set="${key}" aria-label="${key}">${o.map(y => `<option ${y === x ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select>`, B: () => btn(v, o), I: () => `<input class="inp" style="width:220px" id="${id}" data-set="${key}" aria-label="${key}" value="${esc(x ?? v)}">`, A: () => `<textarea class="inp" id="${id}" data-set="${key}" aria-label="${key}">${esc(x ?? v)}</textarea>`, C: () => CU[v]() };
  if (k === 'C' && v === 'usage') return CU.usage();
  const wide = k === 'A' || k === 'C' || (k === 'G' && o.length > 3);
  return `<div class="sr ${wide ? 'wide' : ''} ${k === 'T' ? 'tg' : ''}"><div><div class="n">${key}</div>${d ? `<p>${esc(d)}</p>` : ''}${more ? `<details><summary>More about this</summary><p>${esc(more)}</p></details>` : ''}</div>${W[k]()}</div>`;
}
const CU = {
  mem: () => `<div>${S.mem.map((m, i) => `<div class="row" style="min-height:40px"><span class="grow">${esc(m)}</span>${ib('trash', 'Forget: ' + esc(m), 'forget:' + i)}</div>`).join('')}<form id="memf" class="row" style="margin-top:6px"><input class="inp" id="memin" placeholder="Add something to remember" aria-label="Add something to remember"><button class="btn">Add</button></form></div>`,
  rules: () => `<div style="display:grid;gap:14px;margin-top:6px">${Object.entries(S.rules).map(([k, l]) => `<div><b class="${{ Never: 'del', Allow: 'add' }[k] || ''}" ${k === 'Ask' ? 'style="color:var(--ca)"' : ''}>${k}</b>${l.map((r, i) => `<div class="row" style="min-height:38px"><code class="grow">${esc(r)}</code>${ib('x', 'Remove ' + esc(r), `rmrule:${k}:${i}`)}</div>`).join('') || '<p class="dim">No rules.</p>'}</div>`).join('')}<form id="rulef" class="bar"><select class="inp" id="rulek" aria-label="What happens">${Object.keys(S.rules).map(k => `<option>${k}</option>`).join('')}</select><input class="inp mono" id="rulein" style="flex:1 1 180px" placeholder="npm run build*" aria-label="Command or path"><button class="btn p">Add rule</button></form></div>`,
  usage: () => { const d = [['Mon', 38], ['Tue', 61], ['Wed', 22], ['Thu', 84], ['Fri', 57], ['Sat', 12], ['Sun', 30]]; return `<div style="padding:16px 0"><div class="tot"><div><b>304k</b>tokens</div><div><b>126</b>messages</div><div><b>$0.00</b>cost reported</div></div><div class="bars">${d.map(x => `<div><span>${x[1]}k</span><i style="height:${x[1]}%"></i>${x[0]}</div>`).join('')}</div></div>`; }
};
const setup = () => `<div class="gate"><div><svg viewBox="6 2 36 43" width="64" height="76" style="color:var(--vi)" aria-hidden="true"><use href="#bunny"/></svg><h1 style="font-size:34px;margin-top:12px">Hello, I'm Bunny</h1><p style="margin:8px 0 14px">I run on your PC. I chat, and I can work on your files. I ask before I change anything.</p>
<div class="stp"><span class="no">1</span><div><h2>Pick a model</h2><p class="dim">Free on this PC, or your own key.</p><div class="bar">${btn('Use a model on this PC', 'toast:The download starts here, with its size shown first.', 'p')}${btn('Add a key', 'keydlg')}</div></div></div>
<div class="stp"><span class="no">2</span><div><h2>Choose a folder, if you like</h2><p class="dim">Only needed for work on files.</p><div class="bar">${btn('Choose a folder', 'pop:folder')}</div></div></div>
<div class="stp" style="border:0"><span class="no">3</span><div><h2>Say hello</h2><div class="bar">${btn('Start chatting', 'new', 'p')}</div></div></div></div></div>`;
const signin = () => `<div class="gate"><form id="sign" style="width:min(340px,100%);display:grid;gap:14px"><svg viewBox="6 2 36 43" width="56" height="66" style="color:var(--vi)" aria-hidden="true"><use href="#bunny"/></svg><h1 style="font-size:28px">Open Bunny on this device</h1><p>Type the passcode that was set on the computer.</p><input class="inp" id="pass" type="password" aria-label="Passcode" placeholder="Passcode" autocomplete="off"><button class="btn p" style="min-height:46px">Sign in</button><p class="dim sm">This is a preview. Any passcode opens it.</p></form></div>`;

/* ---------- drawing ---------- */
function render(focusMain) {
  const act = document.activeElement?.id, th = $('#thread')?.scrollTop, pg = $('.page')?.scrollTop, same = render.r === S.r, ch = $('#chats')?.scrollTop;
  const [r, sub] = S.r.split('/'), inChat = r === 'chat', gate = r === 'setup' ? setup() : r === 'signin' ? signin() : '';
  const wb = inChat && S.wb;
  view.innerHTML = gate || `<div class="shell ${wb ? 'wb' : ''} ${S.side ? '' : 'noside'} ${wb && S.full ? 'full' : ''} ${S.drawer ? 'drawer' : ''} ${inChat ? '' : 'has-pb'}">${side()}<main>${inChat ? chatView() : (PG[r] || home)(sub)}</main>${wb ? bench() : ''}</div>${inChat ? '' : `<nav class="pbar" aria-label="Places">${[['go:chats', 'chat', 'Chats', 'chats'], ['new', 'plus', 'New', 'home'], ['go:artifacts', 'shapes', 'Artifacts', 'artifacts'], ['drawer', 'list', 'More', '-']].map(x => `<button data-a="${x[0]}" ${r === x[3] ? 'aria-current="page"' : ''}>${ic(x[1])}${x[2]}</button>`).join('')}</nav>`}`;
  const t = $('#thread'); if (t) t.scrollTop = same && th != null && !S.bottom ? th : t.scrollHeight; S.bottom = false;
  if (same && $('.page')) $('.page').scrollTop = pg || 0; if ($('#chats')) $('#chats').scrollTop = ch || 0;
  if (act && same) { const e = document.getElementById(act); if (e && e !== document.activeElement && view.contains(e)) { e.focus(); try { e.setSelectionRange(e.value.length, e.value.length); } catch { /* not a text field */ } } }
  if (focusMain) ($('.page') || $('#msg'))?.focus({ preventScroll: true });
  const cn = $('.set nav [aria-current]'); if (cn) cn.parentNode.scrollLeft = cn.offsetLeft - 60;
  render.r = S.r; look();
}
function look() {
  const v = S.set, st = app.style, sz = { Small: 15, Medium: 16, Large: 18, 'Extra large': 20 }, w = { Narrow: 640, Medium: 740, Wide: 940, Full: 4000 };
  st.setProperty('--fs', sz[v['Text size']] + 'px'); st.setProperty('--tw', w[v['Chat width']] + 'px');
  st.setProperty('--b', `"${v['Interface font']}","Segoe UI",sans-serif`); st.fontFamily = 'var(--b)';
  st.setProperty('--rf', v['Reply font'] === 'Same as interface' ? 'inherit' : `"${v['Reply font']}",sans-serif`);
  document.documentElement.style.colorScheme = v.Theme === 'System' ? '' : v.Theme.toLowerCase();
  app.classList.toggle('calm', calm()); document.body.classList.toggle('phone', S.phone);
  $('#theme').textContent = isDark() ? 'Light' : 'Dark'; $('#dev').setAttribute('aria-pressed', S.phone);
}
const isDark = () => S.set.Theme === 'Dark' || (S.set.Theme === 'System' && (document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches));
const SLUG = { settings: 'set' };
function go(r, keep) {
  closeAll(); S.r = r; S.drawer = false; S.draft = ''; S.att = []; if (!keep) { S.q = ''; S.chatq = ''; S.hidden = false; }
  if (r.startsWith('chat/') && !['review', 'sync', 'publish'].includes(r.slice(5))) { if (S.tab !== 'Artifacts') S.tab = 'Overview'; }
  const [a, b] = r.split('/'); try { history.replaceState(null, '', '#' + (SLUG[a] || a) + (b ? '-' + b : '')); } catch { /* the frame may refuse */ }
  render(true); syncSel();
}
const fromHash = () => { const h = location.hash.slice(1); if (!h) return 'home'; const i = h.indexOf('-'), a = i < 0 ? h : h.slice(0, i), b = i < 0 ? '' : h.slice(i + 1), r = a === 'set' ? 'settings' : a; return PG[r] || ['chat', 'setup', 'signin'].includes(r) ? r + (b ? '/' + b : '') : 'home'; };

/* ---------- menus and dialogs ---------- */
let opener = null;
function closeAll() { layer.innerHTML = ''; view.inert = false; if (opener?.isConnected) opener.focus({ preventScroll: true }); opener = null; }
const mi = (i, l, a, o = {}) => `<button class="mi2 ${o.red ? 'red' : ''} ${o.on ? 'on' : ''}" role="menuitem" data-a="${a}">${i ? ic(i) : ''}<span class="grow">${esc(l)}${o.s ? `<small>${esc(o.s)}</small>` : ''}</span>${o.on ? ic('check', 's') : ''}${o.k ? `<kbd>${o.k}</kbd>` : ''}</button>`;
const hr = '<div class="hr"></div>';
const POP = {
  me: () => [270, mi('gear', 'Settings', 'go:settings/you', { k: 'Ctrl+,' }) + mi('chart', 'Usage', 'go:settings/usage') + mi('search', 'Search everything', 'palette', { k: 'Ctrl+K' }) + mi('list', 'Keyboard shortcuts', 'keys', { k: 'Ctrl+/' }) + hr + mi('box', 'Archived chats', 'archived') + mi('load', 'Import a chat', 'import') + hr + mi('redo', 'Check for updates', 'toast:Version 0.1.24 is ready to install.') + mi('power', 'Quit Bunny', 'toast:Bunny would close now.')],
  row: id => { const c = chat(id) || cur(); return [240, mi('edit', 'Rename', 'rename:' + id) + mi('pin', c?.pin ? 'Unpin' : 'Pin to the top', 'pin:' + id) + mi('folder', 'Move to a project', 'toast:Choose a project here.') + mi('out', 'Open in its own window', 'toast:The chat opens in its own window.') + mi('load', 'Export', 'export') + hr + mi('box', 'Archive', 'archive:' + id) + mi('trash', 'Delete', 'del:' + id, { red: 1 })]; },
  add: () => [280, mi('file', 'Files or pictures', 'addatt:holiday-photo.jpg') + mi('search', 'Find a file on this PC', 'addatt:Budget 2026.xlsx') + mi('image', 'Take a screenshot', 'addatt:Screenshot.png') + hr + mi('plug', 'Connectors and skills', 'go:tools') + mi('bolt', 'Commands', 'fill:/')],
  folder: () => [310, `<div class="gl">Where Bunny may work</div>` + mi('x', 'No folder', 'folder:', { on: !(cur()?.folder ?? S.folder), s: 'Just talk. No files.' }) + ['notes-app', 'Invoices'].map(f => mi('folder', f, 'folder:' + f, { on: (cur()?.folder ?? S.folder) === f, s: f === 'notes-app' ? 'Trusted, on branch main' : 'Asks each time' })).join('') + hr + mi('plus', 'Choose another folder', 'toast:The folder picker opens here.')],
  mode: () => [360, `<div class="gl">How careful Bunny is</div>` + MODES.map(m => mi('', m[0], 'mode:' + m[0], { on: S.mode === m[0], s: m[1] })).join('')],
  model: () => [380, `<div style="padding:4px 4px 6px"><input class="inp" id="mq" placeholder="Search models" aria-label="Search models"></div><div id="ml">${mlist('')}</div>${hr}<div class="gl">Effort</div><div style="padding:4px 8px 8px">${seg(['Low', 'Medium', 'High', 'Max'], S.effort, 'effort')}</div>` + mi('chip', 'Manage models', 'go:models')],
  web: () => [240, mi('out', 'Open in your browser', 'toast:Opens in your usual browser.') + mi('copy', 'Copy address', 'toast:Copied.') + mi('file', 'Open an HTML file', 'toast:The file picker opens here.') + hr + mi('trash', 'Clear this tab\'s history', 'toast:Cleared.')],
  art: () => [240, mi('wide', 'Full screen', 'toast:Fills the whole screen.') + mi('out', 'Open in your browser', 'toast:Opens in your usual browser.') + mi('load', 'Save or print', 'toast:Choose where to save it.') + mi('star', 'Add to favourites', 'toast:Added to favourites.') + mi('edit', 'Rename', 'toast:Rename opens here.') + hr + mi('trash', 'Delete', 'delart', { red: 1 })],
  addtool: () => [320, mi('plug', 'Connector', 'install:your connector', { s: 'A service or program' }) + mi('book', 'Skill', 'install:your skill', { s: 'Write or paste instructions' }) + mi('globe', 'From a link', 'install:the link', { s: 'GitHub, a package name or a file address' }) + mi('file', 'From a file', 'toast:The file picker opens here.', { s: 'A .json bundle' })],
  prov: () => [230, mi('redo', 'Test the connection', 'toast:It answers. Everything works.') + mi('key', 'Change key', 'keydlg') + mi('list', 'Show its models', 'toast:The list of models opens here.') + hr + mi('trash', 'Disconnect', 'discon', { red: 1 })]
};
const mlist = q => { const m = MODELS.filter(x => (x[0] + x[1]).toLowerCase().includes(q.toLowerCase())); return m.map(x => mi('', x[0], 'model:' + x[0], { on: S.model === x[0], s: x[1] === 'auto' ? x[2] : x[1] + '. ' + x[2] })).join('') || '<p class="dim" style="padding:10px">No model by that name.</p>'; };
function pop(name, arg, el) {
  const was = layer.dataset.p === name + arg && layer.firstChild; closeAll(); if (was) return; opener = el; layer.dataset.p = name + arg;
  const [w, h] = POP[name](arg); layer.innerHTML = `<div class="pop" role="menu" style="--w:${w}px">${h}</div>`;
  const p = layer.firstChild, a = app.getBoundingClientRect(), b = (el || app).getBoundingClientRect(), ph = p.offsetHeight, pw = p.offsetWidth;
  p.style.left = Math.max(8, Math.min(b.left - a.left, a.width - pw - 8)) + 'px';
  const below = b.bottom - a.top + 6; p.style.top = (below + ph < a.height - 8 ? below : Math.max(8, b.top - a.top - ph - 6)) + 'px';
  (p.querySelector('.on') || p.querySelector('button,input'))?.focus({ preventScroll: true });
}
function dlg(h, w = 480, cls = '') { const o = opener || document.activeElement; closeAll(); opener = o; layer.dataset.p = ''; view.inert = true; layer.innerHTML = `<div class="scrim ${cls.includes('pal') ? 'up' : ''}"><div class="dlg ${cls}" role="dialog" aria-modal="true" style="--w:${w}px">${h}</div></div>`; const d = $('.dlg', layer); (d.querySelector('input,textarea,.p') || d.querySelector('button'))?.focus(); }
const foot = (yes, a, c = 'p') => `<div class="bar" style="justify-content:end">${btn('Cancel', 'close', 'q')}${btn(yes, a, c)}</div>`;
const fld = (l, id, ph = '', v = '') => `<label>${l}<input class="inp" id="${id}" placeholder="${esc(ph)}" value="${esc(v)}"></label>`;
let tt;
function toast(m, undo) { $('.toast', app)?.remove(); clearTimeout(tt); const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.style.zIndex = 30; t.textContent = m; if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { undo(); t.remove(); render(); }; t.append(b); } app.append(t); tt = setTimeout(() => t.remove(), 4200); }
function palList(q) {
  const all = [...CHATS.filter(c => !c.gone).map(c => ['chat', c.t, 'go:chat/' + c.id, 'Chat']), ...NAV.map(n => [n[1], n[2], 'go:' + n[0], 'Place']), ['plus', 'New chat', 'new', 'Ctrl+N'], ['hide', 'New private chat', 'private', 'Action'], ['load', 'Import a chat', 'import', 'Action'], ['box', 'Archived chats', 'archived', 'Action'], ['bolt', 'Quick ask bar', 'quick', 'Ctrl+Alt+Space'], ...SET.map(s => [s[2], s[1], 'go:settings/' + s[0], 'Settings']), ...(q ? SET.flatMap(s => s[3].flatMap(g => g[1]).filter(r => r[0]).map(r => ['gear', r[0], 'go:settings/' + s[0], 'Settings, ' + s[1]])) : [])];
  const m = all.filter(x => x[1].toLowerCase().includes(q.toLowerCase())).slice(0, 14);
  return m.map((x, i) => mi(x[0], x[1], x[2], { k: esc(x[3]), on: false }).replace('mi2 ', i ? 'mi2 ' : 'mi2 on ')).join('') || '<p class="dim" style="padding:12px">Nothing found. Try a chat name or a setting.</p>';
}
const palette = () => dlg(`<input class="inp" id="pq" placeholder="Search chats, places and settings" aria-label="Search everything"><div id="pl">${palList('')}</div>`, 600, 'pal');

/* ---------- a sent message ---------- */
let run;
function send(text) {
  text = text.trim(); if (!text) { $('#msg')?.focus(); return; }
  if (text === '/new') return go('home'); if (text === '/help') return A_.keys(); if (text === '/export') { S.draft = ''; render(); return toast('Saved as a Markdown file.'); } if (text === '/compact') { S.draft = ''; render(); return toast('Older messages are summarised to free space.'); }
  clearTimeout(run); let c = cur();
  if (!c || c.helper) { c = { id: 'n' + Date.now().toString(36), t: text.slice(0, 48), st: 'work', day: 't', folder: S.folder, b: [], hidden: S.hidden }; CHATS.unshift(c); S.r = 'chat/' + c.id; }
  const att = S.att.length ? '\n[' + S.att.join(', ') + ']' : ''; c.b = c.b.filter(b => b.k !== 'next' && b.k !== 'live'); c.b.push({ k: 'u', t: text + att }); S.draft = ''; S.att = [];
  const words = ['Nose-twitching', 'Burrowing into your message', 'Bunnifying the answer', 'Checking the result'], p = ['Understand the question', 'Look things up', 'Write the answer', 'Check it'];
  const live = { k: 'live', n: 1, of: 4, w: words[0], p, s: '1s', th: '' }; c.b.push(live); c.st = 'work'; S.bottom = true; render();
  const tick = () => { if (live.n < 4) { live.n++; live.w = words[live.n - 1]; live.s = live.n + 's'; S.bottom = S.r === 'chat/' + c.id; render(); run = setTimeout(tick, 1000); } else { c.b.splice(c.b.indexOf(live), 1); c.b.push({ k: 'steps', s: [['search', 'Looked things up', 'Sample step in this preview']] }, { k: 'a', h: '<p>This is where the answer appears. This preview isn\'t connected to a model, so the reply is a sample.</p>', m: S.model === 'Best pick' ? 'Nemotron 3 Nano Omni' : S.model }); c.st = 'ok'; S.bottom = S.r === 'chat/' + c.id; render(); } };
  run = setTimeout(tick, 1000);
}

/* ---------- actions ---------- */
const swap = (a, i, n) => { const o = a[i][n]; a[i][n] = Array.isArray(a[i]) ? !o : !o; };
const A_ = {
  go: r => go(r), new: () => go('home'), private: () => { go('home'); S.hidden = true; render(); $('#msg')?.focus(); }, newin: f => { go('home'); S.folder = f; render(); },
  side: () => { S.side = !S.side; render(); }, drawer: () => { S.drawer = !S.drawer; render(); }, noupd: () => { S.upd = false; render(); },
  bench: () => { S.wb = !S.wb; S.full = false; render(); }, wb: t => { S.wb = true; S.tab = t; render(); }, tab: t => { S.tab = t; render(); $(`[data-a="tab:${t}"]`)?.focus(); }, full: () => { S.full = !S.full; render(); },
  diff: f => { S.diff = f; A_.wb('Changes'); }, file: f => { S.file = f; render(); }, art: id => { S.art = id; S.artv = 'Preview'; if (cur()) A_.wb('Artifacts'); }, artp: id => { S.artv = 'Preview'; go('artifact/' + id); }, noart: () => { S.art = null; render(); }, artv: v => { S.artv = v; render(); }, todo: i => { S.todo[i][1] ^= 1; render(); },
  pop: (n, a = '', el) => pop(n, a, el), palette, close: closeAll, toast: m => { closeAll(); toast(m); },
  send: () => send($('#msg').value), say: t => send(t), stop: () => { clearTimeout(run); const c = cur(); c.b = c.b.filter(b => b.k !== 'live'); c.b.push({ k: 'note', i: 'stop', t: 'Stopped. Write a message to carry on.' }); c.st = ''; render(); }, again: () => send('Try that again, please.'),
  fill: t => { closeAll(); S.draft = t; render(); const m = $('#msg'); m?.focus(); if (t === '/') slash(m); },
  addatt: f => { closeAll(); S.att.push(f); render(); }, unatt: i => { S.att.splice(i, 1); render(); },
  folder: f => { closeAll(); const c = cur(); if (c) c.folder = f; else S.folder = f; render(); }, mode: m => { closeAll(); S.mode = m; render(); }, model: m => { closeAll(); S.model = m; render(); }, effort: e => { S.effort = e; layer.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', b.textContent === e)); },
  answer: v => { const c = cur(), i = c.b.findIndex(b => b.k === 'ask'), b = c.b[i]; c.why = ''; c.b.splice(i, 1); if (v === 'no') { c.b.push({ k: 'note', i: 'x', t: 'You said no to git push origin main. Nothing was sent.' }); c.st = ''; } else { c.b.push({ k: 'steps', s: [['term', 'Ran git push origin main', 'main -> main']] }, { k: 'a', h: `<p>${b.allow}</p>` }); c.st = 'ok'; } S.bottom = true; render(); },
  trust: v => { const c = cur(); c.b = c.b.map(b => b.k === 'trust' ? { k: 'note', i: 'folder', t: v === 'yes' ? 'You trusted this folder.' : 'Bunny asks each time in this folder.' } : b); render(); }, retry: () => send('Try again from file 12.'),
  undo: () => dlg(`<h2>Undo these changes?</h2><p>2 files go back to how they were before this reply: <code>src/sync.js</code> and <code>test/sync.test.js</code>.</p>${foot('Undo changes', 'undone')}`), undone: () => { closeAll(); toast('2 files put back.'); }, commit: () => dlg(`<h2>Commit 2 files</h2>${fld('Message', 'cm', '', 'Wait for the save in sync()')}${foot('Commit', 'toast:Committed to main.')}`),
  rewind: () => dlg(`<h2>Go back to before this reply?</h2><p>The messages after this point are removed from the chat. You can also put the files back.</p>${foot('Go back', 'toast:Went back. The files were put back too.')}`),
  sched: v => { S.sched = v; render(); }, tool: v => { S.tool = v; render(); }, yours: v => { S.yours = v; render(); }, schedt: i => { SCHED[i].on = !SCHED[i].on; render(); }, hookt: i => { swap(HOOKS, i, 2); render(); }, toolt: i => { const t = TOOLS[S.tool][i]; t[2] = !t[2]; if (t[2] && t[3] === 'Off') t[3] = 'On'; render(); },
  more: () => { S.more = true; render(); $('#more')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' }); },
  set: n => { S.set[n] = !S.set[n]; render(); }, opt: (n, v) => { S.set[n] = v; render(); }, forget: i => { const [m] = S.mem.splice(i, 1); render(); toast('Forgotten.', () => S.mem.splice(i, 0, m)); }, rmrule: (k, i) => { const [r] = S.rules[k].splice(i, 1); render(); toast('Rule removed.', () => S.rules[k].splice(i, 0, r)); },
  pin: id => { closeAll(); const c = chat(id); if (c) c.pin = !c.pin; render(); }, archive: id => { closeAll(); const c = chat(id); if (!c) return; c.gone = 'a'; if (S.r === 'chat/' + id) go('home'); render(); toast('Archived.', () => { c.gone = ''; }); },
  del: id => { const c = chat(id); if (c) dlg(`<h2>Delete "${esc(c.t)}"?</h2><p>The chat is gone for good. Files it made stay where they are.</p>${foot('Delete chat', 'delyes:' + id, 'd')}`); }, delyes: id => { closeAll(); chat(id).gone = 'd'; if (S.r === 'chat/' + id) go('home'); render(); toast('Deleted.'); },
  rename: id => { const c = chat(id); if (c) { dlg(`<form id="renf" data-id="${id}" style="display:grid;gap:14px"><h2>Rename chat</h2>${fld('Name', 'rn', '', c.t)}<div class="bar" style="justify-content:end">${btn('Cancel', 'close', 'q').replace('<button', '<button type="button"')}<button class="btn p">Rename</button></div></form>`); $('#rn').select(); } },
  export: () => dlg(`<h2>Export this chat</h2><div class="bar">${['Markdown', 'JSON', 'PDF'].map(x => btn(x, `toast:Saved as ${x}.`)).join('')}</div>`),
  archived: () => { const l = CHATS.filter(c => c.gone === 'a'); dlg(`<h2>Archived chats</h2>${l.map(c => `<div class="row"><span class="grow">${esc(c.t)}</span>${btn('Bring back', 'unarch:' + c.id)}</div>`).join('') || '<p>Nothing archived. Archive a chat from its ⋯ menu to keep the list short.</p>'}<div class="bar" style="justify-content:end">${btn('Close', 'close')}</div>`); }, unarch: id => { chat(id).gone = ''; closeAll(); render(); toast('Back in your list.'); },
  import: () => dlg(`<h2>Import a chat</h2><p>Paste a transcript, or choose a file exported from another tool.</p><textarea class="inp" id="imp" rows="5" aria-label="Transcript" placeholder="Paste here"></textarea><div class="bar">${btn('Choose a file', 'toast:The file picker opens here.')}<span class="grow"></span>${btn('Cancel', 'close', 'q')}${btn('Import', 'toast:Imported. It is at the top of your list.', 'p')}</div>`),
  keys: () => dlg(`<h2>Keyboard shortcuts</h2><dl>${KEYS.map(k => `<dt style="color:inherit">${k[0]}</dt><dd><kbd>${k[1]}</kbd></dd>`).join('')}</dl><div class="bar" style="justify-content:end">${btn('Close', 'close')}</div>`),
  dlg: n => ({ project: () => dlg(`<h2>New project</h2>${fld('Name', 'pn', 'Garden shop')}${`<label>Folder, if it has one<button class="btn" data-a="toast:The folder picker opens here.">Choose a folder</button></label>`}${foot('Create project', 'mkproj')}`), sched: () => dlg(`<h2>New schedule</h2>${fld('Name', 'sn', 'Morning plan')}<label>What should Bunny do?<textarea class="inp" id="sp" placeholder="Make a short plan for today from my notes."></textarea></label><label>When<select class="inp" id="sw">${['Every day at 8:00 AM', 'Weekdays at 9:00 AM', 'Every hour', 'Mondays at 9:00 AM'].map(x => `<option>${x}</option>`).join('')}</select></label>${foot('Create schedule', 'mksched')}`), hook: () => dlg(`<h2>New rule</h2><label>When<select class="inp" id="hw">${['When a message is sent', 'When a chat is created', 'When a reply finishes'].map(x => `<option>${x}</option>`).join('')}</select></label>${fld('Run this command', 'hc', 'npm run lint')}<p class="dim">New rules start switched off.</p>${foot('Create rule', 'mkhook')}`) }[n])(),
  mkproj: () => { const n = $('#pn').value.trim(); if (!n) return $('#pn').focus(); PROJECTS.push(['p' + PROJECTS.length, n, 'No folder', 'No chats', '']); closeAll(); render(); toast('Project created.'); },
  mksched: () => { const n = $('#sn').value.trim(); if (!n) return $('#sn').focus(); SCHED.unshift({ n, w: $('#sw').value, p: $('#sp').value || 'No instructions yet.', on: true, s: '', l: '' }); closeAll(); render(); toast('Schedule created.'); },
  mkhook: () => { const c = $('#hc').value.trim(); if (!c) return $('#hc').focus(); HOOKS.push([$('#hw').value, c, false]); closeAll(); render(); toast('Rule created. It is off.'); },
  install: n => dlg(`<h2>Add ${esc(n)}?</h2><p>Nothing runs while it is added. This card lists everything that comes with it.</p><dl class="box" style="padding:14px"><dt>Comes from</dt><dd>github.com/example/tool</dd><dt>Exact version</dt><dd class="mono">4f1c9ab</dd><dt>Adds</dt><dd>1 connector, 2 skills</dd></dl><div class="bar" style="justify-content:end">${btn('Cancel', 'close', 'q')}${btn('Add, keep off', 'toast:Added. It is off.')}${btn('Add and switch on', 'toast:Added and switched on.', 'p')}</div>`),
  keydlg: () => dlg(`<h2>Connect with a key</h2><p>The key is encrypted for your Windows account and is never shown again.</p><label>API key<input class="inp" id="apikey" type="password" autocomplete="off" placeholder="Not needed in this preview" disabled></label><div class="bar" style="justify-content:end">${btn('Get a key', 'toast:The provider\'s page opens in your browser.', 'q')}${btn('Connect', 'toast:Bunny tests the key, then shows its models.', 'p')}</div>`),
  custom: () => dlg(`<h2>Use another server</h2><p>Any server that speaks the OpenAI API.</p>${fld('Name', 'c1', 'Office server')}${fld('Address', 'c2', 'https://example.com/v1')}${foot('Test and connect', 'toast:Bunny tests the server first.')}`),
  signapps: () => dlg(`<h2>Your own sign-in apps</h2><p>GitHub and Google each need a client ID that you create once with them, for free.</p>${fld('GitHub client ID', 'g1')}${fld('Google client ID', 'g2')}${foot('Save', 'toast:Saved.')}`),
  allowed: () => dlg(`<h2>Allowed models and short names</h2><label>Allowed models, one on each line. Empty means all.<textarea class="inp" id="al1"></textarea></label><label>Short names<textarea class="inp" id="al2" placeholder="fast = qwen3-coder"></textarea></label>${foot('Save', 'toast:Saved.')}`),
  memimp: () => dlg(`<h2>Bring memory from another assistant</h2><p>Copy this question, ask it there, then paste the answer below.</p><div class="note">List everything you remember about me, one short fact on each line.</div>${btn('Copy the question', 'toast:Copied.')}<label>Its answer<textarea class="inp" id="mi1"></textarea></label>${foot('Add to memory', 'toast:Added to memory.')}`),
  clear: () => dlg(`<h2>Delete this data?</h2><p>This can't be undone. Your chats, keys and settings are not touched.</p>${foot('Delete', 'toast:Nothing was deleted: this is a preview.', 'd')}`), discon: () => dlg(`<h2>Disconnect this provider?</h2><p>Its key is removed from this computer. Chats stay.</p>${foot('Disconnect', 'toast:Nothing was removed: this is a preview.', 'd')}`), delart: () => dlg(`<h2>Delete this artifact?</h2><p>The chat that made it stays.</p>${foot('Delete', 'toast:Nothing was deleted: this is a preview.', 'd')}`),
  quick: () => dlg(`<form id="qf" class="row"><svg class="mk" viewBox="6 2 36 43" width="26" height="31" style="color:var(--vi)" aria-hidden="true"><use href="#bunny"/></svg><input class="inp" id="qi" style="border:0;font-size:18px;outline:0;flex:1" placeholder="Ask anything" aria-label="Quick ask"><button class="send" aria-label="Ask">${ic('up')}</button></form><div id="qa" hidden style="padding:6px 8px 8px"><p>A short answer appears here, over whatever app you are in. This one is a sample.</p><div class="bar" style="margin-top:10px">${btn('Open in Bunny', 'new', 'p')}${btn('Copy', 'toast:Copied.')}</div></div>`, 620, 'pal'),
  compare: i => { const t = TODAY[i ||= TODAY.findIndex(t => t[2] === $('#jump').value) < 0 ? 0 : TODAY.findIndex(t => t[2] === $('#jump').value)]; dlg(`<div class="row"><h2 class="grow">Today: ${t[0]}</h2>${ib('x', 'Close', 'close')}</div><div class="bar">${TODAY.map((x, j) => `<button class="btn" data-a="compare:${j}" aria-pressed="${j == i}">${x[0]}</button>`).join('')}</div><div class="two"><img src="${t[1]}" alt="Today's screen: ${t[0]}"><div style="display:grid;gap:14px;align-content:start"><h2 style="font-size:18px">What moves</h2><ul>${t[4].map(x => `<li>${x}</li>`).join('')}</ul><div>${btn('Open the new one', 'go:' + (t[3] === t[2] && chat(t[3]) ? 'chat/' + t[3] : t[3]), 'p')}</div></div></div>`, 1080, 'cmp'); },
  changes: () => dlg(`<div class="row"><h2 class="grow">What changes</h2>${ib('x', 'Close', 'close')}</div>${CHANGES.map(c => `<section><h2 style="font-size:17px;margin-bottom:6px">${c[0]}</h2><ul style="margin:0;padding-inline-start:20px">${c[1].map(x => `<li>${x}</li>`).join('')}</ul></section>`).join('')}`, 640)
};
function slash(m) { const l = SLASH.filter(s => s[0].startsWith(m.value)); if (!m.value.startsWith('/') || !l.length) { if (layer.dataset.p === 'slash') layer.innerHTML = ''; return; } const a = app.getBoundingClientRect(), b = m.closest('.comp').getBoundingClientRect(); layer.dataset.p = 'slash'; layer.innerHTML = `<div class="pop" role="listbox" style="--w:360px;left:${b.left - a.left}px;bottom:${a.bottom - b.top + 6}px">${l.map((s, i) => mi('', s[0], 'fill:' + s[0], { s: s[1] }).replace('mi2 ', i ? 'mi2 ' : 'mi2 on ')).join('')}</div>`; }

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b && !b.disabled) { const [a, ...r] = b.dataset.a.split(':'); if (a === 'toast') return A_.toast(b.dataset.a.slice(6)); if (a === 'pop') { const el = b; return pop(r[0], r[1] || '', el); } if (['fill', 'say', 'go', 'folder'].includes(a)) return A_[a](r.join(':')); return A_[a]?.(...r); }
  if (e.target.classList.contains('scrim')) return closeAll();
  if (layer.firstChild && !e.target.closest('.pop,.dlg') && !e.target.closest('#msg')) closeAll();
  if (S.drawer && !e.target.closest('.side')) { S.drawer = false; render(); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'msg') { S.draft = t.value; slash(t); }
  if (t.id === 'mq') $('#ml').innerHTML = mlist(t.value);
  if (t.id === 'pq') $('#pl').innerHTML = palList(t.value);
  if (t.id === 'chatq') { S.chatq = t.value; $('#chats2').innerHTML = chatList(); }
  if (t.id === 'setq') { S.q = t.value; render(); }
  if (t.dataset.set && t.tagName !== 'SELECT') S.set[t.dataset.set] = t.value;
});
document.addEventListener('change', e => { const t = e.target; if (t.tagName === 'SELECT' && t.dataset.set) { S.set[t.dataset.set] = t.value; render(); } if (t.id === 'jump') jump(t.value); });
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target.id, v = i => $(i).value.trim();
  if (f === 'todo' && v('#todoin')) { S.todo.push([v('#todoin'), 0]); render(); $('#todoin').value = ''; }
  if (f === 'tform' && v('#tin')) { const c = v('#tin'); S.term.push([c, c === 'npm test' ? '12 passed, 0 failed (1.8 s)' : 'This preview has no real terminal. Try npm test.']); render(); $('#tin').focus(); }
  if (f === 'memf' && v('#memin')) { S.mem.push(v('#memin')); render(); $('#memin').value = ''; }
  if (f === 'rulef' && v('#rulein')) { S.rules[$('#rulek').value].push(v('#rulein')); render(); $('#rulein').value = ''; }
  if (f === 'renf' && v('#rn')) { chat(e.target.dataset.id).t = v('#rn'); closeAll(); render(); }
  if (f === 'sign') { S.phone = innerWidth > 800 || S.phone; go('chats'); }
  if (f === 'qf' && v('#qi')) $('#qa').hidden = false;
});
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, p = layer.firstChild;
  if (k === 'escape') { if (p) closeAll(); else if (S.drawer) { S.drawer = false; render(); } return; }
  if (mod && !e.altKey) { const h = { k: palette, n: () => go('home'), j: () => cur() && A_.bench(), b: A_.side, ',': () => go('settings/look'), '/': A_.keys }[k]; if (h) { e.preventDefault(); return h(); } }
  const its = p ? [...p.querySelectorAll('.mi2')] : [];
  if (its.length && ['arrowdown', 'arrowup'].includes(k)) { e.preventDefault(); const typing = document.activeElement.matches('#pq,#msg'), i = its.findIndex(x => typing ? x.classList.contains('on') : x === document.activeElement), n = its[(i + (k === 'arrowdown' ? 1 : -1) + its.length) % its.length]; if (typing) { its.forEach(x => x.classList.toggle('on', x === n)); n.scrollIntoView({ block: 'nearest' }); } else n.focus(); return; }
  if (k === 'enter' && !e.shiftKey && !e.isComposing) { if (its.length && e.target.matches('#pq,#msg')) { e.preventDefault(); return p.querySelector('.mi2.on')?.click(); } if (e.target.id === 'msg') { e.preventDefault(); send(e.target.value); } }
  if (k === 'tab' && view.inert && p) { const f = [...p.querySelectorAll('button,input,textarea,select,summary')].filter(x => !x.disabled && x.offsetParent), a = f[0], z = f.at(-1); if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
});

/* ---------- review strip ---------- */
const J = [['Chats', [['home', 'New chat'], ['sync', 'Finished work'], ['publish', 'Bunny asks you'], ['lisbon', 'Bunny is working'], ['invoice', 'Something failed'], ['review', 'Helpers'], ['carrot', 'Artifact in a chat'], ['chats', 'All chats']]], ['Workbench', TABS.map(t => ['wb-' + t, t])], ['Places', [['projects', 'Projects'], ['project-notes-app', 'One project'], ['artifacts', 'Artifacts'], ['artifact-carrot', 'One artifact'], ['schedules', 'Schedules'], ['tools', 'Tools'], ['models', 'Models']]], ['Settings', SET.map(s => ['set-' + s[0], s[1]])], ['Other', [['setup', 'First start'], ['signin', 'Sign in on a phone'], ['x-palette', 'Search everything'], ['x-quick', 'Quick ask bar'], ['x-import', 'Import a chat'], ['x-keys', 'Keyboard shortcuts']]]];
$('#jump').innerHTML = J.map(g => `<optgroup label="${g[0]}">${g[1].map(x => `<option value="${x[0]}">${x[1]}</option>`).join('')}</optgroup>`).join('');
function jump(v) { if (v.startsWith('wb-')) { S.tab = v.slice(3); S.wb = true; S.art = null; go('chat/sync'); } else if (v.startsWith('x-')) A_[v.slice(2)](); else if (chat(v)) go('chat/' + v); else { const i = v.indexOf('-'), a = i < 0 ? v : v.slice(0, i); go((a === 'set' ? 'settings' : a) + (i < 0 ? '' : '/' + v.slice(i + 1))); } $('#jump').value = v; }
function syncSel() { const [a, b] = S.r.split('/'), v = a === 'chat' ? b : (SLUG[a] || a) + (b ? '-' + b : ''); $('#jump').value = v; }
$('#dev').onclick = () => { S.phone = !S.phone; closeAll(); render(); };
$('#theme').onclick = () => { S.set.Theme = isDark() ? 'Light' : 'Dark'; render(); };
addEventListener('hashchange', () => { const r = fromHash(); if (r !== S.r) go(r); });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', look); new MutationObserver(look).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ r: S.r, set: S.set, phone: S.phone, draft: S.draft }));
const boot = d => { if (d?.set) { Object.assign(S.set, d.set); S.phone = !!d.phone; } S.r = d?.r && (!d.r.startsWith('chat/') || chat(d.r.slice(5))) ? d.r : fromHash(); S.draft = d?.draft || ''; S.wb = S.r === 'chat/sync'; render(); syncSel(); };
hot?.ready ? hot.ready(boot) : boot(hot?.data);
}
