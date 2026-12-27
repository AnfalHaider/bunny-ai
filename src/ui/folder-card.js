// R4: the one folder card. A chat works in a folder only when the person picks one; this card (and the small confirm under the folder chip)
// is where that happens. Nothing is written until a button is pressed; the folder write is what turns the tools on; the files Bunny made
// earlier are copied only when the person presses the copy button, and never before the folder's own trust question is answered or closed.
// Every name and reason shown here comes from a title the model chose or from the folder: it is put in with textContent, never as HTML.

const KB = 1024;
export const sizeText = (n) => (n >= KB * KB ? `${(n / (KB * KB)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / KB))} KB`);

/** The lines that say what the folder would allow: wide folder, Auto, Smart. Shown before anything is written. */
export function folderLines({ say, mode, picked, onDevice = false }) {
  const out = [];
  if (onDevice && picked?.folder) out.push(say('folderAsk.deviceTools', { folder: picked.folder })); // a phone's pick gives the chat tools on the PC: said before it takes effect
  if (picked?.wide) out.push(picked.wide === 'a whole drive' ? say('folderAsk.wideDrive') : say('folderAsk.wide', { what: picked.wide }));
  if (mode === 'auto') out.push(say('folderAsk.auto'));
  else if (mode === 'smart' && picked?.smartAuto === true) out.push(say('folderAsk.smart'));
  return out;
}

/** The list of files a batch would copy, with its total. Every row is text. */
export function copyList({ say, element, copy }) {
  const wrap = element('div', { className: 'folder-copy-list' });
  const ul = element('ul', { className: 'folder-files' });
  for (const f of copy.files ?? []) {
    ul.append(element('li', {},
      element('span', { className: 'folder-file-name', textContent: `${String(f.name)}${f.note ? ` ${String(f.note)}` : ''}` }),
      element('span', { className: 'folder-file-size', textContent: `${f.page ? `${say('folderAsk.page')} · ` : ''}${sizeText(Number(f.size) || 0)}` })));
  }
  const pages = (copy.files ?? []).filter((f) => f.page).length;
  const files = (copy.files ?? []).length - pages;
  const parts = [];
  if (files) parts.push(say(files === 1 ? 'folderAsk.oneFile' : 'folderAsk.nFiles', { n: files }));
  if (pages) parts.push(say(pages === 1 ? 'folderAsk.onePage' : 'folderAsk.nPages', { n: pages }));
  wrap.append(ul, element('p', { className: 'hint folder-total', textContent: say('folderAsk.total', { what: parts.join(say('folderAsk.and')), size: sizeText(Number(copy.bytes) || 0) }) }));
  return wrap;
}

/** What could not be copied, as text. */
export function skippedList({ say, element, skipped }) {
  if (!skipped?.length) return null;
  const ul = element('ul', { className: 'folder-skipped' });
  for (const s of skipped) ul.append(element('li', { textContent: `${say('folderAsk.skipped')}: ${String(s.name)} · ${String(s.reason)}` }));
  return ul;
}

/**
 * Build the folder card.
 *   info    the server's capability event: { id, reason, copy?, planNote?, fromDevice?, capability }
 *   deps    { say, element, button, device, mode(), pick(), write(picked), answer(body), trustOpen(), folderName(), onClose(), wait }
 * pick()   asks for a folder (the native dialog) and checks it; returns { folder, branch, wide, smartAuto } or null. It writes nothing.
 * write()  saves the folder on the chat (the window's own write); returns true only when it was saved.
 * answer() sends the card's answer to the server; the page sends `copyFiles: true` only from the copy button, after the trust question.
 */
