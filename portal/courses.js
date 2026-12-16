(function () {
  'use strict';

  const pageType = document.body.getAttribute('data-page');

  // --- Courses Directory Page (/courses/) ---
  if (pageType === 'courses-index') {
    const searchInput = document.getElementById('dirSearchInput');
    const clearBtn = document.getElementById('dirClearBtn');
    const emptyEl = document.getElementById('dirEmptyState');
    const deptTabs = document.getElementById('dirDeptTabs');
    const cards = Array.from(document.querySelectorAll('#courseCardGrid .course-card'));
    if (!searchInput || !deptTabs) return;

    let activeDept = 'all';

    function filterCourses() {
      const q = searchInput.value.trim().toLowerCase();
      if (clearBtn) clearBtn.hidden = !q;
      let shown = 0;
      for (let i = 0; i < cards.length; i += 1) {
        const card = cards[i];
        const deptMatch = activeDept === 'all' || card.getAttribute('data-dept') === activeDept;
        const textMatch = !q || (card.getAttribute('data-search') || '').indexOf(q) !== -1;
        const visible = deptMatch && textMatch;
        card.hidden = !visible;
        if (visible) shown += 1;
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

    deptTabs.addEventListener('click', function (e) {
      const tab = e.target.closest('.dept-tab');
      if (!tab) return;
      activeDept = tab.getAttribute('data-dept') || 'all';
      deptTabs.querySelectorAll('.dept-tab').forEach(function (t) {
        t.classList.toggle('active', t === tab);
      });
      filterCourses();
    });

    const initialQ = new URLSearchParams(window.location.search).get('q');
    if (initialQ) {
      searchInput.value = initialQ;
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

    const cards = Array.from(qaList.querySelectorAll('.qa-card'));
    const total = cards.length;
    let searchIndex = null;
    let debounceTimer = null;

    function ensureSearchIndex() {
      if (searchIndex) return searchIndex;
      searchIndex = new Array(total);
      for (let i = 0; i < total; i += 1) {
        const qEl = cards[i].querySelector('.qa-question');
        const aEl = cards[i].querySelector('.qa-answer-text');
        searchIndex[i] = ((qEl ? qEl.textContent : '') + ' ' + (aEl ? aEl.textContent : '')).toLowerCase();
      }
      return searchIndex;
    }

    function applyFilter() {
      const q = searchInput.value.trim().toLowerCase();
      if (clearBtn) clearBtn.hidden = !q;
      const idx = q ? ensureSearchIndex() : null;
      let matched = 0;

      for (let i = 0; i < total; i += 1) {
        const hit = !q || idx[i].indexOf(q) !== -1;
        cards[i].hidden = !hit;
        if (hit) matched += 1;
      }

      if (countEl) {
        countEl.textContent = q
          ? matched.toLocaleString() + ' of ' + total.toLocaleString() + ' matches'
          : total.toLocaleString() + ' questions';
      }
      if (noMatch) noMatch.hidden = matched > 0;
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

    const initialQuery = new URLSearchParams(window.location.search).get('q');
    if (initialQuery) {
      searchInput.value = initialQuery;
      applyFilter();
    }

    qaList.addEventListener('click', function (e) {
      const btn = e.target.closest('.qa-copy-btn');
      if (!btn) return;
      const text = btn.getAttribute('data-copy') || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          btn.textContent = 'Copied';
          setTimeout(function () { btn.textContent = 'Copy'; }, 1400);
        }).catch(function () {});
      }
    });

    const copyPageBtn = document.getElementById('copyPageLinkBtn');
    const canonicalUrl = document.body.getAttribute('data-canonical-url') || window.location.href;
    if (copyPageBtn) {
      copyPageBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(canonicalUrl).then(function () {
            copyPageBtn.textContent = 'Link Copied';
            setTimeout(function () { copyPageBtn.textContent = 'Copy Link'; }, 1500);
          }).catch(function () {});
        }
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
  }
}());
