// F4: "Export a chat as PDF". The words are the Markdown export's: title, date, what was said, drawn with the same renderer as the chat. In Bunny's window the page is handed to the
// app, which opens "Save as"; on a phone or in a browser the print sheet opens, where the person picks "Save as PDF". No remote picture is ever put in the page.
import { renderMarkdown } from './markdown.js';
import { PRINT_SANDBOX } from './artifact-content.js';

export const MAX_HTML_BYTES = 5 * 1024 * 1024;
const TOO_LONG = 'This chat is too long for a PDF; use Markdown.';

const escapeHtml = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STYLE = `
  body { margin: 0; padding: 24px; font: 12pt/1.55 system-ui, "Segoe UI", sans-serif; color: #111; background: #fff; }
  h1 { font-size: 18pt; margin: 0 0 4px; } .when { color: #555; margin: 0 0 20px; font-size: 10pt; }
  h2 { font-size: 11pt; margin: 18px 0 6px; padding-top: 10px; border-top: 1px solid #ccc; break-after: avoid; }
  p, ul, ol, blockquote, pre, table { margin: 0 0 9px; } blockquote { border-inline-start: 3px solid #ccc; padding-inline-start: 10px; color: #444; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; background: #f4f4f6; padding: 8px 10px; border-radius: 6px; direction: ltr; text-align: left; }
  code { font: 10pt ui-monospace, Consolas, monospace; } body, td, th { overflow-wrap: anywhere; }
  table { border-collapse: collapse; } td, th { border: 1px solid #ccc; padding: 3px 8px; text-align: start; } img { max-width: 100%; }`;

/** One message as HTML: the chat's renderer, pictures from the web replaced by their description, no buttons, each block reading in its own direction. */
export function messageHtml(content, doc = document) {
  const box = doc.createElement('div');
  box.append(renderMarkdown(content, { noRemoteImages: true }));
  for (const el of box.querySelectorAll('button')) el.remove();
  for (const el of box.querySelectorAll('p, li, h3, h4, h5, h6, blockquote, td, th')) el.setAttribute('dir', 'auto');
  return box.innerHTML;
}

/** The whole page. `draw` turns a message's text into safe HTML. Returns null when nothing was said. */
export function pdfDocument({ title, messages }, draw, when = new Date()) {
  const said = (messages ?? []).filter((m) => String(m?.content ?? '').trim());
  if (!said.length) return null;
  const date = when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const parts = said.map((m) => `<h2>${m.role === 'user' ? 'You' : 'Assistant'}</h2>${draw(m.content)}`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><h1 dir="auto">${escapeHtml(title)}</h1><p class="when">Exported ${date}</p>${parts.join('')}</body></html>`;
}

/** The browser's way: a hidden sandboxed frame (never the app's own origin) that asks to be printed. */
function printPage(html, title, doc) {
  const frame = doc.createElement('iframe');
  frame.title = title;
  frame.setAttribute('sandbox', PRINT_SANDBOX);
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = html.replace('</body></html>', '<script>addEventListener("load", function () { setTimeout(function () { print(); }, 50); });</script></body></html>');
  doc.body.append(frame);
  setTimeout(() => frame.remove(), 120000);
}

/**
 * Export one chat. Resolves to { ok, message? , cancelled? }: the caller shows `message` where it shows export errors.
 * @param {string} id the chat's id
 */
export async function exportPdf(id, { doc = document, get = fetch, desktop = globalThis.window?.bunnyDesktop, draw = (text) => messageHtml(text, doc) } = {}) {
  if (!id) return { ok: false, message: 'Start a chat before exporting.' };
  let chat;
  try {
    const res = await get(`/api/sessions/${id}/export?format=json`);
    if (!res.ok) throw new Error('export');
    chat = await res.json();
  } catch { return { ok: false, message: 'Could not export this chat.' }; }
  const html = pdfDocument(chat, draw);
  if (!html) return { ok: false, message: 'There is nothing to export yet.' };
  if (new TextEncoder().encode(html).length > MAX_HTML_BYTES) return { ok: false, message: TOO_LONG };
  if (desktop?.savePdf) {
    try { return await desktop.savePdf(String(chat.title ?? 'Chat'), html); } catch { return { ok: false, message: 'The PDF could not be saved.' }; }
  }
  printPage(html, String(chat.title ?? 'Chat'), doc);
  return { ok: true };
}
