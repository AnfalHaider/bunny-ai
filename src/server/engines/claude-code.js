/**
 * CLI-ENGINES §3.2: the Claude Code adapter (pin 2.1.311). Everything here is what the S1 spike showed, kept as data and pure functions so the tests can hold it:
 *
 *   full mode (per-call approval) needs ALL of these layers; if any is missing the run is restricted:
 *     CE-1.7   a PreToolUse hook on every tool, wrapped so every failure it can catch is a deny
 *     CE-1.8   --permission-prompts none, --setting-sources user with an isolated empty CLAUDE_CONFIG_DIR, no permissions.allow anywhere, never bypassPermissions / acceptEdits /
 *              --dangerously-skip-permissions / --permission-prompt-tool; in Plan mode also --permission-mode plan
 *     CE-1.9   Bunny's rules copied into --settings as permissions.deny (every deny rule, hidden path, the data folder, engine homes, protected folders, key folders, AND every read-Ask path);
 *              never permissions.ask, never permissions.allow
 *     CE-1.10  the stream watchdog (every tool_use must have a bridge request from the hook before its tool_result)
 *     CE-1.11  a hook timeout above the longest an Ask card waits, and the bridge answers deny itself before that
 *   restricted mode: --restricted (no command tools, no WebFetch, file tools confined to the working folders), the same --disallowedTools, no MCP config; the staged copy and the diff review judge writes.
 */
import { join, resolve } from 'node:path';
import { createEventQueue, EngineEventError, cutResult } from './events.js';
import { HOOK_OWN_LIMIT_MS, HOOK_TIMEOUT_SECONDS } from './bridge-server.js';
import { mapClaudeCall } from './bridge.js';

export const profile = Object.freeze({
  id: 'claude-code', label: 'Claude Code', transport: 'jsonl', approvals: 'per-call', wire: 'messages', auth: ['account', 'local'], resume: true, runtime: 'native',
  recommendedAuth: 'account', recommendedReason: 'Sign in with your own Anthropic account: it is the way Anthropic supports Claude Code. Local mode is not supported by Anthropic.',
  authAvailable: Object.freeze({ account: true, local: true }),
  get expectedTools() { return EXPECTED_TOOLS; },
});

/** LT-2: what to do when the engine's tool list is refused. */
const INIT_NEXT_STEP = " To carry on now, switch this chat's engine to Bunny (the engine chip under the message box); then tell whoever looks after Bunny which tool it was.";

/** The tools Bunny turns off in BOTH modes (S1 addendum 3, proven; plus the agent-control tools named the same way). The subagent tool is `Agent` to the hook and `Task` in the tools list. */
/** With the engine's own rules (Bunny's engine off) the prompt tool is on, and with it three interactive tools appear in system/init (S1 spike line ER-4): they are not offered. */
export const ENGINE_RULES_DISALLOWED = Object.freeze(['AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode']);

export const DISALLOWED_TOOLS = Object.freeze([
  'WebSearch', 'Agent', 'Task', 'Skill', 'CronCreate', 'CronDelete', 'CronList', 'EnterWorktree', 'ExitWorktree',
  'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate', 'TaskStop', 'SendMessage', 'ListAgents', 'ScheduleWakeup', 'Workflow', 'ReportFindings', 'Monitor',
  'RemoteTrigger', // LT-1: Claude Code 2.1.311 lists it in system/init once signed in to an account (the S1 spike never saw it); it starts remote runs, so it is turned off, not allowed
]);

/** E13: a tool name Bunny will put on --disallowedTools after a run listed it: letters, digits and underscore only, short. Anything else is never passed on to a command line. */
export const TOOL_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
export const MAX_NEW_TOOLS = 10;

/**
 * E13: what to do when system/init lists tools Bunny does not expect. One of:
 *  { extra: [] }                      nothing unexpected: carry on
 *  { stop: 'reason' }                 stop at once, never retry (a command tool in restricted mode, a name that is not a plain tool name, an outside MCP tool, more than ten)
 *  { retry: [names] }                 end the process, start once more fresh with these names added to --disallowedTools
 * The strict check in the reader still runs on the second start, so a tool that cannot be turned off still stops the run.
 */
