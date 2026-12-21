// E12 follow-up: the chat's Attach button goes through the window's own chooser, so it opens in the last folder used for attaching (or the chat's work folder)
// instead of wherever Windows last was (often Downloads). The page sends only the chat's id; the chooser is the only source of a path, and what comes back is
// the files' bytes (at most 8, each at most 30 MB), never a path. The other file inputs (photo, import, plugin) stay plain page inputs on purpose.
import { basename, extname } from 'node:path';
import { lstat as fsLstat, open as fsOpen } from 'node:fs/promises';

export const MAX_ATTACH_FILES = 8;
export const MAX_ATTACH_BYTES = 30 * 1024 * 1024;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.epub': 'application/epub+zip', '.rtf': 'application/rtf' };
const UUID = /^[a-f0-9-]{36}$/;

/** @param {{ dialog: any, startFolders: any, chatFolder: (sessionId: string) => Promise<string|null>, windowOf: (sender: object) => any, allowedSender: (event: any) => boolean, lstat?: any, readFile?: any }} deps */
export function createAttachPicker({ dialog, startFolders, chatFolder, windowOf, allowedSender, lstat = fsLstat, open = fsOpen }) {
  return async function pick(event, sessionId) {
    if (!allowedSender(event)) return { ok: false, message: 'Not allowed' };
    let folder = null;
    if (typeof sessionId === 'string' && UUID.test(sessionId)) folder = await chatFolder(sessionId).catch(() => null);
    const chosen = await dialog.showOpenDialog(windowOf(event.sender) ?? undefined, { title: 'Add files or images', defaultPath: startFolders.startIn('attach', folder ?? undefined), properties: ['openFile', 'multiSelections'] });
    if (chosen.canceled || !chosen.filePaths?.length) return { ok: true, files: [] };
    startFolders.remember('attach', chosen.filePaths[0]);
    const files = []; const skipped = [];
    for (const path of chosen.filePaths.slice(0, MAX_ATTACH_FILES)) {
      const name = basename(path);
      try {
        const info = await lstat(path, { bigint: true });
        if (info.isSymbolicLink() || !info.isFile()) { skipped.push(`${name} is not a plain file`); continue; }
        if (Number(info.size) > MAX_ATTACH_BYTES) { skipped.push(`${name} is over 30 MB`); continue; }
        // read ONCE from ONE handle (as Quick ask does): the handle's own kind and size are checked, and at most the limit + 1 is read, so a file swapped after the check above cannot get past
        const handle = await open(path, 'r');
        try {
          const hinfo = await handle.stat({ bigint: true });
          // the handle must be the very file that was looked at: the same device and file id (inode / Windows file id), else it was swapped in between
          if (String(hinfo.dev) !== String(info.dev) || String(hinfo.ino) !== String(info.ino)) { skipped.push(`${name} changed while it was being opened`); continue; }
          if (!hinfo.isFile()) { skipped.push(`${name} is not a plain file`); continue; }
          if (Number(hinfo.size) > MAX_ATTACH_BYTES) { skipped.push(`${name} is over 30 MB`); continue; }
          // at most 30 MB + 1 bytes are read, whatever the handle said: a file that grew after the check is refused when it passes the limit
          const chunks = []; let total = 0;
          while (total <= MAX_ATTACH_BYTES) {
            const chunk = Buffer.alloc(Math.min(1024 * 1024, MAX_ATTACH_BYTES + 1 - total));
            const { bytesRead } = await handle.read(chunk, 0, chunk.length, total);
            if (!bytesRead) break;
            chunks.push(chunk.subarray(0, bytesRead)); total += bytesRead;
          }
          if (total > MAX_ATTACH_BYTES) { skipped.push(`${name} is over 30 MB`); continue; }
          files.push({ name, mime: MIME[extname(name).toLowerCase()] ?? '', bytes: new Uint8Array(Buffer.concat(chunks, total)) });
        } finally { await handle.close().catch(() => {}); }
      } catch { skipped.push(`${name} could not be read`); }
    }
    return { ok: true, files, skipped };
  };
}
