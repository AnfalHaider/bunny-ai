/**
 * Piece C owns this file and ../writeLimit.js. Typed limits, enforced (Security's F1 and F2 at cde7a4af are answered in writeLimit.js; see its header).
 *   limitFor      the rule for this reply: the one kept on the session record, plus the person's new typed messages (only origin 'person', see app.js) folded in. A typed lift ends it.
 *   limitGate     before a tool runs: set_limits (tightens only), then every file write and every command that writes files, on the REAL path (ctx.canon) of what would be written.
 *   limitToolDefinitions  the set_limits tool.
 * The rule is kept on the session record (typedLimits), so it survives compaction and a new run.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EXCLUDED_FILE_PATTERNS, EXCLUDED_FOLDER_NAMES } from '../pcExclusions.js';
import { foldKeep, keepRefusal, keepOnlyRule, withoutKeepClauses, asksBroadKeep } from '../keepLimit.js';
import { foldRule, applySetLimits, writeRefusal, commandRefusal, ruleChip, stripResolved, protectedByName, aliasFree } from '../writeLimit.js';

const WRITE_TOOLS = new Set(['replace_in_files', 'write_file', 'edit_file', 'multi_edit', 'append_file', 'download_file', 'make_word', 'make_excel', 'make_powerpoint', 'make_qr']);
const COMMAND_TOOLS = new Set(['run_command', 'start_process']);

/** @returns {null | object} */
export function limitFor(ctx) {
  const saved = ctx.saved && typeof ctx.saved === 'object' ? ctx.saved : null;
  const typed = Array.isArray(ctx.typed) ? ctx.typed : [];
  // Messages are tracked by id and content (Security F3), not by a count: a rewind that drops messages, or an edit that adds a limit, is read again.
  const ids = Array.isArray(ctx.typedIds) ? ctx.typedIds : [];
  const keys = typed.map((text, i) => `${ids[i] ?? `#${i}`}:${createHash('sha1').update(String(text)).digest('hex').slice(0, 10)}`);
  const seen = Array.isArray(saved?.seen) ? saved.seen : [];
  const still = seen.every((k) => keys.includes(k)); // every message read before is still there, unchanged
  // otherwise something was removed or changed: read them all again; the kept rule stays only while the words it came from are still there (a limit never falls away by itself)
  const base = still ? (saved?.rule ?? null) : (saved?.rule?.quote && typed.some((t) => String(t).includes(saved.rule.quote)) ? { ...saved.rule, lifted: [] } : null); // a rewind or an edit forgets what a card opened
  // the record keeps only the newest keys (sessions.js caps it): everything before the oldest kept one was read already, so an old lift is never read again on top of a newer limit (Security N6)
  const startAt = still && seen.length ? Math.max(0, keys.indexOf(seen[0])) : 0;
  const seenSet = new Set(seen);
  const fresh = still ? typed.filter((_, i) => i >= startAt && !seenSet.has(keys[i])) : typed;
  // v0.1.22: the keep limit ("don't delete X") is folded on its own and rides in the same rule as `keepRule`; a write limit's lift never lifts it
  const has = (n) => { try { return Boolean(ctx.root) && existsSync(join(ctx.root, n)); } catch { return false; } };
  const writeBase = base && !base.keepOnly ? { ...base, keepRule: undefined } : null;
  if (writeBase) delete writeBase.keepRule;
  const rule0 = foldRule(writeBase, fresh.map((t) => withoutKeepClauses(t, has)));
  if (ctx.state && fresh.some((t) => asksBroadKeep(t))) ctx.state.keepNotSet = true;
  const kept = foldKeep(still ? (base?.keepRule ?? null) : null, fresh, has);
  const rule = kept ? (rule0 ? { ...rule0, keepRule: kept } : keepOnlyRule(kept)) : rule0;
  const keep = keys.filter((k) => !k.startsWith('current:')); // the window's own message that is not on the record yet is read again next time
  if (ctx.state) ctx.state.limitsSeen = keep;
  if (rule || saved) ctx.save?.(rule, keep);
  return resolveFor(rule, ctx.root, ctx.canReadFile);
}

// ---- v0.1.21 piece L6 --------------------------------------------------------------------------------------------------------------------------------------------------

const TEXT_EXT = new Set(['md', 'markdown', 'txt', 'text', 'csv', 'tsv', 'log', 'rst', 'adoc', 'json', 'rtf']);
const SKIP = new Set(['node_modules', '.git', '.bunny']);
/** Files in the folder (relative, up to three levels deep), for "the log" -> log.md. */
function filesIn(root) {
  const out = [];
  const walk = (dir, rel, depth) => {
    let entries = []; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= 2000) return;
      if (e.isDirectory()) { if (depth < 3 && !SKIP.has(e.name)) walk(join(dir, e.name), rel ? `${rel}/${e.name}` : e.name, depth + 1); } else if (e.isFile()) out.push(rel ? `${rel}/${e.name}` : e.name);
    }
  };
  if (root) walk(root, '', 0);
  return out;
}
/** The rule with "the log" worked out: a noun is a file only when exactly one file in the folder fits; otherwise it is listed as unclear (the model is told to ask). Never saved. */
export function resolveFor(rule, root, canRead) {
  const allowNouns = rule?.allowMode ? (rule.allowNouns ?? []) : []; const protectNouns = rule?.protectNouns ?? [];
  if (!allowNouns.length && !protectNouns.length) return rule;
  // What is REFUSED is worked out on every file (a limit on a hidden file keeps refusing it); only what is SHOWN to the model leaves out the files its read rules hide (no read check given: no names are shown)
  const shown = (f) => { try { return typeof canRead === 'function' && canRead(f) === true; } catch { return false; } };
  const names = filesIn(root); const files = []; const unclear = []; const protectFiles = [];
  // W5: a noun is a file only by its WHOLE name (log -> log.md, logs.txt) with ONE document/text extension, in the top folder; a script, an executable or a name that only contains the word (log-utils.js, log.md.exe) is never "the log"
  const lookup = (noun) => {
    const forms = new Set([noun, noun.replace(/s$/, ''), `${noun}s`]);
    const fits = (f) => { const base = f.split('/').pop().toLowerCase(); const dot = base.lastIndexOf('.'); return dot > 0 && TEXT_EXT.has(base.slice(dot + 1)) && forms.has(base.slice(0, dot)); };
    const top = names.filter((f) => !f.includes('/') && fits(f));
    return { all: names.filter(fits), ...(top.length === 1 ? { one: top[0] } : { top, deeper: top.length ? top : names.filter(fits) }) };
  };
  for (const noun of allowNouns) { const r = lookup(noun); if (r.one) files.push(r.one); else unclear.push({ noun, count: r.deeper.length, files: r.deeper.filter(shown).slice(0, 5) }); } // none at the top, or more than one: ask (deeper ones are named, never opened)
  // "Don't touch the board: ...": the board is protected only when exactly one file fits; otherwise the chip says it is not enforced
  for (const noun of protectNouns) protectFiles.push(...lookup(noun).all); // EVERY file that fits, at any depth (docs/plans/BOARD.md, nested copies): only the allow list needs a single match // fails closed: if a second file that fits appears later, ALL of them are protected (never fewer)
  return { ...rule, resolved: { files, unclear, protectFiles, hide: files.filter((f) => !shown(f)).map((f) => f.toLowerCase()) } };
}