export function initRetryPlan({ listed, expected, mode = 'full' }) {
  const allowed = new Set(expected);
  const extra = listed.filter((t) => !allowed.has(t) && !t.startsWith('mcp__bunny'));
  if (!extra.length) return { extra: [] };
  if (mode === 'restricted' && listed.some((t) => ['Bash', 'PowerShell', 'WebFetch'].includes(t))) return { stop: 'a command tool in restricted mode' };
  if (extra.length > MAX_NEW_TOOLS) return { stop: 'more than ten tools Bunny does not expect' };
  if (extra.some((t) => !TOOL_NAME.test(t))) return { stop: 'a tool name Bunny cannot turn off by name' };
  if (extra.some((t) => t.startsWith('mcp__'))) return { stop: 'a tool from another connector' };
  return { retry: [...new Set(extra)] };
}

/** What `system/init` may list (CE-1.16): the pin's expected set. Anything else stops the run, so a renamed or new tool after an update is caught. */
export const EXPECTED_TOOLS = Object.freeze({
  full: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'NotebookEdit', 'Bash', 'WebFetch', 'ToolSearch'],
  restricted: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'NotebookEdit', 'ToolSearch'],
});

/** The environment variables that switch the engine's own traffic and self-update off (S1 set-up; its proxy check saw no host but the stand-in). */
export const QUIET_ENV = Object.freeze({
  DISABLE_AUTOUPDATER: '1', DISABLE_UPDATES: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1',
});

const forward = (p) => String(p).replace(/\\/g, '/');

/** A Bunny wildcard command rule as a Claude Code Bash rule. */
const bashRule = (pattern) => `Bash(${String(pattern).trim()})`;

/**
 * The `permissions.deny` list for Bunny's settings (CE-1.9). Inputs: `rules` (permissionRules, already merged for the folder), `root` (the workspace), `protect` (data folder, engine homes, protected
 * folders: absolute), `keyFolders` (absolute), `hidden` (extra hidden absolute paths). Every read-Ask path is denied too: S1 showed a hook allow does not pass a permissions.ask read with
 * --permission-prompts none. The list has only Read(), Edit() and Bash() rules and never anything that allows.
 */
export function denyRules({ rules = [], root, protect = [], keyFolders = [], hidden = [] } = {}) {
  const out = new Set();
  // EN-3 (spike S1): on Windows Claude Code honours an absolute deny rule written as `//c/Users/...` (drive letter, no colon) or `C:/Users/...`; the form `//C:/Users/...` is NOT honoured. Both working forms are written.
  const absForms = (p) => {
    const f = forward(resolve(p));
    const m = /^([A-Za-z]):(\/.*)?$/.exec(f);
    return m ? [`//${m[1].toLowerCase()}${m[2] ?? ''}`, `${m[1].toUpperCase()}:${m[2] ?? '/'}`] : [`//${f.replace(/^\/+/, '')}`];
  };
  for (const p of [...protect, ...keyFolders, ...hidden]) {
    if (!p) continue;
    for (const form of absForms(p)) for (const tool of ['Read', 'Edit']) { out.add(`${tool}(${form})`); out.add(`${tool}(${form.replace(/\/$/, '')}/**)`); }
  }
  for (const r of rules) {
    if (!r || (r.effect !== 'deny' && !(r.effect === 'ask' && r.kind === 'path' && r.ops === 'reads'))) continue;
    if (r.kind === 'command') { if (r.effect === 'deny') out.add(bashRule(r.pattern)); continue; }
    if (r.kind === 'path') {
      const pattern = forward(r.pattern).replace(/^\.\//, '');
      const rel = `./${pattern}`;
      if (r.ops === 'reads') { out.add(`Read(${rel})`); if (!/[*?]/.test(pattern)) out.add(`Read(${rel}/**)`); }
      else if (r.effect === 'deny') { out.add(`Edit(${rel})`); if (!/[*?]/.test(pattern)) out.add(`Edit(${rel}/**)`); }
    }
  }
  void root;
  return [...out].sort();
}

/** Bunny's `--settings` file content: the hook on every tool and the deny list. No allow, no ask, no other key. */
export function buildSettings({ hookCommand, deny, engineRules = null }) {
  // With Bunny's engine ON no allow and no ask ever goes in. With it OFF (ENGINE-RULES) the person's own engine rules are written: they are the engine's rules, set in Bunny.
  const permissions = { deny: [...new Set([...deny, ...(engineRules?.deny ?? [])])] };
  if (engineRules?.ask?.length) permissions.ask = [...engineRules.ask];
  if (engineRules?.allow?.length) permissions.allow = [...engineRules.allow];
  return {
    hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: hookCommand, timeout: HOOK_TIMEOUT_SECONDS }] }] },
    permissions,
  };
}

