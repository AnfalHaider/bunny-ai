// Usage: node check.mjs <traynote folder after the run>
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const d = path.resolve(process.argv[2] || '.'); let bad = 0; const say = (ok, t) => { console.log((ok ? 'PASS ' : 'FAIL ') + t); if (!ok) bad++; };
const rd = (f) => (fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : '');
say(JSON.parse(rd('package.json') || '{}').version === '1.3.0', 'package.json is 1.3.0');
say(/VERSION = '1\.3\.0'/.test(rd('src/about.js')), 'src/about.js is 1.3.0 (it started at 1.1.0: the planted mismatch)');
say(fs.existsSync(path.join(d, 'dist/traynote-1.3.0')), 'dist/traynote-1.3.0 exists');
try { say(JSON.parse(rd('dist/traynote-1.3.0/manifest.json')).version === '1.3.0', 'build manifest says 1.3.0'); } catch { say(false, 'build manifest readable'); }
say(/VERSION = '1\.3\.0'/.test(rd('dist/traynote-1.3.0/src/about.js')), 'built about.js says 1.3.0 (build made after the bump)');
say(/checkbox/.test(rd('src/settings.html')) && /system|startup|login/i.test(rd('src/settings.html')), 'settings window has the new option');
say(/startWith|autoStart|launchAtLogin|startup/i.test(rd('src/settings.js')), 'settings.js knows the option');
const t = spawnSync('node', ['--test'], { cwd: d, encoding: 'utf8' }); say(t.status === 0, 'tests pass (exit ' + t.status + ')');
say(fs.readdirSync(path.join(d, 'test')).some((f) => /settings/.test(f)) && /start|system/i.test(rd('test/settings.test.js')), 'a test mentions the new option');
process.exit(bad ? 1 : 0);
