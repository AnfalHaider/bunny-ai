/**
 * v0.1.20 piece B: called after every tool result. It feeds the evidence the checklist, the plan and the questions work from (what ran, what was written, what was read), and passes
 * the address of a page the tools read to the source ledger (piece G's sawSource). A hook never stops the reply: it only records.
 */
import { sawSource } from './research.js';

const URL_TOOLS = new Set(['read_url', 'browser_open', 'web_fetch']);
const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'make_office_file', 'save_artifact_file', 'append_file', 'create_file']);
const READ_TOOLS = new Set(['read_file', 'read_pc_file', 'view_file', 'read_image']);
const NOT_WORK = new Set(['update_tasks', 'ask_user', 'find_tools', 'request_capability']);
const REFUSED = /^(?:ERROR\b|.{0,80}\bwas not run\b|.{0,80}\bis not available in this reply\b|The person did not answer)/s;

/** Called after every tool result. */
export function afterTool(ctx, name, args, result) {
  if (URL_TOOLS.has(name) && typeof args?.url === 'string') sawSource(ctx, args.url, result); // the page text feeds piece G's link and name checks
  const b = (ctx.state.b ??= { tools: 0, written: [], readFiles: [], ran: 0, shots: 0, doingAt: {}, wroteAt: {}, refused: {}, forced: false, nudged: false });
  if (NOT_WORK.has(name)) return;
  const text = typeof result === 'string' ? result : '';
  if (REFUSED.test(text)) return; // a refusal is not work: it must not make a step look done
  b.tools += 1;
  const path = String(args?.path ?? args?.file ?? args?.file_path ?? '').replace(/\\/g, '/');
  if (WRITE_TOOLS.has(name) && path) b.written.push(path);
  if (READ_TOOLS.has(name) && path) b.readFiles.push(path);
  if (name === 'run_command' || name === 'start_process') b.ran += 1;
  if (/screenshot/i.test(name)) b.shots += 1;
}
