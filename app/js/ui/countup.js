// Numbers that arrive instead of appearing: the accuracy figures count up from zero, which is the
// difference between a screen that is finished and a screen that was painted. Only in Full - Calm
// and Off leave the number as it is, because a number travelling is exactly what "calm" rules out.
export function countUp(el, ms) {
  const raw = String(el.textContent || '').trim();
  const m = /^([^\d\-+\u2212]*)([-+\u2212]?\d+(?:\.\d+)?)(.*)$/.exec(raw);
  if (!m) return;
  const motion = document.documentElement.dataset.motion || 'full';
  const to = parseFloat(m[2].replace('\u2212', '-'));
  if (motion !== 'full' || !isFinite(to)) return;
  const pre = m[1], post = m[3], dec = (m[2].split('.')[1] || '').length, t0 = performance.now();
  const W = /** @type {any} */ (window);
  W.__cu = (W.__cu || 0) + 1;   // the health check reads this: the count-up really ran
  const step = t => {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    el.textContent = pre + (to * e).toFixed(dec) + post;
    if (p < 1) requestAnimationFrame(step); else el.textContent = raw;
  };
  requestAnimationFrame(step);
}

/** Every figure under `sel` inside `root`, each counting up from zero. */
export function countUpAll(root, sel, ms = 600) {
  if (!root) return;
  root.querySelectorAll(sel).forEach(el => countUp(el, ms));
}
