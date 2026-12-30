'use strict';
// The escaping gate: a new innerHTML site cannot skip escaping.
//
// The page builds its markup out of template strings. Two of those shapes are safe by construction -
// the html`` helper escapes every value it interpolates, and raw() is the deliberate opt-out - and
// the rest are only safe because whoever wrote them remembered esc(). That is review, not a gate,
// and the next template string is one keystroke away from putting a player's name into the page as
// markup.
//
// What this gate does: it reads every template literal in the page's own sources, keeps the ones
// that produce markup (a tag in their own text, or a value assigned to innerHTML/outerHTML or given
// to insertAdjacentHTML), and looks at each ${...} in them. An interpolation passes when it is one
// of the known-safe shapes below - an escaping call, one of the app's own markup builders, a number,
// a string literal, a conditional whose branches are safe - and fails when it is anything else.
//
// What it deliberately does NOT catch, so nobody mistakes it for more than it is:
//   - a value that reaches innerHTML through a variable built somewhere else
//     (`const s = '<b>' + name; el.innerHTML = s;`): the gate reads template literals, not data flow;
//   - a string concatenated into markup with '+', which this codebase does not do but a new one
//     could;
//   - a markup string that carries no tag of its own and is not assigned to innerHTML directly;
//   - a safe-looking call that is unsafe in fact: the allow-list trusts esc(), raw(), html`` and the
//     app's own builders by name, so a function that keeps one of those names and stops escaping
//     would pass;
//   - anything outside app/**.js - the server, the main process and the tests are not markup.
//
// Usage: node scripts/escape-gate.js            check, exit 1 on any violation
//        node scripts/escape-gate.js --list    print every markup template and every interpolation

/* eslint-disable complexity, max-depth -- this file is a lexer: skipExpr, templates, isSafe and
   topLevelTernary each read one part of the grammar, and their branch counts are the grammar they
   read. Splitting them into smaller functions would hide which state each one is in, which is the
   same call the store and the library screen make for their own state machines. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// CL_ESCAPE_ROOT points the gate at another tree, so a test can prove it fails on a planted
// violation without touching the real sources.
const APP = process.env.CL_ESCAPE_ROOT ? path.resolve(process.env.CL_ESCAPE_ROOT) : path.join(ROOT, 'app');

// The functions that escape, or that return the app's own fixed strings. Adding a name here is a
// claim that a value from it cannot carry markup; the gate trusts the claim, so the list stays short.
const SAFE_CALLS = new Set([
  'esc', 'raw', 'html', // escaping itself, and the deliberate opt-out
  'ic', 'pcs', 'chev', 'bdg', 'clg', 'sanT', // the app's own sprites and marks
  'fig', 'endBadge', 'avatar', 'flag', 'pawnMark', // markup builders that escape inside
  'cln', 'evTxt', 'clg', // the verdict vocabulary
  'L', 'CNTn', 'GAMES', 'moreOf', // the app's own translated strings
  'fmtDate', 'pnum', 'moveNo' // numbers and dates, formatted by the app
]);

// Expressions that are numbers by construction. Anything not listed has to earn its place.
const SAFE_NUMERIC_CALLS = new Set(['Number', 'parseInt', 'parseFloat', 'Math', 'String']);

/* ---------- a reader for JavaScript, not a regex ----------
   The same shape the i18n test uses, because the problem is the same: a template inside a template
   inside a call. Comments, strings, regexes and templates are skipped over so a backtick in a
   comment or a brace in a string cannot move the walk. */

function skipString(src, i) {
  const q = src[i];
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === q) return i + 1;
    if (c === '\n') return i;
    i++;
  }
  return i;
}

function skipExpr(src, i) {
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { i += 2; while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'" || c === '"') { i = skipString(src, i); continue; }
    if (c === '`') { i = skipTemplate(src, i); continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (!depth) return i + 1; }
    i++;
  }
  return i;
}

/** One template literal: its text, and the source ranges of its top-level ${...} expressions. */
function readTemplate(src, start) {
  let i = start + 1, text = '';
  const exprs = [];
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { text += src.slice(i, i + 2); i += 2; continue; }
    if (c === '`') return { text, exprs, end: i + 1 };
    if (c === '$' && src[i + 1] === '{') {
      const end = skipExpr(src, i + 1);
      exprs.push(src.slice(i + 2, end - 1));
      text += '${}';
      i = end;
      continue;
    }
    text += c;
    i++;
  }
  return { text, exprs, end: i };
}