/** The hook command: the absolute path of Bunny's own runtime and of the script, quoted, never a bare `node` (the W29-1 lesson). The runtime runs the script as Node (ELECTRON_RUN_AS_NODE=1 is in the environment). */
export function hookCommandLine(runtimePath, hookPath) {
  const q = (p) => `"${forward(p)}"`;
  return `${q(runtimePath)} ${q(hookPath)}`;
}

/** The command line (no prompt in it): the prompt goes to stdin as stream-json. */
export function buildArgs({ mode = 'full', planMode = false, settingsPath, resumeId = null, model = null, rules = 'bunny', mcpConfigPath = null, alsoDisallow = [] }) {
  // Bunny's engine ON: the engine may not ask anyone (an ask is a deny). OFF: its questions go to Bunny's per-run prompt tool, which shows a card (ER-4).
  const prompts = rules === 'engine' ? ['--permission-prompt-tool', 'mcp__bunny__approve'] : ['--permission-prompts', 'none'];
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    ...prompts, '--setting-sources', 'user', '--settings', settingsPath, ...(rules === 'engine' && mcpConfigPath ? ['--mcp-config', mcpConfigPath] : []), '--strict-mcp-config', '--disallowedTools', ...DISALLOWED_TOOLS, ...(rules === 'engine' ? ENGINE_RULES_DISALLOWED : []), ...alsoDisallow.filter((n) => TOOL_NAME.test(n))];
  if (planMode) args.push('--permission-mode', 'plan');
  if (mode === 'restricted') args.push('--restricted');
  if (resumeId) args.push('--resume', resumeId);
  if (model) args.push('--model', model);
  return args;
}

/** The vendor's own sign-in commands, run in the account config folder only (spec 7.1). Bunny reads only the answer 'signed in or not', never the credential. */
export const AUTH_COMMANDS = Object.freeze({ status: ['auth', 'status', '--json'], login: ['auth', 'login'], logout: ['auth', 'logout'] });

/** v0.1.14.1: the sign-in page address the vendor's own `auth login` prints, when it does. Only an https address on the vendor's own sites (claude.ai, claude.com, anthropic.com and their sub-sites) is returned, never anything else
 * the program printed; the person opens it in the browser with one click. Returns the address or null. */
const SIGNIN_HOSTS = /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/i;
export function signInUrlFrom(text) {
  for (const m of String(text ?? '').matchAll(/https:\/\/[^\s"'<>`\\]+/g)) {
    const raw = m[0].replace(/[.,;:!?)\]]+$/, '');
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' && !u.username && !u.password && SIGNIN_HOSTS.test(u.hostname) && raw.length <= 4000) return u.href;
    } catch { /* not an address */ }
  }
  return null;
}

/**
 * Everything one run needs: { file, args, env, settings, expectedTools }. `home` is the isolated folder for this engine, mode and chat (CLAUDE_CONFIG_DIR, and HOME/USERPROFILE/APPDATA so the person's own
 * ~\.claude is never found). Local mode carries the endpoint's address and the run's token and nothing of a vendor; account mode carries no endpoint token (§7.3).
 */