export function buildFolderCard(info, deps) {
  const { say, element, button } = deps;
  const card = element('div', { className: 'permission-prompt live-permission capability-card folder-card' });
  card.dataset.capability = info.capability === 'copy_files' ? 'copy_files' : 'code_mode';
  let finished = false;
  const finish = (text, ok = true) => {
    finished = true;
    card.replaceChildren(element('p', { className: 'capability-reason folder-done', role: 'status', textContent: text }));
    card.dataset.done = ok ? 'yes' : 'no';
  };
  const send = async (body, text) => {
    if (!card.isConnected && body.copyFiles === true) return; // the card is gone (another chat, a closed window): nothing is sent
    try { await deps.answer(body); finish(text); } catch (err) { card.append(element('p', { className: 'err', textContent: err.message })); }
  };
  const quote = () => (info.reason ? element('div', { className: 'folder-says' },
    element('p', { className: 'hint', textContent: say('folderAsk.says') }),
    element('blockquote', { className: 'capability-reason', textContent: String(info.reason) })) : null);

  // a phone or another device never picks a folder
  if (deps.device) { // a Chats device never picks a folder
    card.append(element('h4', { textContent: say('folderAsk.devHead') }), element('p', { className: 'capability-reason', textContent: say('folderAsk.devBody') }),
      element('div', { className: 'permission-actions' }, button(say('folderAsk.notNow'), { className: 'ghost', onclick: () => send({ granted: false }, say('folderAsk.now')) })));
    return card;
  }

  // the card for the next batch of files: it copies only
  if (info.capability === 'copy_files') {
    card.append(element('h4', { textContent: say('folderAsk.head') }),
      element('p', { className: 'capability-reason', textContent: say('folderAsk.next', { n: info.copy?.count ?? 0 }) }),
      copyList({ say, element, copy: info.copy ?? { files: [] } }));
    const actions = element('div', { className: 'permission-actions' });
    const copyBtn = button(say('folderAsk.copyThese'), { className: 'primary' });
    const stopBtn = button(say('folderAsk.stop'), { className: 'ghost', onclick: () => send({ granted: false }, say('folderAsk.stopped')) });
    const wait = element('p', { className: 'hint folder-wait', hidden: true, textContent: say('folderAsk.wait') });
    copyBtn.onclick = async () => {
      const q = await deps.trustOpen();
      if (q !== 'none') { wait.hidden = false; if (q === 'error') send({ granted: false }, say('folderAsk.stopped')); return; } // nothing is copied while the folder's trust question is open or cannot be read
      send({ granted: true, copyFiles: true }, say('folderAsk.copied'));
    };
    actions.append(copyBtn, stopBtn);
    card.append(wait, actions);
    return card;
  }

  const askStep = () => {
    card.replaceChildren(element('h4', { textContent: say('folderAsk.head') }), element('p', { className: 'capability-reason', textContent: say('folderAsk.why') }), quote());
    const pickBtn = button(say('folderAsk.pick'), { className: 'primary', onclick: async () => {
      const picked = await deps.pick();
      if (picked && !finished) pickedStep(picked);
    } });
    card.append(element('div', { className: 'permission-actions' }, pickBtn, button(say('folderAsk.notNow'), { className: 'ghost', onclick: () => send({ granted: false }, say('folderAsk.now')) })));
  };

  const pickedStep = (picked) => {
    const name = deps.nameOf(picked.folder);
    const lines = folderLines({ say, mode: deps.mode(), picked, onDevice: deps.onDevice });
    const copy = info.copy && !info.planNote ? info.copy : null;
    const copyable = Boolean(copy && copy.count > 0);
    const plan = info.planNote === true;
    const dest = element('p', { className: 'folder-dest' }, element('b', { textContent: `${say('folderAsk.work')} ` }), element('span', { className: 'folder-dest-name', title: picked.folder, textContent: picked.folder }));
    // with nothing to say and nothing to copy, the pick is the answer
    const write = async () => {
      const saved = await deps.write(picked);
      if (!saved) { card.append(element('p', { className: 'err', textContent: say('folderAsk.notSaved') })); return false; }
      return true;
    };
    if (!lines.length && !copyable && !plan) {
      write().then((saved) => { if (saved) send({ granted: true, copyFiles: false }, say('folderAsk.working', { name })); });
      return;
    }
    card.replaceChildren(element('h4', { textContent: say('folderAsk.head') }), dest);
    if (copyable) card.append(element('p', { className: 'capability-reason', textContent: `${say('folderAsk.copyTo')} ${picked.folder}\\${deps.subfolderHint?.() ?? ''} ${say('folderAsk.copyTo2')}` }));
    if (copyable && copy.capped) card.append(element('p', { className: 'capability-reason', textContent: say('folderAsk.cap', { n: copy.shown ?? copy.count, total: copy.total ?? copy.count }) }));
    if (copyable) card.append(copyList({ say, element, copy }));
    if (copyable && copy.capped) card.append(element('p', { className: 'hint', textContent: say('folderAsk.capNext') }));
    const skipped = skippedList({ say, element, skipped: copy?.skipped ?? info.copy?.skipped });
    if (skipped) card.append(skipped);
    if (plan) card.append(element('p', { className: 'capability-reason', textContent: say('folderAsk.plan') }));
    for (const l of lines) card.append(element('p', { className: 'folder-line capability-reason', role: 'note', textContent: l }));
    card.append(quote());
    const wait = element('p', { className: 'hint folder-wait', hidden: true, textContent: `${say('folderAsk.wait')} ${say('folderAsk.stopnote')}` });
    const actions = element('div', { className: 'permission-actions' });
    const lock = (on) => { for (const b of actions.querySelectorAll('button')) b.disabled = on; };
    const use = async (copyFiles) => {
      if (JSON.stringify(folderLines({ say, mode: deps.mode(), picked, onDevice: deps.onDevice })) !== JSON.stringify(lines)) { pickedStep(picked); return; } // the mode changed while the card was open: show the lines for it first
      lock(true);
      if (!(await write())) { lock(false); return; }
      if (copyFiles) {
        // trust first: the folder's own question (instruction files, Auto) is answered or closed before one file is copied
        const q = await deps.trustOpen();
        if (q === 'error') { await send({ granted: true, copyFiles: false }, say('folderAsk.noRules', { name })); return; } // the question could not be read: nothing is copied
        if (q === 'open') {
          wait.hidden = false;
          await deps.trustSettled();
          if (finished || !card.isConnected) return; // closed meanwhile: nothing is sent
          wait.hidden = true;
          if ((await deps.trustOpen()) !== 'none') { await send({ granted: true, copyFiles: false }, say('folderAsk.noRules', { name })); return; } // asked again meanwhile: look once more, copy nothing if it is open
        }
      }
      await send({ granted: true, copyFiles: copyFiles === true }, copyFiles ? say('folderAsk.copying', { name }) : copyable ? say('folderAsk.declined', { name }) : say('folderAsk.working', { name }));
    };
    const useBtn = button(copyable ? say('folderAsk.useC') : say('folderAsk.use'), { className: 'primary', onclick: () => use(copyable) });
    if (copyable) {
      const noFiles = button(say('folderAsk.useN'), { className: 'primary', onclick: () => use(false) });
      noFiles.dataset.default = 'yes';
      actions.append(useBtn, noFiles);
      queueMicrotask(() => noFiles.focus());
      noFiles.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); use(false); } });
    } else { actions.append(useBtn); queueMicrotask(() => useBtn.focus()); }
    actions.append(button(say('folderAsk.again'), { className: 'ghost', onclick: async () => { const next = await deps.pick(); if (next && !finished) pickedStep(next); } }),
      button(say('folderAsk.notNow'), { className: 'ghost', onclick: () => send({ granted: false }, say('folderAsk.now')) }));
    card.append(wait, actions);
  };

  askStep();
  return card;
}

