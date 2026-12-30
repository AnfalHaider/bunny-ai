/**
 * Does this text look like it holds a secret (a key, a token, a password, an .env file, the environment)?
 * Used before a tool result is kept for replay or saved to a file: such results stay short and stay here.
 * It errs on the side of "yes": a missed note is cheap, a leaked key is not.
 */
const PATTERNS = [
  /\b(sk|rk|pk)-[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  // GitLab, npm, Hugging Face, cloud key IDs and webhook secrets: rows adapted from DeepSeek Harness, packages/util/text-secrets/src/credential-formats.ts (commit c66d095). MIT, Copyright (c) 2026 DeepSeek.
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  /\bnpm_[A-Za-z0-9]{36,}/,
  /\bhf_[A-Za-z0-9]{30,}/,
  /\bASIA[0-9A-Z]{16}\b/,
  /\bLTAI[A-Za-z0-9]{12,24}/,
  /\bAKID[A-Za-z0-9]{32}/,
  /\bwhsec_[A-Za-z0-9+/=]{24,}/,
  // Model providers Bunny connects to (their key prefixes, providers/catalog.js)
  /\b(?:gsk_|fw_)[A-Za-z0-9]{20,}/,
  /\bnvapi-[A-Za-z0-9_-]{20,}/,
  /\b(?:csk|xai)-[A-Za-z0-9]{20,}/, // no hyphens: a page name like xai-integration-settings is not a key
  /\bms-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/, // a JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /(?:api[_-]?key|secret|token|passwd|password|pwd|credential)[\w.-]{0,200}\s{0,64}[=:]\s{0,64}["']?[^\s"']{8,}/i,
  /\bauthorization\s{0,8}[:=]\s{0,8}(bearer|basic|token)\s{1,8}[A-Za-z0-9._~+/=-]{8,}/i,
  /\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{8,}/,
  /\b(set-)?cookie\s{0,8}:\s{0,8}[\w.-]{1,80}=\S{6,}/i,
  /:\/\/[^/\s:@]+:[^@\s/]{3,}@/,                                   // user:password@host
  /[?&](access_)?(token|key|api_key|apikey|sig|signature|secret)=[A-Za-z0-9._~%-]{8,}/i,
];

/** A tool step that reads such things by its nature: an .env file, the environment, a key store. */
const RISKY_STEP = /(^|[\/\s])\.env(\.|\b)|\bprintenv\b|\bGet-ChildItem\s+Env:|\$env:|(^|\s)set\s*$|\bid_rsa\b|\.pem\b|\.pfx\b|credentials|\.npmrc|\.netrc|secrets?\b/i;

/** Provider error words (a message the provider sent back) with anything key-shaped hidden, safe to show, save in a note, a task result or a step. Keeps the sentence; hides only the secret. */
const GLOBAL = PATTERNS.map((p) => new RegExp(p.source, p.flags.includes('g') ? p.flags : `${p.flags}g`));
export function redactSecrets(text) {
  let s = String(text ?? '');
  if (s.length > 4000) s = `${s.slice(0, 4000)}…`; // an error line is a sentence: a long one is cut before it is scanned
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

// For files that are meant to hold placeholders (.env.example): the key-shaped values themselves, so a placeholder can be told apart.
const PLACEHOLDER = /(^|[^a-z])(your|here|change[_ -]?me|replace|example|placeholder|dummy|sample)([^a-z]|$)|x{4,}|\*{3,}|\.{3}|^<[^>]*>$|^\$\{[^}]*\}$/i;
const KEY_SHAPES = [
  /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}/g, /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}/g, /\bgh[pousr]_[A-Za-z0-9]{20,}/g, /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g, /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
];
const PLAIN_WORD = /^(?:password|passwd|secret|token|postgres|root|admin|user|true|false|null|none|\d{1,6})$/i;
/** Every value in `text` that looks like a real key, token, password or private key. Placeholders are not listed. */
export function realKeys(text) {
  const s = String(text ?? '');
  const found = new Set();
  const add = (v) => { if (v && !PLACEHOLDER.test(v)) found.add(v); };
  for (const m of s.matchAll(/-----BEGIN [A-Z ]*PRIVATE KEY[\s\S]{0,200}/g)) found.add(m[0]);
  for (const re of KEY_SHAPES) for (const m of s.matchAll(re)) add(m[0]);
  // long random-looking runs: hex, or letters of both cases with digits
  for (const m of s.matchAll(/[A-Za-z0-9+_=-]{32,}/g)) if (/^[0-9a-f]+$/i.test(m[0]) ? /\d/.test(m[0]) && /[a-f]/i.test(m[0]) : /[a-z]/.test(m[0]) && /[A-Z]/.test(m[0]) && /\d/.test(m[0])) add(m[0]);
  for (const m of s.matchAll(/:\/\/[^/\s:@]+:([^@\s/]{3,})@/g)) if (!PLAIN_WORD.test(m[1])) add(m[1]);
  for (const m of s.matchAll(/\bauthorization\s{0,8}[:=]\s{0,8}(?:bearer|basic|token)\s{1,8}([A-Za-z0-9._~+/=-]{8,})/gi)) add(m[1]);
  // NAME=value where the name says it is a secret
  for (const line of s.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?["']?([\w.-]*(?:key|secret|token|passw|pwd|credential)[\w.-]*)["']?\s{0,8}[=:]\s{0,8}(.*)$/i.exec(line.slice(0, 4000));
    if (!m) continue;
    const value = m[2].replace(/\s+#.*$/, '').trim().replace(/[,;]$/, '').replace(/^(["'])(.*)\1$/, '$2');
    if (value.length >= 8 && !PLAIN_WORD.test(value) && !/^[a-z]+:\/\/[^@]*$/i.test(value) && !/\s/.test(value)) add(value);
  }
  return [...found];
}