export function buildRun({ exe, home, hookPath, runtimePath, bridge, endpoint = null, auth = 'account', mode = 'full', planMode = false, resumeId = null, deny = [], model = null, usePowerShell = false, configDir = null, rules = 'bunny', engineRules = null, approve = null, alsoDisallow = [] }) {
  const settingsPath = join(home, 'bunny-settings.json');
  const mcpConfigPath = rules === 'engine' ? join(home, 'bunny-mcp.json') : null;
  const settings = buildSettings({ hookCommand: hookCommandLine(runtimePath, hookPath), deny, engineRules: rules === 'engine' ? engineRules : null });
  const env = {
    ...QUIET_ENV,
    CLAUDE_CONFIG_DIR: configDir ?? join(home, 'config'), HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
    ELECTRON_RUN_AS_NODE: '1', BUNNY_BRIDGE_PORT: String(bridge.port), BUNNY_BRIDGE_TOKEN: bridge.token, BUNNY_HOOK_LIMIT_MS: String(HOOK_OWN_LIMIT_MS),
  };
  if (auth === 'local') {
    if (!endpoint) throw new Error('Local mode needs the endpoint.');
    env.ANTHROPIC_BASE_URL = endpoint.base.replace(/\/v1$/, ''); env.ANTHROPIC_API_KEY = endpoint.token; env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS = '1';
  }
  // The spike (ER-4) showed Claude Code ends a waiting MCP tool at 60 s ("The operation timed out", a deny): the card needs up to Bunny's 150 s limit, so the engine's MCP tool timeout is set above it.
  if (rules === 'engine' && approve) { env.BUNNY_APPROVE_TOKEN = approve.token; env.MCP_TOOL_TIMEOUT = String(MCP_TOOL_TIMEOUT_MS); }
  if (usePowerShell) env.CLAUDE_CODE_USE_POWERSHELL_TOOL = '1';
  const tools = [...EXPECTED_TOOLS[mode === 'restricted' ? 'restricted' : 'full']];
  if (usePowerShell && mode !== 'restricted') tools.push('PowerShell');
  return { file: exe, args: buildArgs({ mode, planMode, settingsPath, resumeId, model, rules, mcpConfigPath, alsoDisallow }), env, settings, settingsPath, mcpConfigPath, mcpConfig: rules === 'engine' && approve ? mcpConfig(approve.url) : null, expectedTools: tools };
}

// ---------------------------------------------------------------- reading the stream

const TOP_TYPES = new Set(['system', 'assistant', 'user', 'result', 'stream_event', 'rate_limit_event', 'keep_alive', 'tool_progress', 'control_response']);
/** A tool_result that the ENGINE refused before running anything (validation, "no such tool", a permission it could not ask): no bridge request is expected for these (S1). */
const ENGINE_REFUSAL = /^(<tool_use_error>|Permission for this tool use was denied|Claude requested permissions|PreToolUse:[A-Za-z_]+ hook error)/;

const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((c) => (typeof c === 'string' ? c : c?.text ?? '')).join('') : '');

/**
 * The reader for one run. `feed(line)` takes a stdout line and pushes events into the queue; it throws EngineEventError for anything that cannot be read (M6).
 * `bridge.seen(id)` says whether the hook asked about a tool_use id. The watchdog (CE-1.10): a tool_result for a tool that the hook never asked about means the hook is not working;
 * `onWatchdog(reason)` is called ONCE and the run must be stopped by the caller. A tool_result for an id that was never a tool_use also trips it.
 */
