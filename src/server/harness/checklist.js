/**
 * v0.1.20 piece B: a checklist built IN CODE from what the person typed, a forced first plan, step identity and evidence, and an end check against the disk.
 * The model proposes; this checks. Nothing here asks the model to be careful: a wrong step gets a corrective `ERROR: ... Next step: ...`, a gap at the end gets one nudge and then a visible note.
 *
 * Scratch for this piece lives in ctx.state.b: { tools, written, readFiles, ran, shots, doingAt, refused, forced, nudged }.
 */
import { existsSync, readdirSync, statSync, opendirSync } from 'node:fs';
import { join, normalize, resolve, sep } from 'node:path';
import { cleanTasks, MAX_TASKS } from '../agentTools.js';
import { findElsewhere, namedOutputs } from '../namedOutputs.js';
import { endCheckApplies, endCheckText, unsupportedValues } from './endCheck.js'; // v0.1.23 C
import { isOff } from './switches.js';
import * as research from './research.js'; // sourcesLine exists once piece G is merged; until then it is absent and nothing is added

const VERBS = 'add|write|run|check|save|list|make|build|create|fix|bump|produce|test|compare|read|put|screenshot|tell|confirm|follow|give|update|install|set up|ask|audit|look|go through|find|redesign|mark|explain|answer|summari[sz]e|extract|report|export|generate|document|review|verify|open|start|use|change|rename|remove|delete|move|copy|show|set|search|collect|scan|download|fetch|compile|draw|design|implement|refactor|migrate|deploy|publish|clean|merge|plan|prepare|record|note|keep';
const VERB_AT_START = new RegExp(`^(?:${VERBS})\\b`, 'i');
const SPLIT = new RegExp(`,\\s*(?:and\\s+)?(?:then\\s+)?(?=(?:${VERBS})\\b)|\\s+and\\s+(?=(?:${VERBS})\\b)|;\\s*|\\s+(?:and then|and also|then|also|after that|finally)\\s+(?=(?:${VERBS})\\b)`, 'i');
const NEGATIVE = /^(?:do not|don'?t|never|no |without|please do not|you (?:must|should) not|anything that|if )/i;
// v0.1.21 review: only an instruction aimed at Bunny for this message: it starts a sentence or clause ("Do not use any tools.", "Answer without tools.", "..., no tools."). A tool in a topic ("works without any tools installed", "kids who have no tools") is not one.
const NO_TOOLS_CLAUSE = [
  /^(?:please\s+)?(?:just\s+)?(?:do not|don'?t|dont)\s+(?:use|using|call|calling)\s+(?:any\s+|the\s+|your\s+)?tools?\b/i,
  /^(?:please\s+)?(?:do not|don'?t|dont)\s+read\s+any\s+files\b/i,
  /^(?:please\s+)?(?:answer|reply|respond|explain|say|tell me)\b[^.!?\n]{0,50}\bwithout\s+(?:using\s+)?(?:any\s+|the\s+|your\s+)?tools?(?=\s*(?:[.!,;]|$|\b(?:just|and|please|for|here|this|now)\b))/i,
  /^(?:please\s+)?(?:with\s+)?no tools\b/i,
  /\b(?:answer|reply|respond|explain)\b[^.!?\n]{0,60}[,;]\s*(?:and\s+)?(?:with\s+)?no tools[.!]*\s*$/i,
];
/** Did the person ask for an answer with no tools? ("do not use any tools", "answer without tools") */
export const asksNoTools = (text) => String(text ?? '').split(/(?<=[.!?])\s+|\r?\n|;\s+/).some((clause) => { const c = clause.trim().replace(/^(?:and|but|also|so|now|then)\s+/i, ''); return NO_TOOLS_CLAUSE.some((re) => re.test(c)); });
const WHOLE_CLAUSE = /^(?:anything|whatever|everything|any\s+\w+|each\s+\w+|every\s+\w+)\s+(?:that|which|where)\b/i;
const INVENTORY = /\b(?:all|every|each)\s+(?:the\s+|of\s+the\s+|of\s+your\s+|your\s+|its\s+)?([a-z][\w-]*(?:\s+[a-z][\w-]*){0,2})/i;
const INVENTORY_NOT = new Set(['it', 'them', 'this', 'that', 'time', 'way', 'other', 'one', 'of', 'the', 'my', 'your', 'our', 'its', 'at', 'in', 'on', 'for', 'and', 'or', 'to', 'with', 'by', 'from', 'day', 'once', 'over', 'around', 'along', 'these', 'those', 'step', 'steps', 'cell', 'cells', 'row', 'rows', 'column', 'columns', 'line', 'lines']);
const QUANT_AFTER_PREP = /\b(?:for|on|of|at|to|in|per|from|with|by|about|after|before)\s+(?:all|every|each)\b/i;
const TEST_WORDS = /\brun (?:the |its |all |your )?(?:tests?|test suite|checks?)\b/i;
const SHOT_WORDS = /\bwith screenshots?\b|\b(?:take|capture|save)\s+(?:a\s+|the\s+|some\s+)?screenshots?\b|\bscreenshots? at\b/i;
const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'then', 'also', 'its', 'your', 'you', 'are', 'was', 'any', 'all', 'one', 'out', 'has', 'have', 'each', 'every', 'what', 'when', 'where', 'which', 'who', 'how', 'can', 'will', 'not', 'but', 'use', 'make']);

const words = (text) => [...new Set(String(text ?? '').toLowerCase().match(/[a-z0-9][a-z0-9_.-]{2,}/g) ?? [])].filter((w) => !STOP.has(w));
const overlap = (a, b) => { const A = words(a); const B = new Set(words(b)); return A.length ? A.filter((w) => B.has(w)).length / A.length : 0; };
const jaccard = (a, b) => { const A = new Set(words(a)); const B = new Set(words(b)); const both = [...A].filter((w) => B.has(w)).length; const all = new Set([...A, ...B]).size; return all ? both / all : 0; };
const clip = (s, n = 140) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const bucket = (ctx) => (ctx.state.b ??= { tools: 0, written: [], readFiles: [], ran: 0, shots: 0, doingAt: {}, wroteAt: {}, refused: {}, forced: false, nudged: false, noted: 0, evDone: new Set(), readSeen: {} });
const norm = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * v0.1.23 B1: runs ended with "Bunny's check: not done: step not done: ..." for steps that were never a job of their own.
 * A step is one of three kinds, decided from its words alone, and when in doubt it is a step:
 *   'way'    only asks for a manner: keep / stay / be, or make it / them / everything, followed by a quality word and nothing else ("Keep it neutral", "Be brief", "Make it concise").
 *            Nothing to prove; never reported, not added to the plan. A countable thing ("Make three pages", "Make every page responsive") is never one;
 *   'answer' the reply IS the work (tell, explain, describe, say, answer, report, summarise, list: no file name in it): judged on the closing reply, see answeredBy();
 *   null     an action: as before.
 */
const NO_PATH = (t) => !/(?:[\w.-]+\/)*[\w.-]+\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,6}\b/i.test(t);
const QUALITY = '(?:fair|short|brief|simple|clear|concise|polite|neutral|balanced|friendly|plain|honest|consistent|readable|tidy|minimal|formal|informal|professional|kind|respectful|calm|careful)';
const WAY = new RegExp(`^(?:(?:keep|stay|be)\\s+(?:(?:it|them|this|that|things|everything|the\\s+\\w+|your\\s+\\w+|my\\s+\\w+)\\s+)?|make\\s+(?:it|them|everything)\\s+)${QUALITY}(?:(?:\\s*,\\s*|\\s+and\\s+)${QUALITY})*\\s*$`, 'i');
const ANSWER_START = /^(?:tell|explain|describe|say|answer|report|summari[sz]e|list)\b/i;
export function stepKind(text) {
  const t = String(text ?? '').trim().replace(/^(?:and|then|also|please|now|finally)\s+/i, '').replace(/[.!]+$/, '');
  if (!t || !NO_PATH(t)) return null;
  if (WAY.test(t)) return 'way';
  if (ANSWER_START.test(t) && !REAL_JOB.test(t) && !pureProhibition(t) && !/^list\s+(?:the\s+)?(?:files?|folders?|director(?:y|ies)|contents?)\b/i.test(t)) return 'answer'; // "List files in repo/" is a tool action, not an answer
  return null;
}
// a list is bullets, numbered lines, or lines/parts, and each item must itself hold something concrete (a number, a file name or path, an identifier, quoted text): "a, b and c" of plain words is not a list of findings
const itemHolds = (x, step) => { const low = String(step).toLowerCase(); return (String(x).match(CONCRETE) ?? []).some((c) => !low.includes(c.toLowerCase())); };
const listItems = (reply, step = '') => {
  const lines = String(reply).split(/\r?\n/);
  const bullets = lines.filter((l) => /^\s*(?:[-*\u2022]|\d+[.)])\s+\S/.test(l));
  if (bullets.length) return bullets.filter((l) => itemHolds(l, step)).length;
  const plain = lines.filter((l) => l.trim().length > 1);
  if (plain.length >= 2 && plain.every((l) => itemHolds(l, step))) return plain.length; // one finding per line
  return Math.max(0, ...lines.map((l) => { const parts = l.replace(/^[^:]*:\s*/, '').split(/\s*(?:;|,|\band\b)\s*/).filter((x) => x.trim().length > 1); return parts.length >= 3 && parts.every((x) => itemHolds(x, step)) ? parts.length : 0; }));
};
// a sentence that says where the work was put ("saved to out/a.md", "wrote src/b.js", "created c.txt"): its file name is not an answer, whatever the step asks
const SAVED_TO = /\b(?:saved?|wrote|written|created?|stored?|exported|put)\b[^.!?\n]*[\w-]+\.[a-z]{1,5}\b/i;
const NOT_AN_ANSWER = /\b(?:could not|couldn't|can't|cannot|unable|not able|nothing was|nothing to|nothing has|no changes)\b/i;
// something concrete: a number, a file name or path, an identifier (camelCase, snake_case, dotted), or text in quotes or backticks
const CONCRETE = /\b\d+(?:[.,:]\d+)*\b|[\w-]+\.[a-z]{1,5}\b|[\w-]+\/[\w./-]+|\b[a-z]+[A-Z]\w*\b|\b\w+_\w+\b|`[^`]+`|"[^"]{2,}"|\u201c[^\u201d]{2,}\u201d/g;
/**
 * Is an 'answer' step answered by the closing reply? Three answers: true (answered), false (left out), null (cannot tell: no judgement, nothing is reported, nothing is ticked).
 *   - the Changed:/Checked:/Left: labels and Bunny's own lines are taken out first, and so is every sentence that says it could not, was unable, or that nothing was done or found: those are not an answer;
 *   - what is left must be more than a bare word or two ("Done."), unless it holds something concrete, or the step is left out (false); a short reply is otherwise judged like any other;
 *   - it must hold something concrete (a number, a file name or path, an identifier, quoted text) that the step's own words do not contain; a list step needs two or more items (bullets, numbers, or a line of three parts) as well, one item or none is left out;
 *   - prose with nothing concrete in it ("The release word is the owner's") is null: a true short answer looks like that, and Bunny cannot tell it from a left-out one;
 *   - a step with "if" in it is never judged: whether anything did not fit is a fact only the model knows, and a reply that says nothing about it may be right.
 */
export function answeredBy(replyText, stepText) {
  if (replyText === undefined || replyText === null) return null;
  const step = String(stepText ?? '');
  if (/\bif\b/i.test(step)) return null;
  const body = String(replyText).replace(/^\s*(?:Changed|Checked|Left|Need)\s*:\s*/gim, '').replace(/Bunny's check:[^\n]*/g, '')
    .split(/(?<=[.!?])\s+|\r?\n/).filter((x) => x.trim() && !NOT_AN_ANSWER.test(x)).join('\n').trim();
  if (!body) return false; // nothing left once the labels and the "could not" sentences are taken out
  const stepLow = step.toLowerCase();
  const concreteBody = body.split('\n').filter((x) => !SAVED_TO.test(x)).join('\n');
  const concrete = (concreteBody.match(CONCRETE) ?? []).filter((c) => !stepLow.includes(c.toLowerCase()));
  // review fix (MEDIUM): a SHORT reply is judged like any other (a short true answer such as "The total is 1,545.10." holds something concrete); only a bare word or two with nothing concrete ("Done.") is no answer
  if (!concrete.length && body.replace(/[^\w\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2).length < 3) return false;
  const isList = /^list\b/i.test(step.trim());
  if (isList && listItems(concreteBody, step) < 2) return false;
  if (concrete.length) return true;
  return null;
}

/**
 * Items from the person's own typed words. `typed` is the messages, oldest first: steps and inventories come from the LATEST one (the current request); named outputs from all of them.
 * @returns {{ id: string, kind: 'step'|'inventory'|'test'|'screenshot'|'output', text: string, path?: string }[]}
 */
export function extractChecklist(typed) {
  const list = (Array.isArray(typed) ? typed : []).map((t) => String(t ?? '')).filter(Boolean);
  if (!list.length) return [];
  const latest = list.at(-1);
  if (asksNoTools(latest)) return [];
  const items = [];
  const seen = new Set();
  const push = (item) => { if (item.kind === 'step' && stepKind(item.text) === 'way') return; /* v0.1.23 B1: only says how the work is done: not a step */ const key = `${item.kind}:${norm(item.path ?? item.text)}`; if (!seen.has(key) && items.length < 12) { seen.add(key); items.push({ id: `c${items.length + 1}`, ...item }); } };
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
      const pieces = sentence.split(SPLIT);
      for (let [pi, part] of pieces.entries()) {
        // "Ask me questions one at a time, and when you have enough, write a spec": the "when you have enough" belongs to the next step, not to this one
        if (pi < pieces.length - 1) part = part.replace(/,?\s+and\s+(?:when|once|if|after|until|as soon as)\b[^,]*$/i, ''); // needs the "and": "deploy when the build is green" keeps its condition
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
  return null; // v0.1.23 A1: a list is never forced; the model keeps one when it wants to, and the harness keeps the record
}

const covers = (step, item) => item.path ? norm(step.text).includes(norm(item.path.replace(/\/$/, '').split('/').pop())) : item.kind === 'inventory' ? overlap(item.text.replace(/^List every /, ''), step.text) >= 0.5 && /\b(list|inventory|find|collect|every|all)\b/i.test(step.text) : overlap(item.text, step.text) >= 0.5;
const looksListed = (text, wroteSince) => /:\s*\S/.test(text) || (String(text).match(/,/g) ?? []).length >= 2 || wroteSince;

/** The step of the list we already showed that a step in the model's list is: same words, one the prefix of the other, or mostly the same words (Jaccard 0.6). */
function findPrev(prev, step, index, count, used) {
  const n = norm(step.text);
  const free = (j) => !used.has(j);
  let j = prev.findIndex((p, k) => free(k) && norm(p.text) === n);
  if (j >= 0) return j;
  j = prev.findIndex((p, k) => { if (!free(k)) return false; const q = norm(p.text); const [short, long] = q.length <= n.length ? [q, n] : [n, q]; return short.length >= 8 && long.startsWith(short); });
  if (j >= 0) return j;
  return prev.findIndex((p, k) => free(k) && jaccard(p.text, step.text) >= 0.6); // v0.1.21 review: no match by place in the list: a different step is a different step
}

/** @returns {{ args: object } | { error: string }} */
export function taskUpdate(ctx, args) {
  if (!Array.isArray(args?.tasks)) return { args };
  const b = bucket(ctx);
  const prev = ctx.state.tasks ?? [];
  if (!prev.length) { b.ranAtPlan ??= b.ran; b.testsAtPlan ??= b.tests ?? 0; b.cmdsAtPlan ??= (b.cmds ?? []).length; }
  // v0.1.21: a step the model shortened or reworded is the same step: it keeps our wording; a step Bunny ticked from evidence stays ticked
  const used = new Set();
  const given = cleanTasks(args?.tasks);
  const next = given.map((n, i) => {
    const j = prev.length ? findPrev(prev, n, i, given.length, used) : -1;
    if (j < 0) return n;
    used.add(j);
    const p = prev[j];
    const exact = norm(p.text) === norm(n.text);
    // a reworded step claimed done must pass the evidence rule against OUR text; otherwise it stays as it was
    if (!exact && n.done && !p.done && !evidenceDone(ctx, b, p)) return { ...n, text: p.text, done: false, state: p.state === 'done' ? 'todo' : p.state };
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
    // a step the person already sees is never lost to a rewrite: it is kept silently with its wording and mark (no error, no request to send the list again)
    if (lost.length) { for (const k of prev.keys()) { const p = prev[k]; if (!next.some((n) => norm(n.text) === norm(p.text))) { const i = Math.min(k, next.length); if (next.length < MAX_TASKS) next.splice(i, 0, { ...p }); } else if (p.done) { const n = next.find((x) => norm(x.text) === norm(p.text)); if (n && !n.done) { n.done = true; n.state = 'done'; } } } }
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
    (b.bunnyMade ??= new Set()).add(norm(clip(item.text, 160))); // a step Bunny itself made from the request's own sentence (the model did not write it)
    b.doingAt[norm(item.text)] = b.tools; b.wroteAt[norm(item.text)] = b.written.length;
  }
  b.lastUpdate = b.tools; b.lastUpdateWrites = b.written.length;
  return { args: { ...args, tasks: merged } };
}

const PATH_IN = /(?:^|[\s"'`(])((?:[\w.-]+\/)*[\w.-]+\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,6})(?=$|[\s"'`),.;:])/gi;
const WRITE_VERB = /\b(?:write|save|create|make|put|produce|generate|draft|add|update|fix|edit|change|record|build|rewrite|append)\b/i;
// v0.1.23: a DELIVERY verb opens the step ("Report in out/r.md", "Summarise the failures in out/r.md"): a file it names that Bunny wrote counts like a write. Only as the step's verb (at its start), never a noun ("the log", "the list", "a note").
const DELIVERY_VERB = /^\s*(?:(?:then|now|please|also|finally)\s+)*(?:report|write up|document|summari[sz]e|log|note|list|record|output|deliver|publish|export)\b/i;
const DELIVERY_DEMAND = /\b(?:every|each|all|per)\s+\S/i; // "Report every failure ...": what the file holds is asked for, the file existing is not proof
const DELIVERY_READ = /\b(?:read|look at|review|go through|inspect|examine|study|check out)\b|\bopen\s+(?:the |a |each |every |all |these |those )?(?:files?|folders?|documents?|pages?|logs?|notes?|readme)\b/i; // "open items" is a noun here, "open the file" is a read
const writesFile = (text) => WRITE_VERB.test(text) || (DELIVERY_VERB.test(text) && !DELIVERY_READ.test(text)); // a delivery verb counts only with no read verb in the step: "List the files you read in out/x.md" is a read step as before
const demandIn = (text) => CLAUSE.exec(text) ?? (DELIVERY_VERB.test(text) && !WRITE_VERB.test(text) ? DELIVERY_DEMAND.exec(text) : null);
const READ_VERB = /\b(?:read|open|look at|review|go through|inspect|examine|study|check out)\b/i;
const RUN_STEP = /^\s*(?:(?:then|now|please|also|finally)\s+)*(?:run|execute|re-?run)\b/i;
const OPTIONAL_RUN = /\b(?:anything|whatever|any\b[^.]{0,20}\byou (?:need|want|like)|if (?:you )?(?:need|needed|want|like)|as needed|optional(?:ly)?|should you)\b|^\s*(?:(?:then|now|please|also|finally)\s+)*(?:run|execute)\s+(?:them|it|those|that|this|these)\b/i; // an optional run, or one with no thing named: not judged
const TESTS_STEP = /\b(?:tests?|test suite|checks?)\b/i;
const SECOND_ACTION = /(?:\band|\bthen|,)\s+(?:fix|repair|update|change|edit|write|rewrite|add|correct|patch|remove|delete)\b/i; // a second job in the same step that needs a change
const RUN_FILLER = new Set(['run', 'execute', 'rerun', 'the', 'script', 'command', 'again', 'once', 'more', 'then', 'also', 'please', 'with', 'and', 'for', 'our', 'your']);
const LOOKS = /\b(?:describe|layout|design|colou?rs?|looks?|appearance|visual|style|font|spacing|icons?)\b/i;
const CLAUSE = /\b(?:that|which|where|with|containing|including|listing|showing|giving|so that)\s+\S/i;
const AGAIN = /\b(?:again|re-?run|once more|second time)\b/i;
const stem = (p) => String(p).replace(/\\/g, '/').split('/').pop().replace(/\.[^.]*$/, '').toLowerCase();
const sameFile = (a, b) => { const x = String(a).replace(/\\/g, '/').toLowerCase(); const y = String(b).replace(/\\/g, '/').toLowerCase(); return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`); };

/** Does one of these commands (clean finishes, the invoking part only) match a "run X" step: it names the file, or shares a word with it; a step with no content word takes any command. */
function runMatches(text, paths, cmds) {
  if (paths.length) return paths.some((p) => cmds.some((c) => c.includes(String(p).replace(/\\/g, '/').split('/').pop().toLowerCase())));
  const content = words(text).map((w) => w.replace(/[^a-z0-9]/g, '')).filter((w) => w.length >= 3 && !RUN_FILLER.has(w));
  if (!content.length) return cmds.length > 0;
  return cmds.some((c) => content.some((w) => c.includes(w.slice(0, 5))));
}

/** The failed command a "run X" step (not about tests) was run with, or null: the end check says it was run and failed, instead of "not done". */
function failedRunFor(b, step) {
  const text = String(step.text ?? '');
  if (!RUN_STEP.test(text) || TESTS_STEP.test(text)) return null;
  const paths = [...text.matchAll(PATH_IN)].map((m) => m[1]);
  const failed = (b.failedCmds ?? []).filter((f) => runMatches(text, paths, [f.cmd]));
  return failed.at(-1) ?? null;
}

/**
 * v0.1.22 (fix 6): a write step with NO file path ("Add one line to the board log saying you wrote it"). Judged only from Bunny's own record of SUCCESSFUL writes (b.okWrites).
 *  'done'   exactly one file in the folder fits the step's words, it has a success, and the step has no count, no second part, no clause and no remove verb;
 *  'silent' something was written (or a command may have written, or the chat already wrote/read the file) and the step could mean it: no tick, and no "not done";
 *  null     the rule does not apply, or nothing at all was written for it: the old answer ("not done") stands.
 */
const PATHLESS_WRITE = /^\s*(?:(?:then|now|please|also|finally)\s+)*(?:add|append|write|update|put|log|record|save|edit|change|fix|note|create)\b/i;
const REMOVE_VERB = /\b(?:delete|remove|drop|clear|erase|undo|revert|take out|strip|wipe)\b/i;
const COUNTED = /\b(?:two|three|four|five|six|seven|eight|nine|ten|\d+|several|multiple|many|both|all|every|each)\s+(?:\w+\s+){0,2}(?:lines?|entries|entry|rows?|items?|notes?|bullets?|tasks?|names?)\b/i;
const TEXT_FILE = /\.(?:md|markdown|txt|csv|tsv|json|html?|ya?ml|rst|log)$/i;
const OFFICE_FILE = /\.(?:docx|xlsx|pptx|pdf)$/i; // only a file Bunny itself made (make_office_file) counts: it is looked for among the successful writes, never in the folder
const sing = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const wordsOf = (f) => (String(f).split('/').pop().replace(/\.[^.]*$/, '').toLowerCase().match(/[a-z0-9]+/g) ?? []).map(sing);
function folderFiles(ctx, b) { // only when a write to a file of the target's name exists; entry by entry, capped, no dot folders or node_modules, once per tool count
  if (!ctx.root) return [];
  if (typeof ctx.canReadFile !== 'function') return null; // no read gate to ask: the folder is not walked
  if (b.fitCache?.at === b.tools) return b.fitCache.list;
  const list = []; let seen = 0;
  const walk = (dir, rel, depth) => {
    let d;
    try { d = opendirSync(dir); } catch { return true; }
    try {
      for (let e = d.readSync(); e; e = d.readSync()) {
        if ((seen += 1) > 2000) return false;
        if (e.name.startsWith('.') || e.name === 'node_modules') continue;
        if (!ctx.canReadFile(rel ? `${rel}/${e.name}` : e.name)) continue; // protected or hidden: not entered, not counted
        if (e.isDirectory()) { if (depth < 3 && walk(join(dir, e.name), rel ? `${rel}/${e.name}` : e.name, depth + 1) === false) return false; }
        else if (e.isFile() && TEXT_FILE.test(e.name)) list.push(rel ? `${rel}/${e.name}` : e.name);
      }
    } finally { d.closeSync(); }
    return true;
  };
  try { walk(ctx.root, '', 0); } catch { /* a partial list is only a shorter list */ }
  b.fitCache = { at: b.tools, list };
  return list;
}
const CUT_AT = /\b(?:that|which|with|saying|stating|noting|including|containing|listing|describing|about|for|because|so that)\b|:|\s[-–—]\s/i;
const ASKS_CONTENT = /\b(?:that|which|with|including|containing|listing|showing|giving|describing|about|so that)\b|:|\s[-–—]\s/i;
const NOT_PLAIN = /\b(?:at|by|under|inside|to|in|on|into)\b|['’]s\b|[,;&]|\b(?:and|also|plus|then)\b/i;
const GENERIC = new Set(['file', 'files', 'line', 'lines', 'it', 'them', 'this', 'that', 'one', 'folder', 'thing', 'things', 'item', 'items', 'entry', 'entries', 'row', 'rows', 'note', 'notes']);
const STRUCTURAL = new Set(['end', 'top', 'bottom', 'start', 'beginning', 'section', 'page', 'rest', 'middle']);
/**
 * The thing the step writes to: the word before of/from in the phrase after to/into/in/on (else after the verb), cut before a clause. "the end of the log" is log, "a summary of the log" is summary.
 * @returns {{ generic?: true, plain?: boolean, noun?: string, rest?: string }} generic: no usable noun (the rule does not apply); plain false: the phrase is not simple (never ticked)
 */
function targetNoun(text) {
  const head0 = text.replace(/^\s*(?:(?:then|now|please|also|finally)\s+)*/i, '');
  const cut = CUT_AT.exec(head0);
  const head = cut ? head0.slice(0, cut.index) : head0;
  const m = /\b(?:to|into|in|on)\s+(.+)$/i.exec(head);
  const phrase = m ? m[1] : head.replace(/^\s*\w+\s*/, '');
  if (NOT_PLAIN.test(phrase)) return { plain: false };
  const last = (t) => (t.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w !== 'file' && w !== 'files').at(-1);
  const [before, after] = phrase.split(/\b(?:of|from)\b/i);
  let noun = last(before ?? '');
  if (noun && STRUCTURAL.has(noun) && after) noun = last(after);
  if (!noun || noun.length < 2 || GENERIC.has(noun)) return { generic: true };
  return { plain: true, noun: sing(noun), rest: cut ? head0.slice(cut.index) : '' };
}
/** Could this command have written the file in question? Only when it names the target, has a wildcard or loop (target unknown), or redirects/tees/sets content with no readable file name. A redirect to another file does not count. */
function cmdSilences(c, noun) {
  const lc = String(c).toLowerCase();
  if (/\*|\bfor\s*\(|\bfor\s+\S+\s+in\b|\bforeach\s*\(|\bforeach-object\b|\bwhile\s*(?:\(|\[|read\b|true\b)/.test(lc)) return true; // a loop shape (the file is unknown), not the plain word "for" in a message
  if (noun && lc.replace(/[^a-z0-9]+/g, ' ').split(' ').map(sing).includes(noun)) return true;
  const cleaned = lc.replace(/\d?>&\d?/g, ' ').replace(/\b\d?>\s*(?:\/dev\/null|nul)\b/g, ' ');
  for (const m of cleaned.matchAll(/(?:>>?|\btee\b(?:\s+-a)?|\b(?:set|add)-content\b|\bout-file\b)\s*([^\s|;&<>]*)/g)) if (!m[1] || /^[-$(]/.test(m[1])) return true;
  return false;
}
function pathlessWrite(ctx, b, step) {
  const text = String(step.text ?? '');
  if (!PATHLESS_WRITE.test(text) || [...text.matchAll(PATH_IN)].length) return null;
  const t = targetNoun(text);
  if (t.generic) return null; // no noun to go by: today's answer, unchanged
  const ok = b.okWrites ?? [];
  const cmds = b.rawCmds ?? [];
  if (!t.plain) return ok.length > 0 || cmds.some((c) => cmdSilences(c, null)) ? 'silent' : null; // never ticked
  const rootN = ctx.root ? String(ctx.root).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase() : null;
  const rel = (x) => { const y = String(x).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase(); return rootN && y.startsWith(`${rootN}/`) ? y.slice(rootN.length + 1) : y; }; // the same path, not a file of the same name in another folder
  const matches = (f) => wordsOf(f).includes(t.noun);
  const okFiles = [...new Set(ok.map(rel).filter((f) => (TEXT_FILE.test(f) || OFFICE_FILE.test(f)) && matches(f)))];
  // readLog holds files READ as well as written: a file only read in an earlier turn also makes the step silent (fail-safe)
  const logged = rootN && ctx.readLog && typeof ctx.readLog.keys === 'function' && [...ctx.readLog.keys()].some((k) => { const y = String(k).replace(/\\/g, '/').toLowerCase(); return y.startsWith(`${rootN}/`) && matches(y); });
  const cmdS = cmds.some((c) => cmdSilences(c, t.noun));
  if (!okFiles.length) return cmdS || logged ? 'silent' : null; // no success for a file of that name: today's answer stands
  const others = folderFiles(ctx, b);
  if (others === null) return 'silent'; // no read gate: the folder cannot be compared, so the step is neither ticked nor called not done
  const same = new Set([...others.map(rel).filter(matches), ...okFiles]);
  const clean = !COUNTED.test(text) && !REMOVE_VERB.test(text) && !ASKS_CONTENT.test(t.rest) && !cmdS;
  return clean && same.size === okFiles.length ? 'done' : 'silent';
}

/** Does Bunny's own record show this step is done? (a file it names was written and is on disk, or read; a command ran; a note was saved; the person was asked) */
const FORBIDS = /\b(?:don['’]?t|do\s+not|never|leave|without|avoid|skip|except|keep\b[^.]{0,30}\b(?:as is|unchanged)|no\s+changes?)\b/i; // a step that says what NOT to do is never ticked by a record of doing
function evidenceDone(ctx, b, step) {
  const text = String(step.text ?? '');
  if (FORBIDS.test(text)) return false; // v0.1.23 A2: a false tick is worse than none
  const paths = [...text.matchAll(PATH_IN)].map((m) => m[1]);
  const onDisk = (p) => { if (!ctx.root) return true; if (hiddenHere(ctx, p)) return false; try { return nonEmptyFile(join(ctx.root, p)); } catch { return false; } };
  try { if (!paths.length && pathlessWrite(ctx, b, step) === 'done') return true; } catch { /* the record is never worth a failure */ }
  if (paths.length && writesFile(text)) {
    // review (LOW): in a step that opens with a DELIVERY verb only ("List the open items in board.md"), a file Bunny read and did not write is the SOURCE, an input, only when the step also has a read word ("open items"); "Log the result in CHANGELOG.md" still needs the write
    const wrote = (p) => (b.okWrites ?? []).some((w) => sameFile(w, p)); // v0.1.23 A2: a SUCCESSFUL write of that file, not a failed attempt
    const isInput = (p) => !WRITE_VERB.test(text) && READ_VERB.test(text) && !wrote(p) && (b.readFiles ?? []).some((r) => sameFile(r, p));
    const outs = paths.filter((p) => !isInput(p));
    if (!outs.length) return true;
    if (demandIn(text)) return false; // "write X that gives ...": the file existing is not proof that it does; the end check asks once (softWrites)
    return outs.every((p) => wrote(p) && onDisk(p));
  }
  if (READ_VERB.test(text) || (LOOKS.test(text) && paths.length)) {
    // a step about how something LOOKS is not done from the words recognised in a picture alone
    const sawOnlyWords = (r) => LOOKS.test(text) && (b.wordsOnly ?? []).some((w) => sameFile(w, r));
    const seen = (b.readFiles ?? []).filter((r) => !sawOnlyWords(r));
    if (paths.length) return paths.every((p) => seen.some((r) => sameFile(r, p)));
    const lower = text.toLowerCase();
    return seen.some((r) => stem(r).length >= 3 && new RegExp(`\\b${stem(r).replace(/[^a-z0-9]/g, '.')}`).test(lower));
  }
  if (/screenshot/i.test(text)) return b.shots > 0;
  if (/\b(?:remember|save a note|note down|keep a note|save .{0,20}\bnote)\b/i.test(text)) return (b.noted ?? 0) > 0;
  if (/^\s*ask\b|\bask (?:the person|me|them|the user)\b/i.test(text)) return (ctx.state.asked ?? []).length > 0 || (ctx.state.askedUnsure ?? 0) > 0; // an answer of "not sure yet" is still a question asked and answered
  if (RUN_STEP.test(text)) {
    if (SECOND_ACTION.test(text) && !(b.okWrites ?? []).length) return false; // "Run the tests and fix the failures": the run alone is half of it; the fix needs a successful write
    if (TESTS_STEP.test(text)) { // only a test runner whose output shows tests ran; "again" needs a run after a write that came after an earlier run
      if (AGAIN.test(text)) return (b.reruns ?? 0) > 0;
      return (b.tests ?? 0) > (b.testsAtPlan ?? 0);
    }
    return runMatches(text, paths, (b.cmds ?? []).slice(b.cmdsAtPlan ?? 0));
  }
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

/**
 * "Write X that gives ...": the file is on disk but the file's existing is not proof of the clause. Such a step is neither ticked, nor called done, nor "not done":
 * the end check asks once, naming the part to check. Only while the file exists and is not empty (a missing file is a gap like any other).
 * @returns {{ key: string, path: string, clause: string }[]}
 */
function softWrites(ctx) {
  const b = bucket(ctx);
  const out = [];
  for (const t of ctx.state.tasks ?? []) {
    if (t.done) continue;
    const text = String(t.text ?? '');
    const paths = [...text.matchAll(PATH_IN)].map((m) => m[1]);
    const m = demandIn(text);
    if (!paths.length || !writesFile(text) || !m) continue;
    const onDisk = (p) => { if (!ctx.root) return false; return nonEmptyFile(join(ctx.root, p)); };
    if (!paths.every((p) => b.written.some((w) => sameFile(w, p)) && onDisk(p))) continue;
    const rest = text.slice(m.index).replace(/^(?:so that|that|which|where)\s+/i, '').replace(/^(?:with|containing|including)\s+/i, 'has ').trim();
    out.push({ key: norm(text), path: paths[0], clause: clip(rest, 100) });
  }
  return out;
}

/** v0.1.22: with no plan, are all the items of the request shown done by Bunny's own record? Anything unknown says no (the plan line stays). */
// v0.1.22 (Tech Lead's ruling): a step that ONLY forbids acting ("list separately, do not act on it") has no record to show, and is no open step once the named outputs exist.
// Narrow: no action verb Bunny's record can judge (write, read, run, test, screenshot, ask, remember, send) once the prohibition itself is taken out, AND a prohibition on acting.
// "don't forget", "make sure", "remember" and "never stop until" are real jobs and stay open.
const PROHIBIT_ACT = /\b(?:do\s*not|don'?t|dont|never|must\s+not|should\s+not)\s+(?:act|touch|change|modify|delete|remove|run|edit|write|alter|send|execute|proceed|apply|do)\b(?:\s*(?:,|\bor\b|\band\b)\s*(?:act|touch|change|modify|delete|remove|run|edit|write|alter|send|execute|proceed|apply|do)\b)*|\bwithout\s+(?:acting|touching|changing|running|doing)\b/gi;
const REAL_JOB = /\b(?:do\s*not|don'?t|dont)\s+forget\b|\bnever\s+stop\b|\bmake\s+sure\b|\bremember\b|\buntil\b|\bensure\b/i;
const ACTS = /\b(?:write|save|create|make|put|produce|generate|draft|add|update|fix|edit|change|record|build|rewrite|append|read|open|look at|review|go through|inspect|examine|study|run|execute|test|tests|screenshot|ask|email|send|note|remember|check|deploy|publish|push|commit|merge|install|uninstall|delete|remove|move|copy|rename|download|upload|post|configure|set\s+up|start|stop|restart|migrate|convert|clean|summari[sz]e|tell|report|show|give|explain|answer)\b/i;
export function pureProhibition(text) {
  const t = String(text ?? '');
  if (REAL_JOB.test(t)) return false;
  PROHIBIT_ACT.lastIndex = 0;
  if (!PROHIBIT_ACT.test(t)) return false;
  PROHIBIT_ACT.lastIndex = 0;
  return !ACTS.test(t.replace(PROHIBIT_ACT, ' '));
}

/**
 * v0.1.23 A3 (review): the ONE place that reads what the person ORDERED. It is used by the "no file was written" reminder, by the gaps ("a fix was asked for") and by every other reader of the request.
 *  forbids: a prohibition anywhere in the message ("do not change", "change nothing", "without editing", "leave it as it is", "just tell me"): nothing is then pushed toward a change.
 *  change:  an order to change something opens a sentence or a clause ("Fix the date in notes.md", "Read x, then update y"); never after "to", "how to", "what to", never in a question, never when the message asks
 *           for an answer (tell, explain, list, review, describe, summarise) or forbids anything. When in doubt: false.
 *  fix:     a request to fix, or to make something pass or work, read after the negated clauses are taken out ("Do not fix anything" and "Change nothing" are not one).
 */
const CHANGE_ORDER = /^(?:(?:please|then|now|also|and|first|next|finally|kindly|just)[,\s]+)*(?:write|create|make|update|add|change|edit|fix|rewrite|reword|put|move|remove|save|replace|rename|delete|append|correct|insert|set|apply)\b/i;
const ANSWER_OPEN = /^(?:(?:please|then|now|also|and|first|next|finally|kindly)[,\s]+)*(?:tell|explain|describe|summari[sz]e|list|review|show|say|what|which|how|why|who|when|where|can|could|would|should|is|are|do|does)\b/i;
const ANSWER_ONLY = /\b(?:just|only|simply)\s+(?:tell|say|list|explain|describe|show|report|answer)\b|\btell me what\b|\bwhat you would\b/i;
const NEGATED = /\b(?:do\s*not|don['’]?t|dont|never|without|must\s+not|should\s+not|shouldn['’]?t|not\s+to|no\s+need\s+to|no\s+changes?|leave\b[^.;!?\n]{0,40}\b(?:as is|alone|untouched|unchanged))\b[^.;!?\n,]*|\b(?:change|fix|edit|update|touch|modify|alter|write|rewrite)\s+(?:nothing|no\b[^.;!?\n,]*)/gi;
export function requestOrders(typed) {
  const text = (Array.isArray(typed) ? typed.join('\n') : String(typed ?? '')).trim();
  NEGATED.lastIndex = 0;
  const negated = NEGATED.test(text);
  NEGATED.lastIndex = 0;
  const forbids = negated || pureProhibition(text) || ANSWER_ONLY.test(text);
  const kept = text.replace(NEGATED, ' ');
  const fix = /(?<!\b(?:the|a|an|that|this|my|your|its|our|no)\s)\b(?:fix|repair|debug)\b|\bmake\b[^.?!\n]{0,40}\b(?:pass|work|green)\b|\bget\b[^.?!\n]{0,40}\bpass\b|\buntil\b[^.?!\n]{0,30}\bpass/i.test(kept);
  const clauses = text.split(/[.!?;\n]+|,\s*(?:and\s+|then\s+)?|\band\b|\bthen\b/i).map((c) => c.trim()).filter(Boolean);
  const sentences = text.split(/[.!?\n]+/).map((c) => c.trim()).filter(Boolean);
  const change = !forbids && clauses.some((c) => CHANGE_ORDER.test(c)) && !sentences.some((c) => ANSWER_OPEN.test(c)) && !/\?/.test(text);
  return { forbids, change, fix };
}

/** The ONE file a step plainly changes: exactly one file name, a change verb right before it ("Add one line to log.md", "Update notes.md", "Fix the date in notes.md"), and no word that makes it a source ("from", "using", "based on", "read", "compare", "described"). Anything else: null (silent). */
const SOURCE_WORDS = /\b(?:from|using|based on|according to|described|read|reads|compare|per|with|by|via|given|listed|see|and|then|into|against)\b|[,;:]/i;
export function plainTarget(text) {
  const t = String(text ?? '').trim().replace(/[.!]+$/, '');
  const paths = [...new Set([...t.matchAll(PATH_IN)].map((m) => m[1]))];
  if (paths.length !== 1 || SOURCE_WORDS.test(t) || FORBIDS.test(t) || requestOrders(t).forbids) return null;
  if (/\.(?:com|org|net|io|dev|ai|app|co|uk|edu|gov)$/i.test(paths[0])) return null;
  const shape = t.replace(paths[0], 'FILE');
  return /^(?:(?:then|also|please|now)\s+)*(?:(?:add|append)\s+(?:[\w'-]+\s+){0,5}?to\s+|(?:update|edit|change|correct|fix)\s+(?:(?:[\w'-]+\s+){0,4}?(?:in|of)\s+)?)(?:the\s+)?(?:file\s+)?FILE$/i.test(shape) ? paths[0] : null;
}

/** The read gate hides this path AND something is there: it cannot be judged. A path with nothing at it is not hidden (the real canRead says false for a missing file), so a missing file is still reported. */
const hiddenHere = (ctx, rel) => { try { return !!ctx.root && typeof ctx.canReadFile === 'function' && existsSync(join(ctx.root, rel)) && !ctx.canReadFile(rel); } catch { return false; } };

const FINDING = / was not changed \(|no command that runs anything was seen|no test run was seen/; // the newer lines are findings, never orders
/** The closing line for open gaps: orders say "not done", findings say "not seen". */
export const gapNote = (list) => { const orders = list.filter((g) => !FINDING.test(g)); const finds = list.filter((g) => FINDING.test(g)); return `Bunny's check:${orders.length ? ` not done: ${orders.slice(0, 6).join('; ')}.` : ''}${finds.length ? ` not seen: ${finds.slice(0, 6).join('; ')}.` : ''}`; };

function everythingEvidenced(ctx, b, all) {
  try {
    const root = ctx.root;
    if (!root) return false;
    const inside = (rel) => { const full = normalize(join(root, rel)); return full === root || full.startsWith(root.endsWith(sep) ? root : root + sep) ? full : null; };
    const outputs = all.filter((i) => i.kind === 'output');
    // an output counts only when it is really there now: a non-empty file, or a folder with a file in it (never skipped, as the output check above may do)
    const there = (item) => { const full = inside(item.path); if (!full) return false; return item.folder ? (existsSync(full) && filesUnder(full) > 0) || nonEmptyFile(full.replace(/[\\/]$/, '')) : nonEmptyFile(full); };
    if (outputs.some((o) => !there(o))) return false;
    for (const item of plannable(all)) {
      if (item.kind === 'step' && pureProhibition(item.text)) continue; // only forbids acting: nothing to prove
      if (item.kind === 'inventory') { if (!outputs.length) return false; continue; } // an inventory has no record of its own: it counts only beside a real output file
      if (item.kind === 'test') { if (!((b.tests ?? 0) > (b.testsAtPlan ?? 0))) return false; continue; } // a test runner whose output shows tests ran, not any command
      if (item.kind === 'screenshot') { if (!(b.shots > 0)) return false; continue; }
      if (evidenceDone(ctx, b, { text: item.text })) continue;
      if (outputs.length && all.some((i) => i.kind === 'inventory' && covers({ text: item.text }, i))) continue; // "List every open task" is the inventory said again: it is done by the same real file
      return false;
    }
    return true;
  } catch { return false; }
}

/** What is still missing, in plain words: named outputs on disk at the literal path, then the items the plan did not carry through. */
export function gaps(ctx, replyText) {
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
      if (hiddenHere(ctx, item.path.replace(/\/$/, ''))) continue; // it is there and the read gate hides it: it cannot be judged, so it is not reported
      if (item.folder) { if (nonEmptyFile(full.replace(/[\\/]$/, ''))) continue; /* the name is a written file, not a folder */ if (item.maybe && !existsSync(full)) continue; if (!existsSync(full) || filesUnder(full) === 0) out.push(`${item.path} has no file in it`); continue; }
      if (nonEmptyFile(full)) continue;
      const elsewhere = findElsewhere(root, item.path);
      out.push(elsewhere ? `you were asked for ${item.path}, you wrote ${elsewhere}` : existsSync(full) ? `${item.path} is empty` : `${item.path} does not exist`);
    }
  }
  const tasks = ctx.state.tasks ?? [];
  // v0.1.23 A3: "not done" only on hard evidence. The list is the harness's record: an unticked or unjudgeable step, a request item with no step, and a missing list are never reported.
  // What is reported: a named output missing or empty (above), a requested test never run, a requested screenshot never taken, a run that failed when a fix or passing tests were asked for,
  // and an answer the reply does not give. A step that names a file is checked on disk through the named outputs, never through its tick.
  const askedFix = requestOrders(ctx.typed).fix;
  const noWrites = ctx.permissionMode === 'plan' || ctx.state.noTools; // Plan mode and a no-tools message can write nothing
  for (const item of plannable(all)) {
    const step = tasks.find((s) => covers(s, item));
    const kind = item.kind === 'step' || item.kind === 'inventory' ? stepKind(item.text) : null;
    if (kind === 'way') continue;
    if (kind === 'answer' && !tasks.length) continue; // no list shown: an answer is not judged on the bare request (as before)
    if (kind === 'answer' && !step?.done && (!step || stepKind(step.text) === 'answer')) { if (answeredBy(replyText, item.text) === false) out.push(`the reply does not answer "${clip(item.text, 60)}"`); continue; }
    if (pureProhibition(item.text)) continue; // it only says what NOT to do: nothing to prove (a test or screenshot asked beside a "without changing anything" is still asked)
    if (step && !step.done && askedFix && failedRunFor(b, step)) out.push(`"${clip(step.text, 60)}" was run and failed (exit code ${failedRunFor(b, step).code}): read the output, fix it and run it again`);
    else if (item.kind === 'test' && (b.tests ?? 0) === 0) out.push(`"${clip(item.text, 60)}": ${b.ran ? 'no test run was seen (other commands ran, none was a test run)' : 'no command was run'}`); // a test runner whose output shows tests ran, not any command
    else if (item.kind === 'screenshot' && b.shots === 0) out.push(`"${clip(item.text, 60)}": no screenshot was taken`);
    else if (item.kind === 'step' && RUN_STEP.test(item.text) && !TESTS_STEP.test(item.text) && !FORBIDS.test(item.text) && !OPTIONAL_RUN.test(item.text) && !(b.cmds ?? []).length && !(b.failedCmds ?? []).length) out.push(`"${clip(item.text, 60)}": no command that runs anything was seen`); // findings, not orders; only when nothing that runs anything ran in the whole reply
    else if (item.kind === 'step' && !noWrites) { // v0.1.23 A3 review: ONE file, plainly the target of a change verb ("add ... to X", "update X", "fix ... in X"); anything else is silent
      const p = plainTarget(item.text);
      if (p && !hiddenHere(ctx, p) && !(b.okWrites ?? []).some((w) => sameFile(w, p)) && !out.some((o) => o.includes(p)) && !(b.rawCmds ?? []).some((c) => cmdSilences(c, sing(stem(p).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').pop() ?? '')))) out.push(`${p} was not changed (no successful write of it)`);
    }
  }
  return [...new Set(out)];
}

/** @returns {{ nudge?: string, note?: string }} nudge: sent back to the model once; note: appended to the visible reply */
function checkGaps(ctx, replyText) {
  if (ctx.workMode !== 'code' || !(ctx.state.checklist ?? []).length) return {};
  const b = bucket(ctx);
  const left = gaps(ctx, replyText);
  // the one nudge for a "write X that ..." step whose file exists: once per step, never in Plan mode or when no tools were asked for, never "not done"
  const soft = ctx.permissionMode === 'plan' || ctx.state.noTools ? [] : softWrites(ctx).filter((s) => !(b.softNudged ??= {})[s.key]);
  const softLine = () => { for (const s of soft) b.softNudged[s.key] = true; return soft.map((s) => `${s.path} is written; check it ${s.clause}, then finish.`).join(' '); };
  if (!left.length) return soft.length ? { nudge: softLine() } : {};
  // a file that is simply not there was already demanded once by the named-outputs check in app.js: it is not asked for twice, it is said in the note
  const askable = left.filter((g) => !/ (?:does not exist|is empty)$| has no file in it$/.test(g));
  // v0.1.23 A3 review: the lines from the newer detections are findings, never orders: "If this was asked for, do it or say why not; if not, change nothing."
  const orders = left.filter((g) => !FINDING.test(g)); const finds = left.filter((g) => FINDING.test(g));
  const noteText = () => gapNote(left);
  if (!askable.length) return { note: noteText() };
  if (!b.nudged) {
    b.nudged = true;
    const askOrders = orders;
    const parts = [];
    if (askOrders.length) parts.push(`Before you finish, these from the request are not done: ${askOrders.slice(0, 6).join('; ')}. Do them now, or say plainly under "Left:" what you could not do and why.`);
    if (finds.length) parts.push(`Bunny's check did not see: ${finds.slice(0, 6).join('; ')}. If this was asked for, do it or say why not; if not, change nothing.`);
    return { nudge: `${parts.join(' ')}${soft.length ? ` ${softLine()}` : ''}` };
  }
  return { note: noteText() };
}

/** The end check, then (piece G) the line saying which addresses were really read, once, with the note. */
/** The words-only line is for a person who asked about pictures (named one, or said picture/screenshot/image), a how-it-looks step left unticked, or a reply that names the picture: not for "Fix the typo in notes.txt" when the model happened to open one. */
function wordsLineWanted(ctx, names, replyText) {
  const typed = (ctx.typed ?? []).join('\n');
  const lower = typed.toLowerCase();
  if (/\b(?:screenshots?|pictures?|images?|photos?|pngs?|jpe?gs?|diagrams?|scans?)\b/i.test(typed)) return true;
  if (names.some((n) => lower.includes(String(n).toLowerCase()))) return true;
  if ((ctx.state.tasks ?? []).some((t) => !t.done && LOOKS.test(String(t.text ?? '')))) return true;
  const reply = String(replyText ?? '').toLowerCase();
  return names.some((n) => reply.includes(String(n).toLowerCase()));
}

/** v0.1.23 A: the files the "Not opened yet" note named that are still not read at the end (once; never in Plan mode or with no tools). */
export function stillUnread(ctx) {
  const b = ctx?.state?.b;
  if (!b?.unreadList?.length || b.unreadEndShown || ctx.permissionMode === 'plan' || ctx.state.noTools || ctx.workMode !== 'code') return [];
  const read = (b.readFiles ?? []).map((p) => String(p).replace(/\\/g, '/').toLowerCase());
  const text = [...(b.cmdTexts ?? []), ...(b.searchTexts ?? [])].join('\n').replace(/\\/g, '/'); // a file a command or a search opened counts as opened (the note counted it too)
  return b.unreadList.filter((f) => !read.some((r) => r === f || r.endsWith(`/${f}`)) && !text.includes(f));
}
export function finishCheck(ctx, replyText = '', opts = {}) {
  // pilot read: ONE end nudge per reply, whatever kind (a gap, the end check, an unread file, a written-file check): the model is sent round once; a later call in the same reply keeps only the notes
  const b = bucket(ctx); const out = finishCheckOnce(ctx, replyText, opts);
  if (out?.nudge) {
    if (b.endNudgeSent || ctx.state?.refused) { // after a refusal (card declined, rule or limit) the end check only SAYS what is open; a second nudge is never sent; a REAL gap that is still open is said in the closing line instead (never lost)
      const { nudge, endCheck, bare, ...rest } = out; let gap = []; try { gap = gaps(ctx, replyText); } catch { /* the note is optional */ }
      b.nudged = true;
      return gap.length ? { ...rest, note: `${rest.note ? `${rest.note}\n` : ''}${gapNote(gap)}` } : rest;
    }
    b.endNudgeSent = true;
  }
  return out;
}
function finishCheckOnce(ctx, replyText = '', opts = {}) {
  const r = isOff('list-check') ? {} : checkGaps(ctx, replyText);
  // v0.1.23 C: the end check for a written document: ONE message with the other end checks (never two in a row), once per reply
  // pilot read: only with something concrete (an unread file, a value that stands nowhere): the general check went in front of the writing instead (afterTool sourceHints)
  const endText = !isOff('doc-check') && endCheckApplies(ctx, replyText, opts) ? (() => {
    const left = stillUnread(ctx); const invented = unsupportedValues(ctx);
    if (!left.length && !invented.length) return null;
    if (left.length) ctx.state.b.unreadEndShown = true; ctx.state.b.endShown = true; return endCheckText(left, invented);
  })() : null;
  if (r.nudge) return endText ? { ...r, nudge: `${r.nudge}\n\n${endText}`, endCheck: true, bare: true } : r;
  if (endText) return { ...r, nudge: endText, endCheck: true, bare: true };
  { const left = isOff('unread-files') ? [] : stillUnread(ctx); if (left.length) { ctx.state.b.unreadEndShown = true; return { ...r, nudge: `Before you finish: ${left.slice(0, 8).join(', ')} ${left.length === 1 ? 'was' : 'were'} not opened. Read ${left.length === 1 ? 'it' : 'them'} if ${left.length === 1 ? 'it matters' : 'they matter'} for this request and update your work. If none of them matters, finish at once: change nothing and write no new summary (your first answer stays the answer).`, bare: true }; } }
  // L4: pictures read as words only (the model cannot see pictures): one fixed line, once, naming the files
  { const b0 = bucket(ctx); const names = [...new Set(b0.wordsOnly ?? [])]; if (names.length && !b0.wordsShown && wordsLineWanted(ctx, names, replyText)) { b0.wordsShown = true; r.note = `${r.note ? `${r.note}\n` : ''}Bunny read only the words in ${names.join(', ')}; this model cannot see pictures.`; } }
  const line = typeof research.sourcesLine === 'function' ? research.sourcesLine(ctx) : '';
  if (!line) return r;
  const b = bucket(ctx);
  if (b.sourcesShown) return r;
  b.sourcesShown = true;
  return { ...r, note: r.note ? `${r.note}\n${line}` : line };
}

/** v0.1.23 B2: the same update_tasks three times in a row is not a loop worth asking the person about (the plan is only a list on the screen). Once per reply; the second time asks as before. */
export const PLAN_REPEAT_NOTE = 'Bunny: your plan is already shown and has not changed.';
export const passesPlanRepeat = (kind, signature, alreadyPassed) => kind === 'repeat' && !alreadyPassed && /^update_tasks\|/.test(String(signature ?? ''));

/**
 * v0.1.23 B1: what update_tasks answers. When the model sent one step and Bunny added the rest of the request to the plan, the model was only told "0 of 4 done" and spent its last turn asking itself where the other steps came from; that thinking could reach the person as the reply.
 * Now the answer names the steps Bunny added, so the model can tick them by their words.
 */
export function planResult(tasks, sentCount) {
  const list = Array.isArray(tasks) ? tasks : [];
  const base = 'The person now sees your plan.';
  const added = list.length - (Number.isInteger(sentCount) ? sentCount : list.length);
  if (added <= 0) return base;
  const names = list.slice(-added).map((t) => `"${clip(t.text, 70)}"`).join('; ');
  return `${base} ${added === 1 ? 'Bunny added 1 step' : `Bunny added ${added} steps`} from the request that your list left out: ${names}.`;
}
