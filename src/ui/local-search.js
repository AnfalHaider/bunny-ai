// LOCAL-MODELS section 16: search Hugging Face for more models. The window's alone. Only the words typed (or a pasted link) are sent; nothing from Hugging Face is HTML.
// A result is "Not tested by Bunny"; Download shows the warning first, then asks where to save when no folder is chosen. Other sizes come from the same repository.
const GB = 1024 ** 3;
const gb = (n) => `${(n / GB).toFixed(1)} GB`;
const BADGE = { fits: 'ok', 'fits-gpu': 'ok', tight: 'tight', slow: 'slow', 'too-big': 'big' };
const SHORT = { fits: 'Fits', 'fits-gpu': 'Fits', tight: 'Tight', slow: 'Slower', 'too-big': 'Too big' }; // the same short words as the listed rows; the sentence stands once, on the line below

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.includes('-') || k === 'role') n.setAttribute(k, String(v)); else if (k === 'class') n.className = v; else n[k] = v;
  }
  for (const kid of kids) if (kid != null) n.append(kid);
  return n;
}

/**
 * @param {object} o
 * @param {(path:string, body:object)=>Promise<any>} o.post   window-only POST under /api/local-models
 * @param {boolean} o.hasFolder                              whether a download folder has been chosen (else Download asks)
 * @param {object|null} o.bridge                             the desktop bridge (folder dialog), when this is the window
 * @param {()=>void} o.onChanged                             a download started: the page reads the status again
 */
