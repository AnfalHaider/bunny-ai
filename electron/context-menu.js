// Right-click menu template, kept free of Electron so it can be unit tested.
// `actions`: { replaceMisspelling(word), addToDictionary(word), copyLink(url) }
const MAX_SUGGESTIONS = 5;

/** The Windows languages that have a spelling dictionary (the same language counts when the region has none), else en-US. */
export function spellLanguages(preferred, available) {
  const found = preferred.map((p) => available.find((a) => a === p) ?? available.find((a) => a === p.split('-')[0])).filter(Boolean);
  return found.length ? [...new Set(found)] : ['en-US'];
}

export function buildContextMenuTemplate(params = {}, actions = {}) {
  const flags = params.editFlags || {};
  const items = [];
  const sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }); };

  if (params.misspelledWord) {
    const word = params.misspelledWord;
    const suggestions = (params.dictionarySuggestions || []).slice(0, MAX_SUGGESTIONS);
    if (suggestions.length) {
      items.push({ label: 'Change to', enabled: false }); // says what the words under it are
      for (const s of suggestions) items.push({ label: s, click: () => actions.replaceMisspelling?.(s) });
    } else {
      items.push({ label: 'No suggestions', enabled: false });
    }
    items.push({ label: 'Add to dictionary', click: () => actions.addToDictionary?.(word) });
  }

  if (params.isEditable) {
    sep();
    items.push(
      { role: 'undo', enabled: !!flags.canUndo },
      { role: 'redo', enabled: !!flags.canRedo },
      { type: 'separator' },
      { role: 'cut', enabled: !!flags.canCut },
      { role: 'copy', enabled: !!flags.canCopy },
      { role: 'paste', enabled: !!flags.canPaste || !!actions.clipboardHasPicture?.() }, // a copied picture alone does not count as something to paste into a text box
      { role: 'selectAll', enabled: !!flags.canSelectAll },
    );
  } else {
    if (params.linkURL) {
      sep();
      items.push({ label: 'Copy link', click: () => actions.copyLink?.(params.linkURL) });
    }
    if (params.selectionText && params.selectionText.trim()) {
      sep();
      items.push({ role: 'copy', enabled: flags.canCopy !== false });
    }
  }
  return items;
}
