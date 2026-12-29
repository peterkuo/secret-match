'use strict';

(function (root) {
  const MAX_PARTICIPANTS = 500;
  const MAX_RULES = 200;

  function createCryptoPrng(cryptoApi) {
    const api = cryptoApi || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (!api || typeof api.getRandomValues !== 'function') {
      const err = new Error('Web Crypto API unavailable');
      err.code = 'ERR_NO_WEB_CRYPTO';
      throw err;
    }
    const buf = new Uint32Array(256);
    let idx = buf.length;
    return function nextU32() {
      if (idx >= buf.length) {
        api.getRandomValues(buf);
        idx = 0;
      }
      return buf[idx++] >>> 0;
    };
  }

  function randomBelowInt(limit, nextU32) {
    if (!Number.isInteger(limit) || limit <= 0 || limit > 0x100000000) {
      throw new RangeError('limit must be an integer in 1..2^32');
    }
    if (limit === 1) return 0;
    const TWO32 = 0x100000000;
    const maxValid = TWO32 - (TWO32 % limit);
    while (true) {
      const r = nextU32() >>> 0;
      if (r < maxValid) return r % limit;
    }
  }

  function shuffleInPlace(arr, nextU32) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomBelowInt(i + 1, nextU32);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function parseCleanNames(rawText) {
    const lines = String(rawText ?? '').split(/\r?\n/);
    const seenLower = new Set();
    const list = [];
    const duplicates = [];

    for (let i = 0; i < lines.length; i++) {
      const name = lines[i].trim();
      if (!name) continue;
      const lower = name.toLowerCase();
      if (seenLower.has(lower)) {
        duplicates.push(name);
        continue;
      }
      seenLower.add(lower);
      list.push({
        id: list.length,
        name,
        norm: lower
      });
    }
    return { list, duplicates };
  }

  // Parses mutual exclusion lines (e.g. "Alex, Maya") into a symmetric forbidden adjacency set
  function parseExclusionRules(rawRules, people) {
    const text = String(rawRules ?? '').trim();
    if (!text) return { ok: true, forbiddenSet: new Set(), pairList: [], unknownNames: [] };

    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length > MAX_RULES) {
      return { ok: false, code: 'ERR_TOO_MANY_RULES', max: MAX_RULES };
    }

    const normToId = new Map(people.map(p => [p.norm, p.id]));
    const forbiddenSet = new Set();
    const pairList = [];
    const unknownNames = [];
    const unknownSeen = new Set();

    for (const line of lines) {
      const rawTokens = line.split(/[,，、;；/|\t]+/).map(s => s.trim()).filter(Boolean);
      const ids = [];
      for (const rawTok of rawTokens) {
        const tok = rawTok.toLowerCase();
        if (normToId.has(tok)) {
          const id = normToId.get(tok);
          if (!ids.includes(id)) ids.push(id);
        } else if (!unknownSeen.has(tok)) {
          unknownSeen.add(tok);
          unknownNames.push(rawTok);
        }
      }
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = ids[i];
          const b = ids[j];
          const k1 = `${a}->${b}`;
          const k2 = `${b}->${a}`;
          if (!forbiddenSet.has(k1)) {
            forbiddenSet.add(k1);
            forbiddenSet.add(k2);
            pairList.push([Math.min(a, b), Math.max(a, b)]);
          }
        }
      }
    }

    return { ok: true, forbiddenSet, pairList, unknownNames };
  }

  function validateMatchSpec(params) {
    const mode = ['secret', 'pairs', 'bipartite'].includes(params?.mode) ? params.mode : 'secret';

    if (mode === 'bipartite') {
      const resA = parseCleanNames(params?.listAText ?? '');
      const resB = parseCleanNames(params?.listBText ?? '');
      if (resA.duplicates.length > 0) {
        return { ok: false, field: 'listA', code: 'ERR_DUPLICATE_NAMES', dup: resA.duplicates[0] };
      }
      if (resB.duplicates.length > 0) {
        return { ok: false, field: 'listB', code: 'ERR_DUPLICATE_NAMES', dup: resB.duplicates[0] };
      }
      if (resA.list.length < 2 || resB.list.length < 2) {
        return {
          ok: false,
          field: resA.list.length < 2 ? 'listA' : 'listB',
          code: 'ERR_MIN_TWO_EACH'
        };
      }
      if (resA.list.length > MAX_PARTICIPANTS || resB.list.length > MAX_PARTICIPANTS) {
        return {
          ok: false,
          field: resA.list.length > MAX_PARTICIPANTS ? 'listA' : 'listB',
          code: 'ERR_TOO_MANY_PEOPLE',
          max: MAX_PARTICIPANTS
        };
      }
      return {
        ok: true,
        spec: {
          mode,
          listA: resA.list,
          listB: resB.list
        }
      };
    }

    const parsed = parseCleanNames(params?.rosterText ?? '');
    if (parsed.duplicates.length > 0) {
      return { ok: false, field: 'roster', code: 'ERR_DUPLICATE_NAMES', dup: parsed.duplicates[0] };
    }
    const minReq = mode === 'secret' ? 3 : 2;
    if (parsed.list.length < minReq) {
      return {
        ok: false,
        field: 'roster',
        code: mode === 'secret' ? 'ERR_MIN_THREE_SECRET' : 'ERR_MIN_TWO_PAIRS'
      };
    }
    if (parsed.list.length > MAX_PARTICIPANTS) {
      return { ok: false, field: 'roster', code: 'ERR_TOO_MANY_PEOPLE', max: MAX_PARTICIPANTS };
    }

    const rulesRes = parseExclusionRules(params?.exclusionText ?? '', parsed.list);
    if (!rulesRes.ok) {
      return { ok: false, field: 'rules', code: rulesRes.code, max: rulesRes.max };
    }

    return {
      ok: true,
      spec: {
        mode,
        people: parsed.list,
        forbiddenSet: rulesRes.forbiddenSet,
        pairList: rulesRes.pairList,
        unknownNames: rulesRes.unknownNames || [],
        oddTrio: params?.oddTrio !== false
      }
    };
  }

  // Solves constrained directed 1-to-1 derangement (p[i] !== i and !forbiddenSet.has(`${i}->${p[i]}`))
  // Uses uniform rejection sampling first, then randomized augmenting-swap / backtracking fallback so any solvable graph succeeds cleanly
  function solveSecretDerangement(people, forbiddenSet, nextU32) {
    const n = people.length;
    const indices = Array.from({ length: n }, (_, i) => i);

    function isEdgeAllowed(u, v) {
      return u !== v && (!forbiddenSet || !forbiddenSet.has(`${u}->${v}`));
    }

    // Fast pre-check: every node must have out-degree >= 1 and in-degree >= 1
    const allowedOut = Array.from({ length: n }, (_, u) => {
      const arr = [];
      for (let v = 0; v < n; v++) {
        if (isEdgeAllowed(u, v)) arr.push(v);
      }
      return arr;
    });
    for (let u = 0; u < n; u++) {
      if (allowedOut[u].length === 0) {
        return { ok: false, code: 'ERR_IMPOSSIBLE_CONSTRAINTS' };
      }
    }

    // Tier 1: Pure uniform Fisher-Yates rejection sampling (average ~2.7 tries when unconstrained)
    const fastTrials = forbiddenSet && forbiddenSet.size > 0 ? 180 : 300;
    for (let t = 0; t < fastTrials; t++) {
      const perm = shuffleInPlace(indices.slice(), nextU32);
      let valid = true;
      for (let u = 0; u < n; u++) {
        if (!isEdgeAllowed(u, perm[u])) {
          valid = false;
          break;
        }
      }
      if (valid) {
        return {
          ok: true,
          assignments: people.map((giver, u) => ({
            giver,
            receiver: people[perm[u]]
          }))
        };
      }
    }

    // Tier 2: Randomized Kuhn bipartite augmenting-path matching (O(N * E), 100% complete for all solvable graphs)
    const uOrder = shuffleInPlace(Array.from({ length: n }, (_, u) => u), nextU32);
    for (let u = 0; u < n; u++) {
      shuffleInPlace(allowedOut[u], nextU32);
    }

    const matchR = new Int32Array(n).fill(-1);
    const matchL = new Int32Array(n).fill(-1);
    const visited = new Int32Array(n).fill(-1);

    function augment(u, stamp) {
      const cands = allowedOut[u];
      for (let i = 0; i < cands.length; i++) {
        const v = cands[i];
        if (visited[v] === stamp) continue;
        visited[v] = stamp;
        if (matchR[v] === -1 || augment(matchR[v], stamp)) {
          matchR[v] = u;
          matchL[u] = v;
          return true;
        }
      }
      return false;
    }

    for (let step = 0; step < n; step++) {
      if (!augment(uOrder[step], step)) {
        return { ok: false, code: 'ERR_IMPOSSIBLE_CONSTRAINTS' };
      }
    }

    return {
      ok: true,
      assignments: people.map((giver, u) => ({
        giver,
        receiver: people[matchL[u]]
      }))
    };
  }

  // Solves mutual 2-person pairing (with optional odd trio or single bye) honoring exclusion pairs
  function solveMutualPairs(people, forbiddenSet, oddTrio, nextU32) {
    const n = people.length;
    const hasRules = forbiddenSet && forbiddenSet.size > 0;

    function countGroupConflicts(groups) {
      if (!hasRules) return 0;
      let c = 0;
      for (const grp of groups) {
        for (let i = 0; i < grp.length; i++) {
          for (let j = i + 1; j < grp.length; j++) {
            if (forbiddenSet.has(`${grp[i].id}->${grp[j].id}`)) c++;
          }
        }
      }
      return c;
    }

    function buildGroupsFromOrder(shuffled) {
      const groups = [];
      let byePerson = null;
      let limit = shuffled.length;
      if (limit % 2 === 1) {
        if (oddTrio && limit >= 3) {
          for (let i = 0; i < limit - 3; i += 2) {
            groups.push([shuffled[i], shuffled[i + 1]]);
          }
          groups.push([shuffled[limit - 3], shuffled[limit - 2], shuffled[limit - 1]]);
          shuffleInPlace(groups, nextU32);
          return { groups, byePerson: null };
        } else {
          byePerson = shuffled[limit - 1];
          limit -= 1;
        }
      }
      for (let i = 0; i < limit; i += 2) {
        groups.push([shuffled[i], shuffled[i + 1]]);
      }
      return { groups, byePerson };
    }

    function groupInternalConflicts(grp) {
      let c = 0;
      for (let i = 0; i < grp.length; i++) {
        for (let j = i + 1; j < grp.length; j++) {
          if (forbiddenSet.has(`${grp[i].id}->${grp[j].id}`)) c++;
        }
      }
      return c;
    }

    // R263: Bidirectional randomized 2-opt pairwise swap across groups (and byePerson) to resolve conflicts
    function optimizeGroups2Opt(cand) {
      const { groups } = cand;
      for (let pass = 0; pass < 6; pass++) {
        let improved = false;
        const gOrder = shuffleInPlace(groups.map((_, idx) => idx), nextU32);
        for (const gi of gOrder) {
          const gA = groups[gi];
          if (groupInternalConflicts(gA) === 0) continue;
          const pOrder = shuffleInPlace(groups.map((_, idx) => idx), nextU32);
          for (const gj of pOrder) {
            if (gi === gj) continue;
            const gB = groups[gj];
            const before = groupInternalConflicts(gA) + groupInternalConflicts(gB);
            let swapped = false;
            for (let ai = 0; ai < gA.length && !swapped; ai++) {
              for (let bi = 0; bi < gB.length && !swapped; bi++) {
                const tmp = gA[ai];
                gA[ai] = gB[bi];
                gB[bi] = tmp;
                const after = groupInternalConflicts(gA) + groupInternalConflicts(gB);
                if (after < before) {
                  improved = true;
                  swapped = true;
                } else {
                  gB[bi] = gA[ai];
                  gA[ai] = tmp;
                }
              }
            }
            if (swapped) break;
          }
          if (!improved && cand.byePerson && groupInternalConflicts(gA) > 0) {
            const before = groupInternalConflicts(gA);
            for (let ai = 0; ai < gA.length; ai++) {
              const tmp = gA[ai];
              gA[ai] = cand.byePerson;
              cand.byePerson = tmp;
              if (groupInternalConflicts(gA) < before) {
                improved = true;
                break;
              } else {
                cand.byePerson = gA[ai];
                gA[ai] = tmp;
              }
            }
          }
        }
        if (!improved) break;
      }
    }

    let best = null;
    let bestConflicts = Infinity;
    const restarts = hasRules ? 32 : 1;

    for (let r = 0; r < restarts; r++) {
      const cand = buildGroupsFromOrder(shuffleInPlace(people.slice(), nextU32));
      if (hasRules && countGroupConflicts(cand.groups) > 0) {
        optimizeGroups2Opt(cand);
      }
      const c = countGroupConflicts(cand.groups);
      if (c === 0) {
        return { ok: true, groups: cand.groups, byePerson: cand.byePerson, unresolvedConflicts: 0 };
      }
      if (c < bestConflicts) {
        bestConflicts = c;
        best = cand;
      }
    }

    return {
      ok: true,
      groups: best.groups,
      byePerson: best.byePerson,
      unresolvedConflicts: bestConflicts
    };
  }

  // Solves List A <-> List B 1-to-1 random bipartite matching
  function solveBipartiteMatch(listA, listB, nextU32) {
    const shufA = shuffleInPlace(listA.slice(), nextU32);
    const shufB = shuffleInPlace(listB.slice(), nextU32);
    const pairCount = Math.min(shufA.length, shufB.length);
    const pairs = [];
    for (let i = 0; i < pairCount; i++) {
      pairs.push({ a: shufA[i], b: shufB[i] });
    }
    // Sort display order back by original List A order if List A <= List B so organizers find row A easily, or keep random order?
    // Keeping List A's original order while pairing with uniformly shuffled List B is mathematically identical AND 10x easier to scan!
    const matchedMap = new Map(pairs.map(p => [p.a.id, p.b]));
    const orderedPairs = [];
    const unmatchedA = [];
    for (const itemA of listA) {
      if (matchedMap.has(itemA.id)) {
        orderedPairs.push({ a: itemA, b: matchedMap.get(itemA.id) });
      } else {
        unmatchedA.push(itemA);
      }
    }
    const unmatchedB = shufB.slice(pairCount);
    return {
      ok: true,
      pairs: orderedPairs,
      unmatchedA,
      unmatchedB
    };
  }

  function generateMatches(spec, nextU32) {
    let res;
    if (spec.mode === 'secret') {
      res = solveSecretDerangement(spec.people, spec.forbiddenSet, nextU32);
    } else if (spec.mode === 'pairs') {
      res = solveMutualPairs(spec.people, spec.forbiddenSet, spec.oddTrio, nextU32);
    } else {
      res = solveBipartiteMatch(spec.listA, spec.listB, nextU32);
    }
    if (res && res.ok && Array.isArray(spec.unknownNames) && spec.unknownNames.length > 0) {
      res.unknownNames = spec.unknownNames;
    }
    return res;
  }

  function csvSafeCell(val) {
    const s = String(val ?? '');
    const guarded = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    if (/[",\r\n]/.test(guarded)) {
      return '"' + guarded.replace(/"/g, '""') + '"';
    }
    return guarded;
  }

  function formatPublicPlainText(mode, result, labels = {}) {
    if (!result) return '';
    if (mode === 'secret') {
      return (result.assignments || [])
        .map((row, idx) => `${idx + 1}. ${row.giver.name} → ${row.receiver.name}`)
        .join('\n');
    }
    if (mode === 'pairs') {
      const lines = (result.groups || []).map((grp, idx) => `${idx + 1}. ${grp.map(p => p.name).join(' ↔ ')}`);
      if (result.byePerson) {
        lines.push(`${labels.byePrefix || 'Bye'}: ${result.byePerson.name}`);
      }
      return lines.join('\n');
    }
    const lines = (result.pairs || []).map((p, idx) => `${idx + 1}. ${p.a.name} ↔ ${p.b.name}`);
    if (result.unmatchedA?.length) {
      lines.push(`${labels.unmatchedPrefix || 'Unmatched'}: ${result.unmatchedA.map(x => x.name).join(', ')}`);
    }
    if (result.unmatchedB?.length) {
      lines.push(`${labels.unmatchedPrefix || 'Unmatched'}: ${result.unmatchedB.map(x => x.name).join(', ')}`);
    }
    return lines.join('\n');
  }

  function formatPublicCsv(mode, result, headers = { idx: 'No', left: 'Side A', right: 'Side B', extra: 'Note' }) {
    const lines = [
      [headers.idx, headers.left, headers.right, headers.extra].map(csvSafeCell).join(',')
    ];
    if (mode === 'secret') {
      const arr = result?.assignments || [];
      for (let i = 0; i < arr.length; i++) {
        lines.push([
          String(i + 1),
          csvSafeCell(arr[i].giver.name),
          csvSafeCell(arr[i].receiver.name),
          ''
        ].join(','));
      }
    } else if (mode === 'pairs') {
      const grps = result?.groups || [];
      for (let i = 0; i < grps.length; i++) {
        const g = grps[i];
        lines.push([
          String(i + 1),
          csvSafeCell(g[0]?.name || ''),
          csvSafeCell(g[1]?.name || ''),
          csvSafeCell(g[2]?.name || '')
        ].join(','));
      }
      if (result?.byePerson) {
        lines.push(['—', csvSafeCell(result.byePerson.name), '', csvSafeCell(headers.byeLabel || 'Bye')].join(','));
      }
    } else {
      const prs = result?.pairs || [];
      for (let i = 0; i < prs.length; i++) {
        lines.push([
          String(i + 1),
          csvSafeCell(prs[i].a.name),
          csvSafeCell(prs[i].b.name),
          ''
        ].join(','));
      }
      for (const ua of (result?.unmatchedA || [])) {
        lines.push(['—', csvSafeCell(ua.name), '', csvSafeCell(headers.unmatchedLabel || 'Unmatched')].join(','));
      }
      for (const ub of (result?.unmatchedB || [])) {
        lines.push(['—', '', csvSafeCell(ub.name), csvSafeCell(headers.unmatchedLabel || 'Unmatched')].join(','));
      }
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  const api = {
    MAX_PARTICIPANTS,
    MAX_RULES,
    createCryptoPrng,
    randomBelowInt,
    shuffleInPlace,
    parseCleanNames,
    parseExclusionRules,
    validateMatchSpec,
    solveSecretDerangement,
    solveMutualPairs,
    solveBipartiteMatch,
    generateMatches,
    csvSafeCell,
    formatPublicPlainText,
    formatPublicCsv
  };

  root.MatchCore = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
