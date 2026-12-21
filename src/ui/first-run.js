// UX-AUDIT 9: the first-run card in the empty chat (drawing: docs/design/review-audit-0119/index.html, "9").
// It says in two sentences what Bunny is, then three steps: pick a model, choose a folder (optional), try a first message.
// It shows only for a person who had no provider connected when Bunny opened; it goes away at the first send or on "Hide this" and does not come back.

/** The example prompts: ONE list, so they can change without a redraw. They are invented placeholders; the owner may choose others. */
export const EXAMPLE_PROMPTS = [
  'Explain what this folder is for',
  'Draft a plan for my week',
  'Find what changed since Monday',
];

export const FIRST_RUN_LEAD = 'Bunny is an AI assistant that runs on your PC. It chats, and it can work on your files and folders. It asks before it changes anything, and your chats stay on this PC.';

const make = (doc, tag, props = {}, ...kids) => {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null) continue; if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v; else el.setAttribute(k, v); }
  el.append(...kids.filter(Boolean));
  return el;
};

/**
 * @param {Document} doc
 * @param {{ connected: boolean, connectedName?: string, onLocal: () => void, onProvider: () => void, onChange: () => void, onFolder: () => void, onPrompt: (text: string) => void, onHide: () => void }} o
 */
export function buildFirstRun(doc, o) {
  const btn = (text, onClick, primary = false) => { const b = make(doc, 'button', { type: 'button', class: `btn ${primary ? 'btn-primary' : 'btn-ghost fr-alt'}`, text }); b.addEventListener('click', onClick); return b; };
  const step = (n, title, body, opts, { done = false, later = false } = {}) => make(doc, 'li', { class: `fr-step${done ? ' is-done' : ''}${later ? ' is-later' : ''}` },
    make(doc, 'span', { class: 'fr-n', 'aria-hidden': 'true', text: done ? '✓' : String(n) }),
    make(doc, 'div', { class: 'fr-text' }, make(doc, 'h3', { class: 'fr-title' }, title), body ? make(doc, 'p', { class: 'fr-body', text: body }) : null, opts ? make(doc, 'div', { class: 'fr-opts' }, ...opts) : null));

  const one = o.connected
    ? step(1, `Connected${o.connectedName ? `: ${o.connectedName}` : ''}`, null, null, { done: true })
    : step(1, 'Pick a model', 'Bunny needs a model to answer. Use one on this PC (free, no key), or add a provider with your own key.', [btn('Use a model on this PC', o.onLocal, true), btn('Add a provider', o.onProvider)]);
  if (o.connected) { // "Auto picks a model for each message. Change"
    const p = one.querySelector('.fr-text');
    const change = make(doc, 'button', { type: 'button', class: 'fr-link', text: 'Change' });
    change.addEventListener('click', o.onChange);
    p.append(make(doc, 'p', { class: 'fr-body' }, 'Auto picks a model for each message. ', change));
  }
  const folder = step(2, 'Choose a folder (optional)', 'To have me read or change files, pick a folder. I ask before I change anything.', [btn('Choose a folder', o.onFolder)], { later: !o.connected });
  const chips = EXAMPLE_PROMPTS.map((text) => { const b = make(doc, 'button', { type: 'button', class: 'fr-chip', text }); b.addEventListener('click', () => o.onPrompt(text)); b.disabled = !o.connected; return b; });
  const first = step(3, 'Try a first message', 'Tap one to put it in the box, then edit it or send it.', chips, { later: !o.connected });
  const hide = make(doc, 'button', { type: 'button', class: 'fr-link', text: 'Hide this' });
  hide.addEventListener('click', o.onHide);

  return make(doc, 'section', { class: 'first-run', id: 'first-run', 'aria-label': 'Getting started' },
    make(doc, 'p', { class: 'fr-lead' }, make(doc, 'b', { text: FIRST_RUN_LEAD.split('. ')[0] + '.' }), ` ${FIRST_RUN_LEAD.split('. ').slice(1).join('. ')}`),
    make(doc, 'ol', { class: 'fr-steps' }, one, folder, first),
    make(doc, 'div', { class: 'fr-skip' }, hide));
}
