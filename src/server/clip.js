/**
 * Long output cut to size, keeping its start AND its end: the error, the exit code and the
 * summary of a build or test run come last, so cutting only the end would lose them.
 * The cut falls at a line end where one is near (at most half of that end, and no more than 1,000 characters, is lost by it), and never inside a character.
 * The snapping is adapted from OpenCode (packages/core/src/tool-output.ts, commit 0bca64a), MIT, Copyright (c) 2025 opencode.
 */
export function clip(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  const head = Math.floor(max * 0.25);
  const tail = max - head - 40;
  let end = head;
  const before = s.lastIndexOf('\n', head);
  const reach = (part) => Math.min(part / 2, 1000); // how much of an end may be given up to land on a line end
  if (before > head - reach(head)) end = before;
  else if (lowHalf(s, end)) end -= 1;
  let start = s.length - tail;
  const after = s.indexOf('\n', start - 1) + 1;
  if (after > 0 && after < s.length && after - start < reach(tail)) start = after;
  else if (lowHalf(s, start)) start += 1;
  return `${s.slice(0, end)}\n… (${start - end} characters left out) …\n${s.slice(start)}`;
}

/** Is the unit at this position the second half of a two-unit character (so a cut just before it would split it)? */
const lowHalf = (s, i) => (s.charCodeAt(i) & 0xfc00) === 0xdc00 && (s.charCodeAt(i - 1) & 0xfc00) === 0xd800;
