'use strict';
/* F07: the only file that knows how the server process is started, restarted, and stopped.
 *
 * Main keeps the window, the lifecycle and the IPC; everything else lives in the host. Three
 * things can go wrong and each has one answer:
 *   - it never becomes ready: treated as a failed start, the error box, quit;
 *   - it exits unexpectedly: forked again, up to three times with a short backoff, and the window
 *     is reloaded against the new port and the new token - which is the whole point of a separate
 *     process, so the user keeps their window;
 *   - it stays down after three attempts: the error box, then quit.
 *
 * The key requests are answered here because `safeStorage` is only available in main. It answers
 * `key-store` once, then `seal`/`unlock` at startup, and nothing else: there is no message type
 * that returns the key later. */
const READY_TIMEOUT_MS = 15000;
// The backoff between restarts, in milliseconds. Named one by one so the values are not bare
// numbers in an array the linter has to guess about.
const FIRST_RETRY_MS = 200,
  SECOND_RETRY_MS = 1000,
  THIRD_RETRY_MS = 3000;
const RESTART_DELAYS_MS = [FIRST_RETRY_MS, SECOND_RETRY_MS, THIRD_RETRY_MS];
const SHUTDOWN_GRACE_MS = 2000;
// A host that stays up this long has earned a fresh set of restart attempts; one that dies again
// within it is still part of the same failure and counts against the same budget.
const STABLE_MS = 30000;

/* eslint-disable-next-line max-lines-per-function -- the supervisor is one state machine: start,
   wait for ready, restart on exit, give up after three. Splitting it would spread the state across
   closures that all have to agree. */
