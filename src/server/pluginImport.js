/**
 * Install an agent plugin from a GitHub repository.
 *
 * Reads the common plugin layout (plugin.json or .claude-plugin/plugin.json,
 * skills/<name>/SKILL.md with optional references/, commands/*.md, agents/*.md, the
 * repository's CLAUDE.md, and .mcp.json) and brings in what Bunny can use:
 *   - every skill, command, agent brief and the instructions file, with reference files appended (long skills load on demand);
 *   - every remote MCP server (http / streamable-http / sse with a url) as a connector.
 * Hooks and scripts are built for other apps and run commands: they are listed as not imported, never run.
 * What is imported is kept as written; it is said in Bunny's words when it is read (bunnyText.js).
 */
import { curatedLines, searchCurated } from './curatedPlugins.js';
import { fetchLimited } from './download.js';
import { bunnyText } from './bunnyText.js';

const MAX_SKILL = 120_000;

export function parseGithubUrl(raw) {
  const text = String(raw ?? '').trim().replace(/\.git$/, '');
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([^/]+)(?:\/(.*))?)?\/?$/i.exec(text)
    ?? /^([\w.-]+)\/([\w.-]+)$/.exec(text);
  if (!m) return null;
  return { owner: m[1], repo: m[2], ref: m[3] ?? 'HEAD', base: (m[4] ?? '').replace(/\/$/, '') };
}

