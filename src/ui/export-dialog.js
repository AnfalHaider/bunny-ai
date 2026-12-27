// "Export this chat": one small dialog with the three ways to take a chat out (Markdown, JSON, PDF). What each does is the caller's (`run(format)` returns a sentence on failure).
const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.filter(Boolean));
  return node;
};

export const EXPORT_FORMATS = [['markdown', 'Markdown'], ['json', 'JSON'], ['pdf', 'PDF']];

/** @param {{ run: (format: string) => Promise<string|void>, say?: (k: string) => string }} o */
export function openExportDialog({ run, say = (k) => k }) {
  const backdrop = el('div', { className: 'modal-backdrop export-backdrop' });
  const status = el('p', { className: 'err', role: 'alert' });
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const buttons = EXPORT_FORMATS.map(([format, label]) => el('button', {
    className: 'btn btn-ghost', type: 'button', textContent: label, 'data-format': format,
    onclick: async () => {
      status.textContent = '';
      const failed = await run(format);
      if (failed) status.textContent = failed; else close();
    },
  }));
  const box = el('div', { className: 'modal export-modal', role: 'dialog', 'aria-label': say('export.title') },
    el('div', { className: 'modal-head' }, el('h3', { className: 'modal-title', textContent: say('export.title') })),
    el('div', { className: 'modal-body' }, el('div', { className: 'bar' }, ...buttons), status),
    el('div', { className: 'modal-foot' }, el('button', { className: 'btn btn-ghost', type: 'button', textContent: say('export.close'), onclick: close })));
  backdrop.append(box);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.append(backdrop);
  buttons[0].focus();
  return { close };
}
