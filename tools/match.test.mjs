import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const MatchCore = createRequire(import.meta.url)('../match-core.js');

test('validateMatchSpec detects duplicates and enforces mode minimums', () => {
  assert.equal(MatchCore.validateMatchSpec({ mode: 'secret', rosterText: 'A\nB' }).code, 'ERR_MIN_THREE_SECRET');
  assert.equal(MatchCore.validateMatchSpec({ mode: 'secret', rosterText: 'Alex\nalex\nBob' }).code, 'ERR_DUPLICATE_NAMES');
  assert.equal(MatchCore.validateMatchSpec({ mode: 'pairs', rosterText: 'A\nB' }).ok, true);
  assert.equal(MatchCore.validateMatchSpec({ mode: 'bipartite', listAText: 'A1', listBText: 'B1\nB2' }).code, 'ERR_MIN_TWO_EACH');
});

test('solveSecretDerangement guarantees 1-to-1 bijection with zero self-draws and honors exclusions', () => {
  const next = MatchCore.createCryptoPrng();
  const v = MatchCore.validateMatchSpec({
    mode: 'secret',
    rosterText: 'A\nB\nC\nD\nE\nF',
    exclusionText: 'A, B\nC, D\nE, F'
  });
  assert.equal(v.ok, true);

  for (let round = 0; round < 60; round++) {
    const res = MatchCore.generateMatches(v.spec, next);
    assert.equal(res.ok, true);
    assert.equal(res.assignments.length, 6);
    const receivers = new Set();
    for (const { giver, receiver } of res.assignments) {
      assert.notEqual(giver.id, receiver.id, 'Never draw self');
      assert.equal(v.spec.forbiddenSet.has(`${giver.id}->${receiver.id}`), false, 'Must respect exclusions');
      receivers.add(receiver.id);
    }
    assert.equal(receivers.size, 6, 'Every participant receives exactly once');
  }

  // Impossible exclusion: 3 people where A excludes B -> B can only give to C, A can only give to C (collision!)
  const imp = MatchCore.validateMatchSpec({
    mode: 'secret',
    rosterText: 'A\nB\nC',
    exclusionText: 'A, B'
  });
  assert.equal(imp.ok, true);
  assert.equal(MatchCore.generateMatches(imp.spec, next).code, 'ERR_IMPOSSIBLE_CONSTRAINTS');
});

test('solveMutualPairs handles even, odd trio, and odd bye modes cleanly', () => {
  const next = MatchCore.createCryptoPrng();
  const vTrio = MatchCore.validateMatchSpec({
    mode: 'pairs',
    rosterText: 'P1\nP2\nP3\nP4\nP5',
    oddTrio: true
  });
  const resTrio = MatchCore.generateMatches(vTrio.spec, next);
  assert.equal(resTrio.groups.length, 2);
  assert.deepEqual(resTrio.groups.map(g => g.length).sort(), [2, 3]);
  assert.equal(resTrio.byePerson, null);

  const vBye = MatchCore.validateMatchSpec({
    mode: 'pairs',
    rosterText: 'P1\nP2\nP3\nP4\nP5',
    oddTrio: false
  });
  const resBye = MatchCore.generateMatches(vBye.spec, next);
  assert.equal(resBye.groups.length, 2);
  assert.ok(resBye.byePerson !== null);
});

test('solveBipartiteMatch pairs min(|A|, |B|) uniformly and reports unmatched remainder', () => {
  const next = MatchCore.createCryptoPrng();
  const v = MatchCore.validateMatchSpec({
    mode: 'bipartite',
    listAText: 'Mentor1\nMentor2\nMentor3',
    listBText: 'Student1\nStudent2'
  });
  const res = MatchCore.generateMatches(v.spec, next);
  assert.equal(res.pairs.length, 2);
  assert.equal(res.unmatchedA.length, 1);
  assert.equal(res.unmatchedB.length, 0);
});

test('formatPublicCsv includes UTF-8 BOM and spreadsheet formula guard (R190)', () => {
  const next = MatchCore.createCryptoPrng();
  const v = MatchCore.validateMatchSpec({
    mode: 'pairs',
    rosterText: '=HACK()\nSafeUser'
  });
  const res = MatchCore.generateMatches(v.spec, next);
  const csv = MatchCore.formatPublicCsv('pairs', res);
  assert.ok(csv.startsWith('\uFEFFNo,Side A,Side B,Note\r\n'));
  assert.ok(csv.includes("'=HACK()"));
});

test('Kuhn bipartite augmenting-path & 2-opt swap solve 3x10 high-density department exclusions 100% of the time (MATCH-01/03)', () => {
  const next = MatchCore.createCryptoPrng();
  const deptA = Array.from({ length: 10 }, (_, i) => `A${i}`);
  const deptB = Array.from({ length: 10 }, (_, i) => `B${i}`);
  const deptC = Array.from({ length: 10 }, (_, i) => `C${i}`);
  const rosterText = [...deptA, ...deptB, ...deptC].join('\n');
  const exclusionText = [deptA.join(', '), deptB.join(', '), deptC.join(', ') + ', GhostTypo'].join('\n');

  const vSecret = MatchCore.validateMatchSpec({ mode: 'secret', rosterText, exclusionText });
  assert.equal(vSecret.ok, true);
  assert.deepEqual(vSecret.spec.unknownNames, ['GhostTypo']);

  for (let round = 0; round < 120; round++) {
    const res = MatchCore.generateMatches(vSecret.spec, next);
    assert.equal(res.ok, true, `Round ${round} must find valid 3x10 derangement via Kuhn matching`);
    assert.equal(res.assignments.length, 30);
    const seenRec = new Set();
    for (const { giver, receiver } of res.assignments) {
      assert.notEqual(giver.name[0], receiver.name[0], 'No intra-department gift match');
      seenRec.add(receiver.id);
    }
    assert.equal(seenRec.size, 30);
  }

  const vPairs = MatchCore.validateMatchSpec({ mode: 'pairs', rosterText, exclusionText });
  for (let round = 0; round < 80; round++) {
    const res = MatchCore.generateMatches(vPairs.spec, next);
    assert.equal(res.ok, true);
    assert.equal(res.unresolvedConflicts, 0, `Round ${round} 2-opt swap must resolve 3x10 mutual pair conflicts`);
  }
});