export function mountSearch({ post, bridge = null, hasFolder = () => false, onChanged = () => {} }) {
  const host = el('div', { class: 'lm-search' });
  let text = ''; let busy = false; let out = null; let error = ''; let showBig = false;
  const sizes = new Map(); // key -> { busy, results, note }
  let warnKey = null; let chooseKey = null; let started = '';

  const button = (label, onclick, cls = 'btn', extra = {}) => el('button', { type: 'button', class: cls, textContent: label, onclick, ...extra });

  async function run() {
    const q = text.trim();
    if (!q || busy) return;
    busy = true; error = ''; out = null; warnKey = null; chooseKey = null; sizes.clear(); started = ''; paint();
    try { out = await post('search', { text: q }); } catch (err) { error = err.message ?? 'The search did not work.'; }
    busy = false; paint();
  }
  async function more(key) {
    const s = sizes.get(key) ?? { busy: false, results: null, note: null };
    if (s.results || s.busy) return;
    sizes.set(key, { ...s, busy: true }); paint();
    try { const r = await post('search/sizes', { key }); sizes.set(key, { busy: false, results: r.results, note: r.note }); } catch (err) { sizes.set(key, { busy: false, results: [], note: null, error: err.message }); }
    paint();
  }
  async function download(key, extra = {}) {
    try {
      await post('search/download', { key, confirmed: true, ...extra });
      warnKey = null; chooseKey = null; started = key; error = ''; onChanged();
    } catch (err) {
      if (err.code === 'place.chooseFolder') { chooseKey = key; warnKey = null; } else error = err.message ?? 'That did not work.';
    }
    paint();
  }
  const warnCard = (r) => el('div', { class: 'lm-card warn', 'data-card': 'found-warning', role: 'alertdialog', 'aria-label': r.warning.title },
    el('b', { textContent: r.warning.title }),
    el('ul', { class: 'lm-warn-list' }, ...r.warning.bullets.map((t) => el('li', { textContent: t }))),
    el('div', { class: 'desc', textContent: r.warning.line }),
    el('div', { class: 'lm-acts' }, button('Download', () => download(r.key), 'btn'), button('Cancel', () => { warnKey = null; paint(); }, 'btn btn-primary')));
  const chooseCard = (r) => el('div', { class: 'lm-card', 'data-card': 'choose-folder' },
    el('b', { textContent: 'Where should this model be saved?' }),
    el('div', { class: 'desc', textContent: "Models are large. Choose a folder on the drive you want them on, or keep them in Bunny's own folder on drive C:." }),
    el('div', { class: 'lm-acts' },
      bridge ? button('Choose a folder', async () => { try { await bridge.chooseDownloadFolder(); } catch { /* closed */ } await download(r.key); }, 'btn btn-primary') : null,
      button("Keep in Bunny's folder (drive C:)", () => download(r.key, { useDefault: true })),
      button('Not now', () => { chooseKey = null; paint(); })));

  // a result carries the same plain words wherever it is shown; the warning text comes from the server's own wording
  function result(r, { inner = false } = {}) {
    const meta = el('div', { class: 'lm-meta' },
      el('span', { class: `lm-fit ${BADGE[r.fit] ?? 'ok'}`, textContent: r.tooBig ? 'Too big' : SHORT[r.fit] ?? 'Fits' }),
      r.uncensored ? el('span', { class: 'tag unc', textContent: 'Uncensored' }) : null,
      el('span', { class: 'tag', textContent: gb(r.size) }), el('span', { class: 'tag', textContent: `by ${r.uploader}` }), el('span', { class: 'tag', textContent: r.licence }),
      el('span', { class: 'tag nt', textContent: 'Not tested by Bunny' }), el('span', { class: 'tag', textContent: 'Chat only' }));
    const acts = el('div', { class: 'lm-acts' }, started === r.key ? el('span', { class: 'tag lm-ready', textContent: 'Downloading: see the list above' }) : button('Download', () => { warnKey = r.key; chooseKey = null; paint(); }, 'btn btn-primary', { disabled: r.tooBig || !r.canDownload, 'aria-label': `Download ${r.name}` }));
    const lines = [];
    if (r.original) lines.push(el('small', { class: 'desc', textContent: `Original: ${r.original} (as the uploader says)` }));
    if (r.fitText && !r.tooBig) lines.push(el('small', { class: 'desc', textContent: `${r.fitText.replace(/[.\s]+$/, '')}. This is an estimate until the file is here.` }));
    if (warnKey === r.key && r.warning) lines.push(warnCard(r)); else if (chooseKey === r.key) lines.push(chooseCard(r));
    const s = sizes.get(r.key);
    const node = el('div', { class: `lm-model${r.tooBig ? ' dis' : ''}`, 'data-found': r.key }, el('div', { class: 'lm-head' }, el('div', { class: 'lm-l' }, el('b', { textContent: r.name }), meta), acts), ...lines);
    if (!inner) {
      const d = el('details', { class: 'os' }, el('summary', { textContent: 'Other sizes' }));
      d.addEventListener('toggle', () => { if (d.open) more(r.key); });
      if (s?.busy) d.append(el('div', { class: 'desc', role: 'status', textContent: 'Looking…' }));
      else if (s?.note === 'offline') d.append(el('div', { class: 'desc', role: 'alert', textContent: 'No connection to Hugging Face. Your downloaded models still work.' }));
      else if (s?.results) d.append(el('div', { class: 'sizes' }, ...s.results.map((x) => result(x, { inner: true }))));
      if (s) d.open = true;
      node.append(d);
    }
    return node;
  }

  function paint() {
    host.replaceChildren();
    const input = el('input', { type: 'search', value: text, placeholder: 'Search by name, or paste a Hugging Face link', 'aria-label': 'Search Hugging Face for more models', oninput: (e) => { text = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') run(); } });
    host.append(el('div', { class: 'lm-sub', textContent: 'From Hugging Face' }), el('div', { class: 'row lm-row sbox' }, input, button('Search', run, 'btn btn-primary', { disabled: busy })),
      el('small', { class: 'desc', textContent: 'Searching starts when you press Enter or Search. Only the words you type are sent to Hugging Face.' }));
    if (error) host.append(el('div', { class: 'lm-err', role: 'alert', textContent: error }));
    if (busy) { host.append(el('div', { class: 'desc', role: 'status', textContent: 'Searching Hugging Face…' })); return; }
    if (!out) return;
    if (out.note === 'offline') { host.append(el('div', { class: 'lm-card warn', role: 'alert' }, el('b', { textContent: 'No connection to Hugging Face. Your downloaded models still work.' }), el('div', { class: 'desc', textContent: 'Check your internet connection and search again.' }), button('Try again', run))); return; }
    if (out.note === 'busy') { host.append(el('div', { class: 'desc', role: 'status', textContent: 'Hugging Face is busy. Try again in a minute.' })); return; }
    if (!out.results.length) { host.append(el('div', { class: 'lm-card', role: 'status' }, el('b', { textContent: `Nothing found for "${text.trim()}"` }), el('div', { class: 'desc', textContent: 'Try other words, or paste a repository name or link.' }))); return; }
    const fits = out.results.filter((r) => !r.tooBig); const big = out.results.filter((r) => r.tooBig);
    if (out.note === 'nothing-fits' && !showBig) {
      host.append(el('div', { class: 'lm-card', role: 'status' }, el('b', { textContent: 'Nothing here fits this PC. Try a smaller model or other words.' }), el('div', { class: 'desc', textContent: `${big.length} result${big.length === 1 ? ' was' : 's were'} left out as too big. They are shown last, marked, if you ask.` }), button('Show them anyway', () => { showBig = true; paint(); })));
      return;
    }
    host.append(el('div', { class: 'group lm-group' }, ...[...fits, ...(showBig || fits.length ? big : [])].map((r) => result(r))));
  }
  paint();
  return { el: host, paint };
}
