// A stand-in for llama-server.exe (BUNNY_FAKE_LOCAL tests). It checks the argv the way the real one would refuse it, reads the key file ONCE at start, answers /health with no key,
// everything else only with the key, and streams a short chat answer. The model "file" says how to misbehave: a first line of OOM (fail to allocate), EXIT (end at once), SLOW:<ms>.
import { createServer } from 'node:http';
import { readFileSync, appendFileSync, existsSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1]; };
if (argv[0] === '--version') { console.log('version: b12760 (stand-in)'); process.exit(0); }
if (argv[0] === '--list-devices') { console.log(['Available devices:', '  Vulkan0: Stand-in GPU (8192 MiB, 6000 MiB free)'].join('\n')); process.exit(0); }
const modelFile = flag('-m');
const keyFile = flag('--api-key-file');
const port = Number(flag('--port'));
if (flag('--host') !== '127.0.0.1') { console.error('refusing a host other than 127.0.0.1'); process.exit(2); }
for (const bad of ['--lora', '--lora-scaled', '--metrics', '--props', '-hf', '--models-dir', '--api-key']) if (argv.includes(bad)) { console.error(`refusing ${bad}`); process.exit(2); }
const mode = String(readFileSync(modelFile, 'utf8').split('\n')[0] ?? '').trim();
if (mode === 'OOM') { console.error('ggml_backend_cpu_buffer_type_alloc_buffer: failed to allocate buffer of size 9999999999'); process.exit(1); }
if (mode === 'EXIT') process.exit(3);
if ((process.env.FAKE_LLAMA_VULKAN_OOM === '1' || (process.env.FAKE_LLAMA_VULKAN_OOM === 'split-ok' && !argv.includes('--no-op-offload'))) && !(argv.includes('--device') && argv[argv.indexOf('--device') + 1] === 'none')) { console.error('ggml_vulkan: Device memory allocation of size 6234316800 failed.\nggml_vulkan: Requested buffer size exceeds device memory\nErrorOutOfDeviceMemory\nllama_context: failed to allocate Vulkan0 buffer of size 6234316800'); process.exit(1); }
if (process.env.FAKE_LLAMA_REJECT && argv.includes(process.env.FAKE_LLAMA_REJECT)) { console.error(`error: invalid argument: ${process.env.FAKE_LLAMA_REJECT}`); process.exit(1); } // a flag the program doesn't know
if (process.env.FAKE_LLAMA_VULKAN_OOM === 'always') { console.error('ErrorOutOfDeviceMemory\nfailed to allocate Vulkan0 buffer'); process.exit(1); }
const key = readFileSync(keyFile, 'utf8').trim(); // read once; the file may be deleted afterwards
const delay = /^SLOW:(\d+)$/.exec(mode)?.[1] ? Number(/^SLOW:(\d+)$/.exec(mode)[1]) : 0;

const server = createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"status":"ok"}'); return; }
  if (req.headers.authorization !== `Bearer ${key}`) { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"error":"Invalid API Key"}'); return; }
  if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[{"id":"fake"}]}'); return; }
  // the runner's own count of a request: with FAKE_LLAMA_COUNT=<text> a request holding that text is too long (900000 tokens), any other is short
  if (req.url === '/v1/chat/completions/input_tokens') {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => { const limit = Number(process.env.FAKE_LLAMA_LIMIT); if (limit) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ input_tokens: Math.ceil(raw.length / 4) })); return; } if (!process.env.FAKE_LLAMA_COUNT) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ input_tokens: raw.includes(process.env.FAKE_LLAMA_COUNT) ? 900000 : 5000 })); });
    return;
  }
  if (req.url.startsWith('/v1/chat/completions')) {
    if (process.env.FAKE_LLAMA_BODIES) { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { try { appendFileSync(process.env.FAKE_LLAMA_BODIES, `${b}\n`); } catch { /* a test aid only */ } }); } // a test aid: the request bodies, one per line
    const answer = (raw) => {
      // FAKE_LLAMA_400: refuse with these words, every request or those FAKE_LLAMA_400_WHEN names
      const when = process.env.FAKE_LLAMA_400_WHEN ?? ''; const sent = process.env.FAKE_LLAMA_400 ? JSON.parse(raw) : null; // 'tools', 'tool:<name>', 'systems' (more than one system message) or every request
      if (sent && (when === 'tools' ? sent.tools?.length : when.startsWith('tool:') ? sent.tools?.some((t) => t.function.name.includes(when.slice(5))) : when === 'systems' ? sent.messages.filter((m) => m.role === 'system').length > 1 : true)) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 400, message: process.env.FAKE_LLAMA_400, type: 'invalid_request_error' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (process.env.FAKE_LLAMA_DIE_ONCE && !existsSync(process.env.FAKE_LLAMA_DIE_ONCE)) { writeFileSync(process.env.FAKE_LLAMA_DIE_ONCE, '1'); res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'half an ans' } }] })}\n\n`, () => process.exit(9)); return; } // a test aid: the program dies in the middle of a reply
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'hello from the stand-in' } }] })}\n\ndata: [DONE]\n\n`);
      res.end();
    };
    if (process.env.FAKE_LLAMA_400 || process.env.FAKE_LLAMA_CALLS) { let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { const calls = JSON.parse(process.env.FAKE_LLAMA_CALLS ?? '[]'); const done = process.env.FAKE_LLAMA_CALLS ? JSON.parse(raw).messages.filter((m) => m.role === 'tool').length : 0; const call = calls[done]; if (!call) return answer(raw); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${done}`, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`); }); } else answer('');
    return;
  }
  res.writeHead(404); res.end();
});
setTimeout(() => server.listen(port, '127.0.0.1'), delay);
process.on('SIGTERM', () => process.exit(0));