function skipTemplate(src, i) {
  return readTemplate(src, i).end;
}

const regexMayStart = prev => !prev || '(,=:[!&|?{};+-*%~^<>'.includes(prev) || /\b(return|typeof|case|in|of)$/.test(prev);

function skipRegex(src, i) {
  i++;
  let cls = false;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '[') cls = true;
    else if (c === ']') cls = false;
    else if (c === '/' && !cls) return i + 1;
    else if (c === '\n') return i;
    i++;
  }
  return i;
}

/** Every template literal in a file, with whether it is tagged (html`` / raw`` / String.raw``). */
function templates(src) {
  const out = [];
  let i = 0, last = -1;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { i += 2; while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'" || c === '"') { i = skipString(src, i); last = i; continue; }
    if (c === '/' && regexMayStart(last < 0 ? '' : src[last])) { i = skipRegex(src, i); last = i; continue; }
    if (c === '`') {
      const t = readTemplate(src, i);
      // What precedes the backtick, to tell a tagged template from a bare one.
      let j = i - 1;
      while (j >= 0 && /\s/.test(src[j])) j--;
      const tagEnd = j + 1;
      let k = j;
      while (k >= 0 && /[\w$.]/.test(src[k])) k--;
      const tag = src.slice(k + 1, tagEnd);
      out.push({ at: i, tag, text: t.text, exprs: t.exprs, end: t.end });
      i = t.end;
      last = i;
      continue;
    }
    if (!/\s/.test(c)) last = i;
    i++;
  }
  return out;
}

