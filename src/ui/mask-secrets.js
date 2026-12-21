// What the connector confirm shows of a command: exactly what will run, except a value that looks like a secret, which is shown as dots and its last 4 characters
// (enough to tell which key it is). A name looks secret when it contains key, token, secret, password or auth.

export const looksSecret = (name) => /key|token|secret|password|auth/i.test(String(name ?? ''));
export const maskValue = (v) => `••••${String(v).length > 4 ? String(v).slice(-4) : ''}`;
const quoted = (part) => (/\s/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part);

/** One argument list as it is shown: `--api-key VALUE`, `--api-key=VALUE` and `KEY=VALUE` have the value masked; the rest is exact, a part with a space in it in quotes. */
export function maskedArgs(args) {
  const out = [];
  let maskNext = false;
  for (const arg of args.map(String)) {
    if (maskNext) { out.push(maskValue(arg)); maskNext = false; continue; }
    const eq = /^(-{0,2}[\w.-]+)=([\s\S]*)$/.exec(arg);
    if (eq) { out.push(looksSecret(eq[1]) ? `${eq[1]}=${maskValue(eq[2])}` : quoted(arg)); continue; }
    if (/^-{1,2}[\w-]+$/.test(arg) && looksSecret(arg)) { out.push(arg); maskNext = true; continue; } // --api-key VALUE: the next argument is the value
    out.push(quoted(arg));
  }
  return out;
}

/** The text of the code block: the settings (one per line), then the command line. */
export function shownCommand(command, args, env) {
  const envLines = Object.entries(env ?? {}).map(([k, v]) => `${k}=${looksSecret(k) ? maskValue(v) : v}`);
  return [...envLines, [quoted(String(command)), ...maskedArgs(args)].join(' ')].join('\n');
}
