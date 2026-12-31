// UX-AUDIT 1: one styled confirm dialog for every "are you sure?" in the app (it replaces window.confirm and window.prompt, which are the system's grey
// boxes: no dark mode, no app font, buttons called OK and Cancel). The action is named on its button; Cancel is on the left, has the focus and always means "stop".
//
//   const { ok, ticked } = await askConfirm({ title, lines, dim, code, tick, action, danger });
//   const text = await askPath({ title, hint, action });   // a typed value, or null
//
// It works in the main window and in the Settings pages (each page is its own document): it builds its own markup from the shared modal classes,
// and installs the focus trap for the document it is shown in.

import { installFocusTrap } from './focus-trap.js';
import { ux } from './ux-words.js';

const h = (doc, tag, props = {}, ...kids) => {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null) continue; if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v; else el.setAttribute(k, v); }
  el.append(...kids.filter(Boolean));
  return el;
};

let nextId = 0;

function shell(doc, { title, body, buttons, done }) {
  if (!doc.documentElement.dataset.focusTrap) installFocusTrap(doc); // this page has no trap yet (a Settings page): the dialog installs it
  const id = `confirm-${(nextId += 1)}`;
  const card = h(doc, 'div', { class: 'palette modal confirm-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-title` },
    h(doc, 'div', { class: 'modal-head' }, h(doc, 'h3', { class: 'modal-title', id: `${id}-title`, text: title })),
    h(doc, 'div', { class: 'modal-body confirm-body' }, ...body),
    h(doc, 'div', { class: 'modal-foot actions' }, h(doc, 'span', { class: 'spacer' }), ...buttons));
  const backdrop = h(doc, 'div', { class: 'palette-backdrop modal-backdrop confirm-backdrop' }, card);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) done(false); });
  // Esc is Cancel (the trap's own Esc fallback would also click Cancel; this answers first and stops it)
  backdrop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } });
  doc.body.append(backdrop);
  return backdrop;
}

/**
 * @param {object} o
 * @param {string} o.title            the thing named, sentence case
 * @param {string[]} [o.lines]        plain lines of what happens
 * @param {string} [o.dim]            a second, grey line, only when there is something extra to know
 * @param {string} [o.code]           a program or a command, shown in a code block so it can be read and told apart
 * @param {{label: string, dim?: string}} [o.tick]   a tick box (off by default)
 * @param {string} o.action           the name of the button ("Delete chat"), never OK
 * @param {boolean} [o.danger=true]   red when it destroys; the dark primary when it adds or undoes
 * @param {boolean} [o.stack=false]   on a phone the two buttons are full width, one above the other, the safe one on top
 * @param {Document} [o.doc]
 * @returns {Promise<{ ok: boolean, ticked: boolean }>}
 */
export function askConfirm({ title, lines = [], dim = '', code = '', tick = null, action, danger = true, stay = null, stayPrimary = false, stack = false, doc = document }) {
  return new Promise((resolve) => {
    const box = tick ? h(doc, 'input', { type: 'checkbox', class: 'confirm-tick' }) : null;
    const body = [
      ...lines.map((t) => h(doc, 'p', { text: t })),
      code ? h(doc, 'pre', { class: 'confirm-code', text: code }) : null,
      tick ? h(doc, 'label', { class: 'confirm-tick-row' }, box, h(doc, 'span', {}, tick.label, tick.dim ? h(doc, 'span', { class: 'confirm-dim', text: tick.dim }) : null)) : null,
      dim ? h(doc, 'p', { class: 'confirm-dim', text: dim }) : null,
    ];
    const cancel = h(doc, 'button', { type: 'button', class: `btn ${stayPrimary ? 'btn-primary' : stack ? 'btn-outline' : 'btn-ghost'} confirm-cancel`, text: stay ?? ux('confirm.cancel') });
    const go = h(doc, 'button', { type: 'button', class: `btn ${danger ? 'btn-danger confirm-danger' : 'btn-primary'} confirm-go`, text: action });
    const done = (ok) => { const ticked = Boolean(box?.checked); backdrop.remove(); resolve({ ok, ticked: ok && ticked }); };
    cancel.addEventListener('click', () => done(false));
    go.addEventListener('click', () => done(true));
    const backdrop = shell(doc, { title, body: body.filter(Boolean), buttons: [cancel, go], done });
    if (stack) backdrop.querySelector('.confirm-modal').classList.add('stacked');
    cancel.focus(); // the safe answer has the focus
  });
}

/** A typed value (the full path of a folder), or null. */
export function askPath({ title, hint = '', placeholder = '', action = 'Use', label = title, doc = document }) {
  return new Promise((resolve) => {
    const input = h(doc, 'input', { type: 'text', class: 'input confirm-input', 'aria-label': label, placeholder, spellcheck: 'false', autocomplete: 'off' });
    const cancel = h(doc, 'button', { type: 'button', class: 'btn btn-ghost confirm-cancel', text: ux('confirm.cancel') });
    const go = h(doc, 'button', { type: 'button', class: 'btn btn-primary confirm-go', text: action });
    const done = (value) => { backdrop.remove(); resolve(value); };
    cancel.addEventListener('click', () => done(null));
    go.addEventListener('click', () => done(input.value.trim() || null));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    const backdrop = shell(doc, { title, body: [hint ? h(doc, 'p', { class: 'confirm-dim', text: hint }) : null, input].filter(Boolean), buttons: [cancel, go], done: (ok) => done(ok ? input.value.trim() || null : null) });
    input.focus();
  });
}
