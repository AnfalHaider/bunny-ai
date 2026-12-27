// F3: the Commit dialog of the Changes tab. It shows the repository and branch, the files of Bunny's Changes list that git also reports as changed (a tick each), a message box,
// and, when git has no name and email, two boxes used for this one commit only. Nothing is pushed. Every word comes from i18n (`say`), every file name is put in with textContent.
import { getJSON, sendJSON } from './api.js';

const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
};

/** @param {{ sessionId: string, say: Function, onDone?: Function }} o */
export async function openCommitDialog({ sessionId, say, onDone = () => {} }) {
  const path = `/api/sessions/${sessionId}/commit`;
  const backdrop = el('div', { className: 'modal-backdrop commit-backdrop' });
  const box = el('div', { className: 'modal commit-modal', role: 'dialog', 'aria-label': say('commit.title') });
  backdrop.append(box);
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  document.body.append(backdrop);

  const showWords = (text, extra = []) => box.replaceChildren(
    el('div', { className: 'modal-head' }, el('h3', { className: 'modal-title', textContent: say('commit.title') })),
    el('div', { className: 'modal-body' }, el('p', { className: 'modal-sub', role: 'status', textContent: text })),
    el('div', { className: 'modal-foot' }, ...extra, el('button', { className: 'btn btn-ghost', type: 'button', textContent: say('commit.close'), onclick: close })));

  async function load() {
    showWords(say('commit.loading'));
    let info;
    try { info = await getJSON(path); } catch (err) { showWords(err.message || say('commit.failed')); return; }
    paint(info);
  }

  function paint(info) {
    const ticks = new Map();
    const rows = info.files.map((f) => {
      const tick = el('input', { type: 'checkbox', 'aria-label': f.path });
      tick.checked = !f.ignored && !f.secret;
      tick.disabled = f.ignored;
      ticks.set(f.path, tick);
      const notes = [f.ignored ? say('commit.ignored') : null, f.secret ? say('commit.secret') : null, f.staged ? say('commit.staged') : null].filter(Boolean);
      return el('label', { className: `commit-row${f.ignored ? ' is-ignored' : ''}` }, tick, el('span', { className: 'path', textContent: f.path }), el('span', { className: 'hint', textContent: notes.join(' · ') }));
    });
    const message = el('textarea', { rows: '3', 'aria-label': say('commit.message'), placeholder: say('commit.message') });
    const name = info.needsIdentity ? el('input', { className: 'input', 'aria-label': say('commit.name'), placeholder: say('commit.name') }) : null;
    const email = info.needsIdentity ? el('input', { className: 'input', 'aria-label': say('commit.email'), placeholder: say('commit.email') }) : null;
    const status = el('p', { className: 'err', role: 'alert' });
    const go = el('button', { className: 'btn btn-primary', type: 'button', textContent: say('commit.go') });
    go.addEventListener('click', async () => {
      const files = [...ticks].filter(([, t]) => t.checked).map(([p]) => p);
      if (!files.length) { status.textContent = say('commit.noneTicked'); return; }
      if (!message.value.trim()) { status.textContent = say('commit.noMessage'); return; }
      go.disabled = true; status.textContent = '';
      try {
        const done = await sendJSON(path, 'POST', { message: message.value, files, head: info.head, ...(info.needsIdentity ? { name: name.value.trim(), email: email.value.trim() } : {}) });
        showWords(say('commit.done', { n: String(done.count), branch: done.branch, id: done.short }));
        onDone(done);
      } catch (err) {
        go.disabled = false;
        if (err.code === 'git.changed') { await load(); return; } // "Something changed. Look again.": the list is read again
        status.textContent = err.message || say('commit.failed');
      }
    });
    box.replaceChildren(
      el('div', { className: 'modal-head' }, el('h3', { className: 'modal-title', textContent: say('commit.title') }),
        el('p', { className: 'modal-sub', textContent: say('commit.where', { branch: info.branch, repo: info.repository }) })),
      el('div', { className: 'modal-body' },
        info.files.length ? el('div', { className: 'commit-list' }, ...rows) : el('p', { className: 'modal-sub', textContent: say('commit.nothing') }),
        info.others ? el('p', { className: 'hint', textContent: say(info.others === 1 ? 'commit.otherOne' : 'commit.others', { n: String(info.others) }) }) : null,
        message,
        name ? el('p', { className: 'hint', textContent: say('commit.identity') }) : null, name, email,
        el('p', { className: 'hint', textContent: say('commit.hooks') }),
        info.signing ? el('p', { className: 'hint', textContent: say('commit.unsigned') }) : null,
        status),
      el('div', { className: 'modal-foot' }, el('button', { className: 'btn btn-ghost', type: 'button', textContent: say('commit.cancel'), onclick: close }), go));
    (info.files.length ? message : box.querySelector('button'))?.focus();
  }

  await load();
  return { close };
}
