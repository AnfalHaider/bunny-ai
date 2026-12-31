/**
 * The band above every page while settings, hooks, connections or your own providers cannot be read. It has no close button: it goes when the
 * file can be read again, or when the person chooses. A paired device is only told that the computer needs attention.
 */
import { getJSON, sendJSON } from './api.js';
import { askConfirm } from './confirm.js';
import { t } from './i18n.js';

const LOOK_AGAIN_MS = 15_000;

/** "30 Dec, 6:40 PM", the way this computer writes a date. */
const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** What the band says for these rows. `say(key)` gives the words. */
export function bandWords(rows, say) {
  const many = rows.length > 1;
  // the settings sentences already say Auto is off; otherwise it is said once
  const auto = rows.some((r) => r.store === 'settings') ? '' : say(rows.every((r) => r.held) ? 'recovery.autoAsks' : 'recovery.autoUntilChoose');
  const alone = (text) => (many || !auto ? text : `${text} ${auto}`);
  const about = (r) => {
    if (r.store === 'settings') {
      // among several files the row is its one sentence
      const rest = r.held ? say('recovery.held') : many ? '' : r.copyFrom ? say('recovery.good').replace('{date}', when(r.copyFrom)) : say('recovery.none');
      return { first: r.held ? `${say('recovery.inUse')} ${say('recovery.firstHeld')}` : say('recovery.first'), rest };
    }
    // a held file has nothing to choose, so its sentence does not ask for a choice
    if (r.held) return { first: alone(`${say('recovery.inUse')} ${say(`recovery.heldBody.${r.store}`)}`), rest: say('recovery.heldShort') };
    return { first: alone(say(`recovery.body.${r.store}`)), rest: many ? '' : say('recovery.kept') };
  };
  const acts = (r) => {
    if (r.held) return [];
    const restore = { choice: 'restore', label: say(r.store === 'settings' ? 'recovery.restoreSettings' : 'recovery.restore'), primary: true };
    const fresh = { choice: 'fresh', label: say('recovery.fresh'), primary: !r.copyFrom };
    return r.copyFrom ? [restore, fresh] : [fresh];
  };
  const title = many ? say('recovery.title.many').replace('{n}', String(rows.length)) : say(`recovery.${rows[0]?.held ? 'heldTitle' : 'title'}.${rows[0]?.store}`);
  return { title, under: many ? [say('recovery.manyKept'), auto].filter(Boolean).join(' ') : '', rows: rows.map((r) => ({ store: r.store, label: many ? say(`recovery.label.${r.store}`) : '', ...about(r), acts: acts(r) })) };
}

const make = (tag, className, textContent) => Object.assign(document.createElement(tag), { className, ...(textContent ? { textContent } : {}) });

async function choose(store, choice, say) {
  if (choice === 'fresh') {
    const { ok } = await askConfirm({ title: say('recovery.freshAsk'), lines: [say(`recovery.freshLine.${store}`), say(store === 'connections' ? 'recovery.freshKept.connections' : 'recovery.freshKept')], action: say('recovery.fresh'), stack: true });
    if (!ok) return false;
  }
  try {
    await sendJSON('/api/store-recovery', 'POST', { store, choice });
  } catch (err) {
    if (err.code !== 'recovery.noCopy') throw err;
    const { ok } = await askConfirm({ title: say('recovery.noCopyTitle'), lines: [say('recovery.noCopyLine')], stay: say('recovery.keep'), stayPrimary: true, action: say('recovery.goOn'), stack: true });
    if (!ok) return false;
    await sendJSON('/api/store-recovery', 'POST', { store, choice, loseOld: true });
  }
  return true;
}

function draw(host, told, say) {
  host.replaceChildren();
  const rows = Array.isArray(told?.stores) ? told.stores : [];
  host.hidden = !rows.length && !told?.device;
  if (host.hidden) return;
  host.classList.toggle('plain', Boolean(told.device));
  const mark = make('span', 'recovery-mark', '!');
  mark.setAttribute('aria-hidden', 'true');
  const words = make('div', 'recovery-words');
  if (told.device) {
    words.append(make('h2', '', say('recovery.device')));
    host.append(mark, words);
    return;
  }
  const band = bandWords(rows, say);
  words.append(make('h2', '', band.title));
  if (band.under) words.append(make('p', '', band.under));
  for (const row of band.rows) {
    const line = make('div', 'recovery-row');
    if (row.label) line.append(make('h3', '', row.label)); // with several files each has its name above its sentence
    const text = make('p', 'recovery-text', `${row.first} `);
    // on a phone the rest waits behind "More"; the buttons never hide
    const rest = make('span', 'recovery-rest', row.rest);
    const more = make('button', 'recovery-more', say('recovery.more'));
    more.type = 'button';
    more.onclick = () => host.classList.add('open');
    text.append(more, rest);
    line.append(text);
    const acts = make('div', 'recovery-acts');
    for (const act of row.acts) {
      const button = make('button', `btn ${act.primary ? 'btn-primary' : 'btn-outline'}`, act.label);
      button.type = 'button';
      button.onclick = async () => {
        button.disabled = true;
        try {
          if (await choose(row.store, act.choice, say)) location.reload();
        } catch (err) {
          line.querySelector('.recovery-failed')?.remove();
          line.append(make('p', 'recovery-failed', err.message));
        }
        button.disabled = false;
      };
      acts.append(button);
    }
    line.append(acts);
    words.append(line);
  }
  host.append(mark, words);
}

const host = typeof document === 'undefined' ? null : document.getElementById('recovery-band');
if (host) {
  let shown = '';
  let again = null;
  const look = async () => {
    clearTimeout(again);
    const told = await getJSON('/api/store-recovery').catch(() => null);
    if (!told) return;
    const now = JSON.stringify(told);
    if (now !== shown) { shown = now; draw(host, told, (key) => t(key)); }
    // a file another program is holding can be read again at any moment
    if (told.stores?.some((r) => r.held)) again = setTimeout(look, LOOK_AGAIN_MS);
  };
  window.addEventListener('focus', look);
  look();
}
