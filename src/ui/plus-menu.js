// F5: the "+" menu in the message box. In Bunny's own window (the desktop app) it offers three things: Files or pictures, Find a file on this PC, Take a screenshot.
// In a browser tab, on a phone or on a device page the "+" keeps doing what it did (one file chooser): the two new items are not shown there.
// Both new items end as an ordinary chip the person sees and can remove; NOTHING is sent until Send. The page never handles a path: a found file is named by a result ref.

const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
  return node;
};

/** Whether this page may offer the two desktop items: Bunny's own window with the bridge, not a device page. */
export const plusExtras = (desktop, isDevice) => Boolean(!isDevice && desktop?.takeScreenshot && desktop?.attachFound);

/** The one fixed line under a picture chip (Security F5-1): where the picture goes when the message is sent. `where` = { local: boolean, name: string }. */
export function pictureNotice(where, say) {
  if (where?.local) return say('plus.pictureLocal');
  return where?.name ? say('plus.pictureTo', { provider: where.name }) : say('plus.pictureAuto');
}

/**
 * Open the "+" menu above its button. `choose(id)` runs the item ('files' | 'find' | 'shot'). Esc and a click outside close it; the button gets focus back.
 * @returns {{ close: () => void }}
 */
export function openPlusMenu({ anchor, say, choose }) {
  document.getElementById('plus-menu')?.remove();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true); anchor.setAttribute('aria-expanded', 'false'); };
  const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); return; }
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
  };
  const item = (id, label, hint) => el('button', { className: 'menu-item', role: 'menuitem', type: 'button', 'data-plus': id, onclick: () => { close(); choose(id); } },
    el('span', { className: 'label', textContent: label }), hint ? el('small', { className: 'hint', textContent: hint }) : null);
  const menu = el('div', { className: 'menu up plus-menu', id: 'plus-menu', role: 'menu', 'aria-label': say('plus.label') },
    item('files', say('plus.files'), say('plus.filesHint')),
    item('find', say('plus.find'), say('plus.findHint')),
    item('shot', say('plus.shot'), say('plus.shotHint')),
    el('div', { className: 'menu-sep', role: 'separator' }),
    item('tools', say('plus.tools'), say('plus.toolsHint')),
    item('commands', say('plus.commands'), say('plus.commandsHint')));
  anchor.setAttribute('aria-expanded', 'true');
  (anchor.closest('.composer') ?? document.body).append(menu);
  document.addEventListener('mousedown', outside, true);
  document.addEventListener('keydown', onKey, true);
  menu.querySelector('[role="menuitem"]')?.focus();
  return { close };
}

/**
 * "Find a file on this PC": a search box, results (name, folder, date), Attach on each. The search is Bunny's own (nothing goes to a model); what is attached comes back
 * from the desktop bridge as the file's bytes and goes to `onFile({ name, mime, bytes })`.
 * @param {{ desktop: any, say: Function, getJSON: Function, sendJSON: Function, post: (path: string, body: object) => Promise<any>, onFile: (file: object) => Promise<void>|void, where: () => object }} d
 */
export function openFindFile({ desktop, say, getJSON, sendJSON, post, onFile, where }) {
  document.getElementById('find-file-backdrop')?.remove();
  const status = el('p', { className: 'find-status', role: 'status' });
  const list = el('ul', { className: 'find-results' });
  const input = el('input', { className: 'find-input', type: 'search', 'aria-label': say('find.label'), placeholder: say('find.placeholder'), autocomplete: 'off' });
  const body = el('div', { className: 'modal-body' });
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const say1 = (text) => { status.textContent = text; };

  const attach = async (row, btn) => {
    btn.disabled = true;
    say1('');
    try {
      const got = await desktop.attachFound(row.ref);
      if (!got?.ok) { say1(got?.message ?? say('find.attachFailed')); btn.disabled = false; return; }
      await onFile(got.file);
      close();
    } catch { say1(say('find.attachFailed')); btn.disabled = false; }
  };
  const drawResults = (results) => {
    list.replaceChildren(...results.map((r) => {
      const btn = el('button', { className: 'btn btn-ghost', type: 'button', textContent: say('find.attach'), 'aria-label': say('find.attachNamed', { name: r.name }), onclick: () => attach(r, btn) });
      const when = r.modified ? new Date(r.modified).toLocaleDateString() : '';
      return el('li', { className: 'find-row' },
        el('span', { className: 'find-text' }, el('strong', { className: 'find-name', textContent: r.name }), el('span', { className: 'find-folder', textContent: [r.folder, when].filter(Boolean).join(' · ') })), btn);
    }));
  };
  let seq = 0;
  const search = async () => {
    const words = input.value.trim();
    if (!words) { say1(say('find.type')); return; }
    const mine = ++seq;
    list.replaceChildren();
    say1(say('find.searching'));
    let r;
    try { r = await post('/api/pcsearch/find', { words, incognito: Boolean(where()?.incognito) }); } catch { r = { state: 'unavailable' }; }
    if (mine !== seq) return;
    if (r.state === 'off') { drawOff(); return; }
    if (r.state === 'ok') { say1(say('find.count', { n: r.results.length }) + ' ' + say('find.sentWarn', { provider: where()?.local ? say('find.thisPc') : (where()?.name || say('find.theModel')) })); drawResults(r.results); return; }
    say1(r.state === 'nothing' ? say('find.none') : r.state === 'timeout' ? say('find.timeout') : r.state === 'busy' ? say('find.busy') : r.state === 'bad' ? say('find.type') : say('find.unavailable'));
  };
  const drawOff = () => {
    const on = el('button', { className: 'btn btn-primary', type: 'button', textContent: say('find.turnOn'), onclick: async () => {
      on.disabled = true;
      try { await sendJSON('/api/settings', 'PUT', { pcSearchEnabled: true }); say1(''); off.remove(); input.disabled = false; input.focus(); } catch { on.disabled = false; say1(say('find.turnOnFailed')); }
    } });
    const off = el('div', { className: 'find-off' }, el('p', { textContent: say('find.off') }), on);
    input.disabled = true;
    list.replaceChildren();
    say1('');
    body.append(off);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  const go = el('button', { className: 'btn btn-primary', type: 'button', textContent: say('find.search'), onclick: search });
  body.append(el('div', { className: 'find-bar' }, input, go), status, list);
  const card = el('div', { className: 'modal find-modal', role: 'dialog', 'aria-label': say('find.title') },
    el('div', { className: 'modal-head' }, el('h3', { className: 'modal-title', textContent: say('find.title') })),
    body,
    el('div', { className: 'modal-foot' }, el('button', { className: 'btn btn-ghost', type: 'button', textContent: say('find.close'), onclick: close })));
  const backdrop = el('div', { className: 'modal-backdrop', id: 'find-file-backdrop' }, card);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(backdrop);
  input.focus();
  // is the search on? Asked when the window opens, so a person who turned it off sees why before typing
  getJSON('/api/settings').then((s) => { if (s?.pcSearchEnabled === false) drawOff(); }).catch(() => {});
  return { close };
}
