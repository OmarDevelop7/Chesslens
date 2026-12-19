import { html } from '../ui/dom.js';

// F13: where things are on a board, with no state of its own. Squares and arrows are pure functions
// of a board rectangle, a flip flag and a square name, which is what makes them safe to move out of
// app.js: nothing here reads the app's globals or writes anything but the coordinate gutter.

/** The square under a pointer, or null when the pointer is outside the board. */
export const sqFromPt = (el, x, y, fl) => {
  const r = el.getBoundingClientRect(),
    fx = ((x - r.left) / r.width) * 8,
    fy = ((y - r.top) / r.height) * 8;
  if (fx < 0 || fx >= 8 || fy < 0 || fy >= 8) return null;
  const f = fl ? 7 - Math.floor(fx) : Math.floor(fx),
    rk = fl ? Math.floor(fy) : 7 - Math.floor(fy);
  return 'abcdefgh'[f] + (rk + 1);
};

/** One arrow, as SVG geometry in board units: 0-8 across, 0-8 down. */
export function arrowSvg(a, fl, col) {
  col = col || '#7fb13c';
  const pt = s => {
    const f = 'abcdefgh'.indexOf(s[0]),
      r = +s[1] - 1;
    return [(fl ? 7 - f : f) + 0.5, (fl ? r : 7 - r) + 0.5];
  };
  const p = pt(a.slice(0, 2)),
    q = pt(a.slice(2, 4)),
    d = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (!d) return '';
  const ux = (q[0] - p[0]) / d,
    uy = (q[1] - p[1]) / d,
    e = [q[0] - ux * 0.3, q[1] - uy * 0.3];
  return `<line x1="${p[0]}" y1="${p[1]}" x2="${e[0]}" y2="${e[1]}" stroke="${col}" stroke-width=".17" opacity=".85" stroke-linecap="round"/><polygon points="${q[0]},${q[1]} ${e[0] - uy * 0.2},${e[1] + ux * 0.2} ${e[0] + uy * 0.2},${e[1] - ux * 0.2}" fill="${col}" opacity=".85"/>`;
}

// Coordinates sit in the gutter outside the squares, in the same place and weight on every board,
// and they turn with the board when it is flipped.
//
// The flip marker used to be the class name 'fl', which is also the app's file-list class: a flipped
// board's strip inherited display:flex, a 6px gap and a 190px max-height from it, so the eight
// numbers divided 190px instead of the board and drifted a full square out of line by the bottom
// ranks. The marker has its own name now.
export function boardCoords(el, fl) {
  const w = el.parentNode;
  if (!w || !w.classList.contains('bwrap')) return;
  w.querySelectorAll('.crd').forEach(n => n.remove());
  const r = document.createElement('div');
  r.className = 'crd crd-r' + (fl ? ' crdflip' : '');
  for (let i = 0; i < 8; i++) r.innerHTML += html`<span>${fl ? i + 1 : 8 - i}</span>`;
  const f = document.createElement('div');
  f.className = 'crd crd-f' + (fl ? ' crdflip' : '');
  for (let i = 0; i < 8; i++) f.innerHTML += html`<span>${'abcdefgh'[fl ? 7 - i : i]}</span>`;
  w.appendChild(r);
  w.appendChild(f);
}
