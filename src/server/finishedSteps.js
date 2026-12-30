/**
 * After a reply that was cut off, "continue" must not do a finished change a second time unasked.
 * Each saved step carries a mark of its call (`sig`); this gathers the marks of the steps that finished in the cut-off replies.
 */
import { createHash } from 'node:crypto';

export const stepSig = (name, args) => createHash('sha256').update(`${name} ${JSON.stringify(args ?? {})}`).digest('hex').slice(0, 24);
const GO_ON = /^\s*(continue|carry on|keep going|go on)\b/i;

/**
 * @returns {Map<string, {line: string, may: boolean, command: boolean}>} mark -> the step. `content` is the message being answered, already the last user message of `messages`.
 * A step that finished is listed only when the person says to go on (or retries). One that may not have finished (`unfinished`: a close or a Stop;
 * a program that a close ended) is listed for the next reply whatever the words are.
 */
export function finishedSteps(messages, content, retry = false) {
  const found = new Map();
  let goOn = retry || GO_ON.test(String(content ?? ''));
  let end = messages.length;
  if (!retry) while (end > 0 && messages[--end].role !== 'user'); // the message being answered
  for (;;) {
    let from = end;
    while (from > 0 && messages[from - 1].role !== 'user') from -= 1;
    const reply = messages.slice(from, end);
    const said = reply.filter((m) => !(m.kind === 'error' && m.unfinished)); // a line about a program left running is no part of the reply
    const whole = said.length > 0 && !said.some((m) => m.kind === 'partial' || m.kind === 'error') && said.at(-1)?.kind !== 'tool_call'; // an empty stretch is a reply that never answered
    for (const m of reply) {
      if (!m.sig) continue;
      if (m.unfinished) found.set(m.sig, { line: String(m.unfinished), may: m.answered !== 'done', command: m.command === true });
      else if (goOn && !whole && m.kind === 'tool_call' && m.status === 'done' && !found.get(m.sig)?.may) found.set(m.sig, { line: String(m.tool ?? ''), may: m.program === true, command: m.program === true });
    }
    if (whole || from === 0) return found;
    if (!GO_ON.test(String(messages[from - 1].content ?? ''))) goOn = false;
    end = from - 1;
  }
}
