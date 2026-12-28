/**
 * Does this text look like it holds a secret (a key, a token, a password, an .env file, the environment)?
 * Used before a tool result is kept for replay or saved to a file: such results stay short and stay here.
 * It errs on the side of "yes": a missed note is cheap, a leaked key is not.
 */
// A key printed in quotes, then its value: in quotes (and then whole, spaces included) or bare.
const QUOTED_KEY = /["'](?:api[_-]?key|secret|token|passw(?:or)?d|pwd|credential|authorization)["']\s{0,8}[:=]\s{0,8}/;
const QUOTED_VALUE = /(?:"[^"]{4,}"|'[^']{4,}'|[^\s"',}]{4,})/;
const PATTERNS = [
  /\b(sk|rk|pk)-[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/, // a JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /(?:api[_-]?key|secret|token|passwd|password|pwd|credential)[\w.-]{0,200}\s{0,64}[=:]\s{0,64}["']?[^\s"']{8,}/i,
  /\bauthorization\s{0,8}[:=]\s{0,8}(bearer|basic|token)\s{1,8}[A-Za-z0-9._~+/=-]{8,}/i,
  /\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}/,
  /\b(set-)?cookie\s{0,8}:\s{0,8}[\w.-]{1,80}=\S{6,}/i,
  /:\/\/[^/\s:@]+:[^@\s/]{3,}@/,                                   // user:password@host
  /[?&](access_)?(token|key|api_key|apikey|sig|signature|secret)=[A-Za-z0-9._~%-]{8,}/i,
  new RegExp(`${QUOTED_KEY.source}(?!\\[hidden\\])${QUOTED_VALUE.source}`, 'i'), // a key printed in quotes ("password": "..."), as an object is printed
];

/** A tool step that reads such things by its nature: an .env file, the environment, a key store. */
const RISKY_STEP = /(^|[\/\s])\.env(\.|\b)|\bprintenv\b|\bGet-ChildItem\s+Env:|\$env:|(^|\s)set\s*$|\bid_rsa\b|\.pem\b|\.pfx\b|credentials|\.npmrc|\.netrc|secrets?\b/i;

/** Provider error words (a message the provider sent back) with anything key-shaped hidden, safe to show, save in a note, a task result or a step. Keeps the sentence; hides only the secret. */
const GLOBAL = PATTERNS.map((p) => new RegExp(p.source, p.flags.includes('g') ? p.flags : `${p.flags}g`));
export function redactSecrets(text) {
  let s = String(text ?? '');
  if (s.length > 4000) s = `${s.slice(0, 4000)}…`; // an error line is a sentence: a long one is cut before it is scanned
  s = s.replace(new RegExp(`(${QUOTED_KEY.source})(?!\\[hidden\\])${QUOTED_VALUE.source}`, 'gi'), '$1[hidden]'); // the whole value after a quoted key, spaces included
  for (const re of GLOBAL) s = s.replace(re, '[hidden]');
  return looksSecret(s) ? 'The provider answered with words that looked like a secret, so Bunny hid them.' : s;
}

export function looksSecret(text, step = '') {
  if (RISKY_STEP.test(String(step))) return true;
  // Fail closed: a result too big to scan is treated as secret (it is never kept or saved), not scanned in part.
  const s = String(text ?? '');
  if (s.length > 131_072) return true;
  return PATTERNS.some((p) => p.test(s));
}
