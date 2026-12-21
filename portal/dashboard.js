(function () {
  'use strict';

  const RELAY_URL = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
  const DB_RAW_ROOT = 'https://raw.githubusercontent.com/Study-Tool/database/main';
  const DB_RAW_BASE = DB_RAW_ROOT + '/data';
  const DB_BLOB_ROOT = 'https://github.com/Study-Tool/database/blob/main';
  const PAGE_SIZE = 60;
  const versionMeta = document.querySelector('meta[name="amaes-version"]');
  const BUILD_VERSION = (versionMeta && versionMeta.getAttribute('content') || '0.1.12').trim();

  let catalog = [];
  let activeDept = 'ALL';
  let activeCourseCode = '';
  let activeQuestions = [];
  let filteredQuestions = [];
  let visibleLimit = PAGE_SIZE;

  const courseSidebar = document.getElementById('courseSidebar');
  const sidebarToggleBtn = document.getElementById('sidebarToggleBtn');
  const courseListEl = document.getElementById('courseList');
  const catalogCountBadge = document.getElementById('catalogCountBadge');
  const subjectInput = document.getElementById('subjectInput');
  const lookupBtn = document.getElementById('lookupBtn');
  const readerWelcome = document.getElementById('readerWelcome');
  const readerContent = document.getElementById('readerContent');
  const quickPicksEl = document.getElementById('quickPicks');
  const activeCourseDeptEl = document.getElementById('activeCourseDept');
  const activeCourseCodeEl = document.getElementById('activeCourseCode');
  const activeCourseTitleEl = document.getElementById('activeCourseTitle');
  const lookupCountEl = document.getElementById('lookupCount');
  const courseUpdatedAtEl = document.getElementById('courseUpdatedAt');
  const readerPageLink = document.getElementById('readerPageLink');
  const rawJsonLink = document.getElementById('rawJsonLink');
  const copyCourseLinkBtn = document.getElementById('copyCourseLinkBtn');
  const questionSearchInput = document.getElementById('questionSearchInput');
  const verifiedOnlyChk = document.getElementById('verifiedOnlyChk');
  const lookupResultsEl = document.getElementById('lookupResults');
  const loadMoreBar = document.getElementById('loadMoreBar');
  const loadMoreBtn = document.getElementById('loadMoreBtn');
  const showAllBtn = document.getElementById('showAllBtn');

  if (!courseListEl || !subjectInput) return;

  function setSidebarCollapsed(collapsed) {
    if (!courseSidebar || !sidebarToggleBtn) return;
    courseSidebar.classList.toggle('is-collapsed', collapsed);
    sidebarToggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    sidebarToggleBtn.textContent = collapsed ? 'Show courses' : 'Hide courses';
  }

  if (sidebarToggleBtn) {
    sidebarToggleBtn.addEventListener('click', function () {
      const isCollapsed = courseSidebar.classList.contains('is-collapsed');
      setSidebarCollapsed(!isCollapsed);
    });
  }

  function appendLog(msg, tone) {
    const box = document.getElementById('logConsole');
    if (!box) return;
    const row = document.createElement('div');
    row.className = tone ? 'log-row ' + tone : 'log-row';
    row.textContent = '[' + new Date().toLocaleTimeString() + '] ' + msg;
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  function classifyDept(code) {
    const upper = String(code || '').toUpperCase();
    if (/^ITE?/.test(upper)) return 'IT';
    if (/^(CS|COMP)/.test(upper)) return 'CS';
    if (/^(GE|FILI|ETHNS)/.test(upper)) return 'GE';
    if (/^(MATH|NSCI)/.test(upper)) return 'MATH';
    return 'OTHER';
  }

  function deptSlugToCode(slug, courseCode) {
    const map = { it: 'IT', cs: 'CS', ge: 'GE', math: 'MATH', other: 'OTHER' };
    return map[String(slug || '').toLowerCase()] || classifyDept(courseCode);
  }

  function deptLabel(dept) {
    const map = { IT: 'IT / ITE', CS: 'CS / COMP', GE: 'General Ed', MATH: 'Math & Science', OTHER: 'PE / NSTP / Other' };
    return map[dept] || 'Course';
  }

  function getInitialCourseFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const q = (params.get('course') || params.get('subject') || params.get('c') || '').trim().toUpperCase();
    if (/^[A-Z0-9_-]{2,16}$/.test(q)) return q;
    const hash = (window.location.hash || '').replace(/^#/, '').trim().toUpperCase();
    if (/^[A-Z0-9_-]{2,16}$/.test(hash)) return hash;
    const pathMatch = window.location.pathname.match(/\/courses\/([A-Za-z0-9_-]{2,16})\/?$/);
    if (pathMatch) return pathMatch[1].toUpperCase();
    return '';
  }

  function updateUrlForCourse(code) {
    try {
      if (window.location.protocol === 'file:') {
        window.location.hash = code;
      } else {
        const url = new URL(window.location.href);
        url.searchParams.set('course', code);
        window.history.replaceState({ course: code }, '', url.toString());
      }
    } catch (_) {}
  }

  function renderCourseList() {
    const query = subjectInput.value.trim().toLowerCase();
    const verifiedOnly = verifiedOnlyChk ? verifiedOnlyChk.checked : false;
    const matches = catalog.filter(function (c) {
      if (activeDept !== 'ALL' && c.dept !== activeDept) return false;
      if (!query) return true;
      return c.code.toLowerCase().includes(query) || c.title.toLowerCase().includes(query);
    });

    catalogCountBadge.textContent = matches.length + ' / ' + catalog.length;
    courseListEl.innerHTML = '';

    if (matches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No matching courses. Type a valid subject code and click Open to try loading directly.';
      courseListEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    matches.forEach(function (course) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'course-item' + (course.code === activeCourseCode ? ' is-active' : '');
      btn.dataset.code = course.code;

      const top = document.createElement('div');
      top.className = 'course-item-top';
      const codeEl = document.createElement('strong');
      codeEl.textContent = course.code;
      const cntEl = document.createElement('span');
      cntEl.className = 'course-item-count';
      const displayCount = verifiedOnly ? course.verifiedCount : course.totalEntries;
      cntEl.textContent = verifiedOnly
        ? displayCount.toLocaleString() + ' verified'
        : displayCount.toLocaleString() + ' answers';
      top.appendChild(codeEl);
      top.appendChild(cntEl);

      const titleEl = document.createElement('div');
      titleEl.className = 'course-item-title';
      titleEl.textContent = course.title !== course.code ? course.title : 'Verified Moodle Course Bank';

      btn.appendChild(top);
      btn.appendChild(titleEl);
      btn.addEventListener('click', function () {
        loadCourse(course.code, course.title, true);
      });
      frag.appendChild(btn);
    });
    courseListEl.appendChild(frag);
  }

  function renderQuickPicks() {
    quickPicksEl.innerHTML = '';
    const popularCodes = ['IT6205A', 'ITE6200', 'IT6201B', 'CS6204', 'CS6301', 'GE6101', 'IT6224B', 'IT6209'];
    const picks = popularCodes
      .map(function (code) { return catalog.find(function (c) { return c.code === code; }); })
      .filter(Boolean);
    const list = picks.length > 0 ? picks : catalog.slice(0, 8);
    list.forEach(function (c) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'quick-pick-chip';
      chip.textContent = c.code + (c.title !== c.code ? ' · ' + c.title : '');
      chip.addEventListener('click', function () { loadCourse(c.code, c.title, true); });
      quickPicksEl.appendChild(chip);
    });
  }

  function getAnswerText(q) {
    if (typeof q.answer === 'string' && q.answer.trim()) return q.answer.trim();
    if (Array.isArray(q.answers) && q.answers.length > 0) return q.answers.filter(Boolean).join(' | ');
    return '';
  }

  function normalizeOptionKey(value) {
    return String(value || '')
      .trim()
      .replace(/^[a-z]\s*[.)]\s+/i, '')
      .replace(/[\u2010-\u2014\u2212]/g, '-')
      .replace(/\s+/g, ' ')
      .toLowerCase()
      .replace(/[.:?!;,]+$/, '')
      .trim();
  }

  function dedupeChoices(rawChoices, maxItems) {
    const limit = typeof maxItems === 'number' && maxItems > 0 ? maxItems : 6;
    if (!Array.isArray(rawChoices) || rawChoices.length === 0) return [];
    const seen = new Set();
    const clean = [];
    rawChoices.forEach(function (raw) {
      const text = String(raw || '').replace(/^[a-z]\s*[.)]\s+/i, '').trim();
      const key = normalizeOptionKey(text);
      if (text && key && !seen.has(key)) {
        seen.add(key);
        clean.push(text);
      }
    });
    return clean.slice(0, limit);
  }

  function renderQuestions() {
    const qQuery = questionSearchInput.value.trim().toLowerCase();
    const verifiedOnly = verifiedOnlyChk.checked;

    filteredQuestions = activeQuestions.filter(function (q) {
      const ansText = getAnswerText(q);
      const isUnanswered = Boolean(q.isUnanswered) || !ansText;
      if (verifiedOnly && (q.verified === false || isUnanswered)) return false;
      if (!qQuery) return true;
      const qText = String(q.question || '').toLowerCase();
      const aText = ansText.toLowerCase();
      const wText = Array.isArray(q.wrongAnswers) ? q.wrongAnswers.join(' ').toLowerCase() : '';
      return qText.includes(qQuery) || aText.includes(qQuery) || wText.includes(qQuery);
    });

    const totalVerified = activeQuestions.filter(function (q) {
      return q.verified !== false && getAnswerText(q);
    }).length;
    lookupCountEl.textContent =
      'Showing ' +
      Math.min(visibleLimit, filteredQuestions.length).toLocaleString() +
      ' of ' +
      filteredQuestions.length.toLocaleString() +
      ' matching (' +
      totalVerified.toLocaleString() +
      ' verified total)';

    lookupResultsEl.innerHTML = '';

    if (filteredQuestions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = qQuery
        ? 'No questions matched "' + questionSearchInput.value.trim() + '". Try fewer keywords or uncheck Verified only.'
        : 'No verified entries yet for this course. Uncheck Verified only to view study guide and unanswered entries.';
      lookupResultsEl.appendChild(empty);
      loadMoreBar.hidden = true;
      return;
    }

    const frag = document.createDocumentFragment();
    filteredQuestions.slice(0, visibleLimit).forEach(function (q, idx) {
      const ansText = getAnswerText(q);
      const isUnanswered = Boolean(q.isUnanswered) || !ansText;
      const wrongList = Array.isArray(q.wrongAnswers)
        ? q.wrongAnswers.map(function (w) { return String(w || '').trim(); }).filter(Boolean)
        : [];
      const cleanChoices = dedupeChoices(q.choices, isUnanswered ? 8 : 6);
      const wrongKeySet = new Set(wrongList.map(normalizeOptionKey).filter(Boolean));
      const allChoicesWrong = cleanChoices.length >= 2 && cleanChoices.every(function (ch) {
        return wrongKeySet.has(normalizeOptionKey(ch));
      });
      const isAnomalyBroken = String(q.source || '').trim().toLowerCase() === 'anomaly_demoted' &&
        wrongList.length >= Math.max(2, cleanChoices.length);
      const isBrokenKey = isUnanswered && Boolean(q.brokenKey || allChoicesWrong || isAnomalyBroken);

      const card = document.createElement('article');
      card.className = 'qa-card'
        + (isUnanswered ? ' qa-unanswered-card' : '')
        + (isBrokenKey ? ' is-broken-key' : '');

      const top = document.createElement('div');
      top.className = 'qa-card-top';

      const num = document.createElement('span');
      num.className = 'qa-num';
      num.textContent = '#' + (idx + 1);

      const badges = document.createElement('div');
      badges.className = 'qa-badges';

      if (isUnanswered) {
        const unansBadge = document.createElement('span');
        unansBadge.className = 'qa-badge is-unanswered';
        unansBadge.textContent = 'Unanswered';
        badges.appendChild(unansBadge);

        const secBadge = document.createElement('span');
        secBadge.className = isBrokenKey ? 'qa-badge is-broken-key' : 'qa-badge is-known-wrong';
        secBadge.textContent = isBrokenKey ? 'Broken / Updated Key Warning' : 'Known Wrong';
        badges.appendChild(secBadge);
      } else {
        const verBadge = document.createElement('span');
        verBadge.className = q.verified !== false ? 'qa-badge is-verified' : 'qa-badge is-unverified';
        verBadge.textContent = q.verified !== false ? 'Verified' : 'Unverified';
        badges.appendChild(verBadge);

        if (q.confirmations && Number(q.confirmations) > 1) {
          const conf = document.createElement('span');
          conf.className = 'qa-badge is-meta';
          conf.textContent = q.confirmations + 'x confirmed';
          badges.appendChild(conf);
        }
      }

      top.appendChild(num);
      top.appendChild(badges);

      const qText = document.createElement('div');
      qText.className = 'qa-question';
      qText.textContent = String(q.question || '').trim();

      card.appendChild(top);
      card.appendChild(qText);

      if (isUnanswered) {
        if (isBrokenKey) {
          const totalChoices = cleanChoices.length >= 2 ? cleanChoices.length : wrongList.length;
          const callout = document.createElement('div');
          callout.className = 'qa-broken-key-callout';
          callout.textContent = 'All recorded choices (' + totalChoices + ' of ' + totalChoices +
            ') were marked incorrect in past Moodle reviews. The instructor key may be broken or updated; do not rely on elimination alone.';
          card.appendChild(callout);
        }

        if (wrongList.length > 0) {
          const wrongRow = document.createElement('div');
          wrongRow.className = 'qa-wrong-row';
          const wrongLabel = document.createElement('span');
          wrongLabel.className = 'qa-wrong-label';
          wrongLabel.textContent = isBrokenKey ? 'Recorded Wrong Choices' : 'Known Wrong Choices';
          wrongRow.appendChild(wrongLabel);

          const wrongPills = document.createElement('div');
          wrongPills.className = 'qa-wrong-pills';
          wrongList.forEach(function (w) {
            const pill = document.createElement('span');
            pill.className = 'qa-wrong-pill';
            pill.textContent = w;
            wrongPills.appendChild(pill);
          });
          wrongRow.appendChild(wrongPills);
          card.appendChild(wrongRow);
        }

        if (!isBrokenKey && cleanChoices.length > 0) {
          const remaining = cleanChoices.filter(function (ch) {
            return !wrongKeySet.has(normalizeOptionKey(ch));
          });
          if (remaining.length > 0) {
            const remRow = document.createElement('div');
            remRow.className = 'qa-remaining-row';
            const remLabel = document.createElement('span');
            remLabel.className = 'qa-remaining-label';
            remLabel.textContent = 'Remaining Choices (Unverified)';
            remRow.appendChild(remLabel);

            const remPills = document.createElement('div');
            remPills.className = 'qa-wrong-pills';
            remaining.forEach(function (ch) {
              const pill = document.createElement('span');
              pill.className = 'qa-remaining-pill';
              pill.textContent = ch;
              remPills.appendChild(pill);
            });
            remRow.appendChild(remPills);
            card.appendChild(remRow);
          }
        }

        if (!isBrokenKey) {
          const note = document.createElement('p');
          note.className = 'qa-unanswered-note';
          note.textContent = wrongList.length > 0
            ? 'No verified answer yet. Excluded options were marked incorrect in past Moodle reviews; check remaining choices carefully.'
            : 'No verified answer yet.';
          card.appendChild(note);
        }

        frag.appendChild(card);
        return;
      }

      const ansRow = document.createElement('div');
      ansRow.className = 'qa-answer-row';

      const ansBox = document.createElement('div');
      ansBox.className = 'qa-answer-text';
      const ansLabel = document.createElement('span');
      ansLabel.className = 'qa-answer-label';
      ansLabel.textContent = 'Answer: ';
      const ansVal = document.createElement('strong');
      ansVal.textContent = ansText;
      ansBox.appendChild(ansLabel);
      ansBox.appendChild(ansVal);
      ansRow.appendChild(ansBox);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'qa-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(ansText).then(function () {
            copyBtn.textContent = 'Copied';
            setTimeout(function () { copyBtn.textContent = 'Copy'; }, 1500);
          }).catch(function () {});
        }
      });
      ansRow.appendChild(copyBtn);

      card.appendChild(top);
      card.appendChild(qText);
      card.appendChild(ansRow);

      if (cleanChoices.length > 1) {
        const choiceWrap = document.createElement('div');
        choiceWrap.className = 'qa-choices';
        cleanChoices.forEach(function (choice) {
          const pill = document.createElement('span');
          const isCorrect = ansText && choice.toLowerCase() === ansText.toLowerCase();
          pill.className = 'qa-choice' + (isCorrect ? ' is-correct' : '');
          pill.textContent = choice;
          choiceWrap.appendChild(pill);
        });
        card.appendChild(choiceWrap);
      }

      frag.appendChild(card);
    });

    lookupResultsEl.appendChild(frag);
    loadMoreBar.hidden = filteredQuestions.length <= visibleLimit;
    if (!loadMoreBar.hidden) {
      const remaining = filteredQuestions.length - visibleLimit;
      loadMoreBtn.textContent = 'Load ' + Math.min(PAGE_SIZE, remaining) + ' more';
    }
  }

  function normKey(text) {
    return String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function mergeRemoteCourses(rootData, amaData, code) {
    if (rootData && rootData.answerSharingDisabled) return rootData;
    if (!rootData && amaData) {
      const amaQs = Array.isArray(amaData.questions) ? amaData.questions : [];
      return Object.assign({}, amaData, {
        questions: amaQs.map(function (q) {
          return Object.assign({}, q, { verified: false });
        })
      });
    }
    if (!amaData) return rootData;

    const rootQs = Array.isArray(rootData.questions) ? rootData.questions : [];
    const amaQs = Array.isArray(amaData.questions) ? amaData.questions : [];
    const seenQ = new Set();
    const demotedKeys = new Set();
    const wrongAnswersByKey = new Map();
    const merged = [];

    rootQs.forEach(function (q) {
      if (!q || typeof q !== 'object') return;
      const qText = String(q.question || '').trim();
      if (qText) {
        const key = normKey(qText);
        if (String(q.source || '').trim().toLowerCase() === 'anomaly_demoted') {
          demotedKeys.add(key);
        }
        if (Array.isArray(q.wrongAnswers) && q.wrongAnswers.length > 0) {
          let wrongSet = wrongAnswersByKey.get(key);
          if (!wrongSet) {
            wrongSet = new Set();
            wrongAnswersByKey.set(key, wrongSet);
          }
          q.wrongAnswers.forEach(function (w) {
            const nw = normKey(w);
            if (nw) wrongSet.add(nw);
          });
        }
        if (getAnswerText(q) && !seenQ.has(key)) {
          seenQ.add(key);
        }
      }
      merged.push(q);
    });

    amaQs.forEach(function (q) {
      if (!q || typeof q !== 'object') return;
      const qText = String(q.question || '').trim();
      const ansText = getAnswerText(q);
      if (!qText || !ansText) return;
      const key = normKey(qText);
      if (seenQ.has(key) || demotedKeys.has(key)) return;
      const wrongSet = wrongAnswersByKey.get(key);
      if (wrongSet) {
        if (wrongSet.has(normKey(ansText))) return;
        if (Array.isArray(q.answers) && q.answers.some(function (a) { return wrongSet.has(normKey(a)); })) return;
      }
      seenQ.add(key);
      merged.push(Object.assign({}, q, { verified: false }));
    });

    const rootName = String(rootData.subjectName || '').trim();
    const amaName = String(amaData.subjectName || '').trim();
    const resolvedName = (rootName && rootName.toUpperCase() !== code)
      ? rootName
      : (amaName && amaName.toUpperCase() !== code)
      ? amaName
      : (rootName || amaName || code);
    const rootUpdated = String(rootData.updatedAt || '');
    const amaUpdated = String(amaData.updatedAt || '');
    const updatedAt = [rootUpdated, amaUpdated].filter(Boolean).sort().pop() || '';

    return Object.assign({}, rootData, {
      subjectName: resolvedName,
      updatedAt: updatedAt,
      questions: merged
    });
  }

  function rawPathToUrl(base, rawPath) {
    return base + '/' + String(rawPath || '').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
  }

  async function fetchRemoteCourse(code, rawPath, cacheMode) {
    const encoded = encodeURIComponent(code);
    const resolvedPath = rawPath ? String(rawPath).replace(/^\/+/, '') : ('data/' + code + '.json');
    const studyGuideRelPath = 'data/study-guides/' + code + '.json';
    const studyGuideUrl = DB_RAW_BASE + '/study-guides/' + encoded + '.json';

    if (code === 'UNCATEGORIZED') {
      const uncatPath = resolvedPath.indexOf('data/archive/') === 0
        ? resolvedPath
        : 'data/archive/_uncategorized.json';
      const uncatRes = await fetch(rawPathToUrl(DB_RAW_ROOT, uncatPath), { cache: cacheMode });
      if (uncatRes.ok) {
        const uncatData = await uncatRes.json();
        return { data: uncatData, resolvedRawPath: uncatPath };
      }
      return null;
    }

    if (resolvedPath.indexOf('data/study-guides/') === 0) {
      const sgRes = await fetch(rawPathToUrl(DB_RAW_ROOT, resolvedPath), { cache: cacheMode });
      if (sgRes.ok) {
        const sgData = await sgRes.json();
        return { data: mergeRemoteCourses(null, sgData, code), resolvedRawPath: resolvedPath };
      }
      return null;
    }

    let rootData = null;
    try {
      const rootRes = await fetch(rawPathToUrl(DB_RAW_ROOT, resolvedPath), { cache: cacheMode });
      if (rootRes.ok) rootData = await rootRes.json();
    } catch (_) {}

    if (rootData) {
      if (rootData.answerSharingDisabled) {
        return { data: rootData, resolvedRawPath: resolvedPath };
      }
      let sgData = null;
      try {
        const sgRes = await fetch(studyGuideUrl, { cache: cacheMode });
        if (sgRes.ok) sgData = await sgRes.json();
      } catch (_) {}
      return {
        data: mergeRemoteCourses(rootData, sgData, code),
        resolvedRawPath: resolvedPath
      };
    }

    try {
      const fallbackSgRes = await fetch(studyGuideUrl, { cache: cacheMode });
      if (fallbackSgRes.ok) {
        const sgData = await fallbackSgRes.json();
        return {
          data: mergeRemoteCourses(null, sgData, code),
          resolvedRawPath: studyGuideRelPath
        };
      }
    } catch (_) {}

    return null;
  }

  async function fetchCourseJson(code, catalogItem) {
    const encoded = encodeURIComponent(code);
    const sameOriginUrl = window.location.protocol === 'file:'
      ? 'data/courses/' + encoded + '.json'
      : '/data/courses/' + encoded + '.json';
    const rawPath = (catalogItem && catalogItem.rawPath)
      ? String(catalogItem.rawPath).replace(/^\/+/, '')
      : '';
    const preferRemote = Boolean(catalogItem && catalogItem.preferRemote);

    if (preferRemote && window.location.protocol !== 'file:') {
      try {
        const remoteResult = await fetchRemoteCourse(code, rawPath, 'no-cache');
        if (remoteResult) return remoteResult;
      } catch (_) {}
    }

    try {
      const res = await fetch(sameOriginUrl, { cache: 'no-cache' });
      if (res.ok) return { data: await res.json(), resolvedRawPath: rawPath };
    } catch (_) {}

    const fallbackResult = await fetchRemoteCourse(code, rawPath, 'no-store');
    if (fallbackResult) return fallbackResult;
    throw new Error('Course ' + code + ' not found');
  }

  async function loadCourse(rawCode, fallbackTitle, shouldScrollMobile) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{2,16}$/.test(code)) {
      appendLog('Invalid subject code: ' + rawCode, 'is-err');
      return;
    }

    activeCourseCode = code;
    visibleLimit = PAGE_SIZE;
    questionSearchInput.value = '';
    if (code === 'UNCATEGORIZED' && verifiedOnlyChk && verifiedOnlyChk.checked) {
      verifiedOnlyChk.checked = false;
    }
    updateUrlForCourse(code);
    renderCourseList();

    readerWelcome.hidden = true;
    readerContent.hidden = false;

    if (window.innerWidth <= 920) {
      setSidebarCollapsed(true);
      if (shouldScrollMobile) {
        readerContent.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }

    const catalogItem = catalog.find(function (c) { return c.code === code; });
    const titleGuess = fallbackTitle || (catalogItem && catalogItem.title) || code;
    const encoded = encodeURIComponent(code);
    const sameOriginCourseUrl = window.location.protocol === 'file:'
      ? 'data/courses/' + encoded + '.json'
      : '/data/courses/' + encoded + '.json';
    const initialRawPath = (catalogItem && catalogItem.rawPath)
      ? String(catalogItem.rawPath).replace(/^\/+/, '')
      : '';
    activeCourseDeptEl.textContent = deptLabel(classifyDept(code));
    activeCourseCodeEl.textContent = code;
    activeCourseTitleEl.textContent = titleGuess;
    rawJsonLink.href = initialRawPath
      ? rawPathToUrl(DB_BLOB_ROOT, initialRawPath)
      : sameOriginCourseUrl;
    if (readerPageLink) {
      if (catalogItem && catalogItem.canonicalPath) {
        readerPageLink.href = window.location.protocol === 'file:'
          ? 'courses/' + catalogItem.deptSlug + '/' + catalogItem.slug + '.html'
          : catalogItem.canonicalPath;
        readerPageLink.hidden = false;
      } else {
        readerPageLink.hidden = true;
      }
    }

    lookupCountEl.textContent = 'Loading ' + code + '...';
    courseUpdatedAtEl.textContent = '';
    lookupResultsEl.innerHTML = '<div class="empty-state">Loading answers for ' + code + '...</div>';
    loadMoreBar.hidden = true;

    try {
      const fetched = await fetchCourseJson(code, catalogItem);
      const data = fetched.data;
      rawJsonLink.href = fetched.resolvedRawPath
        ? rawPathToUrl(DB_BLOB_ROOT, fetched.resolvedRawPath)
        : sameOriginCourseUrl;
      const resolvedTitle = data.subjectName || titleGuess || code;
      activeCourseTitleEl.textContent = resolvedTitle;
      document.title = code + (resolvedTitle !== code ? ' — ' + resolvedTitle : '') + ' | AMAES Toolkit';

      if (data.updatedAt) {
        const dt = new Date(data.updatedAt);
        if (!Number.isNaN(dt.getTime())) {
          courseUpdatedAtEl.textContent = ' · Updated ' + dt.toLocaleDateString();
        }
      }

      if (data.answerSharingDisabled) {
        activeQuestions = [];
        lookupCountEl.textContent = 'Answer sharing restricted';
        lookupResultsEl.innerHTML = '<div class="empty-state is-warn">Answer sharing is disabled for ' + code + '.</div>';
        appendLog('Course ' + code + ' has answerSharingDisabled=true', 'is-warn');
        return;
      }

      const baseQuestions = Array.isArray(data.questions) ? data.questions.slice() : [];
      const unansweredQuestions = Array.isArray(data.unansweredQuestions) ? data.unansweredQuestions : [];
      if (unansweredQuestions.length > 0) {
        const seenStems = new Set(
          baseQuestions.map(function (q) { return normKey(q && q.question); }).filter(Boolean)
        );
        unansweredQuestions.forEach(function (uq) {
          if (!uq || !uq.question) return;
          const stemKey = normKey(uq.question);
          if (seenStems.has(stemKey)) return;
          seenStems.add(stemKey);
          baseQuestions.push({
            question: uq.question,
            answer: '',
            verified: false,
            isUnanswered: true,
            wrongAnswers: Array.isArray(uq.wrongAnswers) ? uq.wrongAnswers : [],
            choices: Array.isArray(uq.choices) ? uq.choices : [],
            brokenKey: Boolean(uq.brokenKey),
            source: uq.source || 'moodle_review_elimination'
          });
        });
      }
      activeQuestions = baseQuestions;
      renderQuestions();
      appendLog('Loaded ' + activeQuestions.length + ' entries for ' + code, 'is-ok');
    } catch (err) {
      activeQuestions = [];
      lookupCountEl.textContent = 'Unable to load course';
      lookupResultsEl.innerHTML = '<div class="empty-state is-err">' + err.message + '</div>';
      appendLog('Course load failed (' + code + '): ' + err.message, 'is-err');
    }
  }

  async function fetchManifest() {
    const sameOriginUrl = window.location.protocol === 'file:'
      ? 'data/manifest.json'
      : '/data/manifest.json';

    let localManifest = null;
    try {
      const res = await fetch(sameOriginUrl, { cache: 'no-cache' });
      if (res.ok) localManifest = await res.json();
    } catch (_) {}

    if (window.location.protocol !== 'file:') {
      try {
        const remoteRes = await fetch(DB_RAW_BASE + '/manifest.json', { cache: 'no-cache' });
        if (remoteRes.ok) {
          const remoteManifest = await remoteRes.json();
          const localAt = String(localManifest && localManifest.generatedAt || '');
          const remoteAt = String(remoteManifest && remoteManifest.generatedAt || '');
          if (!localManifest || (remoteAt && remoteAt > localAt)) {
            const localShaByCode = new Map(
              ((localManifest && localManifest.courses) || []).map(function (c) {
                return [String(c.code || '').toUpperCase(), c.sha256 || ''];
              })
            );
            (remoteManifest.courses || []).forEach(function (c) {
              const code = String(c.code || '').toUpperCase();
              c.preferRemote = !localManifest || (c.sha256 && localShaByCode.get(code) !== c.sha256);
            });
            return remoteManifest;
          }
        }
      } catch (_) {}
    }

    if (localManifest) return localManifest;
    throw new Error('Manifest unavailable');
  }

  async function loadCatalog() {
    try {
      const manifest = await fetchManifest();
      const rawCourses = Array.isArray(manifest.courses) ? manifest.courses : [];
      catalog = rawCourses.map(function (c) {
        return {
          code: String(c.code || '').toUpperCase(),
          title: c.title || c.code,
          dept: deptSlugToCode(c.dept, c.code),
          deptSlug: c.dept || 'other',
          slug: c.slug || '',
          canonicalPath: c.canonicalPath || '',
          rawPath: c.rawPath || '',
          verifiedCount: Number(c.verifiedCount) || 0,
          totalEntries: Number(c.totalEntries) || 0,
          studyGuideCount: Number(c.studyGuideCount) || 0,
          preferRemote: Boolean(c.preferRemote)
        };
      }).sort(function (a, b) {
        return a.code.localeCompare(b.code);
      });

      if (manifest.uncategorized && manifest.uncategorized.code) {
        const u = manifest.uncategorized;
        catalog.push({
          code: String(u.code).toUpperCase(),
          title: u.title || 'Uncategorized Study Archive',
          dept: 'OTHER',
          deptSlug: u.dept || 'other',
          slug: u.slug || 'uncategorized',
          canonicalPath: u.canonicalPath || '/courses/other/uncategorized',
          rawPath: u.rawPath || '',
          verifiedCount: 0,
          totalEntries: Number(u.totalEntries) || 0,
          studyGuideCount: Number(u.totalEntries) || 0,
          isUncategorized: true,
          preferRemote: false
        });
      }

      const totals = manifest.totals || {};
      const totalCourses = Number.isFinite(totals.courses) ? totals.courses : rawCourses.length;
      const totalVerified = Number.isFinite(totals.verifiedAnswers)
        ? totals.verifiedAnswers
        : catalog.reduce(function (acc, c) { return acc + c.verifiedCount; }, 0);
      const totalEntries = Number.isFinite(totals.totalEntries)
        ? totals.totalEntries
        : catalog.reduce(function (acc, c) { return acc + c.totalEntries; }, 0);
      const totalUnverified = Number.isFinite(totals.studyGuideEntries)
        ? totals.studyGuideEntries
        : Math.max(0, totalEntries - totalVerified);

      document.querySelectorAll('[data-live-courses]').forEach(function (el) {
        el.textContent = totalCourses.toLocaleString();
      });
      document.querySelectorAll('[data-live-verified]').forEach(function (el) {
        el.textContent = totalVerified.toLocaleString();
      });
      document.querySelectorAll('[data-live-total]').forEach(function (el) {
        el.textContent = totalEntries.toLocaleString();
      });
      document.querySelectorAll('[data-live-unverified]').forEach(function (el) {
        el.textContent = totalUnverified.toLocaleString();
      });

      renderCourseList();
      renderQuickPicks();
      appendLog('Catalog loaded: ' + totalCourses + ' courses (' + totalVerified.toLocaleString() + ' verified)', 'is-ok');

      const initialCode = getInitialCourseFromUrl();
      if (initialCode) {
        loadCourse(initialCode, null, false);
      }
    } catch (err) {
      catalogCountBadge.textContent = 'Offline';
      courseListEl.innerHTML = '<div class="empty-state is-err">Could not load course list. Type a course code above (e.g. IT6205A) and click Open.</div>';
      appendLog('Catalog fetch failed: ' + err.message, 'is-err');
    }
  }

  async function runChecks() {
    const dot = document.getElementById('relayDot');
    const statusText = document.getElementById('statusText');
    const latencyEl = document.getElementById('relayLatency');
    const t0 = performance.now();

    const extVer = document.documentElement.getAttribute('data-amaes-toolkit-version');
    const extText = document.getElementById('extDetectedText');
    if (extText) extText.textContent = extVer ? 'v' + extVer + ' Active' : 'Not installed';

    try {
      const res = await fetch(RELAY_URL + '/v1/config', { cache: 'no-cache' });
      const ms = Math.round(performance.now() - t0);
      latencyEl.textContent = ms + ' ms';
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const cfg = await res.json();
      dot.className = 'status-dot-sm is-ok';
      statusText.textContent = 'Service Online';
      document.getElementById('dashVersionBadge').textContent = 'v' + (cfg.latestVersion || BUILD_VERSION);
      document.getElementById('minVerBadge').textContent = 'min v' + (cfg.minVersion || '0.1.0');
      appendLog('Service check OK (' + ms + ' ms) — latest v' + (cfg.latestVersion || BUILD_VERSION), 'is-ok');
    } catch (err) {
      dot.className = 'status-dot-sm is-err';
      statusText.textContent = 'Service Unreachable';
      appendLog('Service check failed: ' + err.message, 'is-err');
    }
  }

  document.getElementById('deptTabs').addEventListener('click', function (e) {
    const btn = e.target.closest('.dept-tab');
    if (!btn) return;
    activeDept = btn.dataset.dept || 'ALL';
    document.querySelectorAll('#deptTabs .dept-tab').forEach(function (t) {
      t.classList.toggle('active', t === btn);
    });
    renderCourseList();
  });

  subjectInput.addEventListener('input', renderCourseList);
  subjectInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      const firstBtn = courseListEl.querySelector('.course-item');
      const raw = subjectInput.value.trim().toUpperCase();
      if (/^[A-Z0-9_-]{2,16}$/.test(raw) && catalog.some(function (c) { return c.code === raw; })) {
        loadCourse(raw, null, true);
      } else if (firstBtn) {
        loadCourse(firstBtn.dataset.code, null, true);
      } else if (/^[A-Z0-9_-]{2,16}$/.test(raw)) {
        loadCourse(raw, null, true);
      }
    }
  });

  lookupBtn.addEventListener('click', function () {
    const raw = subjectInput.value.trim().toUpperCase();
    const firstBtn = courseListEl.querySelector('.course-item');
    if (/^[A-Z0-9_-]{2,16}$/.test(raw) && catalog.some(function (c) { return c.code === raw; })) {
      loadCourse(raw, null, true);
    } else if (firstBtn) {
      loadCourse(firstBtn.dataset.code, null, true);
    } else if (/^[A-Z0-9_-]{2,16}$/.test(raw)) {
      loadCourse(raw, null, true);
    }
  });

  questionSearchInput.addEventListener('input', function () {
    visibleLimit = PAGE_SIZE;
    renderQuestions();
  });

  verifiedOnlyChk.addEventListener('change', function () {
    visibleLimit = PAGE_SIZE;
    renderCourseList();
    renderQuestions();
  });

  loadMoreBtn.addEventListener('click', function () {
    visibleLimit += PAGE_SIZE;
    renderQuestions();
  });

  showAllBtn.addEventListener('click', function () {
    visibleLimit = filteredQuestions.length;
    renderQuestions();
  });

  copyCourseLinkBtn.addEventListener('click', function () {
    if (!activeCourseCode) return;
    const shareUrl = 'https://study-tool-amaes.pages.dev/dashboard?course=' + encodeURIComponent(activeCourseCode);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(function () {
        copyCourseLinkBtn.textContent = 'Link Copied';
        setTimeout(function () { copyCourseLinkBtn.textContent = 'Copy Course Link'; }, 1600);
      }).catch(function () {});
    }
  });

  document.getElementById('refreshBtn').addEventListener('click', function () {
    runChecks();
    loadCatalog();
    if (activeCourseCode) loadCourse(activeCourseCode, null, false);
  });
  document.addEventListener('amaes-toolkit-detected', runChecks);

  runChecks();
  loadCatalog();
}());