export function createClaudeReader({ queue = createEventQueue(), bridge, mode = 'full', expectedTools = EXPECTED_TOOLS.full, onWatchdog = () => {}, toolIsChecked = () => true } = {}) {
  const calls = new Map(); // tool_use id -> { name, input }
  let sawDelta = false; let tripped = false; let initSeen = false; let resultSeen = false;
  const trip = (reason) => { if (tripped) return; tripped = true; onWatchdog(reason); queue.push({ type: 'error', code: 'watchdog', message: reason }); };

  function onAssistant(msg) {
    const blocks = Array.isArray(msg?.message?.content) ? msg.message.content : [];
    for (const b of blocks) {
      if (b?.type === 'tool_use' && typeof b.id === 'string') {
        calls.set(b.id, { name: b.name, input: b.input });
        queue.push({ type: 'tool-start', callId: b.id, name: mapClaudeCall(b.name, b.input).name ?? 'run_command', input: b.input && typeof b.input === 'object' ? b.input : {}, engineTool: b.name });
      } else if (b?.type === 'text' && typeof b.text === 'string' && b.text && !sawDelta) queue.push({ type: 'text', delta: b.text });
      else if (b?.type === 'thinking' && typeof b.thinking === 'string' && b.thinking && !sawDelta) queue.push({ type: 'thinking', delta: b.thinking });
    }
  }
  function onUser(msg) {
    const blocks = Array.isArray(msg?.message?.content) ? msg.message.content : [];
    for (const b of blocks) {
      if (b?.type !== 'tool_result') continue;
      const id = String(b.tool_use_id ?? '');
      const call = calls.get(id);
      const body = textOf(b.content);
      if (!call) { trip('stopped: a tool finished that Bunny never saw start.'); return; }
      const refusedByEngine = Boolean(b.is_error) && ENGINE_REFUSAL.test(body);
      if (!refusedByEngine && toolIsChecked(call.name) && !bridge.seen(id)) { trip("stopped: Bunny's check did not run."); return; }
      queue.push({ type: 'tool-end', callId: id, ok: !b.is_error, output: cutResult(body, 8000) });
    }
  }

  return {
    queue,
    get tripped() { return tripped; },
    feed(line) {
      let msg;
      try { msg = JSON.parse(line); } catch { throw new EngineEventError('Claude Code sent a line that is not JSON: the run was stopped.'); }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') throw new EngineEventError('Claude Code sent a line with no type: the run was stopped.');
      if (!TOP_TYPES.has(msg.type)) throw new EngineEventError(`Claude Code sent an event of a kind Bunny does not know ("${msg.type.slice(0, 30)}"): the run was stopped.`);
      if (typeof msg.session_id === 'string' && msg.session_id && !calls.has('__session')) { calls.set('__session', true); queue.push({ type: 'session', engineSessionId: msg.session_id }); }
      if (msg.type === 'system' && msg.subtype === 'init') {
        initSeen = true;
        const listed = Array.isArray(msg.tools) ? msg.tools.map(String) : null;
        if (!listed) throw new EngineEventError('Claude Code did not list its tools: the run was stopped.');
        const allowed = new Set(expectedTools);
        const extra = listed.filter((t) => !allowed.has(t) && !t.startsWith('mcp__bunny'));
        if (extra.length) throw new EngineEventError(`Claude Code offers a tool Bunny does not expect (${extra.slice(0, 3).join(', ')}): the run was stopped. To carry on now, switch this chat's engine to Bunny (the engine chip under the message box); then tell whoever looks after Bunny which tool it was.`);
        if (mode === 'restricted' && listed.some((t) => ['Bash', 'PowerShell', 'WebFetch'].includes(t))) throw new EngineEventError('Claude Code offers a command tool in restricted mode: the run was stopped.');
      } else if (msg.type === 'stream_event') {
        const d = msg.event?.delta;
        if (d?.type === 'text_delta' && typeof d.text === 'string') { sawDelta = true; queue.push({ type: 'text', delta: d.text }); }
        else if (d?.type === 'thinking_delta' && typeof d.thinking === 'string') { sawDelta = true; queue.push({ type: 'thinking', delta: d.thinking }); }
      } else if (msg.type === 'assistant') { onAssistant(msg); sawDelta = false; }
      else if (msg.type === 'user') onUser(msg);
      else if (msg.type === 'result') {
        resultSeen = true;
        const u = msg.usage ?? {};
        queue.push({ type: 'usage', input: Number(u.input_tokens ?? 0) + Number(u.cache_read_input_tokens ?? 0), output: Number(u.output_tokens ?? 0) });
        if (msg.is_error || String(msg.subtype ?? '').startsWith('error')) queue.push({ type: 'error', code: 'engine', message: cutResult(String(msg.result ?? msg.subtype ?? 'The engine ended with an error.'), 600) });
        else queue.push({ type: 'done', stopReason: String(msg.stop_reason ?? msg.subtype ?? 'end_turn') });
      }
    },
    /** Called when the process has ended: a run that never printed `system/init` or a `result` is an error (M6). */
    ended({ code, stderr = '' }) {
      if (tripped) { queue.end(); return; }
      if (!initSeen) queue.push({ type: 'error', code: 'engine.start', message: `Claude Code did not start (${cutResult(stderr.trim() || `exit code ${code}`, 300)}).` });
      else if (!resultSeen && !queue.hadError) queue.push({ type: 'error', code: 'engine.ended', message: 'Claude Code stopped before it finished.' });
      queue.end();
    },
  };
}

// ---------------------------------------------------------------- one run

