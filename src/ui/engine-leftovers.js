// ENGINES-OUT (0.1.19, Design's drawing d21b73e5, approved by the owner as drawn): Settings > Usage and data > "Left over from Claude Code and Codex".
// Claude Code and Codex are gone from Bunny; their downloaded programs and the Claude sign-in may still be on this PC. This group shows only while they are, says exactly what it will delete,
// and deletes nothing until the person presses the button and then confirms. Window only: another device's browser is told to open Bunny on the PC.
import { getJSON, sendJSON } from './api.js';
import { isDevicePage } from './browser-mode.js';

const card = document.getElementById('left-card');
const head = document.getElementById('left-head');
const device = isDevicePage();

const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k !== null && k !== undefined) node.append(k);
  return node;
};
const kb = (n) => `${Math.max(1, Math.round(n / 1000))} KB`;
const mb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

/** The words, from what is on this PC: both programs, one of them, or only the sign-in (Design's table of words; the sizes are the real ones). */
export function wording(found) {
  if (found.small) { // only small files are left (no program, no sign-in): say that, offer no sign-out
    const size = kb(found.bytes);
    return {
      what: 'Claude Code and Codex', small: true,
      title: 'Claude Code and Codex were removed from Bunny',
      text: `Small files left by Claude Code and Codex (${size}) are still on this PC, in Bunny's data folder. Your chats, folders and Anthropic account are not touched.`,
      button: 'Delete these files',
      confirmTitle: 'Delete these files from this PC?',
      confirmText: [`This deletes the small files Claude Code and Codex left in Bunny's data folder (${size}).`, 'Your chats, your folders and your Anthropic account are not touched.'],
    };
  }
  const names = (found.programs ?? []).map((p) => p.name);
  const both = names.length === 2;
  const hasPrograms = names.length > 0;
  const signIn = found.signIn === true;
  const what = both ? 'Claude Code and Codex' : (names[0] ?? 'Claude Code');
  const size = found.programBytes > 0 ? ` (${mb(found.programBytes)})` : '';
  const programs = both ? `Their downloaded programs${size}` : `Its downloaded program${size}`;
  const lead = hasPrograms ? (signIn ? `${programs} and your Claude sign-in are` : `${programs} ${both ? 'are' : 'is'}`) : 'Your Claude sign-in is';
  const deleting = hasPrograms ? `the downloaded ${what} program${both ? 's' : ''}` : 'the Claude Code sign-in';
  const button = hasPrograms ? `Delete ${deleting}${signIn ? ` and ${both ? 'their sign-ins' : 'its sign-in'}` : ''}` : `Delete ${deleting}`;
  const goes = hasPrograms ? `This deletes the programs Bunny downloaded${size}${signIn ? ' and signs you out of Claude Code on this PC. Bunny signs out first, then deletes.' : '.'}` : 'This signs you out of Claude Code on this PC. Bunny signs out first, then deletes the sign-in.';
  return {
    what,
    title: `${what} ${both ? 'were' : 'was'} removed from Bunny`,
    text: `${lead} still on this PC, in Bunny's data folder. Your chats, folders and Anthropic account are not touched.`,
    button,
    confirmTitle: `Delete ${what} from this PC?`,
    confirmText: [goes, 'Your chats, your folders and your Anthropic account are not touched.'],
  };
}

function row(...kids) { return el('div', { className: 'row' }, ...kids); }
function words(title, text) { return el('div', { className: 'meta-col' }, el('div', { className: 'name', textContent: title }), el('div', { className: 'desc', textContent: text })); }

function hideDot() { try { const dot = window.parent?.document?.getElementById('usage-dot'); if (dot) dot.hidden = true; } catch { /* not inside the app's frame */ } }

function hideEverything() {
  head.hidden = true; card.hidden = true; card.replaceChildren();
  try { const dot = window.parent?.document?.getElementById('usage-dot'); if (dot) dot.hidden = true; } catch { /* not inside the app's frame */ }
}

