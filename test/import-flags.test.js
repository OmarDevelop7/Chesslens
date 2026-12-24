'use strict';
// Phase 5.1: the flag comes from the profile the import already fetches (chess.com) or from one
// batched POST (lichess). These tests hold the shapes: a country URL, a two-letter flag, a missing
// country and a failed batch. The card's own rules are held in page.test.js: every code draws its
// own flag, IL included, and a row with no country keeps the app's pawn in the flag slot.
const test = require('node:test'), assert = require('node:assert');
const IMP = require('../src/server/import/normalize.js');

const UP = { chesscom: 'https://api.chess.com', lichess: 'https://lichess.org' };
const pgn = (w, b, result = '1-0') =>
  `[Event "Live Chess"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${result}"]\n[Date "2025.11.02"]\n[ECOUrl "https://www.chess.com/openings/Italian-Game"]\n\n1. e4 e5 ${result}`;

function mk(ctx) {
  return IMP.mk(Object.assign({ UP, getText: async () => '', dataUri: async () => '', avOk: () => false }, ctx));
}

test('chess.com keeps the country from the profile it already fetched, and asks once per name', async () => {
  const asked = [];
  const imp = mk({
    async getJSON(url) {
      asked.push(url);
      if (url.endsWith('/games/archives')) return { archives: [`${UP.chesscom}/pub/player/reader/games/2025/11`] };
      if (url.includes('/games/2025/11')) return { games: [{ url: 'g1', end_time: 1, pgn: pgn('reader', 'Rival'), rules: 'chess', time_class: 'blitz', white: { username: 'reader', rating: 1500, result: 'win' }, black: { username: 'Rival', rating: 1400, result: 'checkmated' } }] };
      if (url.includes('/pub/player/rival')) return { username: 'Rival', country: 'https://api.chess.com/pub/country/EG' };
      if (url.includes('/pub/player/reader')) return { username: 'reader', country: 'https://api.chess.com/pub/country/IL' };
      return {};
    }
  });
  const out = await imp.importChesscom('reader', 0);
  const g = out.games[0];
  assert.equal(g.b.c, 'EG', 'the opponent flag code comes from the country URL');
  assert.equal(g.w.c, 'IL', 'and so does the reader\'s own: IL is kept as IL, the card decides how it looks');
  assert.equal(out.profile.country, 'IL', 'the account card reads the same field');
  const playerCalls = asked.filter(u => u.includes('/pub/player/') && !u.includes('/games/'));
  assert.equal(new Set(playerCalls).size, playerCalls.length, 'no name was asked for twice: ' + playerCalls.join(' '));
});

test('the library asks once for the countries of the rows it stored, and never twice', async () => {
  const asked = [];
  const imp = mk({
    async getJSON(url) {
      asked.push(url);
      if (url.includes('/pub/player/rival')) return { username: 'rival', country: 'https://api.chess.com/pub/country/EG' };
      if (url.includes('/pub/player/stranger')) throw Object.assign(new Error('404'), { code: 'not_found' });
      return {};
    }
  });
  const first = await imp.countries('c', ['Rival', 'rival', 'Stranger', 'not a name']);
  assert.equal(first.rival, 'EG', 'a name it knows comes back with its code');
  assert.equal(first.stranger, '', 'a name it cannot find comes back empty, never guessed');
  const before = asked.length;
  const second = await imp.countries('c', ['rival']);
  assert.equal(second.rival, 'EG', 'the answer is remembered');
  assert.equal(asked.length, before, 'and a name already known costs no request');
});

test('a missing country is an empty code, not a guess', async () => {
  const imp = mk({
    async getJSON(url) {
      if (url.endsWith('/games/archives')) return { archives: [`${UP.chesscom}/pub/player/reader/games/2025/11`] };
      if (url.includes('/games/2025/11')) return { games: [{ url: 'g1', end_time: 1, pgn: pgn('reader', 'Nobody'), rules: 'chess', time_class: 'rapid', white: { username: 'reader', rating: 1500, result: 'win' }, black: { username: 'Nobody', rating: 1400, result: 'checkmated' } }] };
      return { username: 'x' };
    }
  });
  const out = await imp.importChesscom('reader', 0);
  assert.equal(out.games[0].b.c, '', 'no country in the profile means no flag');
  assert.equal(out.games[0].b.n, 'Nobody', 'and the game is still there');
});

test('lichess asks for its opponents in one batch and caches the answers', async () => {
  const posts = [];
  const nd = [
    { id: 'a1', createdAt: 1, variant: 'standard', status: 'resign', pgn: 'x', winner: 'white', speed: 'blitz', opening: { name: 'Sicilian Defence' }, players: { white: { user: { name: 'u' }, rating: 1500 }, black: { user: { name: 'Foe' }, rating: 1400 } } },
    { id: 'a2', createdAt: 2, variant: 'standard', status: 'resign', pgn: 'x', winner: 'black', speed: 'blitz', opening: { name: 'Italian Game' }, players: { white: { user: { name: 'Other' }, rating: 1500 }, black: { user: { name: 'u' }, rating: 1400 } } }
  ].map(o => JSON.stringify(o)).join('\n');
  const imp = mk({
    async getText(url) {
      assert.match(url, /api\/games\/user\//);
      return nd;
    },
    async getJSON() { return { username: 'u', profile: { flag: 'MA' } }; },
    async postJSON(url, body) {
      posts.push({ url, body });
      return [{ id: 'foe', profile: { flag: 'FR' } }, { id: 'other', profile: { flag: 'IL' } }];
    }
  });
  const out = await imp.importLichess('u', 0);
  assert.equal(posts.length, 1, 'one batch for the page, not one request per opponent');
  assert.match(posts[0].body, /ids=/);
  assert.equal(out.games[0].b.c, 'FR', 'the opponent flag lands on the game');
  assert.equal(out.games[1].w.c, 'IL', 'and IL stays IL');
  assert.equal(out.profile.country, 'MA', 'the account reads profile.flag');
});

test('a failed batch leaves the games and drops only the flags', async () => {
  const nd = JSON.stringify({ id: 'b1', createdAt: 1, variant: 'standard', status: 'resign', pgn: 'x', winner: 'white', speed: 'rapid', opening: { name: 'Caro-Kann' }, players: { white: { user: { name: 'u' }, rating: 1500 }, black: { user: { name: 'Foe' }, rating: 1400 } } });
  const imp = mk({
    getText: async () => nd,
    getJSON: async () => ({ username: 'u' }),
    postJSON: async () => { const e = /** @type {any} */ (new Error('upstream 500')); e.code = 'upstream'; throw e; }
  });
  const out = await imp.importLichess('u', 0);
  assert.equal(out.games.length, 1, 'the game survives');
  assert.equal(out.games[0].b.c, '', 'with no flag rather than a wrong one');
});
