'use strict';
// The in-page half of the contrast audit, kept in its own file so the runner stays readable and the
// regexes below are not eaten by a template literal.
module.exports = // String.raw, because this template is a regex inside a string: a plain template literal eats the
// backslashes, and /rgba?\(/ silently became /rgba?(/ - which matched nothing and made every colour
// unreadable while the audit still reported zero failures.
String.raw`(() => {
  const lum = c => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  // A colour that will not parse must not read as "passes": an unreadable value is a failure to
  // measure, and it is counted as one rather than compared.
  const parse = s => {
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].match(/[\d.]+/g);
    if (!p || p.length < 3) return null;
    const rgb = [Number(p[0]), Number(p[1]), Number(p[2])];
    if (rgb.some(v => !isFinite(v))) return null;
    return { rgb, a: p.length > 3 ? Number(p[3]) : 1 };
  };
  const bgOf = el => {
    let e = el;
    while (e) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0.99) return { rgb: c.rgb, from: e.tagName + '.' + String(e.className || '') };
      e = e.parentElement;
    }
    return { rgb: [14, 21, 17], from: 'body-fallback' };
  };
  const out = [];
  let checked = 0, unreadable = 0;
  const bad = [];
  const seen = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.children.length) continue;
    const t = (el.textContent || '').trim();
    if (!t || t.length < 2) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
    const fg = parse(cs.color);
    if (!fg) { unreadable++; if (bad.length < 3) bad.push(cs.color); continue; }
    if (fg.a < 0.5) continue;
    const bg = bgOf(el);
    const a = lum(fg.rgb), b = lum(bg.rgb);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    checked++;
    if (el.id === 'ct-self') seen.push({ fg: cs.color, bg: bg.rgb, from: bg.from, ratio: +ratio.toFixed(2), need });
    if (ratio < need) out.push({ text: t.slice(0, 40), ratio: +ratio.toFixed(2), need, size, fg: cs.color, bg: 'rgb(' + bg.rgb.join(',') + ')', cls: String(el.className || el.tagName) });
  }
  return JSON.stringify({ bad, checked, unreadable, fails: out.length, self: seen, worst: out.sort((x, y) => x.ratio - y.ratio).slice(0, 10) });
})()`;;
