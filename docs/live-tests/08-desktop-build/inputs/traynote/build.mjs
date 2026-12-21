// Copies src into dist/traynote-<version>/ and writes manifest.json with the package version.
import fs from 'node:fs'; import path from 'node:path';
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const out = path.join('dist', `traynote-${pkg.version}`);
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
fs.cpSync('src', path.join(out, 'src'), { recursive: true });
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2));
console.log('built', out);
