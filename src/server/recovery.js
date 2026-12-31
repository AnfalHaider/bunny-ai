/**
 * Settings, hooks, connections and custom providers: what happens when one of them cannot be read.
 *
 * Until the person chooses, Bunny works from careful settings held in memory (the file is not rewritten): everything asks, the last good copy's
 * blocking and asking rules still hold, and what could send data or act on its own is off.
 */
import { join } from 'node:path';
import { createGuardedFile, isList, isObject } from './jsonFile.js';
import { normaliseRules } from './permissionRules.js';

const BOOLEANS = [
  'aiComputerUse', 'artifactsEnabled', 'autoJudgeEnabled', 'autoMemory', 'braveKeySet', 'computerUseEnabled', 'connectorsEnabled', 'customToolsEnabled', 'fallbackWhenBusy',
  'folderRulesEnabled', 'helpersEnabled', 'memoryEnabled', 'memorySensitive', 'pcSearchEnabled', 'pcSearchNoticeShown', 'searchChats', 'skillsEnabled',
];
const LISTS = ['allowlist', 'confineFolders', 'folderRulesTrusted', 'pcSearchExcluded'];
const TEXTS = ['confineCommands', 'defaultPermissionMode'];
const unset = (v) => v === undefined || v === null;

/** A settings file that parses but holds a known key of the wrong type is damaged, not a file of defaults. */
export function settingsShape(v) {
  return isObject(v)
    && BOOLEANS.every((k) => unset(v[k]) || typeof v[k] === 'boolean')
    && LISTS.every((k) => unset(v[k]) || Array.isArray(v[k]))
    && TEXTS.every((k) => unset(v[k]) || typeof v[k] === 'string')
    && (unset(v.permissionRules) || isObject(v.permissionRules))
    && (unset(v.aliases) || isObject(v.aliases));
}

// off whatever the good copy says
const ALWAYS = {
  defaultPermissionMode: 'ask', aiComputerUse: false, computerUseEnabled: false, customToolsEnabled: false, pcSearchEnabled: false, folderRulesTrusted: [],
  memoryEnabled: false, autoMemory: false, memorySensitive: false, searchChats: false,
};
// the strictest value, used only when there is no good copy to say what the person had
const WITHOUT_COPY = {
  confineCommands: 'always', confineFolders: [], connectorsEnabled: false, skillsEnabled: false, plugins: [], helpersEnabled: false, fallbackWhenBusy: false,
  folderRulesEnabled: false, autoContinueSteps: 0, autoContinueMinutes: 0, autoContinueTokens: 100_000, scheduledContinueSteps: 0, scheduledContinueMinutes: 0,
  autoUpdate: false, aliases: {}, instructions: '',
};

const withoutAllows = (rules) => {
  const { global, folders } = normaliseRules(rules);
  const keep = (list) => list.filter((r) => r.effect !== 'allow');
  return { global: keep(global), folders: Object.fromEntries(Object.entries(folders).map(([f, list]) => [f, keep(list)])) };
};

/** `good` is the last good copy's settings, or null. */
export function safeSettings(good) {
  const from = good ?? { providerId: null, model: null, theme: 'system', allowlist: [], ...WITHOUT_COPY };
  return { ...from, ...ALWAYS, permissionRules: withoutAllows(from.permissionRules) };
}

const HELD_AGAIN_MS = 10_000;
const FILES = { settings: ['settings.json', settingsShape], hooks: ['hooks.json', isList], connections: ['connections.json', isList], providers: ['custom-providers.json', isList] };

/** The four guarded files of one data folder, and which of them cannot be read now. */
export function createRecovery({ dataDir, now = Date.now }) {
  const disks = Object.fromEntries(Object.entries(FILES).map(([store, [file, shape]]) => [store, createGuardedFile({ file: join(dataDir, file), shape })]));
  const bad = new Map(); // store -> { state, kept, at }

  async function read(store) {
    const before = bad.get(store);
    const wasHeld = before?.state === 'held';
    // a held file waits before the next try, and that try is a single one: a chat is not slowed by it
    if (wasHeld && now() - before.at < HELD_AGAIN_MS) return { state: 'held' };
    const result = await disks[store].read({ once: wasHeld });
    if (result.state === 'ok' || result.state === 'missing') bad.delete(store);
    else bad.set(store, { state: result.state, kept: result.kept === true, at: now() });
    return result;
  }

  const unreadable = (store) => bad.has(store);
  const refuse = (store) => {
    if (!bad.has(store)) return;
    throw Object.assign(new Error(store === 'settings' ? 'Choose what to do about your settings first.' : 'Choose what to do about the file Bunny could not read first.'), { code: `${store}.unreadable`, status: 409 });
  };

  /** For the band: each file that cannot be read, with the date of its good copy and whether the damaged one has a copy. A held file has no choice to make. */
  async function report() {
    const rows = [];
    const order = Object.keys(disks); // settings first, whichever file was read first
    for (const [store, { state, kept }] of [...bad].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))) rows.push({ store, held: state === 'held', kept, copyFrom: state === 'held' ? null : (await disks[store].lastGood())?.at ?? null });
    return rows;
  }

  /** `choice` is 'restore' (the good copy) or 'fresh' (`empty`). Returns what is now in the file. */
  async function choose(store, choice, { empty, loseOld = false }) {
    if (bad.get(store)?.state !== 'damaged') throw Object.assign(new Error('There is nothing to choose for that.'), { code: 'recovery.nothing', status: 409 });
    let value = empty;
    if (choice === 'restore') {
      const good = await disks[store].lastGood();
      if (!good) throw Object.assign(new Error('There is no good copy to restore.'), { code: 'recovery.noGoodCopy', status: 409 });
      value = good.value;
    }
    await disks[store].replace(value, { loseOld });
    bad.delete(store);
    return value;
  }

  /** The mode a reply runs in: with settings unreadable everything but Plan asks; with another of the files, Auto (and Smart) asks. */
  const mode = (chosen) => (chosen !== 'plan' && (bad.has('settings') || (bad.size > 0 && (chosen === 'auto' || chosen === 'smart'))) ? 'ask' : chosen);

  return {
    read, unreadable, refuse, report, choose, mode,
    any: () => bad.size > 0,
    held: () => [...bad].filter(([, v]) => v.state === 'held').map(([store]) => store),
    lastGood: (store) => disks[store].lastGood(),
    write: async (store, value) => { refuse(store); await disks[store].write(value); },
  };
}
