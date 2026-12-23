// What the engine calls itself.
//
// The label beside the depth control used to be two strings written into the page by hand - "Stockfish
// 19 Lite" for the wasm build and "Stockfish 10" for the asm one - so the app named a version it
// could not know, and a build that shipped a different binary kept the old name. The engine answers
// UCI "id name" when it is asked, and that answer is the only honest source for the label.

/**
 * Ask a UCI worker what it is. Resolves to the engine's own "id name" line, or '' when it does not
 * answer inside the cap - the caller keeps its own fallback then, and a silent worker never holds
 * the boot.
 * @param {{addEventListener:Function, removeEventListener?:Function, postMessage:Function}} worker
 * @param {number} [ms]
 * @returns {Promise<string>}
 */
export function engineName(worker, ms = 1200) {
  return new Promise(res => {
    let done = false;
    const finish = n => {
      if (done) return;
      done = true;
      try {
        if (worker.removeEventListener) worker.removeEventListener('message', onMsg);
      } catch (e) {
        /* a worker that is already gone has nothing to remove */
      }
      res(n || '');
    };
    const onMsg = e => {
      const t = e && e.data;
      if (typeof t !== 'string') return;
      if (t.startsWith('id name')) finish(t.slice(8).trim());
    };
    try {
      worker.addEventListener('message', onMsg);
      worker.postMessage('uci');
    } catch (e) {
      finish('');
      return;
    }
    setTimeout(() => finish(''), ms);
  });
}
