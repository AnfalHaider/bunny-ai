// A stand-in connector for tests: MCP_TOOLS tools (default 6) named <MCP_PREFIX>_tool_N, each with a description of MCP_WORDS characters; MCP_ODD=1 adds one with a schema a model program may not be able to read.
import { createInterface } from 'node:readline';
const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
const prefix = process.argv[2] ?? 'alpha';
const words = 'w'.repeat(Number(process.argv[3] ?? 40));
const tools = Array.from({ length: 6 }, (_, i) => ({ name: `${prefix}_tool_${i}`, description: words, inputSchema: { type: 'object', properties: { q: { type: 'string' } } } }));
if (process.argv[4] === 'odd') tools.push({ name: 'odd_shape', description: 'odd', inputSchema: { type: 'object', properties: { q: { not: {} } } } });
createInterface({ input: process.stdin }).on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') send({ id: msg.id, result: { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: prefix, version: '1' } } });
  else if (msg.method === 'tools/list') send({ id: msg.id, result: { tools } });
  else if (msg.id != null && msg.method) send({ id: msg.id, error: { code: -32601, message: 'unknown method' } });
});