/**
 * The card Bunny's own code raises when a write is refused under a "don't touch anything else" limit (the model never writes it, so it cannot word it to widen anything):
 * one file per card, the real path, once per file per reply. Only the person's click on "Allow this file" in the app window lifts it, for that file only, until their next typed limit.
 * No card in Plan mode, a scheduled run, a device or a remote chat; none for a file the person protected by name or by kind; none for a path that cannot be worked out.
 */
const MAX_CARDS = 3;
const SECRET_FILE = EXCLUDED_FILE_PATTERNS.map((p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i'));
/** A secrets file by the list Bunny already uses to keep files out of the PC search: while a typed limit is on, it never gets a card. (Used only for that: it is not a general write block.) */
export function isSecretPath(p) { const parts = String(p).split(/[\\/]+/).filter(Boolean); const name = parts.at(-1) ?? ''; return SECRET_FILE.some((r) => r.test(name)) || parts.slice(0, -1).some((x) => EXCLUDED_FOLDER_NAMES.includes(x.toLowerCase())); }
const RUNS_LATER = /(?:^|\/)(?:package\.json|agents\.md|claude\.md|\.npmrc|\.envrc|\.gitattributes|\.bootstrap\/[^/]+|\.claude\/[^/]+|package-lock\.json|makefile|dockerfile|\.github\/workflows\/[^/]+|[^/]+\.(?:ps1|bat|cmd|sh|vbs|py|exe|dll|js|mjs|cjs))$/i;
async function offerCard(ctx, rule, real, spelled, refusal) {
  if (!rule.allowMode || typeof ctx.ask !== 'function') return refusal;
  if (ctx.scheduled || ctx.remote || ctx.device || ctx.permissionMode === 'plan') return refusal;
  if (typeof real !== 'string' || !real) return refusal;
  const a = aliasFree(real);
  if (a.short || !a.path || a.path === '.bunny' || a.path.startsWith('.bunny/')) return refusal;
  const hard = (ctx.state.limitHardLeft ??= new Set());
  if (!/^[\x20-\x7e]{1,200}$/.test(a.path)) { hard.add(a.path); return refusal; } // W6: a name with look-alike or non-ASCII characters never gets a card
  if (protectedByName(rule, a.path)) { hard.add(a.path); return refusal; }
  if (isSecretPath(a.path)) { hard.add(a.path); return `${refusal} This looks like a secrets file, so Bunny never offers to open it while a limit is on: only the person typing "you can edit anything now" does.`; }
  const offered = (ctx.state.limitOffers ??= new Set());
  if (offered.has(a.path)) return refusal;
  // at most 3 cards a reply: a model cannot flood the window, and a tired click is not the last guard. The rest are listed, and Bunny's own code says so at the end of the reply
  const left = (ctx.state.limitLeftAlone ??= new Set());
  if (offered.size >= MAX_CARDS) { left.add(a.path); return `${refusal} Bunny has already asked the person about ${MAX_CARDS} files in this reply and will not ask again. Files left protected so far: ${[...left].slice(0, 12).join(', ')}. Do not look for another way. Bunny itself tells the person at the end of the reply which files were left alone.`; }
  offered.add(a.path); left.add(a.path); // listed as left alone unless the click opens it
  const shown = a.path; // the file the card shows is the file it opens: the same path, taken from the refused write
  const answer = await ctx.ask({
    question: `You said not to touch anything else. Allow Bunny to change ${shown}? This lets Bunny change ${shown} for this reply. Everything else stays protected.${RUNS_LATER.test(a.path) ? ' This file runs later, so a change to it can do more than it shows.' : ''}`,
    choices: [{ label: 'Allow this file', reason: `Opens ${shown} only, for this reply.` }, { label: 'Keep protected', recommended: true }],
    multiple: false,
  }, { windowOnly: true }).catch(() => null);
  const picked = Array.isArray(answer?.choices) ? answer.choices.map(String) : [];
  if (!answer || answer.skipped || answer.from !== 'window' || picked.length !== 1 || picked[0] !== 'Allow this file') return refusal;
  left.delete(a.path);
  const next = { ...rule, lifted: [...new Set([...(rule.lifted ?? []), a.path])].slice(0, 24) };
  ctx.state.limits = next;
  // not saved: the lift ends with this reply, and never survives a rewind or a restart
  return writeRefusal(next, real, spelled);
}

/** @returns {Promise<null | { error: string } | { done: string }>} */
export async function limitGate(ctx, name, args) {
  if (name === 'set_limits') {
    const out = applySetLimits(ctx.state?.limits ?? null, args, ctx.typed);
    if (out.error) return { error: out.error };
    const keepRule = ctx.state?.limits?.keepRule; if (keepRule) out.rule = { ...out.rule, keepRule }; // a set_limits call never drops the keep limit
    ctx.state.limits = resolveFor(out.rule, ctx.root, ctx.canReadFile);
    ctx.save?.(stripResolved({ ...out.rule }), ctx.state?.limitsSeen ?? []);
    return { done: `Limit set (it can only be lifted by the person): ${ruleChip(out.rule)}` };
  }
  const rule = ctx.state?.limits ?? null;
  if (!rule) return null;
  const canon = (p) => (typeof ctx.canon === 'function' ? ctx.canon(p) : false);
  if (WRITE_TOOLS.has(name)) {
    const path = String(args?.path ?? '');
    const real = await canon(path);
    const why = writeRefusal(rule, real, path);
    if (!why) return null;
    const after = await offerCard(ctx, rule, real, path, why);
    return after ? { error: after } : null;
  }
  if (COMMAND_TOOLS.has(name)) {
    const cwd = String(args?.cwd ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
    const why = await commandRefusal(rule, String(args?.command ?? ''), (t) => canon(/^([a-z]:|[\\/])/i.test(t) || !cwd ? t : `${cwd}/${t}`));
    if (why) return { error: why };
    const keepWhy = await keepRefusal(rule, String(args?.command ?? ''), (t) => canon(/^([a-z]:|[\\/])/i.test(t) || !cwd ? t : `${cwd}/${t}`), { cwd, root: ctx.root ?? '', known: rule.keepRule?.entries?.some((e) => e.name) ? filesIn(ctx.root) : [] });
    return keepWhy ? { error: keepWhy } : null; // no card for a keep limit: deleting cannot be undone, and a tired click must not be the last guard
  }
  return null;
}

/** @returns {object[]} */
export function limitToolDefinitions(ctx) {
  if (!ctx.root) return [];
  return [{
    type: 'function',
    function: {
      name: 'set_limits',
      description: 'Call this the moment the person states a limit on what you may do ("do not change the source", "only write in out", "no commands", "do not touch package.json"), in any wording. '
        + 'It can only make the limits stricter, never looser, and only the person can lift one. "quote" must be the person\'s own words, copied exactly from their message.',
      parameters: {
        type: 'object',
        properties: {
          quote: { type: 'string', description: "The person's words that state the limit, copied exactly." },
          read_only: { type: 'array', items: { type: 'string' }, description: 'Paths (files or folders in the work folder) that must not be written.' },
          write_only: { type: 'array', items: { type: 'string' }, description: 'The only paths that may be written.' },
          no_code: { type: 'boolean', description: 'No code files may be written.' },
          no_commands: { type: 'boolean', description: 'No commands may be run.' },
        },
        required: ['quote'],
      },
    },
  }];
}
