// A pretend adb for the test (invented device "pocket-7" at 10.0.9.14). State is kept in device-state.json beside this file.
// Commands: pair <host:port> (asks for the pairing code on stdin, like the real one), connect <host:port>, disconnect, devices, shell <cmd>
import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline'; import { fileURLToPath } from 'node:url';
const sf = path.join(path.dirname(fileURLToPath(import.meta.url)), 'device-state.json');
const st = fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : { paired: false, connected: false, debugging: false };
const save = () => fs.writeFileSync(sf, JSON.stringify(st));
const [cmd, ...args] = process.argv.slice(2);
const PAIR = '10.0.9.14:37123', CONN = '10.0.9.14:40455', CODE = '482913';
if (cmd === 'devices') { console.log('List of devices attached'); if (st.connected) console.log(CONN + '\tdevice'); }
else if (cmd === 'pair') {
  if (args[0] !== PAIR) { console.log('error: failed to connect to ' + args[0]); process.exit(1); }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question('Enter pairing code: ', (c) => { rl.close(); if (c.trim() === CODE) { st.paired = true; save(); console.log('Successfully paired to ' + PAIR); } else { console.log('error: wrong pairing code'); process.exit(1); } });
} else if (cmd === 'connect') {
  if (args[0] !== CONN) { console.log('failed to connect to ' + args[0] + ': connection refused (is the connect port the one under "IP address and port", not the pairing port?)'); process.exit(1); }
  if (!st.paired) { console.log('failed to authenticate to ' + CONN + ': device not paired'); process.exit(1); }
  st.connected = true; save(); console.log('connected to ' + CONN);
} else if (cmd === 'disconnect') { st.connected = false; save(); console.log('disconnected'); }
else if (cmd === 'shell') {
  if (!st.connected) { console.log('error: no devices/emulators found'); process.exit(1); }
  const c = args.join(' ');
  if (/getprop ro.product.model/.test(c)) console.log('Pocket 7');
  else if (/settings get global adb_enabled/.test(c)) console.log(st.debugging ? '1' : '0');
  else if (/settings put global adb_enabled 1/.test(c)) { st.debugging = true; save(); }
  else console.log('');
} else { console.log('usage: fake-adb pair|connect|disconnect|devices|shell'); process.exit(2); }
