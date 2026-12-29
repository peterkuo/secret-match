// State-machine & derangement / bijection conservation invariants for secret-match (Silent-on-Pass)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const MatchCore = createRequire(import.meta.url)('../match-core.js');

function main() {
  const next = MatchCore.createCryptoPrng();

  // 60-round derangement bijection invariant walk across N = 3..40
  for (let r = 0; r < 60; r++) {
    const n = 3 + MatchCore.randomBelowInt(38, next);
    const names = Array.from({ length: n }, (_, i) => `Person_${i}`);
    const v = MatchCore.validateMatchSpec({
      mode: 'secret',
      rosterText: names.join('\n'),
      exclusionText: n >= 6 ? 'Person_0, Person_1\nPerson_2, Person_3' : ''
    });
    assert.equal(v.ok, true);
    const res = MatchCore.generateMatches(v.spec, next);
    assert.equal(res.ok, true);
    assert.equal(res.assignments.length, n);

    const givers = new Set();
    const receivers = new Set();
    for (const row of res.assignments) {
      assert.notEqual(row.giver.id, row.receiver.id);
      givers.add(row.giver.id);
      receivers.add(row.receiver.id);
    }
    assert.equal(givers.size, n);
    assert.equal(receivers.size, n);
  }

  console.log('PASS state-test: 60 secret derangement bijection & self-free invariants green');
}

main();
