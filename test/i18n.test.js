'use strict';
// Every string the page shows exists twice: Arabic and English. Nothing enforced that but a reader
// noticing, and the two failures are invisible until the screen is in the other language - a call
// with one argument renders "undefined" in English, and an empty Arabic string renders a blank row
// in the middle of an Arabic screen. Both are checked over the source, because the strings are
// arguments inside templates rather than data a screen can be asked for.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');

const APP = path.join(__dirname, '..', 'app');

// The files that draw screens. vendor/ and engine/ are third-party code, data/ and assets/ are data.
function sources(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['vendor', 'data', 'assets', 'engine', 'sounds'].includes(e.name)) sources(p, out); }
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

// A JavaScript reader, not a regex. It walks the source once, keeping comments, strings and
// template expressions in separate states, so a "//" inside a URL is not a comment, an L() inside
// `${...}` is still found, and a comma inside a nested call does not split an argument list.
// It returns every call of `name` with its top-level argument ranges.
function calls(src, name) {
  const found = [];
  const stack = [{ type: 'code', braces: 0 }];
  const n = src.length;
  let i = 0, last = -1;
  const code = () => stack[stack.length - 1].type === 'code';
  while (i < n) {
    const c = src[i];
    if (!code()) {                       // inside a template's literal text
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { stack.pop(); i++; continue; }
      if (c === '$' && src[i + 1] === '{') { stack.push({ type: 'code', braces: 0 }); i += 2; last = -1; continue; }
      i++; continue;
    }
    if (c === '/' && src[i + 1] === '/') { i += 2; while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'" || c === '"') { const end = skipString(src, i); last = i; i = end; continue; }
    if (c === '/' && regexMayStart(last < 0 ? '' : src[last])) { i = skipRegex(src, i); continue; }
    if (c === '`') { stack.push({ type: 'tpl' }); i++; continue; }
    if (c === '{') { stack[stack.length - 1].braces++; last = i; i++; continue; }
    if (c === '}') {
      const top = stack[stack.length - 1];
      if (top.braces === 0 && stack.length > 1) { stack.pop(); i++; continue; }   // closes a `${`
      top.braces--; last = i; i++; continue;
    }
    if (c === name[0] && src.startsWith(name, i) && !/[\w$]/.test(src[i - 1] || '') && src[i + name.length] === '(') {
      const open = i + name.length, end = matchParen(src, open);
      found.push({ at: i, open, end, args: splitArgs(src, open, end) });
      i = end + 1; last = i; continue;
    }
    if (!/\s/.test(c)) last = i;
    i++;
  }
  return found;
}

function skipString(src, i) {
  const q = src[i];
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === q) return i + 1;
    if (c === '\n') return i;           // an unterminated string: stop at the line end
    i++;
  }
  return i;
}

// A template literal, from its opening backtick to the character after its closing one. The
// ${...} expressions inside it are walked as code, because a brace in one of them does not end
// the template and an L() in one of them is a call like any other.
function skipTemplate(src, i) {
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '`') return i + 1;
    if (c === '$' && src[i + 1] === '{') { i = skipExpr(src, i + 1); continue; }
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

// Walks from an opening bracket to its partner, over strings, templates and comments.
function matchParen(src, open) {
  let depth = 0, i = open;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { i += 2; while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'" || c === '"') { i = skipString(src, i); continue; }
    if (c === '`') { i = skipTemplate(src, i); continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (!depth) return i; }
    i++;
  }
  return src.length - 1;
}

function splitArgs(src, open, end) {
  const args = [];
  let depth = 0, start = open + 1, i = open + 1;
  while (i < end) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { i += 2; while (i < end && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i += 2; while (i < end && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (c === "'" || c === '"') { i = skipString(src, i); continue; }
    if (c === '`') { i = skipTemplate(src, i); continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && !depth) { args.push(src.slice(start, i).trim()); start = i + 1; }
    i++;
  }
  const last = src.slice(start, end).trim();
  if (last) args.push(last);
  return args;
}

// "/" starts a regular expression unless the last significant character could end an expression.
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

const FILES = sources(APP);
const literal = a => {
  const m = /^(['"])((?:\\.|(?!\1)[^\\])*)\1$/s.exec(a);
  return m ? m[2] : null;
};

test('every L() call carries both languages', () => {
  const bad = [];
  for (const file of FILES) {
    const src = fs.readFileSync(file, 'utf8');
    for (const c of calls(src, 'L')) {
      const where = path.relative(path.join(__dirname, '..'), file) + ':' + (src.slice(0, c.at).split('\n').length);
      if (c.args.length !== 2) { bad.push(where + ' has ' + c.args.length + ' argument(s): ' + src.slice(c.open, c.end + 1).slice(0, 90)); continue; }
      for (const [k, a] of c.args.entries()) {
        const v = literal(a);
        if (v === null) continue;                       // a variable or a concatenation: not a pair to read here
        if (!v.trim()) bad.push(where + ' has an empty ' + (k ? 'English' : 'Arabic') + ' string: ' + a);
      }
    }
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('every dictionary key has both languages, and the Arabic is not empty', async () => {
  const { D } = await import(pathToFileURL(path.join(APP, 'js', 'i18n', 'index.js')).href);
  const bad = [];
  for (const [k, v] of Object.entries(D)) {
    if (!Array.isArray(v) || v.length !== 2) { bad.push(k + ': not a pair'); continue; }
    if (!String(v[0] || '').trim()) bad.push(k + ': no Arabic');
    if (!String(v[1] || '').trim()) bad.push(k + ': no English');
    if (v[0] === v[1] && /[\u0600-\u06ff]/.test(v[1])) bad.push(k + ': the same in both');
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('the reader itself finds the calls it is looking for', () => {
  // A guard on the checker: these are the shapes the source actually uses, and a walker that
  // misses one of them would quietly pass everything above.
  const sample = "const a=L('س','e');\n// L('x')\nconst b=`${L('س','e')}`;\nconst c=L(CNTn(n,'أ','ب','#ج','#د'),'x');\nconst d=L('a'+n,'b'+n);\n";
  const got = calls(sample, 'L').map(c => c.args.length);
  assert.deepEqual(got, [2, 2, 2, 2], 'four calls, two arguments each: ' + JSON.stringify(calls(sample, 'L')));
  const one = calls("L('س')", 'L');
  assert.equal(one.length, 1);
  assert.equal(one[0].args.length, 1, 'a one-language call is seen as one argument');
});

test('every static key in index.html is in the dictionary', async () => {
  // The page carries words as attributes too: data-l, data-lp and data-lt are read by the language
  // switch and written from the dictionary. A key that is not in the dictionary used to throw in the
  // middle of that loop, leaving the page half translated; now it keeps its old word, but a key with
  // nothing behind it is still a bug worth failing on.
  const { D } = await import(pathToFileURL(path.join(APP, 'js', 'i18n', 'index.js')).href);
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const missing = [];
  for (const m of html.matchAll(/data-(l|lp|lt)="([^"]+)"/g)) {
    if (!Object.prototype.hasOwnProperty.call(D, m[2])) missing.push('data-' + m[1] + '="' + m[2] + '"');
  }
  assert.deepEqual(missing, [], 'keys used in index.html with no dictionary entry: ' + missing.join(', '));
});