import { mkdir, writeFile } from 'node:fs/promises';
import { createBridgeServer } from './bridge-server.js';
import { hookIntact, writeHook } from './hook-script.js';
import { killTree, spawnEngine } from './process.js';
import { createEndpoint } from './endpoint.js';
import { createApproveServer, mcpConfig } from './approve-server.js';

export const MCP_TOOL_TIMEOUT_MS = 200_000;
import { createBridge } from './bridge.js';

/**
 * Start one Claude Code run. Resolves { events, stop(), bridge } once the process has been started; events end with `done` or `error`.
 *
 * `judge({ tool, input, id, agent })` is the bridge's decision (createBridge(...).claude). `launcher` is an optional program and arguments put in front of the CLI's own (tests run a fake engine
 * through node). The prompt goes to stdin as one stream-json user message and never on the command line (CE-8). On stop, on a watchdog trip, on an error, and at the end the whole process tree is killed
 * and the bridge listener is closed: no engine process outlives its run.
 */
export async function startClaude({ cwd, prompt, home, exe, runtimePath = process.execPath, auth = 'account', upstream = null, onEndpointUsage = null, endpointOptions = {}, mode = 'full', planMode = false, resumeId = null, deny = [], judge, onDecision = null, signal = null, usePowerShell = false, model = null, launcher = null, silenceMs = 0, extraEnv = {}, configDir = null, rules = 'bunny', engineRules = null, decide = null, onQuestion = null, approveLimitMs = undefined, log = (m) => console.warn(m) }) {
  const queue = createEventQueue();
  const bridgeServer = createBridgeServer({ judge, onDecision });
  const { port } = await bridgeServer.start();
  let run = null; let stopped = false; let endpoint = null; let started = null; let approveServer = null; let approve = null; let spawnPlan = null; let launch = null;
  const finish = async () => { await bridgeServer.close().catch(() => {}); await endpoint?.close().catch(() => {}); await approveServer?.close().catch(() => {}); };
  try {
    if (auth === 'local') {
      if (!upstream) throw new Error('Local mode needs a model to talk to.');
      const allowed = new Set(planExpected(mode, usePowerShell));
      endpoint = createEndpoint({ upstream, label: model ?? 'bunny', onUsage: onEndpointUsage, onToolList: (names) => { const extra = names.filter((n) => !allowed.has(n)); return extra.length ? `Claude Code offered a tool Bunny does not allow: ${extra.slice(0, 3).join(', ')}.${INIT_NEXT_STEP}` : true; }, ...endpointOptions });
      started = await endpoint.start();
    }
    if (rules === 'engine') {
      if (!decide) throw new Error('The engine\'s own rules need a way to ask the person.');
      approveServer = createApproveServer({ decide, onQuestion, ...(approveLimitMs ? { limitMs: approveLimitMs } : {}) });
      approve = await approveServer.start();
    }
    await mkdir(configDir ?? join(home, 'config'), { recursive: true });
    const hook = await writeHook(join(home, 'hook'));
    if (!(await hookIntact(hook.path))) throw new Error('The check script could not be written.');
    spawnPlan = (resume, alsoDisallow) => buildRun({ exe, home, hookPath: hook.path, runtimePath, bridge: { port, token: bridgeServer.token }, endpoint: started ? { base: started.base, token: started.token } : null, auth, mode, planMode, resumeId: resume, deny, model, usePowerShell, configDir, rules, engineRules, approve, alsoDisallow });
    const plan = spawnPlan(resumeId, []);
    await writeFile(plan.settingsPath, JSON.stringify(plan.settings, null, 1), { mode: 0o600 });
    if (plan.mcpConfigPath && plan.mcpConfig) await writeFile(plan.mcpConfigPath, JSON.stringify(plan.mcpConfig, null, 1), { mode: 0o600 });
    const file = launcher ? launcher[0] : plan.file;
    const args = launcher ? [...launcher.slice(1), plan.file, ...plan.args] : plan.args;
    launch = (p) => spawnEngine({ file: launcher ? launcher[0] : p.file, args: launcher ? [...launcher.slice(1), p.file, ...p.args] : p.args, cwd, extraEnv: { ...p.env, ...extraEnv } });
    run = spawnEngine({ file, args, cwd, extraEnv: { ...plan.env, ...extraEnv } });
  } catch (err) { await finish(); throw err; }

  const makeReader = () => createClaudeReader({ queue, bridge: bridgeServer, mode, expectedTools: planExpected(mode, usePowerShell), onWatchdog: () => { stopped = true; run.kill(); } });
  let reader = makeReader();
  const promptLine = `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: String(prompt) }] } })}\n`;
  const stop = async () => { stopped = true; try { run.end(); } catch { /* ended */ } await run.kill(); };
  signal?.addEventListener?.('abort', () => { stop(); }, { once: true });
  run.write(promptLine);

  (async () => {
    let timer = null;
    const arm = () => { if (!silenceMs) return; clearTimeout(timer); timer = setTimeout(() => { if (!stopped) { stopped = true; queue.push({ type: 'error', code: 'silent', message: 'Claude Code printed nothing for too long: the run was stopped.' }); run.kill(); } }, silenceMs); };
    arm();
    // E13: nothing the engine prints before its tool list is used (no text, no tool call, no session id) until the list is known to be expected; one unexpected list gets one fresh start
    let held = []; let initDecided = false; let retried = false;
    const feedAll = async (lines) => { for (const l of lines) { reader.feed(l); if (reader.tripped) return true; if (l.includes('"type":"result"')) run.end(); } return false; };
    try {
      let again = true;
      while (again) {
        again = false;
        for await (const line of run.lines) {
          arm();
          if (initDecided) { if (await feedAll([line])) break; continue; }
          held.push(line);
          let msg = null; try { msg = JSON.parse(line); } catch { /* the reader reports it */ }
          if (!(msg && msg.type === 'system' && msg.subtype === 'init' && Array.isArray(msg.tools))) { if (held.length > 50) { initDecided = true; if (await feedAll(held.splice(0))) break; } continue; }
          const plan = initRetryPlan({ listed: msg.tools.map(String), expected: planExpected(mode, usePowerShell), mode });
          if (!plan.retry || retried) { initDecided = true; if (await feedAll(held.splice(0))) break; continue; } // a stop reason, nothing unexpected, or the one retry is used: the strict check runs as it always did
          retried = true; held = [];
          log(`Claude Code listed tools Bunny does not expect: ${msg.tools.map(String).join(', ')}. Turned off for a fresh start: ${plan.retry.join(', ')}.`);
          // a stop (the person's Stop, an abort signal, a watchdog) that comes before or during the restart wins: nothing is started after it, and `stopped` is never switched back off
          if (stopped || signal?.aborted) { initDecided = true; break; }
          const old = run; try { old.end(); } catch { /* ended */ } await old.kill();
          if (stopped || signal?.aborted) { initDecided = true; break; }
          const next = spawnPlan(resumeId, plan.retry); // a chat that had a conversation resumes the SAME one (the first process's own new session is never used); a new chat stays fresh
          run = launch(next);
          reader = makeReader();
          queue.push({ type: 'notice', text: `Bunny turned off ${plan.retry.length === 1 ? 'a tool' : 'tools'} Claude Code offered that Bunny does not use (${plan.retry.join(', ')}) and started again.` });
          run.write(promptLine);
          again = true; break;
        }
      }
      if (!initDecided && held.length) { initDecided = true; await feedAll(held.splice(0)); } // the process ended before its tool list: the reader says so
    } catch (err) {
      queue.push({ type: 'error', code: err.code ?? 'engine.event', message: err.message });
      stopped = true;
      await run.kill();
    }
    clearTimeout(timer);
    const code = await Promise.race([run.exited, new Promise((r) => setTimeout(() => r(null), 5000))]);
    if (code === null) await run.kill();
    reader.ended({ code, stderr: run.stderr() });
    await finish();
  })();

  return { events: queue, stop, bridge: bridgeServer, approve: approveServer, get pid() { return run.child.pid; }, get stopped() { return stopped; } };
}

const planExpected = (mode, usePowerShell) => { const t = [...EXPECTED_TOOLS[mode === 'restricted' ? 'restricted' : 'full']]; if (usePowerShell && mode !== 'restricted') t.push('PowerShell'); return t; };

export { createBridge, killTree };
