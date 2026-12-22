import { existsSync, readdirSync } from 'node:fs';
import { join, extname } from 'node:path';

// Is there anything to check after files were saved? No when only documents (notes, text, tables, office files) were written and the folder holds no project (no manifest, no tests): then asking the model to "run the project's check" only sends it back to rewrite finished files.
const DOCUMENTS = new Set(['.md', '.txt', '.csv', '.rst', '.rtf', '.pdf', '.docx', '.xlsx', '.pptx']);
const MANIFESTS = ['package.json', 'pyproject.toml', 'requirements.txt', 'setup.py', 'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle', 'Makefile', 'CMakeLists.txt', 'composer.json', 'Gemfile', 'deno.json'];
const TEST_FOLDERS = ['test', 'tests', '__tests__', 'spec'];

export function folderHasProject(root) {
  if (!root) return true;
  try {
    if (MANIFESTS.some((name) => existsSync(join(root, name)))) return true;
    if (TEST_FOLDERS.some((name) => existsSync(join(root, name)))) return true;
    return readdirSync(root).some((name) => /\.(?:csproj|sln)$/i.test(name));
  } catch { return true; }
}

/** written: the paths of the files saved in this reply. True when a check is worth asking for. */
export function checkWorthAsking({ written = [], root = null } = {}) {
  if (!written.length || written.some((p) => !DOCUMENTS.has(extname(String(p)).toLowerCase()))) return true; // nothing recorded: ask, to be safe
  return folderHasProject(root);
}