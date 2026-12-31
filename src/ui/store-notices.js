/**
 * The card for a saved file that could not be read and was set aside. It stays at the top of the page until the person closes it.
 * Only Bunny's own window is told: the old file is on the computer.
 */
import { desktopBridge, getJSON, sendJSON } from './api.js';
import { t } from './i18n.js';

const KEYS = {
  memory: 'memory', projects: 'projects', skills: 'skills', schedules: 'schedules', usage: 'usage', account: 'account', connectors: 'connectors', 'model folders': 'modelFolders',
};
const FOLD_FROM = 3;

/** What the cards say for these rows: one each, or one that lists them all from the third on. `say(key)` gives the words. */
export function noticeCards(rows, say) {
  const known = rows.filter((r) => KEYS[r.what]);
  // a list that only lost some entries keeps its own card: "started with an empty list" would not be true of it
  const parts = known.filter((r) => r.left).map((r) => ({
    title: say(`kept.part.title.${KEYS[r.what]}`),
    body: say(`kept.part.body.${KEYS[r.what]}`).replace('{left}', String(r.left)).replace('{of}', String(r.of)),
    file: r.setAside,
  }));
  const whole = known.filter((r) => !r.left);
  if (whole.length >= FOLD_FROM) {
    return [...parts, {
      title: say('kept.many.title').replace('{n}', String(whole.length)),
      body: say('kept.many.body'),
      list: whole.map((r) => ({ label: say(`kept.label.${KEYS[r.what]}`), file: r.setAside })),
    }];
  }
  return [...parts, ...whole.map((r) => ({
    title: say(`kept.title.${KEYS[r.what]}`),
    body: say(r.what === 'usage' || r.what === 'account' ? `kept.body.${r.what}` : 'kept.body'),
    file: r.setAside,
  }))];
}

const make = (tag, className, textContent) => Object.assign(document.createElement(tag), { className, ...(textContent ? { textContent } : {}) });

function draw(host, cards) {
  host.replaceChildren(...cards.map((card) => {
    const box = make('section', 'kept');
    const words = make('div', 'kept-words');
    words.append(make('h2', '', card.title));
    const body = make('p', '', `${card.body} `);
    if (card.file) body.append(make('span', 'kept-file', card.file));
    words.append(body);
    if (card.list) {
      const list = make('ul', '');
      for (const line of card.list) {
        const item = make('li', '', `${line.label}: `);
        item.append(make('span', 'kept-file', line.file));
        list.append(item);
      }
      words.append(list);
    }
    const actions = make('div', 'kept-acts');
    const done = make('button', 'primary small', t('kept.gotIt'));
    done.type = 'button';
    done.onclick = async () => {
      done.disabled = true;
      try { await sendJSON('/api/store-notices/seen', 'POST', {}); host.hidden = true; } catch { done.disabled = false; }
    };
    actions.append(done);
    const folder = desktopBridge()?.dataFolder;
    if (folder) {
      const show = make('button', 'ghost small', t('kept.showFolder'));
      show.type = 'button';
      show.onclick = () => folder.show();
      actions.append(show);
    }
    words.append(actions);
    const mark = make('span', 'kept-mark', 'i');
    mark.setAttribute('aria-hidden', 'true');
    box.append(mark, words);
    return box;
  }));
  host.hidden = !cards.length;
}

const host = typeof document === 'undefined' ? null : document.getElementById('store-notices');
if (host) {
  // refused outside Bunny's window, and then there is nothing to show
  getJSON('/api/store-notices').then((rows) => draw(host, noticeCards(Array.isArray(rows) ? rows : [], (key) => t(key)))).catch(() => {});
}
