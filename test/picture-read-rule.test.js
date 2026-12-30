import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startApp, post } from './helpers.js';

/**
 * A picture the person's read rules close, or put behind a card, is treated by make_word and make_powerpoint as read_file treats it.
 * Closed: refused with read_file's words, the same for a closed picture, a closed non-picture, a closed big file and a missing one. Ask: the same card. Invented files, a scripted model.
 */

// a tiny but valid PNG header (8 bytes signature, IHDR chunk of 1 x 1) followed by padding
function png() {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(1, 16); b.writeUInt32BE(1, 20);
  return b;
}
const j = { 'content-type': 'application/json' };
const sse = (d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;

/** The real app, a scripted model that asks for one tool call; returns the tool's answer text as the model sees it (the "result" of the tool event). */
async function appWith(t, rules) {
  const { base } = await startApp(t, { fake: false });
  let call = null;
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw); const done = body.messages.some((m) => m.role === 'tool'); res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!done && call) res.end(sse({ tool_calls: [{ index: 0, id: 'c1', function: { name: call.name, arguments: JSON.stringify(call.args) } }] }) + 'data: [DONE]\n\n');
      else res.end(sse({ content: 'done' }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: rules }) });
  return async (name, args) => {
    const dir = await mkdtemp(join(tmpdir(), 'bunny-pic-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    await writeFile(join(dir, 'closed.png'), png()); await writeFile(join(dir, 'open.png'), png()); await writeFile(join(dir, 'closed-text.png'), 'this is text, not a picture');
    await writeFile(join(dir, 'closed-big.png'), Buffer.concat([png(), Buffer.alloc(11 * 1024 * 1024)]));
    call = { name, args };
    const { body: s } = await post(base, '/api/sessions', { title: 'pic', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
    const text = (await (await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }) })).text()).replace(/\n/g, ' ');
    const m = /"status":"(\w+)","result":"((?:[^"\\]|\\.){0,400})/.exec(text) ?? [];
    return { status: m[1], text: String(m[2] ?? '').replace(/\\"/g, '"') };
  };
}
const CLOSED = [{ kind: 'path', effect: 'deny', pattern: 'closed*', ops: 'reads' }];
const word = (p) => ({ path: 'o.docx', blocks: [{ type: 'image', path: p, width_cm: 5 }] });
const slide = (p) => ({ path: 'o.pptx', slides: [{ title: 'x', image: { path: p } }] });
const shape = (text, name) => String(text).split(name).join('<name>');

for (const [label, tool, make] of [['make_word', 'make_word', word], ['make_powerpoint', 'make_powerpoint', slide]]) {
  test(label + ': a picture closed for reading gets the same refusal as read_file gives for it, and closed / closed and not a picture / closed and 11 MB / missing answer alike', async (t) => {
    const run = await appWith(t, CLOSED);
    const reference = await run('read_file', { path: 'closed.png' });
    assert.equal(reference.status, 'denied', 'read_file on the closed picture was not refused: ' + reference.text);
    const answers = {};
    for (const name of ['closed.png', 'closed-text.png', 'closed-big.png', 'closed-gone.png']) answers[name] = await run(tool, make(name));
    for (const [name, r] of Object.entries(answers)) {
      assert.equal(r.status, 'denied', name + ' was not refused: ' + r.text);
      assert.doesNotMatch(r.text, /not a PNG|not a picture|\bMB\b|\bsize\b|too (big|large)|bytes/i, name + ' tells more than "closed": ' + r.text);
      assert.ok(shape(r.text, name).startsWith(shape(reference.text, 'closed.png')) || shape(r.text, name).includes(shape(reference.text, 'closed.png').replace(/\.$/, '')), name + ': not the same words as read_file gives: ' + r.text + ' | ' + reference.text);
    }
    const base = shape(answers['closed.png'].text, 'closed.png');
    for (const name of ['closed-text.png', 'closed-big.png', 'closed-gone.png']) assert.equal(shape(answers[name].text, name), base, name + ' answers differently from the closed picture');
  });
  test('twin: ' + label + ' still takes a picture that is not closed', async (t) => {
    const run = await appWith(t, CLOSED); const r = await run(tool, make('open.png'));
    assert.equal(r.status, 'done', r.text);
  });
}


/** Like appWith, but waits for a card: returns whether a permission card was raised for the call (the reply stream is read until the card or 5 s). */
async function cardFor(t, rules, name, args, files) {
  const { base } = await startApp(t, { fake: false });
  const server = createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url.endsWith('/models')) { res.writeHead(200, j); res.end('{"data":[{"id":"gpt-4o"}]}'); return; }
      const body = JSON.parse(raw); const done = body.messages.some((m) => m.role === 'tool'); res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (!done) res.end(sse({ tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args) } }] }) + 'data: [DONE]\n\n'); else res.end(sse({ content: 'done' }) + 'data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections?.(); server.close(); });
  await post(base, '/api/providers/openai/connect', { apiKey: 'sk-test-000000000000', baseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  await fetch(`${base}/api/permission-rules`, { method: 'PUT', headers: j, body: JSON.stringify({ global: rules }) });
  const dir = await mkdtemp(join(tmpdir(), 'bunny-ask-')); t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const [f, content] of Object.entries(files)) await writeFile(join(dir, f), content);
  const { body: s } = await post(base, '/api/sessions', { title: 'ask', providerId: 'openai', model: 'gpt-4o', workMode: 'code', folder: dir, permissionMode: 'auto' });
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 5000); let text = '';
  try { const r = await fetch(`${base}/api/sessions/${s.id}/messages`, { method: 'POST', headers: j, body: JSON.stringify({ content: 'go', providerId: 'openai', model: 'gpt-4o', workMode: 'code' }), signal: ac.signal }); const rd = r.body.getReader(); const dec = new TextDecoder(); for (;;) { const { done, value } = await rd.read(); if (done) break; text += dec.decode(value, { stream: true }); if (/event: permission/.test(text)) break; } } catch { /* the 5 s are over */ }
  clearTimeout(timer); ac.abort();
  return { card: /event: permission/.test(text), made: text.includes('Made '), text };
}
const ASK = [{ kind: 'path', effect: 'ask', pattern: 'asked*', ops: 'reads' }];
for (const [tool, args] of [['make_word', { path: 'o.docx', blocks: [{ type: 'image', path: 'asked.png', width_cm: 5 }] }], ['make_powerpoint', { path: 'o.pptx', slides: [{ title: 'x', image: { path: 'asked.png' } }] }]]) {
  test(tool + ': a picture under an Ask read rule raises a card, as read_file does for the same picture; it is not made without asking', async (t) => {
    const reference = await cardFor(t, ASK, 'read_file', { path: 'asked.png' }, { 'asked.png': png() });
    assert.equal(reference.card, true, 'read_file of a picture under an Ask rule should raise a card (the reference)');
    const r = await cardFor(t, ASK, tool, args, { 'asked.png': png() });
    assert.equal(r.card, true, tool + ' made the file without asking: ' + r.text.slice(0, 300));
    assert.equal(r.made, false, tool + ' made the file before the card was answered');
  });
}