function confirmCard(w) {
  return new Promise((resolve) => {
    const back = el('div', { className: 'modal-backdrop' });
    const cancel = el('button', { type: 'button', className: 'btn btn-ghost', textContent: 'Cancel' });
    const del = el('button', { type: 'button', className: 'btn btn-danger', textContent: 'Delete' });
    const box = el('div', { className: 'modal engine-switch-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': w.confirmTitle },
      el('div', { className: 'modal-head' }, el('h3', { className: 'modal-title', textContent: w.confirmTitle })),
      el('div', { className: 'modal-body' }, ...w.confirmText.map((t) => el('p', { className: 'es-p', textContent: t })), el('p', { className: 'es-p es-note', textContent: "This can't be undone. To use them again you would download them yourself, outside Bunny." })),
      el('div', { className: 'actions' }, cancel, del));
    const close = (answer) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(answer); };
    const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); close(false); } else if (ev.key === 'Enter' && document.activeElement !== del) { ev.preventDefault(); close(false); } };
    cancel.addEventListener('click', () => close(false));
    del.addEventListener('click', () => close(true));
    back.addEventListener('click', (ev) => { if (ev.target === back) close(false); });
    document.addEventListener('keydown', onKey, true);
    back.append(box);
    document.body.append(back);
    cancel.focus(); // Cancel is the default on Enter and Esc
  });
}

function paintIdle(found) {
  const w = wording(found);
  head.hidden = false; card.hidden = false;
  if (device) { card.replaceChildren(row(words(w.title, w.text)), row(el('div', { className: 'desc', role: 'status', textContent: "Only Bunny's window can delete these. Open Bunny on the PC." }))); return; }
  const button = el('button', { type: 'button', className: 'btn', id: 'left-delete', textContent: w.button });
  button.addEventListener('click', async () => { if (await confirmCard(w)) run(found, false); });
  card.replaceChildren(row(words(w.title, w.text)), row(el('div', { className: 'left-acts' }, button)));
}

async function run(found, anyway) {
  const w = wording(found);
  const busy = el('button', { type: 'button', className: 'btn', id: 'left-delete', textContent: 'Deleting…', disabled: true });
  card.replaceChildren(row(words(w.title, found.signIn ? 'Signing out of Claude Code first, then deleting the files…' : 'Deleting the files…')), row(el('div', { className: 'left-acts' }, busy)));
  try {
    await sendJSON('/api/engines/cleanup', 'POST', { confirm: true, ...(anyway ? { anyway: true } : {}) });
    if (found.small) { card.replaceChildren(row(words('Deleted', `Deleted. The small files (${kb(found.bytes)}) were removed from this PC. This section will not show again.`))); hideDot(); return; }
    const parts = [];
    if (found.programs?.length) parts.push(`The ${found.programs.length === 2 ? 'Claude Code and Codex programs' : `${found.programs[0].name} program`}${found.programBytes ? ` (${mb(found.programBytes)})` : ''}`);
    if (found.signIn) parts.push(parts.length ? 'the Claude sign-in' : 'The Claude sign-in');
    card.replaceChildren(row(words('Deleted', `Deleted. ${parts.join(' and ')} ${parts.length > 1 || found.programs?.length === 2 ? 'were' : 'was'} removed from this PC. This section will not show again.`)));
    hideDot();
  } catch (err) {
    if (err?.code === 'engine.signoutFailed' || /sign out of Claude Code/.test(String(err?.message))) { paintFailed(found); return; }
    card.replaceChildren(row(words("Couldn't delete the files", err?.message ?? 'Something went wrong.')), row(el('div', { className: 'left-acts' }, again(found))));
  }
}
function again(found) { const b = el('button', { type: 'button', className: 'btn', textContent: 'Try again' }); b.addEventListener('click', () => run(found, false)); return b; }

function paintFailed(found) {
  const tryAgain = again(found);
  const anyway = el('button', { type: 'button', className: 'btn left-del-anyway', textContent: 'Delete anyway' });
  anyway.addEventListener('click', () => run(found, true));
  card.replaceChildren(
    row(words("Couldn't sign out of Claude Code, so nothing was deleted", "Claude Code did not answer. You can try again, or delete the files anyway: the sign-in file is removed from this PC, but Bunny couldn't confirm that Claude Code ended the sign-in.")),
    row(el('div', { className: 'left-acts' }, tryAgain, anyway)));
}

try {
  const { leftovers } = await getJSON('/api/engines');
  if (leftovers?.any) paintIdle(leftovers); else hideEverything();
} catch { hideEverything(); }
