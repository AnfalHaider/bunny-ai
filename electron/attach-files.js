// E12 follow-up: the chat's Attach button goes through the window's own chooser, so it opens in the last folder used for attaching (or the chat's work folder)
// instead of wherever Windows last was (often Downloads). The page sends only the chat's id; the chooser is the only source of a path, and what comes back is
// the files' bytes (at most 8, each at most 30 MB), never a path. The other file inputs (photo, import, plugin) stay plain page inputs on purpose.
import { basename, extname } from 'node:path';
import { lstat as fsLstat, readFile as fsReadFile } from 'node:fs/promises';

export const MAX_ATTACH_FILES = 8;
export const MAX_ATTACH_BYTES = 30 * 1024 * 1024;
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.epub': 'application/epub+zip', '.rtf': 'application/rtf' };
const UUID = /^[a-f0-9-]{36}$/;

/** @param {{ dialog: any, startFolders: any, chatFolder: (sessionId: string) => Promise<string|null>, windowOf: (event: any) => any, allowedSender: (event: any) => boolean, lstat?: any, readFile?: any }} deps */
export function createAttachPicker({ dialog, startFolders, chatFolder, windowOf, allowedSender, lstat = fsLstat, readFile = fsReadFile }) {
  return async function pick(event, sessionId) {
    if (!allowedSender(event)) return { ok: false, message: 'Not allowed' };
    let folder = null;
    if (typeof sessionId === 'string' && UUID.test(sessionId)) folder = await chatFolder(sessionId).catch(() => null);
    const chosen = await dialog.showOpenDialog(windowOf(event) ?? undefined, { title: 'Add files or images', defaultPath: startFolders.startIn('attach', folder ?? undefined), properties: ['openFile', 'multiSelections'] });
    if (chosen.canceled || !chosen.filePaths?.length) return { ok: true, files: [] };
    startFolders.remember('attach', chosen.filePaths[0]);
    const files = []; const skipped = [];
    for (const path of chosen.filePaths.slice(0, MAX_ATTACH_FILES)) {
      const name = basename(path);
      try {
        const info = await lstat(path);
        if (info.isSymbolicLink() || !info.isFile()) { skipped.push(`${name} is not a plain file`); continue; }
        if (info.size > MAX_ATTACH_BYTES) { skipped.push(`${name} is over 30 MB`); continue; }
        const bytes = await readFile(path);
        files.push({ name, mime: MIME[extname(name).toLowerCase()] ?? '', bytes: new Uint8Array(bytes) });
      } catch { skipped.push(`${name} could not be read`); }
    }
    return { ok: true, files, skipped };
  };
}
