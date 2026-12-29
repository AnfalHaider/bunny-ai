/**
 * LOCAL-MODELS, the real service (the fake one is localModels.js): Bunny downloads the pinned llama.cpp program and the curated models, and runs them itself.
 * Everything that touches the world is passed in (`fetchImpl`, `launch`, `trial`, `pc`), so the tests use stand-ins and nothing here reaches the network on its own.
 *
 * Rules kept here: a start only after the manifest re-check (localRuntimeInstall), only from the window or the person's typed Quick ask question or a model already running (LM-13, LM-14, LM-18),
 * the list shown is what is on disk (LM-3), the program is never set up from an allow list that is not complete (SP-2).
 */
import { freemem, totalmem } from 'node:os';
import { lstat, mkdir, readFile, realpath, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { GB, COMMIT_WORDS, NO_CARD_WORDS, TOOLS_MIN_CTX, chooseContext, FIRST_FOLDER_CHAT_TOKENS } from './localFit.js';
import { createLocalLog } from './localLog.js';
import { downloadWarning } from './localWarning.js';
import { readFreeCommit } from './localHardware.js';
import { checkKeyOf, chatOnlyNote, foundKey, foundEntry, foundWarning, foundFit, shapeResult, orderResults, isFoundId } from './localFound.js';
import { LOCAL_ARCHITECTURES } from './localArchitectures.js';
import { fetchHop } from './download.js';
import { downloadModel, modelDir, MODEL_HOSTS, DownloadError } from './localDownload.js';
import { createFolderRules, FolderError } from './localFolderRules.js';
import { createPlaces, PlaceError } from './localPlaces.js';
import { createStore, entryDir } from './localStore.js';
import { GgufError, readGguf } from './ggufHeader.js';
import { checkRuntimePins, downloadRuntimeZip, installFromZip, loadRuntimePins, verifyRuntime, RuntimeError } from './localRuntimeInstall.js';
import { createLocalRuntime, helperLaunch, RuntimeStartError, SSD_AVAILABLE } from './localRuntime.js';
import { createTrial, detectGpu, smallestCard } from './localHardware.js';
import { killTree } from './process.js';
import { createRunnerHelper } from './localRunnerHelper.js';
import { loadLocalList } from '../providers/localList.js';
import { LocalError, PROGRAM, IDLE_CHOICES, QUICK_ASK_STARTING } from './localModels.js';

const PROVIDER_ID = 'bunny-local';
/** Vendors whose graphics cards the Vulkan build was proven on (the B3 run: an NVIDIA card). Others get the CPU build until someone runs it there. */
export const VULKAN_PROVEN = ['nvidia']; // the one card actually run (2026-11-26); Intel stays on the CPU build until an Intel run is recorded
/** Security B3: the Vulkan build without ggml-rpc.dll was run on one PC (Low helper, LM-2 argv, one chat, the Vulkan device); with this false every PC gets the CPU build. */
export const VULKAN_RECORDED = true; // run 2026-11-26: docs/spikes/local-models/vulkan-run-2026-11-26.md
export { smallestCard }; // the smallest separate graphics card of a --list-devices answer; an integrated chip is never counted (section 14)
export const chooseBackend = ({ vendor = null, useGpu = true, vulkanRecorded = VULKAN_RECORDED } = {}) => (vulkanRecorded && useGpu && VULKAN_PROVEN.includes(String(vendor ?? '').toLowerCase()) ? 'vulkan' : 'cpu');

export function createRealLocalModels({
  dataDir, list = loadLocalList(), pins = loadRuntimePins(), fetchImpl = fetchHop, launch = null, helper = null, runtime = null,
  rules = null, places = null, store = null, installDirs = [], home = homedir(), isProtected = () => false, projectFolders = () => [], trial = null, gpuInfo = detectGpu, gpuVendor = null, vulkanRecorded = VULKAN_RECORDED, pc = null, freeSpace = null, search = null, toolCheck = null, readCommit = readFreeCommit, readMemory = null, autoCheckDelayMs = 3000, allowIncompletePins = false, clock = Date.now,
} = {}) {
  const file = join(dataDir, 'local-models.json');
  const pin = pins['llama-server'];
  const hubHosts = MODEL_HOSTS;
  let state = { installed: false, backend: 'cpu', useGpu: true, idleMinutes: 10, keepResponsive: true, ssdStreaming: false };
  let loaded = false;
  let setup = null; // { step, ctl }
  let lastError = null;
  let lastRemoval = null;
  const downloads = new Map(); // id -> { ctl, done, startedAt, error, paused }
  const launcher = launch ?? helperLaunch(helper ?? createRunnerHelper({ dataDir }));
  const log = createLocalLog({ dataDir });
  const runner = runtime ?? createLocalRuntime({ dataDir, launch: launcher, onEvent: (ev) => log.add(ev) });
  /** `--version` must end with 0 (and on Vulkan `--list-devices` gives the card's memory): the same Low, job-bound launch as a model run. */
  const tryProgram = trial ?? createTrial({ launch: launcher, dataDir, kill: killTree });
  let freeVramAt = 0; let freeVramNow = null;

  const noCardModels = new Set(); // models that did not fit beside the graphics card: started in memory only for the rest of this session
  const foundSeen = new Map(); // key -> the last listing's result, for this session only
  const foundEntries = new Map(); // id -> entry made from a result: what a download of a found file is made from
  // a listed model with no recorded tool result of ours gets tools only by a pass of the check on this PC (kept in the state, never in the list)
  const withChecked = (e) => (e && e.tools !== true && listPassed(e) ? { ...e, tools: true, checkedHere: true } : e);
  const entry = (id) => withChecked(list.find((m) => m.id === id)) ?? foundEntries.get(id) ?? null;
  const need = (id) => { const e = entry(id); if (!e) throw new LocalError('local.unknownModel', "That model is not on Bunny's list.", 404); return e; };
  const runtimeDir = () => join(dataDir, 'runtimes', 'llama.cpp', `${pin.tag}-${state.backend}`);
  const defaultRoot = join(dataDir, 'models');
  const freeOf = freeSpace ?? (async (path) => { const sf = await statfs(path); return Number(sf.bavail) * Number(sf.bsize); });
  let rootNow = defaultRoot; // where a download would go right now (null: the chosen folder is not available)
  const modelFile = (e) => (rootNow ? join(entryDir(rootNow, e), e.file) : null);
  // Windows' free commit, asked at most every 2 s (a question to the system costs a moment); null when it cannot be read
  let commitAt = 0; let commitNow = null;
  const freeCommitNow = async () => { if (clock() - commitAt > 2000) { commitAt = clock(); commitNow = await readCommit().catch(() => null); } return commitNow; };
  const hardware = pc ?? (async () => {
    // B2: the free space is that of the drive downloads go to (the chosen folder), not the data drive; unreadable is null, and a download is then refused
    let freeDisk = null; try { freeDisk = await freeOf(rootNow ?? defaultRoot); } catch { /* unknown */ }
    const card = state.gpu ?? null;
    const useCard = Boolean(state.installed && state.backend === 'vulkan' && card?.vram > 0);
    // the free graphics memory is asked of the program at most every 30 s, and not while a model runs (the number would only be the model's own)
    if (useCard && typeof tryProgram.devices === 'function' && !runner.running() && clock() - freeVramAt > 30_000) {
      freeVramAt = clock();
      const d = smallestCard(await tryProgram.devices(join(runtimeDir(), pin.entry)).catch(() => []));
      if (d?.freeBytes != null) freeVramNow = d.freeBytes;
    }
    const freeCommit = await freeCommitNow();
    const mem = readMemory ? readMemory() : { totalRam: totalmem(), freeRam: freemem() };
    return { totalRam: mem.totalRam, freeRam: mem.freeRam, freeCommit, vram: useCard ? card.vram : null, freeVram: useCard ? (freeVramNow ?? card.vram) : null, gpu: useCard, freeDisk, gpuName: card?.name ?? null };
  });

  const rulesImpl = rules ?? createFolderRules({ dataDir, installDirs, home, isProtected, projectFolders });
  const curatedTemplates = () => new Map(list.filter((e) => e.template?.sha256).map((e) => [e.template.sha256, e.name]));
  const placesImpl = places ?? createPlaces({ dataDir, rules: rulesImpl, home, curatedTemplates, memory: async () => { const h = await hardware(); return { freeRam: h.freeRam, freeVram: h.freeVram, gpu: Boolean(h.gpu && state.useGpu) }; } });
  const storeImpl = store ?? createStore({ dataDir, places: placesImpl, rules: rulesImpl, freeBytes: async (dir) => { try { const sf = await statfs(dir); return Number(sf.bavail) * Number(sf.bsize); } catch { return 0; } } });
  async function refreshRoot() { try { rootNow = await storeImpl.root(); return true; } catch { rootNow = null; return false; } }
  let moving = null; // { ctl, done, total, result|error }
  const busy = () => moving !== null || [...downloads.values()].some((d) => !d.paused && !d.error) || setup !== null;

  async function load() {
    if (loaded) return;
    loaded = true;
    try { state = { ...state, ...JSON.parse(await readFile(file, 'utf8')) }; } catch { /* the first run has no file */ }
    state.ssdStreaming = SSD_AVAILABLE && state.ssdStreaming === true; // an older or hand-edited "true" reads as off, and is saved as off
    state.keepResponsive = state.keepResponsive !== false;
    for (const c of Object.values(state.listChecks ?? {})) if (c?.state === 'running') { c.state = 'unfinished'; c.note = 'The check was interrupted. It carries on next time.'; } // a check does not survive a restart
    runner.setIdleMinutes(state.idleMinutes);
    await runner.sweepKeys(); // a crash may have left a key file: it is useless, and goes
  }
  const save = () => writeFile(file, JSON.stringify(state), 'utf8');

  /** Is the model on disk and what the manifest says? (LM-3: the list is what is on disk.) */
  async function onDisk(e) {
    await placesImpl.load();
    let rec = placesImpl.state().downloads[e.id];
    if (!rec) { // a download made before records existed: its manifest in the default folder, adopted once
      try {
        const legacy = join(entryDir(defaultRoot, e), e.file);
        const m = JSON.parse(await readFile(legacy + '.manifest.json', 'utf8'));
        if (m.sha256 === e.sha256 && (await stat(legacy)).size === e.size) rec = await storeImpl.record(e.id, await realpath(legacy), e.sha256);
      } catch { /* none */ }
    }
    if (!rec) return null;
    try { const st2 = await stat(rec.real); return st2.isFile() && st2.size === e.size ? { sha256: rec.sha256, real: rec.real } : { missing: true, sha256: rec.sha256 }; } catch { return { missing: true, sha256: rec.sha256 }; }
  }

  async function view(e0, hw, program) {
    const dl = downloads.get(e0.id);
    const found = await onDisk(e0);
    const e = withChecked(listedBase(e0.id) ?? e0); // read after the waiting above, so the row and its check are of the same moment
    const manifest = found && !found.missing ? found : null;
    const notFound = Boolean(found?.missing);
    const fit = chooseContext(e, { freeRam: hw.freeRam, freeVram: hw.freeVram ?? null, freeCommit: hw.freeCommit ?? null, gpu: Boolean(hw.gpu && state.useGpu) });
    const done = dl ? dl.done : manifest ? e.size : 0;
    const part = !dl && !manifest && modelFile(e) ? await stat(`${modelFile(e)}.part`).then((s) => s.size, () => 0) : 0;
    const status = manifest ? 'ready' : dl ? (dl.paused ? 'paused' : 'downloading') : part > 0 ? 'paused' : 'none';
    const avail = hw.freeRam + (hw.gpu && state.useGpu ? (hw.freeVram ?? 0) : 0);
    return {
      check: listedBase(e.id)?.tools !== true && state.listChecks?.[e.id] ? { state: state.listChecks[e.id].state, done: state.listChecks[e.id].done, total: state.listChecks[e.id].total, note: state.listChecks[e.id].note ?? null } : null, needsCheck: listedBase(e.id)?.tools !== true, checkedHere: e.checkedHere === true,
      id: e.id, name: e.name, publisher: e.publisher, licence: e.licence, size: e.size, uncensored: e.uncensored === true, madeFrom: e.baseModel ? { name: e.baseModel.name, maker: e.baseModel.maker } : null, warning: downloadWarning(e),
      // Windows' free commit changes from minute to minute: when only it is short the model can still be downloaded, and the card says why it would not start now
      fit: fit.fit.reason === 'commit' ? 'tight' : fit.fit.result, fitText: fit.fit.text, canDownload: (fit.fit.canDownload || fit.fit.reason === 'commit') && Boolean(program), ctx: fit.ctx, tools: fit.tools, toolsNote: fit.toolsNote,
      notFound, state: status, done: status === 'paused' && !dl ? part : done, error: dl?.error ?? null, changedOnHub: false,
      needFreeDisk: e.size + 2 * GB, needBytes: fit.fit.result === 'too-big' ? Math.max(fit.fit.need, avail + 0.1 * GB) : fit.fit.need, availBytes: avail,
      speedBps: dl && !dl.paused && clock() > dl.startedAt + 1500 ? Math.round((dl.done - dl.from) / ((clock() - dl.startedAt) / 1000)) : null,
      fingerprint: manifest ? manifest.sha256.slice(0, 12) : null,
    };
  }

  async function alerts() {
    if (!state.installed) return [];
    const v = await verifyRuntime(runtimeDir());
    if (v.ok) return [];
    return v.missing
      ? [{ kind: 'missing', title: "Bunny local isn't set up on this PC", body: "The program that runs models isn't installed (it may have been removed).", action: 'Set up Bunny local' }]
      : [{ kind: 'changed', title: "Bunny local's program changed on disk", body: "Bunny won't start it, in case something else altered it. Set it up again to get a fresh, checked copy. Your downloaded models are kept.", action: 'Set up again' }];
  }

  async function status(tries = 0) {
    await load();
    await restoreFound();
    const snap = state; // set-up, Remove and a reload replace `state`; a read that straddles one is made again (at most 3 reads), so the PC line and `installed` come from the same moment
    const hw = await hardware();
    const running = runner.running();
    const program = checkRuntimePins(pins, { forShip: true }).length === 0 || allowIncompletePins;
    const models = await Promise.all(list.map((e) => view(withChecked(e), hw, program)));
    const out = {
      fake: false,
      program: { ...PROGRAM, sizeMB: Math.round(pin.files[chooseBackend({ vendor: null })].size / 1e6), licence: pin.licence, signed: pin.signed === true, tag: pin.tag, available: program },
      installed: state.installed, setup: setup ? { step: setup.step } : null,
      runtime: state.installed ? { backend: state.backend, useGpu: state.useGpu, keepResponsive: state.keepResponsive !== false, ssd: { on: false, available: SSD_AVAILABLE }, idleMinutes: state.idleMinutes, idleChoices: IDLE_CHOICES } : null,
      running: running ? { note: noCardModels.has(running.modelId) ? NO_CARD_WORDS : null, id: running.modelId, name: entry(running.modelId)?.name, usedBytes: Math.round((entry(running.modelId)?.size ?? 0) * 1.25), lastUsed: running.lastUsed } : null,
      pc: { totalRam: hw.totalRam, freeRam: hw.freeRam, vram: hw.vram, freeVram: hw.freeVram, freeDisk: hw.freeDisk ?? null, gpuName: hw.gpuName },
      models,
      found: [...downloads].filter(([id]) => isFoundId(id)).map(([id, d]) => ({ id, name: entry(id)?.name ?? '', size: entry(id)?.size ?? 0, state: d.error ? 'error' : d.paused ? 'paused' : 'downloading', done: d.done, error: d.error })),
      usedBytes: models.reduce((n, m) => n + (m.state === 'ready' ? m.size : 0), 0),
      error: lastError, alerts: await alerts(), raised: [], removal: lastRemoval ? { removed: lastRemoval.removed, left: lastRemoval.left.length, missing: lastRemoval.missing.length } : null,
    };
    return snap === state || tries >= 2 ? out : status(tries + 1);
  }

  async function setUp() {
    await load();
    if (state.installed && !(await alerts()).length) return status();
    if (setup) return status();
    const problems = checkRuntimePins(pins, { forShip: true });
    if (problems.length && !allowIncompletePins) throw new LocalError('local.notAvailable', 'Bunny local is not available in this version yet.', 501);
    lastError = null;
    const ctl = new AbortController();
    setup = { step: 1, ctl };
    (async () => {
      try {
        const found = gpuVendor ? { vendor: await gpuVendor(), name: null } : (await gpuInfo().catch(() => null));
        const backend = chooseBackend({ vendor: found?.vendor ?? null, useGpu: state.useGpu, vulkanRecorded });
        const zip = join(dataDir, 'runtimes', 'llama.cpp', '.download', pin.files[backend].name);
        await downloadRuntimeZip({ pins, backend, dest: zip, fetchImpl, signal: ctl.signal });
        setup.step = 2; // the fingerprint was checked while it streamed
        setup.step = 3;
        const dir = join(dataDir, 'runtimes', 'llama.cpp', `${pin.tag}-${backend}`);
        await installFromZip({ zip, dir, pins, backend });
        await rm(zip, { force: true });
        setup.step = 4;
        const t = await tryProgram(join(dir, pin.entry), backend);
        if (!(t === true || t?.ok)) throw new RuntimeError('runtime.trial', "The program didn't start on this PC.");
        const vram = smallestCard(t?.devices ?? [])?.totalBytes ?? 0; // the smallest card: the program may spread a model over every card, and the smallest is the one that runs out first
        state = { ...state, installed: true, backend, gpu: found?.name ? { vendor: found.vendor, name: found.name, vram: vram || null } : null }; await save();
        freeVramAt = 0; freeVramNow = null;
      } catch (err) {
        lastError = ctl.signal.aborted ? null : (err.message ?? 'The set-up did not finish.');
        await rm(join(dataDir, 'runtimes', 'llama.cpp', '.download'), { recursive: true, force: true }).catch(() => {});
      } finally { setup = null; }
    })();
    return status();
  }
  async function cancelSetup() { setup?.ctl.abort(); setup = null; return status(); }

  async function download(id, { useDefault = false, confirmed = false } = {}) {
    await load();
    const e = need(id);
    if (!state.installed) throw new LocalError('local.notSetUp', 'Set up Bunny local first.');
    if (moving) throw new LocalError('place.busy', 'Wait for the move to finish or cancel it.', 409);
    if (!(await refreshRoot())) throw new LocalError('place.unavailable', "The download folder isn't available. Plug in the drive or choose another folder.", 409);
    // SP-7: a file that was not made by the model's maker is warned about once, when Download is pressed; the answer is the person's own Download on the card (Resume asks nothing)
    if ((downloadWarning(e) || isFoundId(id)) && confirmed !== true) throw new LocalError('local.confirm', 'Read the warning, then press Download.', 409);
    // B2: with no folder chosen, a download never goes to Bunny's own folder (drive C:) unless the person said so
    if (!storeImpl.custom() && useDefault !== true) throw new LocalError('place.chooseFolder', "Choose where to save this model. Bunny's own folder is on drive C:.", 409);
    const hw = await hardware();
    const canDownload = isFoundId(id) ? foundFit(foundSeen.get(id.slice(6)) ?? e, hw, { useGpu: state.useGpu }).canDownload : (await view(e, hw, true)).canDownload;
    if (!canDownload) throw new LocalError('local.tooBig', 'Too big for this PC.');
    if (downloads.has(id) && !downloads.get(id).paused) return status();
    const ctl = new AbortController();
    const from = await stat(`${modelFile(e)}.part`).then((s) => s.size, () => 0);
    const dl = { ctl, done: from, from, startedAt: clock(), error: null, paused: false };
    downloads.set(id, dl);
    if (isFoundId(id)) await placesImpl.setPartial(id, e);
    downloadModel({
      dataDir, root: rootNow, writeManifest: false, entry: e, fetchImpl, hosts: hubHosts, signal: ctl.signal,
      freeBytes: async () => { try { return await freeOf(rootNow); } catch { throw new DownloadError('local.noSpace', "Bunny can't tell how much space is free on this drive, so it won't start the download."); } },
      onProgress: (p) => { dl.done = p.done; },
    }).then(async (r) => { if (isFoundId(id)) await finishFound(id, e, r.path); else await storeImpl.record(id, await realpath(r.path), e.sha256); downloads.delete(id); if (isFoundId(id)) await placesImpl.setPartial(id, null); else if (e.tools !== true) queueAutoCheck(id); }).catch(async (err) => {
      if (isFoundId(id) && ['local.hash', 'local.tooBig', 'place.refused', 'local.gated', 'local.notGguf'].includes(err.code)) await placesImpl.setPartial(id, null).catch(() => {}); // the file is gone: nothing to carry on
      if (dl.paused && err.code === 'local.cancelled') return; // Pause keeps the .part file
      dl.error = err instanceof DownloadError || err instanceof PlaceError ? err.message : (err.message ?? 'The download failed.');
      if (err.code === 'local.cancelled') downloads.delete(id);
    });
    return status();
  }
  /**
   * A found file has arrived and matched its pins. Before it is ever opened by the model program its header is read, capped, in full: magic, an architecture on the runtime's own list,
   * sizes and offsets inside the file, known tensor types. A file that is refused is deleted. Then it is kept as a file of the person's own, with its pins (not as a list entry).
   */
  async function finishFound(id, e, path) {
    const real = await realpath(path);
    let facts;
    try {
      facts = await readGguf(real, { mode: 'full', name: e.file });
      if (!LOCAL_ARCHITECTURES.has(facts.architecture)) throw new GgufError('architecture', "Bunny's program can't run this kind of model.");
    } catch (err) {
      await rm(real, { force: true }); await rm(`${real}.part.json`, { force: true });
      throw new PlaceError('place.refused', `${err.message ?? 'This file was refused.'} The file was deleted.`, 422);
    }
    const seen = foundSeen.get(id.slice(6));
    const made = await placesImpl.addFound({ real, name: e.name, facts, found: { repo: e.repo, revision: e.revision, sha256: e.sha256, uploader: e.publisher, original: seen?.baseModel ?? null, licence: e.licence ?? null } });
    await refreshReady();
    if (made?.id) queueAutoCheck(made.id); // its checks have passed: the tool check starts by itself when nothing local is answering
  }
  // ---- search (spec section 16): window only; the searching itself is localSearch.js, given in as `search`
  const searchNote = (err) => (err?.code === 'search.offline' ? 'offline' : err?.code === 'search.busy' ? 'busy' : null);
  function remember(results) { for (const r of results) { foundSeen.set(foundKey(r), r); foundEntries.set(`found-${foundKey(r)}`, foundEntry(r)); } }
  async function shape(results) {
    const hw = await hardware();
    return orderResults(results.map((r) => ({ ...shapeResult(r, hw, { useGpu: state.useGpu }), warningNeeded: true, warning: foundWarning(r) })));
  }
  async function searchModels(text, { signal } = {}) {
    await load();
    if (!search) throw new LocalError('local.notAvailable', 'Searching is not part of this version.', 404);
    let found;
    try { found = await search.search(text, { signal }); } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      const note = searchNote(err);
      if (note) return { results: [], note };
      throw new LocalError(err?.code ?? 'search.bad', err?.message ?? 'The search did not work.', 502);
    }
    remember(found);
    const results = await shape(found);
    return { results, note: results.length && results.every((r) => r.tooBig) ? 'nothing-fits' : null };
  }
  async function otherSizes(key, { signal } = {}) {
    await load();
    const seen = foundSeen.get(String(key));
    if (!search || !seen) throw new LocalError('local.unknownModel', 'That result is out of date. Search again.', 404);
    let files;
    try { files = await search.files(seen.repo, { signal }); } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      const note = searchNote(err);
      if (note) return { results: [], note };
      throw new LocalError(err?.code ?? 'search.bad', err?.message ?? 'The listing did not work.', 502);
    }
    remember(files);
    return { results: await shape(files), note: null };
  }
  /** Download a found file: the same downloader, pins from the listing, the warning first, the folder asked. Returns the status like download(). */
  async function downloadFound(key, opts = {}) {
    await load();
    const seen = foundSeen.get(String(key));
    if (!seen) throw new LocalError('local.unknownModel', 'That result is out of date. Search again.', 404);
    return download(`found-${foundKey(seen)}`, opts);
  }
  // ---- the tool check at first use (spec section 16): runs in the model program, in the background, in a folder Bunny makes and deletes; the tools and the cases are localToolCheck.js
  const checks = new Map(); // own id -> { ctl }
  const CAP_MS = 5 * 60_000;
  // ---- the tool check works on two kinds of file: one found by searching (its record lives in the person's own places) and a listed model with no recorded result of ours
  // (its result is the person's own, kept in the service's state keyed by file, template, runtime and check version; the list itself is never changed)
  const listKeyOf = (e) => checkKeyOf({ sha256: e.sha256, templates: { default: e.template?.sha256 ?? '' } }, pin.tag);
  const listedBase = (id) => list.find((m) => m.id === id) ?? null;
  const listPassed = (e) => { const c = state.listChecks?.[e.id]; return c?.state === 'passed' && c.key === listKeyOf(e); };
  /** What a check works on: its record, name, size, key, how to save the result and how to start the model. Null = nothing to check. */
  async function checkTarget(id) {
    const e = listedBase(id);
    if (e) {
      const found = await onDisk(e);
      return {
        kind: 'listed', id, name: e.name, size: e.size, kv: e.kvBytesPerToken, nativeCtx: e.nativeCtx ?? 8192, ensureId: id, keyOf: listKeyOf(e), chatOnly: null,
        ready: Boolean(found && !found.missing), recordable: e.tools !== true, check: state.listChecks?.[id] ?? null,
        setCheck: async (check) => { state.listChecks = { ...(state.listChecks ?? {}), [id]: check }; await save(); },
      };
    }
    const rec = await placesImpl.ownRecord(id);
    if (!rec) return null;
    return {
      kind: 'found', id, name: rec.name, size: rec.size, kv: rec.kvBytesPerToken, nativeCtx: rec.contextLength ?? 8192, ensureId: 'own:' + id, keyOf: rec.found ? checkKeyOf(rec, pin.tag) : null,
      chatOnly: rec.chatOnly ?? null, ready: Boolean(rec.found), recordable: Boolean(rec.found), check: rec.check ?? null,
      setCheck: (check, o) => placesImpl.setCheck(id, check, o),
    };
  }
  // the most one person's press can set going by itself: 6 sittings or 30 minutes of checking, whichever comes first (kept in the record, so a restart does not reset it)
  const SLOW_FIRST_ANSWER_S = 300;
  const MAX_SITTINGS = 6; const MAX_CHECK_MS = 30 * 60_000;
  const overBudget = (c) => (c?.budget?.sittings ?? 0) >= MAX_SITTINGS || (c?.budget?.ms ?? 0) >= MAX_CHECK_MS;
  // The first request of the check is judged: if the model's own reading speed says the first answer of a folder chat would take more than 5 minutes, the check stops there and tools stay off
  // (the chat still works). `FIRST_FOLDER_CHAT_TOKENS` is what a chat in a folder sends first (the instructions, the tool definitions and the question), measured, in tokens.
  const slowWords = (minutes) => `Too slow on this PC to use tools: the first answer would take about ${minutes} minutes. Chat still works.`;
  const STOPPED_WORDS = 'The check took too long on this PC and stopped. Press Check tools to try again.';
  async function startToolCheck(id, { makeTools = toolCheck?.makeTools, runToolCheck = toolCheck?.runToolCheck, tmpRoot = join(dataDir, 'tmp-check'), signal = null, auto = false } = {}) {
    await load();
    if (typeof makeTools !== 'function' || typeof runToolCheck !== 'function') throw new LocalError('local.notAvailable', 'The tool check is not part of this version.', 404);
    if (closing) throw new LocalError('local.bad', 'Bunny is closing.', 409);
    await staleChecks();
    const tg = await checkTarget(id);
    if (!tg) throw new LocalError('place.unknownEntry', 'That model is not in the list.', 404);
    if (!tg.recordable) throw new LocalError('local.bad', 'Only a model that has no recorded tool result is checked here.', 409);
    if (!tg.ready) throw new LocalError('local.bad', 'Download the model first.', 409);
    if (tg.chatOnly) throw new LocalError('place.chatOnly', tg.chatOnly, 409);
    if (checks.size) throw new LocalError('local.busy', 'A check is already running. Wait for it, or cancel it.', 409);
    // the saved result is keyed by everything that could change it; any other key means run again
    const keyOf = tg.keyOf;
    if (tg.check && tg.check.key === keyOf && (tg.check.state === 'passed' || tg.check.state === 'chat-only')) return { started: false, state: tg.check.state };
    if (auto && (overBudget(tg.check) || tg.check?.stopped || tg.check?.tooSlow)) return { started: false, state: 'stopped' };
    // a press by the person gives a new count; a start by itself carries the count on
    const budget = auto ? { sittings: tg.check?.budget?.sittings ?? 0, ms: tg.check?.budget?.ms ?? 0 } : { sittings: 0, ms: 0 };
    const ctl = new AbortController();
    const mine = { ctl, preempted: false, userCancelled: false, requeue: false, tooSlow: 0 };
    let judged = false;
    const onTimings = (t) => { // the runner's own figures from one answer; an answer without them (or with a short prompt) is not judged, the next one is
      if (judged || !t || typeof t !== 'object') return;
      const n = Number(t.prompt_n); const speed = Number(t.prompt_per_second);
      if (!(n >= 500) || !(speed > 0) || !Number.isFinite(speed)) return;
      judged = true;
      const seconds = FIRST_FOLDER_CHAT_TOKENS / speed;
      if (seconds > SLOW_FIRST_ANSWER_S) { mine.tooSlow = Math.max(1, Math.round(seconds / 60)); ctl.abort(); }
    };
    checks.set(id, mine);
    const endCall = runner.begin(); // the idle stop waits while the check runs
    const stopOnOuter = () => ctl.abort();
    signal?.addEventListener('abort', stopOnOuter, { once: true });
    try { await mkdir(tmpRoot, { recursive: true }); } catch (err) { endCall(); checks.delete(id); signal?.removeEventListener('abort', stopOnOuter); throw err; } // nothing stays held when the folder cannot be made
    const keep = tg.check?.key === keyOf ? tg.check.resume ?? null : null;
    (async () => {
      let out = null; const began = clock();
      try {
        await tg.setCheck({ state: 'running', done: keep?.results?.length ?? 0, total: 31, key: keyOf, resume: keep, budget });
        await ensure(tg.ensureId, { who: 'window', forCheck: true });
        if (ctl.signal.aborted) throw new LocalError('local.cancelled', 'The check was cancelled.', 409);
        const ep = runner.endpoint();
        if (!ep) throw new LocalError('local.notRunning', 'The model did not start.', 409);
        out = await runToolCheck({
          endpoint: { url: ep.baseUrl, key: ep.apiKey }, makeTools, tmpRoot, state: keep, signal: ctl.signal, capMs: CAP_MS, onTimings,
          onProgress: (p) => { const done = typeof p === 'number' ? p : p?.done; if (Number.isFinite(done)) void tg.setCheck({ state: 'running', done, total: 31, key: keyOf, resume: keep, budget }); },
        });
        checks.delete(id); // the slot is free before the result can be seen
        const spent = Math.max(0, clock() - began);
        if (out.passed) await tg.setCheck({ state: 'passed', done: out.done, total: out.total, key: keyOf }, { toolsOn: true });
        else if (out.finished) await tg.setCheck({ state: 'chat-only', done: out.done, total: out.total, key: keyOf, note: chatOnlyNote(out.failures) }, { toolsOn: false });
        else {
          // not finished: the person stopped it, a chat came first, or this sitting reached its time limit (a slow model needs more than one sitting)
          const cap = !ctl.signal.aborted;
          const counted = cap ? { sittings: budget.sittings + 1, ms: budget.ms + spent } : budget; // a pause for a chat or a cancel is not a sitting
          const progress = out.done > (keep?.results?.length ?? 0);
          const stopped = cap && overBudget({ budget: counted });
          // at the pace of this sitting the check could not be done in the sittings that are left: it stops now, with its own words
          const slow = cap && !stopped && progress && (out.total - out.done) > (MAX_SITTINGS - counted.sittings) * (out.done - (keep?.results?.length ?? 0));
          mine.requeue = cap && progress && !mine.userCancelled && !stopped && !slow && !mine.tooSlow;
          await tg.setCheck({ state: 'unfinished', done: out.done, total: out.total, key: keyOf, resume: out.state, budget: counted, ...(mine.userCancelled ? { userCancelled: true } : {}), ...(stopped || slow ? { stopped: true } : {}), ...(mine.tooSlow ? { tooSlow: true } : {}),
            note: mine.userCancelled ? 'The check was cancelled.' : mine.tooSlow ? slowWords(mine.tooSlow) : mine.preempted ? 'Paused for your chat. It carries on afterwards.' : stopped ? STOPPED_WORDS : slow ? 'This model is too slow on this PC for the tool check.' : cap ? `The check took too long on this PC for one sitting (${out.done} of ${out.total} done). It carries on by itself.` : 'The check did not finish. It carries on next time.' });
        }
      } catch {
        const cancelled = ctl.signal.aborted;
        checks.delete(id);
        await tg.setCheck({ state: 'unfinished', done: out?.done ?? 0, total: 31, key: keyOf, resume: out?.state ?? keep, budget, ...(mine.userCancelled ? { userCancelled: true } : {}), ...(mine.tooSlow ? { tooSlow: true } : {}), note: mine.tooSlow ? slowWords(mine.tooSlow) : mine.preempted ? 'Paused for your chat. It carries on afterwards.' : cancelled ? 'The check was cancelled.' : 'The check could not run.' }).catch(() => {});
      } finally { endCall(); checks.delete(id); signal?.removeEventListener('abort', stopOnOuter); await refreshReady().catch(() => {}); if (mine.preempted || mine.requeue) queueAutoCheck(id); }
    })();
    return { started: true };
  }
  /**
   * A saved check is good only for the same file, templates, runtime program and check version. After any change the tools go off until the check has run again;
   * the row says so. Run before anything reads the tools state.
   */
  async function staleChecks() {
    for (const o of await placesImpl.ownList()) {
      if (!o.found || (!o.toolsOn && !o.check)) continue;
      const rec = await placesImpl.ownRecord(o.id);
      if (rec?.check && rec.check.state !== 'running' && rec.check.key !== checkKeyOf(rec, pin.tag)) {
        await placesImpl.setCheck(o.id, { state: 'unfinished', done: 0, total: 31, key: null, note: 'Bunny local was updated, so tools are off. Check again.' }, { toolsOn: false });
      }
    }
  }
  /** After a restart a searched download that had started is shown as paused, with Resume and Cancel: nothing is left half-done and out of sight. */
  let restored = false;
  async function restoreFound() {
    if (restored) return; restored = true;
    await refreshRoot();
    for (const [id, e] of Object.entries(await placesImpl.partials())) {
      if (!isFoundId(id) || downloads.has(id)) continue;
      foundEntries.set(id, e);
      const from = rootNow ? await stat(`${modelFile(e)}.part`).then((s) => s.size, () => 0) : 0;
      downloads.set(id, { ctl: new AbortController(), done: from, from, startedAt: clock(), error: null, paused: true });
    }
  }
  async function cancelToolCheck(id) { const c = checks.get(id); if (c) { c.userCancelled = true; c.ctl.abort(); } autoQueue.delete(id); return placesView(); } // a check the person stopped does not start again by itself

  // ---- the check starts by itself after a download (and again after a chat that came first, or a sitting that ended at its time limit having made progress; after a restart or a runtime change it waits for the button: next build): in the background, one at a time, only when nothing local is
  // answering and no other local model is running, and never for a model that does not fit now. Cancel stops it for good (until the person asks again).
  const autoQueue = new Set(); let autoTimer = null; let closing = false;
  function queueAutoCheck(id) { if (!toolCheck || closing) return; autoQueue.add(id); armAuto(); }
  function armAuto() { if (autoTimer || !autoQueue.size) return; autoTimer = setTimeout(() => { autoTimer = null; void tickAuto(); }, autoCheckDelayMs); autoTimer.unref?.(); }
  async function tickAuto() {
    if (closing) return;
    try {
      for (const id of [...autoQueue]) {
        const tg = await checkTarget(id);
        if (!tg || !tg.ready || !tg.recordable || tg.chatOnly || tg.check?.userCancelled || tg.check?.stopped || tg.check?.tooSlow || tg.check?.state === 'passed' || tg.check?.state === 'chat-only' || overBudget(tg.check)) { autoQueue.delete(id); continue; }
        if (checks.size || runner.inflight() > 0 || (runner.running() && runner.running().modelId !== tg.ensureId) || moving) continue; // wait
        const hw = await hardware();
        const fit = chooseContext({ id: tg.ensureId, name: tg.name, size: tg.size, kvBytesPerToken: tg.kv, nativeCtx: tg.nativeCtx, tools: false }, { freeRam: hw.freeRam, freeVram: hw.freeVram ?? null, freeCommit: hw.freeCommit ?? null, gpu: Boolean(hw.gpu && state.useGpu) });
        autoQueue.delete(id);
        if (fit.fit.result === 'too-big') { await tg.setCheck({ state: 'unfinished', done: 0, total: 31, key: tg.keyOf, budget: tg.check?.budget, note: 'Not checked yet: this model does not fit in memory right now. Check tools when it does.' }); continue; }
        await startToolCheck(id, { auto: true }).catch(() => {});
        break;
      }
    } finally { armAuto(); }
  }
  async function pause(id) { await load(); need(id); const d = downloads.get(id); if (d && !d.paused) { d.paused = true; d.ctl.abort(); } return status(); }
  async function resume(id) { await load(); need(id); downloads.delete(id); return download(id, { useDefault: true, confirmed: true }); } // a paused download goes on where it was started
  async function cancel(id) {
    await load(); const e = need(id); await refreshRoot();
    const d = downloads.get(id); d?.ctl.abort(); downloads.delete(id);
    if (modelFile(e)) { await rm(`${modelFile(e)}.part`, { force: true }); await rm(`${modelFile(e)}.part.json`, { force: true }); }
    if (isFoundId(id)) await placesImpl.setPartial(id, null);
    return status();
  }
  async function remove(id) {
    await load(); const e = need(id);
    if (runner.running()?.modelId === id) await runner.stop(); // the server goes first
    downloads.get(id)?.ctl.abort(); downloads.delete(id);
    await storeImpl.removeRecorded(id); // only the recorded file, and only if it still is that file; empty folders after it
    return status();
  }
  async function settings(patch = {}) {
    await load();
    if (Object.hasOwn(patch, 'useGpu')) { if (typeof patch.useGpu !== 'boolean') throw new LocalError('local.bad', 'Use graphics card is on or off.'); const changed = state.useGpu !== patch.useGpu; state.useGpu = patch.useGpu; if (changed) await runner.stop(); } // a changed card setting stops the runtime: the next message starts it with the new setting
    if (Object.hasOwn(patch, 'keepResponsive')) { if (typeof patch.keepResponsive !== 'boolean') throw new LocalError('local.bad', 'Keep my PC responsive is on or off.'); const changed = state.keepResponsive !== patch.keepResponsive; state.keepResponsive = patch.keepResponsive; if (changed) await runner.stop(); }
    if (Object.hasOwn(patch, 'ssdStreaming')) { if (patch.ssdStreaming === true && !SSD_AVAILABLE) throw new LocalError('local.ssdLater', 'SSD streaming comes in the next update.', 409); if (typeof patch.ssdStreaming !== 'boolean') throw new LocalError('local.bad', 'SSD streaming is on or off.'); state.ssdStreaming = SSD_AVAILABLE && patch.ssdStreaming; }
    if (Object.hasOwn(patch, 'idleMinutes')) { if (!IDLE_CHOICES.includes(patch.idleMinutes)) throw new LocalError('local.bad', 'Choose 5, 10, 30 or 60 minutes, or only when Bunny closes.'); state.idleMinutes = patch.idleMinutes; runner.setIdleMinutes(patch.idleMinutes); }
    await save();
    return status();
  }
  async function stopNow() { await load(); await runner.stop(); return status(); }

  /** Who may start: the window and the person's typed Quick ask question (decided by the caller); anyone else only gets a model that already runs (LM-13, LM-14, LM-18). */
  async function ensure(id, { who = 'window', forCheck = false } = {}) {
    await load();
    // a chat message comes first: a check that is running stops (it carries on or starts again afterwards)
    if (!forCheck && who === 'window' && checks.size) {
      for (const c of checks.values()) { c.preempted = true; c.ctl.abort(); }
      for (let i = 0; i < 100 && checks.size; i += 1) await new Promise((r) => setTimeout(r, 100));
    }
    await staleChecks();
    const ownId = String(id).startsWith('own:') ? String(id).slice(4) : null;
    const e = ownId ? null : need(id);
    const running = runner.running();
    if (who !== 'window' && running?.modelId !== id) throw new LocalError('local.notRunning', "Bunny local is stopped. Start it from Bunny's window on your PC.", 409);
    if (who !== 'window') { runner.touch(); return running; }
    if (!state.installed) throw new LocalError('local.missing', "Bunny local isn't set up on this PC. The program that runs models isn't installed (it may have been removed).", 409);
    let target = e; let file = null; let chatTemplate = null;
    if (ownId) { // a file Bunny did not download: checked again before every start (LF-2); no chat format means the plain one, and never tools
      let v; try { v = await placesImpl.verifyForStart(ownId); } catch (err) { throw translate(err); }
      target = { id, name: v.rec.name, size: v.rec.size, kvBytesPerToken: v.rec.kvBytesPerToken, nativeCtx: v.rec.contextLength ?? 8192, tools: false };
      file = v.real; chatTemplate = v.rec.format === 'none' ? 'chatml' : null;
    } else {
      const found = await onDisk(e);
      if (!found || found.missing) throw new LocalError(found?.missing ? 'local.notFound' : 'local.notReady', found?.missing ? 'Not found' : 'That model is not downloaded.', 409);
      const v = await storeImpl.verify(id, e);
      if (v.state !== 'ok') throw new LocalError(v.state === 'notFound' ? 'local.notFound' : 'local.fileChanged', v.message, 409);
      file = v.real;
    }
    // the model asked for is the one that runs (its file is checked above): it is kept. The free memory now is mostly what the model itself holds, so the context is not worked out again.
    if (running?.modelId === id) { runner.touch(); return running; }
    const hw = await hardware();
    // a model that did not fit beside the graphics card earlier in this session starts in memory only, with no second wait
    const noCard = noCardModels.has(id);
    const cardOn = Boolean(hw.gpu && state.useGpu) && !noCard;
    const pcNow = (on) => ({ freeRam: hw.freeRam, freeVram: on ? hw.freeVram ?? null : null, freeCommit: hw.freeCommit ?? null, gpu: on });
    const memoryError = (f, on) => (f.fit.reason === 'commit' ? new LocalError('local.memory', COMMIT_WORDS, 409)
      : new LocalError('local.memory', `Not enough memory to load ${target.name}. This PC has about ${(hw.freeRam / GB).toFixed(1)} GB free and the model needs about ${(f.fit.need / GB).toFixed(1)} GB. Close other apps or choose a smaller model.`, 409));
    const factsFor = (f, on, extra = {}) => ({ model: id, size: target.size, ctx: f.ctx, gpu: on, fit: f.fit.result, freeRam: hw.freeRam, freeVram: hw.freeVram ?? null, freeCommit: hw.freeCommit ?? null, commitNeed: f.fit.commit?.need ?? null, ...extra });
    const fit = chooseContext(target, pcNow(cardOn));
    if (fit.fit.result === 'too-big') { log.add({ kind: 'start-failed', ...factsFor(fit, cardOn), code: 'local.memory' }); throw memoryError(fit, cardOn); }
    // a model whose measured need on the card is more than the card has free starts in memory only, straight away: no failed attempt first, and it is remembered for this session
    const forcedNone = fit.cardOff === true;
    if (forcedNone) noCardModels.add(id);
    const noCardNow = noCard || forcedNone;
    const cardOff = state.backend === 'vulkan' && (!state.useGpu || (state.gpu && !state.gpu.vram)); // B1: with the card switched off, the Vulkan build is told so; a model that merely does not fit the card is not
    const launch = (f, on, none) => runner.ensure({ runtimeDir: runtimeDir(), modelFile: file, modelId: id, ctx: f.ctx, cacheDir: rootNow ? join(rootNow, '.cache') : null, gpu: state.backend === 'vulkan' && state.useGpu && on && f.fit.result === 'fits-gpu', deviceNone: none || cardOff, responsive: state.keepResponsive !== false, ssdStreaming: state.ssdStreaming, chatTemplate });
    const translate2 = (err, facts) => {
      // a start that ran out of memory while Windows' free commit was no more than 1 GiB above what the start needs: say the real cause
      if (err?.code === 'local.memory' && facts.freeCommit != null && facts.commitNeed != null && facts.commitNeed >= facts.freeCommit - GB) return new LocalError('local.memory', COMMIT_WORDS, 409);
      if (err instanceof RuntimeStartError) return new LocalError(err.code, err.code === 'local.missing' ? "Bunny local isn't set up on this PC. The program that runs models isn't installed (it may have been removed)." : err.code === 'local.changed' ? "Bunny local's program changed on disk. Bunny won't start it, in case something else altered it. Set it up again to get a fresh, checked copy." : err.message, 409);
      return err;
    };
    const facts = factsFor(fit, cardOn);
    const began = Date.now();
    try {
      // layers go to the graphics card only when the whole model and its cache fit there; otherwise the program decides what it can offload
      const started = await launch(fit, cardOn && !forcedNone, noCardNow);
      if (started?.startedAt >= began) log.add({ kind: 'start', ...facts, ms: Date.now() - began }); // a start, not a model that was already running
      return started;
    } catch (err) {
      log.add({ kind: 'start-failed', ...facts, ms: Date.now() - began, code: err?.code });
      // the graphics card's own working memory was too small for this model (Vulkan said so): one more start, in memory only, and the model is remembered for this session
      if (err instanceof RuntimeStartError && err.vulkan === true && state.backend === 'vulkan' && !noCardNow && !cardOff) {
        const fit2 = chooseContext(target, pcNow(false));
        if (fit2.fit.result === 'too-big') { log.add({ kind: 'start-failed', ...factsFor(fit2, false), code: 'local.memory', retry: 'no-card' }); throw memoryError(fit2, false); }
        const facts2 = factsFor(fit2, false, { retry: 'no-card' }); const began2 = Date.now();
        try {
          const started = await launch(fit2, false, true);
          noCardModels.add(id);
          if (started?.startedAt >= began2) log.add({ kind: 'start', ...facts2, ms: Date.now() - began2 });
          return started;
        } catch (err2) {
          log.add({ kind: 'start-failed', ...facts2, ms: Date.now() - began2, code: err2?.code });
          throw translate2(err2, facts2);
        }
      }
      throw translate2(err, facts);
    }
  }

  /**
   * B2: the download folder was changed or cleared while a download was paused. Its half-written files stay behind in the old folder and nothing will finish them, so they go:
   * only `<file>.part` and `<file>.part.json`, directly in the exact folder of a listed model, each judged by its real path; nothing is searched for, no folder is entered,
   * and a link, a folder or any other file with such a name is left alone. The paused entries are forgotten.
   */
  async function dropPartFiles(oldRoot) {
    for (const [id, d] of [...downloads]) if (d.paused) downloads.delete(id);
    if (!oldRoot) return;
    let rootReal; try { rootReal = await realpath(oldRoot); } catch { return; }
    const inside = (child, parent) => { const c = child.toLowerCase(); const p = parent.toLowerCase(); return c === p || c.startsWith(p.endsWith('\\') ? p : `${p}\\`); };
    for (const e of list) {
      let dir; try { dir = entryDir(oldRoot, e); } catch { continue; }
      let dirReal; try { dirReal = await realpath(dir); } catch { continue; }
      if (!inside(dirReal, rootReal)) continue;
      for (const suffix of ['.part', '.part.json']) {
        const name = `${e.file}${suffix}`;
        const path = join(dir, name);
        const info = await lstat(path).catch(() => null);
        if (!info || info.isSymbolicLink() || !info.isFile()) continue;
        const real = await realpath(path).catch(() => null);
        if (!real || real.toLowerCase() !== join(dirReal, name).toLowerCase()) continue;
        await rm(path, { force: true }).catch(() => {});
      }
    }
  }
  const changingFolder = (change) => async (...args) => {
    const oldRoot = await storeImpl.root().catch(() => null);
    const out = await change(...args);
    const newRoot = await storeImpl.root().catch(() => null);
    if (oldRoot && oldRoot !== newRoot) await dropPartFiles(oldRoot);
    return out;
  };

  async function removeAll() {
    await load();
    await runner.stop();
    for (const d of downloads.values()) d.ctl.abort();
    downloads.clear(); setup?.ctl.abort(); setup = null;
    await rm(join(dataDir, 'runtimes'), { recursive: true, force: true }); // the program, the helper, the key folder and everything under it (inside the data folder)
    lastRemoval = await storeImpl.removeAllRecorded(); // LF-24: recorded downloads wherever they are, only those that still match
    await rm(join(dataDir, 'models', '.cache'), { recursive: true, force: true }); // the old cache, in the data folder
    if (rootNow && rootNow !== defaultRoot) await rm(join(rootNow, '.cache'), { recursive: true, force: true }); // and the one in the chosen folder: that folder, nothing above it
    await rm(join(dataDir, 'models'), { recursive: false, force: true }).catch(() => {}); // empty, or left alone: never a tree
    await placesImpl.removeAllOwn();
    state = { ...state, installed: false }; await save();
    return status();
  }

  async function pickerModels() {
    await staleChecks();
    await load();
    if (!state.installed) return [];
    const hw = await hardware();
    const out = [];
    for (const e0 of list) {
      const e = withChecked(e0);
      if (!(await onDisk(e))) continue;
      const v = await view(e, hw, true);
      // a model that is running keeps the context it was started with: the memory free now is mostly what the model itself holds, so it is not worked out again
      const run = runner.running()?.modelId === e.id ? runner.running().ctx : null;
      if (run) { v.ctx = run; v.tools = e.tools === true && run >= TOOLS_MIN_CTX; }
      out.push({ id: e.id, displayName: e.name, ownedBy: e.publisher, contextLength: v.ctx, providerId: PROVIDER_ID, providerName: 'Bunny local', sizeBytes: e.size, toolsOk: v.tools, fit: v.fit, fitText: v.fitText, note: v.tools ? 'uses tools' : 'chat only', ...(e.uncensored === true ? { uncensored: true } : {}) });
    }
    for (const o of await placesImpl.ownList()) { // the person's own files: tagged so they are never mistaken for ones Bunny checked
      const f = chooseContext({ id: 'own:' + o.id, name: o.name, size: o.size, kvBytesPerToken: o.kvBytesPerToken, nativeCtx: o.contextLength ?? 8192, tools: false }, { freeRam: hw.freeRam, freeVram: hw.freeVram ?? null, freeCommit: hw.freeCommit ?? null, gpu: Boolean(hw.gpu && state.useGpu) });
      const run = runner.running()?.modelId === 'own:' + o.id ? runner.running().ctx : null;
      if (run) f.ctx = run;
      out.push({ id: 'own:' + o.id, displayName: o.name, ownedBy: 'Your file', contextLength: f.ctx, providerId: PROVIDER_ID, providerName: 'Bunny local', sizeBytes: o.size, toolsOk: o.toolsOn && o.format !== 'none' && f.ctx >= 16384, fit: f.fit.result, fitText: f.fit.text, note: 'Your file' });
    }
    return out;
  }

  /** Errors of the places and the files become the service's own plain errors. */
  function translate(err) {
    if (err instanceof LocalError) return err;
    if (err instanceof PlaceError) return new LocalError(err.code, err.message, err.status ?? 409);
    if (err instanceof FolderError) return new LocalError('place.' + err.code, err.message, 400);
    if (err instanceof GgufError) return new LocalError('gguf.' + err.code, err.message, 400);
    return err;
  }
  const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (err) { throw translate(err); } };
  let lastMove = null;

  /** The window's own view of the places: paths included. Never sent to a device (the route is window-only, LF-1, LF-13). */
  async function placesView() {
    await staleChecks();
    await load(); const ok = await refreshRoot();
    const c = storeImpl.custom();
    const free = await (async () => { try { return await freeOf(rootNow ?? defaultRoot); } catch { return null; } })();
    return {
      download: { custom: Boolean(c), where: c ? c.real : null, root: ok ? rootNow : null, cloud: Boolean(c?.cloud), available: ok, message: ok ? null : "The download folder isn't available. Plug in the drive or choose another folder.", defaultRoot, freeBytes: free },
      downloads: Object.fromEntries(Object.entries(placesImpl.state().downloads).map(([id, r]) => [id, { where: r.real }])),
      folders: await placesImpl.folders(), own: await placesImpl.ownList(), busy: busy(), checking: placesImpl.checkState(),
      move: moving ? { done: moving.done, total: moving.total } : null, lastMove, removal: lastRemoval,
    };
  }
  async function startMove() {
    await load();
    if (busy()) throw new LocalError('place.busy', 'Wait for the download to finish or cancel it.', 409);
    if (!(await refreshRoot())) throw new LocalError('place.unavailable', "The download folder isn't available. Plug in the drive or choose another folder.", 409);
    const ctl = new AbortController(); const job = { ctl, done: 0, total: 0 }; moving = job; lastMove = null;
    storeImpl.move({ entries: list, signal: ctl.signal, onProgress: (p) => { job.done = p.done; job.total = p.total; } })
      .then((r) => { lastMove = r; }, (err) => { lastMove = { moved: [], failed: [{ id: '', reason: translate(err).message }], untouched: [] }; })
      .finally(() => { moving = null; });
    return placesView();
  }

  const ready = { value: false };
  async function refreshReady() { ready.value = (await pickerModels()).length > 0; }
  return {
    placesView: guard(placesView), cancelCheck: async () => { placesImpl.cancelCheck(); return placesView(); }, startMove: guard(startMove), cancelMove: async () => { moving?.ctl.abort(); return placesView(); },
    chooseDownloadFolder: guard(changingFolder(async (path) => { await storeImpl.setDownloadFolder(path, { busy: busy() }); await refreshRoot(); return placesView(); })),
    useDefaultDownloadFolder: guard(changingFolder(async () => { await storeImpl.clearDownloadFolder({ busy: busy() }); await refreshRoot(); return placesView(); })),
    addModelFolder: guard(async (path) => { await placesImpl.addModelFolder(path); return placesView(); }),
    removeModelFolder: guard(async (id) => { await placesImpl.removeModelFolder(id); return placesView(); }),
    addLmStudioBack: guard(async () => { await placesImpl.addLmStudioBack(); return placesView(); }),
    inspectFile: guard((args) => placesImpl.inspect(args)),
    addFile: guard(async (token) => { const o = await placesImpl.add(token); await refreshReady(); return { added: o, places: await placesView() }; }),
    removeFile: guard(async (id) => {
      if (runner.running()?.modelId === 'own:' + id) await runner.stop();
      checks.get(id)?.ctl.abort();
      const rec = await placesImpl.ownRecord(id);
      await placesImpl.removeOwn(id);
      // a file Bunny downloaded by search goes with its entry (exactly that file, if it is still the plain file it was); a file the person brought is never touched
      if (rec?.found && rec.real) { const info = await lstat(rec.real, { bigint: true }).catch(() => null); if (info?.isFile() && !info.isSymbolicLink() && String(info.dev) === String(rec.dev) && String(info.ino) === String(rec.ino)) await rm(rec.real, { force: true }).catch(() => {}); } // only the very file that was downloaded
      await refreshReady(); return placesView();
    }),
    searchModels: guard(searchModels), otherSizes: guard(otherSizes), downloadFound: guard(downloadFound), startToolCheck: guard(startToolCheck), cancelToolCheck: guard(cancelToolCheck),
    setFileTools: guard(async (id, on) => { await placesImpl.setTools(id, on); await refreshReady(); return placesView(); }),
    protectedPaths: () => storeImpl.protectedPaths(),
    status, setUp, cancelSetup, download, pause, resume, cancel, remove, settings, stopNow, ensure, removeAll, pickerModels, load, view,
    raise: async () => { throw new LocalError('local.notAvailable', 'Only in test mode.', 404); },
    isFake: () => false,
    hasReady: () => ready.value,
    refreshReady,
    baseUrl: () => runner.endpoint()?.baseUrl ?? '',
    /** T1, T2, T3: for the code that calls a model by address. */
    /** A failed call to the model (F5): the facts only. */
    logCall: ({ model, status, code } = {}) => log.add({ kind: 'call-failed', model, status, code }),
    ownsAddress: (url) => { const b = runner.endpoint()?.baseUrl; return Boolean(b) && String(url ?? '').startsWith(b); },
    runningModelId: () => runner.running()?.modelId ?? null,
    beginCall: () => runner.begin(),
    touch: () => runner.touch(),
    apiKey: () => runner.endpoint()?.apiKey ?? null,
    stopAll: async () => { closing = true; autoQueue.clear(); clearTimeout(autoTimer); autoTimer = null; for (const c of checks.values()) c.ctl.abort(); for (let i = 0; i < 50 && checks.size; i += 1) await new Promise((r) => setTimeout(r, 100)); await runner.stop(); },
    runner, QUICK_ASK_STARTING,
  };
}