/** The small confirm under the folder chip: the same lines, then Use this folder / Not now. A pick here copies nothing. Resolves true when the folder was saved. */
export function confirmPick({ picked, mode, say, element, button, host, write, device = false }) {
  const modeNow = () => (typeof mode === 'function' ? mode() : mode);
  const lines = folderLines({ say, mode: modeNow(), picked, onDevice: device });
  if (!lines.length) return write(picked);
  return new Promise((resolve) => {
    host.querySelectorAll('.folder-confirm').forEach((n) => n.remove());
    const box = element('div', { className: 'permission-prompt live-permission capability-card folder-card folder-confirm', role: 'group', 'aria-label': say('folderAsk.work') });
    box.append(element('p', { className: 'folder-dest' }, element('b', { textContent: `${say('folderAsk.work')} ` }), element('span', { className: 'folder-dest-name', title: picked.folder, textContent: picked.folder })));
    for (const l of lines) box.append(element('p', { className: 'folder-line capability-reason', role: 'note', textContent: l }));
    const done = (v) => { box.remove(); resolve(v); };
    box.append(element('div', { className: 'permission-actions' },
      button(say('folderAsk.use'), { className: 'primary', onclick: async () => {
        if (JSON.stringify(folderLines({ say, mode: modeNow(), picked, onDevice: device })) !== JSON.stringify(lines)) { box.remove(); resolve(await confirmPick({ picked, mode, say, element, button, host, write, device })); return; } // the mode changed while this was open: show its lines first
        done(await write(picked));
      } }),
      button(say('folderAsk.notNow'), { className: 'ghost', onclick: () => done(false) })));
    host.prepend(box);
  });
}
