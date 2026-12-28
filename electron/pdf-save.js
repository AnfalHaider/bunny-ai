// F4: "Export a chat as PDF" in Bunny's window. The page sends a title and the finished HTML; the person picks the place in "Save as"; this prints it in a hidden window that runs no
// JavaScript and loads nothing. The page is served from memory to a throwaway session, so the only thing written to disk is the PDF, at the path the dialog returned.
import { basename, join } from 'node:path';

export const MAX_HTML_BYTES = 5 * 1024 * 1024;
export const PAGE_URL = 'bunny-pdf://page/';
export const PAGE_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";

/** A file name from the chat's title: no path characters, no control characters, never a reserved Windows name. */
export function pdfName(title) {
  const clean = String(title ?? '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '').replace(/^[. ]+/, '');
  if (!clean || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean)) return 'Chat.pdf';
  return `${clean}.pdf`;
}

/**
 * @param {{ BrowserWindow: Function, fromPartition: Function, dialog: { showSaveDialog: Function }, writeFile: Function,
 *           allowedSender: (event: object) => boolean, windowOf: (sender: object) => object | null, startFolders?: object }} deps
 */
export function createPdfSave({ BrowserWindow, fromPartition, dialog, writeFile, allowedSender, windowOf, startFolders }) {
  let count = 0;

  async function print(html) {
    const ses = fromPartition(`bunny-pdf-${++count}`); // no "persist:": kept in memory, gone with the app
    ses.protocol.handle('bunny-pdf', () => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PAGE_POLICY } }));
    // on top of the policy: every request but the page itself is cancelled (pictures written into the page as data: are not requests)
    ses.webRequest.onBeforeRequest((details, done) => done({ cancel: details.url !== PAGE_URL && !details.url.startsWith('data:image/') }));
    const hidden = new BrowserWindow({ show: false, webPreferences: { session: ses, javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } });
    try {
      hidden.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      for (const name of ['will-navigate', 'will-redirect', 'will-frame-navigate']) hidden.webContents.on(name, (event) => event.preventDefault());
      await hidden.loadURL(PAGE_URL);
      return await hidden.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
    } finally {
      hidden.destroy();
      ses.protocol.unhandle('bunny-pdf');
    }
  }

  return {
    async save(event, title, html) {
      if (!allowedSender(event)) return { ok: false, message: 'Not allowed' };
      if (typeof title !== 'string' || typeof html !== 'string' || !html) return { ok: false, message: 'There is nothing to export.' };
      if (Buffer.byteLength(html) > MAX_HTML_BYTES) return { ok: false, message: 'This chat is too long for a PDF; use Markdown.' };
      const name = pdfName(title);
      const answer = await dialog.showSaveDialog(windowOf(event.sender) ?? undefined, { title: 'Save as PDF', defaultPath: startFolders ? join(startFolders.startIn('save-pdf'), name) : name, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (answer.canceled || !answer.filePath) return { ok: true, cancelled: true };
      startFolders?.remember('save-pdf', answer.filePath);
      let pdf;
      try { pdf = await print(html); } catch { return { ok: false, message: 'The PDF could not be made. Use Markdown.' }; }
      try { await writeFile(answer.filePath, pdf); } catch { return { ok: false, message: 'The file could not be saved there.' }; }
      return { ok: true, saved: true, name: basename(answer.filePath) }; // the name only, for "Saved <name>": never the path
    },
  };
}
