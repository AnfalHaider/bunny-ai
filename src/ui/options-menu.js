// TB5 / TB8: the top bar's "Chat options" menu (⋯): Export and Open in its own window. The two old buttons stay in the page, hidden, as the things the items press
// (the phone sheet presses them too), so nothing they do changes. The menu is drawn fixed under the button so a scrolling toolbar cannot clip it.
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

/** @param {{ anchor: HTMLElement, label: string, items: Array<{ id: string, label: string, hint?: string }>, choose: (id: string) => void }} d */
export function openOptionsMenu({ anchor, label, items, choose }) {
  document.getElementById('chat-options-menu')?.remove();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true); anchor.setAttribute('aria-expanded', 'false'); };
  const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); return; }
    const all = [...menu.querySelectorAll('[role="menuitem"]')];
    const at = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); all[(at + 1) % all.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(at - 1 + all.length) % all.length]?.focus(); }
  };
  const menu = el('div', { className: 'menu chat-options-menu', id: 'chat-options-menu', role: 'menu', 'aria-label': label },
    ...items.map((it) => el('button', { className: 'menu-item', role: 'menuitem', type: 'button', 'data-option': it.id, onclick: () => { close(); choose(it.id); } },
      el('span', { className: 'label' }, it.label, it.hint ? el('small', { textContent: it.hint }) : null))));
  const box = anchor.getBoundingClientRect();
  menu.style.position = 'fixed';
  menu.style.top = `${Math.round(box.bottom + 6)}px`;
  menu.style.right = `${Math.max(8, Math.round(window.innerWidth - box.right))}px`;
  menu.style.left = 'auto';
  menu.style.minWidth = '240px';
  document.body.append(menu);
  anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('mousedown', outside, true);
  document.addEventListener('keydown', onKey, true);
  menu.querySelector('[role="menuitem"]')?.focus();
  return { close };
}
