// What the connector confirm shows of a command: exactly what will run, except a value that looks like a secret, which is shown as dots and its last 4 characters
// (enough to tell which key it is). A name looks secret only when it ENDS with key, token, secret or password (--api-key, API_KEY, AUTH_TOKEN): "auth" alone never counts,
// so --no-auth and --keyboard are not names of secrets. A value (the flag's next argument, or what follows KEY=) is masked unless it is shown in full: one that starts with - or @
// (another flag, a package such as @scope/pkg), or that names where a package comes from (a scheme of two or more letters and a colon: github:user/repo, npm:pkg, git+https://..., https://..., file:...), or that starts like a path (a drive letter C:\ or C:/, ".", "/" or "\"). A "/" in the middle does not make a path: a base64 token holds one.

export const looksSecret = (name) => /(key|token|secret|password)$/i.test(String(name ?? '').replace(/^-+/, ''));
const secretFlag = (arg) => /^--?(?!no-)[\w-]*(key|token|secret|password)$/i.test(arg);
const plainValue = (arg) => !/^[-@]/.test(arg) && !/^(?:[A-Za-z][A-Za-z0-9+.-]+:|[A-Za-z]:[\\/]|[./\\])/.test(arg);
export const maskValue = (v) => `••••${String(v).length > 4 ? String(v).slice(-4) : ''}`;
const quoted = (part) => (/\s/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part);

/** One argument list as it is shown: `--api-key VALUE`, `--api-key=VALUE` and `KEY=VALUE` have the value masked; the rest is exact, a part with a space in it in quotes. */
export function maskedArgs(args) {
  const out = [];
  let maskNext = false;
  for (const arg of args.map(String)) {
    if (maskNext) { maskNext = false; if (plainValue(arg)) { out.push(maskValue(arg)); continue; } }
    const eq = /^(-{0,2}[\w.-]+)=([\s\S]*)$/.exec(arg);
    if (eq) { out.push(looksSecret(eq[1]) && plainValue(eq[2]) ? `${eq[1]}=${maskValue(eq[2])}` : quoted(arg)); continue; }
    if (secretFlag(arg)) { out.push(arg); maskNext = true; continue; } // --api-key VALUE: the next argument is the value (if it is a plain one)
    out.push(quoted(arg));
  }
  return out;
}

/** The text of the code block: the settings (one per line), then the command line. */
export function shownCommand(command, args, env) {
  const envLines = Object.entries(env ?? {}).map(([k, v]) => `${k}=${looksSecret(k) ? maskValue(v) : v}`);
  return [...envLines, [quoted(String(command)), ...maskedArgs(args)].join(' ')].join('\n');
}
