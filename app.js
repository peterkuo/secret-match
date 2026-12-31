'use strict';

(() => {
  const el = id => document.getElementById(id);
  const langStorageKey = 'secret-match.language';
  const prefsStorageKey = 'secret-match.prefs';

  const languageSelect = el('language');
  const helpDialog = el('helpDialog');
  const revealDialog = el('revealDialog');
  const toast = el('toast');

  const matchSummary = el('matchSummary');
  const undoRematchBtn = el('undoRematchBtn');
  const privacyShieldBadge = el('privacyShieldBadge');
  const conflictNotice = el('conflictNotice');
  const matchBoard = el('matchBoard');
  const manualCopyBox = el('manualCopyBox');
  const manualCopyArea = el('manualCopyArea');
  const validationMsg = el('validationMsg');

  const primaryActionsRow = el('primaryActionsRow');
  const rematchBtn = el('rematchBtn');
  const publicExportRow = el('publicExportRow');
  const copyMatchesBtn = el('copyMatchesBtn');
  const exportCsvBtn = el('exportCsvBtn');

  const settingsPanel = el('settingsPanel');
  const matchModeGroup = el('matchModeGroup');
  const modeBtns = [el('modeSecretBtn'), el('modePairsBtn'), el('modeBipartiteBtn')];
  const secretOptionsRow = el('secretOptionsRow');
  const secretShieldToggle = el('secretShieldToggle');
  const pairsOptionsRow = el('pairsOptionsRow');
  const oddTrioToggle = el('oddTrioToggle');

  const singleRosterPane = el('singleRosterPane');
  const rosterInput = el('rosterInput');
  const rosterCountBadge = el('rosterCountBadge');
  const loadSampleBtn = el('loadSampleBtn');
  const clearRosterBtn = el('clearRosterBtn');
  const undoRosterBtn = el('undoRosterBtn');
  const exclusionInput = el('exclusionInput');

  const bipartitePane = el('bipartitePane');
  const listAInput = el('listAInput');
  const listBInput = el('listBInput');
  const listACountBadge = el('listACountBadge');
  const listBCountBadge = el('listBCountBadge');
  const loadDualSampleBtn = el('loadDualSampleBtn');
  const clearDualBtn = el('clearDualBtn');
  const undoDualBtn = el('undoDualBtn');

  // Reveal dialog controls
  const revealTitle = el('revealTitle');
  const revealPrompt = el('revealPrompt');
  const revealGateStep = el('revealGateStep');
  const confirmRevealBtn = el('confirmRevealBtn');
  const cancelRevealBtn = el('cancelRevealBtn');
  const revealTargetStep = el('revealTargetStep');
  const revealedTargetName = el('revealedTargetName');
  const doneRevealBtn = el('doneRevealBtn');

  let toastTimer = 0;
  function showToast(message, durationMs = 1800) {
    if (!toast) return;
    clearTimeout(toastTimer);
    toast.textContent = String(message ?? '');
    if (typeof toast.showPopover === 'function') {
      try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
      try { toast.showPopover(); } catch {}
    }
    toast.classList.add('show');
    toastTimer = setTimeout(() => {
      toast.classList.remove('show');
      if (typeof toast.hidePopover === 'function') {
        try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
      }
    }, durationMs);
  }

  let choice = '';
  try { choice = matchLanguage(new URLSearchParams(location.search).get('lang')) || ''; } catch {}
  if (!choice) {
    try { choice = matchLanguage(localStorage.getItem(langStorageKey)) || ''; } catch {}
  }

  function currentLang() {
    return choice || detectLanguage(navigator.languages, navigator.language);
  }

  function T() {
    return messages[currentLang()] || messages.en;
  }

  function fmt(template, vars = {}) {
    return String(template || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`));
  }

  el('version').textContent = typeof RELEASE === 'string' ? RELEASE : 'v001';
  languageSelect.add(new Option('', 'auto'));
  for (const [code, text] of Object.entries(messages)) {
    languageSelect.add(new Option(text.name, code));
  }

  let sharedCryptoNext = null;
  function getCryptoNext() {
    if (!sharedCryptoNext) sharedCryptoNext = MatchCore.createCryptoPrng(globalThis.crypto);
    return sharedCryptoNext;
  }

  let currentMode = 'secret'; // 'secret' | 'pairs' | 'bipartite'
  let isUsingSingleSample = true;
  let isUsingDualSample = true;
  let currentResult = null;
  let viewedGiverIds = new Set();
  let activeRevealEntry = null;
  let singleBackup = null;
  let dualBackup = null;
  let rematchBackup = null;
  let lastTriggerGiverId = null;
  let isValidState = true;
  let hasUserInteracted = false;

  globalThis.webAppCanReload = () => !hasUserInteracted && isUsingSingleSample && isUsingDualSample && viewedGiverIds.size === 0;

  function setModeUI(mode) {
    currentMode = ['secret', 'pairs', 'bipartite'].includes(mode) ? mode : 'secret';
    for (const btn of modeBtns) {
      btn.setAttribute('aria-checked', btn.dataset.mode === currentMode ? 'true' : 'false');
    }
    secretOptionsRow.hidden = currentMode !== 'secret';
    pairsOptionsRow.hidden = currentMode !== 'pairs';
    singleRosterPane.hidden = currentMode === 'bipartite';
    bipartitePane.hidden = currentMode !== 'bipartite';
  }

  function loadSafePrefs() {
    try {
      const raw = localStorage.getItem(prefsStorageKey);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && typeof p === 'object') {
          if (['secret', 'pairs', 'bipartite'].includes(p.mode)) setModeUI(p.mode);
          if (typeof p.secretShield === 'boolean') secretShieldToggle.checked = p.secretShield;
          if (typeof p.oddTrio === 'boolean') oddTrioToggle.checked = p.oddTrio;
        }
      }
    } catch {}
    const t = T();
    rosterInput.value = t.sampleSingle;
    listAInput.value = t.sampleListA;
    listBInput.value = t.sampleListB;
    isUsingSingleSample = true;
    isUsingDualSample = true;
  }

  function saveSafePrefs() {
    try {
      localStorage.setItem(prefsStorageKey, JSON.stringify({
        schemaVersion: 1,
        mode: currentMode,
        secretShield: secretShieldToggle.checked,
        oddTrio: oddTrioToggle.checked
      }));
    } catch {}
  }

  function describeValidationError(res) {
    const t = T();
    switch (res.code) {
      case 'ERR_DUPLICATE_NAMES':
        return fmt(t.errDuplicateName, { name: res.dup });
      case 'ERR_MIN_THREE_SECRET':
        return t.errMinThreeSecret;
      case 'ERR_MIN_TWO_PAIRS':
        return t.errMinTwoPairs;
      case 'ERR_MIN_TWO_EACH':
        return t.errMinTwoEach;
      case 'ERR_TOO_MANY_PEOPLE':
        return fmt(t.errTooManyPeople, { max: res.max });
      case 'ERR_TOO_MANY_RULES':
        return fmt(t.errTooManyRules, { max: res.max });
      case 'ERR_IMPOSSIBLE_CONSTRAINTS':
      default:
        return t.errImpossibleRules;
    }
  }

  function updateCountBadges() {
    const t = T();
    const single = MatchCore.parseCleanNames(rosterInput.value);
    rosterCountBadge.textContent = fmt(t.peopleBadge, { n: single.list.length });
    clearRosterBtn.disabled = !rosterInput.value.trim();

    const pA = MatchCore.parseCleanNames(listAInput.value);
    const pB = MatchCore.parseCleanNames(listBInput.value);
    listACountBadge.textContent = fmt(t.peopleBadge, { n: pA.list.length });
    listBCountBadge.textContent = fmt(t.peopleBadge, { n: pB.list.length });
    clearDualBtn.disabled = !listAInput.value.trim() && !listBInput.value.trim();
  }

  function clearInvalidAttributes() {
    rosterInput.removeAttribute('aria-invalid');
    exclusionInput.removeAttribute('aria-invalid');
    listAInput.removeAttribute('aria-invalid');
    listBInput.removeAttribute('aria-invalid');
  }

  function openRevealModal(entry) {
    const t = T();
    activeRevealEntry = entry;
    lastTriggerGiverId = entry.giver.id;
    revealTitle.textContent = entry.giver.name;
    revealPrompt.textContent = fmt(t.revealIdentityPrompt, { name: entry.giver.name });
    revealPrompt.hidden = false;
    revealedTargetName.textContent = '—';
    revealGateStep.hidden = false;
    revealTargetStep.hidden = true;
    matchBoard.hidden = true;
    primaryActionsRow.hidden = true;
    revealDialog.hidden = false;
    try { confirmRevealBtn.focus(); } catch {}
  }

  confirmRevealBtn.onclick = () => {
    if (!activeRevealEntry) return;
    hasUserInteracted = true;
    rematchBackup = null;
    viewedGiverIds.add(activeRevealEntry.giver.id);
    revealedTargetName.textContent = activeRevealEntry.receiver.name;
    revealPrompt.hidden = true;
    revealGateStep.hidden = true;
    revealTargetStep.hidden = false;
    renderBoard();
    try { doneRevealBtn.focus(); } catch {}
  };

  function closeRevealModal() {
    const wasOpen = !revealDialog.hidden;
    const focusGiverId = lastTriggerGiverId;
    activeRevealEntry = null;
    revealedTargetName.textContent = '—';
    revealPrompt.hidden = false;
    revealDialog.hidden = true;
    primaryActionsRow.hidden = false;
    matchBoard.hidden = false;
    if (wasOpen && focusGiverId !== null) {
      const targetBtn = matchBoard.querySelector(`.env-open-btn[data-giver-id="${focusGiverId}"]`);
      if (targetBtn && typeof targetBtn.focus === 'function') {
        try { targetBtn.focus(); } catch {}
      }
    }
    lastTriggerGiverId = null;
  }

  cancelRevealBtn.onclick = closeRevealModal;
  doneRevealBtn.onclick = closeRevealModal;

  function renderBoard() {
    const t = T();
    matchBoard.replaceChildren();
    matchBoard.hidden = !revealDialog.hidden;

    const isShieldedSecret = currentMode === 'secret' && secretShieldToggle.checked;
    privacyShieldBadge.hidden = !isShieldedSecret;
    publicExportRow.hidden = isShieldedSecret;
    undoRematchBtn.hidden = !(isShieldedSecret && rematchBackup && isValidState);

    if (!isValidState || !currentResult) {
      matchBoard.className = 'match-board is-empty';
      const empty = document.createElement('p');
      empty.className = 'board-empty';
      empty.textContent = '—';
      matchBoard.append(empty);
      matchSummary.textContent = '—';
      conflictNotice.hidden = true;
      copyMatchesBtn.disabled = true;
      exportCsvBtn.disabled = true;
      return;
    }

    copyMatchesBtn.disabled = false;
    exportCsvBtn.disabled = false;

    function renderRuleNotices(extraNotes = []) {
      const notes = [...extraNotes];
      if (currentResult.unknownNames && currentResult.unknownNames.length > 0) {
        notes.push(fmt(t.unknownRuleNamesNote, { names: currentResult.unknownNames.join(', ') }));
      }
      if (notes.length > 0) {
        conflictNotice.textContent = notes.join(' · ');
        conflictNotice.hidden = false;
      } else {
        conflictNotice.hidden = true;
      }
    }

    if (currentMode === 'secret') {
      const arr = currentResult.assignments || [];
      renderRuleNotices();
      if (isShieldedSecret) {
        matchBoard.className = 'match-board';
        matchSummary.textContent = fmt(t.summarySecretShield, {
          viewed: viewedGiverIds.size,
          total: arr.length
        });
        const frag = document.createDocumentFragment();
        for (let i = 0; i < arr.length; i++) {
          const entry = arr[i];
          const opened = viewedGiverIds.has(entry.giver.id);
          const card = document.createElement('article');
          card.className = 'envelope-card' + (opened ? ' is-opened' : '');

          const info = document.createElement('div');
          info.className = 'env-info';
          const nm = document.createElement('strong');
          nm.className = 'env-name';
          nm.textContent = entry.giver.name;
          const st = document.createElement('span');
          st.className = 'env-state';
          st.textContent = opened ? t.envelopeViewed : t.envelopeSealed;
          info.append(nm, st);

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'env-open-btn';
          btn.dataset.giverId = String(entry.giver.id);
          btn.textContent = opened ? t.recheckBtn : t.openEnvelopeBtn;
          btn.onclick = () => openRevealModal(entry);

          card.append(info, btn);
          frag.append(card);
        }
        matchBoard.append(frag);
      } else {
        matchBoard.className = 'match-board is-list';
        matchSummary.textContent = fmt(t.summarySecretPublic, { n: arr.length });
        const frag = document.createDocumentFragment();
        for (let i = 0; i < arr.length; i++) {
          const row = document.createElement('div');
          row.className = 'pair-row';
          const idx = document.createElement('span');
          idx.className = 'pair-idx';
          idx.dir = 'ltr';
          idx.textContent = `${i + 1}.`;
          const names = document.createElement('div');
          names.className = 'pair-names';
          const gSpan = document.createElement('span');
          gSpan.textContent = arr[i].giver.name;
          const arrow = document.createElement('span');
          arrow.className = 'pair-arrow';
          arrow.textContent = '→';
          const rSpan = document.createElement('span');
          rSpan.textContent = arr[i].receiver.name;
          names.append(gSpan, arrow, rSpan);
          row.append(idx, names);
          frag.append(row);
        }
        matchBoard.append(frag);
      }
      return;
    }

    if (currentMode === 'pairs') {
      matchBoard.className = 'match-board is-list';
      const grps = currentResult.groups || [];
      matchSummary.textContent = fmt(t.summaryPairs, { n: grps.length });
      const extra = [];
      if (currentResult.unresolvedConflicts > 0) {
        extra.push(fmt(t.unresolvedPairsNote, { n: currentResult.unresolvedConflicts }));
      }
      renderRuleNotices(extra);

      const frag = document.createDocumentFragment();
      for (let i = 0; i < grps.length; i++) {
        const g = grps[i];
        const row = document.createElement('div');
        row.className = 'pair-row';
        const idx = document.createElement('span');
        idx.className = 'pair-idx';
        idx.dir = 'ltr';
        idx.textContent = `${i + 1}.`;
        const names = document.createElement('div');
        names.className = 'pair-names';
        g.forEach((person, pIdx) => {
          if (pIdx > 0) {
            const sym = document.createElement('span');
            sym.className = 'pair-arrow';
            sym.textContent = '↔';
            names.append(sym);
          }
          const sp = document.createElement('span');
          sp.textContent = person.name;
          names.append(sp);
        });
        row.append(idx, names);
        frag.append(row);
      }

      if (currentResult.byePerson) {
        const byeRow = document.createElement('div');
        byeRow.className = 'pair-row is-extra';
        const idx = document.createElement('span');
        idx.className = 'pair-idx';
        idx.textContent = '—';
        const names = document.createElement('div');
        names.className = 'pair-names';
        names.textContent = `${t.byeLabel}: ${currentResult.byePerson.name}`;
        byeRow.append(idx, names);
        frag.append(byeRow);
      }
      matchBoard.append(frag);
      return;
    }

    // bipartite mode
    matchBoard.className = 'match-board is-list';
    conflictNotice.hidden = true;
    const prs = currentResult.pairs || [];
    matchSummary.textContent = fmt(t.summaryBipartite, { n: prs.length });

    const frag = document.createDocumentFragment();
    for (let i = 0; i < prs.length; i++) {
      const row = document.createElement('div');
      row.className = 'pair-row';
      const idx = document.createElement('span');
      idx.className = 'pair-idx';
      idx.dir = 'ltr';
      idx.textContent = `${i + 1}.`;
      const names = document.createElement('div');
      names.className = 'pair-names';
      const aSpan = document.createElement('span');
      aSpan.textContent = prs[i].a.name;
      const sym = document.createElement('span');
      sym.className = 'pair-arrow';
      sym.textContent = '↔';
      const bSpan = document.createElement('span');
      bSpan.textContent = prs[i].b.name;
      names.append(aSpan, sym, bSpan);
      row.append(idx, names);
      frag.append(row);
    }

    const leftovers = [
      ...(currentResult.unmatchedA || []).map(x => x.name),
      ...(currentResult.unmatchedB || []).map(x => x.name)
    ];
    if (leftovers.length > 0) {
      const extraRow = document.createElement('div');
      extraRow.className = 'pair-row is-extra';
      const idx = document.createElement('span');
      idx.className = 'pair-idx';
      idx.textContent = '—';
      const names = document.createElement('div');
      names.className = 'pair-names';
      names.textContent = `${t.unmatchedLabel}: ${leftovers.join(', ')}`;
      extraRow.append(idx, names);
      frag.append(extraRow);
    }
    matchBoard.append(frag);
  }

  function runMatching(recordInteraction = true) {
    closeRevealModal();
    rematchBackup = null;
    viewedGiverIds.clear();
    manualCopyBox.hidden = true;
    updateCountBadges();
    clearInvalidAttributes();

    const v = MatchCore.validateMatchSpec({
      mode: currentMode,
      rosterText: rosterInput.value,
      exclusionText: exclusionInput.value,
      oddTrio: oddTrioToggle.checked,
      listAText: listAInput.value,
      listBText: listBInput.value
    });

    if (!v.ok) {
      isValidState = false;
      currentResult = null;
      if (v.field === 'roster') rosterInput.setAttribute('aria-invalid', 'true');
      if (v.field === 'rules') exclusionInput.setAttribute('aria-invalid', 'true');
      if (v.field === 'listA') listAInput.setAttribute('aria-invalid', 'true');
      if (v.field === 'listB') listBInput.setAttribute('aria-invalid', 'true');

      validationMsg.textContent = describeValidationError(v);
      validationMsg.hidden = false;
      rematchBtn.disabled = true;
      renderBoard();
      return;
    }

    if (recordInteraction) hasUserInteracted = true;

    let res;
    try {
      res = MatchCore.generateMatches(v.spec, getCryptoNext());
    } catch (err) {
      if (err && err.code === 'ERR_NO_WEB_CRYPTO') {
        isValidState = false;
        currentResult = null;
        validationMsg.textContent = T().errNoCrypto;
        validationMsg.hidden = false;
        rematchBtn.disabled = true;
        renderBoard();
      }
      return;
    }

    if (!res.ok) {
      isValidState = false;
      currentResult = null;
      exclusionInput.setAttribute('aria-invalid', 'true');
      validationMsg.textContent = describeValidationError(res);
      validationMsg.hidden = false;
      rematchBtn.disabled = true;
      renderBoard();
      return;
    }

    isValidState = true;
    currentResult = res;
    validationMsg.hidden = true;
    validationMsg.textContent = '';
    rematchBtn.disabled = false;
    renderBoard();
  }

  // R151 / R189 / R259: Three-tier honest copy
  let activeCopySeq = 0;
  async function copyTextHonest(textToCopy, successMsg) {
    const t = T();
    const str = String(textToCopy ?? '');
    if (!str) return false;
    const mySeq = ++activeCopySeq;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(str);
        if (mySeq !== activeCopySeq) return false;
        manualCopyBox.hidden = true;
        showToast(successMsg || t.copiedToast);
        return true;
      } catch {
        if (mySeq !== activeCopySeq) return false;
      }
    }

    const prevFocus = document.activeElement;
    let execOk = false;
    try {
      const area = document.createElement('textarea');
      area.value = str;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '0';
      area.style.left = '0';
      area.style.opacity = '0';
      document.body.append(area);
      area.focus();
      area.select();
      area.setSelectionRange(0, area.value.length);
      execOk = document.execCommand('copy') === true;
      area.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus(); } catch {}
      }
    } catch {
      execOk = false;
    }

    if (mySeq !== activeCopySeq) return false;
    if (execOk) {
      manualCopyBox.hidden = true;
      showToast(successMsg || t.copiedToast);
      return true;
    }

    manualCopyArea.value = str;
    manualCopyBox.hidden = false;
    try {
      manualCopyArea.focus();
      manualCopyArea.select();
    } catch {}
    showToast(t.copyFailedToast, 2600);
    return false;
  }

  function translate() {
    const code = currentLang();
    const t = messages[code] || messages.en;
    document.documentElement.lang = code;
    document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
    document.title = t.appName;

    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) appleTitle.setAttribute('content', t.shortName || t.appName);

    const manifestLink = el('manifestLink');
    if (manifestLink && location.protocol !== 'file:') {
      manifestLink.setAttribute('href', code === 'en' ? './manifest.webmanifest' : `./manifest-${code}.webmanifest`);
    }

    languageSelect.options[0].textContent = t.auto;
    languageSelect.value = choice || 'auto';

    el('language').setAttribute('aria-label', t.language);
    el('help').setAttribute('aria-label', t.help);
    el('close').setAttribute('aria-label', t.close);
    el('share').setAttribute('aria-label', t.share);
    if (settingsPanel && t.settingsAria) settingsPanel.setAttribute('aria-label', t.settingsAria);
    if (matchModeGroup && t.modeGroupAria) matchModeGroup.setAttribute('aria-label', t.modeGroupAria);
    exclusionInput.setAttribute('placeholder', t.exclusionPlaceholder || '');

    for (const node of document.querySelectorAll('[data-text]')) {
      const key = node.dataset.text;
      if (t[key]) node.textContent = t[key];
    }

    let replacedActiveSample = false;
    if (isUsingSingleSample && viewedGiverIds.size === 0 && !exclusionInput.value.trim()) {
      rosterInput.value = t.sampleSingle;
      if (currentMode !== 'bipartite') replacedActiveSample = true;
    }
    if (isUsingDualSample) {
      listAInput.value = t.sampleListA;
      listBInput.value = t.sampleListB;
      if (currentMode === 'bipartite') replacedActiveSample = true;
    }
    if (!revealDialog.hidden && activeRevealEntry) {
      revealPrompt.textContent = fmt(t.revealIdentityPrompt, { name: activeRevealEntry.giver.name });
    }

    updateCountBadges();
    if (!currentResult || replacedActiveSample) {
      runMatching(false);
    } else {
      renderBoard();
    }

    const moreApps = el('moreApps');
    if (moreApps) moreApps.setAttribute('aria-label', t.moreAppsAria);
    const fb = el('feedback');
    if (fb && location.protocol !== 'file:') {
      const ver = typeof RELEASE === 'string' ? RELEASE : '';
      const params = new URLSearchParams({ app: 'secret-match', v: ver, lang: code });
      fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
    }
  }

  languageSelect.onchange = () => {
    choice = matchLanguage(languageSelect.value) || '';
    try {
      if (choice) localStorage.setItem(langStorageKey, choice);
      else localStorage.removeItem(langStorageKey);
    } catch {}
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      history.replaceState(null, '', url);
    }
    translate();
  };

  window.addEventListener('languagechange', () => {
    if (!choice) translate();
  });

  el('help').onclick = () => helpDialog.showModal();

  // R053 / R242 / R259: Share clean URL ONLY (never leak participant names or secret pairings!)
  el('share').onclick = async () => {
    const t = T();
    const url = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : '';
    const text = t.appName;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share(url ? { title: t.appName, text, url } : { title: t.appName, text });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await copyTextHonest(url ? `${text}\n${url}` : text, t.shareCopied);
  };

  rematchBtn.onclick = () => {
    const isShieldedSecret = currentMode === 'secret' && secretShieldToggle.checked;
    const savedBackup = isShieldedSecret && isValidState && currentResult && viewedGiverIds.size > 0
      ? { result: currentResult, viewed: new Set(viewedGiverIds) }
      : null;
    runMatching(true);
    rematchBackup = isValidState ? savedBackup : null;
    renderBoard();
  };

  undoRematchBtn.onclick = () => {
    if (!rematchBackup) return;
    closeRevealModal();
    currentResult = rematchBackup.result;
    viewedGiverIds = new Set(rematchBackup.viewed);
    rematchBackup = null;
    isValidState = true;
    validationMsg.hidden = true;
    rematchBtn.disabled = false;
    renderBoard();
  };

  copyMatchesBtn.onclick = () => {
    if (!isValidState || !currentResult) return;
    if (currentMode === 'secret' && secretShieldToggle.checked) return;
    const t = T();
    const plain = MatchCore.formatPublicPlainText(currentMode, currentResult, {
      byePrefix: t.byeLabel,
      unmatchedPrefix: t.unmatchedLabel
    });
    copyTextHonest(plain);
  };

  exportCsvBtn.onclick = () => {
    if (!isValidState || !currentResult) return;
    if (currentMode === 'secret' && secretShieldToggle.checked) return;
    const t = T();
    const csv = MatchCore.formatPublicCsv(currentMode, currentResult, {
      idx: t.csvNo,
      left: currentMode === 'secret' ? t.csvGiver : t.csvSideA,
      right: currentMode === 'secret' ? t.csvReceiver : t.csvSideB,
      extra: t.csvExtra,
      byeLabel: t.byeLabel,
      unmatchedLabel: t.unmatchedLabel
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `matches-${currentMode}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showToast(t.exportedCsvToast);
  };

  for (const btn of modeBtns) {
    btn.onclick = () => {
      if (btn.dataset.mode === currentMode) return;
      hasUserInteracted = true;
      setModeUI(btn.dataset.mode);
      saveSafePrefs();
      runMatching(true);
    };
  }

  secretShieldToggle.onchange = () => {
    hasUserInteracted = true;
    saveSafePrefs();
    // Always redraw when toggling between secret envelopes and public table so no ongoing secret session is peeked
    runMatching(true);
  };

  oddTrioToggle.onchange = () => {
    hasUserInteracted = true;
    saveSafePrefs();
    runMatching(true);
  };

  rosterInput.addEventListener('input', () => {
    hasUserInteracted = true;
    isUsingSingleSample = false;
    singleBackup = null;
    undoRosterBtn.hidden = true;
    runMatching(true);
  });

  exclusionInput.addEventListener('input', () => {
    hasUserInteracted = true;
    runMatching(true);
  });

  loadSampleBtn.onclick = () => {
    hasUserInteracted = true;
    if (!isUsingSingleSample && rosterInput.value.trim()) {
      singleBackup = {
        roster: rosterInput.value,
        exclusions: exclusionInput.value,
        wasSample: false
      };
      undoRosterBtn.hidden = false;
    } else if (!(singleBackup && !singleBackup.wasSample)) {
      singleBackup = null;
      undoRosterBtn.hidden = true;
    }
    rosterInput.value = T().sampleSingle;
    exclusionInput.value = '';
    isUsingSingleSample = true;
    runMatching(true);
  };

  clearRosterBtn.onclick = () => {
    if (!rosterInput.value.trim()) return;
    hasUserInteracted = true;
    singleBackup = {
      roster: rosterInput.value,
      exclusions: exclusionInput.value,
      wasSample: isUsingSingleSample
    };
    rosterInput.value = '';
    isUsingSingleSample = false;
    undoRosterBtn.hidden = false;
    runMatching(true);
  };

  undoRosterBtn.onclick = () => {
    if (!singleBackup) return;
    rosterInput.value = singleBackup.roster;
    exclusionInput.value = singleBackup.exclusions || '';
    isUsingSingleSample = singleBackup.wasSample;
    singleBackup = null;
    undoRosterBtn.hidden = true;
    runMatching(true);
  };

  function onDualInput() {
    hasUserInteracted = true;
    isUsingDualSample = false;
    dualBackup = null;
    undoDualBtn.hidden = true;
    runMatching(true);
  }

  listAInput.addEventListener('input', onDualInput);
  listBInput.addEventListener('input', onDualInput);

  loadDualSampleBtn.onclick = () => {
    hasUserInteracted = true;
    if (!isUsingDualSample && (listAInput.value.trim() || listBInput.value.trim())) {
      dualBackup = {
        a: listAInput.value,
        b: listBInput.value,
        wasSample: false
      };
      undoDualBtn.hidden = false;
    } else if (!(dualBackup && !dualBackup.wasSample)) {
      dualBackup = null;
      undoDualBtn.hidden = true;
    }
    const t = T();
    listAInput.value = t.sampleListA;
    listBInput.value = t.sampleListB;
    isUsingDualSample = true;
    runMatching(true);
  };

  clearDualBtn.onclick = () => {
    if (!listAInput.value.trim() && !listBInput.value.trim()) return;
    hasUserInteracted = true;
    dualBackup = {
      a: listAInput.value,
      b: listBInput.value,
      wasSample: isUsingDualSample
    };
    listAInput.value = '';
    listBInput.value = '';
    isUsingDualSample = false;
    undoDualBtn.hidden = false;
    runMatching(true);
  };

  undoDualBtn.onclick = () => {
    if (!dualBackup) return;
    listAInput.value = dualBackup.a;
    listBInput.value = dualBackup.b;
    isUsingDualSample = dualBackup.wasSample;
    dualBackup = null;
    undoDualBtn.hidden = true;
    runMatching(true);
  };

  document.addEventListener('keydown', e => {
    if (!revealDialog.hidden && e.key === 'Escape') {
      e.preventDefault();
      closeRevealModal();
      return;
    }
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key !== ' ' || e.repeat) return;
    if ((helpDialog && helpDialog.open) || !revealDialog.hidden) return;
    const active = document.activeElement;
    if (active && /^(INPUT|TEXTAREA|SELECT|BUTTON|SUMMARY|A)$/.test(active.tagName)) return;
    e.preventDefault();
    if (!rematchBtn.disabled) rematchBtn.click();
  });

  loadSafePrefs();
  translate();
})();

;(() => {
  const b = typeof document !== 'undefined' && document.getElementById('helpShareApp');
  if (!b || b.dataset.boundShareApp) return;
  b.dataset.boundShareApp = '1';
  b.addEventListener('click', async () => {
    const u = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.origin + location.pathname) : location.href;
    const title = document.title || '';
    try {
      if (navigator.share) { await navigator.share({ title, url: u }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(u); } catch { window.prompt('URL', u); }
  });
})();
