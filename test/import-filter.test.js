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
