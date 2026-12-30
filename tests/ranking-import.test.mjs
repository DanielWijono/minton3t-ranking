import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName, parsePlayerName, parseLeaderboardRows, parseMvpRows, toImportPayload, resolveImportChoices } from '../lib/rankingImport.ts';

const input = (name, rank = 1) => ({ NAME: name, RANK: rank, RATING: 900, DIVISION: 'Emerald Dove' });
const matched = (index, id, name = 'Canonical Player') => ({ row_index: index, status: 'matched', player_id: id, player_name: name, candidates: [] });
const unresolved = (index, status) => ({ row_index: index, status, player_id: null, player_name: null, candidates: [] });

test('split first/last name, preserve slash inside parentheses', () => {
  assert.deepEqual(parsePlayerName('Gerald (rovo/ayo) / GERALD CHRISTIANTO'), {
    rawName: 'Gerald (rovo/ayo) / GERALD CHRISTIANTO', username: 'Gerald (rovo/ayo)',
    fullName: 'GERALD CHRISTIANTO', alternateName: 'Gerald (rovo/ayo)', initials: 'GE',
  });
  assert.equal(parsePlayerName('Juan (rovo/robot)').fullName, 'Juan (rovo/robot)');
  assert.equal(parsePlayerName('Lili (rovo) / Lala Theno / ANDRI DARIUS CHANDRA').fullName, 'ANDRI DARIUS CHANDRA');
  assert.equal(normalizeName(' William_Nathan  '), 'william nathan');
});

test('reject empty or invalid ranking rows before preparing a mutation', () => {
  assert.throws(() => parseLeaderboardRows([input('')]), /Row 1/);
  assert.throws(() => parseLeaderboardRows([{...input('A'), RATING: ''}]), /Rating is missing/);
  assert.throws(() => parseLeaderboardRows([{...input('A'), RANK: '0'}]), /Rank is invalid/);
  assert.throws(() => parseMvpRows([{NAME:'A', NO:1, 'RATING GAIN':0, EVENT:-1, DIVISION:'Emerald Dove'}]), /Events is invalid/);
});

test('MVP rows keep zero rating gain and event count', () => {
  const rows = parseMvpRows([{ NAME:'A (rovo) / Player A', NO:1, 'RATING GAIN':0, EVENT:0, DIVISION:'Emerald Dove' }]);
  const p = toImportPayload(rows)[0];
  assert.equal(p.raw_name, 'A (rovo) / Player A');
  assert.equal(p.full_name, 'Player A');
  assert.equal(p.rating, 0);
  assert.equal(p.events_count, 0);
});

test('confirmed aliases are redirected and duplicate canonical players block import', () => {
  const rows = toImportPayload(parseLeaderboardRows([input('William Tan',1),input('William Tan (rovo)',2)]));
  const result = resolveImportChoices(rows, [matched(0,'main'),matched(1,'main')], {});
  assert.equal(result.ready, false);
  assert.deepEqual([...result.duplicated].sort(), [0,1]);
  assert.equal(result.payload[1].selected_player_id, 'main');
});

test('ambiguous identities require a manual existing player; new identities require consent', () => {
  const rows = toImportPayload(parseLeaderboardRows([input('Kevin',1),input('New Player',2)]));
  const results = [unresolved(0,'ambiguous'),unresolved(1,'new')];
  assert.equal(resolveImportChoices(rows, results, {}).ready, false);
  assert.equal(resolveImportChoices(rows, results, {0:{createNew:true},1:{createNew:true}}).ready, false);
  const approved = resolveImportChoices(rows,results,{0:{playerId:'uuid',playerName:'Kevin N'},1:{createNew:true}});
  assert.equal(approved.ready, true);
  assert.equal(approved.payload[0].selected_player_id, 'uuid');
  assert.equal(approved.payload[1].create_new, true);
});

test('pending review cannot be implicitly created; explicit existing selection can resolve it', () => {
  const rows=toImportPayload(parseLeaderboardRows([input('Will (AW)')]));
  const results=[unresolved(0,'review')];
  assert.equal(resolveImportChoices(rows,results,{0:{createNew:true}}).ready,false);
  assert.equal(resolveImportChoices(rows,results,{0:{playerId:'chosen',playerName:'William Nathan'}}).ready,true);
});

test('duplicate new normalized names are not permitted', () => {
  const rows=toImportPayload(parseLeaderboardRows([input('New Person',1),input('new_person',2)]));
  const review=resolveImportChoices(rows,[unresolved(0,'new'),unresolved(1,'new')],{0:{createNew:true},1:{createNew:true}});
  assert.equal(review.ready,false);
  assert.equal(review.duplicated.size,2);
});
