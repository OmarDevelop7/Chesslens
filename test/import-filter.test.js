'use strict';
// Phase 5.2/5.3: the import screen's search and filters. The rules are pure, so they are held here
// rather than through the DOM: what counts as a match, which class a time control belongs to, and
// which side a result belongs to.
const test = require('node:test'), assert = require('node:assert');
const path = require('path'), { pathToFileURL } = require('url');

let M;
test.before(async () => {
  M = await import(pathToFileURL(path.join(__dirname, '..', 'app', 'js', 'domain', 'import-filter.js')).href);
});

const g = o => Object.assign({ me: 'w', res: '1-0', cls: '', tc: '', open: '', w: { n: 'me' }, b: { n: 'Rival' } }, o);

test('a time control lands in the class the site would call it', () => {
  assert.equal(M.tcOf(g({ cls: 'blitz' })), 'blitz', 'the site\'s own word wins');
  assert.equal(M.tcOf(g({ tc: '1+0' })), 'bullet');
  assert.equal(M.tcOf(g({ tc: '30s' })), 'bullet');
  assert.equal(M.tcOf(g({ tc: '3+2' })), 'blitz');
  assert.equal(M.tcOf(g({ tc: '10 min' })), 'rapid');
  assert.equal(M.tcOf(g({ tc: '30+0' })), 'classical');
  assert.equal(M.tcOf(g({ tc: 'Daily' })), 'daily');
  assert.equal(M.tcOf(g({ tc: '' })), '', 'no time control, no class');
});

test('a result belongs to the side the reader played', () => {
  assert.equal(M.resOf(g({ me: 'w', res: '1-0' })), 'w');
  assert.equal(M.resOf(g({ me: 'b', res: '1-0' })), 'l');
  assert.equal(M.resOf(g({ me: 'b', res: '0-1' })), 'w');
  assert.equal(M.resOf(g({ res: '1/2-1/2' })), 'd');
  assert.equal(M.resOf(g({ res: '*' })), '', 'an unfinished game has no result to filter on');
  assert.equal(M.resOf(g({ me: null })), '', 'and neither has a game that is not theirs');
});

test('search reads the opponent and the opening, and combines with the filters', () => {
  const list = [
    g({ b: { n: 'Magnus' }, open: 'Sicilian Defence', cls: 'blitz' }),
    g({ b: { n: 'Hikaru' }, open: 'Italian Game', cls: 'rapid', res: '1-0', me: 'b' }),
    g({ b: { n: 'Rival' }, open: 'Caro-Kann', cls: 'bullet', res: '1/2-1/2' })
  ];
  assert.equal(M.filterImport(list, 'magnus', 'all', 'all').length, 1, 'by opponent');
  assert.equal(M.filterImport(list, 'sicilian', 'all', 'all').length, 1, 'by opening');
  assert.equal(M.filterImport(list, 'a', 'all', 'all').length, 3, 'the search is a substring, not a prefix');
  assert.equal(M.filterImport(list, '', 'rapid', 'all').length, 1, 'time class alone');
  assert.equal(M.filterImport(list, '', 'all', 'l').length, 1, 'result alone, from the reader\'s side');
  assert.equal(M.filterImport(list, 'magnus', 'rapid', 'all').length, 0, 'the two combine');
  assert.equal(M.filterImport(list, '  ', 'all', 'all').length, 3, 'blank search matches everything');
  assert.equal(M.filterImport(list, 'MAGNUS', 'all', 'all').length, 1, 'and it ignores case');
});

test('a row names its own game, so a filtered list analyses the game on the row', () => {
  // Three imported games; the reader searches "bravo", so the list on screen is one row while the
  // full import is three. The row used to carry its position in the shown list, and the click read
  // that position out of the full import: row 0 of a filtered list is not game 0.
  const list = [
    g({ url: 'https://site/alpha', b: { n: 'Alpha' } }),
    g({ url: 'https://site/bravo', b: { n: 'Bravo' } }),
    g({ url: 'https://site/charlie', b: { n: 'Charlie' } })
  ];
  const shown = M.filterImport(list, 'bravo', 'all', 'all');
  assert.equal(shown.length, 1, 'one row matches the search');
  assert.notStrictEqual(shown[0], list[0], 'and it is not the first game in the import');
  assert.equal(M.rowGame(list, M.rowKey(shown[0])), shown[0], 'the row resolves to the game it shows');
  assert.equal(M.rowGame(list, M.rowKey(list[0])), list[0], 'and each row still names its own game');
  assert.equal(M.rowGame(list, 'https://site/gone'), null, 'a key that is no longer in the list resolves to nothing');
  assert.equal(M.rowKey(g({})), '', 'a game with no url has no key rather than a made-up one');
});

test('the move count on an import card comes from the moves, not from the tags', () => {
  // chess.com writes a dotted date and a dotted ECOUrl, and the count used to be taken over the
  // whole PGN: a three-move game read "6 moves" on every card from that site.
  const pgn = '[Event "Live Chess"]\n[Date "2026.12.23"]\n[ECOUrl "https://www.chess.com/openings/Italian-Game-Giuoco-Piano-4.d3"]\n[TimeControl "600"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 1-0';
  assert.equal(M.moveCount(pgn), 3, 'three moves, not three moves plus the numbers inside the tags');
  assert.equal(M.moveCount('1. e4 e5 2. Nf3 *'), 2);
  assert.equal(M.moveCount(''), 0);
  assert.equal(M.moveCount(null), 0);
  assert.equal(M.moveCount('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *'), 5);
});
