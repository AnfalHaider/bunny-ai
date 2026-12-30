// LOCAL-MODELS: the "Bunny local" card on the Providers page (design-local-models @ 4ee59efc). One module, five states: Not set up, Setting up, Ready, Running, and
// the plain errors. Every button is the window's alone: the server refuses a device (LM-13), and this page shows no button to a page that is not the window.
import { isDevicePage } from './browser-mode.js';
import { mountPlaces } from './local-places.js';
import { mountSearch } from './local-search.js';
import { createConfirmations } from './local-confirm.js';
const GB = 1024 ** 3;
const gb = (n) => `${(n / GB).toFixed(1)} GB`; // one decimal everywhere, so the numbers on a card agree
const IDLE_LABEL = { 5: '5 minutes', 10: '10 minutes', 30: '30 minutes', 60: '60 minutes', 0: 'Only when Bunny closes' };
const STEPS = (mb) => [`Downloaded ${mb} MB from github.com`, 'Fingerprint checked: matches the one Bunny shipped with', 'Unpacking: only the expected files are allowed', 'Trying it on this PC'];
const BADGE = { fits: 'ok', 'fits-gpu': 'ok', tight: 'tight', slow: 'slow', 'too-big': 'big' };
const SHORT = { fits: 'Fits', 'fits-gpu': 'Fits', tight: 'Tight', slow: 'Slower', 'too-big': 'Too big' };
const mins = (sec) => (sec < 90 ? `${Math.max(1, Math.round(sec))} s` : `${Math.round(sec / 60)} min`);

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.includes('-') || k === 'role') n.setAttribute(k, String(v)); else if (k === 'class') n.className = v; else n[k] = v;
  }
  for (const kid of kids) if (kid != null) n.append(kid);
  return n;
}

