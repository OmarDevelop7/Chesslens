'use strict';
// Check a library folder without opening the app: every game file decrypts, the list matches the
// files on disk, and nothing is hiding in one place but not the other.
//   node scripts/verify-library.js [data-folder]
// Default folder is the app's own: ~/.chesslens, or the Electron user-data folder when given.
const fs = require('fs'), path = require('path'), os = require('os');
const { makeStore } = require('../src/server/store/library-store.js');

const dir = process.argv[2] || path.join(os.homedir(), '.chesslens');
if (!fs.existsSync(dir)) { console.error('no library folder at ' + dir); process.exit(2); }

const t0 = Date.now();
const store = makeStore(dir);
const openMs = Date.now() - t0;
const list = store.index().games;
const gamesDir = path.join(dir, 'games');
const files = fs.existsSync(gamesDir) ? fs.readdirSync(gamesDir).filter(f => f.endsWith('.enc')) : [];
const listed = new Set(list.map(g => g.id));
const onDisk = new Set(files.map(f => f.replace(/\.enc$/, '')));

const missing = [...listed].filter(id => !onDisk.has(id));        // listed, no file
const unlisted = [...onDisk].filter(id => !listed.has(id));       // file, not listed
let corrupt = [];
let bytes = 0;
for (const id of onDisk) {
  try { bytes += fs.statSync(path.join(gamesDir, id + '.enc')).size; } catch (e) {}
  const g = store.game(id);
  if (!g || typeof g.pgn !== 'string') corrupt.push(id);
}
const settings = store.index().settings || {};

console.log('library:      ' + dir);
console.log('opens in:     ' + openMs + 'ms');
console.log('listed:       ' + list.length + ' games');
console.log('on disk:      ' + files.length + ' game files, ' + (bytes / 1048576).toFixed(1) + 'MB');
console.log('settings:     ' + (Object.keys(settings).length ? Object.keys(settings).length + ' keys' : 'none saved'));
if (store.error()) console.log('store says:   ' + store.error());
if (missing.length) console.log('MISSING FILES (' + missing.length + '): ' + missing.slice(0, 10).join(', '));
if (unlisted.length) console.log('NOT IN LIST (' + unlisted.length + '): ' + unlisted.slice(0, 10).join(', ') + '  (these are readable games the list does not show)');
if (corrupt.length) console.log('UNREADABLE (' + corrupt.length + '): ' + corrupt.slice(0, 10).join(', '));
const ok = !missing.length && !corrupt.length;
console.log(ok ? 'OK: every listed game is readable' : 'PROBLEMS FOUND');
process.exit(ok ? 0 : 1);
