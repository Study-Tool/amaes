(function () {
  'use strict';

  const FLAG_CONFLICTED = 1;
  const FLAG_TRUNCATED = 2;
  const FLAG_EXCEL_DATE = 4;
  const MAX_RESULTS = 50;
  const TIER_RANK = {
    verified: 0,
    study_guide: 1,
    uncategorized: 2
  };

  function tokenize(text) {
    let normalized = String(text || '').toLowerCase();
    if (typeof normalized.normalize === 'function') {
      normalized = normalized.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }
    const raw = normalized.split(/[^a-z0-9]+/);
    const tokens = [];
    for (let i = 0; i < raw.length; i += 1) {
      const tok = raw[i];
      if (tok.length >= 2) tokens.push(tok);
    }
    return tokens;
  }

  function intersectSorted(a, b) {
    const out = [];
    let i = 0;
    let j = 0;
    const al = a.length;
    const bl = b.length;
    while (i < al && j < bl) {
      const va = a[i];
      const vb = b[j];
      if (va === vb) {
        out.push(va);
        i += 1;
        j += 1;
      } else if (va < vb) {
        i += 1;
      } else {
        j += 1;
      }
    }
    return out;
  }

  function mergeSortedUnique(a, b) {
    const out = [];
    let i = 0;
    let j = 0;
    const al = a.length;
    const bl = b.length;
    while (i < al && j < bl) {
      const va = a[i];
      const vb = b[j];
      if (va === vb) {
        out.push(va);
        i += 1;
        j += 1;
      } else if (va < vb) {
        out.push(va);
        i += 1;
      } else {
        out.push(vb);
        j += 1;
      }
    }
    while (i < al) out.push(a[i++]);
    while (j < bl) out.push(b[j++]);
    return out;
  }

  function lowerBound(sortedArr, target) {
    let lo = 0;
    let hi = sortedArr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sortedArr[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function createSearchEngine() {
    const docs = [];
    const courses = Object.create(null);
    const postings = new Map();
    const tierCounts = { verified: 0, study_guide: 0, uncategorized: 0 };
    const loadedTiers = { verified: false, study_guide: false, uncategorized: false };
    let sortedVocab = null;

    function ensureSortedVocab() {
      if (sortedVocab) return sortedVocab;
      sortedVocab = Array.from(postings.keys()).sort();
      return sortedVocab;
    }

    function getPrefixPostings(prefix, maxTerms) {
      const exact = postings.get(prefix);
      if (prefix.length < 3) return exact || [];
      const vocab = ensureSortedVocab();
      const start = lowerBound(vocab, prefix);
      let acc = exact ? exact : null;
      let mergedCount = exact ? 1 : 0;
      const cap = maxTerms || 18;
      for (let i = start; i < vocab.length && mergedCount < cap; i += 1) {
        const term = vocab[i];
        if (!term.startsWith(prefix)) break;
        if (term === prefix) continue;
        const list = postings.get(term);
        if (!list || list.length === 0) continue;
        acc = acc ? mergeSortedUnique(acc, list) : list;
        mergedCount += 1;
      }
      return acc || [];
    }

    function addShard(shard) {
      if (!shard || typeof shard !== 'object' || !Array.isArray(shard.items)) return 0;
      const tier = shard.tier || 'study_guide';
      const tierRank = Object.prototype.hasOwnProperty.call(TIER_RANK, tier) ? TIER_RANK[tier] : 2;

      if (shard.courses && typeof shard.courses === 'object') {
        const keys = Object.keys(shard.courses);
        for (let i = 0; i < keys.length; i += 1) {
          const code = keys[i];
          if (!courses[code]) courses[code] = shard.courses[code];
        }
      }

      const items = shard.items;
      let added = 0;
      for (let i = 0; i < items.length; i += 1) {
        const raw = items[i];
        if (!raw) continue;
        const q = String(raw.q || '');
        const a = String(raw.a || '');
        if (!q || !a) continue;

        const codes = Array.isArray(raw.c)
          ? raw.c.filter(Boolean)
          : (raw.c ? [String(raw.c)] : (tier === 'uncategorized' ? ['UNCATEGORIZED'] : []));
        const id = docs.length;
        const qLower = q.toLowerCase();
        const aLower = a.toLowerCase();
        const codeLower = codes.join(' ').toLowerCase();

        docs.push({
          id,
          tier,
          tierRank,
          codes,
          q,
          a,
          qLower,
          aLower,
          codeLower,
          xr: raw.xr === 'agree' || raw.xr === 'conflict' ? raw.xr : '',
          xa: raw.xa || null,
          f: Number(raw.f) || 0
        });

        const toks = tokenize(codeLower + ' ' + qLower + ' ' + aLower);
        for (let t = 0; t < toks.length; t += 1) {
          const tok = toks[t];
          let list = postings.get(tok);
          if (!list) {
            list = [id];
            postings.set(tok, list);
          } else if (list[list.length - 1] !== id) {
            list.push(id);
          }
        }
        added += 1;
      }

      tierCounts[tier] = (tierCounts[tier] || 0) + added;
      loadedTiers[tier] = true;
      sortedVocab = null;
      return added;
    }

    function matchesFilters(doc, scope, agreeOnly) {
      if (scope && scope !== 'all' && doc.tier !== scope) return false;
      if (agreeOnly && doc.xr !== 'agree') return false;
      return true;
    }

    function scoreDoc(doc, queryLower, queryUpper, uniqueTokens, matchedTokenCount) {
      let score = 0;

      for (let i = 0; i < doc.codes.length; i += 1) {
        if (doc.codes[i] === queryUpper) {
          score += 2000;
          break;
        }
      }

      const qIdx = doc.qLower.indexOf(queryLower);
      if (qIdx !== -1) {
        score += 500;
        if (qIdx === 0) score += 150;
      }

      if (doc.aLower.indexOf(queryLower) !== -1) {
        score += 300;
      }

      if (uniqueTokens.length > 0) {
        score += Math.round((matchedTokenCount / uniqueTokens.length) * 200);
      }

      if (doc.xr === 'agree') score += 45;
      if (doc.xr === 'conflict' || (doc.f & FLAG_CONFLICTED)) score -= 15;
      if (doc.f & (FLAG_TRUNCATED | FLAG_EXCEL_DATE)) score -= 10;

      score -= Math.min(doc.q.length, 400) * 0.05;
      return score;
    }

    function search(rawQuery, options) {
      const opts = options || {};
      const scope = opts.scope || 'all';
      const agreeOnly = Boolean(opts.agreeOnly);
      const limit = Number(opts.limit) > 0 ? Number(opts.limit) : MAX_RESULTS;
      const trimmed = String(rawQuery || '').trim();
      const rawTokens = tokenize(trimmed);

      if (trimmed.length < 3 && rawTokens.length < 2) {
        return {
          tooShort: true,
          query: trimmed,
          totalMatches: 0,
          results: []
        };
      }

      if (rawTokens.length === 0) {
        return {
          tooShort: false,
          query: trimmed,
          totalMatches: 0,
          results: []
        };
      }

      // Deduplicate tokens while keeping order (no Set allocation for tiny arrays)
      const uniqueTokens = [];
      for (let i = 0; i < rawTokens.length; i += 1) {
        const tok = rawTokens[i];
        if (uniqueTokens.indexOf(tok) === -1) uniqueTokens.push(tok);
      }

      const lists = [];
      let emptyRequired = false;
      const lastIdx = uniqueTokens.length - 1;
      for (let i = 0; i < uniqueTokens.length; i += 1) {
        const tok = uniqueTokens[i];
        const list = i === lastIdx
          ? getPrefixPostings(tok, 18)
          : (postings.get(tok) || []);
        if (list.length === 0) {
          emptyRequired = true;
          break;
        }
        lists.push(list);
      }

      let candidateIds = [];
      let matchedCounts = null;

      if (!emptyRequired && lists.length > 0) {
        // Intersect rarest posting lists first via 2-pointer merge
        lists.sort(function (a, b) { return a.length - b.length; });
        let acc = lists[0];
        for (let i = 1; i < lists.length && acc.length > 0; i += 1) {
          acc = intersectSorted(acc, lists[i]);
        }
        candidateIds = acc;
      }

      // Relaxed multi-token fallback if strict AND returns 0 results
      if (candidateIds.length === 0 && uniqueTokens.length >= 2) {
        const minNeeded = Math.max(2, Math.ceil(uniqueTokens.length * 0.6));
        const counts = new Map();
        for (let i = 0; i < uniqueTokens.length; i += 1) {
          const tok = uniqueTokens[i];
          const list = i === lastIdx
            ? getPrefixPostings(tok, 10)
            : (postings.get(tok) || []);
          if (list.length === 0 || list.length > 15000) continue;
          for (let j = 0; j < list.length; j += 1) {
            const id = list[j];
            counts.set(id, (counts.get(id) || 0) + 1);
          }
        }
        matchedCounts = counts;
        counts.forEach(function (cnt, id) {
          if (cnt >= minNeeded) candidateIds.push(id);
        });
      }

      const queryLower = trimmed.toLowerCase();
      const queryUpper = trimmed.toUpperCase();
      const scored = [];

      for (let i = 0; i < candidateIds.length; i += 1) {
        const doc = docs[candidateIds[i]];
        if (!doc || !matchesFilters(doc, scope, agreeOnly)) continue;
        const mCount = matchedCounts ? (matchedCounts.get(doc.id) || 1) : uniqueTokens.length;
        scored.push({
          doc,
          score: scoreDoc(doc, queryLower, queryUpper, uniqueTokens, mCount)
        });
      }

      scored.sort(function (a, b) {
        if (a.doc.tierRank !== b.doc.tierRank) return a.doc.tierRank - b.doc.tierRank;
        if (b.score !== a.score) return b.score - a.score;
        return a.doc.id - b.doc.id;
      });

      const out = [];
      const cap = Math.min(limit, scored.length);
      for (let i = 0; i < cap; i += 1) {
        out.push(scored[i].doc);
      }

      return {
        tooShort: false,
        query: trimmed,
        totalMatches: scored.length,
        results: out
      };
    }

    return {
      addShard,
      search,
      getCourses: function () { return courses; },
      getStats: function () {
        return {
          totalIndexed: docs.length,
          tierCounts: Object.assign({}, tierCounts),
          loadedTiers: Object.assign({}, loadedTiers)
        };
      }
    };
  }

  function copyTextWithFallback(text, onSuccess) {
    const value = String(text || '');
    if (!value) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(function () {
        if (onSuccess) onSuccess();
      }).catch(function () {
        execCopyFallback(value, onSuccess);
      });
      return;
    }
    execCopyFallback(value, onSuccess);
  }

  function execCopyFallback(value, onSuccess) {
    if (typeof document === 'undefined' || !document.body) return;
    const tmp = document.createElement('textarea');
    tmp.value = value;
    tmp.setAttribute('readonly', '');
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    tmp.style.pointerEvents = 'none';
    document.body.appendChild(tmp);
    tmp.select();
    try {
      if (document.execCommand && document.execCommand('copy') && onSuccess) {
        onSuccess();
      }
    } catch (_) {}
    tmp.remove();
  }

  function resolveCourseHref(canonicalPath, isFileProtocol) {
    const clean = String(canonicalPath || '/courses/').replace(/^\/+/, '');
    if (isFileProtocol) {
      return clean.endsWith('.html') ? clean : clean + '.html';
    }
    return '/' + clean;
  }

  function renderResultCard(doc, courseMap, rankIndex, isFileProtocol) {
    const card = document.createElement('article');
    card.className = 'qa-card search-result-card';
    card.setAttribute('data-tier', doc.tier);

    const top = document.createElement('div');
    top.className = 'qa-card-top';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'search-card-left';

    const num = document.createElement('span');
    num.className = 'qa-num';
    num.textContent = '#' + (rankIndex + 1);
    leftGroup.appendChild(num);

    const codes = Array.isArray(doc.codes) ? doc.codes : [];
    for (let i = 0; i < codes.length; i += 1) {
      const code = codes[i];
      const meta = courseMap && courseMap[code];
      const isUncat = code === 'UNCATEGORIZED' || doc.tier === 'uncategorized';
      const link = document.createElement('a');
      link.className = 'search-course-link' + (isUncat ? ' is-uncat' : '');
      const canonical = meta && meta.p
        ? meta.p
        : (isUncat ? '/courses/other/uncategorized' : '/courses/');
      link.setAttribute('href', resolveCourseHref(canonical, isFileProtocol));
      if (meta && meta.t) link.setAttribute('title', meta.t);
      link.textContent = isUncat ? 'UNCATEGORIZED (Unverified)' : code;
      leftGroup.appendChild(link);
    }

    const badges = document.createElement('div');
    badges.className = 'qa-badges';

    const tierBadge = document.createElement('span');
    if (doc.tier === 'verified') {
      tierBadge.className = 'qa-badge is-verified';
      tierBadge.textContent = 'Verified';
    } else if (doc.tier === 'study_guide') {
      tierBadge.className = 'qa-badge is-study-guide';
      tierBadge.textContent = 'Study Guide';
    } else {
      tierBadge.className = 'qa-badge is-unverified';
      tierBadge.textContent = 'Uncategorized';
    }
    badges.appendChild(tierBadge);

    if (doc.xr === 'agree') {
      const agreeBadge = document.createElement('span');
      agreeBadge.className = 'qa-badge is-agree';
      agreeBadge.textContent = doc.tier === 'verified'
        ? "Verified + Jenny's Online Agree"
        : "AMAUOED + Jenny's Online Agree";
      badges.appendChild(agreeBadge);
    } else if (doc.xr === 'conflict') {
      const conflictBadge = document.createElement('span');
      conflictBadge.className = 'qa-badge is-conflict';
      conflictBadge.textContent = 'Cross-Source Conflict';
      badges.appendChild(conflictBadge);
    } else if (doc.f & FLAG_CONFLICTED) {
      const conflictBadge = document.createElement('span');
      conflictBadge.className = 'qa-badge is-conflict';
      conflictBadge.textContent = 'Source Conflict';
      badges.appendChild(conflictBadge);
    }

    if (doc.f & FLAG_TRUNCATED) {
      const truncBadge = document.createElement('span');
      truncBadge.className = 'qa-badge is-caution';
      truncBadge.textContent = 'Truncated (255-char)';
      badges.appendChild(truncBadge);
    }

    if (doc.f & FLAG_EXCEL_DATE) {
      const dateBadge = document.createElement('span');
      dateBadge.className = 'qa-badge is-caution';
      dateBadge.textContent = 'Excel Date Suspect';
      badges.appendChild(dateBadge);
    }

    top.appendChild(leftGroup);
    top.appendChild(badges);

    const qEl = document.createElement('div');
    qEl.className = 'qa-question';
    qEl.textContent = doc.q;

    const ansRow = document.createElement('div');
    ansRow.className = 'qa-answer-row';

    const ansBox = document.createElement('div');
    ansBox.className = 'qa-answer-text';
    const ansLabel = document.createElement('span');
    ansLabel.className = 'qa-answer-label';
    ansLabel.textContent = 'Answer';
    const ansStrong = document.createElement('strong');
    ansStrong.textContent = doc.a;
    ansBox.appendChild(ansLabel);
    ansBox.appendChild(ansStrong);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'qa-copy-btn';
    copyBtn.textContent = 'Copy Answer';
    copyBtn.addEventListener('click', function () {
      copyTextWithFallback(doc.a, function () {
        copyBtn.textContent = 'Copied';
        setTimeout(function () { copyBtn.textContent = 'Copy Answer'; }, 1400);
      });
    });

    ansRow.appendChild(ansBox);
    ansRow.appendChild(copyBtn);

    card.appendChild(top);
    card.appendChild(qEl);
    card.appendChild(ansRow);

    const altList = Array.isArray(doc.xa)
      ? doc.xa
      : (typeof doc.xa === 'string' && doc.xa.trim() ? [doc.xa.trim()] : []);
    if (altList.length > 0 && (doc.xr === 'conflict' || (doc.f & FLAG_CONFLICTED))) {
      const details = document.createElement('details');
      details.className = 'qa-conflict-details';
      const summary = document.createElement('summary');
      summary.textContent = doc.xr === 'conflict'
        ? "Cross-Source Conflict: View Jenny's Online answer"
        : 'View alternate conflicting answer(s)';
      const note = document.createElement('p');
      note.className = 'qa-conflict-note';
      const prefixText = doc.xr === 'conflict'
        ? "Jenny's Online reported a different answer: "
        : 'Alternate answer(s) found in source sheet: ';
      note.appendChild(document.createTextNode(prefixText));
      const altStrong = document.createElement('strong');
      altStrong.textContent = altList.join(' | ');
      note.appendChild(altStrong);
      note.appendChild(document.createTextNode('. The categorized or Moodle-verified answer above is kept as primary.'));
      details.appendChild(summary);
      details.appendChild(note);
      card.appendChild(details);
    }

    return card;
  }

  // Expose testable API for Vitest and debugging
  const exportedApi = {
    FLAG_CONFLICTED,
    FLAG_TRUNCATED,
    FLAG_EXCEL_DATE,
    tokenize,
    intersectSorted,
    mergeSortedUnique,
    createSearchEngine,
    renderResultCard,
    copyTextWithFallback
  };
  if (typeof globalThis !== 'undefined') {
    globalThis.AMAESPortalSearch = exportedApi;
  }

  // Browser page controller (only runs on /search)
  if (typeof document === 'undefined' || !document.body) return;
  if (document.body.getAttribute('data-page') !== 'global-search') return;

  const searchInput = document.getElementById('globalSearchInput');
  const clearBtn = document.getElementById('globalClearBtn');
  const resultMeta = document.getElementById('globalResultMeta');
  const scopeTabs = document.getElementById('searchScopeTabs');
  const agreeOnlyToggle = document.getElementById('agreeOnlyToggle');
  const statusDot = document.getElementById('searchStatusDot');
  const statusText = document.getElementById('searchStatusText');
  const resultsEl = document.getElementById('globalSearchResults');
  const promptEl = document.getElementById('globalSearchPrompt');
  const emptyEl = document.getElementById('globalSearchEmpty');
  const countAllEl = document.getElementById('scopeCountAll');
  const countVerifiedEl = document.getElementById('scopeCountVerified');
  const countStudyEl = document.getElementById('scopeCountStudyGuide');
  const countUncatEl = document.getElementById('scopeCountUncategorized');

  if (!searchInput || !resultsEl) return;

  const isFileProtocol = window.location.protocol === 'file:';
  const engine = createSearchEngine();
  const VALID_SCOPES = { all: true, verified: true, study_guide: true, uncategorized: true };

  let activeScope = 'all';
  let agreeOnly = false;
  let debounceTimer = null;
  let manifestLoaded = false;

  function resolveAssetUrl(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    return isFileProtocol ? clean : '/' + clean;
  }

  function syncUrlState() {
    if (isFileProtocol || !window.history || !window.history.replaceState) return;
    try {
      const url = new URL(window.location.href);
      const q = searchInput.value.trim();
      if (q) url.searchParams.set('q', q);
      else url.searchParams.delete('q');
      if (activeScope !== 'all') url.searchParams.set('scope', activeScope);
      else url.searchParams.delete('scope');
      if (agreeOnly) url.searchParams.set('agree', '1');
      else url.searchParams.delete('agree');
      window.history.replaceState(null, '', url.toString());
    } catch (_) {}
  }

  function updateScopeButtons() {
    if (!scopeTabs) return;
    scopeTabs.querySelectorAll('[data-scope]').forEach(function (btn) {
      const isActive = btn.getAttribute('data-scope') === activeScope;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
  }

  function updateStatusDisplay(loadingNote, isError) {
    const stats = engine.getStats();
    if (countAllEl && stats.totalIndexed > 0) {
      countAllEl.textContent = '(' + stats.totalIndexed.toLocaleString() + ')';
    }
    if (countVerifiedEl && stats.loadedTiers.verified) {
      countVerifiedEl.textContent = '(' + stats.tierCounts.verified.toLocaleString() + ')';
    }
    if (countStudyEl && stats.loadedTiers.study_guide) {
      countStudyEl.textContent = '(' + stats.tierCounts.study_guide.toLocaleString() + ')';
    }
    if (countUncatEl && stats.loadedTiers.uncategorized) {
      countUncatEl.textContent = '(' + stats.tierCounts.uncategorized.toLocaleString() + ')';
    }

    const allDone = stats.loadedTiers.verified && stats.loadedTiers.study_guide && stats.loadedTiers.uncategorized;
    if (statusDot) {
      statusDot.className = 'status-dot-sm ' + (isError ? 'is-err' : (allDone ? 'is-ok' : 'is-loading'));
    }
    if (statusText) {
      if (loadingNote) {
        statusText.textContent = loadingNote;
      } else if (allDone) {
        statusText.textContent = 'All shards ready: ' + stats.totalIndexed.toLocaleString() +
          ' indexed (' + stats.tierCounts.verified.toLocaleString() + ' Verified, ' +
          stats.tierCounts.study_guide.toLocaleString() + ' Study Guide, ' +
          stats.tierCounts.uncategorized.toLocaleString() + ' Uncategorized)';
      } else {
        const parts = [];
        if (stats.loadedTiers.verified) parts.push(stats.tierCounts.verified.toLocaleString() + ' Verified');
        if (stats.loadedTiers.study_guide) parts.push(stats.tierCounts.study_guide.toLocaleString() + ' Study Guide');
        if (stats.loadedTiers.uncategorized) parts.push(stats.tierCounts.uncategorized.toLocaleString() + ' Uncategorized');
        statusText.textContent = parts.length > 0
          ? 'Loaded ' + parts.join(' + ') + ' — loading remaining shards...'
          : 'Loading search index...';
      }
    }
  }

  function runSearch() {
    const raw = searchInput.value;
    const trimmed = raw.trim();
    if (clearBtn) clearBtn.hidden = !trimmed;
    syncUrlState();

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const res = engine.search(trimmed, {
      scope: activeScope,
      agreeOnly: agreeOnly,
      limit: MAX_RESULTS
    });
    const elapsedMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;

    resultsEl.textContent = '';

    if (res.tooShort) {
      if (promptEl) promptEl.hidden = false;
      if (emptyEl) emptyEl.hidden = true;
      if (resultMeta) {
        const stats = engine.getStats();
        resultMeta.textContent = stats.totalIndexed > 0
          ? stats.totalIndexed.toLocaleString() + ' indexed'
          : 'Loading...';
      }
      return;
    }

    if (promptEl) promptEl.hidden = true;

    if (res.results.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      if (resultMeta) {
        const stats = engine.getStats();
        const stillLoading = !stats.loadedTiers.verified || !stats.loadedTiers.study_guide || !stats.loadedTiers.uncategorized;
        resultMeta.textContent = stillLoading ? '0 matches so far (loading shards...)' : '0 matches';
      }
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    const frag = document.createDocumentFragment();
    const courseMap = engine.getCourses();
    for (let i = 0; i < res.results.length; i += 1) {
      frag.appendChild(renderResultCard(res.results[i], courseMap, i, isFileProtocol));
    }
    resultsEl.appendChild(frag);

    if (resultMeta) {
      const shownLabel = res.totalMatches > res.results.length
        ? 'Top ' + res.results.length + ' of ' + res.totalMatches.toLocaleString() + ' matches'
        : res.totalMatches.toLocaleString() + (res.totalMatches === 1 ? ' match' : ' matches');
      resultMeta.textContent = shownLabel + ' (' + elapsedMs.toFixed(1) + ' ms)';
    }
  }

  async function fetchJson(url, cacheMode) {
    const res = await fetch(url, { cache: cacheMode || 'default', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    return res.json();
  }

  async function loadShardsProgressively() {
    try {
      updateStatusDisplay('Fetching search manifest...', false);
      const manifest = await fetchJson(resolveAssetUrl('data/search-manifest.json'), 'no-cache');
      manifestLoaded = true;
      const shards = manifest && manifest.shards ? manifest.shards : {};

      // 1. Load Verified shard FIRST for instant high-confidence readiness
      if (shards.verified && shards.verified.path) {
        updateStatusDisplay('Loading Verified answers first...', false);
        const verifiedShard = await fetchJson(resolveAssetUrl(shards.verified.path), 'force-cache');
        engine.addShard(verifiedShard);
        updateStatusDisplay('', false);
        runSearch();
      }

      // 2. Fetch Study Guide + Uncategorized shards in parallel
      const remaining = [];
      if (shards.study_guide && shards.study_guide.path) {
        remaining.push(
          fetchJson(resolveAssetUrl(shards.study_guide.path), 'force-cache')
            .then(function (shard) {
              engine.addShard(shard);
              updateStatusDisplay('', false);
              if (searchInput.value.trim().length >= 3) runSearch();
            })
        );
      }
      if (shards.uncategorized && shards.uncategorized.path) {
        remaining.push(
          fetchJson(resolveAssetUrl(shards.uncategorized.path), 'force-cache')
            .then(function (shard) {
              engine.addShard(shard);
              updateStatusDisplay('', false);
              if (searchInput.value.trim().length >= 3) runSearch();
            })
        );
      }

      await Promise.all(remaining);
      updateStatusDisplay('', false);
      if (searchInput.value.trim()) runSearch();
    } catch (err) {
      const msg = isFileProtocol
        ? 'Could not load search shards over file:// (browser CORS restriction). Open via local HTTP server or study-tool-amaes.pages.dev.'
        : 'Failed to load search index: ' + (err && err.message ? err.message : 'network error');
      updateStatusDisplay(msg, true);
      if (!manifestLoaded && resultMeta) resultMeta.textContent = 'Index unavailable';
    }
  }

  // Hydrate initial URL parameters (?q=, ?scope=, ?agree=1)
  const params = new URLSearchParams(window.location.search);
  const initQ = params.get('q');
  const initScope = (params.get('scope') || '').trim().toLowerCase();
  const initAgree = params.get('agree');

  if (VALID_SCOPES[initScope]) activeScope = initScope;
  if (initAgree === '1' || initAgree === 'true') agreeOnly = true;
  if (agreeOnlyToggle) agreeOnlyToggle.checked = agreeOnly;
  if (initQ) searchInput.value = initQ;
  updateScopeButtons();

  searchInput.addEventListener('input', function () {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runSearch, 60);
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      clearTimeout(debounceTimer);
      searchInput.value = '';
      runSearch();
      searchInput.focus();
    });
  }

  if (scopeTabs) {
    scopeTabs.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-scope]');
      if (!btn) return;
      const next = btn.getAttribute('data-scope');
      if (!VALID_SCOPES[next] || next === activeScope) return;
      activeScope = next;
      updateScopeButtons();
      runSearch();
    });
  }

  if (agreeOnlyToggle) {
    agreeOnlyToggle.addEventListener('change', function () {
      agreeOnly = Boolean(agreeOnlyToggle.checked);
      runSearch();
    });
  }

  const topBtn = document.getElementById('backToTopBtn');
  if (topBtn) {
    window.addEventListener('scroll', function () {
      topBtn.hidden = window.scrollY < 420;
    }, { passive: true });
    topBtn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  loadShardsProgressively();
}());
