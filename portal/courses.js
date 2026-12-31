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

  function classifyQuestionType(q) {
    const ans = String((q && q.answer) || '').trim().toLowerCase();
    const choices = Array.isArray(q && q.choices) ? q.choices : [];
    const normChoices = choices.map(function (c) { return String(c || '').trim().toLowerCase(); }).filter(Boolean);
    const isTfChoices = normChoices.length === 2 && normChoices.indexOf('true') !== -1 && normChoices.indexOf('false') !== -1;
    const isTf = ans === 'true' || ans === 'false' || isTfChoices;
    if (isTf) return 'tf';
    if (choices.length >= 2) return 'mc';
    return 'short';
  }

  function renderPaginatedCard(q, absoluteIndex, courseCode) {
    const code = String(courseCode || 'UNCATEGORIZED');
    const isUncat = code === 'UNCATEGORIZED';
    const card = document.createElement('article');
    card.className = 'qa-card';
    card.id = 'q-' + (absoluteIndex + 1);
    card.setAttribute('data-status', q.verified ? 'verified' : 'unverified');
    card.setAttribute('data-qtype', classifyQuestionType(q));

    const top = document.createElement('div');
    top.className = 'qa-card-top';

    const num = document.createElement('span');
    num.className = 'qa-num';
    num.textContent = '#' + (absoluteIndex + 1);

    const badges = document.createElement('div');
    badges.className = 'qa-badges';

    const mainBadge = document.createElement('span');
    mainBadge.className = q.verified ? 'qa-badge is-verified' : 'qa-badge is-unverified';
    mainBadge.textContent = q.verified ? 'Verified' : (isUncat ? 'Uncategorized (Unverified)' : 'Unverified');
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
    discussBtn.setAttribute('data-discuss-ref', code + '#' + (absoluteIndex + 1));
    discussBtn.title = 'Discuss or report this question';
    discussBtn.textContent = 'Discuss';

    rowActions.appendChild(copyBtn);
    rowActions.appendChild(discussBtn);
    ansRow.appendChild(ansBox);
    ansRow.appendChild(rowActions);

    card.appendChild(top);
    card.appendChild(qEl);
    card.appendChild(ansRow);

    if (Array.isArray(q.choices) && q.choices.length > 1) {
      const choicesDetails = document.createElement('details');
      choicesDetails.className = 'qa-choices-details';
      const choicesSummary = document.createElement('summary');
      choicesSummary.textContent = 'Show choices (' + q.choices.length + ')';
      const choicesWrap = document.createElement('div');
      choicesWrap.className = 'qa-choices';
      const ansLower = ansText.toLowerCase();
      for (let c = 0; c < q.choices.length; c += 1) {
        const ch = String(q.choices[c] || '');
        const pill = document.createElement('span');
        pill.className = 'qa-choice' + (ch.toLowerCase() === ansLower ? ' is-correct' : '');
        pill.textContent = ch;
        choicesWrap.appendChild(pill);
      }
      choicesDetails.appendChild(choicesSummary);
      choicesDetails.appendChild(choicesWrap);
      card.appendChild(choicesDetails);
    }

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
    const courseCode = String(options.courseCode || 'UNCATEGORIZED');
    const qaList = options.qaList;
    const countEl = options.countEl;
    const noMatch = options.noMatch;
    const paginationBar = options.paginationBar;
    const pageStatusEl = options.pageStatusEl;
    const prevBtn = options.prevBtn;
    const nextBtn = options.nextBtn;
    const showMoreBtn = options.showMoreBtn;
    const onAfterRender = typeof options.onAfterRender === 'function' ? options.onAfterRender : null;

    let allItems = [];
    let searchBlobs = [];
    let itemTypes = [];
    let filteredIndices = [];
    let currentPage = initialPage;
    let visibleCount = pageSize;
    let currentQuery = '';
    let currentStatus = 'all';
    let currentQType = 'all';

    function setItems(items) {
      allItems = Array.isArray(items) ? items : [];
      searchBlobs = new Array(allItems.length);
      itemTypes = new Array(allItems.length);
      for (let i = 0; i < allItems.length; i += 1) {
        const it = allItems[i];
        const choicesStr = Array.isArray(it.choices) ? (' ' + it.choices.join(' ')) : '';
        searchBlobs[i] = (String(it.question || '') + ' ' + String(it.answer || '') + choicesStr).toLowerCase();
        itemTypes[i] = classifyQuestionType(it);
      }
      applyFilter(currentQuery, { preservePage: !currentQuery && currentStatus === 'all' && currentQType === 'all' });
    }

    function renderSlice(renderAll) {
      const totalMatched = filteredIndices.length;
      const totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
      if (currentPage > totalPages) currentPage = totalPages;
      if (currentPage < 1) currentPage = 1;

      const startIdx = renderAll ? 0 : (currentPage - 1) * pageSize;
      const endIdx = renderAll ? totalMatched : Math.min(totalMatched, startIdx + visibleCount);

      qaList.textContent = '';

      if (totalMatched === 0) {
        if (noMatch && !onAfterRender) noMatch.hidden = false;
        if (paginationBar) paginationBar.hidden = true;
        if (countEl && !onAfterRender) {
          countEl.textContent = '0 of ' + allItems.length.toLocaleString() + ' matches';
        }
        const emptyRes = { rendered: 0, totalMatched: 0, currentPage: 1, totalPages: 1 };
        if (onAfterRender) onAfterRender(emptyRes);
        return emptyRes;
      }

      if (noMatch && !onAfterRender) noMatch.hidden = true;

      const frag = document.createDocumentFragment();
      for (let i = startIdx; i < endIdx; i += 1) {
        const itemIdx = filteredIndices[i];
        frag.appendChild(renderPaginatedCard(allItems[itemIdx], itemIdx, courseCode));
      }
      qaList.appendChild(frag);

      const rangeText = (startIdx + 1).toLocaleString() + '-' + endIdx.toLocaleString();
      const hasAnyFilter = Boolean(currentQuery || currentStatus !== 'all' || currentQType !== 'all');
      if (countEl && !onAfterRender) {
        countEl.textContent = hasAnyFilter
          ? 'Showing ' + rangeText + ' of ' + totalMatched.toLocaleString() + ' matches'
          : 'Showing ' + rangeText + ' of ' + totalMatched.toLocaleString() + ' entries';
      }

      if (paginationBar) {
        paginationBar.hidden = renderAll || (totalMatched <= pageSize && endIdx >= totalMatched);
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

      const res = { rendered: endIdx - startIdx, totalMatched: totalMatched, currentPage: currentPage, totalPages: totalPages, rangeText: rangeText };
      if (onAfterRender) onAfterRender(res);
      return res;
    }

    function applyFilter(rawQuery, filterOpts) {
      currentQuery = String(rawQuery || '').trim().toLowerCase();
      if (filterOpts && typeof filterOpts.status === 'string') {
        currentStatus = filterOpts.status;
      }
      if (filterOpts && typeof filterOpts.qtype === 'string') {
        currentQType = filterOpts.qtype;
      }
      if (!(filterOpts && filterOpts.preservePage)) {
        currentPage = 1;
      }
      visibleCount = pageSize;
      filteredIndices = [];
      if (currentStatus === 'unanswered' || currentStatus === 'broken') {
        return renderSlice(false);
      }
      for (let i = 0; i < allItems.length; i += 1) {
        if (currentStatus === 'verified' && !allItems[i].verified) continue;
        if (currentStatus === 'unverified' && allItems[i].verified) continue;
        if (currentQType !== 'all' && itemTypes[i] !== currentQType) continue;
        if (!currentQuery || searchBlobs[i].indexOf(currentQuery) !== -1) {
          filteredIndices.push(i);
        }
      }
      return renderSlice(false);
    }

    function nextPage() {
      const totalPages = Math.max(1, Math.ceil(filteredIndices.length / pageSize));
      const pagesCovered = Math.max(1, Math.ceil(visibleCount / pageSize));
      if (currentPage + pagesCovered - 1 < totalPages) {
        currentPage = Math.min(totalPages, currentPage + pagesCovered);
        visibleCount = pageSize;
        return renderSlice(false);
      }
      return null;
    }

    function prevPage() {
      if (currentPage > 1) {
        currentPage -= 1;
        visibleCount = pageSize;
        return renderSlice(false);
      }
      return null;
    }

    function showMore() {
      const startIdx = (currentPage - 1) * pageSize;
      if (startIdx + visibleCount < filteredIndices.length) {
        visibleCount += pageSize;
        return renderSlice(false);
      }
      return null;
    }

    function jumpToNumber(num) {
      const targetNum = Math.floor(Number(num));
      if (!Number.isFinite(targetNum) || targetNum < 1 || targetNum > allItems.length) return null;
      if (currentQuery || currentStatus !== 'all' || currentQType !== 'all') {
        currentQuery = '';
        currentStatus = 'all';
        currentQType = 'all';
        filteredIndices = [];
        for (let i = 0; i < allItems.length; i += 1) filteredIndices.push(i);
      }
      currentPage = Math.ceil(targetNum / pageSize);
      visibleCount = pageSize;
      renderSlice(false);
      return qaList ? qaList.querySelector('#q-' + targetNum) : null;
    }

    function renderAllForPrint() {
      return renderSlice(true);
    }

    function restoreAfterPrint() {
      return renderSlice(false);
    }

    return {
      setItems: setItems,
      applyFilter: applyFilter,
      nextPage: nextPage,
      prevPage: prevPage,
      showMore: showMore,
      jumpToNumber: jumpToNumber,
      renderAllForPrint: renderAllForPrint,
      restoreAfterPrint: restoreAfterPrint,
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

  const RELAY_BASE_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
  const COURSE_USEFUL_STORAGE_KEY = 'amaes_course_useful_v1';
  const COURSE_USEFUL_DISMISS_SESSION_KEY = 'amaes_course_useful_dismissed_v1';

  function initCourseUsefulnessWidget(widgetEl, fetchImpl) {
    if (!widgetEl) return null;
    const courseCode = String(widgetEl.getAttribute('data-course-code') || '').trim().toUpperCase();
    if (!courseCode) return null;
    const yesBtn = widgetEl.querySelector('[data-useful-choice="yes"]');
    const noBtn = widgetEl.querySelector('[data-useful-choice="no"]');
    const dismissBtn = widgetEl.querySelector('[data-useful-dismiss]');
    const summaryEl = widgetEl.querySelector('#courseUsefulnessSummary') || widgetEl.querySelector('.course-usefulness-note');
    const statusEl = widgetEl.querySelector('#courseUsefulnessStatus') || widgetEl.querySelector('.course-usefulness-status');
    const doFetch = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (!yesBtn || !noBtn) return null;

    function readMap() {
      try {
        const raw = localStorage.getItem(COURSE_USEFUL_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch (_) {
        return {};
      }
    }

    function writeChoice(choice) {
      try {
        const map = readMap();
        map[courseCode] = choice;
        localStorage.setItem(COURSE_USEFUL_STORAGE_KEY, JSON.stringify(map));
      } catch (_) {}
    }

    function isDismissedInSession() {
      try {
        const raw = sessionStorage.getItem(COURSE_USEFUL_DISMISS_SESSION_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return Boolean(parsed && typeof parsed === 'object' && parsed[courseCode]);
      } catch (_) {
        return false;
      }
    }

    function markDismissedInSession() {
      try {
        const raw = sessionStorage.getItem(COURSE_USEFUL_DISMISS_SESSION_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        const map = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        map[courseCode] = 1;
        sessionStorage.setItem(COURSE_USEFUL_DISMISS_SESSION_KEY, JSON.stringify(map));
      } catch (_) {}
    }

    function shouldStayHidden() {
      const saved = readMap()[courseCode];
      return saved === 'yes' || saved === 'no' || isDismissedInSession();
    }

    if (dismissBtn) {
      dismissBtn.addEventListener('click', function () {
        markDismissedInSession();
        widgetEl.hidden = true;
      });
    }

    function updateSummaryText(yesCount, noCount) {
      if (!summaryEl) return;
      const total = Number(yesCount || 0) + Number(noCount || 0);
      if (total > 0) {
        const pct = Math.round((Number(yesCount || 0) / total) * 100);
        summaryEl.textContent = pct + '% found this useful (' + total.toLocaleString('en-US') + ')';
        summaryEl.hidden = false;
      }
    }

    function applyRecordedState(choice, autoHide) {
      yesBtn.disabled = true;
      noBtn.disabled = true;
      yesBtn.setAttribute('aria-pressed', choice === 'yes' ? 'true' : 'false');
      noBtn.setAttribute('aria-pressed', choice === 'no' ? 'true' : 'false');
      yesBtn.classList.toggle('active', choice === 'yes');
      noBtn.classList.toggle('active', choice === 'no');
      if (statusEl) {
        statusEl.classList.remove('is-err');
        statusEl.classList.add('is-ok');
        statusEl.textContent = 'Thanks — your feedback for ' + courseCode + ' was recorded.';
        statusEl.hidden = false;
      }
      if (autoHide && typeof setTimeout === 'function') {
        setTimeout(function () {
          widgetEl.hidden = true;
        }, 2200);
      }
    }

    // Never show again on a course the user already rated or dismissed this session
    const existing = readMap()[courseCode];
    if (existing === 'yes' || existing === 'no') {
      applyRecordedState(existing, false);
      widgetEl.hidden = true;
    } else if (isDismissedInSession()) {
      widgetEl.hidden = true;
    } else if (typeof document !== 'undefined' && typeof document.getElementById === 'function' && document.getElementById('amaesStorageNotice')) {
      // Wait until the first-visit browser storage notice closes so bottom bars never overlap
      widgetEl.hidden = true;
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('amaes:storage-notice-opened', function () {
        widgetEl.hidden = true;
      });
      window.addEventListener('amaes:storage-notice-closed', function () {
        if (!shouldStayHidden()) {
          widgetEl.hidden = false;
        }
      });
    }

    // Hydrate live aggregate per-course usefulness count when online
    if (!shouldStayHidden() && typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.getRatingsSummary === 'function') {
      window.amaesPortal.getRatingsSummary(false).then(function (summary) {
        const rec = summary && summary.courses && summary.courses[courseCode];
        if (rec) updateSummaryText(rec.yes, rec.no);
      }).catch(function () {});
    }

    let inFlight = false;

    function submitChoice(choice) {
      if (inFlight) return Promise.resolve();
      const saved = readMap()[courseCode];
      if (saved === 'yes' || saved === 'no') {
        applyRecordedState(saved, false);
        widgetEl.hidden = true;
        return Promise.resolve();
      }
      if (!doFetch || (typeof window !== 'undefined' && window.location && window.location.protocol === 'file:')) {
        if (statusEl) {
          statusEl.classList.remove('is-ok');
          statusEl.classList.add('is-err');
          statusEl.textContent = 'Feedback requires the online portal connection. Please try again online.';
          statusEl.hidden = false;
        }
        return Promise.resolve();
      }

      inFlight = true;
      yesBtn.disabled = true;
      noBtn.disabled = true;
      if (statusEl) {
        statusEl.classList.remove('is-err', 'is-ok');
        statusEl.textContent = 'Saving feedback...';
        statusEl.hidden = false;
      }

      return Promise.resolve()
        .then(function () {
          return doFetch(RELAY_BASE_URL + '/v1/portal/course-usefulness', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ subjectCode: courseCode, useful: choice === 'yes' })
          });
        })
        .then(function (res) {
          if (!res) throw new Error('Network error');
          return res.json().catch(function () { return null; }).then(function (data) {
            if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
            return data;
          });
        })
        .then(function (data) {
          if (!data || data.ok !== true) throw new Error('Invalid response');
          writeChoice(choice);
          if (typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.clearPortalCache === 'function') {
            window.amaesPortal.clearPortalCache('amaes_cache_ratings_v1');
          } else {
            try { localStorage.removeItem('amaes_cache_ratings_v1'); } catch (_) {}
            try { sessionStorage.removeItem('amaes_cache_ratings_v1'); } catch (_) {}
          }
          if (typeof data.yes === 'number' && typeof data.no === 'number') {
            updateSummaryText(data.yes, data.no);
          }
          applyRecordedState(choice, true);
          inFlight = false;
        })
        .catch(function (err) {
          inFlight = false;
          yesBtn.disabled = false;
          noBtn.disabled = false;
          if (statusEl) {
            statusEl.classList.remove('is-ok');
            statusEl.classList.add('is-err');
            statusEl.textContent = (err && err.message && err.message.indexOf('HTTP ') !== 0)
              ? err.message
              : 'Could not save feedback right now. Please try again.';
            statusEl.hidden = false;
          }
        });
    }

    yesBtn.addEventListener('click', function () { submitChoice('yes'); });
    noBtn.addEventListener('click', function () { submitChoice('no'); });

    return { submitChoice: submitChoice };
  }

  if (typeof globalThis !== 'undefined') {
    globalThis.AMAESPortalCourses = {
      renderPaginatedCard: renderPaginatedCard,
      createPaginatedController: createPaginatedController,
      initCourseUsefulnessWidget: initCourseUsefulnessWidget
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
      deptTabs.querySelectorAll('.dept-tab').forEach(function (t) {
        const on = (t.getAttribute('data-dept') || 'all') === activeDept;
        if (!t.getAttribute('role')) t.setAttribute('role', 'tab');
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        if (grid) t.setAttribute('aria-controls', 'courseCardGrid');
      });
      if (typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.bindTablistKeyboard === 'function') {
        window.amaesPortal.bindTablistKeyboard(deptTabs, '.dept-tab');
      }
      deptTabs.addEventListener('click', function (e) {
        const tab = e.target.closest('.dept-tab');
        if (!tab) return;
        activeDept = tab.getAttribute('data-dept') || 'all';
        deptTabs.querySelectorAll('.dept-tab').forEach(function (t) {
          const on = t === tab;
          t.classList.toggle('active', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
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
    const usefulnessWidget = document.getElementById('courseUsefulnessWidget');
    if (usefulnessWidget) {
      initCourseUsefulnessWidget(usefulnessWidget);
    }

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

    // --- Paginated JSON-Backed Course Mode (Heavy Courses & UNCATEGORIZED) ---
    if (paginatedCode) {
      const pageSize = parseInt(document.body.getAttribute('data-page-size') || '100', 10) || 100;
      const initialPage = parseInt(document.body.getAttribute('data-initial-page') || '1', 10) || 1;
      const isFile = window.location.protocol === 'file:';
      const jsonUrl = isFile
        ? (document.body.getAttribute('data-local-course-json') || '../../data/courses/' + paginatedCode + '.json')
        : (document.body.getAttribute('data-course-json') || '/data/courses/' + paginatedCode + '.json');

      const paginationBar = document.getElementById('qaPaginationBar');
      const collapsedNotice = document.getElementById('qaCollapsedNotice');
      const pageStatusEl = document.getElementById('qaPageStatus');
      const prevBtn = document.getElementById('qaPrevPageBtn');
      const nextBtn = document.getElementById('qaNextPageBtn');
      const showMoreBtn = document.getElementById('qaShowMoreBtn');
      const unansweredSection = document.getElementById('qaUnansweredList');
      const statusFiltersEl = document.getElementById('qaStatusFilters');
      const typeFiltersEl = document.getElementById('qaTypeFilters');
      const unansweredCards = unansweredSection
        ? Array.from(unansweredSection.querySelectorAll('.qa-unanswered-card'))
        : Array.from(document.querySelectorAll('.qa-unanswered-card'));
      const unansweredBlobs = unansweredCards.map(function (card) {
        return (card.textContent || '').toLowerCase();
      });

      let activeStatus = 'all';
      let activeQType = 'all';
      let loadedFullJson = false;
      let debounceTimer = null;

      function syncCollapsedNoticeVisibility() {
        if (!collapsedNotice) return;
        const hasFilter = Boolean(searchInput.value.trim() || activeStatus !== 'all' || activeQType !== 'all');
        collapsedNotice.hidden = hasFilter;
      }

      function syncUnansweredCards(queryLower) {
        let matchedUnanswered = 0;
        const allowUnanswered = activeStatus === 'all' || activeStatus === 'unanswered' || activeStatus === 'broken';
        for (let i = 0; i < unansweredCards.length; i += 1) {
          const card = unansweredCards[i];
          let hit = allowUnanswered;
          if (hit && activeStatus === 'broken' && card.getAttribute('data-broken') !== 'true') hit = false;
          if (hit && activeQType !== 'all' && (card.getAttribute('data-qtype') || '') !== activeQType) hit = false;
          if (hit && queryLower && unansweredBlobs[i].indexOf(queryLower) === -1) hit = false;
          card.hidden = !hit;
          if (hit) matchedUnanswered += 1;
        }
        if (unansweredSection) {
          unansweredSection.hidden = unansweredCards.length > 0 && matchedUnanswered === 0;
        }
        return matchedUnanswered;
      }

      const controller = createPaginatedController({
        pageSize: pageSize,
        initialPage: initialPage,
        courseCode: paginatedCode,
        qaList: qaList,
        countEl: countEl,
        noMatch: noMatch,
        paginationBar: paginationBar,
        pageStatusEl: pageStatusEl,
        prevBtn: prevBtn,
        nextBtn: nextBtn,
        showMoreBtn: showMoreBtn,
        onAfterRender: unansweredCards.length > 0 ? function (res) {
          const queryLower = searchInput.value.trim().toLowerCase();
          const matchedUnanswered = syncUnansweredCards(queryLower);
          const totalMatchedAll = res.totalMatched + matchedUnanswered;
          qaList.hidden = res.totalMatched === 0;
          if (noMatch) noMatch.hidden = totalMatchedAll > 0;
          if (countEl) {
            const hasAnyFilter = Boolean(queryLower || activeStatus !== 'all' || activeQType !== 'all');
            if (totalMatchedAll === 0) {
              countEl.textContent = '0 matches';
            } else if (res.totalMatched > 0 && res.rangeText) {
              countEl.textContent = hasAnyFilter
                ? 'Showing ' + res.rangeText + ' of ' + totalMatchedAll.toLocaleString() + ' matches'
                : 'Showing ' + res.rangeText + ' of ' + totalMatchedAll.toLocaleString() + ' entries';
            } else {
              countEl.textContent = totalMatchedAll.toLocaleString() + ' ' + (hasAnyFilter ? 'matches' : 'entries');
            }
          }
        } : null
      });

      function handleSearchInput() {
        const val = searchInput.value.trim();
        if (clearBtn) clearBtn.hidden = !val;
        syncCollapsedNoticeVisibility();
        if (loadedFullJson) {
          controller.applyFilter(val, { status: activeStatus, qtype: activeQType });
        } else if ((val || activeStatus !== 'all' || activeQType !== 'all') && countEl) {
          countEl.textContent = 'Loading all questions to search...';
        }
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
          handleSearchInput();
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
          handleSearchInput();
        });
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

      window.addEventListener('beforeprint', function () {
        if (loadedFullJson) controller.renderAllForPrint();
      });
      window.addEventListener('afterprint', function () {
        if (loadedFullJson) controller.restoreAfterPrint();
      });

      const urlParams = new URLSearchParams(window.location.search);
      const initialQuery = urlParams.get('q');
      const initialStatus = (urlParams.get('status') || '').trim().toLowerCase();
      const initialType = (urlParams.get('type') || '').trim().toLowerCase();
      if (initialQuery) {
        searchInput.value = initialQuery;
        if (clearBtn) clearBtn.hidden = false;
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
        }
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
          if (searchInput.value || activeStatus !== 'all' || activeQType !== 'all') {
            searchInput.value = '';
            activeStatus = 'all';
            activeQType = 'all';
            if (clearBtn) clearBtn.hidden = true;
            syncCollapsedNoticeVisibility();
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
          if (searchInput.value.trim() || activeStatus !== 'all' || activeQType !== 'all') {
            controller.applyFilter(searchInput.value, { status: activeStatus, qtype: activeQType });
          }
          syncCollapsedNoticeVisibility();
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
