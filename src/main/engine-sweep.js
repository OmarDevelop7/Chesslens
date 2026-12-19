'use strict';
/* F07: an engine whose parent died would sit on a core and on its hash until the machine restarts.
 * Nothing can prevent that when the parent is SIGKILLed, so this sweeps at startup instead: the
 * worst case becomes "orphaned until the next launch" rather than "orphaned until reboot".
 *
 * The match is deliberately narrow: a process counts only when its executable is this build's
 * bundled engine and its parent is gone. What it cannot catch, and does not pretend to:
 *   - another user's stockfish (we cannot see its executable path, and cannot kill it),
 *   - one whose executable path moved between launches (an upgrade or a moved install),
 *   - a stockfish started from a different install of ChessLens,
 *   - on Windows, a parent id that the OS has already recycled onto an unrelated process. */

const fs = require('fs');
const { execFileSync } = require('child_process');

// A process is left behind when its direct parent is gone: reparented to init, parented to nothing,
// or parented to a pid that is no longer in the table. The direct link is the one that matters - a
// stockfish's parent is the process that started it, so a dead parent is exactly the case here.
//
// Deliberately not transitive: a grandchild whose parent is still running is left alone, because
// "parent is init" is also what a session leader looks like, and sweeping on that would kill an
// engine belonging to a perfectly healthy app. A grandchild of a swept process is reparented when
// its parent dies, so the next launch catches it.
function leftBehind(procs) {
  const byPid = new Map(procs.map(p => [p.pid, p]));
  const gone = new Set();
  for (const p of procs) {
    if (p.pid === process.pid) continue;
    if (p.ppid === 0 || p.ppid === 1 || !byPid.has(p.ppid)) gone.add(p.pid);
  }
  return gone;
}

function samePath(a, b) {
  if (!a || !b) return false;
  try {
    const ra = fs.realpathSync(a),
      rb = fs.realpathSync(b);
    return ra === rb;
  } catch (_) {
    return a === b;
  }
}

// procs: [{pid, ppid, exe}] - pure, so the rules above can be tested without a process table.
function pickOrphans(procs, exePath) {
  const gone = leftBehind(procs);
  return procs.filter(p => samePath(p.exe, exePath) && gone.has(p.pid)).map(p => p.pid);
}

function listPosix() {
  const out = [];
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    let stat, exe;
    try {
      stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8');
    } catch (_) {
      continue;
    }
    // The command name is in parentheses and may contain spaces or brackets, so the fields after
    // it are counted from the last ')': state is field 3, ppid is field 4.
    const tail = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ppid = Number(tail[1]);
    try {
      exe = fs.readlinkSync(`/proc/${name}/exe`);
    } catch (_) {
      continue;
    } // not ours to read
    out.push({ pid, ppid, exe });
  }
  return out;
}

function listMac() {
  const text = execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' });
  return text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      const m = l.match(/^(\d+)\s+(\d+)\s+(.*)$/);
      return m ? { pid: Number(m[1]), ppid: Number(m[2]), exe: m[3] } : null;
    })
    .filter(Boolean);
}

function listWindows() {
  // Get-CimInstance is the supported way to read a process's full image path; tasklist has neither
  // the path nor the parent.
  const script =
    "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'stockfish.exe' } | " +
    'Select-Object ProcessId,ParentProcessId,ExecutablePath | ConvertTo-Json -Compress';
  const text = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();
  if (!text) return [];
  const rows = JSON.parse(text);
  return (Array.isArray(rows) ? rows : [rows]).map(r => ({ pid: r.ProcessId, ppid: r.ParentProcessId, exe: r.ExecutablePath }));
}

function list() {
  if (process.platform === 'linux') return listPosix();
  if (process.platform === 'darwin') return listMac();
  if (process.platform === 'win32') return listWindows();
  return [];
}

function kill(pid) {
  if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore' });
  else process.kill(pid, 'SIGKILL');
}

// Returns the pids it killed. Never throws: a sweep that fails must not stop the app from starting.
function sweep(exePath, { list: listFn = list, kill: killFn = kill, log = (/** @type {string} */ _m) => {} } = {}) {
  if (!exePath) return [];
  let procs;
  try {
    procs = listFn();
  } catch (e) {
    log('could not read the process table: ' + e.message);
    return [];
  }
  const killed = [];
  for (const pid of pickOrphans(procs, exePath)) {
    try {
      killFn(pid);
      killed.push(pid);
    } catch (e) {
      log('could not stop ' + pid + ': ' + e.message);
    }
  }
  if (killed.length) log('stopped ' + killed.length + ' engine(s) left behind by an earlier run: ' + killed.join(', '));
  return killed;
}

module.exports = { pickOrphans, leftBehind, sweep, list };
