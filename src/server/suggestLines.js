/** The next messages offered as chips, from a model's answer: one a line. When the answer was cut off (the token limit, or a stream that broke), its unfinished last line is left out. */
export function suggestionLines(out, { finish = null, unended = false } = {}) {
  const lines = String(out).split(/\r?\n/);
  if (finish === 'length' || unended) lines.pop();
  return lines.map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^["']|["']$/g, '').trim()).filter((l) => l && l.length <= 120).slice(0, 3);
}
