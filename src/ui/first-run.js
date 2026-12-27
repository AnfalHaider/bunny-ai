// UX-AUDIT 9: the first-run card in the empty chat (drawing: docs/design/review-audit-0119/index.html, "9").
// It says in two sentences what Bunny is, then three steps: pick a model, choose a folder (optional), try a first message.
// It shows only for a person who had no provider connected when Bunny opened; it goes away at the first send or on "Hide this" and does not come back.

/** The example prompts: ONE list, so they can change without a redraw. They are invented placeholders; the owner may choose others. */
export const EXAMPLE_PROMPTS = ['firstRun.prompt1', 'firstRun.prompt2', 'firstRun.prompt3']; // keys: the words are in i18n-agent.js, in every language

const make = (doc, tag, props = {}, ...kids) => {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null) continue; if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v; else el.setAttribute(k, v); }
  el.append(...kids.filter(Boolean));
  return el;
};

/**
 * @param {Document} doc
 * @param {{ say: (key: string, vars?: object) => string, connected: boolean, connectedName?: string, onLocal: () => void, onProvider: () => void, onChange: () => void, onFolder: () => void, onPrompt: (text: string) => void, onHide: () => void }} o
 */
export function buildFirstRun(doc, o) {
  const say = o.say;
  // R8: this card's look stays with it (app.css has the plain card; these rules come after it)
  if (doc.head && !doc.getElementById('first-run-style')) doc.head.append(make(doc, 'link', { id: 'first-run-style', rel: 'stylesheet', href: './first-run.css' }));
  const btn = (text, onClick, primary = false) => { const b = make(doc, 'button', { type: 'button', class: `btn ${primary ? 'btn-primary' : 'btn-ghost fr-alt'}`, text }); b.addEventListener('click', onClick); return b; };
  const step = (n, title, body, opts, { done = false, later = false } = {}) => make(doc, 'li', { class: `fr-step${done ? ' is-done' : ''}${later ? ' is-later' : ''}` },
    make(doc, 'span', { class: 'fr-step-n', 'aria-hidden': 'true', text: done ? '✓' : String(n) }),
    make(doc, 'div', { class: 'fr-text' }, make(doc, 'h3', { class: 'fr-title' }, title), body ? make(doc, 'p', { class: 'fr-body', text: body }) : null, opts ? make(doc, 'div', { class: 'fr-opts' }, ...opts) : null));

  const one = o.connected
    ? step(1, `${say('firstRun.connected')}${o.connectedName ? `: ${o.connectedName}` : ''}`, null, null, { done: true })
    : step(1, say('firstRun.step1.title'), say('firstRun.step1.body'), [btn(say('firstRun.local'), o.onLocal, true), btn(say('firstRun.provider'), o.onProvider)]);
  if (o.connected) { // "Auto picks a model for each message. Change"
    const p = one.querySelector('.fr-text');
    const change = make(doc, 'button', { type: 'button', class: 'fr-link', text: say('firstRun.change') });
    change.addEventListener('click', o.onChange);
    p.append(make(doc, 'p', { class: 'fr-body' }, `${say('firstRun.autoPicks')} `, change));
  }
  // Code mode (design-pass2, finding 15): the folder is not optional there, so the title drops "(optional)" and, once a model is connected, the button is the primary one
  const folder = step(2, say(o.code ? 'firstRun.step2.titleCode' : 'firstRun.step2.title'), say('firstRun.step2.body'), [btn(say('firstRun.step2.button'), o.onFolder, Boolean(o.code && o.connected))], { later: !o.connected });
  const chips = EXAMPLE_PROMPTS.map((key) => { const text = say(key); const b = make(doc, 'button', { type: 'button', class: 'fr-prompt', text }); b.addEventListener('click', () => o.onPrompt(text)); b.disabled = !o.connected; return b; });
  const start = btn(say('firstRun.start'), () => { o.onHide(); doc.getElementById('input')?.focus(); }, true);
  start.disabled = !o.connected;
  const first = step(3, say('firstRun.step3.title'), say('firstRun.step3.body'), chips, { later: !o.connected });
  // the start button has its own line, and says why while it is off
  first.querySelector('.fr-text').append(make(doc, 'div', { class: 'fr-go' }, start, o.connected ? null : make(doc, 'p', { class: 'fr-body', id: 'fr-why-off', text: say('firstRun.startOff') })));
  if (!o.connected) start.setAttribute('aria-describedby', 'fr-why-off');
  const hide = make(doc, 'button', { type: 'button', class: 'btn btn-ghost fr-hide', text: say('firstRun.hide') });
  hide.addEventListener('click', o.onHide);

  return make(doc, 'section', { class: 'first-run', id: 'first-run', 'aria-label': say('firstRun.label') },
    make(doc, 'ol', { class: 'fr-steps' }, one, folder, first),
    make(doc, 'p', { class: 'fr-lead', text: say('firstRun.lead1') }),
    make(doc, 'div', { class: 'fr-skip' }, hide));
}
