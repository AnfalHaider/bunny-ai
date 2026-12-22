/**
 * v0.1.20 piece B: a checklist built IN CODE from what the person typed, a forced first plan, step identity and evidence, and an end check against the disk.
 * The model proposes; this checks. Nothing here asks the model to be careful: a wrong step gets a corrective `ERROR: ... Next step: ...`, a gap at the end gets one nudge and then a visible note.
 *
 * Scratch for this piece lives in ctx.state.b: { tools, written, readFiles, ran, shots, doingAt, refused, forced, nudged }.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { cleanTasks, MAX_TASKS } from '../agentTools.js';
import { findElsewhere, namedOutputs } from '../namedOutputs.js';
import * as research from './research.js'; // sourcesLine exists once piece G is merged; until then it is absent and nothing is added

const VERBS = 'add|write|run|check|save|list|make|build|create|fix|bump|produce|test|compare|read|put|screenshot|tell|confirm|follow|give|update|install|set up|ask|audit|look|go through|find|redesign|mark|explain|answer|summari[sz]e|extract|report|export|generate|document|review|verify|open|start|use|change|rename|remove|delete|move|copy|show|set|search|collect|scan|download|fetch|compile|draw|design|implement|refactor|migrate|deploy|publish|clean|merge|plan|prepare|record|note|keep';
const VERB_AT_START = new RegExp(`^(?:${VERBS})\\b`, 'i');
const SPLIT = new RegExp(`,\\s*(?:and\\s+)?(?:then\\s+)?(?=(?:${VERBS})\\b)|\\s+and\\s+(?=(?:${VERBS})\\b)|;\\s*|\\s+(?:and then|and also|then|also|after that|finally)\\s+(?=(?:${VERBS})\\b)`, 'i');
const NEGATIVE = /^(?:do not|don'?t|never|no |without|please do not|you (?:must|should) not|anything that|if )/i;
const NO_TOOLS = /\b(?:do not|don'?t|without)\s+(?:use|using|call|calling)\s+(?:any\s+|the\s+)?tools?\b|\bno tools\b|\bwithout\s+(?:any\s+)?tools\b|\bdo not read any files\b/i;
/** Did the person ask for an answer with no tools? ("do not use any tools", "answer without tools") */
export const asksNoTools = (text) => NO_TOOLS.test(String(text ?? ''));
const WHOLE_CLAUSE = /^(?:anything|whatever|everything|any\s+\w+|each\s+\w+|every\s+\w+)\s+(?:that|which|where)\b/i;
const INVENTORY = /\b(?:all|every|each)\s+(?:the\s+|of\s+the\s+|of\s+your\s+|your\s+|its\s+)?([a-z][\w-]*(?:\s+[a-z][\w-]*){0,2})/i;
const INVENTORY_NOT = new Set(['it', 'them', 'this', 'that', 'time', 'way', 'other', 'one', 'of', 'the', 'my', 'your', 'our', 'its', 'at', 'in', 'on', 'for', 'and', 'or', 'to', 'with', 'by', 'from', 'day', 'once', 'over', 'around', 'along', 'these', 'those', 'step', 'steps', 'cell', 'cells', 'row', 'rows', 'column', 'columns', 'line', 'lines']);
const QUANT_AFTER_PREP = /\b(?:for|on|of|at|to|in|per|from|with|by|about|after|before)\s+(?:all|every|each)\b/i;
const TEST_WORDS = /\brun (?:the |its |all |your )?(?:tests?|test suite|checks?)\b/i;
const SHOT_WORDS = /\bwith screenshots?\b|\b(?:take|capture|save)\s+(?:a\s+|the\s+|some\s+)?screenshots?\b|\bscreenshots? at\b/i;
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'then', 'also', 'its', 'your', 'you', 'are', 'was', 'any', 'all', 'one', 'out', 'has', 'have', 'each', 'every', 'what', 'when', 'where', 'which', 'who', 'how', 'can', 'will', 'not', 'but', 'use', 'make']);

