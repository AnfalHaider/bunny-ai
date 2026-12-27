// MB21 / A10: once a chat has a folder, the folder chip opens a small menu: the folder (with its branch), Choose another folder and, when the chat can have one,
// Folder settings (the Working folder dialog, with everything in it). Without a folder the chip goes straight to the folder chooser, as before.
const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids) if (k) node.append(k);
  return node;
};

/** @param {{ anchor: HTMLElement, folder: string, note?: string, recent?: Array<{ ref: string, name: string, folder: string }>, settings: boolean, say: Function, choose: (what: string, ref?: string) => void }} d */
export function openFolderMenu({ anchor, folder, note = '', recent = [], settings, say, choose }) {
  document.getElementById('folder-menu')?.remove();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true); anchor.setAttribute('aria-expanded', 'false'); };
  const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); return; }
    const items = [...menu.querySelectorAll('[role^="menuitem"]')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
  };
  const item = (id, label, { hint = '', on = null, ref = '' } = {}) => el('button', { className: 'menu-item', role: on === null ? 'menuitem' : 'menuitemradio', 'aria-checked': on === null ? null : String(on), type: 'button', 'data-folder': id, title: hint && ref ? hint : null, onclick: () => { close(); choose(id, ref); } },
    el('span', { className: 'label', textContent: label }), hint && !ref ? el('small', { className: 'hint', textContent: hint }) : null, on ? el('span', { className: 'check', textContent: '\u2713' }) : null);
  const name = folder ? folder.split(/[\\/]/).filter(Boolean).pop() ?? folder : '';
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const menu = el('div', { className: 'menu up plus-menu folder-menu', id: 'folder-menu', role: 'menu', 'aria-label': say('folderMenu.label') },
    el('div', { className: 'menu-title', textContent: say('folderMenu.title') }),
    item('none', say('folderMenu.none'), { hint: say('folderMenu.noneHint'), on: !folder }),
    folder && !recent.some((r) => same(r.folder, folder)) ? el('div', { className: 'folder-menu-now', title: folder, role: 'note' }, el('span', { className: 'label', textContent: name }), note ? el('small', { className: 'hint', textContent: note }) : null) : null,
    ...recent.map((r) => item('recent', r.name, { hint: r.folder, ref: r.ref, on: Boolean(folder) && same(r.folder, folder) })),
    item('choose', say('folderMenu.choose')),
    settings ? item('settings', say('folderMenu.settings')) : null);
  anchor.setAttribute('aria-expanded', 'true');
  (anchor.closest('.composer') ?? document.body).append(menu);
  document.addEventListener('mousedown', outside, true);
  document.addEventListener('keydown', onKey, true);
  menu.querySelector('[role^="menuitem"]')?.focus();
  return { close };
}
