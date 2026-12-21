(function () {
  'use strict';

  function copyText(text, onSuccess) {
    const value = String(text || '');
    if (!value) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(function () {
        if (onSuccess) onSuccess();
      }).catch(function () {
        fallbackCopy(value, onSuccess);
      });
      return;
    }
    fallbackCopy(value, onSuccess);
  }

  function fallbackCopy(value, onSuccess) {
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

  function renderPaginatedCard(q, absoluteIndex) {
    const card = document.createElement('article');
    card.className = 'qa-card';
    card.id = 'q-' + (absoluteIndex + 1);

    const top = document.createElement('div');
    top.className = 'qa-card-top';

    const num = document.createElement('span');
    num.className = 'qa-num';
    num.textContent = '#' + (absoluteIndex + 1);

    const badges = document.createElement('div');
    badges.className = 'qa-badges';

    const mainBadge = document.createElement('span');
    mainBadge.className = q.verified ? 'qa-badge is-verified' : 'qa-badge is-unverified';
    mainBadge.textContent = q.verified ? 'Verified' : 'Uncategorized (Unverified)';
    badges.appendChild(mainBadge);

    if (q.conflicted) {
      const confBadge = document.createElement('span');
      confBadge.className = 'qa-badge is-conflict';
      confBadge.textContent = 'Conflicted';
      badges.appendChild(confBadge);
    }
    if (q.truncated) {
      const truncBadge = document.createElement('span');
      truncBadge.className = 'qa-badge is-caution';
      truncBadge.textContent = 'Truncated (255-char)';
      badges.appendChild(truncBadge);
    }
    if (q.excelDateSuspect) {
      const dateBadge = document.createElement('span');
      dateBadge.className = 'qa-badge is-caution';
      dateBadge.textContent = 'Excel Date Suspect';
      badges.appendChild(dateBadge);
    }

    top.appendChild(num);
    top.appendChild(badges);

    const qEl = document.createElement('div');
    qEl.className = 'qa-question';
    qEl.textContent = String(q.question || '');

    const ansText = String(q.answer || '');
    const ansRow = document.createElement('div');
    ansRow.className = 'qa-answer-row';

    const ansBox = document.createElement('div');
    ansBox.className = 'qa-answer-text';
    const ansLabel = document.createElement('span');
    ansLabel.className = 'qa-answer-label';
    ansLabel.textContent = 'Answer';
    const ansStrong = document.createElement('strong');
    ansStrong.textContent = ansText;
    ansBox.appendChild(ansLabel);
    ansBox.appendChild(ansStrong);

    const rowActions = document.createElement('div');
    rowActions.className = 'qa-row-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'qa-copy-btn';
    copyBtn.setAttribute('data-copy', ansText);
    copyBtn.textContent = 'Copy';

    const discussBtn = document.createElement('button');
    discussBtn.type = 'button';
    discussBtn.className = 'qa-discuss-btn';
    discussBtn.setAttribute('data-discuss-ref', 'UNCATEGORIZED#' + (absoluteIndex + 1));
    discussBtn.title = 'Discuss or report this question';
    discussBtn.textContent = 'Discuss';

    rowActions.appendChild(copyBtn);
    rowActions.appendChild(discussBtn);
    ansRow.appendChild(ansBox);
    ansRow.appendChild(rowActions);

    card.appendChild(top);
    card.appendChild(qEl);
    card.appendChild(ansRow);

    if (Array.isArray(q.alternateAnswers) && q.alternateAnswers.length > 0) {
      const details = document.createElement('details');
      details.className = 'qa-conflict-details';
      const summary = document.createElement('summary');
      summary.textContent = 'View alternate answer(s) from source conflict';
      const note = document.createElement('p');
      note.className = 'qa-conflict-note';
      note.appendChild(document.createTextNode('Alternate answer(s) reported in sheet: '));
      const strong = document.createElement('strong');
      strong.textContent = q.alternateAnswers.join(' | ');
      note.appendChild(strong);
      note.appendChild(document.createTextNode('. Verify manually before relying on either answer.'));
      details.appendChild(summary);
      details.appendChild(note);
      card.appendChild(details);
    }

    return card;
  }

  function createPaginatedController(options) {
    const pageSize = Number(options.pageSize) > 0 ? Number(options.pageSize) : 60;
    const initialPage = Number(options.initialPage) > 0 ? Math.floor(Number(options.initialPage)) : 1;
    const qaList = options.qaList;
    const countEl = options.countEl;
    const noMatch = options.noMatch;
    const paginationBar = options.paginationBar;
    const pageStatusEl = options.pageStatusEl;
    const prevBtn = options.prevBtn;
    const nextBtn = options.nextBtn;
    const showMoreBtn = options.showMoreBtn;

    let allItems = [];
    let searchBlobs = [];
    let filteredIndices = [];
    let currentPage = initialPage;
    let visibleCount = pageSize;
    let currentQuery = '';

    function setItems(items) {
      allItems = Array.isArray(items) ? items : [];
      searchBlobs = new Array(allItems.length);
      for (let i = 0; i < allItems.length; i += 1) {
        const it = allItems[i];
        searchBlobs[i] = (String(it.question || '') + ' ' + String(it.answer || '')).toLowerCase();
      }
      applyFilter(currentQuery, { preservePage: !currentQuery });
    }

    function renderSlice() {
      const totalMatched = filteredIndices.length;
      const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
      if (currentPage > totalPages) currentPage = totalPages;
      if (currentPage < 1) currentPage = 1;

      const startIdx = (currentPage - 1) * pageSize;
      const endIdx = Math.min(totalMatched, startIdx + visibleCount);

      qaList.textContent = '';

      if (totalMatched === 0) {
        if (noMatch) noMatch.hidden = false;
        if (paginationBar) paginationBar.hidden = true;
        if (countEl) {
          countEl.textContent = '0 of ' + allItems.length.toLocaleString() + ' matches';
        }
        return { rendered: 0, totalMatched: 0, currentPage: 1, totalPages: 1 };
      }

      if (noMatch) noMatch.hidden = true;

      const frag = document.createDocumentFragment();
      for (let i = startIdx; i < endIdx; i += 1) {
        const itemIdx = filteredIndices[i];
        frag.appendChild(renderPaginatedCard(allItems[itemIdx], i));
      }
      qaList.appendChild(frag);

      const rangeText = (startIdx + 1).toLocaleString() + '-' + endIdx.toLocaleString();
      if (countEl) {
        countEl.textContent = currentQuery
          ? 'Showing ' + rangeText + ' of ' + totalMatched.toLocaleString() + ' matches'
          : 'Showing ' + rangeText + ' of ' + totalMatched.toLocaleString() + ' entries';
      }

      if (paginationBar) {
        paginationBar.hidden = totalMatched <= pageSize && endIdx >= totalMatched;
      }
      if (pageStatusEl) {
        pageStatusEl.textContent = 'Page ' + currentPage.toLocaleString() + ' of ' +
          totalPages.toLocaleString() + ' (' + rangeText + ' of ' + totalMatched.toLocaleString() + ')';
      }
      if (prevBtn) prevBtn.disabled = currentPage <= 1;
      if (nextBtn) nextBtn.disabled = endIdx >= totalMatched;
      if (showMoreBtn) {
        const remaining = totalMatched - endIdx;
        showMoreBtn.hidden = remaining <= 0;
        if (remaining > 0) {
          showMoreBtn.textContent = 'Show More (+' + Math.min(pageSize, remaining) + ')';
        }
      }

      return { rendered: endIdx - startIdx, totalMatched: totalMatched, currentPage: currentPage, totalPages: totalPages };
    }

    function applyFilter(rawQuery, filterOpts) {
      currentQuery = String(rawQuery || '').trim().toLowerCase();
      if (!(filterOpts && filterOpts.preservePage)) {
        currentPage = 1;
      }
      visibleCount = pageSize;
      filteredIndices = [];
      for (let i = 0; i < allItems.length; i += 1) {
        if (!currentQuery || searchBlobs[i].indexOf(currentQuery) !== -1) {
          filteredIndices.push(i);
        }
      }
      return renderSlice();
    }

    function nextPage() {
      const totalPages = Math.max(1, Math.ceil(filteredIndices.length / pageSize));
      const pagesCovered = Math.max(1, Math.ceil(visibleCount / pageSize));
      if (currentPage + pagesCovered - 1 < totalPages) {
        currentPage = Math.min(totalPages, currentPage + pagesCovered);
        visibleCount = pageSize;
        return renderSlice();
      }
      return null;
    }

    function prevPage() {
      if (currentPage > 1) {
        currentPage -= 1;
        visibleCount = pageSize;
        return renderSlice();
      }
      return null;
    }

    function showMore() {
      const startIdx = (currentPage - 1) * pageSize;
      if (startIdx + visibleCount < filteredIndices.length) {
        visibleCount += pageSize;
        return renderSlice();
      }
      return null;
    }

    function jumpToNumber(num) {
      const targetNum = Math.floor(Number(num));
      if (!Number.isFinite(targetNum) || targetNum < 1 || targetNum > allItems.length) return null;
      if (currentQuery) {
        currentQuery = '';
        filteredIndices = [];
        for (let i = 0; i < allItems.length; i += 1) filteredIndices.push(i);
      }
      currentPage = Math.ceil(targetNum / pageSize);
      visibleCount = pageSize;
      renderSlice();
      return qaList ? qaList.querySelector('#q-' + targetNum) : null;
    }

    return {
      setItems: setItems,
      applyFilter: applyFilter,
      nextPage: nextPage,
      prevPage: prevPage,
      showMore: showMore,
      jumpToNumber: jumpToNumber,
      getState: function () {
        return {
          totalItems: allItems.length,
          totalMatched: filteredIndices.length,
          currentPage: currentPage,
          visibleCount: visibleCount,
          pageSize: pageSize
        };
      }
    };
  }

  if (typeof globalThis !== 'undefined') {
    globalThis.AMAESPortalCourses = {
      renderPaginatedCard: renderPaginatedCard,
      createPaginatedController: createPaginatedController
    };
  }

  if (typeof document === 'undefined' || !document.body) return;

  const pageType = document.body.getAttribute('data-page');

  // --- Courses Directory Page (/courses/) & Program Detail Page (/programs/<slug>) ---
  if (pageType === 'courses-index' || pageType === 'program-detail') {
    const searchInput = document.getElementById('dirSearchInput');
    const clearBtn = document.getElementById('dirClearBtn');
    const emptyEl = document.getElementById('dirEmptyState');
    const deptTabs = document.getElementById('dirDeptTabs');
    const sortTabs = document.getElementById('dirSortTabs');
    const shsGradeTabs = document.getElementById('shsGradeTabs');
    const shsStrandTabs = document.getElementById('shsStrandTabs');
    const shsMatchCount = document.getElementById('shsMatchCount');
    const grid = document.getElementById('courseCardGrid');
    const cards = Array.from(document.querySelectorAll('#courseCardGrid .course-card'));
    if (!searchInput) return;

    let activeDept = 'all';
    let activeSort = 'az';
    let activeGrade = 'all';
    let activeStrand = 'all';

    function sortCourses(mode) {
      if (!grid || cards.length === 0) return;
      activeSort = mode || 'az';
      const sorted = cards.slice().sort(function (a, b) {
        const aUncat = (a.classList && a.classList.contains('course-card-uncategorized'))
          || a.getAttribute('data-uncategorized') === 'true';
        const bUncat = (b.classList && b.classList.contains('course-card-uncategorized'))
          || b.getAttribute('data-uncategorized') === 'true';
        if (aUncat !== bUncat) return aUncat ? 1 : -1;

        const aCode = (a.getAttribute('data-code') || '').toUpperCase();
        const bCode = (b.getAttribute('data-code') || '').toUpperCase();

        if (activeSort === 'popular') {
          const aViews = Number(a.getAttribute('data-views') || 0);
          const bViews = Number(b.getAttribute('data-views') || 0);
          if (bViews !== aViews) return bViews - aViews;
          const aVer = Number(a.getAttribute('data-verified') || 0);
          const bVer = Number(b.getAttribute('data-verified') || 0);
          if (bVer !== aVer) return bVer - aVer;
          return aCode.localeCompare(bCode);
        }

        if (activeSort === 'verified') {
          const aVer = Number(a.getAttribute('data-verified') || 0);
          const bVer = Number(b.getAttribute('data-verified') || 0);
          if (bVer !== aVer) return bVer - aVer;
          const aTot = Number(a.getAttribute('data-total') || 0);
          const bTot = Number(b.getAttribute('data-total') || 0);
          if (bTot !== aTot) return bTot - aTot;
          return aCode.localeCompare(bCode);
        }

        return aCode.localeCompare(bCode);
      });

      if (typeof document.createDocumentFragment === 'function') {
        const frag = document.createDocumentFragment();
        for (let i = 0; i < sorted.length; i += 1) {
          frag.appendChild(sorted[i]);
        }
        grid.appendChild(frag);
      } else {
        for (let i = 0; i < sorted.length; i += 1) {
          grid.appendChild(sorted[i]);
        }
      }
    }

    function filterCourses() {
      const q = searchInput.value.trim().toLowerCase();
      if (clearBtn) clearBtn.hidden = !q;
      let shown = 0;
      for (let i = 0; i < cards.length; i += 1) {
        const card = cards[i];
        const deptMatch = !deptTabs || activeDept === 'all' || card.getAttribute('data-dept') === activeDept;
        let gradeMatch = true;
        if (shsGradeTabs && activeGrade !== 'all') {
          const grades = (card.getAttribute('data-grades') || '').split(',');
          gradeMatch = grades.indexOf(activeGrade) !== -1;
        }
        let strandMatch = true;
        if (shsStrandTabs && activeStrand !== 'all') {
          const strands = (card.getAttribute('data-strands') || '').split(',');
          if (activeStrand === 'SHARED') {
            strandMatch = strands.indexOf('ALL') !== -1;
          } else {
            strandMatch = strands.indexOf('ALL') !== -1 || strands.indexOf(activeStrand) !== -1;
          }
        }
        const textMatch = !q || (card.getAttribute('data-search') || '').indexOf(q) !== -1;
        const visible = deptMatch && gradeMatch && strandMatch && textMatch;
        card.hidden = !visible;
        if (visible) shown += 1;
      }
      if (shsMatchCount) {
        shsMatchCount.textContent = shown.toLocaleString('en-US') + (shown === 1 ? ' subject' : ' subjects');
      }
      if (emptyEl) emptyEl.hidden = shown > 0;
    }

    searchInput.addEventListener('input', filterCourses);
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        searchInput.value = '';
        filterCourses();
        searchInput.focus();
      });
    }

    if (deptTabs) {
      deptTabs.addEventListener('click', function (e) {
        const tab = e.target.closest('.dept-tab');
        if (!tab) return;
        activeDept = tab.getAttribute('data-dept') || 'all';
        deptTabs.querySelectorAll('.dept-tab').forEach(function (t) {
          t.classList.toggle('active', t === tab);
        });
        filterCourses();
      });
    }

    if (sortTabs) {
      sortTabs.addEventListener('click', function (e) {
        const pill = e && e.target && typeof e.target.closest === 'function'
          ? (e.target.closest('.dir-sort-pill') || e.target.closest('[data-sort]'))
          : null;
        if (!pill) return;
        const mode = pill.getAttribute('data-sort') || 'az';
        const buttons = typeof sortTabs.querySelectorAll === 'function'
          ? sortTabs.querySelectorAll('.dir-sort-pill')
          : [];
        for (let i = 0; i < buttons.length; i += 1) {
          const btn = buttons[i];
          const isActive = btn === pill;
          if (btn.classList && typeof btn.classList.toggle === 'function') {
            btn.classList.toggle('active', isActive);
          }
          if (typeof btn.setAttribute === 'function') {
            btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
          }
        }
        sortCourses(mode);
        filterCourses();
      });
    }

    if (shsGradeTabs) {
      shsGradeTabs.addEventListener('click', function (e) {
        const pill = e.target.closest('[data-shs-grade]');
        if (!pill) return;
        activeGrade = pill.getAttribute('data-shs-grade') || 'all';
        shsGradeTabs.querySelectorAll('[data-shs-grade]').forEach(function (b) {
          const on = b === pill;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        filterCourses();
      });
    }

    if (shsStrandTabs) {
      shsStrandTabs.addEventListener('click', function (e) {
        const pill = e.target.closest('[data-shs-strand]');
        if (!pill) return;
        activeStrand = pill.getAttribute('data-shs-strand') || 'all';
        shsStrandTabs.querySelectorAll('[data-shs-strand]').forEach(function (b) {
          const on = b === pill;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        filterCourses();
      });
    }

    const params = new URLSearchParams(window.location.search);
    const initialQ = params.get('q');
    const initialGrade = params.get('grade');
    const initialStrand = params.get('strand');
    let needsFilter = false;
    if (initialQ) {
      searchInput.value = initialQ;
      needsFilter = true;
    }
    if (shsGradeTabs && initialGrade) {
      const targetGrade = shsGradeTabs.querySelector('[data-shs-grade="' + initialGrade.replace(/"/g, '') + '"]');
      if (targetGrade) {
        activeGrade = targetGrade.getAttribute('data-shs-grade') || 'all';
        shsGradeTabs.querySelectorAll('[data-shs-grade]').forEach(function (b) {
          const on = b === targetGrade;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        needsFilter = true;
      }
    }
    if (shsStrandTabs && initialStrand) {
      const cleanStrand = initialStrand.trim().toUpperCase();
      const targetStrand = shsStrandTabs.querySelector('[data-shs-strand="' + cleanStrand.replace(/"/g, '') + '"]');
      if (targetStrand) {
        activeStrand = targetStrand.getAttribute('data-shs-strand') || 'all';
        shsStrandTabs.querySelectorAll('[data-shs-strand]').forEach(function (b) {
          const on = b === targetStrand;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        needsFilter = true;
      }
    }
    if (needsFilter) {
      filterCourses();
    }
    return;
  }

  // --- Course Detail Page (/courses/<dept>/<slug>) ---
  if (pageType === 'course-detail') {
    const searchInput = document.getElementById('courseQaSearch');
    const clearBtn = document.getElementById('clearSearchBtn');
    const countEl = document.getElementById('qaMatchCount');
    const noMatch = document.getElementById('noMatchState');
    const qaList = document.getElementById('qaList');
    if (!searchInput || !qaList) return;

    const paginatedCode = document.body.getAttribute('data-paginated-course');

    // Copy answer & 1-click Discuss button delegation (works for both static, unanswered, and paginated cards)
    function handleQaActionClick(e) {
      const discussBtn = e.target.closest('.qa-discuss-btn');
      if (discussBtn) {
        const ref = discussBtn.getAttribute('data-discuss-ref') || '';
        if (ref) {
          try {
            window.dispatchEvent(new CustomEvent('amaes:discuss-question', { detail: { ref: ref } }));
          } catch (_) {}
        }
        return;
      }
      const btn = e.target.closest('.qa-copy-btn');
      if (!btn) return;
      let text = btn.getAttribute('data-copy') || '';
      if (!text) {
        const row = btn.closest('.qa-answer-row');
        const strong = row ? row.querySelector('strong') : null;
        text = strong ? strong.textContent : '';
      }
      copyText(text, function () {
        btn.textContent = 'Copied';
        setTimeout(function () { btn.textContent = 'Copy'; }, 1400);
      });
    }
    qaList.addEventListener('click', handleQaActionClick);
    const qaUnansweredHost = document.getElementById('qaUnansweredList');
    if (qaUnansweredHost) {
      qaUnansweredHost.addEventListener('click', handleQaActionClick);
    }

    function flashAndScrollCard(el) {
      if (!el) return;
      el.hidden = false;
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(function () {
          if (el.isConnected && !el.hidden) {
            try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
          }
        }, 220);
      } catch (_) {
        el.scrollIntoView();
      }
      el.classList.remove('is-jump-highlight');
      void el.offsetWidth;
      el.classList.add('is-jump-highlight');
      setTimeout(function () {
        el.classList.remove('is-jump-highlight');
      }, 2800);
    }

    const copyPageBtn = document.getElementById('copyPageLinkBtn');
    const canonicalUrl = document.body.getAttribute('data-canonical-url') || window.location.href;
    if (copyPageBtn) {
      copyPageBtn.addEventListener('click', function () {
        copyText(canonicalUrl, function () {
          copyPageBtn.textContent = 'Link Copied';
          setTimeout(function () { copyPageBtn.textContent = 'Copy Link'; }, 1500);
        });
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

    // --- Paginated JSON-Backed Course Mode (UNCATEGORIZED) ---
    if (paginatedCode) {
      const pageSize = parseInt(document.body.getAttribute('data-page-size') || '100', 10) || 100;
      const initialPage = parseInt(document.body.getAttribute('data-initial-page') || '1', 10) || 1;
      const isFile = window.location.protocol === 'file:';
      const jsonUrl = isFile
        ? (document.body.getAttribute('data-local-course-json') || '../../data/courses/' + paginatedCode + '.json')
        : (document.body.getAttribute('data-course-json') || '/data/courses/' + paginatedCode + '.json');

      const paginationBar = document.getElementById('qaPaginationBar');
      const pageStatusEl = document.getElementById('qaPageStatus');
      const prevBtn = document.getElementById('qaPrevPageBtn');
      const nextBtn = document.getElementById('qaNextPageBtn');
      const showMoreBtn = document.getElementById('qaShowMoreBtn');

      const controller = createPaginatedController({
        pageSize: pageSize,
        initialPage: initialPage,
        qaList: qaList,
        countEl: countEl,
        noMatch: noMatch,
        paginationBar: paginationBar,
        pageStatusEl: pageStatusEl,
        prevBtn: prevBtn,
        nextBtn: nextBtn,
        showMoreBtn: showMoreBtn
      });

      let loadedFullJson = false;
      let debounceTimer = null;

      function handleSearchInput() {
        const val = searchInput.value.trim();
        if (clearBtn) clearBtn.hidden = !val;
        if (loadedFullJson) {
          controller.applyFilter(val);
        }
      }

      searchInput.addEventListener('input', function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(handleSearchInput, 90);
      });

      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          clearTimeout(debounceTimer);
          searchInput.value = '';
          handleSearchInput();
          searchInput.focus();
        });
      }

      if (prevBtn) {
        prevBtn.addEventListener('click', function () {
          if (loadedFullJson && controller.prevPage()) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        });
      }
      if (nextBtn) {
        nextBtn.addEventListener('click', function () {
          if (loadedFullJson && controller.nextPage()) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        });
      }
      if (showMoreBtn) {
        showMoreBtn.addEventListener('click', function () {
          if (loadedFullJson) controller.showMore();
        });
      }

      const initialQuery = new URLSearchParams(window.location.search).get('q');
      if (initialQuery) {
        searchInput.value = initialQuery;
        if (clearBtn) clearBtn.hidden = false;
      }

      function jumpPaginatedHash(rawHash) {
        const m = String(rawHash || '').match(/^#q-(u?)(\d+)$/i);
        if (!m) return false;
        const isUnanswered = Boolean(m[1]);
        const num = parseInt(m[2], 10);
        if (!Number.isFinite(num) || num < 1) return false;
        try { window.dispatchEvent(new CustomEvent('amaes:show-questions')); } catch (_) {}
        if (isUnanswered) {
          const el = document.getElementById('q-u' + num);
          if (el) {
            flashAndScrollCard(el);
            return true;
          }
          return false;
        }
        const existing = document.getElementById('q-' + num);
        if (existing) {
          flashAndScrollCard(existing);
          return true;
        }
        if (loadedFullJson) {
          if (searchInput.value) {
            searchInput.value = '';
            if (clearBtn) clearBtn.hidden = true;
          }
          const card = controller.jumpToNumber(num);
          if (card) {
            flashAndScrollCard(card);
            return true;
          }
        }
        return false;
      }

      window.addEventListener('hashchange', function () {
        jumpPaginatedHash(window.location.hash);
      });
      window.addEventListener('amaes:jump-question', function (ev) {
        const h = ev && ev.detail && ev.detail.hash ? ev.detail.hash : '';
        if (h) {
          try { window.history.replaceState(null, '', h); } catch (_) {}
          jumpPaginatedHash(h);
        }
      });

      fetch(jsonUrl, { cache: 'no-cache', headers: { Accept: 'application/json' } })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) {
          loadedFullJson = true;
          const items = Array.isArray(data && data.questions) ? data.questions : [];
          controller.setItems(items);
          if (searchInput.value.trim()) {
            controller.applyFilter(searchInput.value);
          }
          if (/^#q-u?\d+$/i.test(window.location.hash || '')) {
            jumpPaginatedHash(window.location.hash);
          }
        })
        .catch(function () {
          if (pageStatusEl) {
            pageStatusEl.textContent = 'Showing initial static preview (could not load full archive JSON).';
          }
          if (nextBtn) nextBtn.disabled = true;
          if (showMoreBtn) showMoreBtn.hidden = true;
        });

      return;
    }

    // --- Standard Static Course Detail Mode ---
    const unansweredSection = document.getElementById('qaUnansweredList');
    const statusFiltersEl = document.getElementById('qaStatusFilters');
    const typeFiltersEl = document.getElementById('qaTypeFilters');
    const answerCards = Array.from(qaList.querySelectorAll('.qa-card'));
    const unansweredCards = unansweredSection
      ? Array.from(unansweredSection.querySelectorAll('.qa-unanswered-card'))
      : Array.from(document.querySelectorAll('.qa-unanswered-card'));
    const cards = answerCards.concat(unansweredCards);
    const total = cards.length;
    const defaultCountText = countEl && countEl.textContent ? countEl.textContent : (total.toLocaleString() + ' questions');
    let activeStatus = 'all';
    let activeQType = 'all';
    let searchIndex = null;
    let debounceTimer = null;

    function ensureSearchIndex() {
      if (searchIndex) return searchIndex;
      searchIndex = new Array(total);
      for (let i = 0; i < total; i += 1) {
        const qEl = cards[i].querySelector('.qa-question');
        const aEl = cards[i].querySelector('.qa-answer-text');
        const wEl = cards[i].querySelector('.qa-wrong-row');
        const rEl = cards[i].querySelector('.qa-remaining-row');
        const cEl = cards[i].querySelector('.qa-choices');
        searchIndex[i] = [
          qEl ? qEl.textContent : '',
          aEl ? aEl.textContent : '',
          wEl ? wEl.textContent : '',
          rEl ? rEl.textContent : '',
          cEl ? cEl.textContent : ''
        ].join(' ').toLowerCase();
      }
      return searchIndex;
    }

    function matchesCardFilters(card) {
      if (activeStatus !== 'all') {
        const st = card.getAttribute('data-status') || '';
        if (activeStatus === 'broken') {
          if (card.getAttribute('data-broken') !== 'true') return false;
        } else if (st !== activeStatus) {
          return false;
        }
      }
      if (activeQType !== 'all') {
        if ((card.getAttribute('data-qtype') || '') !== activeQType) return false;
      }
      return true;
    }

    function applyFilter() {
      const q = searchInput.value.trim().toLowerCase();
      if (clearBtn) clearBtn.hidden = !q;
      const idx = q ? ensureSearchIndex() : null;
      const hasAnyFilter = Boolean(q || activeStatus !== 'all' || activeQType !== 'all');
      let matched = 0;
      let matchedAnswers = 0;
      let matchedUnanswered = 0;

      for (let i = 0; i < total; i += 1) {
        const hit = matchesCardFilters(cards[i]) && (!q || idx[i].indexOf(q) !== -1);
        cards[i].hidden = !hit;
        if (hit) {
          matched += 1;
          if (i < answerCards.length) matchedAnswers += 1;
          else matchedUnanswered += 1;
        }
      }

      qaList.hidden = answerCards.length > 0 && matchedAnswers === 0;
      if (unansweredSection) {
        unansweredSection.hidden = unansweredCards.length > 0 && matchedUnanswered === 0;
      }

      if (countEl) {
        countEl.textContent = hasAnyFilter
          ? matched.toLocaleString() + ' of ' + total.toLocaleString() + ' matches'
          : defaultCountText;
      }
      if (noMatch) noMatch.hidden = matched > 0;
    }

    if (statusFiltersEl) {
      statusFiltersEl.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-qa-status]');
        if (!btn) return;
        activeStatus = btn.getAttribute('data-qa-status') || 'all';
        statusFiltersEl.querySelectorAll('[data-qa-status]').forEach(function (b) {
          const isOn = b === btn;
          b.classList.toggle('active', isOn);
          b.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        });
        applyFilter();
      });
    }

    if (typeFiltersEl) {
      typeFiltersEl.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-qa-type]');
        if (!btn) return;
        activeQType = btn.getAttribute('data-qa-type') || 'all';
        typeFiltersEl.querySelectorAll('[data-qa-type]').forEach(function (b) {
          const isOn = b === btn;
          b.classList.toggle('active', isOn);
          b.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        });
        applyFilter();
      });
    }

    searchInput.addEventListener('input', function () {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(applyFilter, 120);
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        clearTimeout(debounceTimer);
        searchInput.value = '';
        applyFilter();
        searchInput.focus();
      });
    }

    const urlParams = new URLSearchParams(window.location.search);
    const initialQuery = urlParams.get('q');
    const initialStatus = (urlParams.get('status') || '').trim().toLowerCase();
    const initialType = (urlParams.get('type') || '').trim().toLowerCase();
    let shouldApplyInitial = false;
    if (initialQuery) {
      searchInput.value = initialQuery;
      shouldApplyInitial = true;
    }
    if (initialStatus && statusFiltersEl) {
      const targetBtn = statusFiltersEl.querySelector('[data-qa-status="' + initialStatus.replace(/[^a-z]/g, '') + '"]');
      if (targetBtn) {
        activeStatus = targetBtn.getAttribute('data-qa-status') || 'all';
        statusFiltersEl.querySelectorAll('[data-qa-status]').forEach(function (b) {
          const isOn = b === targetBtn;
          b.classList.toggle('active', isOn);
          b.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        });
        shouldApplyInitial = true;
      }
    }
    if (initialType && typeFiltersEl) {
      const targetBtn = typeFiltersEl.querySelector('[data-qa-type="' + initialType.replace(/[^a-z]/g, '') + '"]');
      if (targetBtn) {
        activeQType = targetBtn.getAttribute('data-qa-type') || 'all';
        typeFiltersEl.querySelectorAll('[data-qa-type]').forEach(function (b) {
          const isOn = b === targetBtn;
          b.classList.toggle('active', isOn);
          b.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        });
        shouldApplyInitial = true;
      }
    }
    if (shouldApplyInitial) {
      applyFilter();
    }

    function jumpStaticHash(rawHash) {
      const m = String(rawHash || '').match(/^#q-(u?)(\d+)$/i);
      if (!m) return false;
      const targetId = 'q-' + (m[1] ? 'u' : '') + parseInt(m[2], 10);
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return false;
      try { window.dispatchEvent(new CustomEvent('amaes:show-questions')); } catch (_) {}
      if (targetEl.hidden || qaList.hidden || (unansweredSection && unansweredSection.hidden && m[1])) {
        searchInput.value = '';
        activeStatus = 'all';
        activeQType = 'all';
        if (statusFiltersEl) {
          statusFiltersEl.querySelectorAll('[data-qa-status]').forEach(function (b) {
            const on = b.getAttribute('data-qa-status') === 'all';
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        }
        if (typeFiltersEl) {
          typeFiltersEl.querySelectorAll('[data-qa-type]').forEach(function (b) {
            const on = b.getAttribute('data-qa-type') === 'all';
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
        }
        applyFilter();
      }
      setTimeout(function () { flashAndScrollCard(targetEl); }, 40);
      return true;
    }

    window.addEventListener('hashchange', function () {
      jumpStaticHash(window.location.hash);
    });
    window.addEventListener('amaes:jump-question', function (ev) {
      const h = ev && ev.detail && ev.detail.hash ? ev.detail.hash : '';
      if (h) {
        try { window.history.replaceState(null, '', h); } catch (_) {}
        jumpStaticHash(h);
      }
    });
    if (/^#q-u?\d+$/i.test(window.location.hash || '')) {
      jumpStaticHash(window.location.hash);
    }
  }
}());