const words = (text) => [...new Set(String(text ?? '').toLowerCase().match(/[a-z0-9][a-z0-9_.-]{2,}/g) ?? [])].filter((w) => !STOP.has(w));
const overlap = (a, b) => { const A = words(a); const B = new Set(words(b)); return A.length ? A.filter((w) => B.has(w)).length / A.length : 0; };
const clip = (s, n = 140) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const bucket = (ctx) => (ctx.state.b ??= { tools: 0, written: [], readFiles: [], ran: 0, shots: 0, doingAt: {}, wroteAt: {}, refused: {}, forced: false, nudged: false, noted: 0, evDone: new Set(), readSeen: {} });
const norm = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Items from the person's own typed words. `typed` is the messages, oldest first: steps and inventories come from the LATEST one (the current request); named outputs from all of them.
 * @returns {{ id: string, kind: 'step'|'inventory'|'test'|'screenshot'|'output', text: string, path?: string }[]}
 */
export function extractChecklist(typed) {
  const list = (Array.isArray(typed) ? typed : []).map((t) => String(t ?? '')).filter(Boolean);
  if (!list.length) return [];
  const latest = list.at(-1);
  if (NO_TOOLS.test(latest)) return [];
  const items = [];
  const seen = new Set();
  const push = (item) => { const key = `${item.kind}:${norm(item.path ?? item.text)}`; if (!seen.has(key) && items.length < 12) { seen.add(key); items.push({ id: `c${items.length + 1}`, ...item }); } };
  const inventoryNoun = (text) => {
    const inv = INVENTORY.exec(text);
    if (!inv || QUANT_AFTER_PREP.test(text.slice(Math.max(0, inv.index - 12), inv.index + inv[0].length))) return null;
    const first = inv[1].split(/\s+/)[0].toLowerCase();
    if (INVENTORY_NOT.has(first)) return null;
    return inv[1].replace(/\s+(?:one|with|and|in|on|of|that|to|for|from|as|by|you|i|we)\b.*$/i, '').trim() || null;
  };
  const kindOf = (text) => {
    const clean = text.replace(/\s+and\s+(?:do not|don'?t)\b.*$/i, '');
    const mine = TEST_WORDS.test(clean) ? 'test' : SHOT_WORDS.test(clean) ? 'screenshot' : 'step';
    return { kind: mine, text: clip(clean) };
  };
  // "Add the migration, the route and controller action, and a test for each rule" is one verb over a list of deliverables: one item each
  const LIST_VERB = /^(add|create|write|build|include|make|put|update|fix|bump|install)\s+(.+)$/i;
  const deliverables = (text) => {
    const m = LIST_VERB.exec(text);
    if (!m || !text.includes(',') || /[:(]/.test(text)) return null;
    const pieces = m[2].split(/\s*,\s*(?:and\s+)?|\s+and\s+/).map((x) => x.trim().replace(/^(?:and|then)\s+/i, '')).filter(Boolean);
    return pieces.length >= 2 && pieces.every((x) => x.split(/\s+/).length >= 2) ? pieces.map((x) => `${m[1]} ${x}`) : null;
  };
  const asEach = (text) => { // "check the page as a member and as an admin": one check per role
    const m = /^(.*?)\s+(as an? [\w-]+)\s+and\s+(as an? [\w-]+)$/i.exec(text);
    return m ? [`${m[1]} ${m[2]}`, `${m[1]} ${m[3]}`] : null;
  };
  const addFrom = (text) => {
    const many = deliverables(text) ?? asEach(text);
    if (many) { for (const one of many) addFrom(one); return; }
    const first = kindOf(text);
    push(first);
    const noun = inventoryNoun(text);
    if (noun) push({ kind: 'inventory', text: `List every ${noun} found (where, which kind)`, source: clip(text) });
  };
  for (const raw of latest.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const marker = /^(?:\d+[.)]|[-*•])\s+(.+)$/.exec(line);
    if (marker) { addFrom(marker[1]); continue; }
    for (const sentence of line.split(/(?<=[.!?])\s+(?=[A-Z0-9])/)) {
      // v0.1.21: "Anything that needs the owner's approval, list separately and do not act on" is one instruction: splitting it left the fragment "list separately"
      if (WHOLE_CLAUSE.test(sentence.trim()) && sentence.includes(',')) { push({ kind: 'step', text: clip(sentence.trim().replace(/[.!?]+$/, '')) }); continue; }
      for (let part of sentence.split(SPLIT)) {
        part = part.trim().replace(/^(?:and|then|also|please|now|first|next|finally)\s+/i, '').replace(/[.!?]+$/, '').trim();
        if (part.length < 6 || NEGATIVE.test(part) || !VERB_AT_START.test(part)) continue;
        addFrom(part);
      }
    }
  }
  const out = namedOutputs(list.join('\n'));
  for (const f of out.files) push({ kind: 'output', text: `Save ${f}`, path: f });
  // a folder the person called a folder is a demand; any other name is one only if it exists in the work folder (as with fixes-0120's check), so `maybe`
  for (const f of out.folders) push({ kind: 'output', text: `Save files in ${f}/`, path: `${f}/`, folder: true, ...((out.sure ?? []).includes(f) ? {} : { maybe: true }) });
  return items;
}

/** @returns {object[]} checklist items for this reply (built once) */
export function buildChecklist(ctx) {
  if (asksNoTools(String((ctx.typed ?? []).at(-1) ?? ''))) { ctx.state.noTools = true; return []; } // v0.1.21: the caller sends no tools and carries no open steps for this message
  if (ctx.workMode !== 'code') return [];
  return extractChecklist(ctx.typed);
}

const plannable = (items) => items.filter((i) => i.kind !== 'output');
/** @returns {null | 'update_tasks'} the tool to force on round 0 (only where the provider supports tool_choice) */
export function firstToolChoice(ctx) {
  const items = ctx.state.checklist ?? [];
  const b = bucket(ctx);
  if (b.forced || ctx.permissionMode === 'plan' || (ctx.state.tasks ?? []).length) return null;
  if (items.length >= 2 || items.some((i) => i.kind === 'inventory')) { b.forced = true; return 'update_tasks'; }
  return null;
}

const covers = (step, item) => item.path ? norm(step.text).includes(norm(item.path.replace(/\/$/, '').split('/').pop())) : item.kind === 'inventory' ? overlap(item.text.replace(/^List every /, ''), step.text) >= 0.5 && /\b(list|inventory|find|collect|every|all)\b/i.test(step.text) : overlap(item.text, step.text) >= 0.5;
const looksListed = (text, wroteSince) => /:\s*\S/.test(text) || (String(text).match(/,/g) ?? []).length >= 2 || wroteSince;

/** The step of the list we already showed that a step in the model's list is: same words, one the prefix of the other, mostly the same words, else the same place in a list of the same length. */
function findPrev(prev, step, index, count, used) {
  const n = norm(step.text);
  const free = (j) => !used.has(j);
  let j = prev.findIndex((p, k) => free(k) && norm(p.text) === n);
  if (j >= 0) return j;
  j = prev.findIndex((p, k) => { if (!free(k)) return false; const q = norm(p.text); const [short, long] = q.length <= n.length ? [q, n] : [n, q]; return short.length >= 8 && long.startsWith(short); });
  if (j >= 0) return j;
  j = prev.findIndex((p, k) => free(k) && Math.max(overlap(p.text, step.text), overlap(step.text, p.text)) >= 0.6);
  if (j >= 0) return j;
  // same place in a list of the same length, and at least a word or two in common (a wholly different text is a different step)
  return prev.length === count && free(index) && Math.max(overlap(prev[index].text, step.text), overlap(step.text, prev[index].text)) >= 0.2 ? index : -1;
}

/** @returns {{ args: object } | { error: string }} */
export function taskUpdate(ctx, args) {
  if (!Array.isArray(args?.tasks)) return { args };
  const b = bucket(ctx);
  const prev = ctx.state.tasks ?? [];
  if (!prev.length) b.ranAtPlan ??= b.ran;
  // v0.1.21: a step the model shortened or reworded is the same step: it keeps our wording; a step Bunny ticked from evidence stays ticked
  const used = new Set();
  const given = cleanTasks(args?.tasks);
  const next = given.map((n, i) => {
    const j = prev.length ? findPrev(prev, n, i, given.length, used) : -1;
    if (j < 0) return n;
    used.add(j);
    const p = prev[j];
    return { ...n, text: p.text, ...(b.evDone?.has(norm(p.text)) ? { done: true, state: 'done' } : {}) };
  });
  const reason = clip(args?.reason, 200);
  const hasReason = reason.length >= 4;
  const items = plannable(ctx.state.checklist ?? []);

  if (prev.length && !hasReason) {
    const lost = [];
    for (const p of prev) {
      const same = next.find((n) => norm(n.text) === norm(p.text));
      if (!same) lost.push(`"${clip(p.text, 60)}"`);
      else if (p.done && !same.done) lost.push(`"${clip(p.text, 60)}" (it was done)`);
    }
    if (lost.length) return { error: `ERROR: you removed, reworded or reopened a step the person already sees: ${lost.slice(0, 3).join(', ')}. Next step: send the list again with that step unchanged, or add a "reason" to update_tasks saying why it changed.` };
  }

  // a step turned done needs work behind it: a tool ran since it became doing (or since it was first shown); a list step needs the list
  for (const step of next) {
    const key = norm(step.text);
    if (b.doingAt[key] === undefined) { b.doingAt[key] = prev.length ? (b.lastUpdate ?? 0) : b.tools; b.wroteAt[key] = prev.length ? (b.lastUpdateWrites ?? 0) : b.written.length; } // first time this step is seen: in a later update, work counts from the previous update_tasks
    const was = prev.find((p) => norm(p.text) === key);
    if (step.state === 'doing' && was && was.state !== 'doing') { b.doingAt[key] = b.tools; b.wroteAt[key] = b.written.length; }
    if (step.state === 'done' && !(was?.done)) {
      const item = items.find((i) => i.kind === 'inventory' && covers(step, i));
      const carried = ctx.workMode !== 'code' || (!was && !prev.length); // Chat mode has no tools to show work with // first update of the reply: a list carried from an earlier reply, or work done before the list. In a later update a new step that is already done needs a tool since the last update_tasks
      if (!carried && b.tools <= b.doingAt[key] && (b.refused[key] ?? 0) < 2) { b.refused[key] = (b.refused[key] ?? 0) + 1; return { error: `ERROR: step "${clip(step.text, 60)}" has no work behind it yet. Next step: do it with a tool (read, run, write), then mark it done.` }; }
      if (item && !looksListed(step.text, b.written.length > (b.wroteAt[key] ?? 0)) && (b.refused[`l:${key}`] ?? 0) < 2) {
        b.refused[`l:${key}`] = (b.refused[`l:${key}`] ?? 0) + 1;
        return { error: `ERROR: "${clip(step.text, 60)}" is not done until the list exists. Next step: put the list in the step text ("${clip(item.text, 40)}: a, b, c") or save it to a file, then mark it done.` };
      }
    }
  }
  // nothing from the person's request may fall out of the plan: what the model left out is added back, as a step the person can see
  const merged = [...next];
  const wide = items.length >= 2 || items.some((i) => i.kind === 'inventory'); // a one-item request was not forced a plan: the model's own steps need not mirror it
  for (const item of wide ? items : []) {
    if (merged.some((s) => covers(s, item))) continue;
    if (merged.length >= MAX_TASKS) break;
    merged.push({ text: clip(item.text, 160), done: false, state: 'todo' });
    b.doingAt[norm(item.text)] = b.tools; b.wroteAt[norm(item.text)] = b.written.length;
  }
  b.lastUpdate = b.tools; b.lastUpdateWrites = b.written.length;
  return { args: { ...args, tasks: merged } };
}

const PATH_IN = /(?:^|[\s"'`(])((?:[\w.-]+\/)*[\w.-]+\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,6})(?=$|[\s"'`),.;:])/gi;
const WRITE_VERB = /\b(?:write|save|create|make|put|produce|generate|draft|add|update|fix|edit|change|record|build|rewrite|append)\b/i;
const READ_VERB = /\b(?:read|open|look at|review|go through|inspect|examine|study|check out)\b/i;
const RUN_VERB = /\b(?:run|execute|re-?run)\b|\btests?\b/i;
const AGAIN = /\b(?:again|re-?run|once more|second time)\b/i;
const stem = (p) => String(p).replace(/\\/g, '/').split('/').pop().replace(/\.[^.]*$/, '').toLowerCase();
const sameFile = (a, b) => { const x = String(a).replace(/\\/g, '/').toLowerCase(); const y = String(b).replace(/\\/g, '/').toLowerCase(); return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`); };

/** Does Bunny's own record show this step is done? (a file it names was written and is on disk, or read; a command ran; a note was saved; the person was asked) */
function evidenceDone(ctx, b, step) {
  const text = String(step.text ?? '');
  const paths = [...text.matchAll(PATH_IN)].map((m) => m[1]);
  const onDisk = (p) => { if (!ctx.root) return true; try { return nonEmptyFile(join(ctx.root, p)); } catch { return false; } };
  if (paths.length && WRITE_VERB.test(text)) return paths.every((p) => b.written.some((w) => sameFile(w, p)) && onDisk(p));
  if (READ_VERB.test(text)) {
    if (paths.length) return paths.every((p) => b.readFiles.some((r) => sameFile(r, p)));
    const lower = text.toLowerCase();
    return b.readFiles.some((r) => stem(r).length >= 3 && new RegExp(`\\b${stem(r).replace(/[^a-z0-9]/g, '.')}`).test(lower));
  }
  if (/screenshot/i.test(text)) return b.shots > 0;
  if (/\b(?:remember|save a note|note down|keep a note|save .{0,20}\bnote)\b/i.test(text)) return (b.noted ?? 0) > 0;
  if (/^\s*ask\b|\bask (?:the person|me|them|the user)\b/i.test(text)) return (ctx.state.asked ?? []).length > 0;
  if (RUN_VERB.test(text) && !paths.length) return b.ran >= (b.ranAtPlan ?? 0) + (AGAIN.test(text) ? 2 : 1);
  return false;
}

/**
 * v0.1.21: tick the steps Bunny's own record shows done, so a model that never calls update_tasks still has a true checklist, and nothing is nudged or noted that is already done.
 * @returns {boolean} true when a step changed (ctx.state.tasksTicked is set for the caller to show the list)
 */
export function tickFromEvidence(ctx) {
  const tasks = ctx.state.tasks ?? [];
  if (!tasks.length) return false;
  const b = bucket(ctx);
  b.evDone ??= new Set();
  let changed = false;
  const next = tasks.map((t) => {
    if (t.done || !evidenceDone(ctx, b, t)) return t;
    b.evDone.add(norm(t.text)); changed = true;
    return { ...t, done: true, state: 'done' };
  });
  if (changed) { ctx.state.tasks = cleanTasks(next); ctx.state.tasksTicked = true; }
  return changed;
}

const walkFor = (root, base, depth = 0) => {
  const hits = [];
  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return hits; }
  for (const e of entries) {
    if (e.isFile() && e.name.toLowerCase() === base.toLowerCase()) hits.push(join(root, e.name));
    else if (e.isDirectory() && depth < 3 && !/^(?:node_modules|\.git)$/.test(e.name)) hits.push(...walkFor(join(root, e.name), base, depth + 1));
  }
  return hits;
};

const nonEmptyFile = (full) => { try { const s = statSync(full); return s.isFile() && s.size > 0; } catch { return false; } };
const filesUnder = (dir, depth = 0) => {
  let n = 0;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) { if (e.isFile() && nonEmptyFile(join(dir, e.name))) n += 1; else if (e.isDirectory() && depth < 3) n += filesUnder(join(dir, e.name), depth + 1); }
  return n;
};

/** What is still missing, in plain words: named outputs on disk at the literal path, then the items the plan did not carry through. */
export function gaps(ctx) {
  tickFromEvidence(ctx); // nothing is reported missing that Bunny's own record shows done
  const out = [];
  const b = bucket(ctx);
  const root = ctx.root;
  const all = ctx.state.checklist ?? [];
  if (root) {
    const inside = (rel) => { const full = normalize(join(root, rel)); return full === root || full.startsWith(root.endsWith(sep) ? root : root + sep) ? full : null; };
    for (const item of all.filter((i) => i.kind === 'output')) {
      const full = inside(item.path);
      if (!full) continue;
      if (item.folder) { if (item.maybe && !existsSync(full)) continue; if (!existsSync(full) || filesUnder(full) === 0) out.push(`${item.path} has no file in it`); continue; }
      if (nonEmptyFile(full)) continue;
      const elsewhere = findElsewhere(root, item.path);
      out.push(elsewhere ? `you were asked for ${item.path}, you wrote ${elsewhere}` : existsSync(full) ? `${item.path} is empty` : `${item.path} does not exist`);
    }
  }
  const tasks = ctx.state.tasks ?? [];
  // no provider forces the tool (toolChoice false), or the model ignored it: the plan is still required, and asked for once here
  if (!tasks.length && ctx.permissionMode !== 'plan' && (plannable(all).length >= 2 || all.some((i) => i.kind === 'inventory'))) out.push('no plan was shown (call update_tasks with a step for each thing asked)');
  if (tasks.length) {
    const wide = plannable(all).length >= 2 || all.some((i) => i.kind === 'inventory'); // a one-item request was not forced a plan: the model's own steps need not mirror it
    for (const item of plannable(all)) {
      const step = tasks.find((s) => covers(s, item));
      if (!step && !wide) continue;
      if (!step) out.push(`no step for "${clip(item.text, 60)}"`);
      else if (!step.done) out.push(`step not done: "${clip(step.text, 60)}"`);
      else if (item.kind === 'test' && b.ran === 0) out.push(`"${clip(item.text, 60)}": no command was run`);
      else if (item.kind === 'screenshot' && b.shots === 0) out.push(`"${clip(item.text, 60)}": no screenshot was taken`);
    }
  }
  return [...new Set(out)];
}

/** @returns {{ nudge?: string, note?: string }} nudge: sent back to the model once; note: appended to the visible reply */
function checkGaps(ctx) {
  if (ctx.workMode !== 'code' || !(ctx.state.checklist ?? []).length) return {};
  const b = bucket(ctx);
  const left = gaps(ctx);
  if (!left.length) return {};
  // a file that is simply not there was already demanded once by the named-outputs check in app.js: it is not asked for twice, it is said in the note
  const askable = left.filter((g) => !/ (?:does not exist|is empty)$| has no file in it$/.test(g));
  if (!askable.length) return { note: `Bunny's check: not done: ${left.slice(0, 6).join('; ')}.` };
  if (!b.nudged) { b.nudged = true; return { nudge: `Before you finish, these from the request are not done: ${left.slice(0, 6).join('; ')}. Do them now, or say plainly under "Left:" what you could not do and why.` }; }
  return { note: `Bunny's check: not done: ${left.slice(0, 6).join('; ')}.` };
}

/** The end check, then (piece G) the line saying which addresses were really read, once, with the note. */
export function finishCheck(ctx) {
  const r = checkGaps(ctx);
  if (r.nudge) return r;
  const line = typeof research.sourcesLine === 'function' ? research.sourcesLine(ctx) : '';
  if (!line) return r;
  const b = bucket(ctx);
  if (b.sourcesShown) return r;
  b.sourcesShown = true;
  return { ...r, note: r.note ? `${r.note}\n${line}` : line };
}
