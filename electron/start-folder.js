// E12: where a file chooser opens. Windows opens a chooser that sets no defaultPath at the last folder ANY program used, often Downloads, and a folder
// chooser with no start path shows an empty "Folder:" box. Each of Bunny's choosers now has a name, remembers the folder the person last used in it, and
// starts there; the first time it starts in Documents (never Downloads). A remembered folder that has gone is skipped, not offered.
import { dirname, isAbsolute } from 'node:path';
import { statSync } from 'node:fs';

const NAMES = new Set(['open-file', 'folder', 'quick-ask-file', 'attach', 'save-made', 'save-pdf', 'model-file', 'model-folder', 'download-folder']);
const isFolder = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };

/**
 * @param {{ read: () => Record<string, string>|undefined, write: (all: Record<string, string>) => void, documents: () => string, exists?: (path: string) => boolean }} deps
 */
export function createStartFolders({ read, write, documents, exists = isFolder }) {
  const all = () => { const got = read(); return got && typeof got === 'object' ? got : {}; };
  return {
    /** The folder a chooser opens in: its last folder if it still exists, otherwise Documents. */
    startIn(name, chatFolder) {
      if (!NAMES.has(name)) throw new Error(`Unknown chooser: ${name}`);
      // a folder the current chat works in comes first for choosers that bring a file or folder into that work, when it is still there
      if (typeof chatFolder === 'string' && isAbsolute(chatFolder) && exists(chatFolder)) return chatFolder;
      const last = all()[name];
      if (typeof last === 'string' && isAbsolute(last) && exists(last)) return last;
      return documents();
    },
    /** Remember the folder of what the person picked (a folder picked is itself the folder; a file's folder is its parent). */
    remember(name, picked, { isDirectory = false } = {}) {
      if (!NAMES.has(name) || typeof picked !== 'string' || !isAbsolute(picked)) return;
      const folder = isDirectory ? picked : dirname(picked);
      if (!folder || folder === picked && !isDirectory) return;
      write({ ...all(), [name]: folder });
    },
  };
}
