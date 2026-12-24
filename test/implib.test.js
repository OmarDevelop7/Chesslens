'use strict';
// The import code talks to two hosts and has rules that cost real imports when they break: a
// month that 404s must not sink the whole import, a variant game must not arrive as a chess game,
// and the avatar lookups must stay inside their politeness budget.
const test = require('node:test'), assert = require('node:assert');
const IMP = require('../src/server/import/normalize.js');

const UP = { chesscom: 'https://api.chess.com', lichess: 'https://lichess.org' };
const pgn = (w, b, result = '1-0', extra = '') =>
  `[Event "Live Chess"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${result}"]\n[Date "2025.11.02"]\n${extra}\n\n1. e4 e5 ${result}`;

function ctx({ months = {}, fail = [], avatars = {} } = {}) {
  const seen = [];
  return {
    seen,
    ctx: {
      UP,
      async getJSON(url) {
        seen.push(url);
        if (fail.some(f => url.includes(f))) { const e = new Error('upstream 404'); e.status = 404; e.code = 'not_found'; throw e; }
        if (url.endsWith('/games/archives')) return { archives: Object.keys(months).map(m => `${UP.chesscom}/pub/player/u/games/${m}`) };
        for (const [m, games] of Object.entries(months)) if (url.endsWith('/games/' + m)) return { games };
        const name = url.split('/pub/player/')[1];
        if (name && avatars[name]) return { username: name, avatar: avatars[name] };
        if (url.includes('/stats')) return { chess_blitz: { last: { rating: 1500 }, best: { rating: 1600 }, record: { win: 10, loss: 5, draw: 2 } }, chess_rapid: { last: { rating: 1400 }, record: { win: 3, loss: 1, draw: 0 } } };
        return { username: 'U' };
      },
      async getText() { return ''; },
      dataUri: async () => '',
      avOk: IMP.AV_RE.test.bind(IMP.AV_RE)
    }
  };
}

test('time controls read the way the list shows them', () => {
  assert.equal(IMP.fmtTC('180'), '3 min');
  assert.equal(IMP.fmtTC('180+2'), '3+2');
  assert.equal(IMP.fmtTC('30'), '30s');
  assert.equal(IMP.fmtTC('1/86400'), 'Daily');
  assert.equal(IMP.fmtTC(''), '');
});

test('a PGN header is read, not guessed', () => {
  const p = pgn('Alice', 'Bob', '0-1', '[ECOUrl "https://www.chess.com/openings/Sicilian-Defense"]');
  assert.equal(IMP.hdrOf(p, 'White'), 'Alice');
  assert.equal(IMP.hdrOf(p, 'Result'), '0-1');
  assert.equal(IMP.hdrOf(p, 'Missing'), '');
});

test('one dead month does not sink the import', async () => {
  const { ctx: c } = ctx({
    months: { '2025/11': [{ url: 'g1', pgn: pgn('U', 'B'), rules: 'chess', white: { username: 'U', rating: 1500, result: 'win' }, black: { username: 'B', rating: 1400 }, time_control: '180', time_class: 'blitz', end_time: 1 }],
              '2025/10': [{ url: 'g2', pgn: pgn('C', 'U', '0-1'), rules: 'chess', white: { username: 'C', rating: 1400, result: 'win' }, black: { username: 'U', rating: 1500, result: 'win' }, time_control: '60', time_class: 'bullet', end_time: 2 }] },
    fail: ['2025/10']
  });
  const out = await IMP.mk(c).importChesscom('u', 0);
  assert.equal(out.games.length, 1, 'the month that answered is still imported');
  assert.equal(out.games[0].url, 'g1');
  assert.equal(out.profile.name, 'U');
});

test('when every month fails the import says not found', async () => {
  const { ctx: c } = ctx({ months: { '2025/11': [] }, fail: ['2025/11'] });
  await assert.rejects(() => IMP.mk(c).importChesscom('u', 0), e => e.code === 'not_found');
});

test('only real chess games come through', async () => {
  const games = [
    { url: 'a', pgn: pgn('U', 'B'), rules: 'chess', white: { username: 'U', result: 'win' }, black: { username: 'B' }, end_time: 1 },
    { url: 'b', pgn: pgn('U', 'B'), rules: 'chess960', white: { username: 'U', result: 'win' }, black: { username: 'B' }, end_time: 2 },
    { url: 'c', pgn: '', rules: 'chess', white: { username: 'U' }, black: { username: 'B' }, end_time: 3 }
  ];
  const { ctx: c } = ctx({ months: { '2025/11': games } });
  const out = await IMP.mk(c).importChesscom('u', 0);
  assert.deepEqual(out.games.map(g => g.url), ['a'], 'the variant and the empty one are left out');
  assert.equal(out.games[0].me, 'w', 'the user is recognised on the white side');
});

