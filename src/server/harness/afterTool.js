/** Piece B owns this file. P0 stub: records the address of a page the tools read, for the source ledger (G's sawSource). */
import { sawSource } from './research.js';

const URL_TOOLS = new Set(['read_url', 'browser_open', 'web_fetch']);
/** Called after every tool result. */
export function afterTool(ctx, name, args, result) {
  void result;
  if (URL_TOOLS.has(name) && typeof args?.url === 'string') sawSource(ctx, args.url);
}
