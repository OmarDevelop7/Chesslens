#!/usr/bin/env node
'use strict';
/* The CSS ratchet. R8: the stylesheet is a palimpsest - 117 selectors defined three or more times,
 * :root twelve times - and every edit lands on top of an older generation, which is why fixing one
 * thing moves another. This counts the two symptoms and refuses to let either grow.
 *
 *   node scripts/css-gate.js            compare with the baseline, exit 1 if anything got worse
 *   node scripts/css-gate.js --write    write the baseline (only when it goes down)
 *
 * It is not stylelint: the two rules that matter here (no-duplicate-selectors, declaration-no-important)
 * are all this repository needs, and a dependency that has to be installed on three CI runners to
 * count two numbers is not worth it. If the ruleset grows, replace this with stylelint and keep the
 * same baseline file.
 */
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'app', 'css');
const BASE = path.join(__dirname, '..', 'css-baseline.json');

const files = fs.readdirSync(DIR).filter(f => f.endsWith('.css'));
const seen = new Map();
let important = 0, rules = 0;
for (const f of files) {
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  important += (text.match(/!important/g) || []).length;
  // Selectors at the start of a rule: everything up to the opening brace that is not inside a comment.
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of clean.matchAll(/([^{}]+)\{/g)) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    if (!sel || sel.startsWith('@') || sel.startsWith('from') || sel.startsWith('to') || /^\d/.test(sel)) continue;
    rules++;
    for (const one of sel.split(',').map(s => s.trim()).filter(Boolean)) {
      seen.set(one, (seen.get(one) || 0) + 1);
    }
  }
}
const dupes = [...seen.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
const counts = { duplicateSelectors3plus: dupes.length, important, rules };
const write = process.argv.includes('--write');
if (write || !fs.existsSync(BASE)) {
  fs.writeFileSync(BASE, JSON.stringify({ ...counts, worst: dupes.slice(0, 12) }, null, 1) + '\n');
  console.log('css-gate: baseline written', JSON.stringify(counts));
  process.exit(0);
}
const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
const worse = Object.keys(counts).filter(k => counts[k] > base[k]);
for (const k of Object.keys(counts)) console.log(`  ${k}: ${counts[k]} (baseline ${base[k]})`);
if (worse.length) {
  console.error('css-gate: the stylesheet got worse in ' + worse.join(', '));
  process.exit(1);
}
console.log('css-gate: not worse than the baseline');
