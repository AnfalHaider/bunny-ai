// The Workbench side of the chat page: the session overview rail, the terminal tabs and the artifact list and viewer.
// Moved out of chat.js unchanged; what they share with the page (its state and a few helpers) is handed in once.
import { getJSON, sendJSON, terminalRead, terminalKill } from './api.js';
import { renderMarkdown } from './markdown.js';
import { chartSpec, renderChart } from './chart.js';
import { resolveArtifact, htmlDocument, printDocument, PRINT_SANDBOX } from './artifact-content.js';
import { reachable } from './browser-pane.js';
import { askConfirm } from './confirm.js';
import { contextPartCount, openContextView } from './project-context.js';
import { loadView, openViewRead } from './folder-rules-ui.js';
import { JOBS, whyPicked } from './model-abilities.js';
import { deviceLevel, isDevicePage } from './browser-mode.js';

export function createWorkbench({ $, state, element, button, icon, say, flashStatus, projectName, showSettingsSection, currentView, openView, syncPaneButtons }) {
  // a signed-in device below Everything may not change or delete an artifact (the server refuses it), so those actions are not offered there
  let mayChangeArtifacts = !isDevicePage();
  if (!mayChangeArtifacts) deviceLevel().then((level) => { mayChangeArtifacts = level === 'everything'; });
  // ---- the one Workbench button and its named tabs (R5) ----
  // chat.js wires every [data-view] to openView and marks the open one; here that mark becomes the tab's "selected" and the button's "pressed".
  const BENCH = 'bunny.bench.tab';
  function bindBench() {
    const list = $('wb-tabs');
    const opener = $('rail-toggle');
    if (!list || !opener) return;
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const sync = () => {
      const on = tabs.find((t) => t.classList.contains('is-active'));
      for (const t of tabs) {
        t.removeAttribute('aria-pressed');
        t.setAttribute('aria-selected', String(t === on));
        t.tabIndex = t === (on ?? tabs[0]) ? 0 : -1;
      }
      opener.setAttribute('aria-pressed', String(Boolean(on)));
      opener.classList.toggle('is-active', Boolean(on));
      opener.title = on ? 'Close the Workbench' : 'Open the Workbench';
      if (on) { localStorage.setItem(BENCH, on.dataset.view); on.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }
    };
    new MutationObserver(sync).observe(list, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed'] });
    // a press on the tab already showing keeps it (openView would close the panel)
    list.addEventListener('click', (e) => { if (e.target.closest('[role="tab"]')?.dataset.view === currentView()) e.stopPropagation(); }, true);
    list.addEventListener('keydown', (e) => {
      const at = tabs.indexOf(e.target);
      if (at < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const shown = tabs.filter((t) => !t.hidden);
      const i = shown.indexOf(e.target);
      const next = e.key === 'Home' ? shown[0] : e.key === 'End' ? shown.at(-1) : shown[(i + (e.key === 'ArrowRight' ? 1 : -1) + shown.length) % shown.length];
      next.focus();
      next.click();
    });
    opener.addEventListener('click', () => {
      if (currentView()) { openView(null); return; }
      const last = tabs.find((t) => t.dataset.view === localStorage.getItem(BENCH) && !t.hidden);
      (last ?? tabs[0]).click();
    });
    // Artifacts can be switched off in Abilities: its tab goes with the sidebar row
    const row = $('artifacts-toggle');
    const tab = tabs.find((t) => t.dataset.view === 'artifacts');
    if (row && tab) new MutationObserver(() => { tab.hidden = row.hidden; }).observe(row, { attributes: true, attributeFilter: ['hidden'] });
    sync();
  }
  bindBench();

  // Several terminals a chat. Each is { id, chat, n }; a chat shows only its own. chat is null before a new chat is saved.
  state.terminals = [];
  const picked = new Map(); // the tab last shown in each chat
  const chatKey = () => state.sessionId ?? null;
  const ownTerminals = () => state.terminals.filter((t) => t.chat === chatKey());
  // whatever types into "the terminal" (the input box, Run and open) reaches this chat's, never another's
  Object.defineProperty(state, 'terminalId', {
    configurable: true,
    get: () => (ownTerminals().find((t) => t.id === picked.get(chatKey())) ?? ownTerminals().at(-1))?.id ?? null,
  });
  state.adoptTerminals = (sessionId) => {
    for (const t of state.terminals.filter((x) => x.chat === null)) {
      t.chat = sessionId;
      if (picked.get(null) === t.id) picked.set(sessionId, t.id);
      sendJSON('/api/terminal/adopt', 'POST', { id: t.id, sessionId }).catch(() => {});
    }
    picked.delete(null);
    state.terminalChat = sessionId;
  };

  function terminalNote(text) {
    const note = $('terminal-note');
    if (note) { note.textContent = text; note.hidden = !text; }
  }

  let opening = null; // opening the pane asks twice in a row; only one shell starts
  async function terminalStart({ fresh = false } = {}) {
    state.terminalChat = chatKey();
    if (!fresh && state.terminalId) { terminalPoll(); return; }
    if (!fresh && opening) return opening;
    const run = (async () => {
      const chat = chatKey();
      try {
        // No folder set: the server starts the shell in its own working folder.
        const cwd = (chat ? state.session?.folder : null) ?? state.pendingFolder?.folder ?? undefined;
        const { id } = await sendJSON('/api/terminal/create', 'POST', { shell: 'powershell.exe', cwd, rows: 40, cols: 120, ...(chat ? { sessionId: chat } : {}) });
        const taken = new Set(state.terminals.filter((t) => t.chat === chat).map((t) => t.n));
        let n = 1; while (taken.has(n)) n += 1;
        state.terminals.push({ id, chat, n });
        picked.set(chat, id);
        state.terminalView = 'shell';
        terminalNote('');
      } catch (err) {
        if (err.code === 'terminal.limit') terminalNote(err.message);
        else $('error').textContent = `Terminal failed: ${err.message}`;
      }
      terminalPoll();
    })();
    opening = run;
    try { await run; } finally { if (opening === run) opening = null; }
  }

  async function terminalPoll() {
    clearTimeout(state.terminalPoll); // one loop, however often this is asked
    const output = $('terminal-output');
    const chat = chatKey();
    if (chat !== state.terminalChat) {
      // another chat: its own terminals, one started for it if the Terminal tab is showing
      state.terminalChat = chat;
      state.terminalView = 'shell';
      terminalNote('');
      if (output) output.textContent = '';
      if (!state.terminalId && currentView() === 'terminal') { terminalStart(); return; }
    }
    const id = state.terminalId;
    try {
      // Programs the AI started in this chat get a tab each beside the shells.
      const programs = chat ? await getJSON(`/api/processes?sessionId=${chat}`).catch(() => []) : [];
      if (chat !== chatKey()) throw new Error('moved');
      renderTerminalTabs(programs);
      const view = state.terminalView ?? 'shell';
      const atBottom = !output || output.scrollHeight - output.scrollTop - output.clientHeight < 40;
      let text;
      if (view !== 'shell') {
        const log = await getJSON(`/api/processes/${view}/log`);
        text = `> ${log.command}\n${log.output}${log.running ? '' : `\n[finished, exit code ${log.exitCode}]`}`;
      } else if (id) {
        text = (await terminalRead(id).catch((err) => { state.terminals = state.terminals.filter((t) => t.id !== id); throw err; })).text;
      } else text = 'No terminal open. Press ＋ to start one.';
      if (output && chat === chatKey() && id === state.terminalId) {
        output.textContent = text;
        // Follow new output, unless the person scrolled up to read.
        if (atBottom) output.scrollTop = output.scrollHeight;
      }
    } catch {
      // the terminal or program ended, or another chat was opened meanwhile
    }
    clearTimeout(state.terminalPoll);
    state.terminalPoll = setTimeout(terminalPoll, 1000);
  }

  /** Tabs above the terminal: the shell, and each program the AI started here. */
  function renderTerminalTabs(programs) {
    const host = $('terminal-tabs');
    if (!host) return;
    const view = state.terminalView ?? 'shell';
    if (view !== 'shell' && !programs.some((p) => p.id === view)) state.terminalView = 'shell';
    host.hidden = false;
    const shell = (state.terminalView ?? 'shell') === 'shell';
    $('terminal-input')?.closest('.terminal-input-row')?.toggleAttribute('hidden', !shell || !state.terminalId);
    const own = ownTerminals();
    const key = JSON.stringify([state.terminalView ?? 'shell', state.terminalId, own.map((t) => t.id), programs.map((p) => [p.id, p.running])]);
    if (host.dataset.key === key) return;
    host.dataset.key = key;
    const again = () => { host.dataset.key = ''; terminalPoll(); };
    const tab = (on, label, choose, running) => {
      const b = button(label, {
        className: `terminal-tab${on ? ' is-active' : ''}`, role: 'tab', 'aria-selected': String(on), title: label,
        onclick: () => { choose(); again(); },
      });
      if (running !== undefined) b.prepend(element('span', { className: `dot${running ? '' : ' is-off'}`, 'aria-hidden': 'true' }));
      return b;
    };
    host.replaceChildren();
    for (const t of own) {
      host.append(tab(shell && state.terminalId === t.id, `Terminal ${t.n}`, () => { picked.set(chatKey(), t.id); state.terminalView = 'shell'; if ($('terminal-output')) $('terminal-output').textContent = ''; }),
        button('×', { className: 'ghost sm terminal-close', 'aria-label': `Close Terminal ${t.n}`, title: `Close Terminal ${t.n}`, onclick: () => { closeTerminal(t.id); again(); } }));
    }
    for (const p of programs) {
      host.append(tab(state.terminalView === p.id, `${say('terminal.ai')}: ${p.command.slice(0, 40)}`, () => { state.terminalView = p.id; }, p.running));
      if (p.running && (state.terminalView ?? 'shell') === p.id) {
        host.append(button(say('terminal.stop'), {
          className: 'ghost sm terminal-stop', 'aria-label': `Stop ${p.command}`,
          onclick: async () => { await sendJSON(`/api/processes/${p.id}/stop`, 'POST').catch((err) => flashStatus(`The program did not stop: ${err?.message ?? 'the request failed'}. It is still running.`, 12000)); host.dataset.key = ''; }, // POLISH S4: the Stop button stays while it runs
        }));
      }
    }
  }

  /** Closing a tab ends that shell only. */
  function closeTerminal(id) {
    terminalKill(id).catch(() => {});
    const own = ownTerminals();
    const at = own.findIndex((t) => t.id === id);
    state.terminals = state.terminals.filter((t) => t.id !== id);
    const next = own[at + 1] ?? own[at - 1];
    if (next) picked.set(chatKey(), next.id);
    terminalNote('');
    if ($('terminal-output')) $('terminal-output').textContent = '';
  }

  function terminalStop() {
    if (state.terminalId) closeTerminal(state.terminalId);
  }

  /**
   * Paint the session rail: where this chat runs, its context, its connectors
   * and its outputs. Hidden by default; the topbar toggle opens it.
   */
  function renderRail() {
    const rail = $('rail');
    const toggle = $('rail-toggle');
    if (!rail || !toggle) return;
    // The artifact panel takes the same right edge, so the rail steps aside.
    const open = state.railOpen && !state.artifactOpen && !state.sidePaneOpen;
    rail.hidden = !open;
    syncPaneButtons();
    if (!open) return;

    const projectRow = $('rail-project');
    const project = state.session?.projectId ? projectName(state.session.projectId) : '';
    projectRow.replaceChildren(element('span', {
      className: project ? 'rail-value' : 'rail-empty',
      textContent: project || say('rail.noProject'),
    }));
    renderRailDetails();
    paintGiven().catch(() => {});

    const connectors = $('rail-connectors');
    connectors.replaceChildren();
    if (!state.mcpServers.length) {
      connectors.append(element('div', { className: 'rail-empty', textContent: say('rail.noConnectors') }));
    } else {
      for (const s of state.mcpServers) {
        const row = element('div', { className: 'rail-row' });
        row.append(element('span', { className: s.enabled ? 'dot' : 'dot off', role: 'img', 'aria-label': s.enabled ? 'Enabled' : 'Disabled' }));
        row.append(element('span', { className: 'rail-value', textContent: s.name }));
        connectors.append(row);
      }
    }

    const outputs = $('rail-outputs');
    outputs.replaceChildren();
    const sessionArtifacts = state.artifacts.filter((a) => a.sessionId === state.sessionId);
    if (!sessionArtifacts.length) {
      outputs.append(element('div', { className: 'rail-empty', textContent: say('rail.noOutputs') }));
    } else {
      for (const a of sessionArtifacts) {
        const row = element('button', {
          type: 'button', className: 'rail-row link', 'aria-label': `${say('rail.openOutputs')}: ${a.givenName ?? a.title}`,
        });
        row.append(element('span', { className: 'rail-value', textContent: a.givenName ?? a.title }));
        row.append(element('span', { className: 'tag', textContent: a.kind }));
        row.addEventListener('click', () => { if (!state.artifactOpen) toggleArtifacts(); showArtifact(a.id); });
        outputs.append(row);
      }
    }
  }

  /** TB11, MB20: what goes to the model besides the messages, each with a View of the exact text. Shown only when there is something. */
  async function paintGiven() {
    const section = $('rail-given-section');
    if (!section) return;
    const sid = state.sessionId;
    const [parts, rules] = sid && !state.incognito
      ? await Promise.all([state.session?.projectId ? contextPartCount(sid) : null, loadView(sid).catch(() => null)])
      : [null, null];
    if (sid !== state.sessionId) return; // another chat was opened meanwhile
    const followed = rules?.trusted && rules.enabled && rules.chatSwitch !== false ? rules.files.filter((f) => !['waiting', 'off'].includes(f.state)).length : 0;
    const row = (label, name, view) => element('div', { className: 'rail-row' },
      element('span', { className: 'rail-value', textContent: label }), button('View', { className: 'ghost sm', 'aria-label': `View ${name}`, onclick: view }));
    $('rail-given').replaceChildren(...[
      parts === null ? null : row(`Project context: ${parts} part${parts === 1 ? '' : 's'}`, 'the project context', () => openContextView({ sessionId: sid, onChange: () => renderRail() })),
      followed ? row(`${followed} instruction file${followed === 1 ? '' : 's'} followed`, 'the instruction files', () => openViewRead(sid)) : null,
    ].filter(Boolean));
    section.hidden = !$('rail-given').children.length;
  }

  /** The Session pane's facts: where, which model and why, permissions, context and cost, running programs. Only what is known. */
  function renderRailDetails() {
    const put = (id, text) => { const node = $(id); if (node) node.textContent = text; };
    const folder = (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder ?? null;
    const branch = (state.sessionId ? state.session?.branch : null) ?? state.pendingFolder?.branch ?? null;
    put('rail-folder', folder ? folder.split(/[\\/]/).filter(Boolean).pop() : 'No folder');
    $('rail-folder')?.setAttribute('title', folder ?? '');
    put('rail-branch', branch ?? (folder ? 'Not a git folder' : 'No branch'));
    const picked = state.selected;
    put('rail-model', picked ? picked.model : 'No model chosen');
    const autoPick = state.modelAuto && state.autoPick;
    const why = $('rail-why-row');
    if (why) { why.hidden = !autoPick; if (autoPick) put('rail-why', `Auto picked this for ${JOBS[state.lastJob]?.label?.toLowerCase() ?? 'this job'}${whyPicked(autoPick, state.lastJob) ? `: ${whyPicked(autoPick, state.lastJob)}` : ''}`); }
    const modes = { smart: 'Smart', ask: 'Manual', accept: 'Accept edits', plan: 'Plan', auto: 'Auto' };
    const mode = (state.sessionId ? state.session?.permissionMode : state.pendingMode) ?? state.settings?.defaultPermissionMode ?? 'smart';
    put('rail-mode', modes[mode] ?? mode);
    put('rail-effort', ((state.sessionId ? state.session?.effort : state.pendingEffort) ?? state.settings?.defaultEffort ?? 'medium').replace(/^./, (c) => c.toUpperCase()));
    const ctx = state.session?.context;
    put('rail-tokens', ctx ? `${ctx.used.toLocaleString()} of ${ctx.limit.toLocaleString()}` : 'none yet');
    put('rail-messages', String(state.session?.messages?.length ?? state.messages.filter((m) => !m.local).length));
    // programs the AI left running (from the same list the Terminal pane uses)
    const running = $('rail-running');
    if (running && state.sessionId) {
      getJSON(`/api/processes?sessionId=${encodeURIComponent(state.sessionId)}`).then((list) => {
        running.replaceChildren();
        const live = list.filter((p) => p.running);
        if (!live.length) { running.append(element('div', { className: 'rail-empty', textContent: 'Nothing running.' })); return; }
        for (const p of live) {
          const row = element('div', { className: 'rail-row' }, element('span', { className: 'dot', role: 'img', 'aria-label': 'Running' }), element('span', { className: 'rail-value', textContent: p.command }));
          row.append(button('Stop', { className: 'ghost small', onclick: async () => { await sendJSON(`/api/processes/${p.id}/stop`, 'POST'); renderRailDetails(); } }));
          running.append(row);
        }
      }).catch(() => {});
    }
  }

  async function loadArtifacts() {
    // Every artifact, from every chat; the list groups this chat's first.
    state.artifacts = await getJSON('/api/artifacts');
    $('artifact-count').textContent = String(state.artifacts.length);
    renderArtifactList();
    // cards already in the chat take the person's own name, or give it back
    for (const card of document.querySelectorAll('.artifact-card[data-artifact]')) {
      const a = state.artifacts.find((x) => x.id === card.dataset.artifact);
      const title = card.querySelector('.artifact-card-title');
      if (a && title) { title.textContent = a.givenName ?? card.dataset.title; card.querySelector('button')?.setAttribute('aria-label', `Open ${title.textContent}`); }
    }
  }

  const ARTIFACT_KIND = { html: { label: 'Page', mark: '</>' }, code: { label: 'Code', mark: '{ }' }, markdown: { label: 'Document', mark: '¶' } };
  const ICON = {
    back: '<path d="M15 6l-6 6 6 6"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2M7 14h10v6H7z"/>',
    star: '<path d="M12 4l2.4 5 5.6.6-4.2 3.8 1.2 5.6L12 16.3 7 19l1.2-5.6L4 9.6l5.6-.6z"/>',
    edit: '<path d="M4 20h4l10-10-4-4L4 16zM13.5 6.5l4 4"/>',
    trash: '<path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  };
  function iconButton(name, label, onClick, extra = {}) {
    const b = button('', { className: 'icon-btn', 'aria-label': label, title: label, ...extra });
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
    b.addEventListener('click', onClick);
    return b;
  }
  /** A ⋯ button with its menu: arrows move, Escape and a press outside close it. */
  function actionMenu(label, entries) {
    const wrap = element('div', { className: 'artifact-actions wb-menu-wrap' });
    const menu = element('div', { className: 'menu down wb-menu', role: 'menu', hidden: true });
    const opener = button('⋯', { className: 'icon-btn', 'aria-label': label, title: label, 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
    const close = (focus) => {
      menu.hidden = true;
      opener.setAttribute('aria-expanded', 'false');
      document.removeEventListener('click', outside, true);
      if (focus) opener.focus();
    };
    function outside(e) { if (!wrap.contains(e.target)) close(); }
    for (const [text, run, tone] of entries) {
      const item = button('', { className: `menu-item${tone ? ` ${tone}` : ''}`, role: 'menuitem' });
      item.append(element('span', { className: 'label', textContent: text }));
      item.addEventListener('click', () => { close(true); run(); });
      if (tone === 'danger') menu.append(element('hr'));
      menu.append(item);
    }
    opener.addEventListener('click', () => {
      if (!menu.hidden) { close(); return; }
      menu.hidden = false;
      opener.setAttribute('aria-expanded', 'true');
      document.addEventListener('click', outside, true);
      menu.firstElementChild?.focus();
    });
    wrap.addEventListener('keydown', (e) => {
      if (menu.hidden) return;
      if (e.key === 'Escape') { e.stopPropagation(); close(true); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const items = [...menu.querySelectorAll('[role="menuitem"]')];
      items[(items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    });
    wrap.append(opener, menu);
    return wrap;
  }
  function timeAgo(iso) {
    const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    return new Date(iso).toLocaleDateString();
  }

  function renderArtifactList() {
    const host = $('artifact-list');
    host.replaceChildren();
    $('artifacts')?.classList.toggle('is-viewing', Boolean(state.artifact));
    if (!state.artifacts.length) {
      host.append(element('div', { className: 'artifact-empty' },
        element('p', { className: 'artifact-empty-title', textContent: 'No artifacts yet' }),
        element('p', { className: 'hint', textContent: 'Use “Save as artifact” on a reply to keep it here.' })));
      return;
    }
    host.append(button('All artifacts', { id: 'open-artifacts-page', className: 'ghost small', onclick: () => showSettingsSection('artifacts') }));
    const search = element('input', {
      className: 'input sm artifact-search', type: 'search', placeholder: 'Search artifacts', 'aria-label': 'Search artifacts',
      value: state.artifactQuery ?? '',
    });
    search.addEventListener('input', () => { state.artifactQuery = search.value; paint(); search.focus(); });
    const groups = element('div', { className: 'artifact-groups' });
    host.append(search, groups);

    function row(a) {
      const kind = ARTIFACT_KIND[a.shownKind ?? a.kind] ?? ARTIFACT_KIND.markdown;
      const r = button('', { className: 'artifact-row', 'aria-label': `Open ${a.name ?? a.title}` });
      if (state.artifact?.id === a.id) r.setAttribute('aria-current', 'true');
      r.append(
        element('span', { className: `artifact-thumb thumb-${a.shownKind ?? a.kind}`, 'aria-hidden': 'true' },
          element('span', { className: 'thumb-mark', textContent: kind.mark })),
        element('span', { className: 'artifact-info' },
          element('span', { className: 'artifact-title', textContent: a.name ?? a.title }),
          element('span', { className: 'artifact-meta', textContent: `${kind.label} · v${a.versionCount} · ${timeAgo(a.updatedAt)}${a.starred ? ' · ★' : ''}` }),
          element('span', { className: 'artifact-preview', textContent: a.preview ?? '' })),
      );
      r.addEventListener('click', () => showArtifact(a.id));
      return r;
    }
    function paint() {
      groups.replaceChildren();
      const q = (state.artifactQuery ?? '').trim().toLowerCase();
      const shown = state.artifacts.filter((a) => !q || `${a.name} ${a.title} ${a.preview}`.toLowerCase().includes(q));
      const here = shown.filter((a) => state.sessionId && a.sessionId === state.sessionId);
      const other = shown.filter((a) => !here.includes(a));
      if (here.length) groups.append(element('div', { className: 'artifact-group', textContent: 'This chat' }), ...here.map(row));
      if (other.length) groups.append(element('div', { className: 'artifact-group', textContent: here.length ? 'Other chats' : 'All artifacts' }), ...other.map(row));
      if (!shown.length) groups.append(element('p', { className: 'hint artifact-none', textContent: 'Nothing matches that search.' }));
    }
    paint();
  }

  function closeArtifactView() {
    state.artifact = null;
    $('artifact-view').replaceChildren();
    renderArtifactList();
  }

  function renderArtifactView(artifact, { mode } = {}) {
    const host = $('artifact-view');
    host.replaceChildren();
    $('artifacts')?.classList.add('is-viewing');
    const current = artifact.versions.at(-1);
    const shown = resolveArtifact(current.content, artifact.kind);
    const summary = state.artifacts.find((a) => a.id === artifact.id);
    const kind = ARTIFACT_KIND[shown.kind] ?? ARTIFACT_KIND.markdown;
    // Preview for pages, documents and charts; Code shows the source. Edit is its own mode.
    const view = mode ?? state.artifactMode ?? 'preview';
    state.artifactMode = view === 'edit' ? state.artifactMode : view;

    const refresh = async (updated, nextMode) => {
      state.artifact = updated;
      await loadArtifacts();
      renderArtifactView(updated, { mode: nextMode });
    };

    // ---- header: back, name, kind and version ----
    const head = element('div', { className: 'artifact-head' },
      iconButton('back', 'All artifacts', closeArtifactView, { className: 'icon-btn artifact-back' }),
      element('div', { className: 'artifact-heading' },
        element('h3', { id: 'artifact-title', textContent: summary?.name ?? artifact.title, title: summary?.givenName ?? artifact.title }),
        element('span', { className: 'tag', textContent: `${kind.label} · v${artifact.versions.length}` })));

    const startRename = () => {
      const input = element('input', { className: 'input sm artifact-rename', value: summary?.name ?? artifact.title, maxLength: 120, 'aria-label': 'Artifact name', 'aria-describedby': 'artifact-rename-hint' });
      const form = element('form', { className: 'artifact-rename-form' }, input,
        element('button', { type: 'submit', className: 'btn btn-primary btn-sm', textContent: 'Save' }),
        button('Cancel', { className: 'btn btn-ghost btn-sm', onclick: () => renderArtifactView(artifact, { mode: view }) }),
        element('p', { className: 'hint', id: 'artifact-rename-hint', textContent: 'Leave it empty to use the automatic name.' }));
      form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); renderArtifactView(artifact, { mode: view }); } });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const updated = await sendJSON(`/api/artifacts/${artifact.id}`, 'PATCH', { givenName: input.value });
        await refresh(updated, view);
        renderRail();
      });
      head.replaceWith(form);
      input.focus();
      input.select();
    };

    // ---- toolbar: Preview | Code, version, actions ----
    const bar = element('div', { className: 'artifact-bar' });
    const switcher = element('div', { className: 'mode-switch artifact-switch', role: 'group', 'aria-label': 'View' });
    for (const [id, label] of [['preview', 'Preview'], ['code', 'Code']]) {
      const b = button(label, { className: view === id ? 'is-active' : '', 'aria-pressed': String(view === id) });
      b.addEventListener('click', () => { state.artifactMode = id; renderArtifactView(artifact, { mode: id }); });
      switcher.append(b);
    }
    bar.append(switcher);

    const versions = element('select', { className: 'select quiet artifact-version', 'aria-label': 'Artifact version', hidden: true });
    artifact.versions.forEach((v, index) => {
      versions.append(element('option', { value: String(index), textContent: `v${index + 1} · ${new Date(v.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}` }));
    });
    versions.value = String(artifact.versions.length - 1);
    const restore = button('Restore', { className: 'btn btn-sm', hidden: true });
    versions.addEventListener('change', () => { restore.hidden = Number(versions.value) === artifact.versions.length - 1; });
    restore.addEventListener('click', async () => {
      const updated = await sendJSON(`/api/artifacts/${artifact.id}/restore`, 'POST', { version: Number(versions.value) });
      await refresh(updated, view);
    });
    if (artifact.versions.length > 1) bar.append(versions, restore);

    const stage = element('div', { className: 'artifact-stage' });
    const fullScreen = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else stage.requestFullscreen?.().catch(() => {});
    };
    // SB-2: printed from a sandboxed frame of its own (no same-origin), so a page's scripts and event handlers never run as Bunny.
    const print = () => {
      const frame = element('iframe', { title: summary?.name ?? artifact.title });
      frame.setAttribute('sandbox', PRINT_SANDBOX);
      frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
      frame.srcdoc = printDocument(shown, summary?.name ?? artifact.title);
      document.body.append(frame);
      setTimeout(() => frame.remove(), 120000);
    };
    const star = async () => {
      const updated = await sendJSON(`/api/artifacts/${artifact.id}`, 'PATCH', { starred: !artifact.starred });
      await refresh(updated, view);
    };
    const remove = async () => {
      if (!(await askConfirm({ title: say('confirm.deleteArtifact.title', { name: summary?.name ?? artifact.title }), lines: [say('confirm.deleteArtifact.body')], action: say('confirm.deleteArtifact.go') })).ok) return;
      await sendJSON(`/api/artifacts/${artifact.id}`, 'DELETE');
      state.artifact = null;
      host.replaceChildren();
      await loadArtifacts();
    };
    // WB9: one menu for what can be done with it
    const actions = actionMenu('Artifact menu', [
      ['Full screen', fullScreen],
      // A real URL rather than a blob, so the tab can be shared and reloaded.
      ['Open in browser', () => window.open(`/api/artifacts/${artifact.id}/raw`, '_blank', 'noopener')],
      ['Save or print', print],
      mayChangeArtifacts ? [artifact.starred ? 'Remove from favourites' : 'Add to favourites', star] : null,
      mayChangeArtifacts ? ['Rename', startRename] : null,
      mayChangeArtifacts ? ['Edit', () => renderArtifactView(artifact, { mode: 'edit' })] : null,
      artifact.versions.length > 1 ? ['Versions…', () => { versions.hidden = false; restore.hidden = Number(versions.value) === artifact.versions.length - 1; versions.focus(); }] : null,
      mayChangeArtifacts ? ['Delete', remove, 'danger'] : null,
    ].filter(Boolean));
    bar.append(element('span', { className: 'spacer' }), actions);
    host.append(head, bar, stage);

    // ---- the stage ----
    if (view === 'edit') {
      // Editing appends a version rather than overwriting, so earlier content stays reachable.
      const editor = element('textarea', { className: 'artifact-edit textarea', value: current.content, 'aria-label': 'Artifact content', spellcheck: false });
      const save = button('Save new version', { className: 'btn btn-primary btn-sm' });
      save.addEventListener('click', async () => {
        const updated = await sendJSON(`/api/artifacts/${artifact.id}`, 'PATCH', { content: editor.value });
        await refresh(updated, 'edit');
      });
      const cancel = button('Done', { className: 'btn btn-ghost btn-sm' });
      cancel.addEventListener('click', () => renderArtifactView(artifact, { mode: state.artifactMode ?? 'preview' }));
      stage.classList.add('is-editing');
      stage.append(editor, element('div', { className: 'artifact-edit-bar' }, cancel, save));
      editor.focus();
      return;
    }
    if (view === 'code') {
      const body = element('div', { className: 'artifact-body artifact-code' });
      body.append(renderMarkdown(`\`\`\`${shown.kind === 'html' ? 'html' : shown.lang || ''}\n${shown.body}\n\`\`\``));
      stage.append(body);
      return;
    }
    if (shown.kind === 'html') {
      // Sandboxed: no same-origin, no top navigation. The artifact can run its own
      // scripts but cannot reach the app, its storage or its API.
      const frame = element('iframe', { className: 'artifact-frame', sandbox: 'allow-scripts allow-forms allow-modals', title: summary?.name ?? artifact.title });
      frame.srcdoc = htmlDocument(shown.body);
      stage.append(frame);
    } else if (shown.kind === 'code') {
      const body = element('div', { className: 'artifact-body artifact-code' });
      body.append(renderMarkdown(`\`\`\`${shown.lang}\n${shown.body}\n\`\`\``));
      stage.append(body);
    } else {
      const body = element('div', { className: 'artifact-body' });
      // Data that describes a chart is drawn, not printed.
      const spec = state.settings?.chartsEnabled === false ? null : chartSpec(current.content);
      if (spec) {
        const chart = element('div', { className: 'artifact-chart' });
        chart.append(renderChart(spec));
        body.append(chart);
      } else {
        body.append(renderMarkdown(current.content));
      }
      stage.append(body);
    }
  }

  async function showArtifact(id) {
    const artifact = await getJSON(`/api/artifacts/${id}`);
    state.artifact = artifact;
    if (currentView() !== 'artifacts') openView('artifacts');
    renderArtifactList();
    renderArtifactView(artifact);
  }


  function toggleArtifacts() {
    openView('artifacts');
  }

  return { ARTIFACT_KIND, ICON, closeArtifactView, iconButton, loadArtifacts, renderArtifactList, renderArtifactView, renderRail, renderRailDetails, renderTerminalTabs, showArtifact, terminalPoll, terminalStart, terminalStop, timeAgo, toggleArtifacts };
}
