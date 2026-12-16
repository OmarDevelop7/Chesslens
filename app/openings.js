'use strict';
/* Naming the opening of a game from the bundled book.
 *
 * The book maps a sequence of moves in SAN ("e4 e5 Nf3 Nc6 Bb5") to a name. A game is named by
 * the longest prefix of its moves that has an entry, which is why the lookup needs the set of
 * every prefix the book knows and not just its keys: the walk stops at the first move that leaves
 * the book, and then the longest named prefix at or before that point is the name.
 */
(function (root) {
  // Every prefix of every entry, so "did the book follow this move" is one lookup.
  function prefixSet(book) {
    const set = new Set();
    for (const k in book) {
      const a = k.split(' ');
      for (let i = 1; i <= a.length; i++) set.add(a.slice(0, i).join(' '));
    }
    return set;
  }

  // sans: the game's moves in SAN, without + or #. Returns '' when the book has nothing.
  function openingOf(sans, book, prefixes) {
    const pre = prefixes || prefixSet(book);
    let depth = 0;
    for (let i = 1; i <= sans.length; i++) {
      if (!pre.has(sans.slice(0, i).join(' '))) break;
      depth = i;
    }
    for (let i = depth; i >= 1; i--) {
      const name = book[sans.slice(0, i).join(' ')];
      if (name) return name;
    }
    return '';
  }

  const api = { prefixSet, openingOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CLOpenings = api;
})(typeof window !== 'undefined' ? window : this);