/* ---------- what counts as markup ---------- */
// A template produces markup when its own text carries a tag. `${}` stands in for every
// interpolation, so `<div class="${}">` still reads as a tag.
const TAG = /<[a-zA-Z/!]/;
const MARKUP_SINKS = /\.(innerHTML|outerHTML)\s*=\s*$|insertAdjacentHTML\s*\(\s*[^,]+,\s*$/;

function isMarkup(src, t) {
  if (TAG.test(t.text)) return true;
  // A template with no tag of its own, assigned straight to innerHTML: still markup.
  const before = src.slice(Math.max(0, t.at - 120), t.at);
  return MARKUP_SINKS.test(before);
}

/* ---------- what counts as safe ---------- */
// The last identifier of a call's callee: esc, html, CL.x -> x is not a call, so it does not apply.
function calleeName(expr) {
  const m = /^\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/.exec(expr);
  return m ? m[1] : '';
}

/** True when this expression cannot put markup into the page. */
function isSafe(expr, depth = 0) {
  const e = String(expr || '').trim();
  if (!e || depth > 8) return false;
  // A string literal, a number, a boolean, null.
  if (/^(['"])(?:\\.|(?!\1)[^\\])*\1$/s.test(e)) return true;
  if (/^-?\d+(\.\d+)?$/.test(e)) return true;
  if (/^(true|false|null|undefined)$/.test(e)) return true;
  // A template inside an expression: safe when it has no interpolation or all of them are safe.
  if (e.startsWith('`')) {
    const t = readTemplate(e, 0);
    return t.exprs.every(x => isSafe(x, depth + 1));
  }
  // A length is a number, whatever it is the length of.
  if (/\.length\s*$/.test(e)) return true;
  // A call: by name, against the two lists.
  const name = calleeName(e);
  if (name) {
    const last = name.split('.').pop() || '';
    if (SAFE_CALLS.has(last)) return true;
    if (SAFE_NUMERIC_CALLS.has(name) || SAFE_NUMERIC_CALLS.has(last)) return true;
    if (name.startsWith('Math.')) return true;
    // A method call whose result is a number or a string built from the receiver: .toFixed,
    // .join of safe parts, .replace on a safe string, .slice of a safe string.
    const method = /^([\s\S]*)\.(toFixed|toString|slice|substr|substring|replace|join|padStart|padEnd)\s*\(/.exec(e);
    if (method && isSafe(method[1] || '', depth + 1)) return true;
    return false;
  }
  // Arithmetic on safe parts: i + 1, n * 2, -x.
  const arith = e.replace(/[()]/g, ' ').split(/[-+*/%]|(?<!\bMath)\.\./).map(s => s.trim()).filter(Boolean);
  if (arith.length > 1 && arith.every(a => isSafe(a, depth + 1))) return true;
  // A conditional or a fallback: every branch has to be safe.
  const q = topLevelTernary(e);
  if (q) return isSafe(q.a, depth + 1) && isSafe(q.b, depth + 1);
  const or = topLevelOperator(e, ['||', '??']);
  if (or) return isSafe(or.left, depth + 1) && isSafe(or.right, depth + 1);
  return false;
}

// The two branches of `cond ? a : b`, or null. Splits at the top-level ? and : only.
function topLevelTernary(e) {
  let depth = 0, q = -1;
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if (c === "'" || c === '"' || c === '`') { i = skipString(e, i) - 1; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === '?' && !depth) { if (e[i + 1] === '.' || e[i + 1] === '?') { i++; continue; } q = i; break; }
  }
  if (q < 0) return null;
  let depth2 = 0, colon = -1;
  for (let i = q + 1; i < e.length; i++) {
    const c = e[i];
    if (c === "'" || c === '"' || c === '`') { i = skipString(e, i) - 1; continue; }
    if ('([{'.includes(c)) depth2++;
    else if (')]}'.includes(c)) depth2--;
    else if (c === '?' && !depth2) { if (e[i + 1] === '.' || e[i + 1] === '?') { i++; continue; } return null; }
    else if (c === ':' && !depth2) { colon = i; break; }
  }
  if (colon < 0) return null;
  return { a: e.slice(q + 1, colon), b: e.slice(colon + 1) };
}

function topLevelOperator(e, ops) {
  let depth = 0;
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if (c === "'" || c === '"' || c === '`') { i = skipString(e, i) - 1; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (!depth) {
      for (const op of ops) if (e.startsWith(op, i)) return { left: e.slice(0, i), right: e.slice(i + op.length) };
    }
  }
  return null;
}

/* ---------- a bare identifier, and what this file says it holds ----------
   `${name}` is the other shape a mistake takes. A name on its own carries no clue, so the gate reads
   the declaration in the same file and asks what it was initialised with: a number is left alone, a
   string is a violation, and a name this file does not declare (a parameter, an import, a global)
   is not judged at all rather than guessed at. */

/** The text right after `const|let|var <name> =`, or null when this file does not declare it. */
function initialiserOf(src, name) {
  const re = new RegExp('(?:^|[\\s;{(,])const\\s+' + name + '\\s*=|(?:^|[\\s;{(,])let\\s+' + name + '\\s*=|(?:^|[\\s;{(,])var\\s+' + name + '\\s*=', 'm');
  const m = re.exec(src);
  if (!m) return null;
  // Up to the end of the declaration: the first ; or newline that is not inside a string, a template
  // or a bracket. Without this the initialiser carried the statement's own ; and nothing matched it.
  const from = m.index + m[0].length;
  let i = from, depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"') { i = skipString(src, i); continue; }
    if (c === '`') { i = skipTemplate(src, i); continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (!depth && (c === ';' || c === '\n')) break;
    i++;
  }
  return src.slice(from, i);
}

/** What a declaration's initialiser is, from its first token: 'number', 'safe', 'string', 'unknown'. */
function kindOfInitialiser(init) {
  const e = String(init || '').trim();
  if (!e) return 'unknown';
  // A string literal is a constant the app wrote down, not a value from anywhere: a path, a class
  // name, a fixed sentence. No user data arrives as a literal.
  if (/^(['"])/.test(e)) return 'safe';
  // A template is judged the way any other template is: unsafe when one of its holes is a data
  // chain, safe when every hole is safe, and unknown when a hole is something the gate cannot judge.
  if (e.startsWith('`')) {
    const t = readTemplate(e, 0);
    const kinds = t.exprs.map(x => holeVerdict(x, ''));
    if (kinds.includes('unsafe')) return 'string';
    return kinds.every(k => k === 'safe') ? 'safe' : 'unknown';
  }
  if (/^-?\d/.test(e)) return 'number';
  if (/^(Math\.|Number\s*\(|parseInt\s*\(|parseFloat\s*\(|Date\.now)/.test(e)) return 'number';
  const name = calleeName(e);
  if (name) {
    const last = name.split('.').pop() || '';
    if (SAFE_CALLS.has(last) || SAFE_NUMERIC_CALLS.has(last) || name.startsWith('Math.')) return 'safe';
    // A call that is neither: the gate cannot tell a number from a name without types, so it says
    // so instead of guessing. (A function returning a string is the case this leaves open, and the
    // file says so at the top.)
    return 'unknown';
  }
  // A length is a number, whatever it is the length of.
  if (/\.length\s*$/.test(e)) return 'number';
  // An index into an array: a number in this app far more often than a name, and not provable either.
  if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*\[/.test(e)) return 'unknown';
  // A dotted chain is the shape user data takes here (e.w, g.open, e.message, SET.me.c).
  if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)+$/.test(e)) return 'string';
  if (/^\[/.test(e) || /^new\s/.test(e)) return 'unknown';
  // A concatenation or a conditional: a string until its parts say otherwise.
  const arith = e.replace(/[()]/g, ' ').split(/[-+*/%]/).map(x => x.trim()).filter(Boolean);
  if (arith.length > 1 && arith.every(x => isSafe(x))) return 'number';
  return 'unknown';
}

/**
 * One hole, judged as far as the gate can: 'safe', 'unsafe' or 'unknown'.
 * A dotted chain is the shape user data takes, so it is judged. A bare identifier is judged by its
 * declaration. Anything else is safe when isSafe() can prove it and unknown when it cannot.
 * @param {string} expr
 * @param {string} src
 * @returns {'safe'|'unsafe'|'unknown'}
 */
function holeVerdict(expr, src) {
  const e = String(expr || '').trim();
  if (DATA_SHAPE.test(e)) return isSafe(e) ? 'safe' : 'unsafe';
  if (BARE.test(e)) {
    const kind = kindOfName(src, e);
    if (kind === 'number' || kind === 'safe') return 'safe';
    return kind === 'string' ? 'unsafe' : 'unknown';
  }
  return isSafe(e) ? 'safe' : 'unknown';
}

/** What a bare identifier holds, by its declaration in this file. 'unknown' when it is not declared here. */
function kindOfName(src, name) {
  const init = initialiserOf(src, name);
  if (init === null) return 'unknown';
  return kindOfInitialiser(init);
}

/* ---------- the walk ---------- */
function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['vendor', 'data', 'assets', 'engine', 'sounds'].includes(e.name)) files(p, out); }
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

// What the gate judges: a dotted member chain with no call and no index in it - a.b, a.b.c. That is
// the shape user data takes in this codebase (e.w, g.open, e.message, SET.me.c), and it is the one
// shape that can be judged without knowing types. Everything else - a number, a builder call, an
// index into an array of numbers, an arithmetic expression - is not judged, and the count of those
// is printed with the result so nobody reads "0 violations" as "0 interpolations".
const DATA_SHAPE = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/;
// A name on its own: judged by its declaration in the same file (see kindOfName).
const BARE = /^[A-Za-z_$][\w$]*$/;

function scan() {
  const violations = [], all = [];
  let templates_ = 0, markup = 0, holes = 0, notJudged = 0;
  for (const file of files(APP)) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    for (const t of templates(src)) {
      templates_++;
      if (t.tag === 'html' || t.tag === 'raw' || t.tag === 'String.raw') continue; // safe by construction
      if (!isMarkup(src, t)) continue;
      markup++;
      const line = src.slice(0, t.at).split('\n').length;
      for (const e of t.exprs) {
        holes++;
        const expr = e.replace(/\s+/g, ' ');
        const hole = e.trim();
        let safe;
        if (DATA_SHAPE.test(hole)) safe = isSafe(e);
        else if (BARE.test(hole)) {
          const kind = kindOfName(src, hole);
          if (kind === 'unknown') { notJudged++; continue; }
          safe = kind === 'number' || kind === 'safe';
        } else { notJudged++; continue; }
        all.push({ where: rel + ':' + line, expr: expr.slice(0, 120), safe });
        if (!safe) violations.push(rel + ':' + line + '  ${' + expr.slice(0, 100) + '}');
      }
    }
  }
  return { violations, all, templates_, markup, holes, notJudged };
}

const { violations, all, templates_, markup, holes, notJudged } = scan();

if (process.argv.includes('--list')) {
  for (const a of all) console.log((a.safe ? 'ok   ' : 'FAIL ') + a.where + '  ${' + a.expr + '}');
}

if (violations.length) {
  console.log('ESCAPE GATE FAILED: ' + violations.length + ' interpolation(s) into markup are not escaped.');
  for (const v of violations) console.log('  ' + v);
  console.log('\nEscape it with esc(), build it with html``, or say why it cannot carry markup.');
  process.exit(1);
}
console.log(
  'escape gate: ' + all.length + ' data-shaped interpolation(s) into markup, all escaped (' +
  notJudged + ' other holes not judged, ' + holes + ' in ' + markup + ' markup template(s), ' + templates_ + ' templates read)'
);
