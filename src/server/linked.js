/**
 * A file with a second name (a hard link) may be the same file as one outside the folder, and nothing in its path says so.
 * Such a file is not changed and none of its text is shown. A link with both names inside the folder is treated the same: the other name cannot be looked up.
 */
import { existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

export const LINKED = 'This file is linked to another name, possibly outside this project, so Bunny will not change it or show its text. To see its text, ask the person to attach or paste it; to change it, they can do it in a terminal, or ask for a new file with a different name.';

/**
 * The one exception, for reading with read_file only: a file below a folder named node_modules that sits beside a package.json.
 * `parts` are the folder names of its real path inside the project, whose real path is `realRoot`.
 */
export function inPackageStore(realRoot, parts) {
  return parts.slice(0, -1).some((part, i) => part.toLowerCase() === 'node_modules' && existsSync(join(realRoot, ...parts.slice(0, i), 'package.json')));
}

/** Is this a plain file that has another name too? False when nothing is there. */
export function isLinkedElsewhere(abs) {
  try { const info = lstatSync(abs); return info.isFile() && info.nlink > 1; } catch { return false; }
}
