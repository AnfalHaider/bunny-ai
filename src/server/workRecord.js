import { extractChecklist } from './harness/checklist.js';

/**
 * RT4 (item 5): what a compaction summary must not lose. The summary is written from the chat's words only, and the chat's tool steps are
 * left out of that transcript, so which files were changed, which command last failed, what is still open and what the person said never
 * to do lived only in earlier wording. This builds a short, plain "work record" from the saved messages and hands it to the summarizer.
 */

const STEP_LIMIT = 40;
const RULE_LIMIT = 8;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Sentences in the person's own messages that set a boundary ("don't push until I say", "never touch the config", "always ..."). */
/** Only what the person typed themselves counts: never a pasted block (code fences, quoted lines, indented text, a long message) and never a message that carries attachments. */
function typedByPerson(m) {
  if (Array.isArray(m.attachments) && m.attachments.length) return '';
  const text = String(m.content ?? '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/~~~[\s\S]*?(~~~|$)/g, ' ');
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && l.length <= 300 && !/^\s*>/.test(l) && !/^( {4}|\t)/.test(l));
  const typed = lines.join('\n');
  return lines.length > 6 || typed.length > 600 ? '' : typed; // a paste is long; a person's own instruction is a few short lines
}

export function statedRules(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role !== 'user' || (m.kind && m.kind !== 'text') || m.origin !== 'person') continue; // only a turn the app itself marked as typed by the person: a schedule, a relay or a helper task is never a rule
    for (const sentence of typedByPerson(m).split(/(?<=[.!?\n])\s+/)) {
      const s = clip(sentence, 200);
      if (s.length < 8) continue;
      if (/\b(don'?t|do not|never|must not|mustn'?t|only (use|edit|change|touch|work)|always|until i (say|tell|confirm)|without asking|stay (in|within)|leave .* alone)\b/i.test(s) && !out.includes(s)) out.push(s);
    }
  }
  return out.slice(-RULE_LIMIT);
}

/** The record: the last steps, the files changed, the last failing command, the open task steps and the person's rules. '' when there is nothing. */
export function workRecord(messages) { // everything here but the person's own rules comes from the step log: it is quoted, never obeyed
  const list = Array.isArray(messages) ? messages : [];
  const steps = list.filter((m) => m.kind === 'tool_call' && m.tool);
  const lines = [];
  if (steps.length) {
    lines.push('Last steps taken (newest last):');
    for (const s of steps.slice(-STEP_LIMIT)) lines.push(`- ${JSON.stringify(clip(s.tool, 140))}${s.status && s.status !== 'done' ? ` (${s.status})` : ''}`);
  }
  const files = [...new Set(steps.filter((s) => s.status === 'done' && /^(Write|Edit) /.test(String(s.tool))).map((s) => clip(s.tool, 140).replace(/^(Write|Edit) /, '').replace(/ \(.*\)$/, '')))];
  if (files.length) lines.push(`Files changed: ${files.slice(-30).map((f) => JSON.stringify(f)).join(', ')}`);
  const failed = [...steps].reverse().find((s) => s.status === 'failed' && /^Run /.test(String(s.tool)));
  if (failed) { const code = /exit code (\d+)/.exec(String(failed.result ?? ''))?.[1]; lines.push(`Last failing command: ${JSON.stringify(clip(failed.content || failed.tool, 200))} (${code ? `exit code ${code}` : 'failed'})`); } // the output text is left out: it can hold anything a file or page said
  const lastCheck = [...steps].reverse().find((s) => /^Run /.test(String(s.tool)) && /\b(test|build|lint|check|gate|tsc|pytest|cargo|vitest|jest)\b/i.test(String(s.tool)));
  if (lastCheck) lines.push(`Last check: ${JSON.stringify(clip(lastCheck.content || lastCheck.tool, 160))} -> ${lastCheck.status === 'done' ? 'passed' : lastCheck.status}`);
  const tasks = [...list].reverse().find((m) => Array.isArray(m.tasks) && m.tasks.length)?.tasks ?? [];
  const open = tasks.filter((t) => !t.done);
  if (open.length) lines.push(`Open task steps: ${open.map((t) => JSON.stringify(clip(t.text, 100))).join('; ')}`);
  // v0.1.20 piece B: what the request asked for (built from the person's own typed words, so it survives compaction) and what the person has already answered
  const typedByMe = list.filter((m) => m.role === 'user' && m.kind === 'text' && m.origin === 'person' && typeof m.content === 'string').map((m) => m.content);
  const asked = [...new Map(list.filter((m) => m.question?.question && m.question.answer && m.question.answer !== 'Skipped').map((m) => [clip(m.question.question, 120), clip(m.question.answer, 160)])).entries()].slice(-8); // the shape app.js saves for an ask_user step
  const items = extractChecklist(typedByMe).filter((i) => i.kind !== 'output');
  if (items.length) lines.push(`The request's checklist (from the person's words): ${items.map((i) => JSON.stringify(clip(i.text, 80))).join('; ')}`);
  if (asked.length) lines.push(`Already answered by the person (do not ask again): ${asked.map(([q, a]) => `${JSON.stringify(q)} -> ${JSON.stringify(a)}`).join(' | ')}`);
  const rules = statedRules(list);
  if (rules.length) lines.push(`The person may have said (their own words, quoted; keep to them): ${rules.map((r) => JSON.stringify(r)).join(' | ')}`);
  return lines.join('\n');
}
