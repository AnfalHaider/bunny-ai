/** A word after a write that leaves a .js or .json file unreadable. The text is only parsed (node --check, or JSON.parse), never run. */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { safeEnv } from './safeExec.js';

const MAX_CHECKED = 2_000_000;
/** These .json files may hold comments by custom. */
const COMMENTED_JSON = /(^|[\\/])(\.vscode[\\/][^\\/]*|[tj]sconfig[^\\/]*)\.json$/i;

/** node --check on the text as a module or a script: null when it parses (or could not be checked), else "line N: message". */
function checkJs(text, type) {
  return new Promise((done) => {
    let err = '';
    const child = spawn(process.execPath, [`--input-type=${type}`, '--check'], { windowsHide: true, cwd: tmpdir(), timeout: 5000, stdio: ['pipe', 'ignore', 'pipe'], env: { ...safeEnv(), ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' } });
    child.on('error', () => done(null));
    child.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    child.stdin.on('error', () => {});
    child.on('close', (code) => {
      const what = /^SyntaxError: (.*)$/m.exec(err)?.[1];
      done(code && what ? `line ${/^\[stdin\]:(\d+)/m.exec(err)?.[1] ?? '?'}: ${what.trim().slice(0, 200)}` : null);
    });
    child.stdin.end(text);
  });
}

async function fault(path, text) {
  if (text.length > MAX_CHECKED || !text.trim()) return null;
  const body = text.replace(/^\uFEFF/, '');
  if (/\.json$/i.test(path)) {
    if (COMMENTED_JSON.test(path)) return null;
    try { JSON.parse(body); return null; } catch (e) { return String(e.message).replace(/\s+/g, ' ').slice(0, 200); }
  }
  if (!/\.[cm]?js$/i.test(path)) return null;
  if (/\.mjs$/i.test(path)) return checkJs(body, 'module');
  const script = await checkJs(body, 'commonjs');
  if (script === null || /\.cjs$/i.test(path)) return script;
  const module = await checkJs(body, 'module');
  return module === null ? null : (/^\s*(import|export)\b/m.test(body) ? module : script);
}

/** `before` is the text the write replaced (null for a new file): a file that did not parse already (JSX, say) is not remarked on. */
export async function syntaxNote(path, before, after) {
  const found = await fault(path, after);
  if (!found || (before !== null && before.trim() && await fault(path, before))) return '';
  return `\nNote: ${path} now does not parse as ${/\.json$/i.test(path) ? 'JSON' : 'JavaScript'} (${found}). Fix it, unless you are still sending the file in parts or it is meant to hold other syntax.`;
}