export function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    const block = /^([|>])[+-]?\s*$/.exec(kv[2]);
    // a block (| keeps the lines, > folds them) or a value that goes on over indented lines
    if (block || !kv[2]) {
      const rest = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) { i += 1; rest.push(lines[i].trim()); }
      const joined = (block?.[1] === '|' ? rest.join('\n') : rest.join(' ')).replace(/\s+$/, '').replace(/ {2,}/g, ' ');
      if (joined) data[kv[1]] = joined;
      continue;
    }
    let value = kv[2];
    while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]) && !/^\s*[A-Za-z0-9_-]+:\s/.test(lines[i + 1])) { i += 1; value += ` ${lines[i].trim()}`; }
    data[kv[1]] = value.replace(/^(['"])([\s\S]*)\1$/, '$2');
  }
  return { data, body: m[2] };
}

/** S-2: a skill with no description in its front matter is described by the first sentence of its text that is not a heading. */
export function firstSentence(body) {
  let fenced = false;
  for (const line of String(body ?? '').split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith('```')) { fenced = !fenced; continue; }
    if (fenced || !t || /^(#|---|>|\|)/.test(t)) continue;
    return t.replace(/[*_`]/g, '').slice(0, 200);
  }
  return '';
}

/** F10 (Security LOW): the commit a link points at now, so the card and the install read the SAME commit. null when GitHub does not say (the read then goes unpinned, as before). */
export async function resolveCommit(url, { fetchImpl = globalThis.fetch } = {}) {
  const loc = parseGithubUrl(url);
  if (!loc) return null;
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${loc.owner}/${loc.repo}/commits/${encodeURIComponent(loc.ref)}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'bunny-ai' } });
    if (!res.ok) return null;
    const sha = String((await res.json())?.sha ?? '');
    return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null;
  } catch { return null; }
}

export async function readGithubPlugin(url, { fetchImpl = globalThis.fetch, pin = null } = {}) {
  const loc = parseGithubUrl(url);
  if (!loc) throw new Error('That is not a GitHub repository link (github.com/owner/repo).');
  const { owner, repo, base } = loc;
  const ref = pin && /^[0-9a-f]{40}$/i.test(String(pin)) ? String(pin).toLowerCase() : loc.ref; // a pinned commit is read exactly
  const api = `https://api.github.com/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`;
  const treeRes = await fetchImpl(api, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'bunny-ai' } });
  if (treeRes.status === 404) throw new Error('GitHub could not find that repository (it may be private).');
  if (!treeRes.ok) throw new Error(`GitHub answered ${treeRes.status} for the repository list.`);
  const tree = await treeRes.json();
  const prefix = base ? `${base}/` : '';
  const files = (tree.tree ?? []).filter((t) => t.type === 'blob' && t.path.startsWith(prefix)).map((t) => t.path.slice(prefix.length));
  const raw = async (path) => {
    const res = await fetchImpl(`https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${prefix}${path}`, { headers: { 'user-agent': 'bunny-ai' } });
    if (!res.ok) throw new Error(`Could not read ${path} (${res.status})`);
    return res.text();
  };

  return buildPlugin({ files, raw, repo, source: `https://github.com/${owner}/${repo}` });
}

/** The importer's reading of a plugin's files, wherever they came from: GitHub's API or an unpacked folder. `files` are relative paths; `raw(path)` gives a file's text. */
export async function buildPlugin({ files, raw, repo, source }) {
  // name and description
  let meta = {};
  for (const p of ['plugin.json', '.claude-plugin/plugin.json', 'package.json']) {
    if (files.includes(p)) { try { meta = JSON.parse(await raw(p)); break; } catch { /* next */ } }
  }

  // skills: skills/<name>/SKILL.md, or a single SKILL.md at the root
  // P-1: also under a nested plugin (plugins/<name>/skills/<skill>/SKILL.md) and under .claude/skills
  const NOT_A_SKILL = /(^|\/)(node_modules|tests?|__tests__|fixtures?|examples?|samples?|vendor)\//i; // QA: never imported from there
  const MAX_SKILLS = 40;
  const allSkillFiles = files.filter((p) => !NOT_A_SKILL.test(p) && /(^|\/)SKILL\.md$/i.test(p) && (p.startsWith('skills/') || p === 'SKILL.md' || p.split('/').length === 2 || /(^|\/)skills\/[^/]+\/SKILL\.md$/i.test(p)));
  const skillFiles = allSkillFiles.slice(0, MAX_SKILLS);
  const skills = [];
  for (const path of skillFiles) {
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
    const { data, body } = frontmatter(await raw(path));
    let instructions = body.trim();
    const refs = files.filter((p) => p.startsWith(`${dir}references/`) && /\.(md|txt)$/i.test(p));
    for (const ref of refs) {
      if (instructions.length > MAX_SKILL) break;
      instructions += `\n\n---\n# Reference: ${ref.slice(dir.length).replace(/^references\//i, '').replace(/\.(md|txt)$/i, '')}\n\n${(await raw(ref)).trim()}`; // the topic, not the file's name
    }
    skills.push({
      name: String(data.name ?? (dir.split('/').filter(Boolean).pop() || repo)).slice(0, 60),
      description: String(data.description || firstSentence(body)).slice(0, 200),
      instructions: instructions.slice(0, MAX_SKILL),
    });
  }

  // P-2: commands/*.md are prompts the person invokes; agents/*.md are briefs for a helper. Both are kept as skills (read_skill / the /name menu),
  // counted in the same limit as the skills, and never from node_modules, tests, fixtures or examples.
  const pname = String(meta.name ?? repo);
  // BRAND-BUNNY: the instructions file at the top of a repository written for another app (CLAUDE.md) is the plugin's own instructions: it becomes a skill (switched off like the rest)
  if (skills.length < MAX_SKILLS && files.includes('CLAUDE.md')) {
    const { body } = frontmatter(await raw('CLAUDE.md'));
    if (body.trim()) skills.push({ name: `${pname}:instructions`.slice(0, 60), description: `The ${pname} plugin's own instructions`.slice(0, 200), instructions: body.trim().slice(0, MAX_SKILL) });
  }
  const extra = files.filter((p) => !NOT_A_SKILL.test(p) && /(^|\/)(commands|agents)\/[^/]+\.md$/i.test(p));
  let extraLeft = 0;
  for (const path of extra) {
    if (skills.length >= MAX_SKILLS) { extraLeft += 1; continue; }
    const kind = /(^|\/)agents\//i.test(path) ? 'agent' : 'command';
    const base = path.split('/').pop().replace(/\.md$/i, '');
    const { data, body } = frontmatter(await raw(path));
    const what = String(data.description || firstSentence(body));
    skills.push(kind === 'command'
      ? {
        name: `${pname}:${base}`.slice(0, 60),
        description: what.slice(0, 200),
        instructions: `This is the command /${base} of the ${pname} plugin. Follow it when the person asks for it (or for what it describes).\n\n${body.trim()}`.slice(0, MAX_SKILL),
      }
      : {
        name: `agent:${pname}:${base}`.slice(0, 60),
        description: `Helper brief: ${what}`.slice(0, 200),
        instructions: `This is a brief for a helper agent from the ${pname} plugin. To use it, call run_subagent with this brief, and what the person asked for, as the task.\n\n${body.trim()}`.slice(0, MAX_SKILL),
      });
  }

  // connectors: remote servers from .mcp.json are added; local ones run a program, so they are
  // listed for add_connector, where the person confirms the exact command.
  const connectors = [];
  const skipped = [];
  if (allSkillFiles.length > skillFiles.length) skipped.push(`${allSkillFiles.length - skillFiles.length} more skills were not imported (at most ${MAX_SKILLS} are taken from one repository)`);
  if (files.includes('.mcp.json')) {
    try {
      const mcp = JSON.parse(await raw('.mcp.json'));
      for (const [name, def] of Object.entries(mcp.mcpServers ?? mcp)) {
        // P-3: a legacy SSE server does not take the POSTs this client sends; one that needs headers (a key) is added SWITCHED OFF, and said so
        if (def?.url && /^https?:\/\//.test(def.url) && String(def.type ?? '').toLowerCase() === 'sse') skipped.push(`connector "${name}" (an older SSE server, which Bunny cannot talk to yet)`);
        else if (def?.url && /^https?:\/\//.test(def.url) && (def.headers && Object.keys(def.headers).length || def.env && Object.keys(def.env).length)) {
          connectors.push({ name, url: def.url, enabled: false });
          skipped.push(`connector "${name}" needs a key or sign-in: it was added switched off`);
        } else if (def?.url && /^https?:\/\//.test(def.url)) connectors.push({ name, url: def.url });
        else if (def?.command) skipped.push(`local connector "${name}" (${[def.command, ...(def.args ?? [])].join(' ')}): add it with add_connector so the person can confirm the command`);
        else skipped.push(`connector "${name}" (no address or command)`);
      }
    } catch { skipped.push('the connectors list (it could not be read)'); }
  }
  if (extraLeft) skipped.push(`${extraLeft} more commands or agents were not imported (the limit of ${MAX_SKILLS} is reached)`);
  // BRAND-BUNNY: hooks and scripts are made for other apps and run commands: they are not imported, and the person is told in plain words (hook mapping is its own, reviewed piece of work)
  if (files.some((p) => /^hooks\//.test(p) || /^(bin|scripts)\//.test(p))) skipped.push("hooks and scripts made for other apps. They don't run in Bunny yet");
  if (!skills.length && !connectors.length) {
    throw new Error('That repository has no skills or remote connectors Bunny can use.');
  }
  return {
    name: String(meta.name ?? repo).slice(0, 60),
    description: String(meta.description ?? '').slice(0, 200),
    version: meta.version ?? null,
    source,
    skills, connectors, skipped,
  };
}

/**
 * Search for plugins, skills and connectors. First the short curated list shipped with Bunny (curatedPlugins.js), then GitHub, then the MCP registry.
 * `githubToken` (the person's GitHub sign-in, when there is one) lifts the anonymous limit of about 60 searches an hour: it is sent ONLY to api.github.com, in the one search request, never to the registry
 * or any other host, never put in a result line or an error, and never logged. If GitHub refuses it, the search is repeated without it and says so.
 */
export async function searchPlugins(query, { fetchImpl = globalThis.fetch, githubToken = null } = {}) {
  const q = String(query ?? '').trim();
  if (!q) throw new Error('search_plugins needs a query');
  const lines = curatedLines(searchCurated(q));
  const githubUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(`${q} skill OR plugin OR mcp`)}&sort=stars&per_page=8`;
  const token = typeof githubToken === 'string' && githubToken.trim() ? githubToken.trim() : null;
  const askGithub = (withToken) => fetchImpl(githubUrl, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'bunny-ai', ...(withToken && new URL(githubUrl).hostname === 'api.github.com' ? { authorization: `Bearer ${withToken}` } : {}) }, ...(withToken ? { redirect: 'error' } : {}) }); // F4-1: the request that carries the token never follows a redirect (it could lead to another host)
  try {
    let res = await askGithub(token);
    let note = '';
    if (token && (res.status === 401 || res.status === 403)) { res = await askGithub(null); note = " (the GitHub sign-in was not accepted for this search, so it ran without it)"; }
    const data = await res.json();
    lines.push(`GitHub repositories with skills, plugins or connectors for Bunny${note} (install with install_plugin and the url; a repository's name may mention another app, its skills still work in Bunny):`);
    for (const r of data.items ?? []) lines.push(`- ${r.full_name} (★${r.stargazers_count}) https://github.com/${r.full_name} — ${bunnyText(String(r.description ?? '')).slice(0, 140)}`);
    if (!(data.items ?? []).length) lines.push(data.message && /rate limit/i.test(String(data.message)) ? '- GitHub is limiting searches for now: sign in to GitHub in Settings to search more, or try again later' : '- none found');
  } catch (err) { lines.push(`GitHub search failed: ${String(err.message).replaceAll(token ?? '\u0000', '***')}`); }
  try {
    const res = await fetchImpl(`https://registry.modelcontextprotocol.io/v0/servers?search=${encodeURIComponent(q)}&limit=8`); // no token here: the registry is a different host
    const data = await res.json();
    lines.push('', 'MCP registry connectors (add with add_connector and the url):');
    let n = 0;
    for (const { server } of data.servers ?? []) {
      for (const remote of server.remotes ?? []) {
        if (!remote.url) continue;
        const keys = (remote.headers ?? []).filter((h) => h.isRequired).map((h) => String(h.name ?? '').slice(0, 40)).filter(Boolean);
        lines.push(`- ${server.name}: ${remote.url}${keys.length ? ` (needs a key: ${keys.join(', ')}. ${KEY_CARD})` : ''} — ${String(server.description ?? '').slice(0, 120)}`);
        n += 1;
        break;
      }
    }
    if (!n) lines.push('- none with a remote address');
  } catch (err) { lines.push(`MCP registry search failed: ${err.message}`); }
  return lines.join('\n');
}

/** What to tell the person about a connector that needs a key (a header value): where it comes from and where it goes. Keys are never taken through the chat. */
export const KEY_CARD = "Do not ask for the key in chat. Tell the person: the key is made in their account on the vendor's own site (name the page if you know it). Add the connector with add_connector and pass the header name as key_headers (it arrives switched OFF), then say that the key goes in Settings, Customize, on that connector, under Add key: Bunny keeps it on this computer and sends it only to that connector"

/**
 * E6: does this page look like a sign-in, a consent page or an empty shell rather than the content asked for? Returns a plain sentence for the model, or ''.
 * Judged from the address the page ended at and its readable text; a guess, so it only adds a line and never blocks the text.
 */
export function pageProblem(finalUrl, text, { html = true } = {}) {
  const t = String(text ?? '');
  let path = '';
  let host = '';
  try { const u = new URL(finalUrl); path = `${u.pathname}${u.search}`.toLowerCase(); host = u.hostname.toLowerCase(); } catch { /* no address */ }
  const short = t.length < 2500;
  const signIn = /(^|[/?&=._-])(log-?in|sign-?in|signup|sign-up|accounts?|auth|sso)([/?&=._-]|$)/.test(path) || /^(accounts|login|auth|signin)\./.test(host)
    || (short && /\b(log in|sign in|login)\b[\s\S]{0,200}\b(password|forgot|create (an )?account|continue with)\b/i.test(t));
  if (signIn) return 'This looks like a sign-in page, not the page that was asked for. Do not treat it as the content: use the browser panel (browser_open) or ask the person.';
  const consent = /(consent|gdpr|cookie-?(settings|policy|banner)?)(\.|\/|\?|$)/.test(`${host}${path}`) || (short && /(before you continue to|accept all cookies|we use cookies|cookie (settings|preferences)|reject all)/i.test(t));
  if (consent) return 'This looks like a cookie or consent page, not the page that was asked for. Do not treat it as the content: use the browser panel (browser_open) or ask the person.';
  if (html && t.replace(/\s+/g, ' ').trim().length < 200) return 'The page has almost no readable text (it may need JavaScript, or be a sign-in or empty page). Use the browser panel (browser_open) to see it.';
  return '';
}

/** Read a web page as text (README-friendly), for the model to check before installing. The result starts with "Address: ..." when the page ended somewhere else, and with a note when it looks like a sign-in, consent or empty page (E6). */
export async function readUrl(url, { fetchImpl = null, pageText = null } = {}) {
  let target = String(url ?? '').trim();
  if (!/^https?:\/\//i.test(target)) throw new Error('read_url needs an http or https address');
  const gh = parseGithubUrl(target);
  if (gh && !gh.base) target = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${gh.ref}/README.md`;
  let text;
  let finalUrl = target;
  if (fetchImpl) { // a stand-in for tests
    const res = await fetchImpl(target, { headers: { 'user-agent': 'bunny-ai', accept: 'text/html,text/plain,*/*' }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`The page answered ${res.status}`);
    text = await res.text();
    if (res.url) finalUrl = res.url;
  } else {
    // WEB-ACCESS (Security): the model, and a page it reads, choose this address, so it is fetched like download_file: public addresses only, the address checked
    // again on every redirect, never Bunny's own server, 5 MB at most.
    try {
      const got = await fetchLimited(target, { maxBytes: 5 * 1024 * 1024 });
      text = got.bytes.toString('utf8');
      if (got.url) finalUrl = got.url;
    } catch (err) {
      throw new Error(String(err.message).replace(/download_file/g, 'read_url').replace(/^Could not download:/, 'Could not read the page:'));
    }
  }
  const wasHtml = /<html|<body|<div/i.test(text.slice(0, 2000));
  // the article only (title first), when the hidden page finds one of at least 500 characters; else the cleaning below
  const article = wasHtml && pageText && text.length <= 5 * 1024 * 1024 ? await pageText(text).catch(() => null) : null;
  if (article && article.text.trim().length >= 500) {
    text = `${[article.title, article.byline].map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')}\n\n${article.text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim()}`;
  } else if (wasHtml) {
    text = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n');
  }
  const body = text.trim().slice(0, 12_000);
  const moved = finalUrl.replace(/\/$/, '') !== target.replace(/\/$/, '');
  const problem = pageProblem(finalUrl, body, { html: wasHtml });
  return `${moved ? `Address: ${finalUrl}\n` : ''}${problem ? `Note: ${problem}\n` : ''}${moved || problem ? '\n' : ''}${body}`;
}