export function mountLocalModels(root, { getJSON, sendJSON }) {
  let host = root;
  let status = null;
  let removing = false;
  let notice = '';
  let open = false;
  let timer = null;

  const bridge = typeof window !== 'undefined' ? (window.bunnyDesktop ?? window.parent?.bunnyDesktop)?.localModels ?? null : null;
  // the folders, the files from this PC and the download place (design 3c, 3d): the window's alone, so a page that is not the window simply gets no places
  const places = mountPlaces({
    getPlaces: () => sendJSON('/api/local-models/places', 'GET'), // window-only for reads too: in the desktop app this goes through the main process, which adds the secret
    postRoot: (path, body) => sendJSON(`/api/local-models/${path}`, 'POST', body ?? {}),
    onLoaded: () => { if (!status?.installed) paint(); }, post: (path, body) => sendJSON(`/api/local-models/places/${path}`, 'POST', body ?? {}),
    bridge, say: (t) => { notice = t; paint(); }, models: () => status?.models ?? [],
  });
  // section 16: search Hugging Face; the window's alone, so a page that is not the window (or test mode) gets no search
  const search = mountSearch({ post: (path, body) => sendJSON(`/api/local-models/${path}`, 'POST', body ?? {}), bridge, onChanged: () => { refresh(); } });
  const act = async (path, method = 'POST', body = {}) => {
    try { status = await sendJSON(`/api/local-models${path}`, method, body); notice = ''; }
    catch (err) { notice = err.message ?? 'That did not work.'; }
    paint();
    schedule();
    places.refresh();
  };
  // B2: with no download folder chosen, the first download asks where; it never goes to Bunny's own folder (drive C:) without a yes
  let chooseFor = null;
  let warnFor = null; // SP-7: a file not made by the model's maker is warned about once, when Download is pressed
  const confirmed = createConfirmations(); // one yes counts for one download
  const startDownload = async (id) => {
    try { status = await sendJSON('/api/local-models/download', 'POST', { id, ...(confirmed.has(id) ? { confirmed: true } : {}) }); notice = ''; chooseFor = null; warnFor = null; confirmed.forget(id); }
    catch (err) { if (err.code === 'local.confirm') { warnFor = id; chooseFor = null; notice = ''; confirmed.forget(id); } else if (err.code === 'place.chooseFolder') { chooseFor = id; notice = ''; } else { notice = err.message ?? 'That did not work.'; confirmed.forget(id); }; }
    paint(); schedule(); places.refresh();
  };
  const warnCard = (m) => el('div', { class: 'lm-card warn', 'data-card': 'file-warning', role: 'alertdialog', 'aria-label': m.warning.title },
    el('b', { textContent: m.warning.title }),
    el('ul', { class: 'lm-warn-list' }, ...m.warning.bullets.map((t) => el('li', { textContent: t }))),
    el('div', { class: 'desc', textContent: m.warning.line }),
    el('div', { class: 'lm-acts' }, button('Download', () => { confirmed.give(m.id); startDownload(m.id); }, 'btn'), button('Cancel', () => { warnFor = null; paint(); }, 'btn btn-primary')));
  const chooseCard = () => el('div', { class: 'lm-card', 'data-card': 'choose-folder' },
    el('b', { textContent: 'Where should this model be saved?' }),
    el('div', { class: 'desc', textContent: "Models are large. Choose a folder on the drive you want them on, or keep them in Bunny's own folder on drive C:." }),
    el('div', { class: 'lm-acts' },
      bridge ? button('Choose a folder', async () => { const id = chooseFor; try { await bridge.chooseDownloadFolder(); } catch { /* the person closed the dialog */ } await startDownload(id); }, 'btn btn-primary') : el('small', { class: 'desc', textContent: "Choose a folder: Bunny's window only" }),
      button("Keep in Bunny's folder (drive C:)", async () => { const id = chooseFor; chooseFor = null; const ok = confirmed.has(id); confirmed.forget(id); await act('/download', 'POST', { id, useDefault: true, ...(ok ? { confirmed: true } : {}) }); }, 'btn'),
      button('Not now', () => { if (chooseFor) confirmed.forget(chooseFor); chooseFor = null; paint(); }, 'btn')));
  const button = (text, onclick, cls = 'ghost small', extra = {}) => el('button', { type: 'button', class: cls, textContent: text, onclick, ...extra });

  const checkCall = async (path, id) => { try { await sendJSON(`/api/local-models${path}`, 'POST', { id }); notice = ''; } catch (err) { notice = err.message ?? 'That did not work.'; } await refresh(); };
  function schedule() {
    clearTimeout(timer);
    const busy = status && (status.setup || status.models.some((m) => m.state === 'downloading') || (status.found ?? []).some((f) => f.state === 'downloading') || status.models.some((m) => m.check?.state === 'running'));
    if (busy) timer = setTimeout(refresh, 500);
  }
  async function refresh() {
    try { status = await getJSON('/api/local-models'); } catch { /* the card keeps what it has */ }
    paint();
    schedule();
    places.refresh();
  }

  function row(title, sub, ...right) {
    return el('div', { class: 'row lm-row' }, el('div', { class: 'meta-col' }, el('div', { class: 'name', textContent: title }), sub ? el('div', { class: 'desc', textContent: sub }) : null), el('div', { class: 'right' }, ...right));
  }

  function modelRow(m) {
    const meta = el('div', { class: 'lm-meta' },
      el('span', { class: `lm-fit ${BADGE[m.fit]}`, textContent: SHORT[m.fit] }),
      el('span', { class: 'tag', textContent: gb(m.size) }), el('span', { class: 'lm-lic' }, el('span', { class: 'tag', textContent: m.licence }), el('span', { class: 'tag', textContent: m.publisher })), m.uncensored ? el('span', { class: 'tag lm-unc', textContent: 'Uncensored' }) : null,
      el('span', { class: 'tag', textContent: m.tools ? 'Uses tools' : 'Chat only' }));
    const acts = el('div', { class: 'lm-acts' });
    const id = { id: m.id };
    if (m.state === 'downloading') acts.append(button('Pause', () => act('/pause', 'POST', id), 'btn'), button('Cancel', () => act('/cancel', 'POST', id), 'btn'));
    else if (m.state === 'paused') acts.append(button('Resume', () => act('/resume', 'POST', id), 'btn btn-primary'), button('Cancel', () => act('/cancel', 'POST', id), 'btn'));
    else if (m.state === 'ready') acts.append(el('span', { class: 'tag lm-ready', textContent: 'Ready' }), button('Delete', () => act(`/${m.id}`, 'DELETE'), 'btn', { 'aria-label': `Delete ${m.name}` }));
    else acts.append(button(/fingerprint/.test(m.error ?? '') ? 'Download again' : 'Download', () => startDownload(m.id), 'btn btn-primary', { disabled: !m.canDownload || m.changedOnHub, 'aria-label': `${/fingerprint/.test(m.error ?? '') ? 'Download again' : 'Download'} ${m.name}` }));
    const lines = [];
    if (m.state === 'downloading' || m.state === 'paused') {
      lines.push(el('div', { class: 'lm-prog', role: 'progressbar', 'aria-valuenow': Math.round((m.done / m.size) * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, el('i', { style: `width:${Math.round((m.done / m.size) * 100)}%` })));
      const speed = m.state === 'downloading' && m.speedBps ? ` · ${Math.round(m.speedBps / 1048576)} MB/s · about ${mins((m.size - m.done) / m.speedBps)} left` : '';
      lines.push(el('small', { class: 'desc', textContent: `${m.state === 'paused' ? 'Paused at ' : ''}${gb(m.done)} of ${gb(m.size)}${speed}${m.state === 'paused' ? '. Picks up where it stopped, even after Bunny restarts' : ''}` }));
    } else if (m.changedOnHub) lines.push(el('small', { class: 'lm-warn', textContent: 'This model changed on Hugging Face. Bunny will offer it again after an update.' }));
    else if (m.error) lines.push(el('small', { class: 'lm-err', textContent: m.error }));
    else if (m.state === 'ready') lines.push(el('small', { class: 'desc', textContent: `Checked · fingerprint ${m.fingerprint}` }));
    else if (m.fit === 'too-big') lines.push(el('small', { class: 'desc', textContent: `Too big for this PC: needs about ${gb(m.needBytes)} free, ${gb(m.availBytes)} is available` }));
    else if (m.fit === 'slow' || m.fit === 'tight' || m.fit === 'fits-gpu') lines.push(el('small', { class: 'desc', textContent: m.fitText }));
    if (m.uncensored && m.madeFrom) lines.push(el('small', { class: 'desc', textContent: `Made from ${m.madeFrom.name} by ${m.madeFrom.maker}. Safety limits removed by ${m.publisher}.` }));
    if (m.needsCheck && m.state === 'ready') {
      // a listed model with no recorded tool result of ours: its tools come only from a check on this PC (starts by itself after the download; the button repeats it)
      const c = m.check;
      if (c?.state === 'running') {
        lines.push(el('div', { class: 'lm-prog', role: 'progressbar', 'aria-valuenow': Math.round((c.done / c.total) * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, el('i', { style: `width:${Math.round((c.done / c.total) * 100)}%` })),
          el('small', { class: 'desc', textContent: `Checking tools… (${c.done} of ${c.total}) · chat works now` }));
        acts.append(button('Cancel', () => checkCall('/check-cancel', m.id), 'btn'));
      } else {
        lines.push(el('small', { class: c?.state === 'chat-only' ? 'lm-err' : 'desc', textContent: c?.state === 'passed' ? 'Checked on this PC. A model that passes can still be fooled.' : c?.note ?? 'Not tested by Bunny. Chat only until a check on this PC passes.' }));
        if (c?.state !== 'passed') acts.append(button('Check tools', () => checkCall('/check', m.id), 'btn', { 'aria-label': `Check tools of ${m.name}` }));
      }
    }
    if (m.toolsNote) lines.push(el('small', { class: 'desc', textContent: m.toolsNote }));
    if (warnFor === m.id && m.warning) lines.push(warnCard(m));
    else if (chooseFor === m.id) lines.push(chooseCard());
    return el('div', { class: `lm-model${m.fit === 'too-big' ? ' dis' : ''}`, 'data-model': m.id }, el('div', { class: 'lm-head' }, el('div', { class: 'lm-l' }, el('b', { textContent: m.name }), meta), acts), ...lines);
  }

  function paint() {
    host.replaceChildren();
    if (!status) return;
    const s = status;
    const label = s.installed ? (open ? 'Close' : 'Manage') : (open ? 'Close' : 'Set up');
    host.append(el('div', { class: 'row lm-provider-row' },
      el('div', { class: 'glyph', 'aria-hidden': 'true', textContent: 'B' }),
      el('div', { class: 'meta-col' }, el('div', { class: 'name' }, document.createTextNode('Bunny local '), el('span', { class: 'tag lm-new', textContent: 'New' })), el('div', { class: 'desc', textContent: 'Models Bunny downloads and runs on this PC. No key, no account' })),
      el('div', { class: 'right' }, el('span', { class: 'tag', textContent: 'Managed by Bunny' }), isDevicePage() ? null : el('button', { type: 'button', class: 'btn btn-primary', textContent: label, 'aria-expanded': String(open), 'aria-controls': 'lm-body', onclick: () => { open = !open; if (!open) { confirmed.clear(); warnFor = null; chooseFor = null; } paint(); } }))));
    if (!open) return;
    const body = el('div', { class: 'lm-body', id: 'lm-body' });
    const real = host;
    host = body; // everything below is the card under the row
    try { card(s); } finally { host = real; real.append(body); }
  }

  function card(s) {
    for (const a of s.alerts ?? []) {
      host.append(el('div', { class: 'lm-card warn', 'data-alert': a.kind, role: 'alert' }, el('b', { textContent: a.title }), el('div', { class: 'desc', textContent: a.body }),
        el('div', { class: 'lm-acts' }, button(a.action, async () => { await act('/fake', 'POST', { raise: 'none' }); await act('/setup'); }, 'btn btn-primary'), button('Not now', () => { notice = ''; paint(); }, 'btn'))));
    }
    if (s.installed && !s.setup) host.append(el('div', { class: 'desc lm-state', textContent: (s.alerts ?? []).length ? `Not ready: ${s.alerts[0].kind === 'missing' ? "the program isn't installed" : 'the program changed on disk'}` : s.running ? `Running ${s.running.name}, using about ${gb(s.running.usedBytes)}` : `Ready. Runs on your ${s.runtime.backend === 'vulkan' && s.runtime.useGpu ? 'graphics card' : 'processor'}.` }));
    if (notice) host.append(el('div', { class: 'lm-err', role: 'alert', textContent: notice }));
    if (removing) { host.append(removeCard()); return; }

    if (s.setup) {
      const list = el('ol', { class: 'lm-steps' });
      STEPS(s.program.sizeMB).forEach((text, i) => list.append(el('li', { class: i + 1 < s.setup.step ? 'done' : i + 1 === s.setup.step ? 'now' : 'wait', textContent: `${i + 1 < s.setup.step ? '✓ ' : ''}${text}` })));
      host.append(el('div', { class: 'lm-card' }, el('b', { textContent: 'Setting up' }), el('div', { class: 'lm-prog', role: 'progressbar', 'aria-valuenow': (s.setup.step - 1) * 25, 'aria-valuemin': 0, 'aria-valuemax': 100 }, el('i', { style: `width:${(s.setup.step - 1) * 25 + 12}%` })), list, button('Cancel', () => act('/setup', 'DELETE'), 'btn')));
      return;
    }
    if (!s.installed) {
      const r = s.removal; const counted = r ? [r.left ? `${r.left} model${r.left === 1 ? ' was' : 's were'} left where ${r.left === 1 ? 'it was' : 'they were'} because ${r.left === 1 ? 'it' : 'they'} changed after Bunny downloaded ${r.left === 1 ? 'it' : 'them'}.` : null, r.missing ? `${r.missing} model${r.missing === 1 ? '' : 's'} on a drive that isn't connected ${r.missing === 1 ? 'was' : 'were'} not removed.` : null].filter(Boolean) : [];
      for (const line of places.loaded() && places.removalLines().length ? places.removalLines() : counted) host.append(el('div', { class: 'lm-warn lm-removal', role: 'status', textContent: line }));
      host.append(el('div', { class: 'lm-card' },
        el('b', { textContent: 'Set up Bunny local' }),
        el('div', { class: 'desc', textContent: `Bunny downloads a ${s.program.sizeMB} MB program (${s.program.name}) from its ${s.program.from}, checks its fingerprint, and keeps it in its own folder. Chats with a local model stay on this PC, and downloads talk only to GitHub (the program) and Hugging Face (models).` }),
        el('div', { class: 'lm-meta' }, el('span', { class: 'tag', textContent: `${s.program.sizeMB} MB` }), el('span', { class: 'tag', textContent: `${s.program.licence} licence` }), el('span', { class: 'tag', textContent: s.program.host }), s.program.signed ? null : el('span', { class: 'tag lm-unsigned', textContent: 'Not signed' })),
        s.program.signed ? null : el('div', { class: 'lm-card warn lm-unsigned-note', textContent: "This program from llama.cpp isn't signed by its publisher. Bunny checks every file against a fixed fingerprint instead." }),
        s.fake ? el('div', { class: 'lm-note', textContent: 'Test mode: nothing is really downloaded. The models below are invented.' }) : null,
        button('Set up Bunny local', () => act('/setup'), 'btn btn-primary')));
      return;
    }

    const p = s.pc;
    host.append(el('div', { class: 'desc lm-pc' }, el('span', { class: 'lm-pc-line', textContent: `Memory: ${gb(p.totalRam)} (${gb(p.freeRam)} free)` }),
      p.vram ? el('span', { class: 'lm-pc-line', textContent: `Graphics card: ${gb(p.vram)} (${gb(p.freeVram)} free)` }) : null));
    const sw = el('input', { type: 'checkbox', checked: s.runtime.useGpu, 'aria-label': 'Use graphics card', onchange: (e) => act('/settings', 'POST', { useGpu: e.target.checked }) });
    const idle = el('select', { 'aria-label': 'Stop after idle', onchange: (e) => act('/settings', 'POST', { idleMinutes: Number(e.target.value) }) });
    for (const m of s.runtime.idleChoices) idle.append(el('option', { value: String(m), textContent: IDLE_LABEL[m], selected: m === s.runtime.idleMinutes }));
    // Memory and performance: the order Bunny uses, graphics card then memory then the SSD if the person switches it on; then how a model is shared with the card
    const usable = s.runtime.backend === 'vulkan' && p.vram > 0;
    const seg = (n, title, desc, ...right) => el('div', { class: 'row lm-row lm-seg' }, el('span', { class: 'lm-n', textContent: String(n) }), el('div', { class: 'meta-col' }, el('div', { class: 'name', textContent: title }), el('div', { class: 'desc', textContent: desc })), el('div', { class: 'right' }, ...right));
    const dead = (label) => el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: false, disabled: true, 'aria-label': label }));
    const stacked = (r) => { r.classList.add('lm-stack'); return r; }; // on a narrow screen the choice goes under its words, not beside them
    const cardOn = usable && s.runtime.useGpu;
    const ssdOn = s.runtime.ssd?.on === true;
    const ssdSwitch = el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: ssdOn, 'aria-label': 'Use the SSD too (experimental)', onchange: (e) => act('/settings', 'POST', { useSsd: e.target.checked }) }));
    const share = usable ? s.runtime.modelShare ?? 'auto' : 'auto';
    const choice = (value, name, line) => el('label', { class: 'lm-choice' },
      el('input', { type: 'radio', name: 'lm-share', value, checked: share === value, disabled: !usable, onchange: () => act('/settings', 'POST', { modelShare: value }) }),
      el('span', { class: 'meta-col' }, el('span', { class: 'name', textContent: name }), el('span', { class: 'desc', textContent: line })));
    const SHARE = 'Share a model with the graphics card';
    host.append(el('div', { class: 'lm-sub', textContent: 'Memory and performance' }),
      el('div', { class: 'desc', textContent: 'Bunny fills your graphics card first, then memory, then the SSD if you turn it on.' }),
      el('div', { class: 'group lm-group lm-tint', 'data-group': 'memory' },
        usable ? seg(1, 'Graphics card', `${p.gpuName ?? 'Graphics card'}, ${Math.round(p.vram / GB)} GB. ${s.runtime.useGpu ? 'On: used first when the model fits.' : 'Off: models start in memory.'}`, el('label', { class: 'switch' }, sw))
          : seg(1, 'Graphics card', p.unusedCard ? `${p.unusedCard}. Bunny can't use this card for models, so they run in memory.` : 'No separate graphics card. Models run in memory.', dead('Use graphics card, not available')),
        seg(2, 'Memory', cardOn ? "What doesn't fit on the card goes here." : 'Models run here.'),
        seg(3, 'Use the SSD too (experimental)', 'It can help big models start. May be much slower, and reads the SSD a lot while answering. Models that need the SSD answer without tools.', ssdSwitch)),
      ...(ssdOn ? [el('div', { class: 'lm-card warn lm-ssd-note', textContent: "A model about as large as this PC's memory or larger is very slow: answers can take many minutes, the disk works hard and the PC may stutter. It needs an SSD, not a hard disk or USB drive. Bunny checks the file when the model starts, so don't change it while it runs." })] : []),
      el('div', { class: 'group lm-group lm-share lm-tint', role: 'radiogroup', 'aria-label': SHARE },
        el('div', { class: 'lm-share-head' }, el('div', { class: 'name', textContent: SHARE }), usable ? null : el('div', { class: 'desc', textContent: 'Needs a separate graphics card.' })),
        choice('auto', 'Automatic (default)', 'Bunny decides how to split the model between your graphics card and memory.'),
        choice('layers', 'Split by layers (experimental)', 'Puts as many layers of the model on the card as fit; the rest run from memory.'),
        choice('experts', 'Experts in memory (experimental)', 'For mixture-of-experts models: the shared part stays on the card and the experts sit in memory. Other models are split by layers, like the choice above.')),
      el('div', { class: 'desc lm-takes' }, el('div', { textContent: 'A model that fits on the card or in memory never uses the SSD.' }), el('div', { textContent: 'Takes effect the next time a model starts.' })),
      el('div', { class: 'group lm-group lm-tint' },
        row('Keep my PC responsive', 'Bunny runs the model politely so your other apps stay quick. Turn off only if answers are too slow.', el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: s.runtime.keepResponsive !== false, 'aria-label': 'Keep my PC responsive', onchange: (e) => act('/settings', 'POST', { keepResponsive: e.target.checked }) }))),
        stacked(row('Stop after idle', 'Frees memory when you stop chatting', idle))));
    if (s.running?.note) host.append(el('div', { class: 'desc lm-note', role: 'status', textContent: s.running.note }));
    if (s.running) host.append(el('div', { class: 'lm-running-line' }, el('small', { class: 'desc', textContent: `Stops by itself after ${IDLE_LABEL[s.runtime.idleMinutes].toLowerCase()} idle` }), button('Stop now', () => act('/stop'), 'btn')));
    host.append(el('div', { class: 'lm-sub', textContent: 'Models' }));
    host.append(el('div', { class: 'group lm-group lm-models' }, ...s.models.map(modelRow)));
    // a searched download that is running, paused (also after a restart) or has stopped: the same plain row and buttons as a listed model
    for (const f of status.found ?? []) {
      const id = { id: f.id };
      const acts = f.state === 'downloading' ? [button('Pause', () => act('/pause', 'POST', id), 'btn'), button('Cancel', () => act('/cancel', 'POST', id), 'btn')]
        : [button(f.state === 'error' ? 'Try again' : 'Resume', () => act('/resume', 'POST', id), 'btn btn-primary'), button('Cancel', () => act('/cancel', 'POST', id), 'btn')];
      host.append(el('div', { class: 'group lm-group' }, el('div', { class: 'lm-model', 'data-found-download': f.id }, el('div', { class: 'lm-head' }, el('div', { class: 'lm-l' }, el('b', { textContent: f.name }),
        el('div', { class: 'lm-meta' }, el('span', { class: 'tag', textContent: gb(f.size) }), el('span', { class: 'tag nt', textContent: 'Not tested by Bunny' }))), el('div', { class: 'lm-acts' }, ...acts)),
        el('div', { class: 'lm-prog', role: 'progressbar', 'aria-valuenow': Math.round((f.done / f.size) * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, el('i', { style: `width:${Math.round((f.done / f.size) * 100)}%` })),
        f.error ? el('small', { class: 'lm-err', textContent: f.error }) : el('small', { class: 'desc', textContent: `${f.state === 'paused' ? 'Paused at ' : ''}${gb(f.done)} of ${gb(f.size)}${f.state === 'paused' ? '. Picks up where it stopped.' : ''}` }))));
    }
    if (!places.loaded()) { // no places view (test mode, or a page that is not the window): the one plain row, with no path
      const dl = typeof window !== 'undefined' ? (window.bunnyDesktop ?? window.parent?.bunnyDesktop) : null;
      const used = s.usedBytes ? `${gb(s.usedBytes)} used` : 'Nothing downloaded yet';
      host.append(el('div', { class: 'group lm-group' }, dl?.localModels
        ? row('Where models are kept', "Bunny's own folder", el('span', { class: 'tag', textContent: used }),
          button('Show in folder', async () => { try { const r = await dl.localModels.showFolder(); if (r && !r.ok) { notice = r.message; paint(); } } catch { notice = 'The folder could not be opened.'; paint(); } }, 'btn'))
        : row('Where models are kept', `Bunny's own folder. ${used}. To open it, use the Bunny window.`)));
    }
    if (!isDevicePage() && !s.fake && places.loaded()) host.append(search.el);
    host.append(places.el);
    host.append(el('div', { class: 'desc lm-foot', textContent: 'Chats with a model on this PC never leave it. Downloads come only from Hugging Face and GitHub. Setting up, downloading, deleting, starting and stopping models can be done only in this window, not from a phone or another PC.' }));
    host.append(el('div', { class: 'group lm-group lm-remove-row' }, row('Remove Bunny local', 'Deletes the program, every downloaded model and the cache', button('Remove…', () => { removing = true; paint(); }, 'btn btn-danger'))));
  }

  function removeCard() {
    const ready = status.models.filter((m) => m.state === 'ready');
    const total = ready.reduce((n, m) => n + m.size, 0);
    return el('div', { class: 'lm-card warn', 'data-card': 'remove' },
      el('b', { textContent: 'Remove Bunny local?' }),
      el('div', { class: 'desc', textContent: `This deletes the program and ${ready.length} downloaded model${ready.length === 1 ? '' : 's'} (${gb(total)}). You can set it up and download them again later.` }),
      ...places.whereDownloads().map((w) => el('div', { class: 'desc lm-where', textContent: `${gb(w.bytes)} in ${w.folder}` })),
      el('div', { class: 'desc', textContent: 'Only files Bunny downloaded are deleted, and only if they are still the file it saved. Your own model files and the folders you added are never touched.' }),
      el('div', { class: 'lm-acts' }, button('Remove everything', async () => { removing = false; await act('', 'DELETE'); }, 'btn btn-danger'), button('Keep it', () => { removing = false; paint(); }, 'btn btn-primary')));
  }

  return { refresh: async () => { await refresh(); await places.refresh(); } };
}
