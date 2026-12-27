// UX-AUDIT 11: the list of keyboard shortcuts. Opens with Ctrl+/ (⌘+/ on a Mac), from the command palette ("Keyboard shortcuts") and from Settings → About.
// The list is the shortcuts that exist in this app; it is data, so a test can hold it against the keys the page binds.

const mac = (nav = globalThis.navigator) => /Mac/i.test(nav?.platform ?? '');

/** @returns {{ group: string, items: { keys: string, does: string }[] }[]} */
export function shortcutGroups(isMac = mac(), desktop = false) {
  const mod = isMac ? '⌘' : 'Ctrl';
  return [
    { group: 'Anywhere', items: [
      ...(desktop ? [
        { keys: `${mod}+N`, does: 'Start a new chat' },
        { keys: `${mod}+J`, does: 'Open or close the Workbench' },
        { keys: `${mod}+B`, does: 'Show or hide the sidebar' },
      ] : []),
      { keys: `${mod}+K`, does: 'Open the command palette' },
      { keys: `${mod}+,`, does: 'Open or close Settings' },
      { keys: `${mod}+/`, does: 'Show this list' },
      { keys: `${mod}+ + / ${mod}+ − / ${mod}+0`, does: 'Zoom in, zoom out, reset the zoom' },
      { keys: 'Esc', does: 'Close the open dialog, menu or panel' },
      { keys: 'Tab / Shift+Tab', does: 'Move to the next or previous control' },
    ] },
    { group: 'In a chat', items: [
      { keys: 'Enter', does: 'Send the message' },
      { keys: 'Shift+Enter', does: 'New line in the message' },
      { keys: '/', does: 'Open the slash commands, at the start of the message' },
      { keys: '/compact', does: 'Free up space in a long chat' },
      { keys: `${mod}+Enter`, does: 'Save and resend, while editing a message' },
      { keys: 'Esc', does: 'Cancel, while editing a message' },
    ] },
  ];
}

export function openShortcuts(doc = document) {
  if (doc.getElementById('shortcuts-backdrop')) return;
  const make = (tag, props = {}, ...kids) => { const el = doc.createElement(tag); Object.assign(el, props); el.append(...kids); return el; };
  const close = make('button', { type: 'button', className: 'btn btn-primary', textContent: 'Close' });
  close.setAttribute('data-esc', '');
  const body = make('div', { className: 'modal-body shortcuts' });
  for (const g of shortcutGroups(mac(), Boolean(globalThis.window?.bunnyDesktop))) {
    body.append(make('h4', { className: 'shortcuts-group', textContent: g.group }));
    const list = make('dl', { className: 'shortcuts-list' });
    for (const it of g.items) list.append(make('dt', {}, make('kbd', { textContent: it.keys })), make('dd', { textContent: it.does }));
    body.append(list);
  }
  const card = make('div', { className: 'palette modal shortcuts-modal', role: 'dialog' },
    make('div', { className: 'modal-head' }, make('h3', { className: 'modal-title', id: 'shortcuts-title', textContent: 'Keyboard shortcuts' })),
    body,
    make('div', { className: 'modal-foot actions' }, make('span', { className: 'spacer' }), close));
  card.setAttribute('aria-labelledby', 'shortcuts-title');
  const backdrop = make('div', { className: 'palette-backdrop modal-backdrop', id: 'shortcuts-backdrop' }, card);
  const done = () => backdrop.remove();
  close.addEventListener('click', done);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) done(); });
  backdrop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } });
  doc.body.append(backdrop);
  close.focus();
}