test('lichess: aborted games and variants are skipped, and the side is right', async () => {
  const nd = [
    { id: 'x1', variant: 'standard', status: 'resign', pgn: '1. e4 *', createdAt: 1700000000000, winner: 'white', speed: 'blitz', players: { white: { user: { name: 'U' }, rating: 1500 }, black: { user: { name: 'B' }, rating: 1400 } }, opening: { name: 'Italian Game' } },
    { id: 'x2', variant: 'standard', status: 'aborted', pgn: '1. e4 *', createdAt: 1700000000000, players: { white: { user: { name: 'U' } }, black: { user: { name: 'B' } } } },
    { id: 'x3', variant: 'chess960', status: 'resign', pgn: '1. e4 *', createdAt: 1700000000000, players: { white: { user: { name: 'U' } }, black: { user: { name: 'B' } } } },
    { id: 'x4', variant: 'standard', status: 'mate', pgn: '1. d4 *', createdAt: 1700000000001, winner: 'black', speed: 'rapid', players: { white: { user: { name: 'U' }, rating: 1500 }, black: { aiLevel: 3 } } }
  ].map(o => JSON.stringify(o)).join('\n');
  const { ctx: c } = ctx();
  c.getText = async () => nd;
  const out = await IMP.mk(c).importLichess('u', 0);
  assert.deepEqual(out.games.map(g => g.id), ['x1', 'x4']);
  assert.equal(out.games[0].me, 'w');
  assert.equal(out.games[0].res, '1-0');
  assert.equal(out.games[1].me, 'w');
  assert.equal(out.games[1].res, '0-1');
  assert.equal(out.games[1].b.n, 'Stockfish 3', 'an engine opponent still has a name');
});

test('a full lichess page still says there is more, even when some games are filtered out', async () => {
  // Thirty games arrive, four of them variants or aborted, so twenty-six survive. The page was full,
  // and the older games behind it have to stay reachable.
  const rows = Array.from({ length: 30 }, (_, i) => ({
    id: 'g' + i, variant: i < 4 ? 'chess960' : 'standard', status: i === 4 ? 'aborted' : 'resign', pgn: '1. e4 *',
    createdAt: 1700000000000 + i, winner: 'white', speed: 'blitz',
    players: { white: { user: { name: 'U' }, rating: 1500 }, black: { user: { name: 'B' }, rating: 1400 } }
  }));
  const { ctx: c } = ctx();
  c.getText = async () => rows.map(o => JSON.stringify(o)).join('\n');
  const out = await IMP.mk(c).importLichess('u', 0);
  assert.equal(out.games.length, 25, 'the filtered games are gone');
  assert.equal(out.more, true, 'but the page was full, so there is more behind it');
});

test('a malformed opening URL costs one label, not the whole chess.com import', async () => {
  const bad = pgn('U', 'B', '1-0', '[ECOUrl "https://www.chess.com/openings/%E0%A4%A"]');
  const good = pgn('U', 'C', '0-1', '[ECOUrl "https://www.chess.com/openings/Sicilian-Defense"]');
  const { ctx: c } = ctx({ months: { '2025/11': [{ pgn: bad, rules: 'chess', url: 'u/1', end_time: 1, white: { username: 'U', result: 'win', rating: 1500 }, black: { username: 'B', result: 'checkmated', rating: 1400 }, time_control: '180', time_class: 'blitz' }, { pgn: good, rules: 'chess', url: 'u/2', end_time: 2, white: { username: 'U', result: 'checkmated', rating: 1500 }, black: { username: 'C', result: 'win', rating: 1400 }, time_control: '180', time_class: 'blitz' }] } });
  const out = await IMP.mk(c).importChesscom('u', 0);
  assert.equal(out.games.length, 2, 'both games still arrive');
  const broken = /** @type {any} */ (out.games.find(g => g.url === 'u/1')), fine = /** @type {any} */ (out.games.find(g => g.url === 'u/2'));
  assert.equal(broken.open, '', 'the broken one has no opening name');
  assert.match(fine.open, /Sicilian/, 'and the good one keeps its own');
});

