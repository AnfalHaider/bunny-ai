/**
 * The chat screen.
 *
 * Everything a person does to a conversation lives here: send, stop, retry,
 * edit, copy, branch, compact, export, and keep an artifact beside the chat.
 * Server state is fetched, never guessed; the DOM is rebuilt from `state`.
 */

import { confineBlock, loadView as loadFolderRules, projectInstructions, trustCard } from './folder-rules-ui.js';
import {
  getJSON, sendJSON, streamMessage, streamComplete, applyTheme, applyAppearance,
  computerScreenshot, computerClick, computerType, computerKey, computerWait, computerReset,
  terminalCreate, terminalWrite, terminalRead, terminalResize, terminalKill, terminalList,
  sessionSetting, fetchAbilities,
} from './api.js';
import { renderMarkdown } from './markdown.js';
import { confirmRewind, openRewindPanel } from './rewind.js';
import { PROVIDER_SENTENCE, contextPartCount, memoryPanel, openContextView, suggestionCard, askRememberWhere } from './project-context.js';
import { orderProviders } from './provider-order.js';
import { pastedPictures, takeIn } from './paste-files.js';
import { mountBunny } from './bunny.js';
import { readableName, uniqueNames, localFacts, onlineFacts, pagesLine, pickerSections } from './model-list.js';
import { thinkingLevels } from './thinking.js';
import { createWorking, fmtDuration } from './bunny-working.js';
import { pickGreeting } from './greetings.js';
import { pcResultsView, wordsOfStep, markSourceNumbers, sourcesRow } from './pc-results.js';
import { applyLanguage, t as tr } from './i18n.js';
import { chartSpec, renderChart } from './chart.js';
import { resolveArtifact, htmlDocument, printDocument, PRINT_SANDBOX } from './artifact-content.js';
import { initBrowserPane } from './browser-pane.js';
import { initPaneLayout } from './pane-layout.js';
import { initWorkPanes } from './work-panes.js';
import { reachable } from './browser-pane.js';
import { deviceLevel, isDevicePage, setBeforeReload } from './browser-mode.js';
import { chooseLevel, everythingDevices, isSettingChange, statusParts } from './device-access.js';
import { newEvents, paintChip, shownEvents } from './remote-notice.js';
import { closePanel, openPanel } from './remote-panel.js';
import { showUpdateBar, watchInstall, watchUpdates } from './install-app.js';
import { fitViewport } from './viewport-fit.js';
import { createWaitLine } from './wait-line.js';
import { firstSentence, foldPlan, restThinking } from './calm.js';
import { bindPhoneBar } from './phone-bar.js';
import { createWorkbench } from './workbench.js';
import { afterCreditsFailure, attemptsAfterCredits } from './credit-fallback.js';
import { installFocusTrap } from './focus-trap.js';
import { openShortcuts } from './shortcuts.js';
import { openExportDialog } from './export-dialog.js';
import { desktopKeyAction } from './desktop-keys.js';
import { openFindFile, openPlusMenu, pictureNotice, plusExtras } from './plus-menu.js';
import { exportPdf } from './export-pdf.js';
import { askConfirm } from './confirm.js';
import { buildFolderCard, confirmPick } from './folder-card.js';
import { openFolderMenu } from './folder-menu.js';
import { openOptionsMenu } from './options-menu.js';
import { hopTrail } from './hop-trail.js';
import { initFitPopups } from './fit-popups.js';
import { buildFirstRun } from './first-run.js';
import { JOBS, detectJob, rankModels, jobAvailability, modelAbilities, whyPicked, noEyesWarning, preferLastAnswered, codeReadyOnly } from './model-abilities.js';

const $ = (id) => document.getElementById(id);

const state = {
  greetingSeed: 1 + Math.floor(Math.random() * 2147483645),
  providers: [],
  models: [],
  selected: null,          // { providerId, providerName, model }
  sessionId: new URLSearchParams(location.search).get('s'),
  session: null,           // full server session
  messages: [],            // what the thread is showing
  sessions: [],
  projects: [],
  spaceMeter: null,        // the chat's space meter (the ring on the model chip reads it)
  newChatProject: null,    // the project the next new chat is saved in (set by "New chat in this project"; cleared by any other new chat and once the chat exists)
  artifacts: [],
  artifact: null,
  artifactOpen: false,
  streaming: null,         // AbortController
  openQuestion: null,      // W4-12: the live question card the reply is waiting on: { answer(text) }
  incognito: false,
  archivedView: false,
  query: '',
  menuFor: null,
  pendingFiles: [],       // files picked, not sent yet
  language: 'en',
  railOpen: localStorage.getItem('bunny.rail') === '1' && !workbenchCoversChat(), // where the Workbench covers the chat it opens only when the person opens it
  collapsedProjects: new Set(JSON.parse(localStorage.getItem('bunny.projects') ?? '[]')),
  mcpServers: [],
  // Side pane state
  sidePaneOpen: false,
  activePane: 'diff',
  // Terminal state
  terminalId: null,
  terminalPoll: null,
  // Computer use state
  computerUseEnabled: false,
  // Abilities
  abilities: [],
};

/** Translate a key in the current language. */
function say(key, vars = null) {
  const text = tr(key, state.language);
  // {name} in a string is filled in: say('agent.finished', { title: 'Researcher' }).
  return vars ? text.replace(/\{(\w+)\}/g, (whole, k) => (vars[k] ?? whole)) : text;
}

// ---------------------------------------------------------------------------
// helpers

function element(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'className') node.className = value;
    else if (key === 'textContent') node.textContent = value;
    else if (key.startsWith('aria-') || key.startsWith('data-') || key === 'role' || key === 'hidden') {
      node.setAttribute(key, String(value));
    } else node[key] = value;
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

function button(label, props = {}) {
  return element('button', { type: 'button', textContent: label, ...props });
}

/** A small stroke icon for an icon-only button. `name` picks the artwork. */
function icon(name) {
  const markup = {
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
    edit: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 3 21l.5-4.5Z"/>',
    retry: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
    rewind: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>', // an arrow turning back: put the files back (Retry is the circling arrow)
    branch: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 8.5V15a3 3 0 0 0 3 3h6.5"/>',
    artifact: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16"/>',
    read: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
  }[name] ?? '';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = markup;
  return svg;
}

// ---------------------------------------------------------------------------
// side pane & terminal

/**
 * The right pane shows one view at a time: the session overview (the rail),
 * a tool (terminal, diff, browser, file, tasks, plan) or the artifacts.
 * Asking for the view that is already open closes the pane.
 */
const TOOL_VIEWS = ['terminal', 'diff', 'browser', 'file', 'tasks'];

const { ARTIFACT_KIND, ICON, closeArtifactView, iconButton, loadArtifacts, renderArtifactList, renderArtifactView, renderRail, renderRailDetails, renderTerminalTabs, showArtifact, terminalPoll, terminalStart, terminalStop, timeAgo, toggleArtifacts } = createWorkbench({ $, state, element, button, icon, say, flashStatus, projectName, showSettingsSection: openSettings, currentView, openView, syncPaneButtons });

function currentView() {
  if (state.artifactOpen) return 'artifacts';
  if (state.railOpen) return 'overview';
  if (state.sidePaneOpen) return state.activePane;
  return null;
}

/** Phone widths and short screens: the Workbench is drawn over the whole chat there, so it starts closed and the state of a wide window is left alone. */
function workbenchCoversChat() {
  return window.matchMedia?.('(max-width: 760px), (max-height: 500px)').matches ?? false;
}

function openView(name) {
  const next = name && name === currentView() ? null : name;
  state.railOpen = next === 'overview';
  state.artifactOpen = next === 'artifacts';
  state.sidePaneOpen = TOOL_VIEWS.includes(next);
  if (!workbenchCoversChat()) localStorage.setItem('bunny.rail', state.railOpen ? '1' : '0'); // a phone's open or close never overwrites what a wide window remembers

  const side = $('side-pane');
  if (side) side.hidden = !state.sidePaneOpen;
  const artifacts = $('artifacts');
  if (artifacts) artifacts.hidden = !state.artifactOpen;
  if (state.sidePaneOpen) $(`tab-${next}`)?.click();
  if (state.artifactOpen) loadArtifacts().catch(() => renderArtifactList());
  renderRail();
  syncPaneButtons();
}

function syncPaneButtons() {
  const view = currentView();
  $('pane')?.classList.toggle('is-open', Boolean(view));
  $('app')?.classList.toggle('has-pane', Boolean(view));
  document.querySelectorAll('[data-view]').forEach((b) => {
    const on = b.dataset.view === view
      || (b.dataset.view === 'tasks' && view === 'plan');
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  $('artifacts-toggle')?.setAttribute('aria-pressed', String(view === 'artifacts'));
  $('artifacts-toggle')?.classList.toggle('is-active', view === 'artifacts');
}

function toggleSidePane() {
  openView(state.sidePaneOpen ? null : state.activePane);
}

// ---------------------------------------------------------------------------
// composer header (folder, branch, permission mode, effort, model indicator)

function renderComposerHeader() {
  const folderText = $('folder-text');
  const branchText = $('branch-text');
  const permMode = $('permission-mode');
  const effortLevel = $('effort-level');
  const indicator = $('composer-model-indicator');

  const folder = (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder ?? null;
  const branch = (state.sessionId ? state.session?.branch : null) ?? state.pendingFolder?.branch ?? null;
  const held = Boolean(state.sessionId && state.session?.folder && !state.session?.worktree && !['code', 'delegate', 'cowork'].includes(state.session?.workMode)); // R4: a folder stored on the chat that is not working (an older chat)
  if (folderText) folderText.textContent = folder ? `${folder.split(/[\\/]/).filter(Boolean).pop()}${held ? ' · Not in use' : ''}` : say('composer.noFolder');
  $('folder-chip')?.classList.toggle('is-held', held);
  if ($('folder-chip')) $('folder-chip').style.display = devicePicks() ? '' : 'none'; // a Chats device has no folder chip
  const frUsed = state.sessionId ? frCounts.get(state.sessionId) ?? 0 : 0; // FOLDER-RULES: the instruction files this chat's folder has, counted when the trust card or the folder card loaded them
  $('folder-chip')?.setAttribute('title', held ? `${say('folderAsk.chipOld')} (${folder})` : folder ? `Working folder: ${folder}${frUsed ? ` · ${frUsed} instruction file${frUsed === 1 ? '' : 's'}` : ''}` : 'Choose a folder to work in');
  // W2-9: a chat with its own copy shows the copy's branch in the accent colour, with "own copy"
  const copyBranch = state.sessionId ? state.session?.worktree?.branch ?? null : null;
  if (branchText) branchText.textContent = copyBranch ? `${copyBranch} · own copy` : (branch ?? say('composer.noBranch'));
  $('branch-chip')?.classList.toggle('on', Boolean(copyBranch));
  $('branch-chip')?.setAttribute('title', copyBranch ? `Branch ${copyBranch} (this chat's own copy)` : branch ? `Branch ${branch}` : 'Branch'); // the name is in the tip when the chip is too narrow to show it
  // the top bar names the folder and the branch beside the title ("own copy" after the branch of a chat with its own copy); not for a chat whose folder is not in use, not on a Chats device
  const where = $('chat-where');
  if (where) {
    const show = Boolean(folder) && !held && devicePicks();
    where.hidden = !show;
    where.textContent = show ? `${folder.split(/[\\/]/).filter(Boolean).pop()}${copyBranch ? ` · ${copyBranch} · own copy` : branch ? ` · ${branch}` : ''}` : '';
    where.title = show ? folder : '';
  }
  // Before the first message there is no session yet: what the person chose is held in pendingMode, not forgotten.
  if (permMode) permMode.value = (state.sessionId ? state.session?.permissionMode : state.pendingMode) ?? state.settings?.defaultPermissionMode ?? 'smart';
  syncModeMenu();
  showTrustCard().catch(() => {}); // FOLDER-RULES: the card for a folder with instruction files (once per chat and folder)
  if (effortLevel) effortLevel.value = (state.sessionId ? state.session?.effort : state.pendingEffort) ?? state.settings?.defaultEffort ?? 'medium';
  // PROJECT-CONTEXT: the one quiet sign in a project chat; it opens "What this chat was given"
  let ctxChip = $('project-context-chip');
  if (!state.sessionId || !state.session?.projectId) ctxChip?.remove();
  else {
    if (!ctxChip && indicator) {
      ctxChip = button('', { id: 'project-context-chip', className: 'ghost small', title: 'What this chat was given' });
      ctxChip.addEventListener('click', () => openContextView({ sessionId: state.sessionId, onChange: () => renderComposerHeader() }));
      indicator.after(ctxChip);
    }
    const sid = state.sessionId;
    contextPartCount(sid).then((n) => { if (ctxChip && state.sessionId === sid && n !== null) ctxChip.textContent = `Project context: ${n} part${n === 1 ? '' : 's'} ▾`; });
  }
  if (indicator && state.selected) {
    const ab = state.abilities.find((a) => a.id === state.selected.providerId);
    const modelAbilities = ab ? ab.abilities : [];
    indicator.textContent = state.selected.model + (modelAbilities.length ? ` · ${modelAbilities.join(', ')}` : '');
  }
  state.workPanes?.folderChanged?.(); // the Changes panel's empty words follow the chat's folder
}

// ---------------------------------------------------------------------------
// abilities

async function loadAbilities() {
  try {
    state.abilities = await fetchAbilities();
  } catch {
    state.abilities = [];
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const holder = element('textarea', { value: text, style: 'position:fixed;opacity:0' });
    document.body.append(holder);
    holder.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    holder.remove();
    return ok;
  }
}

function flash(node, text) {
  // Icon buttons keep their artwork in an SVG; writing to textContent would
  // wipe it, so the flash goes to the screen-reader span inside instead.
  const target = node.querySelector('.sr') ?? node;
  const original = target.textContent;
  target.textContent = text;
  setTimeout(() => { target.textContent = original; }, 1200);
}

function relativeTime(iso) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// model picker

/** The provider's own colour: the same name always gives the same hue. */
function chipDot(providerName) {
  let h = 0;
  for (const ch of String(providerName)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const dot = element('span', { className: 'chip-dot', 'aria-hidden': 'true' });
  dot.style.setProperty('--chip-hue', String(h));
  return dot;
}

function renderPicker() {
  const host = $('picker');
  // a menu the person has open is not redrawn under the pointer: closePicker() draws what waited
  if (host.querySelector('.picker-panel')) { state.pickerStale = true; return; }
  state.pickerStale = false;
  host.replaceChildren();

  const trigger = button('', {
    id: 'picker-button',
    'aria-haspopup': 'listbox',
    'aria-expanded': 'false',
    className: 'picker-trigger',
  });
  if (state.modelAuto && state.models.length) {
    const pick = state.autoPick;
    trigger.classList.add('is-auto');
    trigger.append(
      chipDot(pick?.providerName ?? 'auto'),
      element('span', { className: 'label', textContent: say('chat.bestPick') }),
      element('span', { className: 'meta', textContent: pick ? `· ${pick.displayName ?? pick.id}` : '· no model for this job' }),
    );
    if (pick?.freeKind) trigger.append(element('span', { className: 'chip-free', textContent: 'Free' }));
    const full = pick ? `${say('chat.bestPick')}: ${pick.displayName ?? pick.id} (${pick.providerName})` : `${say('chat.bestPick')}: no model for this job`;
    trigger.title = full; trigger.setAttribute('aria-label', `Model: ${full}`);
  } else if (state.selected) {
    const row = state.models.find((m) => m.id === state.selected.model && m.providerId === state.selected.providerId) ?? state.models.find((m) => m.id === state.selected.model);
    const name = readableName(row?.displayName ?? state.selected.model, state.selected.model);
    trigger.append(chipDot(state.selected.providerName), element('span', { className: 'label', textContent: state.selected.providerId === 'bunny-local' ? `${name} · Bunny local` : name }));
    if (row?.freeKind) trigger.append(element('span', { className: 'chip-free', textContent: row.freeKind === 'daily' ? 'Free daily' : 'Free' }));
    trigger.title = `${name} (${state.selected.providerName})`; trigger.setAttribute('aria-label', `Model: ${name}, ${state.selected.providerName}`);
  } else {
    trigger.append(element('span', {
      className: 'label',
      textContent: state.models.length ? say('chat.chooseModel') : hiddenModelCount() ? `${hiddenModelCount()} ${hiddenModelCount() === 1 ? 'model is' : 'models are'} hidden` : say('chat.noModels'),
    }));
  }
  const ring = spaceRing(state.spaceMeter);
  if (ring) trigger.append(ring);
  trigger.append(icon('chevron'));
  host.append(trigger);
  // LOCAL-MODELS: a local model that cannot use tools says so under the message box, in one line
  const chosen = !state.modelAuto && state.selected ? state.models.find((m) => m.id === state.selected.model && m.providerId === state.selected.providerId) : null;
  const hint = $('local-hint');
  if (hint) { hint.hidden = !(chosen?.providerId === 'bunny-local' && chosen.toolsOk === false); hint.textContent = hint.hidden ? '' : "This model answers only; it can't use tools."; }

  if (!state.models.length) {
    // Models exist but the "Show models" setting hides them: one click shows them. Otherwise there is nothing yet: add a provider.
    if (hiddenModelCount()) trigger.addEventListener('click', () => { showAllModels().catch((err) => { $('error').textContent = err.message; }); });
    else trigger.addEventListener('click', () => openSettings('providers')); // Settings opens over the chat, on Providers: the draft, folder and files stay
    return;
  }

  trigger.addEventListener('click', () => {
    if (host.querySelector('.picker-panel')) { closePicker(); $('picker-button')?.focus(); return; }
    openPicker(host, trigger);
  });
}

/** The person's own provider order, on this computer: {person: [...ids], models: {modelId: [...ids]}}. */
function readProviderOrder() {
  try {
    const o = JSON.parse(localStorage.getItem('bunny.providerOrder') || '{}');
    return { person: Array.isArray(o.person) ? o.person : [], models: o.models && typeof o.models === 'object' ? o.models : {} };
  } catch { return { person: [], models: {} }; }
}

/** The rows of one model (one per provider) in the order Bunny tries them: Free first, then the person's own order. */
function providerRowsInOrder(group) {
  const saved = readProviderOrder();
  const order = orderProviders(group.map((m) => m.providerId), {
    free: Object.fromEntries(group.map((m) => [m.providerId, m.freeKind ?? null])),
    personOrder: saved.person, modelOrder: saved.models[group[0].id] ?? [],
    out: Object.fromEntries(group.filter((m) => m.unavailable).map((m) => [m.providerId, true])),
  });
  return order.map((id) => group.find((m) => m.providerId === id));
}

/** W4-13b: the Thinking level the person chose for a model on one provider (kept on this computer), or null for Default and for a provider whose field is not known.
 * v0.1.10 (QA 4c-3): kept per provider AND model ("groq/llama-x"), so the same open model on two providers has two choices. A choice saved by an older build under the bare model id still counts until the person sets one for that provider. */
const thinkingKey = (providerId, modelId) => `${providerId}/${modelId}`;
function chosenThinking(providerId, modelId) {
  try {
    const all = JSON.parse(localStorage.getItem('bunny.thinking') || '{}');
    const own = all[thinkingKey(providerId, modelId)];
    const level = own !== undefined ? own : all[modelId];
    return thinkingLevels(providerId).includes(level) ? level : null;
  } catch { return null; }
}
function writeThinking(providerId, modelId, level) {
  try {
    const all = JSON.parse(localStorage.getItem('bunny.thinking') || '{}');
    // Default is written as "default" (not deleted) so it also overrides an older bare-id choice
    all[thinkingKey(providerId, modelId)] = level || 'default';
    localStorage.setItem('bunny.thinking', JSON.stringify(all));
  } catch { /* private window: the choice lasts until the page closes */ }
}

/** W3-8: the model that answered last (kept on this computer), for Auto to start from. */
function lastAnswered() {
  try { const v = JSON.parse(localStorage.getItem('bunny.lastAnswered') || 'null'); return v && typeof v.id === 'string' ? v : null; } catch { return null; }
}
function rememberAnswered(m) {
  try { localStorage.setItem('bunny.lastAnswered', JSON.stringify({ providerId: m.providerId, id: m.id })); } catch { /* private window */ }
}

/** A short list of model ids kept on this computer (favourites, recent). */
function readList(key) {
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
function writeList(key, list) { try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* private window: the list lives only until the page closes */ } }
function rememberRecent(modelId) { writeList('bunny.recent', [modelId, ...readList('bunny.recent').filter((id) => id !== modelId)].slice(0, 5)); }

function closePicker() {
  document.querySelector('.picker-panel')?.remove();
  document.querySelector('.picker-scrim')?.remove();
  $('picker-button')?.setAttribute('aria-expanded', 'false');
  if (state.pickerStale) renderPicker();
}

/** MB11/MB12: the job and the effort live at the foot of the model popup. They drive the same state as before (job choice, the effort select, which still holds the value). */
function pickerFoot() {
  const avail = jobAvailability(state.models ?? []);
  const jobSelect = element('select', { id: 'job-select', className: 'select quiet', 'aria-label': 'Job' });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  jobSelect.append(element('option', { value: 'auto', textContent: 'Auto' }));
  for (const [id, job] of Object.entries(JOBS)) {
    const a = avail[id];
    const none = a.runnable === 0;
    const o = element('option', { value: id, textContent: none ? `${job.label}: no model yet` : `${job.label} · ${plural(a.runnable, 'model')}` });
    o.disabled = none;
    jobSelect.append(o);
  }
  jobSelect.value = state.jobChoice ?? 'auto';
  jobSelect.addEventListener('change', () => {
    state.jobChoice = jobSelect.value;
    localStorage.setItem('bunny.job', state.jobChoice);
    closePicker();
    refreshAutoPreview(); // paints the chip again; the popup is opened again, with the new job in it
    const t = $('picker-button');
    if (t && state.models.length) { t.setAttribute('aria-expanded', 'false'); openPicker($('picker'), t); }
  });
  const nowEffort = $('effort-level')?.value ?? 'medium';
  const effort = element('select', { className: 'select quiet', 'aria-label': 'Effort', 'data-effort': '1', title: 'Max: the longest answers and most steps; slower on a model on this PC' });
  for (const [v, label] of [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['max', 'Max']]) effort.append(element('option', { value: v, textContent: label }));
  effort.value = nowEffort;
  effort.addEventListener('change', () => {
    const sel = $('effort-level');
    if (sel) { sel.value = effort.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  return element('div', { className: 'picker-foot quiet' },
    element('label', { className: 'picker-foot-row' }, element('span', { className: 'picker-details-k', textContent: 'Job' }), jobSelect),
    element('label', { className: 'picker-foot-row' }, element('span', { className: 'picker-details-k', textContent: 'Effort' }), effort));
}
function openPicker(host, trigger) {
  trigger.setAttribute('aria-expanded', 'true');
  const panel = element('div', {
    className: 'picker-panel', role: 'dialog', 'aria-label': 'Choose a model',
  });

  const search = element('input', {
    type: 'search', placeholder: say('chat.searchModels'), 'aria-label': say('chat.searchModels'),
  });
  const list = element('div', { className: 'picker-list', role: 'listbox' });

  // W4-13: filters combine with AND; a model must have a provider that fits Provider and Free together
  const filters = { providers: new Set(), abilities: new Set(), freeOnly: false };
  const filterCount = () => filters.providers.size + filters.abilities.size + (filters.freeOnly ? 1 : 0);
  const CAN_DO = ['code', 'see', 'image', 'video', 'speech'];
  // Speech is shown and filtered only for models that make sound themselves; any chat model can be read out by a Windows voice
  const has = (m, a) => (a === 'speech' ? modelAbilities(m).nativeSpeech : modelAbilities(m).abilities.has(a));
  let sort = 'recommended';
  const SORTS = [['recommended', 'Recommended'], ['name', 'Name'], ['context', 'Context size']];
  const filtersBtn = button('Filters', { className: 'picker-filters-btn', 'aria-expanded': 'false' });
  const bar = element('div', { className: 'picker-filters', hidden: true });
  const count = element('div', { className: 'picker-count', hidden: true });
  const providerNames = new Map(state.models.map((m) => [m.providerId, m.providerName]));
  const chipFor = (label, on, toggle) => {
    const c = button(label, { className: 'picker-chip', 'aria-pressed': String(on) });
    c.addEventListener('click', () => { toggle(); paintBar(); paint(search.value); });
    return c;
  };
  const paintBar = () => {
    bar.replaceChildren(
      element('span', { className: 'picker-chip-label', textContent: 'Provider' }),
      ...[...providerNames].map(([id, name]) => chipFor(name, filters.providers.has(id), () => { if (!filters.providers.delete(id)) filters.providers.add(id); })),
      element('span', { className: 'picker-chip-label', textContent: 'Can do' }),
      ...CAN_DO.map((a) => chipFor(JOBS[a].label, filters.abilities.has(a), () => { if (!filters.abilities.delete(a)) filters.abilities.add(a); })),
      chipFor('Free only (Free and Free daily)', filters.freeOnly, () => { filters.freeOnly = !filters.freeOnly; }),
      element('span', { className: 'picker-chip-label', textContent: 'Sort' }),
      ...SORTS.map(([id, label]) => chipFor(label, sort === id, () => { sort = id; })),
    );
    if (filterCount()) {
      const clear = button('Clear filters', { className: 'picker-clear' });
      clear.addEventListener('click', () => { filters.providers.clear(); filters.abilities.clear(); filters.freeOnly = false; paintBar(); paint(search.value); });
      bar.append(clear);
    }
    filtersBtn.textContent = filterCount() ? `Filters · ${filterCount()}` : 'Filters';
  };
  filtersBtn.addEventListener('click', () => { bar.hidden = !bar.hidden; filtersBtn.setAttribute('aria-expanded', String(!bar.hidden)); });
  paintBar();

  // POLISH S6: a provider whose model list could not be read is named at its own heading with a retry, never just missing
  let problems = [];
  const loadProblems = async () => {
    const before = problems.length;
    try { problems = await getJSON('/api/models/problems'); } catch { problems = []; /* no word is better than a wrong one */ }
    if (problems.length || before) paint(search.value); // nothing to name: the list, and the highlight in it, stay as they are
  };
  const retry = async (again) => {
    again.disabled = true;
    try { state.models = visibleModels(await getJSON('/api/models?refresh=1')); } catch { /* the heading says what is still true */ }
    await loadProblems();
  };
  panel.append(element('button', { className: 'picker-handle', type: 'button', 'aria-label': 'Close the model list', tabIndex: -1 }), search, filtersBtn, bar, count, list, pickerFoot());
  panel.querySelector('.picker-handle').addEventListener('click', () => { closePicker(); $('picker-button')?.focus(); });
  // On a phone the list is a bottom sheet over a dimmed page; a tap on the dimmed page closes it
  const scrim = element('div', { className: 'picker-scrim' });
  scrim.addEventListener('click', () => { closePicker(); $('picker-button')?.focus(); });
  host.append(scrim, panel);
  search.focus();

  // The keyboard drives the list: arrows move, Enter chooses, Escape closes.
  // The focus stays in the search box so typing keeps working.
  let active = 0;

  const items = () => [...list.querySelectorAll('.picker-item:not(.picker-get-more):not(:disabled)')];

  const highlight = () => {
    const all = items();
    all.forEach((item, index) => {
      item.classList.toggle('active', index === active);
      item.setAttribute('aria-selected', String(index === active));
    });
    if (all[active]) {
      list.setAttribute('aria-activedescendant', all[active].id);
      all[active].scrollIntoView({ block: 'nearest' });
    } else {
      list.removeAttribute('aria-activedescendant');
    }
  };

  // The default setting shows only free and Nvidia models: the last row says what is left out and shows it. It is
  // part of the list, so the arrow keys reach it and Enter uses it.
  const addShowAll = () => {
    const hidden = hiddenModelCount();
    if (!hidden) return;
    const more = button(`Show all models (${hidden} more)`, { className: 'picker-item picker-show-all', role: 'option', 'aria-selected': 'false' });
    more.id = 'model-show-all';
    more.addEventListener('click', () => { closePicker(); showAllModels().catch((err) => { $('error').textContent = err.message; }); });
    list.append(more);
  };

  // LOCAL-MODELS: the menu always offers a way to the Bunny local card (downloaded models are listed above under their own provider name)
  const addGetMore = () => {
    const more = button('Get more…', { className: 'picker-item picker-get-more' });
    more.id = 'model-get-more';
    more.append(element('span', { className: 'model-desc', textContent: 'Opens Bunny local in Settings' }));
    more.addEventListener('click', () => { closePicker(); openSettings('providers'); });
    list.append(more);
  };

  // the menu's last row, as drawn: the Models page
  const addManage = () => {
    const manage = button('Manage models', { className: 'picker-item picker-manage', role: 'option', 'aria-selected': 'false' });
    manage.id = 'model-manage';
    manage.addEventListener('click', () => { closePicker(); openSettings('providers'); });
    list.append(manage);
  };

  let named = new Map();
  const words = (m) => named.get(m.id) ?? readableName(m.displayName ?? m.id, m.id);
  const paint = (query) => {
    const q = query.trim().toLowerCase();
    list.replaceChildren();
    const filtered = filterCount() > 0;
    const rows = state.models.filter((m) =>
      (!q || [m.id, m.providerName, m.displayName ?? '', readableName(m.displayName ?? m.id, m.id)].some((t) => String(t).toLowerCase().includes(q)))
      && (!filters.providers.size || filters.providers.has(m.providerId))
      && (!filters.abilities.size || [...filters.abilities].every((a) => has(m, a)))
      && (!filters.freeOnly || m.freeKind));
    // one entry per model; every provider that serves it (and fits the filters) is a tag
    const byModel = new Map();
    for (const m of rows) { if (!byModel.has(m.id)) byModel.set(m.id, []); byModel.get(m.id).push(m); }
    const totalModels = new Set(state.models.map((m) => m.id)).size;
    count.hidden = !filtered && !q;
    count.textContent = `${byModel.size} of ${totalModels} models`;
    const matches = rows;
    if (!matches.length && (q || filtered || !problems.length)) {
      list.append(element('div', { className: 'picker-empty', textContent: say('chat.noModelMatches') }));
      addShowAll();
      addManage();
      active = 0;
      highlight();
      return;
    }
    named = uniqueNames(state.models);
    const job = state.resolvedJob ?? 'chat';
    const groups = [...byModel.values()].map(rowsInOrderOf);
    const top = (g) => Math.max(0, ...g.map((m) => Number(m.contextLength) || 0));
    const nameOf = (g) => words(g[0]);
    if (sort === 'name') groups.sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' }));
    else if (sort === 'context') groups.sort((a, b) => top(b) - top(a) || nameOf(a).localeCompare(nameOf(b)));
    const current = !state.modelAuto && state.selected ? { providerId: state.selected.providerId, id: state.selected.model } : null;
    const favs = readList('bunny.favourites');
    const sections = pickerSections({
      groups, current, favourites: favs, recent: readList('bunny.recent'), job: JOBS[job].label.toLowerCase(), filtering: Boolean(q) || filtered, problems, sorted: sort !== 'recommended',
      suggested: [...new Set(rankModels(state.models, job).map((m) => m.id))],
    });
    let firstProvider = true;
    for (const part of sections) {
      if (part.kind === 'auto') {
        const autoItem = button('', { className: 'picker-item picker-auto', role: 'option', 'aria-selected': String(Boolean(state.modelAuto)) });
        autoItem.id = 'model-auto';
        autoItem.append(
          element('span', { className: 'model-name', textContent: 'Auto' }),
          element('span', { className: 'model-desc', textContent: navigator.onLine === false ? 'Offline: Bunny uses a model on this PC' : 'Picks the best model for each message' }),
        );
        autoItem.addEventListener('click', () => {
          state.modelAuto = true;
          localStorage.setItem('bunny.modelAuto', '1');
          closePicker();
          refreshAutoPreview();
          $('picker-button')?.focus();
        });
        list.append(autoItem);
        continue;
      }
      const stateText = element('span', { className: 'state' + (part.bad ? ' bad' : ''), textContent: part.bad ? `Couldn't load its models: ${part.bad} ` : part.state ?? '' });
      if (part.bad) {
        const again = button('Retry', { className: 'ghost sm' });
        again.addEventListener('click', () => retry(again));
        stateText.append(again);
      }
      let extra = '';
      if (part.kind === 'local') extra = ' picker-group-local';
      else if ((part.kind === 'provider' || part.kind === 'all') && firstProvider) { extra = ' picker-group-all'; firstProvider = false; }
      list.append(element('div', { className: `picker-group${extra}` }, element('span', { textContent: part.heading }), stateText));
      for (const group of part.groups) {
        const section = part.kind === 'current' ? 'current-' : part.kind === 'picks' ? (favs.includes(group[0].id) ? 'fav-' : 'recent-') : part.kind === 'suggested' ? 'best-' : '';
        list.append(modelItem(group, section, part.kind === 'current' ? current : null, part.kind === 'all'));
      }
      if (part.kind === 'local' && !part.groups.length && !sections.some((s) => s.kind === 'current' && s.groups[0][0].providerId === 'bunny-local')) {
        const get = button('Get one…', { className: 'ghost sm' });
        get.addEventListener('click', () => { closePicker(); openSettings('providers'); });
        list.append(element('div', { className: 'picker-empty' }, 'No models on this PC yet. ', get));
      }
    }
    addShowAll();
    if (!q && !filtered) addGetMore();
    addManage();
    active = 0;
    highlight();
  };

  // One row per model, two lines: a readable name and the facts that differ. The other providers are under Details.
  const rowsInOrderOf = providerRowsInOrder;

  function modelItem(group, section = '', current = null, naming = false) {
    const first = group[0];
    const chosen = (current && group.find((m) => m.providerId === current.providerId)) || first;
    const item = pickerItem(chosen, section, Boolean(current), naming);
    item.id = `model-${section}${first.id}`.replace(/[^a-zA-Z0-9-]/g, '-');
    if (readList('bunny.favourites').includes(first.id)) item.querySelector('.model-name')?.append(element('span', { className: 'picker-star', textContent: '★', title: 'Favourite' }));
    // the details open from their own button beside the row (a button inside a button is not valid)
    const more = button('Details ›', { className: 'picker-details-link', 'aria-label': `Details for ${words(first)}` });
    more.addEventListener('click', (e) => { e.stopPropagation(); openDetails(group); });
    return element('div', { className: 'picker-row' + (current ? ' is-current' : '') }, item, more);
  }

  // The details of one model: its providers in the order Bunny tries them (move with the arrows, saved on this computer per model) and a favourite.
  function openDetails(group) {
    const first = group[0];
    const parts = [search, filtersBtn, bar, count, list];
    const wasHidden = parts.map((p) => p.hidden);
    parts.forEach((p) => { p.hidden = true; });
    const det = element('div', { className: 'picker-details', role: 'region', 'aria-label': `${words(first)} details` });
    const back = button('‹ Back', { className: 'picker-back' });
    const leave = () => { det.remove(); parts.forEach((p, i) => { p.hidden = wasHidden[i]; }); paint(search.value); search.focus(); };
    back.addEventListener('click', leave);
    det.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); leave(); } });
    const move = (id, by) => {
      const ids = rowsInOrderOf(group).map((m) => m.providerId);
      const at = ids.indexOf(id);
      const to = at + by;
      if (at < 0 || to < 0 || to >= ids.length) return;
      [ids[at], ids[to]] = [ids[to], ids[at]];
      const saved = readProviderOrder();
      saved.models[first.id] = ids;
      try { localStorage.setItem('bunny.providerOrder', JSON.stringify(saved)); } catch { /* kept for this page only */ }
      draw(id, by);
    };
    const draw = (focusId, by) => {
      const rows = rowsInOrderOf(group);
      const isFav = readList('bunny.favourites').includes(first.id);
      const abilities = [...modelAbilities(first).abilities].filter((a) => a !== 'chat' && a !== 'research' && (a !== 'speech' || modelAbilities(first).nativeSpeech)).map((a) => JOBS[a].label);
      const fav = button(isFav ? '★ Remove from favourites' : '☆ Add to favourites', { className: 'picker-fav', 'aria-pressed': String(isFav) });
      fav.addEventListener('click', () => {
        const now = readList('bunny.favourites');
        writeList('bunny.favourites', now.includes(first.id) ? now.filter((id) => id !== first.id) : [first.id, ...now]);
        draw();
      });
      const order = element('ol', { className: 'picker-order' });
      rows.forEach((m, i) => {
        const up = button('↑', { className: 'picker-move', 'aria-label': `Move ${m.providerName} up` });
        const down = button('↓', { className: 'picker-move', 'aria-label': `Move ${m.providerName} down` });
        up.disabled = i === 0;
        down.disabled = i === rows.length - 1;
        up.addEventListener('click', () => move(m.providerId, -1));
        down.addEventListener('click', () => move(m.providerId, 1));
        const name = element('span', { className: 'picker-order-name', textContent: m.providerName });
        if (m.freeKind) name.append(element('span', { className: 'picker-free', textContent: m.freeKind === 'daily' ? 'Free daily' : 'Free' }));
        order.append(element('li', { 'data-provider': m.providerId },
          element('span', { className: 'picker-order-n', textContent: String(i + 1) }), name,
          element('span', { className: 'picker-order-state' + (m.unavailable ? ' is-out' : ''), textContent: m.unavailable ? 'Unavailable' : 'Ready' }), up, down));
      });
      // W4-13b: Thinking, for a provider whose field is known; hidden for any other
      const levels = thinkingLevels(rows[0].providerId);
      const nowLevel = chosenThinking(rows[0].providerId, first.id);
      const think = levels.length ? element('div', { className: 'picker-thinking' },
        element('div', { className: 'picker-details-k', textContent: 'Thinking' }),
        element('div', { className: 'picker-seg', role: 'group', 'aria-label': 'Thinking' }, ...['default', ...levels].map((lv) => {
          const on = (lv === 'default' && !nowLevel) || lv === nowLevel;
          const b = button(lv[0].toUpperCase() + lv.slice(1), { className: 'picker-chip', 'aria-pressed': String(on) });
          b.addEventListener('click', () => { writeThinking(rows[0].providerId, first.id, lv === 'default' ? null : lv); draw(); });
          return b;
        }))) : null;
      det.replaceChildren(
        back,
        element('h3', { textContent: words(first) }),
        element('div', { className: 'picker-details-meta', textContent: (first.providerId === 'bunny-local' ? ['On this PC', localFacts(first), ...abilities] : [first.contextLength ? pagesLine(first.contextLength) : first.contextAssumed ? `about ${Number(first.contextAssumed).toLocaleString()} tokens of context (the server did not say)` : '', ...abilities]).filter(Boolean).join(' · ') }),
        element('div', { className: 'picker-details-k', textContent: first.providerId === 'bunny-local' ? 'About this file' : 'About this model' }),
        element('div', { className: 'picker-details-meta picker-details-file', textContent: (first.providerId === 'bunny-local'
          ? [`File: ${first.displayName ?? first.id}`, first.sizeBytes ? `Size on disk: ${(first.sizeBytes / 1024 ** 3).toFixed(1)} GB` : '', pagesLine(first.contextLength), `Code: ${first.id}`]
          : [`Code: ${first.id}`]).filter(Boolean).join('\n') }),
        ...(first.providerId === 'bunny-local' ? [] : [
          element('div', { className: 'picker-details-k', textContent: 'Providers, in the order Bunny tries them' }),
          order,
          element('div', { className: 'picker-details-note', textContent: rows.length > 1 ? 'The first one is used when you pick this model. The order is kept on this computer.' : 'Only one provider has this model.' }),
        ]),
        ...(think ? [think] : []),
        fav,
      );
      if (focusId) {
        const li = [...det.querySelectorAll('li')].find((x) => x.dataset.provider === focusId);
        const target = li?.querySelectorAll('.picker-move')[by < 0 ? 0 : 1];
        (target && !target.disabled ? target : det.querySelector('.picker-back')).focus();
      }
    };
    draw();
    panel.append(det);
    det.querySelector('.picker-back').focus();
  }

  function pickerItem(m, section = '', pinned = false, naming = false) {
    const isCurrent = !state.modelAuto && state.selected
      && state.selected.model === m.id && state.selected.providerId === m.providerId;
    const item = button('', { className: 'picker-item picker-model', role: 'option', 'aria-selected': String(Boolean(isCurrent)) });
    item.dataset.model = m.id;
    item.dataset.provider = m.providerId;
    if (section) item.dataset.section = section.replace(/-$/, ''); // the same model again, under This chat, Your picks or Suggested
    const local = m.providerId === 'bunny-local';
    const gone = navigator.onLine === false && !runsOnThisPc(m);
    const abilities = [...modelAbilities(m).abilities];
    const name = element('span', { className: 'model-name', textContent: words(m) });
    item.title = m.id;
    if (pinned) name.prepend(element('span', { className: 'picker-tick', 'aria-hidden': 'true', textContent: '✓ ' }));
    const desc = element('span', { className: 'model-desc' });
    const free = !local && m.freeKind ? element('span', { className: 'picker-free', textContent: m.freeKind === 'daily' ? 'Free daily' : 'Free' }) : null;
    const facts = local ? localFacts(m) : onlineFacts(m, abilities);
    const parts = m.unavailable ? ['Not available on this account'] : gone ? ['Needs internet', free] : [pinned && local ? 'On this PC' : pinned || naming ? m.providerName : '', free, facts];
    parts.filter(Boolean).forEach((p, i) => desc.append(...(i ? [' · ', p] : [p])));
    item.append(name, desc);
    if (m.unavailable) {
      // The provider publishes it, but this account cannot use it. Saying so is better than letting the person find out by failing.
      item.classList.add('unavailable');
      item.dataset.unavailable = m.unavailable;
      item.title = m.unavailable;
    }
    if (gone) { item.classList.add('unavailable'); item.disabled = true; }
    item.addEventListener('click', () => selectModel(m));
    return item;
  }

  paint('');
  loadProblems();
  search.addEventListener('input', () => paint(search.value));
  search.addEventListener('keydown', (e) => {
    const all = items();
    if (e.key === 'Escape') { closePicker(); $('picker-button')?.focus(); return; }
    if (!all.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, all.length - 1); highlight(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); highlight(); }
    else if (e.key === 'Home') { e.preventDefault(); active = 0; highlight(); }
    else if (e.key === 'End') { e.preventDefault(); active = all.length - 1; highlight(); }
    else if (e.key === 'Enter') { e.preventDefault(); all[active]?.click(); }
  });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePicker(); $('picker-button')?.focus(); } });
  setTimeout(() => {
    // a click on something inside the picker that was rebuilt by that very click (the arrows in the details) is not outside
    const outside = (ev) => {
      if (!document.querySelector('.picker-panel')) { document.removeEventListener('click', outside); return; }
      if (!host.contains(ev.target) && ev.target.isConnected) { document.removeEventListener('click', outside); closePicker(); }
    };
    document.addEventListener('click', outside);
  }, 0);
}

async function selectModel(m) {
  rememberRecent(m.id);
  state.modelAuto = false;
  localStorage.setItem('bunny.modelAuto', '0');
  state.selected = { providerId: m.providerId, providerName: m.providerName, model: m.id };
  closePicker();
  renderPicker();
  $('picker-button')?.focus();
  // A signed-in device may not write the app's default model (that is a settings write, the window's): it sets THIS chat's model, through the chat's own routes.
  // A chat that does not exist yet needs no write: its first message carries the model.
  if (isDevicePage()) {
    if (state.sessionId) {
      await sendJSON(`/api/sessions/${state.sessionId}/setting/providerId`, 'PATCH', { value: m.providerId });
      await sendJSON(`/api/sessions/${state.sessionId}/setting/model`, 'PATCH', { value: m.id });
    }
    return;
  }
  await sendJSON('/api/settings', 'PUT', { providerId: m.providerId, model: m.id });
  // a message was waiting for the network and a model on this PC has now been chosen: it can be answered now
  if (state.queued && navigator.onLine === false && runsOnThisPc(m)) await resumeQueued({ back: false });
}

// ---------------------------------------------------------------------------
// sidebar

function projectName(id) {
  return state.projects.find((p) => p.id === id)?.name ?? '';
}

async function loadSessions() {
  const q = state.query.trim();
  const search = q ? `/api/search?q=${encodeURIComponent(q)}` : '/api/sessions?archived=1';
  let rows = await getJSON(search);
  if (!q) rows = rows.filter((s) => (state.archivedView ? true : !s.archived));
  announceFinishedChats(rows);
  state.sessions = rows;
  renderSidebar();
  if (!state.messages?.length) paintStart(); // "Waiting for you" follows the chat list
  refreshPalette(); // the chat list can arrive after the palette opened: its chat matches follow it
  watchWorkingChats();
}

/**
 * Background chats and helpers work on after a reply ends. While any is working the
 * sidebar is refreshed every few seconds, and when one finishes the person is told:
 * in the status line, and with a desktop notice if they switched notices on.
 */
const workingChats = new Map(); // id -> title
function announceFinishedChats(rows) {
  for (const s of rows) {
    if (s.agentStatus === 'working') { workingChats.set(s.id, s.title); continue; }
    if (!workingChats.has(s.id)) continue;
    workingChats.delete(s.id);
    if (s.agentStatus !== 'done' && s.agentStatus !== 'failed') continue;
    const text = s.agentStatus === 'done' ? say('agent.finished', { title: s.title }) : say('agent.stopped', { title: s.title });
    flashStatus(text, 6000);
    if (state.sessionId === s.parentId && !state.streaming) refreshSession().catch(() => {});
    if (state.settings?.notifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const note = new Notification(say('app.name'), { body: text, tag: `agent-${s.id}` });
        note.onclick = () => { window.focus(); goToChat(s.id); note.close(); };
      } catch { /* notices are a help, not a requirement */ }
    }
  }
}
let workingTimer = null;
function watchWorkingChats() {
  clearTimeout(workingTimer);
  if (!state.sessions?.some((s) => s.agentStatus === 'working' || s.replyStatus === 'working' || s.replyStatus === 'needs-you')) return;
  workingTimer = setTimeout(() => loadSessions().catch(() => {}), 5000);
}

function renderSidebar() {
  const host = $('sessions');
  host.replaceChildren();

  // Search results are a flat list; the normal view nests branches under their
  // parent so a fork is visibly a fork.
  const searching = Boolean(state.query.trim());
  const rows = searching ? state.sessions : orderWithChildren(state.sessions);

  const projectFilter = rows;

  if (!projectFilter.length) {
    host.append(element('div', {
      className: 'hint pad',
      textContent: state.query.trim() ? say('chat.noMatches') : say('chat.noChats'),
    }));
    return;
  }

  if (searching) {
    for (const s of projectFilter) host.append(renderSessionRow(s, 0));
    return;
  }

  // Starred chats live at the top, project chats nest under their project
  // header, the rest fall into date buckets under Recents — on the same rows and hooks as before.
  // R2 (2026-12-27): chats that need the person come first, then the ones working, then Pinned, then the day groups. A project is a small second line on the row, not a heading.
  const byNeed = state.settings?.statusLabels !== false;
  const needs = byNeed ? projectFilter.filter((s) => s.replyStatus === 'needs-you' && !(s.id === state.sessionId && state.streaming)) : [];
  const working = byNeed ? projectFilter.filter((s) => !needs.includes(s) && (s.replyStatus === 'working' || s.agentStatus === 'working') && !s.parentId) : [];
  const placed = new Set([...needs, ...working]);
  const pinned = projectFilter.filter((s) => s.pinned && !placed.has(s));
  const loose = projectFilter.filter((s) => !s.pinned && !placed.has(s));
  const group = (list, key, extra = '') => {
    if (!list.length) return;
    host.append(element('div', { className: `side-group${extra}`, textContent: say(key) }));
    for (const s of list) host.append(renderSessionRow(s, list.includes(rows.find((r) => r.id === s.parentId)) ? depthOf(s, rows) : 0));
  };
  group(needs, 'chat.groupNeeds', ' need');
  group(working, 'chat.groupWorking');
  group(pinned, 'chat.starred');

  if (loose.length) {
    host.append(element('div', { className: 'side-group', textContent: say('chat.recents') }));
    let lastBucket = null;
    for (const s of loose) {
      const bucket = bucketOf(s.updatedAt);
      if (bucket !== lastBucket) {
        host.append(element('div', { className: 'side-group sub', textContent: say(BUCKETS[bucket]) }));
        lastBucket = bucket;
      }
      host.append(renderSessionRow(s, depthOf(s, rows)));
    }
  }
}

/** A project header row in the sidebar tree: click expands or collapses it. */
function renderProjectHead(project, count, collapsed) {
  const row = element('div', { className: `project-head-row${collapsed ? ' collapsed' : ''}` });
  const head = element('button', {
    type: 'button',
    className: `side-group project-head${collapsed ? ' collapsed' : ''}`,
    'aria-expanded': String(!collapsed),
    title: say('chat.toggleProject'),
  });
  head.append(
    icon('chevron'),
    element('span', { className: 'project-name', textContent: project.name }),
    element('span', { className: 'count', textContent: String(count) }),
  );
  head.addEventListener('click', () => {
    if (collapsed) state.collapsedProjects.delete(project.id);
    else state.collapsedProjects.add(project.id);
    localStorage.setItem('bunny.projects', JSON.stringify([...state.collapsedProjects]));
    renderSidebar();
  });
  // A new chat straight into this project: it follows the project's instructions.
  const add = button('＋', {
    className: 'ghost project-new-chat', title: `New chat in ${project.name}`, 'aria-label': `New chat in ${project.name}`,
    onclick: () => newChatInProject(project.id),
  });
  row.append(head, add);
  return row;
}

/** Start a chat that belongs to a project (its instructions apply from the first message). */
function newChatInProject(projectId) {
  startNewChat({ incognito: false });
  state.newChatProject = projectId; // after startNewChat, which clears it
  renderSidebar();
  const name = state.projects.find((p) => p.id === projectId)?.name ?? 'the project';
  const folder = state.projects.find((p) => p.id === projectId)?.folder;
  if (folder) { // the project's folder: new chats here start in Code mode in it
    const target = chatTarget(); // taken now, before the request: the pick belongs to the chat that is open now
    sendJSON('/api/folder/check', 'POST', { folder }).then(async (picked) => { if (target !== chatTarget()) return; if (await confirmPick({ picked: { ...picked, target }, mode: currentPermissionMode, device: isDevicePage(), say, element, button, host: document.querySelector('.dock') ?? document.body, write: saveFolder })) renderComposerHeader(); }).catch((err) => { $('error').textContent = err.message; });
  }
  flashStatus(`New chat in ${name}: it is saved there when you send the first message`, 5000);
  const empty = $('empty-text');
  if (empty) empty.textContent = `This chat will be saved in ${name} and follow its instructions.`;
}

const BUCKETS = {
  today: 'chat.today',
  yesterday: 'chat.yesterday',
  previous7: 'chat.previous7',
  older: 'chat.older',
};

/** Which date group a chat belongs to, judged from local midnight. */
function bucketOf(iso) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 'older';
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  if (then >= startToday) return 'today';
  if (then >= startToday - day) return 'yesterday';
  if (then >= startToday - 7 * day) return 'previous7';
  return 'older';
}

function orderWithChildren(rows) {
  const byParent = new Map();
  for (const s of rows) {
    const key = s.parentId ?? 'root';
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(s);
  }
  const out = [];
  const walk = (id, depth) => {
    for (const s of byParent.get(id) ?? []) {
      s._depth = depth;
      out.push(s);
      walk(s.id, depth + 1);
    }
  };
  walk('root', 0);
  // A branch whose parent was deleted still deserves to appear.
  for (const s of rows) if (!out.includes(s)) { s._depth = 0; out.push(s); }
  return out;
}

function depthOf(s, rows) {
  return Math.min(s._depth ?? 0, 2);
}

function renderSessionRow(s, depth) {
  const row = element('div', { className: 'session-row', dataset: { session: s.id } });
  if (depth) row.dataset.depth = String(depth);

  const a = element('a', {
    href: `./index.html?s=${s.id}`,
    className: 'session-link',
    title: `${s.title} · ${s.messageCount} messages · ${relativeTime(s.updatedAt)}`,
  });
  if (s.id === state.sessionId) a.setAttribute('aria-current', 'page');
  a.addEventListener('click', (e) => chatLinkClick(e, s.id)); // CHAT-SWITCH: a plain click opens the chat here, without reloading the page

  if (depth) { const mark = element('span', { className: 'branch-mark', 'aria-hidden': 'true' }); mark.append(icon('branch')); a.append(mark); }
  if (s.pinned) a.append(element('span', { className: 'pin', textContent: '★', 'aria-label': 'Pinned', role: 'img' }));
  if (s.archived) a.append(element('span', { className: 'tag archived-tag', textContent: say('chat.archived'), title: 'Archived: it stays here until you unarchive it' })); // design-pass2, finding 20
  if (s.incognito) a.append(element('span', { className: 'tag', textContent: say('chat.private') }));
  if (s.remoteAuto) a.append(element('span', { className: 'tag auto-device', textContent: 'Auto from a device', title: 'A device on your network set this chat to Auto. It goes back to Ask when that device signs out.' })); // R6
  if (s.origin === 'quick-ask') a.append(element('span', { className: 'tag', textContent: 'Quick ask' })); // QA-ANSWERS: it began in the Quick ask bar
  if (s.agent) {
    const label = s.agent === 'helper' ? say('agent.helper') : say('agent.background');
    a.append(element('span', { className: `tag agent-tag${s.agentStatus === 'working' ? ' is-working' : ''}`, textContent: s.agentStatus === 'working' ? `${label} · ${say('agent.working')}` : label }));
  }
  // Settings → Code → Sort chats by status.
  const STATUS = { working: 'Working', 'needs-you': 'Needs you', ready: 'Ready', failed: 'Failed' };
  if (state.settings?.statusLabels !== false && s.replyStatus === 'needs-you' && !state.query.trim()) {
    // under the "Needs you" heading the drawn orange mark says it; the words stay for screen readers
    a.append(element('span', { className: 'need-mark', role: 'img', 'aria-label': STATUS['needs-you'], title: STATUS['needs-you'], textContent: '!' }));
  } else if (state.settings?.statusLabels !== false && STATUS[s.replyStatus] && !(s.id === state.sessionId && s.replyStatus === 'ready')) {
    a.append(element('span', { className: `tag status-tag is-${s.replyStatus}`, textContent: STATUS[s.replyStatus] }));
  }
  if (s.id === state.sessionId && state.streaming) {
    // A live dot marks a session that is working right now.
    a.append(element('span', { className: 'dot', role: 'img', 'aria-label': 'Working' }));
  }
  const col = element('span', { className: 'session-col' }, element('span', { className: 'session-title', textContent: s.title }));
  // R4: under the title, the project and the folder the chat works in (its name only; the whole path is the tooltip)
  const folderName = s.folder && ['code', 'delegate', 'cowork'].includes(s.workMode) ? String(s.folder).split(/[\\/]/).filter(Boolean).pop() : '';
  const tag = [s.projectId ? projectName(s.projectId) : '', folderName].filter(Boolean).join(' · ');
  if (tag) { const small = element('small', { className: 'project-tag', textContent: tag }); if (folderName) small.title = s.folder; col.append(small); }
  a.append(col);

  const menuButton = button('⋯', {
    className: 'row-menu', 'aria-label': `Actions for ${s.title}`, 'aria-expanded': 'false',
  });
  menuButton.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const open = state.menuFor === s.id;
    state.menuFor = open ? null : s.id;
    renderSidebar();
    if (state.menuFor) {
      const menu = document.querySelector(`.session-row[data-session="${s.id}"] .session-menu button`);
      menu?.focus();
    }
  });

  row.append(a, menuButton);

  if (state.menuFor === s.id) row.append(renderSessionMenu(s));
  return row;
}

function renderSessionMenu(s) {
  const menu = element('div', { className: 'session-menu', role: 'menu' });

  const item = (label, act, props = {}) => {
    const b = button(label, { role: 'menuitem', className: props.className ?? '', ...props });
    b.addEventListener('click', async (e) => {
      e.preventDefault();
      state.menuFor = null;
      renderSidebar(); // the row menu closes before its dialog opens (design-pass2, 23)
      await act();
    });
    return b;
  };

  menu.append(item('Rename', async () => {
    const next = await askText({ title: 'Rename chat', value: s.title, label: 'Chat name', action: 'Rename' });
    if (next === null) return;
    await sendJSON(`/api/sessions/${s.id}`, 'PATCH', { title: next });
    await loadSessions();
    if (s.id === state.sessionId) await openSession(s.id);
  }));

  menu.append(item(s.pinned ? 'Unpin' : 'Pin', async () => {
    await sendJSON(`/api/sessions/${s.id}`, 'PATCH', { pinned: !s.pinned });
    await loadSessions();
  }));

  // SB17: move to a project (a short list in the menu itself) and export, from the row
  if (state.projects.length || s.projectId) {
    const move = button('Move to a project…', { role: 'menuitem', 'aria-expanded': String(state.menuMove === s.id) });
    move.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); state.menuMove = state.menuMove === s.id ? null : s.id; renderSidebar(); });
    menu.append(move);
    if (state.menuMove === s.id) {
      for (const target of [...(s.projectId ? [{ id: null, name: 'No project' }] : []), ...state.projects.filter((pr) => pr.id !== s.projectId)]) {
        menu.append(item(target.name, async () => { state.menuMove = null; await sendJSON(`/api/sessions/${s.id}`, 'PATCH', { projectId: target.id }); await loadSessions(); flashStatus(target.id ? `Moved to ${target.name}` : 'Taken out of its project'); }, { className: 'menu-sub' }));
      }
    }
  }
  menu.append(item('Export', () => exportChooser(s.id)));

  menu.append(item(s.archived ? 'Unarchive' : 'Archive', async () => {
    await sendJSON(`/api/sessions/${s.id}`, 'PATCH', { archived: !s.archived });
    if (s.id === state.sessionId && !s.archived) startNewChat();
    await loadSessions();
  }));

  menu.append(item('Delete', async () => {
    // W2-9: a chat with its own copy: the copy goes, the branch stays with the work, unless the person ticks the box to discard it too (one decision, off by default)
    const asked = await askConfirm({
      title: say('confirm.deleteChat.title', { title: s.title }), lines: [say('confirm.deleteChat.body')], action: say('confirm.deleteChat.go'),
      tick: s.worktree?.branch ? { label: say('confirm.deleteChat.tick', { branch: s.worktree.branch }), dim: say('confirm.deleteChat.tickDim') } : null,
    });
    if (!asked.ok) return;
    const discard = asked.ticked;
    const gone = await sendJSON(`/api/sessions/${s.id}${discard ? '?worktree=discard' : ''}`, 'DELETE');
    if (gone?.keptBranch) flashStatus(`The branch ${gone.keptBranch} is kept with the work.`, 8000);
    if (s.id === state.sessionId) startNewChat();
    await loadSessions();
  }, { className: 'danger' }));

  return menu;
}

// ---------------------------------------------------------------------------
// projects

async function loadProjects() {
  state.projects = await getJSON('/api/projects');
  if (state.newChatProject && !state.projects.some((p) => p.id === state.newChatProject)) state.newChatProject = null; // the project was deleted
}

// ---------------------------------------------------------------------------
// thread

/**
 * While a reply streams, its part of the page (the person's message, its steps, cards, plan and words) is the very thing the stream writes into, so a repaint of the same chat
 * (/help, say) keeps those nodes as they are. `from` and `to` are the messages they stand for; null when there is no reply on the page.
 */
function livePart(host) {
  // only in the chat the reply belongs to (/new and /clear leave it behind)
  const reply = state.streaming && state.liveReply?.chat === state.sessionId ? state.liveReply.node : null;
  const kids = [...host.children];
  let end = kids.indexOf(reply);
  const to = end < 0 ? -1 : state.messages.findIndex((m) => m.id === reply.dataset.id);
  if (to < 0) return null;
  // its steps, cards and plan stand just above it, back to the last message drawn from the chat (Try again has no message of its own)
  const message = '.msg[data-id]:not([data-id=""])';
  let start = end;
  while (start > 0 && !kids[start - 1].matches(message) && !kids[start - 1].querySelector(message)) start -= 1;
  const prev = state.messages[to - 1];
  const mine = Boolean(prev?.local && prev.role === 'user' && kids[start - 1]?.dataset.id === prev.id);
  if (mine) start -= 1;
  if (kids[end + 1]?.id === 'broken-line') end += 1;
  return { from: mine ? to - 1 : to, to, nodes: kids.slice(start, end + 1) };
}

function paintMessages() {
  const host = $('messages');
  const live = livePart(host);
  host.replaceChildren();
  // The Tasks pane follows the latest plan in this chat.
  const running = live?.nodes.some((n) => n.classList.contains('live-tasks')) ? state.liveTasks : null;
  renderTasksPane(running ?? [...state.messages].reverse().find((m) => m.tasks?.length)?.tasks ?? []);
  const empty = state.messages.length === 0;
  $('empty').hidden = !empty;
  $('main')?.classList.toggle('is-empty', empty);
  if (empty) { paintGreeting(); paintStart(); }
  renderTitle();
  // D-2: consecutive tool steps between two pieces of narration are ONE group line, collapsed once finished.
  let run = [];
  const flushRun = () => { if (run.length) host.append(...buildToolGroup(run)); run = []; };
  const groupable = (m) => m.kind === 'tool_call' && !m.needsSignIn && !m.question && !m.artifact && !m.madeFile && !m.linked && !(m.attachments ?? []).length;
  // W4-5c: a reply saves ONE thinking text; when steps came before its answer, its "Thought for" row goes before the first of them
  // (thinking, then the step it led to), the same order the live line settles in.
  const thoughtAt = new Map();
  const restOf = new Map(); // an answer whose steps kept their own thinking shows only what came after them
  state.messages.forEach((m, index) => {
    if (m.role !== 'assistant' || m.kind === 'tool_call' || !m.thinking) return;
    let first = index;
    while (first > 0 && state.messages[first - 1].kind === 'tool_call') first -= 1;
    const steps = state.messages.slice(first, index);
    if (steps.some((s) => s.thought)) restOf.set(m, restThinking(m, steps));
    else if (first < index) thoughtAt.set(first, m);
  });
  const early = new Set(thoughtAt.values());
  state.messages.forEach((m, index) => {
    if (live && index >= live.from && index <= live.to) {
      if (index === live.to) { flushRun(); host.append(...live.nodes); }
      return;
    }
    if (thoughtAt.has(index)) {
      flushRun();
      const t = thoughtAt.get(index);
      host.append(thoughtRow(t.thinking, t.thinkingMs));
    }
    if (m.kind === 'tool_call' && m.thought) { flushRun(); host.append(thoughtRow(m.thought, m.thoughtMs, m.note)); }
    const el = renderMessage(m, { skipThinking: early.has(m), thought: restOf.get(m) });
    if (!groupable(m)) { flushRun(); host.append(el); return; }
    if (m.note) flushRun(); // narration starts a new group
    run.push({ m, el, last: index === state.messages.length - 1 });
  });
  flushRun();
  paintQueued(host);
  paintNotSaved();
  if (state.messages.length) host.lastElementChild?.scrollIntoView({ block: 'end' });
}

// ---------------------------------------------------------------------------
// D-2: tool steps as one line per run of steps

const STEP_KINDS = {
  read: { ok: ['Read a file', 'Read {n} files'], tried: ['tried to read a file', 'tried to read {n} files'], other: 'tried to read another' },
  write: { ok: ['Wrote a file', 'Wrote {n} files'], tried: ['tried to write a file', 'tried to write {n} files'], other: 'tried to write another' },
  edit: { ok: ['Edited a file', 'Edited {n} files'], tried: ['tried to edit a file', 'tried to edit {n} files'], other: 'tried to edit another' },
  run: { ok: ['Ran a command', 'Ran {n} commands'], tried: ['tried to run a command', 'tried to run {n} commands'], other: 'tried to run another' },
  search: { ok: ['Searched for a word', 'Searched {n} times'], tried: ['tried to search', 'tried to search {n} times'], other: 'tried to search again' },
  list: { ok: ['Listed a folder', 'Listed {n} folders'], tried: ['tried to list a folder', 'tried to list {n} folders'], other: 'tried to list another' },
  other: { ok: ['Used a tool', 'Used {n} tools'], tried: ['tried to use a tool', 'tried to use {n} tools'], other: 'tried to use another' },
};
const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** What kind of step is "Read src/app.js" or "Run npm test": by its first word, never the raw tool id. */
function stepKind(tool) {
  const verb = String(tool ?? '').replace(/^.* › /, '').trim().split(/\s+/)[0].toLowerCase();
  if (/^(read|open|show|get|inspect|view)$/.test(verb)) return 'read';
  if (/^(write|create|make|save)$/.test(verb)) return 'write';
  if (/^(edit|update|replace|rename|delete)$/.test(verb)) return 'edit';
  if (/^(run|start|stop|install|build|test|execute)$/.test(verb)) return 'run';
  if (/^(search|find|grep|look)$/.test(verb)) return 'search';
  if (/^list$/.test(verb)) return 'list';
  return 'other';
}

/** "Read 3 files, tried to read another", in the order the steps ran, numbers under ten in words. */
function summariseSteps(steps) {
  // One search on its own says what it looked for: "Searched for /TODO\d+/ in src".
  if (steps.length === 1 && steps[0].status !== 'failed' && steps[0].status !== 'denied') {
    const what = String(steps[0].tool ?? '').replace(/^.* › /, '').trim();
    const search = /^Search (\S.*)$/.exec(what);
    const find = /^Find (\S.*)$/.exec(what);
    if (search) return `Searched for ${search[1].slice(0, 100)}`;
    if (find) return `Searched for files matching ${find[1].slice(0, 100)}`;
  }
  const parts = [];
  for (const s of steps) {
    const failed = s.status === 'failed' || s.status === 'denied';
    const kind = stepKind(s.tool);
    const part = parts.find((p) => p.kind === kind && p.failed === failed);
    if (part) part.n += 1; else parts.push({ kind, failed, n: 1 });
  }
  const text = parts.map((p, i) => {
    const t = STEP_KINDS[p.kind];
    if (p.failed && p.n === 1 && parts.some((q) => q.kind === p.kind && !q.failed)) return t.other;
    const [one, many] = p.failed ? t.tried : t.ok;
    const n = p.n < 10 ? NUMBER_WORDS[p.n] : String(p.n);
    const phrase = p.n === 1 ? one : many.replace('{n}', n);
    return i === 0 ? phrase : phrase.charAt(0).toLowerCase() + phrase.slice(1); // only the first part starts a sentence
  }).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Show the Files pane with this file open. */
function openInFilesPane(path) {
  document.querySelector('[data-view="file"]')?.click();
  state.workPanes?.openFile(path.replace(/^["']|["']$/g, ''));
}

function chevron() { return element('span', { className: 'step-chev', 'aria-hidden': 'true' }); }

/** One collapsed line for a run of steps; opening it shows one sub-row per step, each opening to its detail. */
function buildToolGroup(run) {
  const steps = run.map((r) => r.m);
  const failedCount = steps.filter((s) => s.status === 'failed').length;
  const blockedCount = steps.filter((s) => s.status === 'denied').length; // a rule, the mode or the person said no: nothing broke
  const last = run.at(-1);
  // A failed group stays collapsed, except the last failed step of a reply that ended on it.
  const openLast = last.last && last.m.status === 'failed';
  const group = element('div', { className: `tool-group${openLast ? ' is-open' : ''}` });
  const line = element('button', { className: 'tool-group-line', type: 'button', 'aria-expanded': String(Boolean(openLast)) });
  line.append(chevron(), element('span', { className: 'tool-group-summary', textContent: summariseSteps(steps) }));
  const meta = failedCount
    ? element('span', { className: 'tool-group-meta is-failed', textContent: steps.length === 1 ? 'Failed' : `${failedCount} failed` })
    : blockedCount
      ? element('span', { className: 'tool-group-meta is-blocked', textContent: steps.length === 1 ? 'Blocked' : `${blockedCount} blocked` })
      : element('span', { className: 'tool-group-meta', textContent: steps.length === 1 ? '' : `${steps.length} steps` });
  line.append(meta);
  line.addEventListener('click', () => {
    const open = !group.classList.contains('is-open');
    group.classList.toggle('is-open', open);
    line.setAttribute('aria-expanded', String(open));
  });
  const rows = element('div', { className: 'tool-group-rows' });
  for (const r of run) rows.append(r.el);
  group.append(line, rows);
  // The narration that led into the first step stays visible above the line, whether or not the group is open.
  const out = [];
  const note = run[0].el.querySelector(':scope > .step-note');
  if (note) out.push(note);
  out.push(group);
  if (openLast) last.el.querySelector('.tool-call')?.classList.add('is-open');
  return out;
}

// ---------------------------------------------------------------------------
// Zoom: the desktop app zooms the whole window; in a plain browser the page is scaled.
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
let zoomFactor = 1;
function setZoom(factor, { save = true } = {}) {
  zoomFactor = Math.min(3, Math.max(0.5, Math.round(factor * 100) / 100));
  if (window.bunnyDesktop?.zoom) window.bunnyDesktop.zoom.set(zoomFactor);
  else document.documentElement.style.zoom = zoomFactor === 1 ? '' : String(zoomFactor);
  const level = $('zoom-reset');
  if (level) level.textContent = `${Math.round(zoomFactor * 100)}%`;
  if (save) sendJSON('/api/settings', 'PUT', { uiZoom: zoomFactor }).catch(() => {});
}
function stepZoom(direction) {
  const next = direction > 0 ? ZOOM_STEPS.find((z) => z > zoomFactor + 0.001) : [...ZOOM_STEPS].reverse().find((z) => z < zoomFactor - 0.001);
  if (next) setZoom(next);
}

/** The same "random" choices again for the same seed: the greeting keeps its line when only the name changes. */
function seeded(seed) {
  let x = seed;
  return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; };
}

/** The time-of-day greeting on a fresh page. */
function paintGreeting() {
  const el = $('greeting');
  if (!el) return;
  const hour = new Date().getHours();
  // Your call-me name, else your first name, else your Windows user name.
  const name = String(state.settings?.callName || state.settings?.displayName || state.settings?.systemUserName || '').trim().split(/\s+/)[0];
  // English gets Bunny's playful lines with your name; other languages a translated hello.
  if ((state.language ?? 'en') === 'en') {
    // Picked again when the name arrives or changes, so it never sticks on a placeholder.
    if (!state.greeting || state.greetingName !== name) {
      state.greeting = pickGreeting({ name, hour, random: state.greetingSeed ? seeded(state.greetingSeed) : Math.random });
      state.greetingName = name;
    }
    el.textContent = state.greeting.head;
    el.setAttribute('aria-label', state.greeting.title);
    let more = $('greeting-more');
    if (!more) {
      more = element('p', { className: 'greeting-more', id: 'greeting-more' });
      el.after(more);
    }
    more.textContent = state.greeting.rest;
    more.hidden = !state.greeting.rest;
    const tag = document.querySelector('.empty-title');
    if (tag) tag.textContent = state.greeting.tagline;
    if (state.firstRun) { // UX-AUDIT 9: the first run says welcome, in plain words
      el.textContent = name ? say('firstRun.welcome', { name }) : say('firstRun.welcomeNoName');
      more.textContent = say('firstRun.sub'); more.hidden = false;
    }
    return;
  }
  const key = hour < 12 ? 'chat.greetingMorning' : hour < 18 ? 'chat.greetingAfternoon' : 'chat.greetingEvening';
  el.textContent = name ? `${say(key)}, ${name}` : say(key);
}

/**
 * R1: the new-chat screen's four starters and "Waiting for you". No new server call: the starters are the first-run examples (i18n keys) plus one more, and the waiting list is the chat list
 * already loaded (a chat whose reply needs the person). A starter puts its words in the box; nothing is sent.
 */
const STARTERS = [['firstRun.prompt1', 'folder'], ['firstRun.prompt2', 'list'], ['firstRun.prompt3', 'search'], ['chat.starter4', 'globe']];
function paintStart() {
  const starters = $('starters'); const waiting = $('waiting');
  if (!starters || !waiting) return;
  const ready = !state.firstRun && (state.models?.length ?? 0) > 0; // the first-run card has its own examples; with no model the box cannot take them
  starters.hidden = !ready;
  $('empty')?.classList.toggle('has-start', ready);
  if (ready && !starters.childElementCount) {
    for (const [key, ic] of STARTERS) {
      const text = say(key);
      const b = button('', { className: 'starter', 'data-starter': key });
      b.append(icon(ic), element('span', { textContent: text }));
      b.addEventListener('click', () => { const input = $('input'); input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); });
      starters.append(b);
    }
  }
  const rows = state.incognito ? [] : (state.sessions ?? []).filter((s) => s.replyStatus === 'needs-you' && s.id !== state.sessionId && !s.archived).slice(0, 3);
  waiting.hidden = !rows.length;
  const list = $('waiting-list'); list.replaceChildren();
  for (const s of rows) {
    const b = button('', { className: 'wait-row', 'data-session': s.id });
    b.append(element('span', { className: 'wait-dot', textContent: '!', 'aria-hidden': 'true' }), element('span', { className: 'wait-text' }, element('b', { textContent: s.title || say('chat.new') }), element('small', { textContent: say('chat.needsYou') })));
    b.addEventListener('click', () => goToChat(s.id));
    list.append(b);
  }
}

/** The title in the topbar: the chat's name, or the new-chat state. */
function renderTitle() {
  const el = $('chat-title');
  if (!el) return;
  el.textContent = state.session?.title || say('chat.new');
  const back = $('main-chat');
  if (back) back.hidden = !(state.session?.agent && state.session?.parentId); // a helper's chat (a branch has no agent)
}

/**
 * W3-6: a connector that needs the person to sign in. The step says "Needs sign-in" and offers Sign in (the person's own browser opens,
 * and the chat carries on by itself once they are back) and Skip it (just dismisses; a later message works as usual once signed in).
 */
/** Is a Sign in step for this connector already on screen? (a chat shows one step per connector, not one per place that noticed) */
function openSignInFor(serverId) {
  return [...document.querySelectorAll('.signin-step')].some((b) => b.dataset.server === String(serverId) && [...b.querySelectorAll('button')].some((x) => x.textContent === 'Sign in')); // one still waiting for the person
}
function signInStep(info) {
  const box = element('div', { className: 'signin-step' });
  box.dataset.server = String(info.serverId ?? '');
  const note = element('span', { className: 'hint' });
  const clientBox = element('input', { className: 'input', placeholder: 'Client ID', hidden: true });
  clientBox.setAttribute('aria-label', 'Client ID');
  const signIn = button('Sign in', { className: 'primary small' });
  const skip = button('Skip it', { className: 'ghost small', onclick: () => box.remove() });
  const finish = async (account) => {
    note.textContent = `Signed in as ${account ?? 'your account'}.`;
    signIn.remove(); skip.remove(); clientBox.hidden = true;
    if (!state.streaming && !$('input').value.trim()) { $('input').value = 'I have signed in. Please carry on.'; await send(); }
  };
  const begin = async () => {
    note.textContent = '';
    signIn.disabled = true;
    try {
      const out = await sendJSON(`/api/connectors/${info.serverId}/oauth/start`, 'POST', clientBox.value.trim() ? { clientId: clientBox.value.trim() } : {});
      window.open(out.authUrl, '_blank', 'noopener'); // the desktop app hands the link to the person's own browser
      note.textContent = 'Waiting for you to finish in your browser… (5 minutes)';
      const until = Date.now() + 5 * 60_000;
      while (box.isConnected && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 1500));
        const now = await getJSON(`/api/connectors/${info.serverId}/oauth`).catch(() => null);
        if (now?.signedIn) return finish(now.account);
        if (now?.error) { note.textContent = now.error; break; }
      }
      if (box.isConnected && note.textContent.startsWith('Waiting')) note.textContent = 'The sign-in was not finished in 5 minutes. Try again.';
    } catch (e) {
      if (e.code === 'mcp.oauth.needsClientId') { note.textContent = 'This service does not let apps register themselves. Paste the client ID from its developer settings.'; clientBox.hidden = false; } else note.textContent = e.message;
    }
    signIn.disabled = false;
  };
  signIn.addEventListener('click', begin);
  box.append(signIn, skip, clientBox, note);
  return box;
}

function renderMessage(m, { skipThinking = false, thought = null } = {}) {
  const wrap = element('div', { className: `msg ${m.role}`, dataset: { role: m.role, id: m.id ?? '' } });

  // ENGINES-OUT: a chat that was on Claude Code or Codex says, once, that it now runs on Bunny's own engine (the words are the server's, from Design's drawing)
  if (m.kind === 'tools-note') { wrap.className = 'msg tools-note'; wrap.append(element('div', { className: 'sub', role: 'note', textContent: String(m.content ?? '') })); return wrap; }
  if (m.kind === 'engine-switch') { wrap.className = 'msg engine-switch'; wrap.append(element('div', { className: 'es-divider', role: 'separator' }, element('span', { textContent: String(m.content ?? '') }))); return wrap; }

  // Tool call block: collapsible, shows the tool name, args and result
  if (m.kind === 'tool_call') {
    // A question the model asked is shown as its card, with the answer, not as a step line.
    if (m.note) wrap.append(stepNote(m.note, true));
    if (m.question) { wrap.append(answeredQuestionCard(m.question)); return wrap; }
    const tc = element('div', { className: 'tool-call' });
    const header = element('div', { className: 'tool-call-header', role: 'button', tabindex: '0', 'aria-expanded': 'false' });
    header.append(chevron(), element('span', { textContent: m.tool ?? 'tool' }));
    const failedStep = m.status === 'failed' || m.status === 'denied';
    if (m.needsSignIn) header.append(element('span', { className: 'tag is-blocked', textContent: 'Needs sign-in' }));
    else if (m.status === 'denied') header.append(element('span', { className: 'tag is-blocked', textContent: 'Blocked' }));
    else if (failedStep) header.append(element('span', { className: 'tag is-failed', textContent: 'Failed' }));
    else if (m.status && m.status !== 'done') header.append(element('span', { className: 'tag', textContent: m.status }));
    if (m.allowedKind) header.append(element('span', { className: 'tag is-allowed', textContent: `allowed for this chat: ${m.allowedKind}` })); // F9: why nothing asked (a small chip, no banner)
    // A read step opens that file in the Files pane.
    const readPath = stepKind(m.tool) === 'read' ? /^(?:.* › )?Read (.+)$/.exec(String(m.tool ?? ''))?.[1] : null;
    if (readPath && state.session?.folder && !failedStep) {
      header.append(button('Open', { className: 'ghost small tool-call-open', onclick: (e) => { e.stopPropagation(); openInFilesPane(readPath); } }));
    }
    const toggle = () => { const open = tc.classList.toggle('is-open'); header.setAttribute('aria-expanded', String(open)); };
    header.addEventListener('click', toggle);
    header.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    tc.append(header);
    const body = element('div', { className: 'tool-call-body' });
    body.textContent = m.content ?? '';
    tc.append(body);
    if (m.result) {
      const res = element('div', { className: 'tool-call-result' });
      res.textContent = `→ ${stepResultText(m).slice(0, resultLimit())}`;
      tc.append(res);
    }
    if (m.pcResults?.length) tc.append(pcResultsView(document, m.pcResults, { terms: wordsOfStep(m.tool), bridge: window.bunnyDesktop ?? null, onAsk: askAboutPcFile, say: (text) => flashStatus(text) }));
    if (failedStep) {
      // The exact command and the error, in one click.
      const copy = button('Copy', { className: 'ghost small tool-call-copy' });
      copy.addEventListener('click', async () => { flash(copy, (await copyText(`${m.content ?? ''}
${m.result ?? ''}`.trim())) ? 'Copied' : 'Copy failed'); });
      tc.append(copy);
    }
    wrap.append(tc);
    if (m.confined) tc.querySelector('.tag')?.after(element('span', { className: 'confined-mark fr-chip ok', textContent: 'confined', title: 'This command ran in a low-rights mode that can only write inside the project folder.' })); // F13: kept with the step
    if (m.needsSignIn && m.serverId && !openSignInFor(m.serverId)) wrap.append(signInStep(m));
    if ((m.attachments ?? []).length) wrap.append(renderAttachments(m.attachments));
    if (m.artifact) wrap.append(artifactCard(m.artifact));
    if (m.madeFile) wrap.append(madeFileCard(m.madeFile));
    if (m.linked) wrap.append(linkedChatCard(m.linked));
    if (m.question) wrap.append(answeredQuestionCard(m.question));
    return wrap;
  }

  // A reply that failed: why, kept in the chat.
  if (m.kind === 'error') {
    // a program that was running when Bunny closed: one line, not a failed reply
    if (m.unfinished) { wrap.classList.add('error-note'); wrap.append(element('p', { className: 'hint', textContent: m.content })); return wrap; }
    const interrupted = stoppedReport(m, m); // steps ran before it: one card carries the reason, in place of the failed row
    if (interrupted) { wrap.append(interrupted); return wrap; }
    if (m.stopped) { wrap.classList.add('error-note'); wrap.append(element('p', { className: 'hint', textContent: m.content })); return wrap; } // stopped before any words: the line itself, not a failed reply
    if (state.droppedNotes?.has(m.id) || (state.queued && m === state.messages.at(-1))) { wrap.hidden = true; return wrap; } // the line under the chat says what happened
    wrap.classList.add('error-note');
    // One line that opens to the provider's own words, with a way on: Try again, or choose another model.
    const group = element('div', { className: 'tool-group' });
    const line = element('button', { className: 'tool-group-line', type: 'button', 'aria-expanded': 'false' });
    line.append(chevron(), element('span', { className: 'tool-group-summary', textContent: failedLine(m.content) }), element('span', { className: 'tool-group-meta is-failed', textContent: 'Failed' }));
    line.addEventListener('click', () => { const open = !group.classList.contains('is-open'); group.classList.toggle('is-open', open); line.setAttribute('aria-expanded', String(open)); });
    const rows = element('div', { className: 'tool-group-rows error-note-detail' });
    rows.append(element('p', { className: 'error-note-text', textContent: m.content ?? 'The reply failed.' }));
    if (m.pictureNote) rows.append(element('p', { className: 'hint picture-note', textContent: m.pictureNote }));
    const copyErr = button('Copy', { className: 'ghost small' });
    copyErr.addEventListener('click', async () => { flash(copyErr, (await copyText(m.content ?? '')) ? 'Copied' : 'Copy failed'); });
    const again = button('Try again', { className: 'primary small' });
    again.addEventListener('click', () => retry(m)); // drops this note, then asks again with the same history
    const another = button('Choose another model', { className: 'ghost small' });
    another.addEventListener('click', () => $('picker-button')?.click());
    rows.append(element('div', { className: 'error-note-actions' }, copyErr, again, another));
    group.append(line, rows);
    wrap.append(group);
    return wrap;
  }

  // PROJECT-CONTEXT: "Remember for <project>?": Keep, Edit, Discard. Nothing is stored until Keep.
  if (m.kind === 'memory_suggestion' && m.suggestion) {
    return element('div', { className: 'msg assistant pm-suggestion', dataset: { id: m.id } },
      suggestionCard(m, { sessionId: state.sessionId, projectName: projectName(m.suggestion.projectId) || 'this project', onChange: () => {} }));
  }

  // Permission prompt: ask/deny a tool call
  if (m.kind === 'permission_prompt') {
    const pp = element('div', { className: 'permission-prompt' });
    pp.append(element('h4', { textContent: m.title ?? 'Allow tool call?' }));
    pp.append(element('p', { textContent: m.content ?? '' }));
    const actions = element('div', { className: 'permission-actions' });
    const allow = button('Allow', { className: 'primary' });
    const deny = button('Deny', { className: 'ghost' });
    allow.addEventListener('click', async () => {
      await sendJSON(`/api/sessions/${state.sessionId}/permission/${m.id}`, 'POST', { allowed: true });
      pp.remove();
    });
    deny.addEventListener('click', async () => {
      await sendJSON(`/api/sessions/${state.sessionId}/permission/${m.id}`, 'POST', { allowed: false });
      pp.remove();
    });
    actions.append(allow, deny);
    pp.append(actions);
    wrap.append(pp);
    return wrap;
  }

  // Which model answered, when Auto chose it (and what it fell back from).
  if (m.role === 'assistant' && m.model && (m.fellBackKind === 'provider' || m.fellBackKind === 'model')) {
    // W4-13 slice 3: one calm amber line, never an error
    const row = state.models?.find((x) => x.id === m.model && x.providerId === m.providerId) ?? state.models?.find((x) => x.id === m.model);
    const reason = reasonPhrase(m.fellBackReason);
    const text = m.fellBackKind === 'provider'
      ? say('model.switchedProvider', { model: row?.displayName ?? m.model, provider: row?.providerName ?? m.providerId ?? '', from: m.fellBackFrom, reason })
        + (m.fellBackTries > 1 ? ` (${m.fellBackTries - 1} other provider${m.fellBackTries - 1 === 1 ? '' : 's'} also failed)` : '')
      // the model the person picked by its name (not its id), the provider that failed, and how many others also failed, with no brackets inside brackets
      : say('model.switchedModel', {
        model: row?.displayName ?? m.model,
        from: state.models?.find((x) => x.id === m.fellBackFrom)?.displayName ?? m.fellBackFrom,
        provider: m.fellBackProvider ?? '',
        reason,
        more: m.fellBackTries > 1 ? `; ${m.fellBackTries - 1} other provider${m.fellBackTries - 1 === 1 ? '' : 's'} also failed` : '',
      });
    wrap.append(element('div', { className: 'msg-meta switch-note', textContent: `↪ ${text}.` }));
  } else if (m.role === 'assistant' && (m.auto || m.fellBackFrom) && m.model) {
    const job = JOBS[m.job]?.label ?? 'Chat';
    // the model's name as the person knows it (the model list's display name), not its id
    const nameOf = (id, providerId) => (id ? (state.models?.find((x) => x.id === id && (!providerId || x.providerId === providerId)) ?? state.models?.find((x) => x.id === id))?.displayName ?? id : id);
    const shownModel = nameOf(m.model, m.providerId);
    const answeringRow = state.models?.find((x) => x.id === m.model && x.providerId === m.providerId) ?? state.models?.find((x) => x.id === m.model);
    const shownProvider = answeringRow?.providerName ?? (m.providerId && state.providers?.find((p) => p.id === m.providerId)?.name) ?? null;
    const shownFrom = nameOf(m.fellBackFrom);
    wrap.append(element('div', { className: 'msg-meta auto-meta',
      textContent: m.auto
        ? `Auto · ${job} → ${shownModel}${shownProvider ? ` (${shownProvider}${answeringRow?.freeKind ? ', free' : ''})` : ''}${m.fellBackFrom ? ` (${shownFrom} ${reasonPhrase(m.fellBackReason)}${alsoFailed(m.fellBackTries)})` : ''}`
        : `${say('model.answeredInstead', { model: shownModel, from: shownFrom, reason: reasonPhrase(m.fellBackReason) })}${alsoFailed(m.fellBackTries)}` }));
  } else if (m.role === 'assistant' && m.model && m.local !== true) {
    // v0.1.20 F: a model you picked is named on its reply too, so there is never a doubt which one answered
    const row = state.models?.find((x) => x.id === m.model && x.providerId === m.providerId) ?? state.models?.find((x) => x.id === m.model);
    const provider = row?.providerName ?? (m.providerId && state.providers?.find((p) => p.id === m.providerId)?.name) ?? null; // no provider known: just the model's name
    const label = provider ? `${row?.displayName ?? m.model} (${provider}${row?.freeKind ? ', free' : ''})` : (row?.displayName ?? m.model);
    wrap.append(element('div', { className: 'msg-meta model-meta', textContent: label }));
  }
  const thinking = thought ?? m;
  if (m.role === 'assistant' && thinking.thinking && !skipThinking) wrap.append(thinkingBlock(thinking.thinking, { ms: thinking.thinkingMs }));
  const body = element('div', { className: 'body' });
  if (m.role === 'assistant') body.append(renderMarkdown(m.content, { foldCode: true, noAutoLoad: m.noAutoLoad === true }));
  else body.textContent = m.content;
  if (m.role === 'assistant' && m.pcSources?.length) markSourceNumbers(body, m.pcSources.length); // [1], [2] marks for the files the answer used
  wrap.append(body);
  if (m.role === 'assistant' && m.pictureNote) wrap.append(element('p', { className: 'hint picture-note', textContent: m.pictureNote }));
  if (m.role === 'assistant' && m.pcSources?.length) wrap.append(sourcesRow(document, m.pcSources, { bridge: window.bunnyDesktop ?? null, say: (text) => flashStatus(text) }));

  const cutReply = m.kind === 'partial' && (m.cut || cutOffBy(m)); // said by the card or the failed row below, not by a tag
  if (m.kind === 'summary' || (m.kind === 'partial' && !cutReply)) {
    const meta = element('div', { className: 'meta' },
      element('span', { className: 'tag', textContent: say(m.kind === 'summary' ? 'chat.summary' : 'chat.stopped') }));
    // The messages above a summary are still here to read; the model reads the summary instead.
    if (m.kind === 'summary') meta.append(element('span', { className: 'hint', textContent: ' The messages above stay here; to save room, Bunny now reads this summary instead of them.' }));
    if (m.kind === 'partial' && !state.queued) meta.append(element('span', { className: 'hint', textContent: ' Send "continue" and Bunny picks up where it stopped.' }));
    wrap.append(meta);
    if (m.kind === 'partial') {
      const report = stoppedReport(m);
      if (report) wrap.append(report);
    }
  }

  // ENGINE-SWITCH: the reply that followed a handover says how big it was (the handover text itself is never saved in the chat)
  if (m.role === 'assistant' && m.handover) wrap.append(element('div', { className: 'sub es-handover', textContent: `Handover: ${m.handover.messages} message${m.handover.messages === 1 ? '' : 's'}, ${m.handover.files} file${m.handover.files === 1 ? '' : 's'}, ${Math.max(1, Math.round((m.handover.bytes ?? 0) / 1024))} KB` }));

  // The files this reply changed can be put back.
  if (m.role === 'assistant' && m.checkpoint?.files) wrap.append(undoBar(m));
  if (m.role === 'assistant' && m.shortAnswer && m.id === [...state.messages].reverse().find((x) => x.shortAnswer)?.id) { // only the latest short answer carries the line;  POLISH: the credit is low, so the reply was asked for less room and stopped at it: said plainly, with a way to go on
    wrap.append(element('div', { className: 'msg-meta short-answer', role: 'status' },
      element('span', { textContent: `Short answer: your ${m.shortAnswer} credit is low, so Bunny had less room. Continue or switch model. ` }),
      button('Continue', { className: 'ghost sm', onclick: () => send('continue') }))); // sends "continue" itself: what the person has typed in the box stays
  }

  // Task list under latest message
  if (m.tasks?.length) wrap.append(...[hopTrail(m.tasks, { still: true }), taskList(m.tasks)].filter(Boolean));

  // Next-step box
  if (m.nextStep) {
    const ns = element('div', { className: 'next-step' });
    ns.append(element('span', { className: 'icon', textContent: '▶' }));
    const content = element('div', { className: 'next-step-content' });
    content.append(element('h4', { textContent: m.nextStep.title ?? 'Next step' }));
    content.append(element('p', { textContent: m.nextStep.text ?? '' }));
    const actions = element('div', { className: 'next-step-actions' });
    for (const btn of (m.nextStep.buttons ?? [])) {
      const b = button(btn.label, { className: 'ghost' });
      b.addEventListener('click', async () => {
        $('input').value = btn.value ?? '';
        send();
      });
      actions.append(b);
    }
    content.append(actions);
    ns.append(content);
    wrap.append(ns);
  }

  if ((m.attachments ?? []).length) wrap.append(renderAttachments(m.attachments));
  const stored = isStoredId(m.id);
  if (stored || m.local) wrap.append(renderActions(m, stored));
  return wrap;
}

/** Show what was sent with the message: a picture, or a file card. */
function renderAttachments(files) {
  const box = element('div', { className: 'attachments' });
  for (const file of files) {
    if (file.kind === 'image') {
      const img = element('img', { className: 'attachment-image', alt: file.name });
      img.src = file.data;
      box.append(img);
      continue;
    }
    if (file.kind === 'audio' && file.url) {
      const audio = element('audio', { className: 'attachment-audio', controls: true, preload: 'metadata' });
      audio.src = file.url;
      const save = element('a', { className: 'attachment-meta', href: file.url, download: 'speech.wav', textContent: `Download · ${Math.max(1, Math.round((file.size ?? 0) / 1024))} KB` });
      box.append(element('div', { className: 'attachment-audio-wrap' }, audio, save));
      continue;
    }
    // A document: what kind, how long, how many pictures, all read on the server.
    const meta = file.kind === 'document' && file.label
      ? [file.label, file.pages ? `${file.pages} ${/PowerPoint|slides/i.test(file.label) ? 'slide' : /Excel|sheet/i.test(file.label) ? 'sheet' : 'page'}${file.pages === 1 ? '' : 's'}` : '',
        (file.pictures ?? []).length ? `${file.pictures.length} picture${file.pictures.length === 1 ? '' : 's'}` : '',
        `${Math.max(1, Math.round((file.size ?? 0) / 1024))} KB`].filter(Boolean).join(' · ')
      : `${Math.max(1, Math.round((file.size ?? 0) / 1024))} KB`;
    const card = element('div', { className: `attachment-file${file.kind === 'document' ? ' is-document' : ''}`, title: file.note ?? '' },
      element('span', { className: 'attachment-name', textContent: file.name }),
      element('span', { className: 'attachment-meta', textContent: meta }));
    box.append(card);
  }
  return box;
}

/** A server message id is a UUID; a local echo is not. */
function isStoredId(id) {
  return /^[a-f0-9-]{36}$/.test(String(id ?? ''));
}

function renderActions(m, stored) {
  const bar = element('div', { className: 'msg-actions' });

  const act = (label, name, handler) => {
    const b = element('button', {
      type: 'button', className: 'icon-btn', 'aria-label': `${label} this message`, title: label,
    });
    b.append(icon(name), element('span', { className: 'sr', textContent: label }));
    b.dataset.act = name;
    b.addEventListener('click', async () => {
      try {
        await handler(b);
      } catch (err) {
        $('error').textContent = err.message ?? 'That did not work.';
      }
    });
    bar.append(b);
    return b;
  };

  act(say('chat.copy'), 'copy', async (node) => {
    const ok = await copyText(m.content);
    flash(node, ok ? say('chat.copied') : 'Copy failed');
  });

  if (!stored) return bar;

  // A15: Edit, Branch and Save as artifact are under the \u22ef More button at the end of the row
  const more = [];
  if (m.role === 'user') more.push({ id: 'edit', label: say('chat.edit'), run: async () => startEditing(m) });

  if (m.role === 'assistant') {
    act(say('chat.retry'), 'retry', async () => retry(m));
    if (state.settings?.artifactsEnabled !== false) more.push({ id: 'artifact', label: say('chat.saveArtifact'), run: async () => promote(m) });
    act(say('chat.readAloud'), 'read', async (node) => {
      const ok = readAloud(m.content);
      flash(node, ok ? say('chat.reading') : say('chat.cannotRead'));
    });
  }

  const at = state.messages.findIndex((y) => y.id === m.id); // once: inside the search below it made a 1,000-message chat take 17 s to open
  if (state.messages.some((x, i) => i > at && x.checkpoint?.files && !x.checkpoint.restored)) {
    act(say('rewind.here'), 'rewind', async () => confirmRewind(rewindCtx(), { to: m.id }, `before the reply after this message`));
  }

  more.push({ id: 'branch', label: say('chat.branch'), run: async () => {
    const branch = await sendJSON(`/api/sessions/${state.sessionId}/fork`, 'POST', { at: m.id });
    await loadSessions();
    goToChat(branch.id);
  } });
  const moreBtn = act('More', 'more', async (b) => {
    if (document.getElementById('chat-options-menu')) { document.getElementById('chat-options-menu').remove(); b.setAttribute('aria-expanded', 'false'); return; }
    b.setAttribute('aria-haspopup', 'menu');
    openOptionsMenu({ anchor: b, label: 'More', items: more.map(({ id, label }) => ({ id, label })), choose: (id) => { more.find((x) => x.id === id)?.run().catch((err) => { $('error').textContent = err.message ?? 'That did not work.'; }); } });
  });
  moreBtn.setAttribute('aria-label', 'More actions for this message');
  return bar;
}

function startEditing(m) {
  const wrap = document.querySelector(`.msg[data-id="${m.id}"]`);
  if (!wrap) return;
  const body = wrap.querySelector('.body');
  const editor = element('textarea', { className: 'edit-box', value: m.content, rows: 3 });
  const save = button('Save and resend', { className: 'primary' });
  const cancel = button('Cancel', { className: 'ghost' });

  // REWIND: when replies after this message changed files, the person may put those files back too
  const later = state.messages.slice(state.messages.findIndex((x) => x.id === m.id) + 1).some((x) => x.checkpoint?.files && !x.checkpoint.restored);
  const alsoFiles = later ? element('input', { type: 'checkbox', id: 'edit-files' }) : null;
  const problem = element('div', { className: 'edit-error', role: 'alert' });
  const hint = element('div', { className: 'edit-hint', textContent: `Esc cancels · ${/Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'}+Enter saves and resends` });
  body.replaceChildren(editor, ...(alsoFiles ? [element('label', { className: 'rewind-tick' }, alsoFiles, ' ', say('rewind.alsoFiles'))] : []), problem, element('div', { className: 'actions' }, save, cancel), hint);
  editor.focus();

  cancel.addEventListener('click', () => paintMessages());
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel.click(); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save.click(); }
  });
  let saving = false;
  save.addEventListener('click', async () => {
    if (saving) return;
    const text = editor.value.trim();
    if (!text) { editor.focus(); return; }
    problem.textContent = '';
    if (alsoFiles?.checked) { // the same preview and card as a rewind; if the person backs out, nothing is edited
      const went = await confirmRewind(rewindCtx(), { to: m.id }, 'before this message');
      if (!went) return;
    }
    saving = true;
    let updated;
    try {
      updated = await sendJSON(`/api/sessions/${state.sessionId}/messages/${m.id}`, 'PATCH', { content: text });
    } catch (err) {
      saving = false; // the text stays in the box; the person is told why it was not saved
      problem.textContent = `Not saved: ${err?.message ?? 'the change did not reach Bunny'}. Your text is still here.`;
      editor.focus();
      return;
    }
    state.messages = updated.messages;
    paintMessages();
    renderContext(updated.context);
    await streamReply({ retry: true });
  });
}

async function retry(m) {
  // Drop the reply being retried, then ask again with the same history.
  const updated = await sendJSON(`/api/sessions/${state.sessionId}/messages/${m.id}`, 'DELETE');
  state.messages = updated.messages;
  paintMessages();
  await streamReply({ retry: true });
}

async function promote(m) {
  if (state.incognito) { $('error').textContent = 'Incognito chats save nothing, artifacts included. Use Copy instead.'; return; }
  const artifact = await sendJSON('/api/artifacts', 'POST', {
    sessionId: state.sessionId,
    title: inferTitle(m.content),
    kind: inferKind(m.content),
    content: m.content,
  });
  await loadArtifacts();
  await showArtifact(artifact.id);
  $('error').textContent = '';
}

function inferTitle(text) {
  const first = String(text).split('\n').find((l) => l.trim()) ?? 'Artifact';
  return first.replace(/^#+\s*/, '').replace(/^```\w*/, 'Artifact').trim().slice(0, 60) || 'Artifact';
}

function inferKind(text) {
  return resolveArtifact(text).kind;
}

// ---------------------------------------------------------------------------
// context meter

/** The ring on the model chip: how much of this chat's space is used, from the same number as the top bar's meter. None on an empty chat. */
function spaceRing(meter) {
  if (!meter || !(meter.messages > 0 || meter.used > 0)) return null;
  const pct = Math.max(0, Math.min(100, meter.pct ?? 0));
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16');
  svg.setAttribute('id', 'space-ring'); svg.setAttribute('role', 'img'); svg.setAttribute('class', `space-ring${pct >= 80 ? ' high' : ''}`);
  svg.setAttribute('aria-label', `${pct}% of this chat's space used`);
  const track = document.createElementNS(NS, 'circle');
  const fill = document.createElementNS(NS, 'circle');
  for (const [c, cls] of [[track, 'track'], [fill, 'fill']]) { c.setAttribute('cx', '10'); c.setAttribute('cy', '10'); c.setAttribute('r', '7.5'); c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', '3'); c.setAttribute('class', cls); }
  const whole = 2 * Math.PI * 7.5;
  fill.setAttribute('stroke-dasharray', `${((pct / 100) * whole).toFixed(2)} ${whole.toFixed(2)}`); fill.setAttribute('transform', 'rotate(-90 10 10)');
  svg.append(track, fill);
  const tip = document.createElementNS(NS, 'title'); tip.textContent = `${pct}% of this chat's space used`; svg.append(tip);
  return svg;
}

function renderContext(meter) {
  state.spaceMeter = meter ?? null;
  syncFreeSpace();
  const old = $('space-ring');
  const fresh = spaceRing(state.spaceMeter);
  if (old && fresh) old.replaceWith(fresh); else if (old) old.remove(); else if (fresh) { const t = $('picker-button'); if (t) t.insertBefore(fresh, t.lastElementChild); }
  const host = $('context');
  if (!meter) { host.hidden = true; }
  else {
    host.hidden = false;
    const pct = Math.max(0, Math.min(100, meter.pct ?? 0));
    $('context-fill').style.width = `${pct}%`;
    $('context-text').textContent = `${pct}%`;
    host.setAttribute('title', `${meter.used.toLocaleString()} of ${meter.limit.toLocaleString()} tokens used · ${meter.messages} messages`);
    host.classList.toggle('high', pct >= 80);
  }
  // The rail keeps its own compact copy of the same meter.
  const railFill = $('rail-context-fill');
  if (railFill) { // nothing known yet is 0%: an untouched fill has no width of its own and draws as a full bar, and a new chat must not keep the last chat's
    const pct = Math.max(0, Math.min(100, meter?.pct ?? 0));
    railFill.style.width = `${pct}%`;
    $('rail-context-text').textContent = `${pct}%`;
  }
}

// ---------------------------------------------------------------------------
// session rail

async function loadMcpServers() {
  try {
    state.mcpServers = (await getJSON('/api/mcp')).filter((s) => appliesHere(s.folders));
  } catch {
    state.mcpServers = [];
  }
}

// ---------------------------------------------------------------------------
// streaming

/** One round button in the box's corner: Send, or Stop while a reply runs (never both, so the row never wraps). A waiting question card takes the typed reply, so Send stays then. */
function syncSendStop(running = Boolean(state.streaming)) {
  const answering = Boolean($('input')?.value.trim()); // one button: with text in the box it sends (an answer to a waiting question, or a message that waits in line), with an empty box it is Stop
  $('send').hidden = running && !answering;
  $('send').disabled = running && !answering;
  $('stop').hidden = !running || answering;
}

function setStreaming(on) {
  syncSendStop(on);
  syncFreeSpace(on);
  if (!on) setTimeout(() => waitLine.ended(), 0); // after whatever follows this reply has had its turn to begin
  // While the next model starts after a failure, the calm "X is slow. Trying Y…" line stays instead of "Streaming…".
  $('status').textContent = on ? (state.tryingNote || 'Streaming…') : '';
  if (!on) state.tryingNote = null;
  renderSidebar();
  renderRail();
}

/** "did not answer in time", "was busy (rate limit or overloaded)"...: why a model was left. A timeout is never "busy". */
function reasonPhrase(reason) {
  const key = `model.reason.${['timeout', 'rate-limit', 'credits', 'context', 'unavailable', 'empty', 'refused', 'unreachable', 'key'].includes(reason) ? reason : 'other'}`;
  return say(key);
}

/** " (1 other model also failed)" when more than one model failed before the answer. */
function alsoFailed(tries) {
  const others = (Number(tries) || 0) - 1;
  return others > 0 ? ` (${say('model.alsoFailed', { n: others, models: others === 1 ? 'model' : 'models' })})` : '';
}

/** A short word over the page, seen at every width (the top bar's status is not on a phone or a narrow window). */
function sayToast(text) {
  document.querySelector('.toast')?.remove();
  const toast = element('div', { className: 'toast', role: 'status', textContent: text });
  document.body.append(toast);
  setTimeout(() => toast.remove(), 6000);
}

function flashStatus(text, ms = 3000) {
  $('status').textContent = text;
  setTimeout(() => { if (!state.streaming) $('status').textContent = ''; }, ms);
}

/**
 * Stream one reply into a body element.
 *
 * One reader for both endpoints: the stored-chat route and the incognito
 * one-shot only differ in the path and whether the reply is persisted.
 *
 * @param {HTMLElement} bodyEl
 * @param {{path: string, payload: object}} opts
 * @returns {Promise<{assembled: string, meter: object|null}>}
 */
async function streamInto(bodyEl, { path, payload, mood = 'waiting', quietError = false, firstWords = null }) {
  // quietError: the caller decides whether and how to show a failure (the fallback loop shows only the last one).
  let errorInfo = null;
  const showError = (text) => { errorInfo = { ...(errorInfo ?? {}), message: text }; if (!quietError) $('error').textContent = text; };
  const controller = new AbortController();
  state.streaming = controller;
  state.liveReply = { node: bodyEl.closest('.msg'), chat: state.sessionId }; // what a repaint must keep
  setStreaming(true);

  let assembled = '';
  // The words since the last step: they are drawn in the reply box until a step comes,
  // then kept above that step as a note, so the chat reads as a running account.
  let segment = '';
  let meter = null;
  let aborted = false;
  let errorCode = null;
  let gotDone = false;
  let broken = false; // the line to Bunny itself broke: nothing is known about what the server has
  let partLost = false;
  let cardLost = false;
  state.streamSeq = (state.streamSeq ?? 0) + 1; // a read-back that began before this reply must not paint over it
  let ranStep = false; // a step ran in this reply: no model on this PC may take the turn over and do it again
  // The reply is drawn as Markdown while it streams, a few times a second, so long
  // code arrives already folded instead of as a wall of text.
  let paintQueued = false;
  const paintLive = () => {
    if (paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(() => {
      paintQueued = false;
      const opened = new Set([...bodyEl.querySelectorAll('pre.is-foldable')].map((pre, i) => (pre.classList.contains('is-folded') ? -1 : i)));
      bodyEl.replaceChildren(renderMarkdown(stripToolMarkup(segment), { foldCode: true, noAutoLoad: Boolean(state.noAutoLoad) }));
      bodyEl.classList.add('is-streaming');
      [...bodyEl.querySelectorAll('pre.is-foldable')].forEach((pre, i) => {
        if (opened.has(i)) setFolded(pre, false);
        else { const code = pre.querySelector('code'); if (code) code.scrollTop = code.scrollHeight; }
      });
      bodyEl.scrollIntoView({ block: 'end' });
    });
  };
  bodyEl.textContent = '';
  // The hopping bunny under the reply, with a word that matches what is happening.
  // the model really asked, by the name the person knows it by: a file of their own is not shown as its id
  const asked = { providerId: payload?.providerId ?? state.selected?.providerId, id: payload?.model ?? state.selected?.model };
  const askedName = (state.models ?? []).find((m) => m.providerId === asked.providerId && m.id === asked.id)?.displayName;
  const working = createWorking(mood, { model: (asked.providerId === 'bunny-local' && askedName) || asked.id || '', openThinking: ['thinking', 'verbose'].includes(state.settings?.transcriptView) });
  bodyEl.closest('.msg')?.after(working.el);
  // LOCAL-MODELS: a local model that is not running yet is being started; the line says so until the first words arrive (it ends on the first delta, a step or an error)
  if (state.selected?.providerId === 'bunny-local' && !state.modelAuto) {
    getJSON('/api/local-models').then((st) => { if (!st?.running && assembled === '' && !working.isThinking() && !controller.signal.aborted) working.set('starting'); }).catch(() => {});
  }
  // The thinking the line was showing settles into a quiet "Thought for 21s" row above the reply, where it can be opened any time.
  const settleThinking = () => {
    if (!working.isThinking()) return;
    const done = working.endThinking();
    const msg = bodyEl.closest('.msg');
    // a sibling above the reply, like the steps (msg.before): so thinking, then the step it led to, in the order they happened
    if (done.text && msg) msg.before(thoughtRow(done.text, done.ms));
  };

  // Bunny's own model can read for minutes before it sends anything: after 15 s of nothing the line under the reply says so.
  // While it is still being started the line keeps saying that, and it is asked again shortly.
  let quiet = true;
  let readingTimer = 0;
  const reading = () => getJSON('/api/local-models').then((st) => {
    if (!quiet || controller.signal.aborted) return;
    if (st?.running) working.set('prompt');
    else readingTimer = setTimeout(reading, 3000);
  }).catch(() => {});
  if ((payload?.providerId ?? state.selected?.providerId) === 'bunny-local') readingTimer = setTimeout(reading, 15_000);
  const heard = () => { quiet = false; clearTimeout(readingTimer); };

  const handlers = {
    signal: controller.signal,
    onDelta: (delta) => {
      heard();
      if (firstWords) { state.tryingNote = firstWords; $('status').textContent = firstWords; firstWords = null; } // a model that had to start is now answering
      settleThinking();
      assembled += delta;
      segment += delta;
      working.alive();
      paintLive();
      bodyEl.scrollIntoView({ block: 'end' });
    },
    onCompacted: (info) => {
      flashStatus('Compacted automatically');
      renderContext(info.after);
    },
    onWorking: (info) => flashStatus(`Still working · step ${info.step}`),
    onDone: (info) => { gotDone = true; meter = info?.context ?? null; },
    onError: (err) => {
      if (['local.memory', 'local.missing', 'local.changed'].includes(err.code)) { errorCode = err.code; errorInfo = { scope: 'other', message: '' }; showLocalError(bodyEl, err); return; } // a card with its buttons, never a red line
      errorCode = err.code ?? 'chat.failed'; errorInfo = { serverErrors: err.serverErrors, scope: err.scope, reason: err.reason, unavailable: err.modelUnavailable, coolingUntil: err.coolingUntil, coolingScope: err.coolingScope, message: err.message }; showError(err.message ?? 'The request failed.'); },
    onTool: (info) => {
      heard();
      ranStep = true;
      if (info.pcTainted) state.noAutoLoad = true; // file text from this PC is in this reply: the answer loads nothing by itself
      settleThinking();
      flushNote();
      showLiveTool(bodyEl, info);
      if (info.status === 'failed' || info.status === 'denied') working.thump();
      else if (info.status === 'running') working.set(/(^| › )Asked: /.test(info.tool ?? '') ? 'asking' : 'tool', info.tool);
      else working.set('thinking');
      working.el.parentNode?.append(working.el);
    },
    onPermission: (info) => { heard(); settleThinking(); working.set('asking'); showLivePermission(bodyEl, info); },
    onBrowser: (info) => { heard(); runBrowserAction(info); },
    onCapability: (info) => { heard(); settleThinking(); working.set('asking'); showLiveCapability(bodyEl, info); },
    onNotice: (info) => (info.kind === 'chat.notSaved' ? keepNotSaved(info) : showLiveNotice(bodyEl, info)),
    onTasks: (info) => showLiveTasks(bodyEl, info.tasks ?? []),
    onThinking: (info) => { heard(); working.alive(); working.addThinking(info.text ?? ''); },
    onQuestion: (info) => { heard(); settleThinking(); flushNote(); working.set('asking'); showLiveQuestion(bodyEl, info); },
    onWaiting: (info) => notifyWaiting(info), // W6-25
    onNewChat: (info) => { state.pendingNewChat = info; },
    onHandlerError: (err, event) => { // one notice and one log line for a reply; a card that did not show is being waited on, so the way out is named
      if (!partLost && !cardLost) console.error(err);
      if (['permission', 'question', 'capability'].includes(event)) {
        if (!cardLost) { cardLost = true; state.cardNote = say('send.cardNotShown'); $('error').textContent = state.cardNote; } // it stays: Bunny waits for that answer without a limit
      } else if (!partLost) { partLost = true; state.partNote = say('send.partNotShown'); if (!state.cardNote) $('error').textContent = state.partNote; }
    },
  };
  function flushNote() {
    const note = stripToolMarkup(segment);
    segment = '';
    if (!note) return;
    const msg = bodyEl.closest('.msg');
    const above = msg?.previousElementSibling; // the thought that led here does not repeat the sentence now shown
    const own = above?.classList.contains('thinking-row') ? above.querySelector('.thinking-text')?.textContent : null;
    if (own && !firstSentence(own, note)) above.querySelector('.thought-first')?.remove();
    msg?.before(stepNote(note));
    bodyEl.textContent = '';
  }

  try {
    if (path === '/api/complete') await streamComplete(payload, handlers);
    else await streamMessage(state.sessionId, payload, handlers);
  } catch (err) {
    if (err.name === 'AbortError') {
      aborted = true;
    } else if (!gotDone && !errorCode) { // after the end, or after the server said what went wrong, a break changes nothing
      broken = true;
      errorCode = 'network';
      showError(err.message);
    }
  } finally {
    // The connection ended with neither an answer nor an error: say so, so it is not just silence
    // (and Auto can try the next model).
    if (!gotDone && !errorCode && !aborted && !controller.signal.aborted) {
      broken = true;
      errorCode = 'chat.noReply';
      showError('The reply stopped without finishing. Send "continue" to pick up where it stopped.');
    }
    heard();
    settleThinking(); // thinking that was still open when the reply ended is kept as its row
    working.stop();
    state.streaming = null;
    state.openQuestion = null;
    setStreaming(false);
    bodyEl.classList.remove('is-streaming');
    if (cardLost) { const shown = $('error').textContent === state.cardNote; state.cardNote = null; if (shown) $('error').textContent = ''; }
  }

  state.replyFailed = Boolean(aborted || errorInfo || errorCode); // a waiting message is not sent after that
  return { assembled, meter, aborted, errorCode, errorInfo, ranStep, broken };
}

/** Tool calls some models write out as text: they are run, so the markup is not shown. */
function stripToolMarkup(text) {
  return String(text ?? '')
    .replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '')
    .replace(/<function=[\w.-]+>[\s\S]*?(<\/function>|$)/g, '')
    .trim();
}

/** What Bunny said before a step ("Checking the build output."). */
function stepNote(text, inline = false) {
  const note = element('div', { className: inline ? 'step-note' : 'msg assistant step-note' });
  note.append(renderMarkdown(text, { foldCode: true }));
  return note;
}

/** A long job reads calmly: older groups of finished steps become one line each; the newest, a failed step and a step with a card stay. */
function foldSteps(msg) {
  const before = [];
  for (let n = msg.previousElementSibling; n && !n.classList.contains('user'); n = n.previousElementSibling) before.unshift(n);
  const folded = before.reduce((n, el) => n + (el.classList.contains('tool-group') ? el.querySelectorAll('.live-tool').length : 0), 0);
  const rows = before.map((el) => (el.classList.contains('live-tool')
    ? { tool: true, status: el.dataset.status, extra: Boolean(el.querySelector('.attachments, .made-card, .artifact-card, .linked-card, .signin-step, .open-customize, .pc-results')) }
    : { tool: false }));
  for (const run of foldPlan(rows, folded)) {
    const lines = run.map((i) => before[i]);
    const mark = document.createComment('');
    lines[0].before(mark);
    mark.replaceWith(...buildToolGroup(lines.map((el) => ({ el, m: { tool: el.dataset.tool, status: el.dataset.status }, last: false }))));
  }
}

/** A tool step, shown above the reply while it streams ("↳ Read src/app.js"). */
function showLiveTool(bodyEl, info) {
  const msg = bodyEl.closest('.msg');
  if (!msg?.parentNode) return; // the reply's bubble was taken off the page by a repaint
  // A question shows as its own card (showLiveQuestion), not as a step line too.
  if (/(^| › )Asked: /.test(info.tool ?? '')) return;
  const lines = [...msg.parentNode.querySelectorAll('.live-tool')];
  let line = lines.find((l) => l.dataset.tool === info.tool && l.dataset.status === 'running');
  if (!line) {
    line = element('div', { className: 'msg assistant live-tool' });
    line.dataset.tool = info.tool;
    line.append(renderMessage({ kind: 'tool_call', role: 'assistant', tool: info.tool, status: info.status, content: '', ...(info.allowedKind ? { allowedKind: info.allowedKind } : {}) }).firstChild);
    msg.before(line);
  }
  line.dataset.status = info.status;
  line.querySelector('.tag')?.replaceChildren(info.needsSignIn ? 'Needs sign-in' : info.status);
  if (info.confined && !line.querySelector('.confined-mark')) line.querySelector('.tag')?.after(element('span', { className: 'confined-mark fr-chip ok', textContent: 'confined', title: 'This command ran in a low-rights mode that can only write inside the project folder.' })); // F13
  // one Sign in step per connector in this reply: the connector found at the start and the one the person just allowed are the same connector
  if (info.needsSignIn && info.serverId && !line.querySelector('.signin-step') && !openSignInFor(info.serverId)) {
    line.querySelector('.tag')?.classList.add('is-blocked');
    line.append(signInStep(info));
  }
  if (info.openInCustomize && !line.querySelector('.open-customize')) { // F5: an installed plugin that is off, too long to show: the button goes to Customize (nothing is switched on from here)
    const open = button(say('step.openCustomize'), { className: 'ghost small open-customize', onclick: () => openSettings('customize') });
    line.append(open);
  }
  if (info.result) {
    let res = line.querySelector('.tool-call-result');
    if (!res) { res = element('div', { className: 'tool-call-result' }); line.querySelector('.tool-call')?.append(res); }
    res.textContent = `→ ${String(info.result).slice(0, resultLimit())}`;
  }
  if (info.pcResults?.length && !line.querySelector('.pc-results')) line.querySelector('.tool-call')?.append(pcResultsView(document, info.pcResults, { terms: wordsOfStep(info.tool), bridge: window.bunnyDesktop ?? null, onAsk: askAboutPcFile, say: (text) => flashStatus(text) }));
  if ((info.attachments ?? []).length && !line.querySelector('.attachments')) line.append(renderAttachments(info.attachments));
  if (info.linked && !line.querySelector('.linked-card')) {
    line.append(linkedChatCard(info.linked));
    loadSessions().catch(() => {});
  }
  if (info.madeFile && info.status === 'done' && !line.querySelector('.made-card')) line.append(madeFileCard(info.madeFile)); // OFFICE-MAKE
  if (info.artifact && info.status === 'done') {
    line.querySelector('.artifact-card')?.remove();
    line.append(artifactCard(info.artifact));
    // What the model made opens beside the chat, unless the browser is showing its work.
    loadArtifacts().then(() => (currentView() === 'browser' ? null : showArtifact(info.artifact.id))).catch(() => {});
  }
  foldSteps(msg);
  msg.scrollIntoView({ block: 'end' });
}

/**
 * The model asks the person something: click a choice (or tick several), or type an
 * answer. The reply waits, then carries on with the answer.
 */
/** The reply's bubble, for a card Bunny waits on: throws when a repaint took it off the page, so that is said (a card put there would never be seen). */
function liveBubble(bodyEl) {
  const msg = bodyEl.closest('.msg');
  if (!msg?.parentNode) throw new Error('A card could not be shown: the reply is off the page.');
  return msg;
}

function showLiveQuestion(bodyEl, info) {
  const msg = liveBubble(bodyEl);
  const card = element('form', { className: 'permission-prompt live-permission question-card', 'aria-label': 'Bunny has a question' });
  card.append(
    element('p', { className: 'capability-eyebrow', textContent: 'Bunny has a question' }),
    element('h4', { textContent: info.question }),
  );
  const picked = new Set();
  const choiceBox = element('div', { className: 'question-choices', role: info.multiple ? 'group' : 'radiogroup' });
  const text = info.secret // v0.1.20: a secret the person types for a program: masked, never shown again, never kept
    ? element('input', { type: 'password', className: 'question-text', autocomplete: 'off', placeholder: info.placeholder || 'Type it here', 'aria-label': 'Your answer (hidden)' })
    : element('textarea', { className: 'question-text', rows: 2, placeholder: info.placeholder || (info.choices?.length ? 'Or type your own answer…' : 'Type your answer…'), 'aria-label': 'Your answer' });
  const actions = element('div', { className: 'permission-actions' });
  const send = async (answer) => {
    state.openQuestion = null;
    syncSendStop();
    actions.replaceChildren(element('span', { className: 'hint', textContent: 'Sending…' }));
    for (const el of card.querySelectorAll('button, textarea, input')) el.disabled = true;
    try {
      await sendJSON(`/api/sessions/${state.sessionId}/question/${info.id}`, 'POST', answer);
      const said = answer.skipped ? 'Skipped' : info.secret ? '(hidden)' : [...(answer.choices ?? []), answer.text].filter(Boolean).join(', ');
      card.replaceChildren(element('p', { className: 'capability-eyebrow', textContent: 'Bunny asked' }),
        element('h4', { textContent: info.question }),
        element('p', { className: 'question-answer', textContent: answer.skipped ? 'You skipped this question.' : `You answered: ${said}` }));
    } catch (err) {
      actions.replaceChildren(element('span', { className: 'err', textContent: err.message }));
    }
  };
  for (const raw of info.choices ?? []) {
    const choice = typeof raw === 'string' ? { label: raw, reason: '', recommended: false } : raw;
    // A choice shows its label, why it fits, and whether Bunny recommends it.
    const parts = [
      element('span', { className: 'question-choice-label' }, choice.label,
        choice.recommended ? element('span', { className: 'tag question-recommended', textContent: 'Recommended' }) : null),
      choice.reason ? element('span', { className: 'question-choice-reason', textContent: choice.reason }) : null,
    ];
    if (info.multiple) {
      const box = element('input', { type: 'checkbox', 'aria-label': choice.label });
      box.addEventListener('change', () => (box.checked ? picked.add(choice.label) : picked.delete(choice.label)));
      choiceBox.append(element('label', { className: `question-choice is-check${choice.recommended ? ' is-recommended' : ''}` }, box, element('span', { className: 'question-choice-body' }, ...parts)));
    } else {
      // One click answers: the quickest way through.
      const b = button('', { className: `question-choice${choice.recommended ? ' is-recommended' : ''}`, 'aria-label': choice.label, onclick: () => send({ choices: [choice.label], text: text.value.trim() }) });
      b.append(element('span', { className: 'question-choice-body' }, ...parts));
      choiceBox.append(b);
    }
  }
  if (info.choices?.length) card.append(choiceBox);
  if (info.fixed) { // Bunny's own card (a limit asks to open one file): two buttons only. Typing would be ignored, so there is no box; Escape or closing the card keeps it protected
    card.addEventListener('keydown', (e) => { if (e.key === 'Escape') send({ skipped: true }); });
  } else {
    card.append(text);
    actions.append(
      button('Send', { type: 'submit', className: 'primary' }),
      button('Skip', { className: 'ghost', onclick: () => send({ skipped: true }) }),
    );
  }
  card.append(actions);
  card.addEventListener('submit', (e) => {
    e.preventDefault();
    const answer = { choices: [...picked], text: text.value.trim() };
    if (!answer.choices.length && !answer.text) { text.focus(); return; }
    send(answer);
  });
  // Enter sends the typed answer; Shift+Enter makes a new line.
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); card.requestSubmit(); } });
  // W4-12: the message box answers it too: "stop here" typed there is the choice with that name, anything else is the answer in words
  const norm = (x) => String(x).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  state.openQuestion = {
    card,
    answer: (typed) => {
      const hit = (info.choices ?? []).map((c) => (typeof c === 'string' ? c : c.label)).find((l) => norm(l) === norm(typed));
      send(hit ? { choices: [hit] } : info.fixed ? { skipped: true } : { text: typed });
    },
  };
  syncSendStop();
  msg.before(card);
  card.scrollIntoView({ block: 'end' });
  (info.choices?.length && !info.multiple ? card.querySelector('.question-choice') : text)?.focus();
}

/** A question asked earlier in the chat, with its choices and the answer given. */
function answeredQuestionCard(q) {
  const card = element('div', { className: 'permission-prompt question-card is-answered' });
  card.append(
    element('p', { className: 'capability-eyebrow', textContent: 'Bunny asked' }),
    element('h4', { textContent: q.question }),
  );
  if (q.choices?.length) {
    const list = element('div', { className: 'question-choices' });
    for (const c of q.choices) {
      const chosen = q.answer && q.answer.split(/, | \| /).includes(c.label);
      list.append(element('span', { className: `question-choice is-static${chosen ? ' is-chosen' : ''}`, title: c.reason || '' },
        element('span', { className: 'question-choice-label' }, c.label, c.recommended ? element('span', { className: 'tag question-recommended', textContent: 'Recommended' }) : null)));
    }
    card.append(list);
  }
  card.append(element('p', { className: 'question-answer', textContent: q.answer === 'Skipped' ? 'You skipped this question.' : q.answer ? `You answered: ${q.answer}` : 'Not answered' }));
  // W4-12: the choices above are only a record. Say so, and why nothing could be clicked, instead of leaving them looking like dead buttons.
  if (!q.answer) {
    card.classList.add('is-unanswered');
    card.append(element('p', { className: 'question-answer-note', textContent: 'Bunny stopped waiting (the window was closed or reloaded, or nobody answered in time), so this card can no longer be answered. Tell Bunny what you want in the message box.' }));
  }
  return card;
}

/** The model's thinking: folded under "Thinking…", open it to read along. */
/** How much of a step's result shows: all of it in the Verbose transcript view. */
const resultLimit = () => (state.settings?.transcriptView === 'verbose' ? 100_000 : 500);
/**
 * What a saved step shows. The chat keeps a short copy for display (1 200 characters) and, for the workspace's own file and command tools and connectors, a longer one (up to 8 000,
 * `modelResult`: never a result that looks like a secret, never in an incognito chat). The Verbose view shows the longer one when there is one. It is part of the saved chat, so every
 * client of the chat already has it: nothing new is sent and no route is added.
 */
const stepResultText = (m) => {
  const short = String(m.result ?? '');
  const longer = typeof m.modelResult === 'string' ? m.modelResult : '';
  return state.settings?.transcriptView === 'verbose' && longer.length > short.length ? longer : short;
};

/** The "Thought for" row as its own line in the thread, so it can sit among the steps. */
function thoughtRow(text, ms, above = '') {
  return element('div', { className: 'msg assistant thinking-row' }, thinkingBlock(text, { ms, above }));
}

/** A finished stretch of thinking as a quiet row: "Thought for 21s" (just "Thought" when the time was not kept, as in old chats). */
function thinkingBlock(text, { ms = 0, above = '' } = {}) {
  const box = element('details', { className: 'thinking' });
  if (['thinking', 'verbose'].includes(state.settings?.transcriptView)) box.open = true;
  box.append(
    element('summary', { textContent: Number(ms) >= 1000 ? `Thought for ${fmtDuration(Number(ms))}` : 'Thought' }),
    element('div', { className: 'thinking-text', textContent: text }),
  );
  const first = firstSentence(text, above);
  if (first) box.firstChild.append(element('span', { className: 'thought-first', textContent: ` · ${first}` }));
  return box;
}
/** The model's checklist: drawn as one list that updates in place, and in the Tasks pane. */
function taskList(tasks) {
  const tl = element('div', { className: 'task-list', role: 'list', 'aria-label': 'Plan' });
  for (const task of tasks) {
    const ti = element('div', { className: `task-item${task.done ? ' is-done' : ''}${task.state === 'doing' ? ' is-doing' : ''}`, role: 'listitem' });
    ti.append(element('div', { className: 'checkbox' + (task.done ? ' checked' : ''), 'aria-hidden': 'true' }),
      element('span', { className: 'text', textContent: task.text }),
      element('span', { className: 'sr', textContent: task.done ? ' (done)' : task.state === 'doing' ? ' (doing now)' : ' (to do)' }));
    tl.append(ti);
  }
  return tl;
}
function showLiveTasks(bodyEl, tasks) {
  state.liveTasks = tasks; // kept for a chat that arrives while this reply runs
  const msg = bodyEl.closest('.msg');
  if (!msg) return;
  let live = msg.parentNode?.querySelector('.live-tasks');
  if (!msg.parentNode) return;
  if (!live) {
    live = element('div', { className: 'msg assistant live-tasks' });
    msg.before(live);
  }
  live.replaceChildren(...[hopTrail(tasks), taskList(tasks)].filter(Boolean)); // CH8: the plan with its hop trail while the reply runs
  renderTasksPane(tasks);
}
/** The Tasks pane shows the latest plan in this chat. */
function renderTasksPane(tasks) {
  const host = $('tasks-content');
  if (!host) return;
  if (!tasks?.length) {
    host.replaceChildren(element('div', { className: 'pane-empty tasks-empty' }, element('span', { textContent: say('tasks.empty') })));
    return;
  }
  const done = tasks.filter((t) => t.done).length;
  host.replaceChildren(element('p', { className: 'hint tasks-progress', textContent: say('tasks.progress', { done, total: tasks.length }) }), taskList(tasks));
}

/**
 * What cut a reply short when it was not the person: the server follows a failed reply with its error note, or with the reply of the
 * model that took over, and follows a Stop with nothing. 'connection', 'failed', or null for a Stop.
 */
function cutOffBy(m) {
  // notes kept in the chat (a summary, an engine switch, a suggestion) are not replies: they are looked past
  const next = state.messages.slice(state.messages.indexOf(m) + 1).find((x) => x.role === 'user' || ['text', 'partial', 'error', 'tool_call'].includes(x.kind ?? 'text') && !(x.kind === 'error' && x.unfinished));
  return next?.role === 'assistant' && next.kind === 'error' ? causeOf(next) : null;
}
const causeOf = (note) => (note.stopped ? 'stopped' : note.closed ? 'closed' : /terminated|socket|ECONN|fetch failed|network|could not reach|cannot reach|unreachable/i.test(note.content ?? '') ? 'connection' : 'failed');

/** The reason of a failed reply: the first sentence of the note, without the "<model> could not finish:" in front of it. */
function failedReason(content) {
  const said = String(content ?? '').replace(/^.*?could not finish: /, '').trim();
  const first = /^.*?[.!?](?=\s|$)/s.exec(said)?.[0] ?? said.split('\n')[0];
  const reason = first.replace(/[.]$/, '');
  return reason.length > 160 ? `${reason.slice(0, 159)}…` : reason;
}
const failedLine = (content) => (failedReason(content) ? `The reply failed: ${failedReason(content)}` : 'The reply failed');

/** "What went wrong", at the bottom of the card: the line with the reason, opening to the provider's own words. */
function whyRow(note) {
  const why = element('div', { className: 'why' });
  const group = element('div', { className: 'tool-group' });
  const line = element('button', { className: 'tool-group-line', type: 'button', 'aria-expanded': 'false' });
  const short = note.closed ? 'Bunny was closed before it finished' : failedReason(note.content);
  line.append(chevron(), element('span', { className: 'tool-group-summary', textContent: short ? `What went wrong: ${short}` : 'What went wrong' }));
  line.addEventListener('click', () => { const open = !group.classList.contains('is-open'); group.classList.toggle('is-open', open); line.setAttribute('aria-expanded', String(open)); });
  const copy = button('Copy', { className: 'ghost small' });
  copy.addEventListener('click', async () => { flash(copy, (await copyText(note.content ?? '')) ? 'Copied' : 'Copy failed'); });
  const another = button('Choose another model', { className: 'ghost small' });
  another.addEventListener('click', () => $('picker-button')?.click());
  const rows = element('div', { className: 'tool-group-rows' });
  rows.append(element('p', { className: 'why-text', textContent: note.content ?? '' }), element('div', { className: 'stopped-actions' }, copy, another));
  group.append(line, rows);
  why.append(group);
  return why;
}

/** A step a close left open: the person says whether it happened. Bunny never does it again by itself. */
function unknownStep(step) {
  const name = element('b', { textContent: step.unfinished });
  if (step.answered === 'done') return element('p', { className: 'stopped-then' }, name, ': you said it was done. Bunny will not do it again.');
  const what = step.command ? 'command' : 'step';
  const here = !isDevicePage() && !state.incognito; // answered in Bunny's own window only; elsewhere it is only said
  const box = element('div', { className: 'unknown-box', role: 'group', 'aria-label': `A ${what} that may not have finished` });
  const answer = async (said) => {
    const res = await sendJSON(`/api/sessions/${state.sessionId}/steps/${step.id}`, 'POST', { answer: said }).catch(() => null);
    if (!res || res.ok === false) return false;
    step.answered = said;
    return true;
  };
  const done = button('It was done', { className: 'ghost small' });
  done.addEventListener('click', async () => { if (await answer('done')) { const card = box.closest('.stopped-report'); box.replaceWith(unknownStep(step)); unlockContinue(card); } });
  const again = button('Do it again', { className: 'ghost small' });
  again.addEventListener('click', async () => { if (await answer('again')) send(`Do this ${what} again now, and nothing else: ${step.unfinished}`); });
  box.append(
    element('p', { className: 'unknown-title', textContent: `One ${what} may not have finished` }),
    element('p', {}, name, element('br'), 'Bunny closed while doing it, so it isn’t known whether it happened. Bunny will not do it again by itself.'),
    here ? element('div', { className: 'stopped-actions' }, done, again) : element('p', { className: 'hint', textContent: isDevicePage() ? 'You can say whether it happened in Bunny on your computer.' : 'Bunny will ask before doing it again.' }),
  );
  return box;
}
function unlockContinue(card) {
  if (!card || card.querySelector('.unknown-box')) return;
  const go = card.querySelector('[data-continue]');
  if (go) go.disabled = false;
  card.querySelector('[data-choose]')?.remove();
}

/**
 * A reply that stopped is a report, not silence: how many steps ran, what was done, and a way on.
 * Shown only when steps ran. `note` is the failure note of a reply that was interrupted; without it the person stopped it.
 */
function stoppedReport(m, note = null) {
  const at = state.messages.indexOf(m);
  if (!note && cutOffBy(m)) return null;
  const steps = []; let checkpoint = m.checkpoint ? m : null;
  for (let i = at - 1; i >= 0 && state.messages[i].role !== 'user'; i -= 1) {
    const x = state.messages[i];
    if (x.kind === 'tool_call' && !x.question) steps.unshift(x);
    if (!checkpoint && x.checkpoint) checkpoint = x;
  }
  if (!steps.length) return null;
  const ran = steps.filter((x) => !x.unfinished);
  const n = `${ran.length < 10 ? NUMBER_WORDS[ran.length] : ran.length} ${ran.length === 1 ? 'step' : 'steps'}`;
  const box = element('div', { className: 'stopped-report', role: 'status' });
  const cause = note ? causeOf(note) : null;
  box.append(
    element('h4', { textContent: note ? say('report.cutOff') : 'Stopped' }),
    element('p', { textContent: note ? say(cause === 'stopped' ? 'report.ended' : cause === 'connection' ? 'report.dropped' : cause === 'closed' ? 'report.closed' : 'report.brokeOff', { n }) : `You stopped Bunny after ${n}.` }),
  );
  if (ran.length) {
    box.append(element('p', { className: 'stopped-done-label', textContent: 'Done:' }));
    const done = element('ul', { className: 'stopped-done' });
    for (const part of summariseSteps(ran).split(', ')) done.append(element('li', { textContent: part.charAt(0).toUpperCase() + part.slice(1) }));
    box.append(done);
  }
  const unsure = note ? steps.filter((x) => x.unfinished) : [];
  for (const step of unsure) box.append(unknownStep(step));
  const actions = element('div', { className: 'stopped-actions' });
  const go = button('Continue', { className: 'primary small', onclick: () => send('continue') }); // the draft in the box stays
  go.dataset.continue = '';
  actions.append(go);
  if (!isDevicePage() && !state.incognito && unsure.some((x) => !x.answered)) {
    go.disabled = true;
    const hint = element('span', { className: 'hint', textContent: 'Choose above first.' });
    hint.dataset.choose = '';
    actions.append(hint);
  }
  if (checkpoint?.checkpoint?.files && !checkpoint.checkpoint.restored) {
    actions.append(button('Undo these changes', {
      className: 'ghost small',
      onclick: () => document.querySelector(`.msg[data-id="${checkpoint.id}"] .undo-bar button`)?.click(),
    }));
  }
  box.append(actions);
  if (note) box.append(whyRow(note));
  return box;
}

/** CH16: the files a reply changed, from the same answer the Changes tab reads (matched by the checkpoint's id). One fetch per checkpoint; missing, refused or old data leaves the count alone. */
const changeRowsById = new Map();
function changeRowsFor(cpId) {
  if (!changeRowsById.has(cpId)) {
    changeRowsById.set(cpId, getJSON(`/api/sessions/${state.sessionId}/changes`)
      .then((r) => r?.checkpoints?.find((c) => c.id === cpId)?.files ?? null).catch(() => null));
  }
  return changeRowsById.get(cpId);
}
const middleShort = (p, max = 44) => (p.length <= max ? p : `${p.slice(0, 18)}…${p.slice(-(max - 19))}`);
function openChangeRow(file) {
  let tab = document.querySelector('#wb-tabs [data-view="diff"]');
  if (!tab || tab.offsetParent === null) { $('rail-toggle')?.click(); tab = document.querySelector('#wb-tabs [data-view="diff"]'); }
  tab?.click();
  if (!file) return;
  let tries = 0;
  const find = () => {
    const row = [...document.querySelectorAll('#diff-content .change-row')].find((r) => r.querySelector('.path')?.textContent === file);
    if (row) { row.scrollIntoView?.({ block: 'nearest' }); if (row.getAttribute('aria-expanded') !== 'true') row.click(); } else if ((tries += 1) < 20) setTimeout(find, 150);
  };
  find();
}
function paintChangeRows(list, files) {
  if (!files?.length || !list.isConnected) return;
  const shown = files.slice(0, 8);
  for (const f of shown) {
    list.append(element('button', { type: 'button', className: 'change-file', title: f.path, onclick: () => openChangeRow(f.path) },
      element('span', { className: 'change-file-name', textContent: middleShort(f.path) }),
      f.tooLarge ? element('span', { className: 'change-file-note', textContent: 'too large to count' })
        : element('span', { className: 'change-file-counts' }, element('span', { className: 'add', textContent: `+${f.added}` }), element('span', { className: 'del', textContent: `\u2212${f.removed}` }))));
  }
  if (files.length > shown.length) list.append(element('button', { type: 'button', className: 'change-file change-more', textContent: `and ${files.length - shown.length} more`, onclick: () => openChangeRow(null) }));
}
/** "Undo file changes": put back every file this reply wrote or edited. */
function undoBar(m) {
  const n = m.checkpoint.files;
  const bar = element('div', { className: 'undo-bar' });
  if (m.checkpoint.restored) {
    bar.append(element('span', { className: 'hint', textContent: say('undo.done', { n }) }));
    return bar;
  }
  bar.append(
    element('b', { className: 'undo-title', textContent: say('undo.changed', { n }) }),
    button(say('undo.look'), { className: 'ghost sm', onclick: () => openChangeRow(null) }),
    button(say('rewind.further'), { className: 'ghost sm', onclick: () => openRewindPanel(rewindCtx()) }),
    button(say('undo.button'), {
      className: 'ghost sm',
      onclick: async (e) => {
        const b = e.currentTarget;
        if (!(await askConfirm({ title: say('undo.confirmTitle'), lines: [say('undo.confirmBody', { n, files: say(n === 1 ? 'undo.fileOne' : 'undo.fileMany') })], dim: say('undo.confirmNote'), action: say('undo.confirmGo'), danger: false })).ok) return;
        b.disabled = true;
        try {
          const r = await sendJSON(`/api/sessions/${state.sessionId}/checkpoints/${m.checkpoint.id}/restore`, 'POST');
          m.checkpoint.restored = true;
          bar.replaceWith(undoBar(m));
          flashStatus(say('undo.restored', { n: r.restored }));
          state.browser?.refresh?.();
        } catch (err) {
          b.disabled = false;
          // a file changed since this reply: ask in words, through the same preview as a rewind (REWIND G1)
          if (err.code === 'rewind.changed' || /changed since this reply/i.test(err.message ?? '')) { confirmRewind(rewindCtx(), { cp: m.checkpoint.id }, 'before this reply'); return; }
          $('error').textContent = err.message;
        }
      },
    }));
  const list = element('div', { className: 'change-files' });
  bar.append(list);
  changeRowsFor(m.checkpoint.id).then((files) => paintChangeRows(list, files));
  return bar;
}

/** REWIND: what the Rewind panel and its confirm card need from the chat. */
function rewindCtx() {
  return {
    sessionId: state.sessionId,
    messages: () => state.messages,
    running: () => Boolean(state.streaming),
    openChat: (id) => { loadSessions().then(() => goToChat(id)); },
    onDone: async () => {
      try { state.session = await getJSON(`/api/sessions/${state.sessionId}`); state.messages = state.session.messages ?? state.messages; paintMessages(); } catch { /* the pane refresh below still runs */ }
      state.browser?.refresh?.();
      state.workPanes?.refresh?.();
    },
  };
}

/** A card for another chat a step started or talked to: a helper, a background chat. */
function linkedChatCard(c) {
  const status = { working: say('card.working'), done: say('card.finished'), failed: say('card.stopped') }[c.status] ?? '';
  const card = element('div', { className: 'artifact-card linked-card' },
    element('span', { className: 'artifact-thumb thumb-chat', 'aria-hidden': 'true' }, icon('branch')),
    element('span', { className: 'artifact-card-info' },
      element('span', { className: 'artifact-card-title', textContent: c.title ?? 'Chat' }),
      element('span', { className: 'artifact-card-kind', textContent: [say('card.chat'), c.model ? c.model.split('/').pop() : '', status].filter(Boolean).join(' · ') })));
  card.append(button(say('card.openChat'), {
    className: 'ghost sm', 'aria-label': `Open the chat ${c.title ?? ''}`,
    // Leaving now would stop the reply that is still coming in.
    onclick: () => (state.streaming ? flashStatus(say('card.wait')) : goToChat(c.id)),
  }));
  return card;
}

/** OFFICE-MAKE: a Word, Excel or PowerPoint file made in a chat with no folder: its name, kind and size, and Open, Save as… and Show in folder. In a plain browser, Open and Save as are a download. */
function madeFileCard(f) {
  const chat = state.sessionId;
  const url = `/api/sessions/${chat}/made/${f.id}`;
  const desk = window.bunnyDesktop?.made ?? null;
  const size = f.size >= 1048576 ? `${(f.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`;
  const said = element('span', { className: 'hint made-said', role: 'status' });
  const run = (job) => job().then((r) => { said.textContent = r && r.ok === false ? (r.message ?? 'That did not work.') : r?.saved ? 'Saved.' : ''; }).catch(() => { said.textContent = 'That did not work.'; });
  const download = () => { const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.append(a); a.click(); a.remove(); };
  const card = element('div', { className: 'artifact-card made-card' },
    element('span', { className: `artifact-thumb thumb-made thumb-${String(f.kind).toLowerCase()}`, 'aria-hidden': 'true' }, icon('artifact')),
    element('span', { className: 'artifact-card-info' },
      element('span', { className: 'artifact-card-title', textContent: f.name }),
      element('span', { className: 'artifact-card-kind', textContent: `${f.kind} · ${size}` })));
  const actions = element('span', { className: 'made-actions' });
  actions.append(button('Open', { className: 'ghost sm', 'aria-label': `Open ${f.name}`, onclick: () => (desk ? run(() => desk.open(chat, f.id)) : download()) }));
  actions.append(button('Save as…', { className: 'ghost sm', 'aria-label': `Save ${f.name} as`, onclick: () => (desk ? run(() => desk.save(chat, f.id)) : download()) }));
  if (desk) actions.append(button('Show in folder', { className: 'ghost sm', 'aria-label': `Show ${f.name} in its folder`, onclick: () => run(() => desk.show(chat, f.id)) }));
  card.append(actions, said);
  return card;
}

/** A card in the chat for an artifact the model made: its name, what it is, and Open. */
function artifactCard(a) {
  const kind = { html: say('card.page'), code: say('card.code'), markdown: say('card.document') }[a.kind] ?? 'Artifact';
  const called = state.artifacts.find((x) => x.id === a.id)?.givenName ?? a.title; // the person's own name wins
  const card = element('div', { className: 'artifact-card', dataset: { artifact: a.id ?? '', title: a.title ?? 'Artifact' } },
    element('span', { className: `artifact-thumb thumb-${a.kind ?? 'markdown'}`, 'aria-hidden': 'true' }, icon('artifact')),
    element('span', { className: 'artifact-card-info' },
      element('span', { className: 'artifact-card-title', textContent: called ?? 'Artifact' }),
      element('span', { className: 'artifact-card-kind', textContent: kind })));
  card.append(button(say('card.open'), {
    className: 'ghost sm', 'aria-label': `Open ${called ?? 'artifact'}`,
    onclick: () => showArtifact(a.id).catch((err) => { $('error').textContent = err.message.includes('404') ? 'That artifact was deleted.' : err.message; }),
  }));
  return card;
}

/** Fold or unfold a long code block in a reply. */
function setFolded(pre, folded) {
  pre.classList.toggle('is-folded', folded);
  const lines = pre.dataset.lines ?? '';
  for (const b of pre.querySelectorAll('[data-fold]')) {
    b.setAttribute('aria-expanded', String(!folded));
    b.textContent = b.classList.contains('code-fold-top') ? say(folded ? 'code.expand' : 'code.collapse') : (folded ? say('code.showAll', { n: lines }) : say('code.showLess'));
  }
}

/** The model asked for something it does not have: the person chooses. */
/** LOCAL-MODELS: the plain error of a local model is a card with its buttons (design-local-models, section 6), not a red line. */
function showLocalError(bodyEl, info) {
  const foot = $('error')?.parentElement; // the card lives by the message box: the thread is drawn again after an error, and would take it away
  if (!foot) return;
  document.querySelectorAll('.local-error-card').forEach((n) => n.remove());
  const card = element('div', { className: 'permission-prompt live-permission capability-card local-error-card' });
  card.dataset.localError = info.code;
  const title = { 'local.memory': (info.message.match(/^Not enough memory to load [^.]*/) ?? ['Not enough memory'])[0], 'local.missing': "Bunny local isn't set up on this PC", 'local.changed': "Bunny local's program changed on disk" }[info.code] ?? 'Bunny local';
  card.append(element('p', { className: 'capability-reason' }, element('b', { textContent: title }), document.createElement('br'), document.createTextNode(info.message.slice(info.message.startsWith(title) ? title.length : 0).replace(/^\.\s*/, ''))));
  const actions = element('div', { className: 'permission-actions' });
  if (info.code === 'local.memory') {
    actions.append(button('Choose a smaller model', { className: 'primary', onclick: () => { card.remove(); $('picker-button')?.click(); } }), button('Try again', { onclick: () => { card.remove(); $('send')?.click(); } }));
  } else {
    actions.append(button(info.code === 'local.changed' ? 'Set up again' : 'Set up Bunny local', { className: 'primary', onclick: () => { card.remove(); openSettings('providers'); } }), button('Not now', { onclick: () => card.remove() }));
  }
  card.append(actions);
  foot.before(card);
}

/** Bunny could not save part of this chat: a line under the last reply, kept through repaints until the next message is sent. */
function keepNotSaved(info) {
  state.notSaved = { chat: state.sessionId, text: info.text };
  paintNotSaved();
}

function paintNotSaved() {
  $('not-saved')?.remove();
  if (!state.notSaved || state.notSaved.chat !== state.sessionId) return;
  const translated = say('chat.notSaved');
  const host = $('messages');
  const reply = [...host.children].findLast((n) => n.matches('.msg.assistant:not(.live-tool)'));
  (reply ?? host).append(element('div', { id: 'not-saved', className: 'not-saved', role: 'status' },
    element('b', { textContent: '!', 'aria-hidden': 'true' }),
    element('span', { textContent: translated === 'chat.notSaved' ? state.notSaved.text : translated })));
}

/** W4-14e: a plain note in the chat from Bunny's server, with the folder picker when a folder is what is missing. */
function showLiveNotice(bodyEl, info) {
  const msg = bodyEl.closest('.msg');
  if (!msg) return;
  const card = element('div', { className: 'permission-prompt live-permission capability-card' });
  card.dataset.capability = info.capability; // lets a browser page tell which kind of card this is
  card.append(element('p', { className: 'capability-reason', textContent: String(info.text ?? '') }));
  if (info.folderPicker) {
    const actions = element('div', { className: 'permission-actions' });
    actions.append(button(say('cap.folder'), { className: 'primary', onclick: async () => { await chooseFolder(); } }));
    card.append(actions);
  }
  msg.before(card);
}

function showLiveCapability(bodyEl, info) {
  const msg = liveBubble(bodyEl);
  if (info.capability === 'code_mode' || info.capability === 'copy_files') {
    const sid = state.sessionId; // the card belongs to the chat it appeared in
    const card = buildFolderCard(info, {
      say, element, button, device: !devicePicks(), onDevice: isDevicePage(), mode: currentPermissionMode, pick: () => pickFolderChecked(sid), write: saveFolder,
      nameOf: (path) => String(path).split(/[\\/]/).filter(Boolean).pop() ?? String(path),
      subfolderHint: () => state.session?.title ?? '',
      answer: (body) => sendJSON(`/api/sessions/${sid}/capability/${info.id}`, 'POST', body),
      trustOpen: async () => { if (state.sessionId !== sid) return 'error'; const r = await showTrustCard().catch(() => 'error'); if (state.sessionId !== sid || r === 'error') return 'error'; return document.getElementById('fr-trust-card') ? 'open' : 'none'; },
      trustSettled: () => new Promise((done) => { const t = setInterval(() => { if (!document.getElementById('fr-trust-card') || !document.querySelector('.folder-card')) { clearInterval(t); done(); } }, 250); }),
    });
    msg.before(card);
    card.scrollIntoView({ block: 'end' });
    return;
  }
  const yesLabel = {
    leave_plan_mode: say('cap.leavePlan'),
    computer_use: say('cap.computer'),
    custom_tools: say('cap.build'),
    new_tool: say('cap.newTool'),
    switch_on_added: 'Switch on',
    sign_in: say('cap.signIn'),
    connector_sign_in: say('cap.connectorSignIn'),
    pc_search: say('cap.pcSearch'),
  }[info.capability] ?? 'Allow';
  const card = element('div', { className: 'permission-prompt live-permission capability-card' });
  card.append(
    element('p', { className: 'capability-eyebrow', textContent: say('cap.eyebrow') }),
    element('h4', { textContent: info.title ?? info.capability }),
  );
  if (info.reason) card.append(element('p', { className: 'capability-reason', textContent: info.reason }));
  if (info.capability === 'computer_use') card.append(element('p', { className: 'hint', textContent: say('cap.computerHint') }));
  if (info.capability === 'custom_tools') card.append(element('p', { className: 'hint', textContent: say('cap.buildHint') }));
  if (info.capability === 'sign_in') card.append(element('p', { className: 'hint', textContent: say('cap.signInHint') }));
  if (info.capability === 'connector_sign_in') card.append(element('p', { className: 'hint', textContent: say('cap.connectorSignInHint') }));
  if (info.capability === 'pc_search') card.append(element('p', { className: 'hint', textContent: say('cap.pcSearchHint') }));
  const actions = element('div', { className: 'permission-actions' });
  const answer = async (granted) => {
    try {
      if (granted && info.capability === 'sign_in') openSettings('profile'); // F5-4: the sign-in is in Settings › Profile
      actions.replaceChildren(element('span', { className: 'hint', textContent: granted ? say('cap.given') : say('cap.notNow') }));
      await sendJSON(`/api/sessions/${state.sessionId}/capability/${info.id}`, 'POST', { granted });
      if (granted && info.capability === 'leave_plan_mode') { // the server moved this chat to Ask: show it
        if (state.session) state.session.permissionMode = 'ask';
        const picker = $('permission-mode');
        if (picker) picker.value = 'ask';
        syncModeMenu();
      }
    } catch (err) {
      actions.replaceChildren(element('span', { className: 'err', textContent: err.message }));
    }
  };
  actions.append(
    button(yesLabel, { className: 'primary', onclick: () => answer(true) }),
    button(say('cap.notNow'), { className: 'ghost', onclick: () => answer(false) }),
  );
  card.append(actions);
  msg.before(card);
  card.scrollIntoView({ block: 'end' });
}

/** The model asked to do something in the browser panel: show the panel, do it, answer. */
async function runBrowserAction(info) {
  let answer;
  try {
    if (currentView() !== 'browser') openView('browser');
    answer = await state.browser.act(info.action, info.args ?? {});
  } catch (err) {
    answer = { error: err.message };
  }
  try {
    await sendJSON(`/api/sessions/${state.sessionId}/browser/${info.id}`, 'POST', answer ?? { error: 'No answer' });
  } catch { /* the reply ended meanwhile */ }
}

/** An edit or command waiting for the person's OK. */
function showLivePermission(bodyEl, info) {
  const msg = liveBubble(bodyEl);
  const card = element('div', { className: 'permission-prompt live-permission' });
  card.append(element('h4', { textContent: info.choices ? info.title : `Allow: ${String(info.title).replace(/[?\s]+$/, '')}?` }));
  if (info.detail) card.append(element('pre', { className: 'code' }, element('code', { textContent: info.detail })));
  // what Allow and Deny mean comes in its own field, set by the server from fixed text on three cards only; the page never looks for it inside the card's text, which a command or a model can write
  if (typeof info.answers === 'string' && info.answers) card.append(element('div', { className: 'permission-answers', textContent: info.answers }));
  const actions = element('div', { className: 'permission-actions' });
  const answer = async (allowed, forSession = false, choice = null) => {
    actions.replaceChildren(element('span', { className: 'hint', textContent: choice ? (info.choices.find((c) => c.id === choice)?.label ?? 'Answered') : allowed ? (forSession ? 'Allowed for this chat' : 'Allowed') : 'Denied' }));
    try {
      await sendJSON(`/api/sessions/${state.sessionId}/permission/${info.id}`, 'POST', choice ? { allowed, choice } : forSession ? { allowed, forSession: true } : { allowed });
    } catch (err) {
      actions.replaceChildren(element('span', { className: 'err', textContent: err.message }));
    }
  };
  // F9: the kind button, the tick that shows the exact rule, and the one fixed line that says why a kind is not offered. The words come from the server (fixed strings and the call's own arguments).
  let tick = null;
  const answerKind = async () => {
    const saveRule = Boolean(tick?.checked);
    actions.replaceChildren(element('span', { className: 'hint', textContent: info.kind.replyOnly ? 'Allowed for this task' : 'Allowed for this chat' }));
    try { await sendJSON(`/api/sessions/${state.sessionId}/permission/${info.id}`, 'POST', saveRule ? { allowed: true, kind: true, saveRule: true } : { allowed: true, kind: true }); } catch (err) { actions.replaceChildren(element('span', { className: 'err', textContent: err.message })); }
  };
  if (info.choices) actions.append(...info.choices.map((c) => button(c.label, { className: c.primary ? 'primary' : 'ghost', onclick: () => answer(c.id !== 'no', false, c.id) })));
  else actions.append(
    button(info.kind ? 'Allow once' : 'Allow', { className: 'primary', onclick: () => answer(true) }),
    ...(info.kind ? [button(info.kind.button.replace(/`([^`]*)`/g, '$1'), { className: 'ghost', onclick: answerKind })] : []),
    ...(info.forSession ? [button('Allow for this chat', { className: 'ghost', onclick: () => answer(true, true) })] : []),
    button(info.kind ? "Don't allow" : 'Deny', { className: 'ghost deny', onclick: () => answer(false) }),
  );
  card.append(actions);
  if (info.kind?.rule) {
    tick = element('input', { type: 'checkbox', id: `kind-save-${info.id}` });
    card.append(element('label', { className: 'kind-tick', htmlFor: tick.id }, tick, element('span', {}, 'Also save as a rule for this folder', element('span', { className: 'hint', textContent: ` Saves exactly: ${String(info.kind.rule).replace(/`/g, '')}` }))));
  }
  if (info.reason) card.append(element('div', { className: 'hint kind-reason', textContent: info.reason }));
  if (!info.kind && !info.reason && document.querySelector('meta[name="bunny-csrf"]')) card.append(element('div', { className: 'hint kind-reason', textContent: '"For this chat" can be given only on the PC.' }));
  msg.before(card);
  card.scrollIntoView({ block: 'end' });
}

/** Ask again for the newest reply, keeping the user turn as-is. */
/**
 * A newer version, downloaded from GitHub Releases and checked, waits for a restart.
 * The bar offers it; "Later" hides it until the next start (it installs on quit anyway).
 */
function bindUpdates() {
  const updates = window.bunnyDesktop?.updates;
  if (!updates) return;
  let dismissed = false;
  const show = (s) => {
    const bar = $('update-banner');
    if (!bar) return;
    bar.hidden = dismissed || s?.state !== 'ready';
    if (s?.state === 'ready') $('update-text').textContent = `Bunny AI ${s.latest} is ready. It installs when you restart.`;
  };
  updates.get().then(show).catch(() => {});
  updates.onStatus(show);
  $('update-install')?.addEventListener('click', () => {
    $('update-install').disabled = true;
    $('update-text').textContent = 'Restarting to update…';
    updates.install().catch(() => {});
  });
  $('update-later')?.addEventListener('click', () => { dismissed = true; $('update-banner').hidden = true; });
}

/** The model a retry or an edit asks: Auto's pick in Auto, otherwise the one picked by hand. */
function retryPick() {
  if (state.modelAuto && state.autoPick) return { providerId: state.autoPick.providerId, model: state.autoPick.id };
  return { providerId: state.selected?.providerId, model: state.selected?.model };
}

/**
 * Ask the candidate models one after another until one answers (T-3): Auto's best models for the job, or the model you picked and then the same model on its other providers and the best others.
 * A failure of the model itself (busy, no credits, refused, empty, cut off mid-work, unreachable) goes to the next one; what was already done is saved, and the server hands the steps (and the last pictures)
 * to the next model. LT-2: the same loop serves a first send and "Try again", so neither ends on the first model's failure.
 */
/** A line said once per chat (the model notices of v0.1.20 F). */
function noteOnce(kind, text) {
  state.notedOnce ??= new Set();
  const key = `${state.sessionId ?? 'new'}:${kind}`;
  if (state.notedOnce.has(key)) return;
  state.notedOnce.add(key);
  flashStatus(text, 9000);
}

/** Refusals the server makes before it saves anything: no other model is asked (the message would not be in that send), and the words and files go back into the box. */
const refusedUnsaved = (code) => Boolean(code) && (code.startsWith('attachment.') || ['chat.busy', 'model.choose', 'model.notSelected', 'provider.notConnected'].includes(code));

async function streamWithFallback({ bodyEl, text, files = [], job, skillCall = null, offlineLocal = null, firstIsRetry = false, firstMood = 'waiting' }) {
  // W6-19: a picture job on a model chosen by hand that cannot see is said out loud, once, before it starts
  const eyes = noEyesWarning({ job, modelAuto: Boolean(state.modelAuto), modelName: state.selected?.model, canSee: state.selected ? canSee(state.selected.providerId, state.selected.model) : true });
  if (eyes) state.tryingNote = eyes; // the status line while the reply starts (cleared when it ends)
  const fixed = state.selected ? [{ providerId: state.selected.providerId, providerName: state.selected.providerName, id: state.selected.model, displayName: state.selected.model }] : [];
  const codeJob = job === 'code' || state.workMode === 'code';
  let autoRanked = state.modelAuto ? preferLastAnswered(rankModels(state.models, job), lastAnswered()) : [];
  if (state.modelAuto && codeJob && !offlineLocal) { // v0.1.20 F: Auto in a Code job keeps to models that passed the Code live tests
    const only = codeReadyOnly(autoRanked);
    autoRanked = only.models;
    if (only.none) noteOnce('code-auto', "Bunny's Auto can't find a model tested for Code jobs, so it uses the best it has and may miss steps. Pick one yourself if you prefer.");
    else if (only.dropped) noteOnce('code-auto', "Auto left out models that haven't passed Code tests yet.");
  } else if (!state.modelAuto && codeJob && !offlineLocal && fixed[0] && state.models.find((m) => m.id === fixed[0].id && m.providerId === fixed[0].providerId)?.codeState === 'notReady') {
    noteOnce('code-picked', `'${fixed[0].displayName}' hasn't passed Bunny's Code tests, so it may miss steps on this one.`);
  }
  const candidates = offlineLocal ? [...offlineLocal] : (state.modelAuto ? autoRanked.slice(0, 4) : fixed);
  if (!candidates.length) candidates.push(...fixed);
  // A model you picked yourself is used first. Only when it is busy (rate limit, overloaded,
  // not answering) does the reply go to the best other model for the job, and you are told.
  // A model on this PC that was picked by hand is the only one asked: the message goes to no other model by itself, online or not, whatever that setting says.
  const fallbackOn = !state.modelAuto && !offlineLocal && !(state.selected && runsOnThisPc(state.selected)) && state.settings?.fallbackWhenBusy !== false;
  // W4-13 slice 3: the same model on its other providers (the person's order) comes before any other model
  let sameModel = [];
  if (fallbackOn && state.selected) {
    const group = state.models.filter((m) => m.id === state.selected.model);
    sameModel = group.length ? providerRowsInOrder(group).filter((m) => m.providerId !== state.selected.providerId && !m.unavailable) : [];
    candidates.push(...sameModel);
  }
  if (fallbackOn) {
    candidates.push(...rankModels(state.models, job).filter((m) => m.id !== state.selected?.model).slice(0, 2));
  }
  // Errors that are not the model's fault: another model would not help.
  const notTheModel = new Set(['chat.busy', 'speech.failed','model.notSelected', 'provider.notConnected', 'request.invalidJson', 'local.memory', 'local.missing', 'local.changed', 'local.notRunning']);
  let result = { meter: null, aborted: false };
  // T-3: models are tried one at a time, at most MAX_ATTEMPTS, and a provider that just failed as a whole
  // (unreachable, bad key) is skipped for the rest of this send. Only the last failure is shown, once.
  let MAX_ATTEMPTS = Math.min(6, offlineLocal ? candidates.length : state.modelAuto ? Math.max(3, candidates.length) : 3 + sameModel.length); // Auto may use every candidate (up to 4): a run that needs several models in a row (LT-2)
  const queue = [...candidates];
  const failures = []; // { name, providerId, reason }
  const badProviders = new Set();
  // A provider that answers with its own error (500 and the like) is asked at most SERVER_ERRORS times for one message, all its models counted together.
  const SERVER_ERRORS = 3;
  const errorsOf = new Map(); // providerId → how many such answers
  const spent = (m) => (errorsOf.get(m.providerId) ?? 0) >= SERVER_ERRORS;
  let attempt = 0;
  let pick = null;
  let ranStep = false; // in any attempt
  while (queue.length && attempt < MAX_ATTEMPTS) {
    pick = queue.shift();
    if (spent(pick)) continue;
    if (badProviders.has(pick.providerId) && queue.some((q) => !badProviders.has(q.providerId))) continue;
    const i = attempt;
    attempt += 1;
    const stillToTry = () => queue.filter((q) => !badProviders.has(q.providerId) && !spent(q)).length;
    const f0 = failures[0];
    // the same model on the next provider ('provider'), or another model once no provider had it left ('model')
    const switchKind = !f0 || !state.selected || f0.modelId !== state.selected.model ? undefined
      : (pick.id === f0.modelId ? 'provider' : (sameModel.length ? 'model' : undefined));
    const failed = switchKind === 'provider' ? f0.providerName : (f0?.name ?? null);
    $('error').textContent = '';
    if (offlineLocal && i) document.querySelectorAll('.local-error-card').forEach((n) => n.remove()); // the last one's card goes when the next is tried
    // LT-2: while Auto is on, the chip shows the model that is really being asked now (the job of THIS message, and the next model after a failure), never an older pick.
    if (state.modelAuto) { state.autoPick = pick; state.resolvedJob = job; if (!document.querySelector('.picker-panel')) renderPicker(); }
    if (offlineLocal) { state.tryingNote = offlineWords(pick); flashStatus(state.tryingNote, 30000); }
    result = await streamInto(bodyEl, {
      quietError: true,
      firstWords: offlineLocal && pick.toStart ? say('offline.local', { m: pick.displayName }) : null,
      path: `/api/sessions/${state.sessionId}/messages`,
      payload: {
        content: text,
        ...(skillCall ? { useSkill: skillCall.name } : {}),
        retry: firstIsRetry || i > 0, // the user turn is already saved after the first try (and always is for Try again)
        providerId: pick.providerId,
        model: pick.id,
        ...(chosenThinking(pick.providerId, pick.id) ? { thinking: chosenThinking(pick.providerId, pick.id) } : {}),
        attachments: firstIsRetry || i > 0 ? [] : files.map((f) => ({ name: f.name, mime: f.mime, data: f.data })),
        browserControl: Boolean(window.bunnyDesktop?.browserAct),
        vision: canSee(pick.providerId, pick.id),
        job,
        auto: Boolean(state.modelAuto),
        standIn: offlineLocal || undefined, // picked because there is no internet: such a start never uses the person's memory settings
        fellBackFrom: failed ?? undefined,
        fellBackReason: failures[0]?.reason,
        fellBackTries: failures.length || undefined,
        fellBackKind: switchKind,
        fellBackProvider: switchKind ? f0.providerName : undefined,
        attemptsLeft: Math.min(MAX_ATTEMPTS - attempt, stillToTry()),
        errorsLeft: SERVER_ERRORS - (errorsOf.get(pick.providerId) ?? 0),
      },
      mood: failed ? 'fallback' : firstMood,
    });
    ranStep ||= Boolean(result.ranStep);
    if (result.errorInfo?.serverErrors !== undefined) errorsOf.set(pick.providerId, result.errorInfo.serverErrors); // the count in a row, as the server has it
    // Any failure of the model itself (busy, refused, empty, cut off mid-work, unreachable)
    // goes to the next model. What was already done is saved, so the next one carries on from there.
    // offline, any failure moves on: a model that cannot start (no memory, file gone) says nothing about the next one
    const errored = Boolean(result.errorCode) && !result.broken && !refusedUnsaved(result.errorCode) && (Boolean(offlineLocal) || (!notTheModel.has(result.errorCode) && result.errorInfo?.scope !== 'other'));
    if (!errored || result.aborted) break;
    // W6-5: what the server just learned is applied here at once, so Auto does not offer a dead model or a cooling provider again.
    if (result.errorInfo?.unavailable) { const dead = state.models.find((m) => m.providerId === pick.providerId && m.id === pick.id); if (dead) dead.unavailable = result.errorInfo.message ?? 'not available for this account'; }
    if (result.errorInfo?.coolingUntil) for (const m of state.models) if (m.providerId === pick.providerId && (result.errorInfo.coolingScope === 'provider' || m.id === pick.id)) m.coolingUntil = result.errorInfo.coolingUntil;
    const reason = result.errorInfo?.reason ?? (result.errorCode === 'network' ? 'unreachable' : 'other');
    failures.push({ name: pick.displayName ?? pick.id, providerId: pick.providerId, providerName: pick.providerName ?? pick.providerId, modelId: pick.id, reason });
    if (result.errorInfo?.scope === 'provider' && !offlineLocal) badProviders.add(pick.providerId);
    if (offlineLocal && ranStep) break; // a model on this PC is only told not to redo a step, which a small one may not follow
    if (ranStep && askAfterFailure() && await networkDown({ failed: true })) break; // the network went after a step: no other model is asked now
    // LT-2: the text was too long for this model: only a model with a bigger window can do better, so the smaller ones are not tried
    if (reason === 'context') {
      // the provider's own number ("maximum context length is 8192 tokens") beats the catalogue's; without one, only models with a strictly bigger window are worth trying
      const stated = Number(/context length (?:is|of)\s+([\d,]+)/i.exec(result.errorInfo?.message ?? '')?.[1]?.replace(/,/g, ''));
      const window = stated || (pick.contextLength ?? state.models.find((m) => m.providerId === pick.providerId && m.id === pick.id)?.contextLength);
      if (window) for (let k = queue.length - 1; k >= 0; k -= 1) if (queue[k].contextLength != null && queue[k].contextLength <= window) queue.splice(k, 1);
    }
    // RT3: out of credits on this model: the same account will refuse its other pricey models too, so the next ones come from OTHER providers first (a free one that works), a cheaper model of this provider only after them
    if (reason === 'credits' && (fallbackOn || state.modelAuto)) {
      const tried = failures.map((f) => ({ providerId: f.providerId, id: f.modelId }));
      let pool = rankModels(state.models, job);
      // no other provider in the list at all: the catalogue may be stale or half loaded, so it is asked for once more before giving up
      if (!pool.some((x) => x.providerId !== pick.providerId)) { try { state.models = visibleModels(await getJSON('/api/models')); pool = rankModels(state.models, job); } catch { /* the models already known are used */ } }
      queue.splice(0, queue.length, ...afterCreditsFailure({ queue, pool, tried, failed: pick }));
      MAX_ATTEMPTS = attemptsAfterCredits(MAX_ATTEMPTS, attempt);
      console.info(`[fallback] credits failure on ${pick.providerId}: ${queue.length} left to try (${queue.map((q) => q.providerId).join(', ') || 'none'}), attempt ${attempt} of ${MAX_ATTEMPTS}, ${state.models.length} models listed, ${state.models.filter((x) => x.providerId !== pick.providerId).length} on other providers`); // RT3: provider names and counts only, so a repeat of run 3 can be diagnosed
    }
    const next = queue.find((q) => !badProviders.has(q.providerId) && !spent(q));
    if (!next || attempt >= MAX_ATTEMPTS) break;
    // A calm line while the next model starts: what happened, and who is trying now.
    const live = say(`model.live.${reason}`) !== `model.live.${reason}` ? say(`model.live.${reason}`) : reasonPhrase(reason);
    const sameAgain = next.id === pick.id;
    state.tryingNote = say('model.trying', sameAgain
      ? { from: failures.at(-1).providerName, state: live, to: `${next.displayName ?? next.id} on ${next.providerName ?? next.providerId}` }
      : { from: failures.at(-1).name, state: live, to: next.displayName ?? next.id });
    flashStatus(state.tryingNote, 30000);
  }
  return { result, pick, failures, attempt, ranStep };
}

async function streamReply({ retry = true } = {}) {
  // only a bubble at the END of the chat is reused: an earlier answer above the person's message is left as it is
  const tail = [...$('messages').querySelectorAll('.msg')].at(-1);
  let bodyEl = tail?.classList.contains('assistant') ? tail.querySelector('.body') : null;
  if (!bodyEl) {
    // A retry follows a delete, so there is no bubble to stream into yet.
    state.messages.push({ id: `pending-a-${Date.now()}`, role: 'assistant', content: '', local: true });
    paintMessages();
    bodyEl = $('messages').lastElementChild?.querySelector('.body');
  }
  if (!bodyEl) return null;

  // LT-2: Try again goes through the same candidates as a first send (the model Auto chose now, then the next ones), not one attempt that ends on the first failure
  const text = state.lastSent ?? '';
  const job = state.lastJob ?? jobFor(text, []);
  const { result, pick } = await streamWithFallback({ bodyEl, text, files: [], job, firstIsRetry: true, firstMood: 'retry' });
  const { assembled, meter } = result;
  if (result.broken && !result.aborted) { await settleBrokenReply({ sentTo: state.sessionId }); return assembled; } // the turn is already saved: only waited for
  if (!result.errorCode && !result.aborted && pick && state.modelAuto) rememberAnswered(pick);
  if (meter) renderContext(meter);
  if (result.errorCode || result.aborted) await refreshSession(); else await readBack(() => refreshSession());
  await loadSessions();
  return assembled;
}

/**
 * A one-line question in an in-app dialog. The desktop app (Electron) has no window.prompt, so nothing here uses it.
 * Resolves with the text, or null when the person cancels (Esc, Cancel, or a click outside).
 */
function askText({ title, value = '', label = title, action = 'OK' }) {
  return new Promise((resolve) => {
    const input = element('input', { className: 'input', type: 'text', value, 'aria-label': label, maxLength: 200 });
    const cancel = element('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Cancel' });
    const ok = element('button', { className: 'btn btn-primary', type: 'button', textContent: action });
    const card = element('div', { className: 'palette modal ask-text', role: 'dialog', 'aria-label': title },
      element('div', { className: 'modal-head' }, element('h3', { className: 'modal-title', textContent: title })),
      element('div', { className: 'modal-body' }, input),
      element('div', { className: 'modal-foot actions' }, element('span', { className: 'spacer' }), cancel, ok));
    const backdrop = element('div', { className: 'palette-backdrop modal-backdrop', id: 'ask-text-backdrop' }, card);
    const done = (result) => { backdrop.remove(); resolve(result); };
    cancel.addEventListener('click', () => done(null));
    ok.addEventListener('click', () => done(input.value.trim() ? input.value : null));
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) done(null); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); ok.click(); } else if (e.key === 'Escape') { e.preventDefault(); done(null); }
    });
    document.body.append(backdrop);
    input.focus();
    input.select();
  });
}

async function refreshSession({ expectAssistant = false } = {}) {
  // A stopped reply is written by the server just after the browser gives up,
  // so poll briefly rather than read the transcript too early and lose it.
  // "A reply has arrived" means MORE assistant messages than the last transcript this page read, not "any":
  // in a chat that already has replies, any would stop the wait before the stopped reply is saved (Q2-19).
  const assistants = (list) => list.filter((m) => m.role === 'assistant' && m.kind !== 'tool_call').length; // a tool step is not the reply (Q2-31)
  const known = assistants(state.session?.messages ?? []);
  const seq = state.streamSeq;
  const chat = state.sessionId;
  const overtaken = () => Boolean(state.streaming) || state.streamSeq !== seq || state.sessionId !== chat; // a newer reply is on the page (its own end repaints), or another chat is
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const session = await getJSON(`/api/sessions/${chat}`);
    if (overtaken()) return;
    state.session = session;
    renderRail(); // the Overview follows the reply
    state.messages = session.messages;
    const hasReply = assistants(session.messages) > known;
    if (!expectAssistant || hasReply) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (overtaken()) return;
  paintMessages();
  renderContext(state.session.context);
  if (state.sidePaneOpen) state.workPanes?.refresh();
  showTrustCard().catch(() => {}); // F12: a chat made by the first message has its folder now; the card asks once
}

// ---------------------------------------------------------------------------
// CHAT-SWITCH: opening a chat is done in this page. A chat row used to be a plain link, so every switch (above all between two projects) reloaded the whole app.

let switchToken = 0;

/**
 * Open a chat in this page: save what is typed for the chat being left, load the other, keep the address (and so Back and Forward) true, and bring along everything a reload used
 * to refresh: the project filter, the model chip, the composer row, the status tags and the highlighted row. The latest click wins when two come quickly.
 */
async function openChatInPlace(id, { push = true } = {}) {
  closeSettings(); // a page beside the sidebar gives way to the chat
  const mine = ++switchToken;
  const leaving = state.sessionId;
  const typed = $('input').value;
  if (typed.trim() && !state.incognito) (state.drafts ??= new Map()).set(leaving ?? 'new', typed); // a private chat leaves nothing
  $('input').value = '';
  $('error').textContent = '';
  state.pendingFolder = null; state.pendingMode = null; state.pendingEffort = null; // what was being set up for an unsent new chat does not follow
  document.querySelectorAll('.folder-confirm').forEach((n) => n.remove()); // a pick made in another chat is not carried over
  keepRefusedFiles(leaving);
  if (state.pendingFiles?.length) { state.pendingFiles = []; renderPendingFiles(); }
  if (push && id !== leaving) history.pushState(null, '', `./index.html?s=${id}`);
  try {
    await openSession(id);
  } catch (err) {
    if (mine === switchToken) { location.assign(`./index.html?s=${id}`); } // a chat that cannot be opened here is opened the old way, so the person sees the real answer
    return;
  }
  if (mine !== switchToken) return;
  renderSidebar(); // the highlighted row at once
  await loadSessions(); // status and unread tags, as a reload would have drawn them
  if (mine !== switchToken) return;
  renderComposerHeader();
}

/** A reply being written stops when its chat is left: that is asked first. True to go (also when nothing is being written). */
async function mayLeaveReply() {
  if (!state.streaming) return true;
  const go = (await askConfirm({ title: 'The reply is still being written.', lines: ['If you leave now, it stops.', ...(waitLine.held() ? ['The message waiting in line is not sent.'] : [])], stay: 'Stay', action: 'Leave', danger: false })).ok;
  if (go) keepUnsentForReload(true); // Leave replaces the page: the words typed and not sent come back; files are dropped, as before
  return go;
}

/** New chat asked for by the person. While a reply is coming in they are asked, and Leave replaces the page, as the other ways out do. */
async function leaveForNewChat(options = {}) {
  if (!state.streaming) { startNewChat(options); return; }
  if (await mayLeaveReply()) location.assign(options.incognito ? './index.html?incognito=1' : './index.html');
}

/**
 * A click on a link to a chat. Ctrl, Shift, Alt, the middle button and every other kind of click keep the real link (a new tab or window still works). While a reply is coming in
 * the link is followed as it always was, which is what ends the stream cleanly: this page is replaced, as before.
 */
function chatLinkClick(event, id) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (state.streaming) { // the link is still followed, after the question: this page is replaced, which ends the reply cleanly
    event.preventDefault();
    if (id !== state.sessionId) mayLeaveReply().then((go) => { if (go) location.assign(`./index.html?s=${id}`); });
    return;
  }
  event.preventDefault();
  $('app')?.classList.remove('sidebar-open'); // the phone drawer closes on choosing a chat (design-pass2, 23)
  $('sidebar-toggle')?.setAttribute('aria-expanded', 'false');
  openChatInPlace(id);
}

/** Go to a chat from code (a notification, a card, the palette, a branch, an import): in this page, or the old way while a reply is streaming. */
function goToChat(id) {
  if (id === state.sessionId && uncover()) return; // the chat under the page: nothing to load
  if (state.streaming) { if (id !== state.sessionId) mayLeaveReply().then((go) => { if (go) location.assign(`./index.html?s=${id}`); }); return; }
  openChatInPlace(id);
}

async function openSession(id) {
  state.workPanes?.reset();
  if (workbenchCoversChat() && currentView()) openView(null); // switching chats on a phone starts with the Workbench closed
  cancelQueued({ silent: true, keepDraft: true }); // a message waiting for the network belongs to the chat it was typed in
  clearPromptSuggestions(); // another chat's suggested questions do not follow the person here
  if (id !== state.sessionId || state.incognito) leaveWaitLine();
  state.sessionId = id;
  if (state.drafts?.has(id)) { $('input').value = state.drafts.get(id); state.drafts.delete(id); }
  if (state.draftFiles?.has(id)) { state.pendingFiles = [...state.draftFiles.get(id), ...state.pendingFiles]; state.draftFiles.delete(id); renderPendingFiles(); } // files of a message that was refused after this chat was left
  state.incognito = false;
  renderMode();
  const session = await getJSON(`/api/sessions/${id}?seen=1`);
  if (state.sessionId !== id) return; // another chat was opened while this one was on its way: nothing of this one is drawn
  // a message sent while the chat was arriving: its reply is already streaming into the page. The live part (the person's message, the reply, its steps, cards and plan) stays; only what the server holds before it is drawn.
  const lastLocalUser = state.streaming ? state.messages.findLastIndex((m) => m.local && m.role === 'user') : -1; // only the message sent while this chat was on its way and what follows it: an old local line of the chat being left stays out
  const localTail = lastLocalUser >= 0 ? state.messages.slice(lastLocalUser).filter((m) => m.local) : [];
  let liveNodes = [];
  if (localTail.length) {
    const kids = [...$('messages').children];
    const at = kids.findIndex((n) => n.dataset?.id === localTail[0].id);
    if (at >= 0) liveNodes = kids.slice(at);
  }
  // The server may already hold the person's message (and the steps logged since): then its rows from that message on are not drawn, the live ones are. It counts as held only when the last user row has the same words
  // AND was saved at or after the sending (about 2 s allowed): an older identical message ("go on" twice) is not it. No usable time: the line may show twice rather than hide an old answer.
  let rows = session.messages ?? [];
  if (liveNodes.length && localTail[0].role === 'user') {
    const sentAt = Number(String(localTail[0].id).split('-').pop());
    const heldAt = rows.findLastIndex((m) => m.role === 'user');
    const savedAt = Date.parse(rows[heldAt]?.at ?? '');
    if (heldAt >= 0 && rows[heldAt].content === localTail[0].content && Number.isFinite(sentAt) && Number.isFinite(savedAt) && savedAt >= sentAt - 2000) rows = rows.slice(0, heldAt);
  }
  state.session = session;
  state.messages = rows;
  if (session.providerId && session.model) {
    state.selected = {
      providerId: session.providerId,
      providerName: state.providers.find((p) => p.id === session.providerId)?.name ?? session.providerId,
      model: session.model,
    };
    const lastAnswer = [...(session.messages ?? [])].reverse().find((x) => x.role === 'assistant' && x.model);
    if (lastAnswer) state.modelAuto = lastAnswer.auto === true; // v0.1.20 F: a pick stays the pick when the chat is opened again
    if (!document.querySelector('.picker-panel')) renderPicker(); // v0.1.22: a menu the person opened while the chat was arriving is not closed under them (the same guard as the Auto pick)
  } else if (!document.querySelector('.picker-panel')) renderPicker(); // a chat with no model of its own yet (a new or failed one) repaints too
  if (session.workMode) applyWorkMode(session.workMode);
  paintMessages();
  if (liveNodes.length) {
    $('messages').append(...liveNodes);
    state.messages = [...rows, ...localTail]; // later repaints know the reply in progress
    if (state.liveTasks && liveNodes.some((n) => n.classList?.contains('live-tasks'))) renderTasksPane(state.liveTasks);
    liveNodes.at(-1).scrollIntoView?.({ block: 'end' });
  }
  renderContext(session.context);
  await loadArtifacts();
  renderRail();
  renderComposerHeader();
}

// ---------------------------------------------------------------------------
// sending

function startNewChat({ incognito = false } = {}) {
  closeSettings();
  if (workbenchCoversChat() && currentView()) openView(null); // a new chat on a phone starts with the Workbench closed
  cancelQueued({ silent: true, keepDraft: true });
  clearPromptSuggestions(); // the last chat's suggested questions are about THAT chat
  leaveWaitLine();
  keepRefusedFiles(state.sessionId);
  state.wakeSettle?.(); // a wait for a broken send sees at once that its chat was left
  state.sessionId = null;
  if (state.incognito && !incognito) { $('input').value = ''; state.pendingFiles = []; renderPendingFiles(); } // nothing typed or attached in a private chat goes into an ordinary one
  if (state.drafts?.has('new')) { $('input').value = state.drafts.get('new'); state.drafts.delete('new'); }
  state.greeting = null; // a fresh chat gets a fresh greeting
  state.greetingSeed = 1 + Math.floor(Math.random() * 2147483645);
  state.session = null;
  state.pendingMode = null;
  state.pendingEffort = null;
  state.newChatProject = null; // a new chat is in no project unless "New chat in this project" says so (it sets this after)
  state.pendingFolder = null; // R4: a folder picked for a chat that was never sent does not follow into the next one
  state.chatSeq = (state.chatSeq ?? 0) + 1;
  document.querySelectorAll('.folder-confirm').forEach((n) => n.remove());
  state.messages = [];
  state.incognito = incognito;
  history.replaceState(null, '', './index.html');
  applyWorkMode('chat'); // R4: a new chat has no folder yet, so it starts as a chat
  paintMessages();
  renderContext(null);
  renderMode();
  loadArtifacts();
  renderRail();
  renderComposerHeader();
  $('input').focus();
}

/** A message from the quick-ask bar: a NEW chat in Chat mode with no folder, the text and the optional screenshot sent as the first message. */
// BROWSER step 2: while Bunny is open to other devices, a line across the top of the window says so, with the off switch.
function watchRemote() {
  // DEVICE-FULL: a device that has just signed in is asked about, one at a time, over whatever the window is showing. It works as Chats meanwhile; Not now asks again only after a restart.
  const dismissed = new Set();
  let asking = false;
  const askAboutDevices = async (s) => {
    if (asking) return;
    const device = (s.devices ?? []).find((d) => !d.asked && !dismissed.has(d.id));
    if (!device) return;
    asking = true;
    try {
      const choice = await chooseLevel(document, { label: device.label, first: true });
      if (choice === null) dismissed.add(device.id);
      else show(await sendJSON(`/api/remote/devices/${device.id}/level`, 'PATCH', { level: choice }));
    } catch { dismissed.add(device.id); /* the device signed out meanwhile, or the write failed: Settings still has the choice */ } finally { asking = false; }
  };
  // DEVICE-FULL: when a device with Everything changes a setting, the chip says so (from the same window-only log Activity reads: names only). Entries older than the first look are not announced.
  let seenAt = null;
  const announceChanges = async (s) => {
    // always while access is on: a device may change a setting and be signed out (or time out) before the next look, and that must still be announced
    try {
      const entries = (await getJSON('/api/remote/log')).entries ?? [];
      const first = seenAt === null;
      const fresh = entries.filter((e) => isSettingChange(e) && !first && e.at > seenAt);
      if (entries.length) seenAt = entries[0].at > (seenAt ?? '') ? entries[0].at : seenAt;
      else if (seenAt === null) seenAt = '';
      for (const e of fresh.slice().reverse()) events.push({ kind: 'setting', device: e.device, label: e.label ?? 'A device' }); // oldest first; the chip says the newest (BN-8)
      if (fresh.length && last) paint();
    } catch { /* not now */ }
  };
  // BANNER-NOTICE (the owner: "No banner on top is required"): no notification anywhere. The chip in the top bar says the state and, until it is clicked, the newest thing that happened. What waits is
  // a variable of this page and nothing else (BN-4): no setting, localStorage, cookie, file or route, so a reload shows the state words again and no device can hide anything.
  let last = null;      // the last status seen
  const events = [];    // new sign-ins, Everything raises and setting changes that wait for a click
  let shutoffAck = false; // the internet shut-off was clicked on this page (a variable of the page: a reload shows it again until Settings clears it)
  const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let traySig = '';
  const paint = () => {
    const list = shownEvents(last, events, shutoffAck);
    paintChip(document, last, chipOpts(list));
    // TB9 / A7: a line in the Me menu says the same thing while a device has Everything (same words as the chip and the status line)
    const line = $('account-device');
    if (line) { const parts = last?.enabled ? statusParts(last) : null; line.hidden = !parts?.strong; line.textContent = parts?.strong ?? ''; }
    // the tray tooltip says what the chip says (fixed fields; the shell makes the words)
    const top = list[list.length - 1];
    const sig = top ? `${top.kind}|${top.label ?? ''}` : '';
    if (sig !== traySig) { traySig = sig; window.bunnyDesktop?.setRemoteEvent?.(top ? { kind: top.kind, label: top.label } : null)?.catch?.(() => {}); }
  };
  const chipOpts = (list = events) => ({
    events: list, reducedMotion: reduced(),
    onClick: () => {
      if (closePanel(document)) return; // a second tap closes it
      const ev = list[list.length - 1] ?? null;
      events.length = 0;
      if (ev?.kind === 'shutoff') shutoffAck = true;
      paint();
      // the tap panel (Design's drawing): the devices, their levels and last seen, Activity, Turn off and Settings; a setting change offers that device's Activity
      openPanel(document, last, {
        event: ev,
        onActivity: (id) => openSettings('devices', id ? { activity: id } : {}),
        onSettings: () => openSettings('devices'),
        onTurnOff: async () => {
          try { show(await sendJSON('/api/remote', 'PUT', { enabled: false })); } catch (err) {
            // POLISH S2: say it did not work, and show what is really true now (it is probably still on), never a silent "off"
            flashStatus(`Couldn't turn off access: ${err?.message ?? 'the request failed'}. It is still on.`, 12000);
            try { show(await getJSON('/api/remote')); } catch { /* the chip keeps what it had */ }
          }
        },
      });
    },
  });
  const show = (s) => {
    if (!s?.enabled) { events.length = 0; seenAt = null; last = s ?? null; paint(); return; }
    for (const e of newEvents(last, s)) events.push(e);
    last = s;
    paint();
    askAboutDevices(s);
    announceChanges(s);
  };
  document.addEventListener('click', (e) => { if (e.target.isConnected && !e.target.closest('#remote-panel, #remote-chip')) closePanel(document); }); // (a chip tap redraws the chip: its old child is gone by now, and is not "elsewhere")
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && closePanel(document)) { e.stopPropagation(); document.getElementById('remote-chip')?.focus(); } }, true);
  let refused = 0; // a device's page is refused /api/remote: after three refusals in a row outside Bunny's window it stops asking
  const tick = async () => { try { show(await getJSON('/api/remote')); refused = 0; } catch { refused += 1; } };
  // START-WAIT: once a second for the first 15 seconds (so the chip is there from the first moment), then every 10 seconds
  let looks = 0;
  const loop = () => { looks += 1; tick().finally(() => { if (!window.bunnyDesktop && refused >= 3) return; setTimeout(loop, looks <= 15 ? 1000 : 10000); }); };
  loop();
}

async function runQuickAsk() {
  const request = await window.bunnyDesktop.quickAsk.take();
  // QUICK-UI 10: the bar had no model to answer with: its button opens Bunny on the Providers page
  if (request && request.openSettings === true) { openSettings(request.section === 'capabilities' ? 'capabilities' : 'providers'); return; }
  // QA-ANSWERS: Open in Bunny carries a chat that began in the bar over to this window (and a later refresh when its answer finished).
  if (request && typeof request.openChat === 'string' && /^[a-f0-9-]{36}$/.test(request.openChat)) {
    if (request.refresh) { if (state.sessionId === request.openChat && !state.streaming) await openSession(request.openChat); await loadSessions(); return; }
    if (state.streaming) { $('error').textContent = 'Bunny is busy. Your quick ask is in the chat list, tagged Quick ask.'; await loadSessions(); return; }
    await loadSessions();
    await openSession(request.openChat);
    return;
  }
  if (!request || typeof request.text !== 'string') return;
  if (state.streaming) { // keep what was typed: it waits in the message box instead of being lost
    $('input').value = request.text;
    $('error').textContent = 'Bunny is busy, so your quick ask is waiting in the message box. Send it when the answer finishes.';
    return;
  }
  startNewChat();
  state.pendingFolder = null;
  applyWorkMode('chat');
  state.pendingFiles = Array.isArray(request.files) ? request.files.slice(0, 1) : [];
  renderPendingFiles();
  // A quick ask is always a message, never a slash command: a leading invisible word joiner stops "/..." from being run as one.
  $('input').value = request.text.startsWith('/') ? `⁠${request.text}` : request.text;
  await send();
}

function renderMode() {
  const host = $('mode');
  if (!host) return;
  host.hidden = !state.incognito;
}

// ---------------------------------------------------------------------------
// T-3: a dead network is its own calm state. The window decides it once, from two signals that must agree:
// the browser says it is offline AND a bare probe of a few neutral hosts (asked only now, after a failure or before
// a send while the browser says offline) cannot reach any. Then no model is tried: the message waits, and goes
// once when the network is back, unless the person cancelled it or typed something new.

/** The network is down. Before a send, both signals must agree; after a failed request the probe is asked whatever the window says. */
async function networkDown({ failed = false } = {}) {
  if (!failed && navigator.onLine !== false) return false;
  try {
    const answer = await getJSON('/api/network'); // reaches this computer's own server even with the internet down
    return answer?.online === false;
  } catch {
    return true; // this window cannot reach anything: that is offline too
  }
}

/** Apps on this PC that serve models (a loopback address). Bunny local is not one: its address never reaches the page. */
const localApps = () => state.providers.filter((p) => p.status === 'connected' && /^https?:[/][/](localhost|127[.]0[.]0[.]1|[[]::1[]])/i.test(p.baseUrl ?? ''));
const runsOnThisPc = (m) => m.providerId === 'bunny-local' || localApps().some((p) => p.id === m.providerId);
// Never picked by itself, only when the chat is on it: a third party's or uncensored model, or a file of the person's own.
// Another app gives no flag, so its names are read with the words Bunny's search uses.
const neverUnasked = (m) => (m.providerId === 'bunny-local' ? m.id.startsWith('own:') || Boolean(m.uncensored) : /uncensored|abliterat|heretic/i.test(`${m.id} ${m.displayName ?? ''}`));
/** A model on this PC chosen by hand: the network says nothing about its failures, and no other model answers for it. */
const pickedOnThisPc = () => Boolean(!state.modelAuto && state.selected && runsOnThisPc(state.selected));
/** After a failure the probe is asked whatever the window says; for a hand-picked model on this PC, whose failures say nothing about the network, only when the window says offline too. */
const askAfterFailure = () => navigator.onLine === false || !pickedOnThisPc();
/** Waiting, though there is a model here the person could choose: the line says so. */
const waitingNote = () => (!isDevicePage() && state.models.some((m) => runsOnThisPc(m) && neverUnasked(m)) ? say('offline.choose') : undefined);

/**
 * The models that can still answer with no network, best first: the chat's own model if it is on this PC, then Bunny local's listed
 * models (the running one first), then other apps on this PC. Bunny local is known by its id: its address is never sent to a page,
 * so no address test can find it, and starting it is the test that it works. Models of `neverUnasked` (found by search and own files
 * are `own:`) answer only when the chat is on them. A phone keeps to other apps on the PC.
 */
async function offlineModels() {
  const apps = localApps();
  const found = [];
  let running = null;
  if (!isDevicePage()) {
    const chosen = !state.modelAuto && state.selected ? state.models.find((m) => m.providerId === state.selected.providerId && m.id === state.selected.model) : null;
    if (chosen && (chosen.providerId === 'bunny-local' || apps.some((p) => p.id === chosen.providerId))) found.push(chosen);
    const listed = state.models.filter((m) => m.providerId === 'bunny-local' && !neverUnasked(m));
    if (listed.length || chosen?.providerId === 'bunny-local') running = await getJSON('/api/local-models').then((s) => s?.running?.id ?? null).catch(() => null);
    found.push(...listed.sort((x, y) => Number(y.id === running) - Number(x.id === running)));
  }
  // one model of each other app, and only when the app is running: a closed one would fail in red instead of the message waiting (Q2-30)
  for (const app of apps) {
    const m = state.models.find((x) => x.providerId === app.id && !neverUnasked(x));
    if (m && !found.some((f) => f.providerId === app.id) && await reachable(app.baseUrl)) found.push(m);
  }
  return [...new Set(found)].map((m) => ({ providerId: m.providerId, providerName: m.providerName, id: m.id, displayName: m.displayName ?? m.id, contextLength: m.contextLength, toStart: m.providerId === 'bunny-local' && m.id !== running }));
}

/** The status line for an offline pick: a model of Bunny local that is not running has to be started first. */
const offlineWords = (pick) => say(pick.toStart ? 'offline.starting' : 'offline.local', { m: pick.displayName });

function setOfflineChip(on) { const chip = $('offline-chip'); if (chip) chip.hidden = !on; }

function paintQueued(host) {
  const q = state.queued;
  if (!q) {
    // a reply that lost the network after a step: nothing waits and nothing is sent again
    if (state.cutShort && state.cutShort === state.sessionId) host.append(element('div', { className: 'offline-line', role: 'status', textContent: say('offline.stopped') }));
    return;
  }
  if (q.mode !== 'retry') {
    const bubble = element('div', { className: 'msg user is-waiting', id: 'queued-msg' });
    bubble.append(element('div', { className: 'body', textContent: q.text }));
    const row = element('div', { className: 'waiting-row' }, element('span', { textContent: say('offline.waiting') }),
      button(say('offline.cancel'), { className: 'ghost small', onclick: () => cancelQueued() }));
    bubble.append(row);
    host.append(bubble);
  }
  host.append(element('div', { className: 'offline-line', role: 'status', textContent: q.note ?? say('offline.line') }));
}

function queueTurn(entry) {
  state.queued = { ...entry, id: `q-${Date.now()}` };
  setOfflineChip(true);
  $('empty').hidden = true;
  paintMessages();
  watchNetwork();
}

function cancelQueued({ silent = false, keepDraft = false } = {}) {
  if (!state.queued) return;
  // Leaving the chat: the waiting text goes back to that chat's composer as a draft, never lost.
  if (keepDraft && !state.incognito && state.queued.mode !== 'retry' && state.queued.text) (state.drafts ??= new Map()).set(state.sessionId ?? 'new', state.queued.text);
  state.queued = null;
  clearTimeout(state.networkTimer);
  setOfflineChip(false);
  paintMessages();
  if (!silent) flashStatus(say('offline.cancelled'), 6000);
}

/** Listen for the browser's `online` event and re-check every 10 seconds, easing to 30. */
function watchNetwork() {
  clearTimeout(state.networkTimer);
  let wait = 10_000;
  const tick = async () => {
    if (!state.queued) return;
    // The probe decides: it may succeed even when the browser's own flag is stuck on "offline".
    const probed = await getJSON('/api/network').then((r) => r.online !== false).catch(() => false);
    if (probed) { await resumeQueued(); return; }
    wait = Math.min(30_000, wait + 5_000);
    state.networkTimer = setTimeout(tick, wait);
  };
  state.networkTimer = setTimeout(tick, wait);
}

async function resumeQueued({ back = true } = {}) {
  const q = state.queued;
  if (!q) return;
  if (replyBusy()) { watchNetwork(); return; } // it keeps waiting: sent into a running reply it would be turned away and lost
  clearTimeout(state.networkTimer);
  state.queued = null; // cleared BEFORE sending: one pending turn, sent once
  setOfflineChip(false);
  if (back) flashStatus(say('offline.back'), 6000);
  paintMessages();
  if (q.mode === 'retry') { await streamReply({ retry: true }); return; }
  const draft = $('input').value; // whatever was typed while it waited stays in the box
  $('input').value = q.text;
  state.pendingFiles = q.files ?? [];
  renderPendingFiles();
  const sent = send(); // reads and clears the box before it first waits
  $('input').value = draft;
  await sent;
}

window.addEventListener('online', async () => {
  if (!state.queued) return;
  flashStatus(say('offline.checking'), 10_000);
  // The browser says it is back; the probe confirms before the waiting message goes (a cut-off or captive network stays "offline").
  const online = await getJSON('/api/network').then((r) => r.online !== false).catch(() => true);
  if (online) resumeQueued();
});

/** Ask about this file, on a search result: a message that names it by its ref (the model reads it with read_pc_file). */
function askAboutPcFile(row) {
  const input = $('input');
  if (!input) return;
  input.value = `Read “${row.name}” (ref ${row.ref}) and tell me what it says.`;
  send();
}

// ONE REPLY AT A TIME: set by send() before its first await and dropped once the reply has an outcome, so neither a second Enter nor one between two attempts starts another reply
let answering = null; // the turn that holds it
const replyBusy = () => Boolean(answering || state.streaming || state.readingBack);

/** A whole reply is read back before a waiting message goes, so it keeps its words and steps on the page; after 4 s the message goes anyway. */
async function readBack(read) {
  state.readingBack = true;
  try { await Promise.race([read(), new Promise((resolve) => setTimeout(resolve, 4000))]); } finally { state.readingBack = false; setTimeout(() => waitLine.ended(), 0); }
}

async function send(forcedText = null) { // forcedText (a string): send exactly that, leaving the message box and its draft and files alone (the Continue button of a short answer)
  document.querySelectorAll('.local-error-card').forEach((n) => n.remove()); // a local model's error card goes when the next message is sent
  const forced = typeof forcedText === 'string';
  const input = $('input');
  const text = forced ? forcedText.trim() : input.value.trim();
  $('error').textContent = state.cardNote ?? ''; // the notice of a card that could not be shown outlasts what is typed
  // W4-12: while the reply waits on a question card, what is typed in the message box is the answer
  if (!forced && state.openQuestion && text && !text.startsWith('/')) { input.value = ''; state.openQuestion.answer(text); return; }
  if (!text && !state.pendingFiles.length) return;
  const command = text.startsWith('/') && COMMANDS.some((c) => c.name === text.split(/\s/)[0]); // commands still work during a reply
  // more files than a message holds (counting those already waiting in line) is said here, and nothing leaves the box
  if (!forced && !command && (replyBusy() ? waitLine.held()?.files.length ?? 0 : 0) + state.pendingFiles.length > MAX_FILES) { $('error').textContent = say('send.tooManyFiles', { n: MAX_FILES }); return; }
  if (replyBusy() && !command) { // it waits in line, and is sent when this reply ends
    if (forced) return;
    waitLine.add(text, state.pendingFiles);
    input.value = ''; state.pendingFiles = []; renderPendingFiles(); syncSendStop();
    return;
  }
  if (command) return sendTurn(forced, text, () => {});
  const mine = {};
  answering = mine;
  const done = () => { if (answering === mine) answering = null; }; // a turn that ends late never opens the door a newer one closed
  state.partNote = null;
  try { await sendTurn(forced, text, done); } finally {
    done();
    if (state.partNote && !$('error').textContent) $('error').textContent = state.partNote; // the read-back after the reply clears the line: said again
    setTimeout(() => waitLine.ended(), 0);
  }
}

/** Every change of chat comes through here (openSession and startNewChat): the waiting message stays with its own chat, as words in its box; a private or not yet made chat's is dropped. */
function leaveWaitLine() {
  const was = waitLine.leave();
  if (!was?.chat || was.chat === 'private') return;
  keepForLater(was.chat, false, was.text, was.files); // its files with its words
}

const waitLine = createWaitLine({
  busy: () => replyBusy() || Boolean(state.queued),
  chat: () => (state.incognito ? 'private' : state.sessionId ?? null), // null: a new chat that has no id yet
  failed: () => Boolean(state.replyFailed),
  // what is being typed now, and its files, stay: the waiting message is sent as if it had been typed alone
  send(text, files) {
    const input = $('input'); const draft = input.value; const kept = state.pendingFiles;
    input.value = text; state.pendingFiles = files;
    send().catch((err) => { $('error').textContent = err.message; });
    input.value = draft; state.pendingFiles = kept; renderPendingFiles(); syncSendStop();
  },
  putBack(text, files) {
    const input = $('input');
    input.value = input.value.trim() ? `${text}\n${input.value}` : text;
    state.pendingFiles = [...files, ...state.pendingFiles]; renderPendingFiles(); syncSendStop();
  },
  show(held) {
    $('wait-line')?.remove();
    if (!held) return;
    const row = element('div', { id: 'wait-line', className: 'wait-line', role: 'status' },
      element('span', { className: 'wait-line-text', textContent: `Waiting in line: ${held.text || `${held.files.length} file(s)`}`, title: held.text }),
      button('Edit', { className: 'ghost small', onclick: () => { waitLine.takeBack(); $('input').focus(); } }),
      button('Remove', { className: 'ghost small', onclick: () => waitLine.remove() }));
    $('composer').prepend(row);
  },
});

/** Models on this PC, asked one after another until one answers: a model that fails says nothing about the next. */
async function firstAnswer(picks, ask) {
  let out = null;
  for (let i = 0; i < picks.length; i += 1) {
    out = await ask(picks[i], i);
    if (!out.errorCode || out.aborted || out.assembled || out.broken) break;
  }
  return out;
}

async function sendTurn(forced, text, done) {
  const input = $('input');
  // Typing something new while a message waits for the network: the waiting one is cancelled, not sent later.
  if (state.queued) cancelQueued(); // the waiting message is cancelled, not sent later (and the person is told)
  state.cutShort = null;

  if (text.startsWith('/')) {
    const handled = await runCommand(text);
    if (handled) { input.value = ''; return; }
  }

  if (!state.selected && !(state.modelAuto && state.autoPick)) { $('error').textContent = 'Choose a model first.'; return; }

  if (!forced) input.value = '';
  state.notSaved = null; $('not-saved')?.remove(); // the next message is on its way
  endFirstRun(); // the first message was sent: the first-run card goes
  state.noAutoLoad = false;
  state.lastSent = text;
  if ($('prompt-suggestions')) $('prompt-suggestions').hidden = true;
  const files = forced ? [] : state.pendingFiles;
  if (!forced) { state.pendingFiles = []; renderPendingFiles(); }

  // Offline (both signals agree): no model is tried. A model on this computer still answers; otherwise the message waits.
  let offlineLocal = null;
  if (navigator.onLine === false && await networkDown()) {
    offlineLocal = await offlineModels();
    if (!offlineLocal.length) { queueTurn({ text, files, note: waitingNote() }); return; }
    state.tryingNote = offlineWords(offlineLocal[0]); // it stays while the reply starts, instead of 'Streaming…'
    flashStatus(state.tryingNote, 8000);
    setOfflineChip(true);
  } else setOfflineChip(false);

  if (state.incognito) {
    state.messages.push({ id: `local-u-${Date.now()}`, role: 'user', content: text, local: true, attachments: files });
    const reply = { id: `local-a-${Date.now()}`, role: 'assistant', content: '', local: true };
    state.messages.push(reply);
    paintMessages();
    const bodyEl = $('messages').lastElementChild?.querySelector('.body');

    // Incognito never creates a session: the transcript stays in this page and
    // the server is only asked for one completion at a time.
    const messages = state.messages.slice(0, state.messages.indexOf(reply)).map(({ role, content }) => ({ role, content }));
    const ask = (pick, i = 0) => {
      $('error').textContent = '';
      if (pick && i) { document.querySelectorAll('.local-error-card').forEach((n) => n.remove()); state.tryingNote = offlineWords(pick); flashStatus(state.tryingNote, 30000); }
      return streamInto(bodyEl, {
        path: '/api/complete',
        firstWords: pick?.toStart ? say('offline.local', { m: pick.displayName }) : null,
        payload: {
          providerId: pick?.providerId ?? (state.modelAuto ? state.autoPick?.providerId : null) ?? state.selected?.providerId,
          model: pick?.id ?? (state.modelAuto ? state.autoPick?.id : null) ?? state.selected?.model,
          messages,
        },
      });
    };
    let answer = offlineLocal ? await firstAnswer(offlineLocal, ask) : await ask(null);
    // the network dropped under this send, before any words: the models on this PC are asked, as before a send
    if (!offlineLocal && answer.errorCode && !answer.broken && !answer.aborted && !answer.assembled && !isDevicePage() && askAfterFailure() && await networkDown({ failed: true })) {
      const local = await offlineModels();
      if (local.length) { setOfflineChip(true); state.tryingNote = offlineWords(local[0]); flashStatus(state.tryingNote, 30000); answer = await firstAnswer(local, ask); }
    }
    const { assembled, meter } = answer;

    reply.content = assembled || '(no reply)';
    paintMessages();
    renderContext(meter ?? ephemeralMeter());
    return;
  }

  if (!state.sessionId) {
    const session = await sendJSON('/api/sessions', 'POST', {
      title: 'New chat',
      providerId: (state.modelAuto ? state.autoPick?.providerId : null) ?? state.selected?.providerId,
      model: (state.modelAuto ? state.autoPick?.id : null) ?? state.selected?.model,
      projectId: state.newChatProject,
    });
    state.newChatProject = null;
    state.sessionId = session.id;
    waitLine.bind(session.id);
    state.adoptTerminals?.(session.id); // terminals opened before the first message belong to this chat
    history.replaceState(null, '', `./index.html?s=${session.id}`);
    if (state.pendingFolder) {
      await sessionSetting(session.id, 'folder', state.pendingFolder.folder);
      if (state.pendingFolder.branch) await sessionSetting(session.id, 'branch', state.pendingFolder.branch);
      state.pendingFolder = null;
    }
    const permission = $('permission-mode')?.value;
    if (permission) await sessionSetting(session.id, 'permissionMode', permission);
    const effort = $('effort-level')?.value;
    if (effort) await sessionSetting(session.id, 'effort', effort);
    state.pendingMode = null;
    state.pendingEffort = null;
  }

  const sentTo = state.sessionId;
  const before = state.messages.filter((m) => m.role === 'user').length; // the person's messages before this one
  // whether the chat Bunny holds has this message: one more of the person's messages than before, and it is this one (the same words sent earlier do not count)
  const holds = (session) => { const mine = (session?.messages ?? []).filter((m) => m.role === 'user'); return mine.length > before && mine.at(-1).content === text; };
  state.messages.push({ id: `pending-u-${Date.now()}`, role: 'user', content: text, local: true, attachments: files });
  state.messages.push({ id: `pending-a-${Date.now()}`, role: 'assistant', content: '', local: true });
  paintMessages();
  const bodyEl = $('messages').lastElementChild?.querySelector('.body');

  const job = jobFor(text, files);
  const skillCall = calledSkill(text); // S-4
  state.lastJob = job;
  let { result, pick, failures, attempt, ranStep } = await streamWithFallback({ bodyEl, text, files, job, skillCall, offlineLocal });
  let resent = false; // sent again for a turn the server may already hold
  // the network dropped under this reply: the same pick as before a send, on the turn the server already has
  if (!result.aborted && !result.broken && result.errorCode && !refusedUnsaved(result.errorCode) && !ranStep && !offlineLocal && !isDevicePage() && askAfterFailure() && await networkDown({ failed: true })) {
    const local = await offlineModels();
    if (local.length) {
      $('error').textContent = '';
      setOfflineChip(true);
      ({ result, pick, failures, attempt, ranStep } = await streamWithFallback({ bodyEl, text, files, job, skillCall, offlineLocal: local, firstIsRetry: true }));
      resent = true;
    }
  }
  // Right after Stop the new send can get there before the old reply has closed: it waits a moment and goes again.
  const stopped = state.stoppedAt ?? 0; // Stop pressed again during the wait ends it
  for (let n = 0; n < 8 && result.errorCode === 'chat.busy' && attempt === 1 && !resent && state.sessionId === sentTo && Date.now() - stopped < 3000 && (state.stoppedAt ?? 0) === stopped; n += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    ({ result, pick, failures, attempt, ranStep } = await streamWithFallback({ bodyEl, text, files, job, skillCall, offlineLocal }));
  }
  // The line to Bunny broke: the message is not sent again, to any model. The chat says what became of it.
  if (result.broken && !result.aborted) {
    await settleBrokenReply({ sentTo, done, forced, text, files, held: holds, before });
    return;
  }
  done(); // the reply is over: what follows may take a moment and must not turn a next message away
  // Refused because this chat is still answering (another window, a phone, or a reply just stopped), or because of a file or the model: nothing was saved, so what was sent goes back into its chat's box.
  if (refusedUnsaved(result.errorCode)) {
    const why = result.errorInfo.message;
    // a refused SECOND try: the first one reached the server, which may have kept the message and be answering it now. Then nothing goes back, or it would be sent twice.
    if ((resent || attempt > 1) && holds(await getJSON(`/api/sessions/${sentTo}`).catch(() => null))) {
      if (state.sessionId === sentTo) await refreshSession().catch(() => {});
      $('error').textContent = why;
      return;
    }
    if (state.sessionId !== sentTo || state.incognito) { // the person is in another chat by now: its box and messages are not touched
      keepForLater(sentTo, forced, text, files);
      $('error').textContent = say('send.refusedElsewhere', { why });
      return;
    }
    state.messages.splice(-2);
    const back = putRefusedBack(forced, text, files);
    await refreshSession().catch(() => {});
    if (!state.streaming) paintMessages();
    $('error').textContent = say(back ? 'send.refused' : 'send.refusedOnly', { why }) + (state.pendingFiles.length > MAX_FILES ? ` ${say('send.tooManyFiles', { n: MAX_FILES })}` : '');
    return;
  }
  const { meter, aborted } = result;
  if (!result.errorCode && !aborted && pick && state.modelAuto) rememberAnswered(pick); // W3-8: Auto starts from here next time
  // The reply failed because the network is down (both signals agree): not a model fault. Say so calmly,
  // keep the turn, and send it once when the network is back. No red line.
  if (!aborted && result.errorCode && askAfterFailure() && await networkDown({ failed: true })) {
    await refreshSession().catch(() => {});
    $('error').textContent = '';
    // once a step has run, sending the turn again could run it a second time: the reply ends here, and its failure note stays out of sight
    if (ranStep) {
      state.cutShort = state.sessionId;
      const note = state.messages.at(-1);
      if (note?.kind === 'error') (state.droppedNotes ??= new Set()).add(note.id);
      paintMessages();
      return;
    }
    queueTurn({ mode: 'retry', note: waitingNote() });
    return;
  }
  const finalFailure = Boolean(result.errorCode) && !aborted && failures.length > 0 && failures.length === attempt
    ? (failures.length > 1
      ? say('model.nothingAnswered', { detail: failures.map((f) => `${f.name} ${reasonPhrase(f.reason)}`).join('; ') })
      : (result.errorInfo?.message ?? 'The request failed.'))
    : (result.errorCode && !aborted ? (result.errorInfo?.message ?? 'The request failed.') : '');

  if (meter) renderContext(meter);
  const read = () => refreshSession({ expectAssistant: aborted });
  if (result.errorCode || aborted) await read(); else await readBack(read); // only after a whole reply does a message wait: after Stop or a failure the next send goes at once
  // One line, not two: the server kept a note of the last failure, so the live line is shown only if it did not.
  if (!state.streaming) { // the next reply's own lines are not wiped by this one's end
    $('error').textContent = finalFailure && state.messages.at(-1)?.kind !== 'error' ? finalFailure : '';
    $('status').textContent = '';
  }
  await loadSessions();
  notifyReply();
  const moved = state.pendingNewChat;
  state.pendingNewChat = null;
  if (moved?.message) { await openNewChatWith(moved); return; }
  suggestNextPrompts().catch(() => {});
}

/**
 * The line to Bunny's own server broke under a reply. Nothing is sent: the chat is read until Bunny answers, and waited for while the reply still runs (Stop ends it there).
 * Then the chat is shown as Bunny has it; a message it never got goes back into the box. `held` says whether a saved message is the one just sent (none for Try again).
 */
async function settleBrokenReply({ sentTo, done = () => {}, forced = false, text = '', files = [], held = null, before = 0 }) {
  const stop = new AbortController();
  let stoppedAt = 0;
  stop.signal.addEventListener('abort', () => {
    stoppedAt = Date.now();
    const shown = $('broken-line'); if (shown) shown.textContent = say('send.stopping'); // Stop shows at once
    sendJSON(`/api/sessions/${sentTo}/stop`, 'POST', {}).catch(() => {});
  });
  state.streaming = stop; // the reply counts as running: what is typed waits in line, and Stop is there
  setStreaming(true);
  done();
  $('error').textContent = '';
  $('status').textContent = '';
  // the words are kept in this tab until it is known what became of them: the page may be loaded again while Bunny is away
  if (held && text && !forced) sessionStorage.setItem(UNSENT, JSON.stringify({ chat: sentTo, text, before }));
  state.unsettledFiles = held ? files.length : 0; // they are only in memory until it is known what became of the message
  const line = element('div', { className: 'offline-line', id: 'broken-line', role: 'status' });
  $('messages').append(line);
  let session = null;
  let missed = 0;
  for (let wait = 500; state.sessionId === sentTo; wait = Math.min(wait + 500, 5000)) {
    // asked plainly, not through getJSON: in a browser that would cover the page and load it again, and what was typed would be gone
    session = await fetch(`/api/sessions/${sentTo}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (session && !session.answering) break;
    missed = session ? 0 : missed + 1;
    if (!stoppedAt && (session || missed > 2)) { line.textContent = say(session ? 'send.lostRunning' : 'send.unreachable'); line.scrollIntoView({ block: 'end' }); }
    if (stoppedAt && (!session || Date.now() - stoppedAt > 5000)) break; // 5 s after Stop the page lets go (a long tool): a part saved later shows when the chat is opened again
    await new Promise((resolve) => { state.wakeSettle = resolve; const timer = setTimeout(resolve, stoppedAt ? 250 : wait); stop.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true }); }); // Stop does not wait for the next look, and after it the looks are short
  }
  line.remove();
  state.streaming = null;
  setStreaming(false);
  if (state.sessionId !== sentTo) { // left in place (/new, /clear): what Bunny never got waits in its chat
    if (held) session = (await fetch(`/api/sessions/${sentTo}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)) ?? session;
    if (held && !held(session)) keepForLater(sentTo, forced, text, files);
    state.unsettledFiles = 0; // now with their chat (or with the message Bunny took)
    sessionStorage.removeItem(UNSENT);
    return;
  }
  sessionStorage.removeItem(UNSENT);
  state.unsettledFiles = 0;
  if (held && !held(session)) {
    state.messages.splice(-2);
    const back = putRefusedBack(forced, text, files);
    if (session) await refreshSession().catch(() => {});
    paintMessages();
    $('error').textContent = say(back ? 'send.refused' : 'send.refusedOnly', { why: say(session ? 'send.lost' : 'send.lostUnknown') });
    return;
  }
  await refreshSession().catch(() => {});
  if (!held && (!session || session.messages.at(-1)?.role === 'user')) $('error').textContent = say(session ? 'send.lost' : 'send.lostUnknown'); // Try again that never arrived: the old reply is gone, so say why nothing took its place
  await loadSessions();
  notifyReply();
}

const UNSENT = 'bunny.unsent';

const DRAFTS = 'bunny.drafts';

/** Files not sent yet, anywhere: a reload would drop them. */
function filesWaiting() {
  const held = waitLine.held();
  return state.pendingFiles.length + [...(state.draftFiles?.values() ?? [])].reduce((n, list) => n + list.length, 0) + (held?.files.length ?? 0) + (state.queued?.files?.length ?? 0) + (state.unsettledFiles ?? 0);
}

/** Before the page loads itself again: what is typed and not sent, in every chat, is kept in this tab (a private chat's is not stored). False when files are waiting, or the words could not be kept. */
function keepUnsentForReload(dropFiles = false) {
  // stored only when the page is really about to load: a copy left behind would bring words back after they were sent
  if (!dropFiles && filesWaiting()) { try { sessionStorage.removeItem(DRAFTS); } catch { /* nothing was stored */ } return false; }
  const all = new Map(state.drafts ?? []);
  const add = (chat, words) => { if (chat && chat !== 'private' && words?.trim()) all.set(chat, [all.get(chat), words].filter(Boolean).join('\n')); };
  const held = waitLine.held();
  add(held?.chat ?? (held ? 'new' : null), held?.text);
  if (!state.incognito) {
    if (state.queued && state.queued.mode !== 'retry') add(state.sessionId ?? 'new', state.queued.text);
    add(state.sessionId ?? 'new', $('input').value);
  }
  try {
    if (all.size) sessionStorage.setItem(DRAFTS, JSON.stringify([...all])); else sessionStorage.removeItem(DRAFTS);
  } catch { return false; }
  return true;
}

/** After that reload: each chat's words wait for it again, and the open one's are in the box. */
function restoreDrafts() {
  let kept = [];
  try { kept = JSON.parse(sessionStorage.getItem(DRAFTS)) ?? []; } catch { /* nothing to restore */ }
  sessionStorage.removeItem(DRAFTS);
  if (!kept.length) return;
  state.drafts = new Map([...(state.drafts ?? []), ...kept]);
  const here = state.sessionId ?? 'new';
  const words = state.drafts.get(here);
  if (!words) return;
  state.drafts.delete(here);
  const input = $('input');
  input.value = input.value.trim() && input.value !== words ? `${words}\n${input.value}` : words;
  input.dispatchEvent(new Event('input', { bubbles: true })); // the box grows to fit and Send wakes
}

/** The page was loaded again while a broken send was still unsettled: words the chat never got go back into its box. */
function restoreUnsent() {
  let kept = null;
  try { kept = JSON.parse(sessionStorage.getItem(UNSENT)); } catch { /* nothing to restore */ }
  if (!kept || kept.chat !== state.sessionId) return;
  sessionStorage.removeItem(UNSENT);
  const mine = state.messages.filter((m) => m.role === 'user');
  if (mine.length > kept.before && mine.at(-1).content === kept.text) return;
  const back = putRefusedBack(false, kept.text, []);
  $('error').textContent = say(back ? 'send.refused' : 'send.refusedOnly', { why: say('send.lost') });
}

/** A message Bunny did not take, its chat already left: words and files wait there. Words a button sent are not typed text and are not kept. */
function keepForLater(chat, forced, text, files) {
  if (!forced && text) (state.drafts ??= new Map()).set(chat, [text, state.drafts.get(chat)].filter(Boolean).join('\n'));
  for (const f of files) f.kept = true;
  if (files.length) (state.draftFiles ??= new Map()).set(chat, [...files, ...(state.draftFiles.get(chat) ?? [])]);
}

/** Files of a refused message stay with their chat: on leaving it they wait there, and are not carried to another. */
function keepRefusedFiles(leaving) {
  const kept = state.pendingFiles.filter((f) => f.kept);
  if (!kept.length || !leaving) return;
  (state.draftFiles ??= new Map()).set(leaving, [...(state.draftFiles?.get(leaving) ?? []), ...kept]); // beside those of a message that waited in line
  const words = $('input').value; // New chat leaves typed words in the box: here they go with their files
  if (words.trim()) { (state.drafts ??= new Map()).set(leaving, [state.drafts?.get(leaving), words].filter(Boolean).join('\n')); $('input').value = ''; }
  state.pendingFiles = state.pendingFiles.filter((f) => !f.kept);
  renderPendingFiles();
}

/** A refused send goes back beside what is in the box, oldest first: the refused words, then any that waited in line behind them, then the draft. Nothing twice. Says whether the words are there. */
function putRefusedBack(forced, text, files) {
  const input = $('input');
  waitLine.takeBack();
  const now = input.value.trim();
  const there = now === text || now.startsWith(`${text}\n`);
  // words a button sent (Continue, Do this again) were never typed: they do not go on top of a draft
  if (!there && (!now || (!forced && text))) input.value = now ? `${text}\n${input.value}` : text;
  for (const f of files) f.kept = true; // they stay with this chat, as its words do
  const missing = files.filter((f) => !state.pendingFiles.some((g) => g.name === f.name && g.data === f.data));
  if (missing.length) { state.pendingFiles = [...missing, ...state.pendingFiles]; renderPendingFiles(); }
  syncSendStop();
  const after = input.value.trim();
  return Boolean(files.length) || after === text || after.startsWith(`${text}\n`);
}

/** Settings → Code → unrelated tasks: the request starts in a chat of its own, in the same project. */
async function openNewChatWith({ title, message }) {
  startNewChat({ incognito: false });
  renderSidebar();
  flashStatus(`Started a new chat: ${title}`, 5000);
  $('input').value = message;
  await send();
}

/** The suggested-question chips belong to one chat: gone when the person starts or opens another (a lookup still on its way is dropped when it lands, see suggestNextPrompts). */
function clearPromptSuggestions() {
  const box = $('prompt-suggestions');
  if (!box) return;
  box.hidden = true;
  box.replaceChildren();
}

/** Settings → Code → Prompt suggestions: a few next messages that fit the chat, one click to use. */
async function suggestNextPrompts() {
  const box = $('prompt-suggestions');
  if (!box) return;
  box.hidden = true;
  box.replaceChildren();
  if (state.settings?.promptSuggestions !== true || !state.sessionId) return;
  const pick = retryPick();
  const sessionAtStart = state.sessionId;
  const { suggestions = [] } = await sendJSON(`/api/sessions/${state.sessionId}/suggest`, 'POST', { providerId: pick.providerId, model: pick.model });
  if (state.sessionId !== sessionAtStart || state.streaming || $('input').value.trim()) return;
  for (const text of suggestions.slice(0, 3)) {
    const chip = button(text, { className: 'prompt-suggestion' });
    chip.addEventListener('click', () => { $('input').value = text; box.hidden = true; $('input').focus(); });
    box.append(chip);
  }
  box.hidden = !suggestions.length;
}

/**
 * Tell the person a reply is ready, if they asked for it and are looking
 * somewhere else.
 */
function notifyReply() {
  if (!state.settings?.notifications) return;
  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  if (!document.hidden) return;
  const last = state.messages.at(-1);
  if (!last || last.role !== 'assistant') return;
  try {
    const note = new Notification(say('app.name'), {
      body: String(last.content ?? '').slice(0, 140),
      tag: state.sessionId ?? 'bunny',
    });
    note.onclick = () => { window.focus(); note.close(); };
  } catch {
    // A browser that will not show notifications is not an error.
  }
}

/** W6-25: a question or a permission prompt has waited a while: say so in the status line, and as a notification when the window is hidden. */
function notifyWaiting(info) {
  const what = info?.kind === 'permission' ? 'a permission' : info?.kind === 'capability' ? 'a choice' : 'an answer';
  const text = `Bunny is still waiting for ${what}${info?.title ? `: ${String(info.title).slice(0, 100)}` : ''}`;
  flashStatus(text, 30000);
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return;
  try {
    const note = new Notification(say('app.name'), { body: text, tag: `waiting-${state.sessionId ?? 'bunny'}` });
    note.onclick = () => { window.focus(); note.close(); };
  } catch { /* a browser that will not show notifications is not an error */ }
}

/** Where a picture goes when the message is sent: the chosen model's provider (or a say-so for Auto). */
const pictureWhere = () => ({ local: state.selected?.providerId === 'bunny-local', name: state.selected?.providerName ?? '', incognito: Boolean(state.incognito) });

/** Files picked but not yet sent. */
function renderPendingFiles() {
  const host = $('pending-files');
  host.replaceChildren();
  host.hidden = state.pendingFiles.length === 0;
  state.pendingFiles.forEach((file, index) => {
    // a screenshot shows the picture itself in its chip (the person sees exactly what would be sent)
    const chip = element('span', { className: file.shot ? 'file-chip is-shot' : 'file-chip' }, file.shot ? element('img', { className: 'file-thumb', src: file.data, alt: '' }) : null, file.name);
    const remove = button('×', { className: 'file-remove', 'aria-label': `Remove ${file.name}` });
    remove.addEventListener('click', () => {
      state.pendingFiles.splice(index, 1);
      renderPendingFiles();
    });
    chip.append(remove);
    host.append(chip);
  });
  if (state.pendingFiles.some((f) => f.shot)) host.append(element('p', { className: 'file-notice', role: 'status' }, pictureNotice(pictureWhere(), say)));
}

// Documents travel as the file itself; the server reads them (PDF, Office, OpenDocument, RTF, e-books).
const DOCUMENT_EXT = /\.(pdf|docx?|docm|dotx?|pptx?|pptm|ppsx?|xlsx?|xlsm|odt|odp|ods|epub|rtf)$/i;
const MAX_DOCUMENT_MB = 30;
const MAX_FILES = 8; // as the server takes them (attachments.js): more than this in one message are left out

/** Read the chosen files into memory, ready to be sent. */
async function addFiles(fileList) {
  const left = []; // past the eighth: named, never dropped in silence
  for (const file of Array.from(fileList)) {
    if (state.pendingFiles.length >= MAX_FILES) { left.push(file.name); continue; }
    const isImage = file.type.startsWith('image/');
    const isDocument = !isImage && DOCUMENT_EXT.test(file.name);
    if (isDocument && file.size > MAX_DOCUMENT_MB * 1024 * 1024) {
      $('error').textContent = `${file.name} is too large. Documents must be under ${MAX_DOCUMENT_MB} MB.`;
      continue;
    }
    const data = await readFile(file, isImage || isDocument);
    if (!data) continue;
    state.pendingFiles.push({
      name: file.name, mime: file.type || (isDocument ? 'application/octet-stream' : 'text/plain'),
      kind: isImage ? 'image' : isDocument ? 'document' : 'text', data, size: file.size,
    });
  }
  renderPendingFiles();
  if (left.length) $('error').textContent = say('send.filesLeftOut', { n: MAX_FILES, names: left.join(', ') });
}

/** Files pasted or dropped on the message box: checked, then attached by the same route as the + button's. */
async function takeFiles(list, pasted) {
  const got = await takeIn(list, { pasted, held: state.pendingFiles.length, used: state.pendingFiles.map((f) => f.name) });
  await addFiles(got.files);
  if (got.problems.length) $('error').textContent = got.problems.join(' ');
}

/** Whether a model can look at pictures (otherwise it gets the words read from them). */
function canSee(providerId, modelId) {
  const m = (state.allModels ?? state.models ?? []).find((x) => x.id === modelId && x.providerId === providerId);
  return m ? modelAbilities(m).runs.has('see') : true;
}

function readFile(file, asDataUrl) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => resolve(String(reader.result ?? ''));
    if (asDataUrl) reader.readAsDataURL(file);
    else reader.readAsText(file);
  });
}

// ---------------------------------------------------------------------------
// slash commands

const COMMANDS = [
  { name: '/compact', hint: 'Summarise this chat to free context' },
  { name: '/clear', hint: 'Start a new chat, keeping this one' },
  { name: '/export', hint: 'Download this chat as Markdown' },
  { name: '/new', hint: 'Start a new chat' },
  { name: '/remember', hint: 'Remember something (for this project or everywhere)' },
  { name: '/help', hint: 'Show what commands exist' },
];

// S-4: the skills that are on, as /name entries after the commands (cached for a minute)
let skillMenu = { at: 0, list: [] };
const skillSlug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** W6-16: does a skill or connector with these folders apply to the chat's folder? (The server decides for real; this only keeps the menus honest.) */
function appliesHere(folders) {
  if (!Array.isArray(folders) || !folders.length) return true;
  const here = (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder ?? '';
  if (!here) return false;
  const norm = (p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const h = norm(here);
  return folders.some((f) => { const n = norm(f); return h === n || h.startsWith(`${n}/`); });
}
async function loadSkillMenu() {
  if (Date.now() - skillMenu.at < 60_000) return false;
  skillMenu.at = Date.now();
  try {
    const all = await (await fetch('/api/skills')).json();
    skillMenu.list = (Array.isArray(all) ? all : []).filter((s) => s.enabled !== false && appliesHere(s.folders)).map((s) => ({ name: s.name, slug: skillSlug(s.name), hint: s.description || 'A skill' })).filter((s) => s.slug);
  } catch { skillMenu.list = []; }
  return true;
}
/** The skill a message calls ("/my-skill do this"), or null. Commands come first. */
function calledSkill(text) {
  const m = /^\/([a-z0-9-]+)(\s|$)/.exec(String(text));
  if (!m || COMMANDS.some((c) => c.name === `/${m[1]}`)) return null;
  return skillMenu.list.find((s) => s.slug === m[1]) ?? null;
}

function renderSlashMenu() {
  const host = $('slash');
  const value = $('input').value;
  if (!value.startsWith('/') || /\s/.test(value)) { host.hidden = true; return; } // once there is a space the person is typing the request, not choosing
  loadSkillMenu().then((fresh) => { if (fresh && $('input').value === value) renderSlashMenu(); }); // the list arrived after the menu was drawn
  const word = value.split(' ')[0];
  const matches = [...COMMANDS, ...skillMenu.list.map((s) => ({ name: `/${s.slug}`, hint: s.hint, skill: true }))].filter((c) => c.name.startsWith(word));
  host.replaceChildren();
  if (!matches.length) { host.hidden = true; return; }
  for (const c of matches) {
    const item = button('', { className: 'slash-item', role: 'option' });
    item.append(element('span', { className: 'slash-name', textContent: c.name }),
      element('span', { className: 'slash-hint', textContent: c.skill ? c.hint : say(c.hint) }));
    item.addEventListener('click', () => {
      $('input').value = c.skill ? `${c.name} ` : c.name;
      $('slash').hidden = true;
      $('input').focus();
    });
    host.append(item);
  }
  host.hidden = false;
}

async function runCommand(text) {
  const [name] = text.split(/\s+/);
  switch (name) {
    case '/remember': {
      const what = text.slice(name.length).trim();
      if (!what) { flashStatus('Say what to remember: /remember <text>'); return true; }
      try {
        const projectId = state.session?.projectId;
        const where = projectId ? await askRememberWhere(what, projectName(projectId) || 'this project') : 'everywhere';
        if (where === 'project') { await sendJSON(`/api/projects/${projectId}/memory`, 'POST', { kind: 'fact', text: what }); flashStatus('Kept for this project'); }
        else if (where === 'everywhere') { await sendJSON('/api/memory', 'POST', { text: what }); flashStatus('Remembered everywhere'); }
      } catch (err) { $('error').textContent = err.message; }
      return true;
    }
    case '/help':
      state.messages.push({
        id: `local-h-${Date.now()}`,
        role: 'assistant',
        content: ['**Commands**', '', ...COMMANDS.map((c) => `- \`${c.name}\` — ${c.hint}`)].join('\n'),
        local: true,
      });
      paintMessages();
      return true;
    case '/new':
      startNewChat({ incognito: state.incognito });
      return true;
    case '/clear':
      startNewChat();
      return true;
    case '/export':
      await exportChat();
      return true;
    case '/compact':
      await compactChat();
      return true;
    default:
      return false;
  }
}

/** "Free up space" in the Overview: off with no chat or while a reply runs, and while it works. */
function syncFreeSpace(running = Boolean(state.streaming)) {
  const b = $('free-space');
  if (!b) return;
  b.disabled = !state.sessionId || !state.messages.length || running || Boolean(state.compacting);
  const said = $('free-space-said');
  if (said && said.dataset.sid !== (state.sessionId ?? '')) { said.textContent = ''; said.dataset.sid = ''; } // what it said belongs to the chat it was said in
  b.title = !state.sessionId || !state.messages.length ? 'Nothing to free yet' : running ? 'Wait until the reply ends' : 'Summarise the older messages to free space';
}

async function compactChat() {
  if (!state.sessionId) { $('error').textContent = 'Start a chat before compacting.'; return; }
  const said = $('free-space-said');
  const sid = state.sessionId;
  try {
    state.compacting = true; syncFreeSpace();
    if (said) { said.textContent = 'Working…'; said.dataset.sid = sid; }
    const result = await sendJSON(`/api/sessions/${sid}/compact`, 'POST');
    if (state.sessionId !== sid) return; // another chat was opened meanwhile: its numbers are not painted on that one
    await refreshSession();
    renderContext(result.after);
    const line = `Freed space: ${result.before.used.toLocaleString()} → ${result.after.used.toLocaleString()} tokens`;
    $('status').textContent = `Compacted: ${result.before.used.toLocaleString()} → ${result.after.used.toLocaleString()} tokens`;
    if (said) said.textContent = line;
    setTimeout(() => { $('status').textContent = ''; }, 4000);
  } catch (err) {
    $('error').textContent = err.message ?? 'Could not compact.';
    if (said) said.textContent = 'Could not free space.';
  } finally {
    state.compacting = false; syncFreeSpace();
  }
}

/** The "Export" entries open one small window with Markdown, JSON and PDF; /export keeps saving Markdown at once. */
function exportChooser(id = state.sessionId) {
  if (typeof id !== 'string' || !id) id = state.sessionId;
  if (!id) { $('error').textContent = 'Start a chat before exporting.'; return; }
  openExportDialog({
    say: (k) => (k === 'export.title' ? 'Export this chat' : 'Close'),
    run: async (format) => {
      if (format === 'pdf') { const r = await exportPdf(id); if (r.saved && r.name) sayToast(`Saved ${r.name}`); return r.ok ? '' : (r.message || 'Could not export this chat.'); }
      return (await exportChat(id, format)) ? '' : 'Could not export this chat.';
    },
  });
}

async function exportChat(id = state.sessionId, format = 'markdown') {
  if (!id) { $('error').textContent = 'Start a chat before exporting.'; return false; }
  // A plain download link cannot carry the page's token, so fetch the file and save it from memory.
  const res = await fetch(`/api/sessions/${id}/export?format=${format === 'json' ? 'json' : 'markdown'}`);
  if (!res.ok) { $('error').textContent = 'Could not export this chat.'; return false; }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `${id}.${format === 'json' ? 'json' : 'md'}`;
  const href = URL.createObjectURL(await res.blob());
  const link = element('a', { href, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  return true;
}

// ---------------------------------------------------------------------------
// artifacts

// ---------------------------------------------------------------------------
// incognito meter

function ephemeralMeter() {
  const used = state.messages.reduce((n, m) => n + Math.ceil(String(m.content ?? '').length / 4) + 4, 0);
  return { used, limit: 200_000, pct: Math.round((used / 200_000) * 100), messages: state.messages.length };
}

/**
 * Say a reply out loud.
 *
 * The browser does the speaking; this only hands it the text and stops
 * anything already being read.
 */
function readAloud(text) {
  if (typeof speechSynthesis === 'undefined' || !text) return false;
  try {
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 4000));
    utterance.lang = document.documentElement.lang || 'en';
    speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/**
 * VOICE-INPUT: speak a message instead of typing it. The window records with MediaRecorder only while the mic is held, then sends the clip to the connected provider that
 * offers speech-to-text (Groq or OpenAI) through Bunny's own server. The clip stays in memory: nothing is saved, and the tracks are stopped as soon as the mic is let go.
 * With no such provider connected the mic says which one would enable it, instead of failing.
 */
const MAX_TALK_MS = 120_000;
const MIN_TALK_MS = 400;
let recorder = null; // { rec, stream, chunks, startedAt, held, timer }
let voiceInfo = null;

async function voiceReady() {
  try { voiceInfo = await getJSON('/api/voice'); } catch { voiceInfo = null; }
  const mic = $('voice');
  if (mic && voiceInfo) mic.title = voiceInfo.available ? 'Hold to talk' : (voiceInfo.message ?? 'Hold to talk');
  return Boolean(voiceInfo?.available);
}

function setTalking(on) {
  $('voice')?.classList.toggle('is-live', on);
  $('composer')?.classList.toggle('is-talking', on);
  $('status').textContent = on ? say('chat.listening') : '';
}

function releaseMic(r) {
  clearTimeout(r?.timer);
  try { r?.stream?.getTracks().forEach((t) => t.stop()); } catch { /* already stopped */ }
}

async function startVoiceInput() {
  if (recorder) return;
  $('error').textContent = '';
  const mine = { held: true, chunks: [], startedAt: 0, timer: 0, rec: null, stream: null };
  recorder = mine;
  if (!(await voiceReady())) { recorder = null; $('error').textContent = voiceInfo?.message ?? say('chat.voiceNoServer'); return; }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { recorder = null; $('error').textContent = say('chat.noVoice'); return; }
  try { mine.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) { recorder = null; $('error').textContent = say(['NotFoundError', 'OverconstrainedError', 'DevicesNotFoundError'].includes(err?.name) ? 'chat.voiceNoInput' : err?.name === 'NotReadableError' ? 'chat.voiceMicBusy' : 'chat.voiceNoMic'); return; }
  if (!mine.held) { releaseMic(mine); recorder = null; return; } // let go before the mic was ready
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
  mine.rec = new MediaRecorder(mine.stream, type ? { mimeType: type } : undefined);
  mine.rec.ondataavailable = (e) => { if (e.data?.size) mine.chunks.push(e.data); };
  mine.rec.onstop = () => finishVoiceInput(mine);
  mine.startedAt = Date.now();
  mine.rec.start();
  mine.timer = setTimeout(() => stopVoiceInput(), MAX_TALK_MS);
  setTalking(true);
}

/** Stop recording. `discard` ends it WITHOUT sending: the person looked away (the window lost focus, was hidden, or the pointer was cancelled), so nothing they did not mean to say is sent. */
function stopVoiceInput(discard = false) {
  if (!recorder) return;
  if (discard === true) recorder.discard = true;
  recorder.held = false;
  if (recorder.rec && recorder.rec.state !== 'inactive') recorder.rec.stop();
}

const toBase64 = (blob) => new Promise((resolve, reject) => { const f = new FileReader(); f.onload = () => resolve(String(f.result).split(',')[1] ?? ''); f.onerror = reject; f.readAsDataURL(blob); });

async function finishVoiceInput(r) {
  releaseMic(r);
  setTalking(false);
  if (r.discard) { r.chunks = []; if (recorder === r) recorder = null; return; } // looked away: the clip is dropped, not sent
  const long = Date.now() - r.startedAt;
  const clip = new Blob(r.chunks, { type: r.rec?.mimeType || 'audio/webm' });
  r.chunks = [];
  if (recorder === r) recorder = null;
  if (long < MIN_TALK_MS || !clip.size) return; // a tap, not speech
  $('status').textContent = voiceInfo?.provider ? `${say('chat.voiceTranscribing').replace('…', '')} with ${voiceInfo.provider}…` : say('chat.voiceTranscribing');
  try {
    const out = await sendJSON('/api/voice/transcribe', 'POST', { audio: await toBase64(clip), mime: clip.type, language: document.documentElement.lang || '' });
    if (out?.text) $('input').value = `${$('input').value} ${out.text}`.trim();
    else $('error').textContent = say('chat.voiceNothing');
  } catch (err) {
    $('error').textContent = err?.message || say('chat.voiceNoServer');
  } finally {
    $('status').textContent = '';
    $('input').dispatchEvent(new Event('input'));
  }
}

/**
 * Push to talk: hold the mic (or hold Space/Enter on the focused button) to
 * speak, release to stop.
 */
function bindPushToTalk() {
  const mic = $('voice');
  if (!mic) return;
  mic.addEventListener('pointerdown', (e) => { e.preventDefault(); startVoiceInput(); });
  mic.addEventListener('pointerup', () => stopVoiceInput());
  mic.addEventListener('pointerleave', () => stopVoiceInput());
  mic.addEventListener('pointercancel', () => stopVoiceInput(true));
  window.addEventListener('blur', () => stopVoiceInput(true)); // Alt+Tab while Space is held: keyup never arrives
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopVoiceInput(true); });
  mic.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startVoiceInput(); }
  });
  mic.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); stopVoiceInput(); }
  });
}

// ---------------------------------------------------------------------------
// Chat / Cowork / Code switch and the permission-mode menu

const MODE_LABELS = { smart: 'Smart', auto: 'Auto', ask: 'Manual', accept: 'Accept edits', plan: 'Plan' };
// F12: what Smart does here, in words (the chip's tooltip). Smart is Auto only in a trusted folder with the check on; otherwise it asks.
const SMART_TIP = "Smart: runs in Auto in a folder you trusted, with a second model checking each risky action. Everywhere else it asks. Smart starts in Ask while Bunny's check is off or can't be reached.";
const WORK_MODES = ['chat', 'code'];
const MODE_HINTS = {
  chat: { placeholder: 'Send a message…', empty: 'Type below to start.' }, // a model is always in effect (Auto or the one chosen), so the empty chat does not ask for one
  code: { placeholder: 'Ask about or change the code in your folder…', empty: 'Choose a folder below, then ask Bunny to read, change or run things in it.' },
};

// R4: there is no Chat/Code switch. A chat works in a folder when the person picked one (the server stores that);
// this only paints what the chat already is: its words and the page's own memory of it.
function applyWorkMode(mode) {
  if (mode === 'cowork' || mode === 'delegate') mode = 'code'; // retired names: all used tools
  if (!WORK_MODES.includes(mode)) mode = 'chat';
  state.workMode = mode;
  document.body.dataset.workMode = mode;
  if (state.firstRun) queueMicrotask(() => paintFirstRun()); // the card's step 2 reads differently in a folder
  const input = $('input');
  if (input) input.placeholder = MODE_HINTS[mode].placeholder;
  const emptyText = $('empty-text');
  if (emptyText && state.models?.length) emptyText.textContent = MODE_HINTS[mode].empty;
}

function bindModeSwitch() {
  applyWorkMode('chat');
  if (isDevicePage()) deviceLevel().then((level) => { state.deviceLevel = level; renderComposerHeader(); }).catch(() => {}); // R4: only an Everything device has a folder chip
}

/** The window may pick a folder; a device only at the Everything level (the server decides again on every write). */
const devicePicks = () => !isDevicePage() || state.deviceLevel === 'everything';

function syncModeMenu() {
  const value = $('permission-mode')?.value ?? 'smart';
  const label = $('mode-label');
  if (label) label.textContent = MODE_LABELS[value] ?? value;
  $('mode-button')?.setAttribute('title', value === 'smart' ? SMART_TIP : 'Permission mode');
  document.querySelectorAll('#mode-menu [data-mode]').forEach((item) => {
    const on = item.dataset.mode === value;
    item.classList.toggle('is-selected', on);
    item.setAttribute('aria-checked', String(on));
  });
}

function closeModeMenu() {
  const menu = $('mode-menu');
  if (menu) menu.hidden = true;
  $('mode-button')?.setAttribute('aria-expanded', 'false');
}

function chooseMode(value) {
  const select = $('permission-mode');
  if (!select) return;
  select.value = value;
  select.dispatchEvent(new Event('change'));
  syncModeMenu();
  closeModeMenu();
}

function bindModeMenu() {
  const buttonEl = $('mode-button');
  const menu = $('mode-menu');
  if (!buttonEl || !menu) return;
  buttonEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    buttonEl.setAttribute('aria-expanded', String(open));
    if (open) (menu.querySelector('.is-selected') ?? menu.querySelector('[data-mode]'))?.focus();
  });
  menu.querySelectorAll('[data-mode]').forEach((item) => {
    item.addEventListener('click', () => chooseMode(item.dataset.mode));
  });
  menu.addEventListener('keydown', (e) => {
    const map = { 1: 'smart', 2: 'auto', 3: 'ask', 4: 'accept', 5: 'plan' };
    if (map[e.key]) { e.preventDefault(); chooseMode(map[e.key]); }
    if (e.key === 'Escape') { closeModeMenu(); buttonEl.focus(); }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#mode-menu, #mode-button')) closeModeMenu();
  });
  syncModeMenu();
}

// ---------------------------------------------------------------------------
// Auto: the job a message is, and the model that does it best

function jobFor(text, files = state.pendingFiles ?? []) {
  if (state.jobChoice && state.jobChoice !== 'auto') return state.jobChoice;
  const hasImage = files.some((f) => String(f.mime ?? '').startsWith('image/'));
  return detectJob(text, { hasImage, workMode: state.workMode });
}

/** Re-read the message box: which job, and (with Auto) which model would answer. */
function refreshAutoPreview() {
  const job = jobFor($('input')?.value ?? '');
  state.resolvedJob = job;
  state.autoPick = preferLastAnswered(rankModels(state.models ?? [], job), lastAnswered())[0] ?? null;
  const label = $('job-label');
  if (label) label.textContent = state.jobChoice === 'auto' ? `Auto · ${JOBS[job].label}` : JOBS[job].label;
  $('job-button')?.classList.toggle('is-auto', state.jobChoice === 'auto');
  renderPicker();
}

function renderJobMenu() {
  const menu = $('job-menu');
  if (!menu) return;
  const avail = jobAvailability(state.models ?? []);
  menu.replaceChildren(element('div', { className: 'menu-title', textContent: 'Job' }));
  const item = (id, label, hint, disabled = false) => {
    const b = button('', { className: `menu-item${(state.jobChoice ?? 'auto') === id ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`, role: 'menuitemradio' });
    b.append(element('span', { className: 'label' }, label, element('small', { textContent: hint })), element('span', { className: 'check', textContent: '✓' }));
    if (!disabled) b.addEventListener('click', () => {
      state.jobChoice = id;
      localStorage.setItem('bunny.job', id);
      menu.hidden = true;
      $('job-button')?.setAttribute('aria-expanded', 'false');
      renderJobMenu();
      refreshAutoPreview();
    });
    return b;
  };
  menu.append(item('auto', 'Auto', 'Work out the job from each message'), element('div', { className: 'menu-sep' }));
  for (const [id, job] of Object.entries(JOBS)) {
    const a = avail[id];
    const none = a.runnable === 0;
    const all = none ? (jobAvailability(state.allModels ?? [])[id] ?? { capable: 0, runnable: 0 }) : null;
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const hint = !none ? null
      : all.runnable ? `${plural(all.runnable, 'paid model')} can: show all models in Settings, Models`
        : all.capable ? `${plural(all.capable, 'model')} can, but Bunny cannot use them yet`
          : 'None of your models can do this yet';
    menu.append(item(id, job.label, hint ?? `${job.hint} · ${plural(a.runnable, 'model')}`, none));
  }
}

/** MB17: an error from the message box shows as a notice over the page (role alert, as before). A plain one fades after a while or on a click; one that holds a button stays until it is dealt with. */
function bindErrorToast() {
  const el = $('error');
  if (!el) return;
  let timer = null;
  // The notice of a card that could not be shown is not an ordinary one: Bunny waits for that answer without a limit, so no timer or click takes it, and it comes back after anything else has used the line.
  const held = () => Boolean(state.cardNote) && el.textContent === state.cardNote;
  const arm = () => {
    clearTimeout(timer);
    if (state.cardNote && !el.textContent) { el.textContent = state.cardNote; return; }
    if (el.textContent && !held() && el.childElementCount === 0) timer = setTimeout(() => { if (el.childElementCount === 0) el.textContent = ''; }, 12_000);
  };
  new MutationObserver(arm).observe(el, { childList: true, characterData: true, subtree: true });
  el.addEventListener('click', () => { if (el.childElementCount === 0 && !held()) el.textContent = ''; });
  el.title = 'Click to dismiss';
}

function bindAutoPickers() {
  bindErrorToast();
  initFitPopups(); // every menu and sheet ends inside the free space and scrolls inside itself
  // The chat scrolls inside #thread (the box area is a sibling under it): whatever appears or grows above the message box (a card, a note, a box grown by long text) shrinks the thread from its bottom,
  // so a chat that was at its end is put back at its end; one that was scrolled up stays where it is. (On the new-chat screen the column scrolls instead and nothing is followed.)
  const threadEl = $('thread');
  const dockEl = document.querySelector('.dock');
  if (threadEl && dockEl && window.ResizeObserver) {
    // What the thread looked like at the last plain scroll (one that did not change its height): a resize that follows is judged by THAT, never by the geometry the resize itself made.
    let snap = { sh: 0, st: 0, ch: 0 };
    // A permission or question that waits for an answer while the reply runs (its buttons still work): the follower never takes the chat to the end past it. It ends with the answer, Stop or the reply's end.
    const waitingCard = () => (state.streaming ? [...document.querySelectorAll('#messages .live-permission')].find((c) => c.querySelector('.permission-actions button:not([disabled])') || (c.classList.contains('question-card') && c.querySelector('.question-text, .question-choice'))) : null);
    const seen = (c) => { const r = c.getBoundingClientRect(); const t = threadEl.getBoundingClientRect(); return r.bottom > t.top + 4 && r.top < t.bottom - 4; };
    const take = () => { const w = waitingCard(); snap = { sh: threadEl.scrollHeight, st: threadEl.scrollTop, ch: threadEl.clientHeight, cardSeen: w ? seen(w) : false }; };
    take();
    threadEl.addEventListener('scroll', () => { if (threadEl.clientHeight === snap.ch) take(); }, { passive: true });
    const follow = () => {
      if (threadEl.clientHeight === snap.ch) return;
      const wasAtEnd = snap.sh - snap.st - snap.ch < 48;
      const waiting = waitingCard();
      if (waiting) { if (snap.cardSeen) waiting.scrollIntoView({ block: 'nearest' }); take(); return; } // in view before: stays in view; otherwise the follower does nothing
      if (wasAtEnd && document.querySelector('#messages .msg') && getComputedStyle(threadEl).overflowY !== 'visible') threadEl.scrollTop = threadEl.scrollHeight;
      take();
    };
    const ro = new ResizeObserver(follow);
    ro.observe(threadEl); ro.observe(dockEl);
  }
  state.jobChoice = localStorage.getItem('bunny.job') ?? 'auto';
  state.modelAuto = localStorage.getItem('bunny.modelAuto') !== '0';
  const buttonEl = $('job-button');
  const menu = $('job-menu');
  buttonEl?.addEventListener('click', (e) => {
    e.stopPropagation();
    renderJobMenu();
    menu.hidden = !menu.hidden;
    buttonEl.setAttribute('aria-expanded', String(!menu.hidden));
  });
  document.addEventListener('click', (e) => { if (menu && !e.target.closest('#job-menu, #job-button')) menu.hidden = true; });
  let timer = null;
  $('input')?.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refreshAutoPreview, 250); });
  refreshAutoPreview();
}

// ---------------------------------------------------------------------------
// the folder a chat works in

/** The permission mode this chat has now (what the Auto and Smart lines are about). */
/** The chat a pick belongs to: its id, or a token for the new chat that is being set up (a new chat gets a new token). */
function chatTarget() { return state.sessionId ?? `new:${state.chatSeq ?? 0}`; }

function currentPermissionMode() {
  return (state.sessionId ? state.session?.permissionMode : state.pendingMode) ?? $('permission-mode')?.value ?? state.settings?.defaultPermissionMode ?? 'smart';
}

/** Ask for a folder (the native dialog in the desktop app, a path box in the browser) and check it. Writes nothing. Returns { folder, branch, wide, smartAuto } or null. */
async function pickFolderChecked(target = chatTarget()) {
  const current = (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder ?? '';
  const path = window.bunnyDesktop?.pickFolder ? await window.bunnyDesktop.pickFolder() : await askForPath(current);
  if (!path) return null;
  $('error').textContent = '';
  try { return { ...(await sendJSON('/api/folder/check', 'POST', { folder: path })), target }; } catch (err) { $('error').textContent = err.message; return null; }
}

/** A reply is running and the chat already works in a folder: changing or removing it stops the reply, so the person is asked first (a first folder never asks). */
async function okToStopForFolder(removing, next) {
  const had = state.sessionId && !state.incognito ? state.session?.folder : null;
  if (!state.streaming || !had || (!removing && next === had)) return true;
  // if the reply ends by itself while the question is open, the question goes away and the change goes ahead (there is nothing left to stop)
  let ended = false;
  const before = new Set(document.querySelectorAll('.confirm-cancel'));
  let mine = null; // the Cancel button of the card opened here (the dialog is added at once), never another card's
  const watch = setInterval(() => { if (!state.streaming) { ended = true; mine?.click(); } }, 250);
  const asked = askConfirm({
    title: removing ? 'Stop the reply and remove the folder?' : 'Stop the reply and change the folder?',
    lines: ['Bunny is answering now. Changing the folder stops this reply.', 'What it already did stays: the files it wrote stay where they are, and the chat stays.'],
    action: removing ? 'Stop and remove' : 'Stop and change', danger: false,
  });
  mine = [...document.querySelectorAll('.confirm-cancel')].find((b) => !before.has(b)) ?? null;
  const answer = await asked;
  clearInterval(watch);
  if (ended) return true;
  if (answer?.ok) state.streaming?.abort();
  return Boolean(answer?.ok);
}

/** Save a picked folder on the chat (the window's own write: it is what turns the tools on). True only when it was saved. */
async function saveFolder(picked) {
  if (!(await okToStopForFolder(false, picked.folder))) return false;
  if (picked.target !== undefined && picked.target !== chatTarget()) { $('error').textContent = 'You moved to another chat, so the folder was not saved. Choose it again there.'; return false; } // the pick belongs to the chat it was made in
  try {
    const sid = state.sessionId;
    if (sid && !state.incognito) {
      const saved = await sessionSetting(sid, 'folder', picked.folder);
      await sessionSetting(sid, 'branch', picked.branch ?? '');
      if (state.sessionId !== sid) return true; // the person moved to another chat meanwhile: the write was this chat's own, the screen is not touched
      state.session = { ...state.session, folder: saved?.folder ?? picked.folder, branch: picked.branch ?? '', workMode: saved?.workMode ?? 'code' };
      applyWorkMode(state.session.workMode);
    } else {
      state.pendingFolder = { folder: picked.folder, branch: picked.branch };
      applyWorkMode('code');
    }
    renderComposerHeader();
    state.browser?.refresh();
    flashStatus(`Working in ${picked.folder}`);
    return true;
  } catch (err) {
    $('error').textContent = isDevicePage() && err.code === 'folder.notChosen' ? say('folderAsk.devFirst') : err.message;
    return false;
  }
}

/** The folder chip's pick: the same lines as the card when they apply, then the save. True only when the folder was saved. A pick here copies nothing. */
async function chooseFolder() {
  if (!devicePicks()) { flashStatus(say('folderAsk.devHead'), 6000); return false; } // a Chats device never picks a folder
  const picked = await pickFolderChecked();
  if (!picked) return false;
  return confirmPick({ picked, mode: currentPermissionMode, device: isDevicePage(), say, element, button, host: document.querySelector('.dock') ?? document.body, write: saveFolder });
}

/** An earlier folder from the folder menu: the main process marks it chosen (the page names it by a ref, never a path); after that it is a pick like any other. */
async function chooseRecent(ref) {
  if (!devicePicks()) { flashStatus(say('folderAsk.devHead'), 6000); return false; }
  const target = chatTarget();
  const got = await window.bunnyDesktop?.pickRecentFolder?.(ref);
  if (!got?.ok) { $('error').textContent = got?.reason ?? 'That folder is not available.'; return false; }
  $('error').textContent = '';
  let picked;
  try { picked = { ...(await sendJSON('/api/folder/check', 'POST', { folder: got.folder })), target }; } catch (err) { $('error').textContent = err.message; return false; }
  return confirmPick({ picked, mode: currentPermissionMode, device: isDevicePage(), say, element, button, host: document.querySelector('.dock') ?? document.body, write: saveFolder });
}

/** "No folder": the server takes the folder and the tools away from this chat (and stops what ran in it). Files stay where they are. A chat with its own copy goes through Finish first. */
async function clearFolder() {
  if (!devicePicks()) return false;
  if (!(await okToStopForFolder(true, ''))) return false;
  const sid = state.sessionId;
  if (sid && !state.incognito && state.session?.folder) {
    try {
      await sessionSetting(sid, 'folder', '');
      await sessionSetting(sid, 'branch', '');
    } catch (err) {
      if (err.code === 'folder.copyOpen') { flashStatus(err.message, 8000); openWorkingFolder(); return false; } // the copy is finished first, in today's dialog
      $('error').textContent = err.message;
      return false;
    }
    if (state.sessionId !== sid) return true;
    state.session = { ...state.session, folder: null, branch: '', workMode: 'chat' };
  } else {
    state.pendingFolder = null;
  }
  applyWorkMode('chat');
  renderComposerHeader();
  state.browser?.refresh();
  flashStatus(say('folderMenu.gone'), 8000);
  return true;
}

/** Read the folder's git branch again and save the branch only: never the folder, so it cannot turn a held chat into a working one. */
async function refreshBranch() {
  const folder = (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder;
  if (!folder) return;
  try {
    const { branch } = await sendJSON('/api/folder/check', 'POST', { folder });
    if (state.sessionId && !state.incognito) { await sessionSetting(state.sessionId, 'branch', branch ?? ''); state.session = { ...state.session, branch }; } else if (state.pendingFolder) state.pendingFolder.branch = branch;
    renderComposerHeader();
  } catch (err) { $('error').textContent = err.message; }
}


// ---------------------------------------------------------------------------
// the trust card of FOLDER-RULES v4

let trustSeen = '';
const trustDismissed = new Set();
/** The card above the composer: a Code chat in a folder with instruction files nobody has answered for. Not now closes it for this chat for now; a new chat on that folder asks again. */
const frCounts = new Map(); // session id -> how many instruction files its folder has (for the folder chip's tooltip)
// R4: calls run one after another, so a caller that asks "is the question open?" waits for the load before it looks
let trustRun = Promise.resolve();
function showTrustCard(force = false) {
  const run = trustRun.then(() => showTrustCardNow(force));
  trustRun = run.catch(() => {});
  return run;
}
/** 'error' when the folder's rules could not be read: the caller then treats the question as open. */
async function showTrustCardNow(force = false) {
  const session = state.session;
  const host = document.querySelector('.dock');
  if (!state.sessionId || !session || state.incognito || session.workMode !== 'code' || !session.folder || !host || trustDismissed.has(state.sessionId)) { document.getElementById('fr-trust-card')?.remove(); return; }
  const key = `${state.sessionId}|${session.folder}`;
  if (!force && trustSeen === key) return; // the card (if one is up) stays: a re-render of the header must not take it away before it is answered
  document.getElementById('fr-trust-card')?.remove();
  trustSeen = key;
  let view;
  try { view = await loadFolderRules(state.sessionId); } catch { trustSeen = ''; return 'error'; } // not ready yet (the folder is saved just after the chat): look again at the next render
  const nFiles = view.enabled && view.chatSwitch !== false ? view.files.filter((f) => f.state !== 'off').length : 0;
  if (frCounts.get(state.sessionId) !== nFiles) { frCounts.set(state.sessionId, nFiles); renderComposerHeader(); }
  const needFollow = view.enabled && view.chatSwitch !== false && !view.trusted && view.files.some((f) => f.state === 'waiting');
  // F12 question 2: Smart in a folder nobody has answered for, with the check on (the PC's window only: a device never sees or answers it)
  let auto = null;
  if (($('permission-mode')?.value ?? '') === 'smart' && !isDevicePage()) {
    try { const t = await getJSON(`/api/folder-trust?folder=${encodeURIComponent(session.folder)}`); if (t.judgeOn && t.auto === null) auto = { folder: t.folder ?? session.folder }; } catch { /* no answer: Smart asks, the safe side */ }
  }
  if (!needFollow && !auto) return;
  const card = trustCard({ sid: state.sessionId, view: needFollow ? view : { ...view, files: [] }, auto, device: isDevicePage(), onAnswered: (followed) => { if (!followed) trustDismissed.add(state.sessionId); showTrustCard(true); renderComposerHeader(); } });
  card.id = 'fr-trust-card';
  host.insertBefore(card, $('composer'));
}

/**
 * W2-9: the Working folder card: the folder, a switch "Give this chat its own copy of the project", and once on, the branch, the base and Finish.
 * The server makes and removes the copy; this only asks.
 */
async function openWorkingFolder() {
  const sid = state.sessionId;
  const backdrop = element('div', { className: 'modal-backdrop' });
  const box = element('div', { className: 'modal', role: 'dialog', 'aria-label': 'Working folder' });
  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  const paint = async () => {
    let info;
    try { info = await getJSON(`/api/sessions/${sid}/worktree`); } catch (err) { info = { on: false, eligible: false, reason: err.message }; }
    const folder = state.session?.folder ?? '';
    const note = element('p', { className: 'modal-sub' });
    const status = element('div', { className: 'modal-sub', role: 'status' });
    const sw = element('input', { type: 'checkbox', id: 'wt-switch', checked: Boolean(info.on), disabled: !info.on && !info.eligible });
    const label = element('label', { htmlFor: 'wt-switch' }, element('b', { textContent: 'Give this chat its own copy of the project' }));
    note.textContent = !info.on && !info.eligible ? (info.reason ?? 'This folder cannot have its own copy.')
      : 'Bunny makes a separate working copy on a new branch, so two chats can edit this project at once without clashing. Files git does not track, such as node_modules, are not copied.';
    const foot = element('div', { className: 'modal-foot' });
    const body = element('div', { className: 'modal-body' },
      element('div', { textContent: folder, className: 'modal-sub' }),
      element('div', {}, sw, ' ', label), note, status);
    if (info.on) {
      status.textContent = info.gone ? (info.message ?? 'The copy is gone.') : `Branch ${info.branch} (new, from ${info.base ?? 'the current commit'} at ${String(info.baseSha ?? '').slice(0, 7)}). ${info.dirty ?? 0} file${info.dirty === 1 ? '' : 's'} changed, ${info.ahead ?? 0} commit${info.ahead === 1 ? '' : 's'} so far.`;
      foot.append(button('Finish…', { className: 'btn btn-primary', onclick: () => finishCard(info) }));
    }
    // F9: what is allowed for this chat: each kind in words, with Forget; hidden on a device
    if (!document.querySelector('meta[name="bunny-csrf"]')) {
      let allowed = { kinds: [], replyOnly: [] };
      try { allowed = await getJSON(`/api/sessions/${sid}/allow-kinds`); } catch { /* the list is not there: shown as empty */ }
      const total = (allowed.kinds?.length ?? 0) + (allowed.replyOnly?.length ?? 0);
      const block = element('div', { className: 'allowed-kinds', id: 'allowed-kinds' });
      const head = element('div', { className: 'allowed-head' }, element('b', { textContent: 'Allowed in this chat' }), element('span', { className: 'hint', textContent: ` · ${total} ${total === 1 ? 'kind' : 'kinds'}` }));
      if (allowed.kinds?.length) head.append(button('Forget allowed actions', { className: 'link', onclick: async () => { await sendJSON(`/api/sessions/${sid}/allow-kinds/all`, 'DELETE'); await paint(); } }));
      block.append(head);
      if (!total) block.append(element('div', { className: 'hint', textContent: 'Nothing is allowed for this chat.' }));
      for (const k of allowed.kinds ?? []) block.append(element('div', { className: 'allowed-row', title: k.title ?? '' }, element('span', { textContent: k.label }), button('Forget', { className: 'link', 'aria-label': `Forget ${k.label}`, onclick: async () => { await sendJSON(`/api/sessions/${sid}/allow-kinds/${k.i}`, 'DELETE'); await paint(); } })));
      for (const k of allowed.replyOnly ?? []) block.append(element('div', { className: 'allowed-row' }, element('span', {}, k.label, element('small', { textContent: ` (${k.note})` })), element('span', { className: 'hint', textContent: 'ends with this reply' })));
      block.append(element('div', { className: 'hint', textContent: 'Only for this chat. They are cleared when you change folder or turn on Plan mode. Rules saved for this folder are in Settings, Code.' }));
      body.append(block);
    }
    foot.append(button('Change folder', { className: 'btn btn-ghost', onclick: async () => { close(); await chooseFolder(); } }), button('Close', { className: 'btn btn-ghost', onclick: close }));
    sw.addEventListener('change', async () => {
      if (!sw.checked) { sw.checked = true; finishCard(info); return; } // turning it off is Finish: nothing is lost silently
      sw.disabled = true;
      status.textContent = 'Making the copy…';
      try {
        await sendJSON(`/api/sessions/${sid}/worktree`, 'POST', {});
        state.session = await getJSON(`/api/sessions/${sid}`);
        renderComposerHeader();
        state.browser?.refresh();
      } catch (err) { status.textContent = err.message; sw.checked = false; sw.disabled = false; return; }
      await paint();
    });
    // FOLDER-RULES v4: the project's instruction files, one set, frozen when the person says Follow them
    try { if (state.session?.workMode === 'code' && state.session?.folder) body.append(projectInstructions({ sid, view: await loadFolderRules(sid), device: isDevicePage(), onChanged: () => { paint(); showTrustCard(true); } })); } catch { /* the block is a convenience: the card works without it */ }
    try { if (state.session?.workMode === 'code' && state.session?.folder) { const cb = await confineBlock({ sid, device: isDevicePage(), onChanged: () => paint() }); if (cb) body.append(cb); } } catch { /* a convenience */ }
    box.replaceChildren(element('div', { className: 'modal-head' }, element('h3', { className: 'modal-title', textContent: 'Working folder' })), body, foot);
  };
  const finishCard = (info) => {
    const choice = { value: 'keep' };
    const opts = [
      ['merge', 'Merge into ' + (info.base ?? 'the base branch'), 'Fast-forward only, into your folder when it is clean and on that branch. Then the copy is removed.'],
      ['keep', 'Keep the branch', `Leaves ${info.branch} in your repository for you to merge later. Uncommitted work is saved as one commit. The copy folder is removed.`],
      ['discard', 'Discard the copy and its changes', 'Deletes the branch too. Asks once more before it does.'],
    ];
    const list = opts.map(([value, title, sub]) => {
      const radio = element('input', { type: 'radio', name: 'wt-finish', value, checked: value === 'keep' });
      radio.addEventListener('change', () => { choice.value = value; });
      return element('label', { className: 'modal-sub' }, radio, ' ', element('b', { textContent: title }), element('div', { textContent: sub }));
    });
    const status = element('div', { className: 'modal-sub', role: 'status' });
    const go = button('Finish', { className: 'btn btn-primary', onclick: async () => {
      if (choice.value === 'discard' && !(await askConfirm({ title: say('confirm.deleteBranch.title', { branch: info.branch }), lines: [say('confirm.deleteBranch.body')], action: say('confirm.deleteBranch.go') })).ok) return;
      try {
        await sendJSON(`/api/sessions/${sid}/worktree/finish`, 'POST', { action: choice.value });
        state.session = await getJSON(`/api/sessions/${sid}`);
        renderComposerHeader();
        state.browser?.refresh();
        close();
        flashStatus(choice.value === 'keep' ? `The branch ${info.branch} is kept in your project.` : choice.value === 'merge' ? 'Merged. This chat now works in your own folder.' : 'The copy was discarded.', 8000);
      } catch (err) { status.textContent = err.message; }
    } });
    box.replaceChildren(
      element('div', { className: 'modal-head' }, element('h3', { className: 'modal-title', textContent: 'Finish this copy?' }), element('p', { className: 'modal-sub', textContent: 'The chat keeps going in your own folder afterwards.' })),
      element('div', { className: 'modal-body' }, ...list, status),
      element('div', { className: 'modal-foot' }, button('Cancel', { className: 'btn btn-ghost', onclick: () => paint() }), go));
  };
  backdrop.append(box);
  document.body.append(backdrop);
  await paint();
}

/** A small in-page box for a folder path (the browser cannot open a folder dialog for the server). */
function askForPath(current) {
  return new Promise((resolveValue) => {
    const backdrop = element('div', { className: 'modal-backdrop' });
    const box = element('div', { className: 'modal', role: 'dialog', 'aria-label': 'Choose a folder' });
    const input = element('input', { className: 'input', value: current, placeholder: 'D:\\Projects\\my-app', 'aria-label': 'Folder path' });
    const done = (value) => { backdrop.remove(); resolveValue(value); };
    const ok = button('Use folder', { className: 'btn btn-primary', onclick: () => done(input.value.trim() || null) });
    const cancel = button('Cancel', { className: 'btn btn-ghost', onclick: () => done(null) });
    box.append(
      element('div', { className: 'modal-head' },
        element('h3', { className: 'modal-title', textContent: 'Choose a folder to work in' }),
        element('p', { className: 'modal-sub', textContent: 'Paste the full path of a folder on this computer.' })),
      element('div', { className: 'modal-body' }, input),
      element('div', { className: 'modal-foot' }, cancel, ok),
    );
    backdrop.append(box);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) done(null); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(input.value.trim() || null);
      if (e.key === 'Escape') done(null);
    });
    document.body.append(backdrop);
    input.focus();
    input.select();
  });
}

// ---------------------------------------------------------------------------
// profile, account menu and the Settings window

/** Name and avatar in the sidebar come from Settings, Profile. */
/**
 * Settings, Models, "Show models": by default the picker offers only models that
 * cost nothing plus every Nvidia model. "all" shows everything a provider offers.
 */
function visibleModels(all) {
  state.allModelCount = all.length;
  state.allModels = all;
  if (state.settings?.modelFilter === 'all') return all;
  return all.filter((m) => m.providerId === 'nvidia' || m.providerId === 'bunny-local' || m.free === true || /(?::|-)free$/i.test(m.id));
}

/** How many models the "Show models" setting is hiding right now. */
function hiddenModelCount() {
  if (state.settings?.modelFilter === 'all') return 0;
  return Math.max(0, (state.allModelCount ?? 0) - (state.models?.length ?? 0));
}

/** Settings, Models, "Show models": everything a connected provider offers. */
/** UX-AUDIT 2: the button that opens Settings → Providers over the chat (it was a link that replaced the chat with another page). */
function openProvidersButton(text) {
  const b = element('button', { type: 'button', className: 'primary empty-cta', textContent: text });
  b.addEventListener('click', () => openSettings('providers'));
  return b;
}

/**
 * UX-AUDIT 9: the first-run card. It is shown for a person who had no provider connected when Bunny opened (state.firstRun), in the empty chat,
 * until the first message is sent or "Hide this". The message box is off until a model is connected.
 */
// design-pass2, finding 14: on a phone the message box covers the foot of the card. The empty chat gets bottom padding equal to the box's height (--composer-h), kept up to date as the box grows.
let composerWatch = null;
function keepCardClearOfComposer(empty) {
  const box = $('composer');
  if (!box) return;
  const set = () => empty.style.setProperty('--composer-h', `${Math.ceil(box.getBoundingClientRect().height)}px`);
  set();
  if (!composerWatch && typeof ResizeObserver === 'function') { composerWatch = new ResizeObserver(() => { const e = $('empty'); if (e) { e.style.setProperty('--composer-h', `${Math.ceil(box.getBoundingClientRect().height)}px`); } }); composerWatch.observe(box); }
}

function paintFirstRun() {
  const empty = $('empty');
  const input = $('input');
  document.getElementById('first-run')?.remove();
  if (!empty || !state.firstRun) { if (input?.dataset.firstRunOff) { input.disabled = false; input.placeholder = say('chat.placeholder'); delete input.dataset.firstRunOff; } paintStart(); return; }
  const connected = state.models.length > 0;
  const named = connected ? (state.selected?.providerName ?? state.models[0]?.providerName ?? '') : '';
  const card = buildFirstRun(document, {
    say, connected, connectedName: named, code: state.workMode === 'code',
    onLocal: () => openSettings('providers'), onProvider: () => openSettings('providers'), onChange: () => openSettings('providers'),
    onFolder: async () => { await chooseFolder(); },
    onPrompt: (text) => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); },
    onHide: () => endFirstRun(),
  });
  empty.append(card);
  keepCardClearOfComposer(empty);
  for (const sel of ['.empty-title', '#empty-text']) { const el = empty.querySelector(sel); if (el) el.hidden = true; }
  input.disabled = !connected;
  input.placeholder = connected ? say('chat.placeholder') : say('firstRun.placeholder');
  input.dataset.firstRunOff = '1';
  paintGreeting();
  paintStart();
}

/** The first message was sent, or "Hide this": the card goes and does not come back. */
function endFirstRun() {
  if (!state.firstRun) return;
  state.firstRun = false;
  state.settings = { ...state.settings, firstRunDone: true };
  sendJSON('/api/settings', 'PUT', { firstRunDone: true }).catch(() => {});
  for (const sel of ['.empty-title', '#empty-text']) { const el = $('empty')?.querySelector(sel); if (el) el.hidden = false; }
  paintFirstRun();
  paintGreeting();
  paintStart();
}

async function showAllModels() {
  await sendJSON('/api/settings', 'PUT', { modelFilter: 'all' });
  state.settings = { ...state.settings, modelFilter: 'all' };
  state.models = visibleModels(await getJSON('/api/models'));
  if ($('greeting')) $('greeting').hidden = false;
  if (!state.selected && state.models.length) {
    const first = state.models[0];
    state.selected = { providerId: first.providerId, providerName: first.providerName, model: first.id };
    const empty = $('empty-text');
    if (empty) { empty.replaceChildren(); empty.setAttribute('data-i18n', 'chat.startText'); applyLanguage(state.language); }
  }
  renderPicker();
  renderComposerHeader();
}

function applyCapabilities(settings) {
  // Settings, Capabilities, Artifacts: off hides the button and the save action.
  const on = settings?.artifactsEnabled !== false;
  const toggle = $('artifacts-toggle');
  if (toggle) toggle.hidden = !on;
  if (!on && state.artifactOpen) openView(null);
}

function applyProfile(settings) {
  const name = (settings?.displayName ?? '').trim() || 'Bunny AI';
  const label = $('account-name');
  if (label) label.textContent = name;
  const avatar = $('account-avatar');
  if (!avatar) return;
  avatar.textContent = (name.match(/\p{L}|\p{N}/u)?.[0] ?? 'B').toUpperCase();
  avatar.classList.toggle('has-photo', Boolean(settings?.profilePhoto));
  if (settings?.profilePhoto) {
    const img = element('img', { alt: '', src: `/api/profile/photo?v=${settings.profilePhoto.at}` });
    img.addEventListener('error', () => { img.remove(); avatar.classList.remove('has-photo'); });
    avatar.replaceChildren(img);
  }
}

// Settings (in its frame) says when the name or photo changed, so the sidebar updates at once.
window.addEventListener('message', async (e) => {
  if (e.origin !== location.origin) return;
  if (e.data?.type === 'bunny:open-section' && typeof e.data.section === 'string') { showSettingsSection(e.data.section, { view: e.data.view }); return; }
  if (e.data?.type === 'bunny:shortcuts') { openShortcuts(document); return; }
  if (e.data?.type === 'bunny:new-chat-in-project' && typeof e.data.projectId === 'string') { await closeSettings(); await loadProjects(); newChatInProject(e.data.projectId); return; }
  if (e.source === $('settings-frame')?.contentWindow && e.data?.type === 'bunny:open-artifact' && typeof e.data.id === 'string') { await closeSettings(); await showArtifact(e.data.id); return; } // the Artifacts page only names the artifact: this page opens it
  if (e.source === $('settings-frame')?.contentWindow && e.data?.type === 'bunny:open-chat' && typeof e.data.sessionId === 'string') { await closeSettings(); if (e.data.sessionId !== state.sessionId) goToChat(e.data.sessionId); return; }
  if (e.source === $('settings-frame')?.contentWindow && e.data?.type === 'bunny:artifacts-changed') { await loadArtifacts(); return; }
  if (e.data?.type === 'bunny:projects-changed') { await loadProjects(); await loadSessions(); return; }
  if (e.data?.type === 'bunny:escape') { if (e.source === $('settings-frame')?.contentWindow) closeSettings(); return; } // Esc pressed inside the Settings frame
  // SEARCH-PC: Settings asks which model is in use, to name it in the one-time dialog (the model that will get file text)
  if (e.data?.type === 'bunny:ask-model') {
    const pick = state.selected ?? (state.modelAuto ? state.autoPick : null);
    const row = pick ? state.models?.find((x) => x.id === (pick.model ?? pick.id) && (!pick.providerId || x.providerId === pick.providerId)) : null;
    try { e.source?.postMessage({ type: 'bunny:model-info', model: row?.displayName ?? pick?.model ?? pick?.id ?? null, provider: row?.providerName ?? pick?.providerName ?? null }, location.origin); } catch { /* the frame is gone */ }
    return;
  }
  if (!['bunny:profile', 'bunny:appearance', 'bunny:settings'].includes(e.data?.type)) return;
  // THEME-APPLY: Settings says what it just chose; it is applied before anything is read back, so the page behind never lags the window in front.
  if (e.data.type === 'bunny:appearance' && e.data.patch && typeof e.data.patch === 'object') applyAppearanceNow({ ...state.settings, ...e.data.patch });
  try {
    const settings = await getJSON('/api/settings');
    state.settings = settings;
    applyProfile(settings);
    applyAppearanceNow(settings);
    renderSidebar(); // "Sort chats by status" is read when the list is drawn
  } catch { /* the next open of the window updates it */ }
});

/** Apply the appearance here and hand it to the Settings frame (a tab that is open already), so every part follows together. */
function applyAppearanceNow(settings) {
  applyAppearance(settings);
  try { $('settings-frame')?.contentWindow?.postMessage({ type: 'bunny:appearance-applied', settings }, location.origin); } catch { /* the frame is empty */ }
}

// Another copy of Bunny (the desktop window and a browser tab, or two tabs) shares one profile: a theme or font chosen in one reaches the others on their next look.
const APPEARANCE_KEYS = ['theme', 'interfaceFont', 'responseFont', 'transcriptSize', 'transcriptWidth', 'motion', 'codeFont', 'codeFontSize', 'codeThemeLight', 'codeThemeDark', 'bunnyReacts'];
const appearanceOf = (settings) => JSON.stringify(APPEARANCE_KEYS.map((k) => settings?.[k] ?? null));
async function followAppearance() {
  if (document.hidden) return;
  try {
    const settings = await getJSON('/api/settings');
    if (appearanceOf(settings) === appearanceOf(state.settings)) return;
    state.settings = { ...state.settings, ...settings };
    applyAppearanceNow(state.settings);
  } catch { /* offline: the next look */ }
}
setInterval(followAppearance, 10000);
/** E4: a scheduled task that was paused after failing again and again says so, once, in the status line and (when notifications are on and allowed) as a notification. */
async function followSchedules() {
  try {
    const rows = await getJSON('/api/schedules');
    for (const s of rows.filter((x) => x.pausedAt && x.noticeSeen === false)) {
      const text = `The scheduled task "${String(s.name).slice(0, 60)}" was paused: ${s.pausedReason ?? 'its runs keep failing'}.`;
      flashStatus(text, 30000);
      if (state.settings?.notifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { const note = new Notification(say('app.name'), { body: text, tag: `schedule-${s.id}` }); note.onclick = () => { window.focus(); note.close(); }; } catch { /* a browser that will not show notifications is not an error */ }
      }
      await sendJSON(`/api/schedules/${s.id}`, 'PATCH', { noticeSeen: true }); // told once
    }
  } catch { /* not now */ }
}
setInterval(followSchedules, 60000);
setTimeout(followSchedules, 5000);
window.addEventListener('focus', followAppearance);
document.addEventListener('visibilitychange', followAppearance);

// Sections that live on their own page rather than inside settings.html.
const SETTINGS_PAGES = { providers: './providers.html', automation: './automation.html', customize: './customize.html', projects: './projects.html', artifacts: './artifacts.html' };
const PAGE_NAMES = { providers: 'Models', automation: 'Schedules', customize: 'Tools', projects: 'Projects', artifacts: 'Artifacts' }; // pages the sidebar opens (they have no row in the Settings list)

// PHONE-LAYOUT: under 640 px Settings is a list page of the sections and a tap opens one full screen (CSS shows one or the other by data-page)
const settingsNarrow = () => window.matchMedia?.('(max-width: 639px)').matches ?? false;
function setSettingsPage(page, name = '') {
  const win = $('settings-window');
  if (win) win.dataset.page = page;
  const label = $('settings-section-name');
  if (label) label.textContent = name;
}

// PLACES: on a window that has a sidebar (761 px and wider) Settings and the places are pages beside it, not a dialog. Narrower, they fill the screen as a dialog, as before.
const PLACE_ROWS = { projects: 'nav-projects', automation: 'nav-schedules', customize: 'nav-tools', providers: 'nav-models', artifacts: 'artifacts-toggle' };
let placeOpener = null;
function setPlaceMode(backdrop) {
  const beside = window.matchMedia?.('(min-width: 761px)').matches ?? true;
  backdrop.classList.toggle('is-place', beside);
  backdrop.classList.toggle('modal-backdrop', !beside); // the focus trap and "a dialog is open" go by this class
  const win = $('settings-window');
  win?.setAttribute('role', beside ? 'region' : 'dialog');
  if (beside) win?.removeAttribute('aria-modal'); else win?.setAttribute('aria-modal', 'true');
  placeOpener = !beside ? null : document.activeElement && document.activeElement !== document.body ? document.activeElement : $('input'); // nothing focused: the message box
}
/** The sidebar's row of the page that is open says so (and none when it is closed). */
function markPlace(current) {
  for (const id of [...Object.values(PLACE_ROWS), 'settings-open']) {
    if (id === current) $(id)?.setAttribute('aria-current', 'page'); else $(id)?.removeAttribute('aria-current');
  }
}
/** What the page covers cannot be reached with Tab or read out. */
function coverChat(on) {
  for (const node of [$('main'), $('pane')]) {
    if (!node) continue;
    if (on && !node.inert) { node.inert = true; node.dataset.covered = '1'; } else if (!on && node.dataset.covered) { node.inert = false; delete node.dataset.covered; }
  }
}
function placeEdge() {
  const side = $('app')?.querySelector('.sidebar');
  if (side) $('settings-backdrop')?.style.setProperty('--place-left', `${Math.max(0, Math.round(side.getBoundingClientRect().right))}px`);
}

// The page's frame takes the focus once it has loaded (an Esc pressed in a still empty frame would be lost); until then the window holds it.
function focusPage(backdrop) {
  const win = $('settings-window'); const frame = $('settings-frame');
  if (!win || !frame) return;
  win.tabIndex = -1; win.focus({ preventScroll: true });
  frame.addEventListener('load', () => { if (!backdrop.hidden && document.activeElement === win) frame.focus(); }, { once: true });
}

/** Closes a page that lies over the chat, and says whether there was one. */
function uncover() {
  if ($('settings-backdrop')?.hidden !== false) return false;
  closeSettings();
  return true;
}
function pendingSaves() {
  try { return [...($('settings-frame')?.contentWindow?.bunnyPendingSaves ?? [])]; } catch { return []; } // a frame from another page has nothing to wait for
}

function openSettings(section = 'profile', extra = {}) {
  closeAccountMenu();
  document.getElementById('app')?.classList.remove('sidebar-open'); // on a phone the drawer that held the row does not wait behind the page
  const backdrop = $('settings-backdrop');
  if (!backdrop) return;
  const saving = backdrop.hidden || extra.waited ? [] : pendingSaves();
  const closes = pageCloses;
  if (saving.length) { Promise.race([Promise.allSettled(saving), new Promise((done) => setTimeout(done, 4000))]).then(() => { if (closes === pageCloses) openSettings(section, { ...extra, waited: true }); }); return; } // closed while it waited: it stays closed
  if (backdrop.hidden) setPlaceMode(backdrop);
  placeEdge();
  backdrop.hidden = false;
  const beside = backdrop.classList.contains('is-place');
  // twice: a dialog that is just closing (the palette) still has the chat inert now, and frees it a moment later
  if (beside) { coverChat(true); queueMicrotask(() => { if (!backdrop.hidden) coverChat(true); }); }
  showSettingsSection(section, extra);
  if (extra.list && settingsNarrow()) setSettingsPage('list');
  if (beside && SETTINGS_PAGES[section]) focusPage(backdrop); // a place page has no search: focus goes to the page
  else if (!extra.list || !settingsNarrow()) $('settings-search')?.focus(); // on a phone the list page is shown first for the gear: no keyboard
}

function showSettingsSection(section, extra = {}) {
  const frame = $('settings-frame');
  const base = SETTINGS_PAGES[section] ?? './settings.html';
  const query = (SETTINGS_PAGES[section] ? '?embed=1' : `?embed=1&section=${encodeURIComponent(section)}`) + (typeof extra.activity === 'string' && /^[a-f0-9]{16}$/.test(extra.activity) ? `&activity=${extra.activity}` : '');
  const view = extra.view === 'memory' && section === 'automation' ? 'memory' : ''; // "Manage" under Memory and instructions opens the Memory part of that page, titled Memory
  if (frame) frame.src = base + query + (view ? '#memory' : '');
  setSettingsPage('section', view ? 'Memory' : (document.querySelector(`#settings-nav-list [data-section="${section}"]`)?.textContent?.trim() ?? PAGE_NAMES[section] ?? ''));
  const win = $('settings-window');
  const place = Boolean(SETTINGS_PAGES[section]) && !view;
  if (win) { win.dataset.kind = place ? 'page' : 'settings'; win.setAttribute('aria-labelledby', place ? 'settings-section-name' : 'settings-title'); }
  $('settings-back')?.setAttribute('aria-label', place ? 'Back' : 'Back to Settings');
  const close = `Close ${place ? $('settings-section-name')?.textContent || 'page' : 'Settings'}`;
  $('settings-close')?.setAttribute('aria-label', close);
  $('settings-close')?.setAttribute('title', close);
  markPlace(PLACE_ROWS[section] ?? 'settings-open');
  document.querySelectorAll('#settings-nav-list [data-section]').forEach((b) => {
    const on = b.dataset.section === section;
    b.classList.toggle('is-active', on);
    if (on) { b.setAttribute('aria-current', 'page'); b.scrollIntoView?.({ inline: 'center', block: 'nearest' }); } else b.removeAttribute('aria-current');
  });
}

let pageCloses = 0; // how many times the page over the chat was closed
async function closeSettings() {
  const backdrop = $('settings-backdrop');
  if (!backdrop || backdrop.hidden) return;
  const hadFocus = backdrop.contains(document.activeElement) || document.activeElement === document.body;
  pageCloses += 1;
  backdrop.hidden = true;
  coverChat(false);
  markPlace(null);
  // a dialog gets its focus back from the focus trap; a page gives it back itself (not when a click elsewhere closed it)
  if (backdrop.classList.contains('is-place') && hadFocus && placeOpener?.isConnected) placeOpener.focus?.();
  // A change made just before closing is still being saved: wait for it (a few seconds at most) before the page is taken away and the settings are read back,
  // otherwise the page is gone mid-save and the chat is redrawn with the old value.
  try {
    const pending = [...($('settings-frame')?.contentWindow?.bunnyPendingSaves ?? [])];
    if (pending.length) await Promise.race([Promise.allSettled(pending), new Promise((resolve) => setTimeout(resolve, 4000))]);
  } catch { /* a frame from another page has nothing to wait for */ }
  if (backdrop.hidden) $('settings-frame')?.removeAttribute('src'); // (not when Settings was opened again while this waited: that would blank the new page)
  // Settings may have changed underneath: theme, language, name, defaults, models.
  try {
    const settings = await getJSON('/api/settings');
    state.settings = settings;
    applyProfile(settings);
    applyCapabilities(settings);
    applyAppearanceNow(settings);
    state.language = 'en'; // English only for now
    applyLanguage(state.language);
    setZoom(Number(settings.uiZoom) || 1, { save: false }); // Settings, Page zoom
    state.providers = await getJSON('/api/providers');
    state.models = visibleModels(await getJSON('/api/models'));
    refreshAutoPreview(); // Auto's pick is read again from the new list (a provider connected in Settings can answer at once); it redraws the picker
    renderComposerHeader();
    if (!state.streaming) paintMessages(); // a reply that is running keeps its page: the redraw at its end (refreshSession) brings the changed settings in
    paintFirstRun(); // a provider may have been connected in Settings: the card moves to its next step
    renderSidebar(); // "Sort chats by status" and the like are read when the list is drawn
  } catch { /* the chat keeps working with what it had */ }
}

function bindSettingsWindow() {
  const backdrop = $('settings-backdrop');
  if (!backdrop) return;
  $('settings-close')?.addEventListener('click', closeSettings);
  // the sidebar stays usable beside a page: a chat or New chat closes it
  const side = $('app')?.querySelector('.sidebar');
  side?.addEventListener('click', (e) => {
    const row = e.target.closest('a.session-link, #new-chat, #incognito');
    if (!row || backdrop.hidden) return;
    // what is already under the page is only uncovered: following the open chat's link would reload the page and stop its reply
    if (row.matches('a.session-link[aria-current="page"]')) { e.preventDefault(); e.stopPropagation(); $('app').classList.remove('sidebar-open'); }
    closeSettings();
  }, true);
  if (side && window.ResizeObserver) new ResizeObserver(placeEdge).observe(side);
  $('settings-back')?.addEventListener('click', () => { if ($('settings-window')?.dataset.kind === 'page') { closeSettings(); return; } setSettingsPage('list'); $('settings-nav-list')?.querySelector('.is-active')?.scrollIntoView?.({ block: 'nearest' }); });
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeSettings(); });
  document.querySelectorAll('#settings-nav-list [data-section]').forEach((b) => {
    b.addEventListener('click', () => showSettingsSection(b.dataset.section));
  });
  // R7: what is typed also finds single settings: settings.html shows all ten sections, filtered (?q=, then a message per keystroke). Clearing the box brings back what was open.
  const search = $('settings-search');
  const frame = $('settings-frame');
  let before = null; // what the frame showed before the results
  const inResults = () => /[?&]q=/.test(frame?.getAttribute('src') ?? '');
  const sendQuery = () => { try { frame.contentWindow.postMessage({ type: 'bunny:settings-search', q: search.value }, location.origin); } catch { /* the frame is empty */ } };
  const showResults = (section = '') => {
    if (!inResults()) before = { src: frame.getAttribute('src'), name: $('settings-section-name')?.textContent ?? '' };
    else if (!section) { sendQuery(); return; }
    frame.src = `./settings.html?embed=1${section ? `&section=${section}` : ''}&q=${encodeURIComponent(search.value)}`;
  };
  const leaveResults = () => {
    if (!inResults() || !before?.src) return;
    frame.src = before.src;
    const name = $('settings-section-name');
    if (name) name.textContent = before.name;
  };
  frame?.addEventListener('load', () => { if (inResults()) sendQuery(); }); // keys typed while the page was loading
  // On a phone the list and the results are separate screens: a button under the box (or the keyboard's search key) opens the results.
  const go = element('button', { id: 'settings-search-go', type: 'button', className: 'ghost small', textContent: 'Show matching settings', hidden: true });
  go.style.minHeight = '44px';
  const openResults = () => { showResults(); setSettingsPage('section', 'Search'); };
  go.addEventListener('click', openResults);
  search?.after(go);

  // The search box narrows the section list by name and keywords.
  search?.addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    go.hidden = !(q && settingsNarrow());
    if (!q) leaveResults(); else if (!settingsNarrow()) showResults();
    document.querySelectorAll('#settings-nav-list [data-section]').forEach((b) => {
      const hay = `${b.textContent} ${b.dataset.keywords ?? ''}`.toLowerCase();
      b.classList.toggle('is-filtered', Boolean(q) && !hay.includes(q));
    });
    document.querySelectorAll('#settings-nav-list .settings-sep').forEach((sep) => sep.classList.toggle('is-filtered', Boolean(q)));
  });
  $('settings-search')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const typed = Boolean(search.value.trim());
    if (typed && settingsNarrow()) { openResults(); return; }
    const first = [...document.querySelectorAll('#settings-nav-list [data-section]')]
      .find((b) => !b.classList.contains('is-filtered') && b.offsetParent !== null);
    if (!first) return;
    showSettingsSection(first.dataset.section);
    if (typed) showResults(first.dataset.section); // the results stay, scrolled to that section
  });
  // A link inside an embedded page (for example "Back to chat") navigates this window.
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'bunny:navigate') return;
    const href = String(e.data.href);
    if (href.includes('index.html')) { closeSettings(); return; }
    const page = Object.entries(SETTINGS_PAGES).find(([, path]) => href.includes(path.slice(2)));
    if (page) showSettingsSection(page[0]);
    else if (href.includes('settings.html')) showSettingsSection('profile');
  });
  document.querySelectorAll('[data-settings]').forEach((b) => {
    // the gear and the account menu's own Settings row open the list page on a phone; Usage, Language and the like go straight to their section
    b.addEventListener('click', (e) => { e.stopPropagation(); openSettings(b.dataset.settings, { list: b.id === 'settings-open' || (b.dataset.settings === 'profile' && Boolean(b.closest('#account-menu'))) }); });
  });
}

function closeAccountMenu() {
  const menu = $('account-menu');
  if (menu) menu.hidden = true;
  $('account-button')?.setAttribute('aria-expanded', 'false');
}

function bindAccountMenu() {
  const buttonEl = $('account-button');
  const menu = $('account-menu');
  if (!buttonEl || !menu) return;
  // Desktop-only entries (Quit, the Desktop app section) show inside the Electron shell.
  document.body.classList.toggle('is-desktop', Boolean(window.bunnyDesktop));
  buttonEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    buttonEl.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('.menu-item')?.focus();
  });
  menu.querySelector('[data-action="palette"]')?.addEventListener('click', () => { closeAccountMenu(); openPalette(); });
  menu.querySelector('[data-action="shortcuts"]')?.addEventListener('click', () => { closeAccountMenu(); openShortcuts(document); });
  menu.querySelector('[data-action="quit"]')?.addEventListener('click', () => window.bunnyDesktop?.quit());
  menu.addEventListener('click', (e) => { if (e.target.closest('.menu-item')) closeAccountMenu(); }); // a chosen row closes the menu
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeAccountMenu(); buttonEl.focus(); }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#account-menu, #account-button')) closeAccountMenu();
  });
}

// ---------------------------------------------------------------------------
// command palette

const PALETTE_COMMANDS = [
  { name: 'New chat', hint: 'Start a fresh conversation', run: () => leaveForNewChat() },
  { name: 'Incognito chat', hint: 'Start a chat that is never saved', run: () => leaveForNewChat({ incognito: true }) },
  { name: 'Compact this chat', hint: 'Summarise the thread to free context', run: () => compactChat() },
  { name: 'Export this chat', hint: 'Save the transcript as Markdown, JSON or PDF', run: () => exportChooser() },
  { name: 'Toggle artifacts', hint: 'Show or hide the artifact panel', run: () => { if (!uncover()) toggleArtifacts(); else if (!state.artifactOpen) openView('artifacts'); } },
  { name: 'Import a chat', hint: 'Bring in a transcript from another tool', run: () => openImport() },
  { name: 'Archived chats', hint: 'Show the chats you archived', run: () => {
    if (!state.archivedView) $('archived-toggle')?.click();
    // narrow: the archived chats are in the drawer, so it opens on a later tick (the outside-click handler would close it again), also when the view was already on
    if ($('sidebar-toggle')?.offsetParent) setTimeout(() => { $('app')?.classList.add('sidebar-open'); $('sidebar-toggle')?.setAttribute('aria-expanded', 'true'); }, 60);
  } },
  { name: 'Settings', hint: 'Open settings', run: () => openSettings('profile') },
  { name: 'Schedules', hint: 'Things Bunny does on its own', run: () => openSettings('automation') },
  { name: 'Tools', hint: 'Connectors, skills and plugins', run: () => openSettings('customize') },
  { name: 'Models', hint: 'Connected providers and their models', run: () => openSettings('providers') },
  { name: 'Projects', hint: 'Open the Projects page', run: () => openSettings('projects') },
  { name: 'Look and feel', hint: 'Theme, text size, motion', run: () => openSettings('appearance') },
  { name: 'Memory', hint: 'What Bunny remembers about you', run: () => openSettings('bunny') },
  { name: 'Permissions', hint: 'What Bunny may do without asking', run: () => openSettings('permissions') },
  { name: 'How Bunny works', hint: 'Code, plans and limits', run: () => openSettings('code') },
  { name: 'Abilities', hint: 'Computer use, search and building tools', run: () => openSettings('capabilities') },
  { name: 'Quick ask settings', hint: 'The Quick ask shortcut, the window and start-up', windowOnly: true, run: () => openSettings('desktop') },
  { name: 'Phone and browser', hint: 'Other devices that may use Bunny', run: () => openSettings('devices') },
  { name: 'Usage and data', hint: 'Use, exports and deleting data', run: () => openSettings('usage') },
  { name: 'About Bunny AI', hint: 'Version and updates', run: () => openSettings('about') },
  { name: 'All artifacts', hint: 'The Artifacts page', run: () => openSettings('artifacts') },
  { name: 'Keyboard shortcuts', hint: 'See every key that does something (Ctrl+/)', run: () => openShortcuts(document) },
];

function openPalette() {
  $('palette-backdrop').hidden = false;
  $('palette-input').value = '';
  renderPalette('');
  $('palette-input').focus();
}

/** Redraw an open palette from its own query (chats are matched from the list, which may load late). Does nothing while it is closed. */
function refreshPalette() {
  const backdrop = $('palette-backdrop');
  const input = $('palette-input');
  if (!backdrop || backdrop.hidden || !input) return;
  const active = [...$('palette-list').querySelectorAll('.palette-item')].findIndex((el) => el.classList.contains('is-active'));
  renderPalette(input.value);
  const items = [...$('palette-list').querySelectorAll('.palette-item')];
  if (active > 0 && items[active]) { items[0]?.classList.remove('is-active'); items[active].classList.add('is-active'); }
}

function closePalette() {
  $('palette-backdrop').hidden = true;
}

/** Keyboard use of the palette: Arrow keys move the highlight, Enter runs it (Q2-14). */
function paletteKey(e) {
  const items = [...$('palette-list').querySelectorAll('.palette-item')];
  if (!items.length || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
  e.preventDefault();
  let at = items.findIndex((i) => i.classList.contains('is-active'));
  if (e.key === 'Enter') { items[Math.max(at, 0)].click(); return; }
  at = e.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length - 1 : at - 1);
  items.forEach((i, n) => { i.classList.toggle('is-active', n === at); i.setAttribute('aria-selected', String(n === at)); });
  items[at].scrollIntoView?.({ block: 'nearest' });
}

function renderPalette(query) {
  const host = $('palette-list');
  const q = query.trim().toLowerCase();
  host.replaceChildren();

  const commands = PALETTE_COMMANDS.filter((c) => (!c.windowOnly || window.bunnyDesktop) && (!q || c.name.toLowerCase().includes(q)));
  // before anything is typed, the latest few chats; once typed, the chats whose title matches
  const chats = q
    ? state.sessions.filter((s) => s.title.toLowerCase().includes(q)).slice(0, 5)
    : state.sessions.filter((s) => !s.archived).slice(0, 5);

  const addCommands = () => {
    for (const c of commands) {
      const item = button('', { className: 'palette-item', role: 'option' });
      item.append(element('span', { className: 'palette-name', textContent: c.name }),
        element('span', { className: 'palette-hint', textContent: c.hint }));
      item.addEventListener('click', () => { closePalette(); c.run(); });
      host.append(item);
    }
  };
  const addChats = () => {
    for (const s of chats) {
      const item = button('', { className: 'palette-item', role: 'option' });
      item.append(element('span', { className: 'palette-name', textContent: s.title }),
        element('span', { className: 'palette-hint', textContent: q ? 'chat' : 'recent chat' }));
      item.addEventListener('click', () => { closePalette(); goToChat(s.id); });
      host.append(item);
    }
  };
  if (q) { addCommands(); addChats(); } else { addChats(); addCommands(); } // nothing typed: the latest chats first

  if (!host.children.length) {
    host.append(element('div', { className: 'picker-empty', textContent: 'Nothing matches.' }));
  }
  host.querySelector('.palette-item')?.classList.add('is-active');
}

// ---------------------------------------------------------------------------
// import

let importFile = null;

function openImport() {
  importFile = null;
  $('import-backdrop').hidden = false;
  $('import-error').textContent = '';
  $('import-text').disabled = false;
  $('import-text').placeholder = 'Paste JSON or Markdown here…';
  $('import-text').value = '';
  $('import-text').focus();
}

function closeImport() {
  $('import-backdrop').hidden = true;
}

async function runImport() {
  const content = importFile?.text ?? $('import-text').value;
  $('import-error').textContent = '';
  const run = $('import-run');
  const label = run.textContent;
  run.disabled = true;
  run.textContent = 'Importing…';
  try {
    const result = await sendJSON('/api/import', 'POST', { content, title: importFile?.name.replace(/\.(json|jsonl|md|txt)$/i, '') });
    closeImport();
    await loadSessions();
    goToChat(result.session.id);
  } catch (err) {
    $('import-error').textContent = err.message ?? 'That file could not be imported.';
  } finally {
    run.disabled = false;
    run.textContent = label;
  }
}

// ---------------------------------------------------------------------------
// boot

async function boot() {
  // ENGINES-OUT: one small dot on "Usage and data" while the programs or the sign-in of Claude Code or Codex are still on this PC (the group that deletes them is there)
  getJSON('/api/engines').then((r) => { const dot = $('usage-dot'); if (dot) dot.hidden = !r?.leftovers?.any; }).catch(() => {});
  $('free-space')?.addEventListener('click', () => { compactChat(); });
  $('main-chat')?.addEventListener('click', () => { if (state.session?.parentId) goToChat(state.session.parentId); });
  $('new-chat').addEventListener('click', () => { leaveForNewChat({ incognito: state.incognito }); $('app')?.classList.remove('sidebar-open'); }); // the phone drawer closes on a new chat as it does on choosing one
  $('send').addEventListener('click', send);
  $('stop').addEventListener('click', () => {
    state.stoppedAt = Date.now();
    waitLine.takeBack(); // Stop: what was waiting goes back to the box, not out
    state.streaming?.abort(); cancelQueued();
    if (state.openQuestion) { state.openQuestion.card.remove(); state.openQuestion = null; syncSendStop(false); } // Stop ends the reply and closes the question that was waiting
  });
  $('input').addEventListener('input', () => { if (state.streaming) syncSendStop(); }); // text typed as the answer turns Stop into Send, an empty box turns it back
  // CHAT-SWITCH: Back and Forward move between the chats this page opened in place. While a reply is coming in they act as they always did: the page is reloaded at the address.
  window.addEventListener('popstate', () => {
    if (state.streaming) { // Back has already changed the address: it is put back while the person is asked
      const wanted = location.href;
      history.pushState(null, '', state.sessionId ? `./index.html?s=${state.sessionId}` : './index.html');
      mayLeaveReply().then((go) => { if (go) location.assign(wanted); });
      return;
    }
    const id = new URLSearchParams(location.search).get('s');
    if (id) { openChatInPlace(id, { push: false }); return; }
    startNewChat();
    renderSidebar();
  });

  const input = $('input');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // A fully typed command runs on Enter; a half-typed one completes.
      const typed = input.value.trim();
      if (typed.startsWith('/') && COMMANDS.some((c) => c.name === typed)) {
        send();
        return;
      }
      if (!$('slash').hidden) { $('slash').querySelector('.slash-item')?.click(); return; }
      send();
    }
    if (e.key === 'Escape') $('slash').hidden = true;
  });
  input.addEventListener('input', renderSlashMenu);

  $('artifacts-toggle').addEventListener('click', (e) => { e.stopPropagation(); openSettings('artifacts'); }); // the sidebar row opens the Artifacts page, as drawn; the Workbench's own Artifacts tab keeps the side panel
  $('artifacts-close')?.addEventListener('click', () => openView(null));
  document.querySelectorAll('[data-view]').forEach((b) => {
    b.addEventListener('click', () => openView(b.dataset.view));
  });
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => openView(null));
  });
  bindModeSwitch();
  bindModeMenu();
  bindAccountMenu();
  bindSettingsWindow();
  initPaneLayout({
    // The browser tab opens its page in a new window; any other panel pops the chat out.
    onNewWindow: () => {
      const url = currentView() === 'browser' ? state.browser?.currentUrl() : '';
      if (url && /^https?:/.test(url)) window.open(url, '_blank', 'noopener');
      else $('popout')?.click();
    },
  });
  state.browser = initBrowserPane({
    getChatId: () => state.sessionId ?? null,
    getFolder: () => (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder ?? null,
    // "Run and open" for a detected dev server: the command goes to the built-in terminal.
    runInTerminal: async (command) => {
      if (!state.terminalId) await terminalStart();
      if (state.terminalId) await terminalWrite(state.terminalId, command + '\n');
    },
  });
  // The status text (Checking…, Back online. Sending…, X is slow. Trying Y…) also shows above the composer at phone width.
  const statusEl = $('status');
  if (statusEl && $('status-line')) {
    const mirror = () => { $('status-line').textContent = statusEl.textContent; };
    new MutationObserver(mirror).observe(statusEl, { childList: true, characterData: true, subtree: true });
    mirror();
  }
  state.workPanes = initWorkPanes({
    getSessionId: () => state.sessionId,
    getPendingFolder: () => state.pendingFolder?.folder ?? null,
    onChanged: () => refreshSession(),
    copy: async (text) => { flashStatus((await copyText(text)) ? 'Path copied' : 'Could not copy'); },
    rewindCtx,
    say,
    folderChoice: () => (devicePicks() && !((state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder) ? chooseFolder : null), // the Changes panel's button: the folder chip's own picker
    canCommit: () => !isDevicePage(), // the server refuses a device too; the button is not drawn for one
  });
  $('sidebar-toggle')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = $('app').classList.toggle('sidebar-open');
    $('sidebar-toggle').setAttribute('aria-expanded', String(open));
  });
  // design-pass2 (C): the close mark in the phone drawer
  $('sidebar-close')?.addEventListener('click', (e) => { e.stopPropagation(); $('app').classList.remove('sidebar-open'); $('sidebar-toggle')?.setAttribute('aria-expanded', 'false'); $('sidebar-toggle')?.focus(); });
  // a tap outside the slid-over sidebar closes it (the dim area is part of the page behind it)
  document.addEventListener('click', (e) => {
    if ($('app')?.classList.contains('sidebar-open') && !e.target.closest('.sidebar')) {
      $('app').classList.remove('sidebar-open');
      $('sidebar-toggle')?.setAttribute('aria-expanded', 'false');
    }
  });
  $('export').addEventListener('click', () => exportChooser());
  // TB5 / TB8: on a wide window Export and Open in its own window are items of the ⋯ Chat options menu (the two buttons stay, hidden, and are what the items press)
  $('chat-options')?.addEventListener('click', () => {
    if (document.getElementById('chat-options-menu')) { document.getElementById('chat-options-menu').remove(); $('chat-options').setAttribute('aria-expanded', 'false'); return; }
    openOptionsMenu({ anchor: $('chat-options'), label: 'Chat options', choose: (id) => $(id === 'export' ? 'export' : 'popout')?.click(),
      items: [{ id: 'export', label: say('chat.export') }, { id: 'popout', label: 'Open in its own window' }] });
  });
  $('popout').addEventListener('click', () => {
    // The chat gets its own window, with its own sidebar.
    const target = state.sessionId ? `./index.html?s=${state.sessionId}` : './index.html';
    window.open(target, '_blank', 'noopener');
  });
  // rail-toggle carries data-view="overview", so the loop above wires it.
  const chooseFiles = async () => {
    const desktop = window.bunnyDesktop;
    if (!desktop?.pickFiles) { $('file-input').click(); return; } // a browser: the page's own input
    try {
      const got = await desktop.pickFiles(state.sessionId);
      if (got?.ok === false) { $('error').textContent = got.message ?? 'Bunny could not open the file chooser.'; return; }
      if (got?.skipped?.length) $('error').textContent = `${got.skipped.join('. ')}.`;
      if (got?.files?.length) await addFiles(got.files.map((f) => new File([f.bytes], f.name, { type: f.mime })));
    } catch { $('error').textContent = "The file chooser didn't open; try again."; } // no click after an await (a browser may refuse it): say so
  };
  // F5: in Bunny's own window the "+" is a menu (files, find a file on this PC, take a screenshot); anywhere else it opens the file chooser as before
  let plus = null;
  const takeShot = async () => {
    try {
      const got = await window.bunnyDesktop.takeScreenshot();
      if (!got?.ok) { $('error').textContent = got?.message ?? say('plus.shotFailed'); return; }
      const t = new Date();
      const stamp = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')} ${String(t.getHours()).padStart(2, '0')}.${String(t.getMinutes()).padStart(2, '0')}`;
      state.pendingFiles.push({ name: `Screenshot ${stamp}.png`, mime: 'image/png', kind: 'image', data: got.data, size: Math.round(got.data.length * 0.75), shot: true });
      renderPendingFiles();
    } catch { $('error').textContent = say('plus.shotFailed'); }
  };
  $('attach').addEventListener('click', () => {
    const desktop = window.bunnyDesktop;
    if (!plusExtras(desktop, isDevicePage())) return chooseFiles();
    if (plus && document.getElementById('plus-menu')) { plus.close(); plus = null; return; }
    plus = openPlusMenu({ anchor: $('attach'), say, choose: (id) => {
      plus = null;
      if (id === 'files') chooseFiles();
      else if (id === 'shot') takeShot();
      else if (id === 'tools') openSettings('customize');
      else if (id === 'commands') { const box = $('input'); if (!box.value) { box.value = '/'; box.dispatchEvent(new Event('input', { bubbles: true })); } box.focus(); }
      else openFindFile({ desktop, say, getJSON, sendJSON, post: (path, body) => sendJSON(path, 'POST', body), where: pictureWhere,
        onFile: (f) => addFiles([new File([f.bytes], f.name, { type: f.mime })]) });
    } });
  });
  bindPushToTalk();
  voiceReady().catch(() => {}); // the mic says which provider would enable it, when none is connected
  window.addEventListener('focus', () => { voiceReady().catch(() => {}); }); // and is refreshed when Settings or Providers were used meanwhile
  document.addEventListener('visibilitychange', () => { if (!document.hidden) voiceReady().catch(() => {}); });
  bindUpdates();
  $('input').addEventListener('paste', (e) => {
    const pictures = pastedPictures({ text: e.clipboardData?.getData('text/plain'), items: e.clipboardData?.items ?? [] });
    if (!pictures.length) return; // text pastes as ever
    e.preventDefault();
    takeFiles(pictures, true);
  });
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  $('composer').addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  $('composer').addEventListener('drop', (e) => {
    if (!hasFiles(e)) return; // dragged text drops as ever
    e.preventDefault();
    takeFiles([...e.dataTransfer.files], false);
  });
  try { mountBunny(); } catch (err) { console.error('The bunny did not start', err); } // the chat works without her
  $('file-input').addEventListener('change', async (e) => {
    await addFiles(e.target.files);
    e.target.value = '';
  });

  // Code blocks: copy from anywhere inside a rendered reply.
  $('messages').addEventListener('click', async (e) => {
    const fold = e.target.closest('[data-fold]');
    if (fold) {
      const pre = fold.closest('pre');
      if (pre) setFolded(pre, !pre.classList.contains('is-folded'));
      return;
    }
    const keep = e.target.closest('[data-to-artifact]');
    if (keep) {
      if (state.incognito) { $('error').textContent = 'Incognito chats save nothing, artifacts included. Use Copy instead.'; return; }
      const pre = keep.closest('pre');
      const lang = pre?.querySelector('code')?.className.replace('language-', '') ?? '';
      const code = pre?.querySelector('code')?.textContent ?? '';
      try {
        const made = await sendJSON('/api/artifacts', 'POST', {
          sessionId: state.sessionId, title: /^(html|htm|svg)$/i.test(lang) ? 'Page from chat' : `${lang ? lang.toUpperCase() : 'Code'} from chat`,
          kind: inferKind(`\`\`\`${lang}\n${code}\n\`\`\``), content: `\`\`\`${lang}\n${code}\n\`\`\``,
        });
        await loadArtifacts();
        await showArtifact(made.id);
      } catch (err) { $('error').textContent = err.message; }
      return;
    }
    const target = e.target.closest('[data-copy]');
    if (!target) return;
    const pre = target.closest('pre');
    const code = pre?.querySelector('code')?.textContent ?? '';
    const ok = await copyText(code);
    flash(target, ok ? say('chat.copied') : 'Copy failed');
  });

  let searchTimer;
  $('search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    const value = e.target.value;
    searchTimer = setTimeout(async () => {
      state.query = value;
      await loadSessions();
    }, 150);
  });

  $('palette-open')?.addEventListener('click', () => { const row = document.querySelector('search'); if (!row) return; row.hidden = !row.hidden; $('palette-open').setAttribute('aria-expanded', String(!row.hidden)); if (!row.hidden) $('search')?.focus(); });
  $('archived-toggle').addEventListener('click', async (e) => {
    state.archivedView = !state.archivedView;
    e.currentTarget.setAttribute('aria-pressed', String(state.archivedView));
    e.currentTarget.textContent = state.archivedView ? 'Hide archived' : 'Archived';
    await loadSessions();
  });

  // Zoom: Ctrl++ / Ctrl+= in, Ctrl+- out, Ctrl+0 actual size, and the row in the account menu.
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); stepZoom(1); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); stepZoom(-1); }
    else if (e.key === '0') { e.preventDefault(); setZoom(1); }
  });
  $('zoom-in')?.addEventListener('click', (e) => { e.stopPropagation(); stepZoom(1); });
  $('zoom-out')?.addEventListener('click', (e) => { e.stopPropagation(); stepZoom(-1); });
  $('zoom-reset')?.addEventListener('click', (e) => { e.stopPropagation(); setZoom(1); });

  // Desktop app only: Ctrl+N a new chat, Ctrl+J the Workbench (Ctrl+B, the sidebar, is in pane-layout.js). Not while a dialog is open.
  document.addEventListener('keydown', (e) => {
    const action = desktopKeyAction(e);
    if (action !== 'new-chat' && action !== 'workbench') return;
    if (document.querySelector('.modal-backdrop:not([hidden]), .palette-backdrop:not([hidden])')) return;
    e.preventDefault();
    if (action === 'new-chat') leaveForNewChat(); else if (!uncover()) toggleSidePane(); else if (!state.sidePaneOpen) openView(state.activePane);
  });

  // What Esc is for is read before anything has closed: with a dialog, a menu or Search everything open it closes that, and the page waits for the next one.
  let escTaken = false;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    escTaken = [...document.querySelectorAll('.modal-backdrop:not(#settings-backdrop), .menu, .popover, .session-menu')].some((n) => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
    if (state.menuFor) { state.menuFor = null; renderSidebar(); } // a chat's "..." menu had no Esc of its own
  }, true);

  // The command palette: Ctrl+K, or Ctrl+/ on some keyboards.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if ($('palette-backdrop').hidden) openPalette(); else closePalette();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); openShortcuts(document); }
    if ((e.ctrlKey || e.metaKey) && e.key === ',') {
      e.preventDefault();
      if ($('settings-backdrop').hidden) openSettings('appearance'); else closeSettings(); // as the gear does
    }
    if (e.key === 'Escape' && !e.defaultPrevented && !escTaken && !$('settings-backdrop').hidden) closeSettings(); // not the Esc that closed a dialog or a menu on top
    if (e.key === 'Escape' && !$('palette-backdrop').hidden) closePalette();
    if (e.key === 'Escape' && !$('import-backdrop').hidden) closeImport();
  });
  $('palette-input').addEventListener('input', (e) => renderPalette(e.target.value));
  $('palette-input').addEventListener('keydown', paletteKey);
  $('palette-backdrop').addEventListener('click', (e) => {
    if (e.target === $('palette-backdrop')) closePalette();
  });

  $('import').addEventListener('click', openImport);
  $('import-cancel').addEventListener('click', closeImport);
  $('import-run').addEventListener('click', runImport);
  $('import-choose').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // A big file is kept aside, not poured into the text box (which freezes on megabytes of text).
    const text = await file.text();
    e.target.value = '';
    if (text.length > 200_000) {
      importFile = { name: file.name, text };
      $('import-text').value = '';
      $('import-text').placeholder = `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB) is ready. Press Import.`;
      $('import-text').disabled = true;
    } else {
      importFile = null;
      $('import-text').value = text;
    }
  });
  $('import-backdrop').addEventListener('click', (e) => {
    if (e.target === $('import-backdrop')) closeImport();
  });

  $('incognito').addEventListener('click', () => {
    leaveForNewChat({ incognito: true });
    $('error').textContent = '';
  });

  document.addEventListener('click', (e) => {
    if (state.menuFor && !e.target.closest('.session-row')) {
      state.menuFor = null;
      renderSidebar();
    }
  });

  // ---- side pane tabs ----
  $('side-pane')?.addEventListener('click', (e) => {
    const tab = e.target.closest('.side-pane-tab');
    if (!tab) return;
    document.querySelectorAll('.side-pane-tab').forEach((t) => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('.side-pane-panel').forEach((p) => p.setAttribute('hidden', ''));
    tab.classList.add('active');
    tab.setAttribute('aria-selected', 'true');
    const pane = tab.dataset.pane;
    state.activePane = pane;
    $(`pane-${pane}`)?.removeAttribute('hidden');
    syncPaneButtons();
    if (pane === 'terminal' && !state.terminalId) terminalStart();
    if (pane === 'terminal') terminalPoll();
  });

  // ---- terminal new ----
  $('terminal-new')?.addEventListener('click', () => terminalStart({ fresh: true }));

  // ---- terminal input ----
  const termInput = $('terminal-input');
  if (termInput) {
    termInput.addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const text = termInput.value;
        termInput.value = '';
        if (state.terminalId) await terminalWrite(state.terminalId, text + '\n');
        terminalPoll();
      }
    });
  }

  // ---- folder chip ----
  $('folder-chip')?.addEventListener('click', async () => {
    const folder = (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder;
    const open = document.getElementById('folder-menu');
    if (open) { open.remove(); $('folder-chip').setAttribute('aria-expanded', 'false'); return; }
    // earlier folders: Bunny's window on this PC only (a phone or a browser has no list); the server builds it from this PC's own chats and projects
    let recent = [];
    if (window.bunnyDesktop?.pickRecentFolder && !isDevicePage() && devicePicks()) { try { recent = (await getJSON('/api/folders/recent')).folders ?? []; } catch { recent = []; } }
    if (!folder && !recent.length) { chooseFolder(); return; }
    const settings = Boolean(state.sessionId && !state.incognito && state.session?.folder && ['code', 'delegate', 'cowork'].includes(state.session?.workMode));
    const branch = state.sessionId ? state.session?.branch : state.pendingFolder?.branch;
    const note = state.session?.worktree?.branch ? `${state.session.worktree.branch} · own copy` : (branch ? `Branch ${branch}` : '');
    openFolderMenu({ anchor: $('folder-chip'), folder: folder ?? '', note, recent, settings, say, choose: (what, ref) => (what === 'settings' ? openWorkingFolder() : what === 'none' ? clearFolder() : what === 'recent' ? chooseRecent(ref) : chooseFolder()) });
  });

  // ---- branch chip ----
  // The branch is read from the folder's git repository; clicking reads it again.
  $('branch-chip')?.addEventListener('click', async () => {
    const folder = (state.sessionId ? state.session?.folder : null) ?? state.pendingFolder?.folder;
    if (!folder) { chooseFolder(); return; }
    await refreshBranch();
  });

  // ---- permission mode ----
  $('permission-mode')?.addEventListener('change', async (e) => {
    if (!state.sessionId) { state.pendingMode = e.target.value; return; } // no session yet: kept until the first message
    await sessionSetting(state.sessionId, 'permissionMode', e.target.value);
  });

  // ---- effort level ----
  $('effort-level')?.addEventListener('change', async (e) => {
    if (!state.sessionId) { state.pendingEffort = e.target.value; return; }
    await sessionSetting(state.sessionId, 'effort', e.target.value);
  });

  try {
    state.providers = await getJSON('/api/providers');
    const settings = await getJSON('/api/settings');
    state.settings = settings;
    setZoom(Number(settings.uiZoom) || 1, { save: false }); // the zoom you left it at
    state.models = visibleModels(await getJSON('/api/models'));
    loadArtifacts().catch(() => {});
    bindAutoPickers();
    applyProfile(settings);
    applyCapabilities(settings);
    applyAppearance(settings);
    state.language = 'en'; // English only for now
    applyLanguage(state.language);

    // The saved choice counts only while its provider is still connected; a removed or
    // disconnected one falls back to the first model there is.
    const savedConnected = state.providers.some((p) => p.id === settings.providerId && p.status === 'connected');
    if (settings.providerId && settings.model && savedConnected) {
      const inList = state.models.find((m) => m.id === settings.model && m.providerId === settings.providerId);
      state.selected = inList
        ? { providerId: inList.providerId, providerName: inList.providerName, model: inList.id }
        : {
        providerId: settings.providerId,
        providerName: state.providers.find((p) => p.id === settings.providerId)?.name ?? settings.providerId,
        model: settings.model,
      };
    } else if (state.models.length) {
      const first = state.models[0];
      state.selected = { providerId: first.providerId, providerName: first.providerName, model: first.id };
    } else {
      // Nothing to pick yet: the one way forward is a button, not a line of small print.
      const empty = $('empty-text');
      empty.removeAttribute('data-i18n');
      const connected = state.providers.some((p) => p.status === 'connected');
      if (connected && hiddenModelCount()) {
        const n = hiddenModelCount();
        if ($('greeting')) $('greeting').hidden = true; // the hidden-models note replaces the "Type below to start." line
        const show = element('button', { type: 'button', className: 'primary empty-cta', textContent: 'Show all models' });
        show.addEventListener('click', () => { showAllModels().catch((err) => { $('error').textContent = err.message; }); });
        empty.replaceChildren(element('span', { className: 'empty-note', textContent: `${n} ${n === 1 ? 'model is' : 'models are'} hidden by your "Show models" setting.` }), show);
      } else if (connected) {
        empty.replaceChildren(element('span', { className: 'empty-note', textContent: 'Your connected providers offer no models right now.' }), openProvidersButton('Manage providers'));
      } else if (!settings.firstRunDone) {
        state.firstRun = true; // UX-AUDIT 9: the first-run card replaces the single button (paintFirstRun, once the page is drawn)
      } else {
        empty.replaceChildren(openProvidersButton(say('chat.addProvider')));
      }
    }
  } catch (err) {
    $('error').textContent = err.message;
  }

  renderPicker();
  await loadProjects();
  await loadSessions();
  await loadMcpServers();
  await loadAbilities();
  if (state.sessionId) { await openSession(state.sessionId); restoreUnsent(); }
  else { if (!state.streaming) paintMessages(); renderContext(null); } // a message sent while the page was starting keeps its live reply
  restoreDrafts();
  // not reloading: the chat list may have been read while Bunny was away, and the chat that holds the words has to be on it
  setBeforeReload((dropFiles) => { const reload = keepUnsentForReload(dropFiles); if (!reload) loadSessions().catch(() => {}); return reload; }, filesWaiting);
  if (!state.sessionId && new URLSearchParams(location.search).has('incognito')) startNewChat({ incognito: true }); // asked for while a reply was being written
  paintFirstRun();
  renderMode();
  renderRail();
  renderComposerHeader();
  // the composer takes the focus only if nobody has it: a menu, Search everything, a settings field or a rename the person opened while the page was still starting keeps it
  if (!document.activeElement || document.activeElement === document.body) input.focus();
  document.documentElement.dataset.started = '1'; // the page's start is through (specs wait for this, not for the focus)

  // W4-8 quick ask: the bar over any app asks this window to start a new chat with its message.
  watchRemote(); // the window, and Bunny in a browser on this PC; a device's page is refused /api/remote and shows nothing here (its own chip is in remote.js)
  if (window.bunnyDesktop?.quickAsk) {
    window.bunnyDesktop.quickAsk.onNewChat(() => { runQuickAsk().catch((err) => { $('error').textContent = err.message; }); });
    runQuickAsk().catch((err) => { $('error').textContent = err.message; });
  }

  bindPhoneBar(document);
  installFocusTrap(document); // UX-AUDIT 5: every dialog keeps focus inside and gives it back
  fitViewport(window); // a browser without dvh units: the app takes the visible height (v0.1.14)
  // The app can be installed as a desktop app, and opened in its own window.
  // Installing Bunny as a web app (a browser tab on this computer): a service worker at the root scope, only where the browser allows one (a secure context: 127.0.0.1 and
  // localhost; a device on the network over plain http gets none) and never inside Bunny's own window. It keeps static files only; see src/ui/bunny-sw.js.
  if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:' && !window.bunnyDesktop) {
    navigator.serviceWorker.getRegistrations().then((list) => { for (const r of list) if (/\/src\/ui\/$/.test(r.scope)) r.unregister(); }).catch(() => {}); // the old worker (it kept index.html) goes
    watchInstall(window); // the browser's install offer comes to this top page; Settings reads it from here
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((registration) => {
      watchUpdates(registration, (apply) => showUpdateBar(document, apply)); // a new version waits: "Update ready · Reload"
    }).catch(() => {
      // An app that cannot cache itself still works.
    });
  }
}

boot().catch((err) => {
  console.error(err);
  const box = document.getElementById('error');
  if (box) box.textContent = err.message ?? 'The app could not start.';
});