function startHost({
  fork,
  safeStorage,
  fetchUpstream,
  onRestart,
  onFatal,
  log = (/** @type {string} */ _m) => {},
  delays = RESTART_DELAYS_MS,
  readyTimeout = READY_TIMEOUT_MS,
  setTimer = setTimeout
}) {
  /** @type {any} */ let child = null;
  // Requests the server process has running here, by the id it chose, so it can stop one.
  const inflight = new Map();
  /** @type {any} */ let lastError = null;
  let stopped = false,
    attempt = 0;

  const canProtect = () => {
    try {
      return !!safeStorage && safeStorage.isEncryptionAvailable();
    } catch (_) {
      return false;
    }
  };

  /* The server process asks for network work through this channel. It used to do its own requests,
     and on Windows that failed for every host with net::ERR_FAILED: a utility process does not share
     the main process's network context (proxy, certificate store). Main answers instead, and the
     caller keeps the same fetch-shaped answer it had before. */
  function runFetch(c, m) {
    const d = (m && m.data) || {};
    if (typeof fetchUpstream !== 'function') {
      c.postMessage({ id: m.id, ok: false, error: 'no network in the main process', code: 'network' });
      return;
    }
    const ctl = new AbortController();
    inflight.set(d.id, ctl);
    const to = setTimer(() => {
      try {
        ctl.abort();
      } catch (_) {
        /* already stopped */
      }
    }, d.timeoutMs || 20000);
    Promise.resolve()
      .then(() => fetchUpstream(d.url, { method: d.method || 'GET', headers: d.headers || {}, redirect: d.redirect || 'follow', signal: ctl.signal }))
      .then(async r => {
        // The ceiling is enforced here, while the body is still arriving. It used to be checked in
        // the server process after this one had already buffered the whole answer, base64'd it and
        // copied it across the channel: a large answer was in memory three times before anyone
        // called it too large.
        const cap = Number(d.cap) > 0 ? Number(d.cap) : 0;
        const chunks = [];
        let n = 0;
        const over = () => {
          c.postMessage({ id: m.id, ok: false, error: 'too large', code: 'too_large' });
          try {
            ctl.abort();
          } catch (_) {
            /* already stopped */
          }
        };
        if (r.body && typeof r.body.getReader === 'function') {
          const rd = r.body.getReader();
          for (;;) {
            const { done, value } = await rd.read();
            if (done) break;
            n += value.length;
            if (cap && n > cap) {
              try {
                await rd.cancel();
              } catch (_) {
                /* the stream is already gone */
              }
              over();
              return;
            }
            chunks.push(Buffer.from(value));
          }
        } else {
          const b = Buffer.from(await r.arrayBuffer());
          if (cap && b.length > cap) {
            over();
            return;
          }
          chunks.push(b);
        }
        c.postMessage({ id: m.id, ok: true, data: { status: r.status, headers: r.rawHeaders || {}, body: Buffer.concat(chunks).toString('base64') } });
      })
      .catch(e => c.postMessage({ id: m.id, ok: false, error: (e && e.message) || String(e), code: (e && e.code) || 'network' }))
      .finally(() => {
        clearTimeout(to);
        inflight.delete(d.id);
      });
  }

  // The two network messages, kept out of answer() so it stays a flat table of the messages this
  // process understands.
  function answerNet(c, m) {
    if (m.type === 'fetch') {
      runFetch(c, m);
      return true;
    }
    if (m.type !== 'fetch-abort') return false;
    const ctl = inflight.get(m.data);
    if (ctl) {
      try {
        ctl.abort();
      } catch (_) {
        /* already stopped */
      }
    }
    return true;
  }

  function answer(c, m) {
    if (answerNet(c, m)) return true;
    if (m.type === 'key-store') {
      c.postMessage({ id: m.id, ok: true, data: canProtect() });
      return true;
    }
    if (m.type !== 'seal' && m.type !== 'unlock') return false;
    if (!canProtect()) {
      c.postMessage({ id: m.id, ok: false, error: 'no credential store on this machine', code: 'key_os_locked' });
      return true;
    }
    try {
      if (m.type === 'seal') {
        const sealed = safeStorage.encryptString(Buffer.from(m.data).toString('base64'));
        c.postMessage({ id: m.id, ok: true, data: sealed });
      } else {
        const key = Buffer.from(safeStorage.decryptString(Buffer.from(m.data)), 'base64');
        c.postMessage({ id: m.id, ok: true, data: key });
      }
    } catch (e) {
      c.postMessage({ id: m.id, ok: false, error: e.message || 'the credential store refused it', code: 'key_os_locked' });
    }
    return true;
  }

  // Resolves with {port, token} when the host says it is serving, rejects when it dies first or
  // says why it could not start. A host that never answers is treated as one that failed to spawn.
  function waitReady(c) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, v) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        fn(v);
      };
      const t = setTimer(() => {
        finish(reject, Object.assign(new Error('the server process did not answer within ' + readyTimeout + 'ms'), { code: 'host_timeout' }));
      }, readyTimeout);
      c.on('message', m => {
        if (!m) return;
        if (answer(c, m)) return;
        if (m.type === 'ready') finish(resolve, { port: m.port, token: m.token });
        else if (m.type === 'failed')
          finish(reject, Object.assign(new Error(m.message || 'the server process could not start'), { code: m.code || 'host_failed' }));
      });
      c.on('exit', code =>
        finish(reject, Object.assign(new Error('the server process exited before it was ready (code ' + code + ')'), { code: 'host_exited' }))
      );
    });
  }

  function boot(isRestart) {
    const c = fork();
    child = c;
    return waitReady(c).then(info => {
      lastError = null;
      const stable = setTimer(() => {
        attempt = 0;
      }, STABLE_MS);
      if (stable && typeof stable.unref === 'function') stable.unref();
      // Only now is an exit an unexpected one: before this it is a start that failed, and the
      // caller handles it.
      c.on('exit', code => {
        if (stopped || child !== c) return;
        lastError = Object.assign(new Error('the server process exited (code ' + code + ')'), { code: 'host_exited' });
        log('the server process exited with code ' + code);
        schedule();
      });
      if (isRestart) onRestart(info);
      return info;
    });
  }

  function schedule() {
    if (stopped) return;
    if (attempt >= delays.length) {
      onFatal(lastError || new Error('the server process keeps stopping'));
      return;
    }
    const wait = delays[attempt++];
    log('restarting the server process in ' + wait + 'ms (attempt ' + attempt + ' of ' + delays.length + ')');
    setTimer(() => {
      if (!stopped)
        boot(true).catch(err => {
          lastError = err;
          schedule();
        });
    }, wait);
  }

  const close = () => {
    stopped = true;
    /** @type {any} */
    const c = child;
    if (!c) return;
    try {
      c.postMessage({ type: 'shutdown' });
    } catch (_) {
      /* already gone */
    }
    setTimer(() => {
      try {
        c.kill();
      } catch (_) {
        /* already gone */
      }
    }, SHUTDOWN_GRACE_MS);
  };

  return boot(false).then(info => ({ ...info, close, isHost: true }));
}

module.exports = { startHost, READY_TIMEOUT_MS, RESTART_DELAYS_MS };