test('avatar lookups stay inside the politeness budget', async () => {
  const names = Array.from({ length: 40 }, (_, i) => 'p' + i);
  const { ctx: c, seen } = ctx();
  const out = await IMP.mk(c).avatars(names);
  // The budget is on requests, not on answers: every name asked about gets its answer back, and only
  // the ones we do not already know cost a request, so a long page does not spend its whole budget
  // re-asking names it met last time.
  const playerCalls = seen.filter(u => u.includes('/pub/player/'));
  assert.ok(playerCalls.length <= IMP.AV_MAX_NAMES, 'at most ' + IMP.AV_MAX_NAMES + ' requests, did ' + playerCalls.length);
  assert.equal(Object.keys(out).length, names.length, 'every name is answered');
});

test('an account adds its records up', async () => {
  const { ctx: c } = ctx();
  const out = await IMP.mk(c).accountChesscom('u');
  assert.equal(out.stats.total.w, 13);
  assert.equal(out.stats.total.l, 6);
  assert.equal(out.stats.total.games, 21);
  assert.equal(out.stats.modes.blitz.rating, 1500);
});

test('the imported profile carries the picture as an address, not as the pair it came in', async () => {
  // The avatar pass collects {avatar, country} per name. Handing that pair to the profile put an object
  // where the page expects an address, so the page's own picture test failed and the account card drew
  // the pawn on every import.
  const game = (url, end) => ({ url, pgn: pgn('U2', 'B2'), rules: 'chess', white: { username: 'U2', rating: 1500, result: 'win' }, black: { username: 'B2', rating: 1400 }, time_control: '180', time_class: 'blitz', end_time: end });
  const { ctx: c } = ctx({ months: { '2025/11': [game('g1', 1)] }, avatars: { u2: 'https://images.chesscomfiles.com/uploads/v1/user/1.jpg' } });
  const im = IMP.mk(c);
  const first = await im.importChesscom('u2', 0);
  assert.equal(typeof first.profile.avatar, 'string', 'the profile avatar is a string');
  assert.equal(first.profile.avatar, 'https://images.chesscomfiles.com/uploads/v1/user/1.jpg', 'and it is the picture the pass found');
});

test('the card shows the rating of the format he plays, not the newest game', async () => {
  // The newest game in the slice was bullet, so the card read "100 . ELO" under a name whose rapid
  // rating is 301. The stats endpoint knows every format, and rapid leads; the card can also say
  // which rating it is, so the number is never a guess.
  const game = (url, rating, end) => ({ url, pgn: pgn('U', 'B'), rules: 'chess', white: { username: 'U', rating, result: 'win' }, black: { username: 'B', rating: 1400 }, time_control: '60', time_class: 'bullet', end_time: end });
  const { ctx: c } = ctx({ months: { '2025/11': [game('g-new', 1500, 9)] } });
  const im = IMP.mk(c);
  const first = await im.importChesscom('u', 0);
  assert.equal(first.profile.rating, 1400, 'the rapid rating from the stats, not the bullet game at the top');
  assert.equal(first.profile.rateFormat, 'rapid', 'and it says which format the number belongs to');
});

test('paging an account back does not carry a rating of its own', async () => {
  // chess.com pages three months at a time and every page has a "most recent game" of its own, so
  // reading the rating off each page made the card drift as the reader paged back (1508, 1445). The
  // first page sets it from the stats; the older pages leave it alone.
  const game = (url, rating, end) => ({ url, pgn: pgn('U', 'B'), rules: 'chess', white: { username: 'U', rating, result: 'win' }, black: { username: 'B', rating: 1400 }, time_control: '180', time_class: 'blitz', end_time: end });
  const { ctx: c } = ctx({
    months: {
      '2025/12': [game('g-back', 1400, 1)],
      '2025/11': [game('g-b', 1500, 2)],
      '2025/10': [game('g-c', 1550, 3)],
      '2025/09': [game('g-first', 1600, 0)]
    }
  });
  const im = IMP.mk(c);
  const first = await im.importChesscom('u', 0);
  assert.equal(first.profile.rating, 1400, 'the first page carries the rapid rating');
  const back = await im.importChesscom('u', 1);
  assert.equal(back.profile.rating, undefined, 'an older page does not carry a rating of its own');
  assert.ok(back.games.length, 'the older page still returns its games');
});
