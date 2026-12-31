(function () {
  'use strict';

  if (typeof document === 'undefined') return;
  const form = document.getElementById('courseRequestForm');
  const listEl = document.getElementById('requestsList');
  if (!form || !listEl) return;

  const hubTabsEl = document.getElementById('communityHubTabs');
  const discussionsPane = document.getElementById('hubDiscussionsPane');
  const requestsPane = document.getElementById('hubRequestsPane');
  const contributePane = document.getElementById('hubContributePane');
  const hubDiscCountEl = document.getElementById('hubDiscussionsCount');
  const hubReqCountEl = document.getElementById('hubRequestsCount');
  const activeSubjectsEl = document.getElementById('activeSubjectsChips');
  const recentDiscEl = document.getElementById('recentDiscussionsList');

  const codeInput = document.getElementById('reqCodeInput');
  const titleInput = document.getElementById('reqTitleInput');
  const noteInput = document.getElementById('reqNoteInput');
  const honeypotInput = document.getElementById('reqHoneypot');
  const existingMatchEl = document.getElementById('reqExistingMatch');
  const msgEl = document.getElementById('reqFormMsg');
  const submitBtn = document.getElementById('reqSubmitBtn');
  const guestBarEl = document.getElementById('requestsGuestBar');
  const checkinHostEl = document.getElementById('requestsCheckinHost');
  const inlineCheckinSlot = document.getElementById('reqInlineCheckinSlot');
  const filterTabsEl = document.getElementById('reqFilterTabs');
  const sortTabsEl = document.getElementById('reqSortTabs');

  const contribForm = document.getElementById('answerContribForm');
  const contribCodeInput = document.getElementById('contribCodeInput');
  const contribTitleInput = document.getElementById('contribTitleInput');
  const contribLevelSelect = document.getElementById('contribLevelSelect');
  const contribDropzone = document.getElementById('contribDropzone');
  const contribFileInput = document.getElementById('contribFileInput');
  const contribPreviewList = document.getElementById('contribPreviewList');
  const contribTextInput = document.getElementById('contribTextInput');
  const contribNotesInput = document.getElementById('contribNotesInput');
  const contribHoneypot = document.getElementById('contribHoneypot');
  const contribGuestBar = document.getElementById('contribGuestBar');
  const contribCheckinHost = document.getElementById('contribCheckinHost');
  const contribInlineSlot = document.getElementById('contribInlineCheckinSlot');
  const contribFormMsg = document.getElementById('contribFormMsg');
  const contribSubmitBtn = document.getElementById('contribSubmitBtn');

  let manifestByCode = Object.create(null);
  let loadedRequests = [];
  let activeFilter = 'open';
  let activeSort = 'top';
  let requestsFetchedOnce = false;
  let inlineMounted = false;
  let contribInlineMounted = false;
  let contribParsedQa = [];
  let contribAttachments = [];
  let contribParsedSources = [];

  function getCommunity() {
    return typeof globalThis !== 'undefined' ? globalThis.AMAESCommunity : null;
  }

  function mountRequestTurnstileIfNeeded(forceRemount) {
    const comm = getCommunity();
    if (!comm || !inlineCheckinSlot || window.location.protocol === 'file:') return;
    if (comm.loadGuestSession()) {
      inlineMounted = false;
      comm.mountInlineCheckin(inlineCheckinSlot, {
        onUpdated: function () {
          renderGuestBar();
        }
      });
      return;
    }
    if (inlineMounted && !forceRemount) return;
    inlineMounted = true;
    comm.mountInlineCheckin(inlineCheckinSlot, {
      onVerified: function () {
        inlineMounted = false;
        renderGuestBar();
        fetchRequests();
      },
      onUpdated: function () {
        renderGuestBar();
      }
    });
  }

  function mountContribTurnstileIfNeeded(forceRemount) {
    const comm = getCommunity();
    if (!comm || !contribInlineSlot || window.location.protocol === 'file:') return;
    if (comm.loadGuestSession()) {
      contribInlineMounted = false;
      comm.mountInlineCheckin(contribInlineSlot, {
        onUpdated: function () {
          renderGuestBar();
        }
      });
      return;
    }
    if (contribInlineMounted && !forceRemount) return;
    contribInlineMounted = true;
    comm.mountInlineCheckin(contribInlineSlot, {
      onVerified: function () {
        contribInlineMounted = false;
        renderGuestBar();
        mountRequestTurnstileIfNeeded(true);
      },
      onUpdated: function () {
        renderGuestBar();
      }
    });
  }

  function setHubTab(tabName, updateHash) {
    const mode = tabName === 'requests' ? 'requests' : (tabName === 'contribute' ? 'contribute' : 'discussions');
    if (hubTabsEl) {
      hubTabsEl.querySelectorAll('[data-hub-tab]').forEach(function (btn) {
        const active = btn.getAttribute('data-hub-tab') === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    const navForumLink = document.querySelector('#site-nav a[href="/community"]');
    const navContribLink = document.querySelector('#site-nav a[href="/community#contribute"]');
    if (navForumLink && navContribLink) {
      const isContrib = mode === 'contribute';
      navForumLink.classList.toggle('active', !isContrib);
      navContribLink.classList.toggle('active', isContrib);
      if (isContrib) {
        navForumLink.removeAttribute('aria-current');
        navContribLink.setAttribute('aria-current', 'page');
      } else {
        navContribLink.removeAttribute('aria-current');
        navForumLink.setAttribute('aria-current', 'page');
      }
    }
    if (discussionsPane) discussionsPane.hidden = mode !== 'discussions';
    if (requestsPane) requestsPane.hidden = mode !== 'requests';
    if (contributePane) contributePane.hidden = mode !== 'contribute';
    if (mode === 'requests') {
      mountRequestTurnstileIfNeeded();
      if (!requestsFetchedOnce) {
        requestsFetchedOnce = true;
        fetchRequests();
      }
    } else if (mode === 'contribute') {
      mountContribTurnstileIfNeeded();
    }
    if (updateHash) {
      try {
        if (mode === 'requests') window.history.replaceState(null, '', '#requests');
        else if (mode === 'contribute') window.history.replaceState(null, '', '#contribute');
        else window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (_) {}
    }
  }

  if (hubTabsEl) {
    hubTabsEl.querySelectorAll('[data-hub-tab]').forEach(function (btn) {
      const tabName = btn.getAttribute('data-hub-tab');
      const paneId = tabName === 'requests' ? 'hubRequestsPane' : (tabName === 'contribute' ? 'hubContributePane' : 'hubDiscussionsPane');
      btn.setAttribute('aria-controls', paneId);
    });
    if (typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.bindTablistKeyboard === 'function') {
      window.amaesPortal.bindTablistKeyboard(hubTabsEl, '[data-hub-tab]');
    }
    hubTabsEl.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-hub-tab]');
      if (!btn) return;
      setHubTab(btn.getAttribute('data-hub-tab') || 'discussions', true);
    });
  }

  function renderGuestBar() {
    const comm = getCommunity();
    const sess = comm ? comm.loadGuestSession() : null;
    [guestBarEl, contribGuestBar].forEach(function (el) {
      if (!el) return;
      el.textContent = '';
      if (!sess) return;
      const badge = document.createElement('span');
      badge.className = 'guest-session-pill';
      badge.textContent = 'Guest: ' + sess.nickname;
      el.appendChild(badge);
    });
  }

  function normalizeCode(raw) {
    return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function checkExistingArchiveMatch() {
    if (!existingMatchEl || !codeInput) return;
    const code = normalizeCode(codeInput.value);
    const match = code ? manifestByCode[code] : null;
    if (!match) {
      existingMatchEl.hidden = true;
      existingMatchEl.textContent = '';
      return;
    }
    existingMatchEl.textContent = '';
    const strong = document.createElement('strong');
    strong.textContent = match.code + ' (' + match.title + ') ';
    const txt = document.createTextNode('is already in our archive with ' + Number(match.totalEntries || 0).toLocaleString('en-US') + ' entries. ');
    const link = document.createElement('a');
    link.href = match.canonicalPath || '/courses/';
    link.className = 'inline-text-link';
    link.textContent = 'Open ' + match.code;
    existingMatchEl.appendChild(strong);
    existingMatchEl.appendChild(txt);
    existingMatchEl.appendChild(link);
    existingMatchEl.hidden = false;
  }

  function isRequestAvailable(item) {
    return item.status === 'fulfilled' || Boolean(manifestByCode[item.subjectCode]);
  }

  function renderDiscussionsSummary(summary) {
    const comm = getCommunity();
    if (!summary) return;
    if (hubDiscCountEl && summary.counts && Number.isFinite(summary.counts.totalComments)) {
      hubDiscCountEl.textContent = ' (' + Number(summary.counts.totalComments).toLocaleString('en-US') + ')';
    }
    if (hubReqCountEl && summary.counts && Number.isFinite(summary.counts.openRequests)) {
      hubReqCountEl.textContent = ' (' + Number(summary.counts.openRequests).toLocaleString('en-US') + ')';
    }

    if (activeSubjectsEl) {
      activeSubjectsEl.textContent = '';
      const activeList = Array.isArray(summary.mostActiveSubjects) ? summary.mostActiveSubjects : [];
      if (activeList.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'muted';
        empty.textContent = 'No active course threads yet. Open any course and switch to its Discussion tab to start one.';
        activeSubjectsEl.appendChild(empty);
      } else {
        activeList.forEach(function (item) {
          const course = manifestByCode[item.subjectCode];
          const href = course && course.canonicalPath
            ? (course.canonicalPath + '#discussion')
            : ('/courses/?q=' + encodeURIComponent(item.subjectCode));
          const chip = document.createElement('a');
          chip.className = 'metrics-subject-chip';
          chip.href = href;
          const strong = document.createElement('strong');
          strong.textContent = item.subjectCode;
          const span = document.createElement('span');
          const cnt = Number(item.commentCount || 0);
          span.textContent = cnt.toLocaleString('en-US') + (cnt === 1 ? ' comment' : ' comments');
          chip.appendChild(strong);
          chip.appendChild(span);
          activeSubjectsEl.appendChild(chip);
        });
      }
    }

    if (recentDiscEl) {
      recentDiscEl.textContent = '';
      const comments = (Array.isArray(summary.recentComments) ? summary.recentComments : []).slice(0, 10);
      if (comments.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No course comments yet.';
        recentDiscEl.appendChild(empty);
      } else {
        const FORUM_LABELS = {
          GENERAL: 'General',
          TOOLKIT: 'Help & Feedback',
          SHS: 'Senior High (SHS)'
        };
        const frag = document.createDocumentFragment();
        comments.forEach(function (c) {
          const isForumChannel = Boolean(FORUM_LABELS[c.subjectCode]);
          const course = manifestByCode[c.subjectCode];
          const href = isForumChannel
            ? ('/community?channel=' + encodeURIComponent(c.subjectCode) + '#siteForumSection')
            : (course && course.canonicalPath
              ? (course.canonicalPath + '#discussion')
              : ('/courses/?q=' + encodeURIComponent(c.subjectCode)));
          const card = document.createElement('a');
          card.className = 'recent-discussion-card';
          card.href = href;

          const top = document.createElement('div');
          top.className = 'request-card-top';
          const codeTag = document.createElement('span');
          codeTag.className = 'course-code-tag';
          codeTag.textContent = isForumChannel ? FORUM_LABELS[c.subjectCode] : c.subjectCode;
          top.appendChild(codeTag);
          if (c.flair) {
            const fPill = document.createElement('span');
            fPill.className = 'comment-flair-pill' + (c.flair === 'Megathread' ? ' is-megathread' : '');
            fPill.textContent = c.flair;
            top.appendChild(fPill);
          }
          const titleSpan = document.createElement('span');
          titleSpan.className = 'comment-time';
          titleSpan.textContent = (!isForumChannel && course ? course.title + ' · ' : '') + c.nickname + (comm ? ' · ' + comm.formatRelativeTime(c.createdAt) : '');
          top.appendChild(titleSpan);

          if (c.title) {
            const titleEl = document.createElement('strong');
            titleEl.className = 'recent-discussion-title';
            titleEl.textContent = c.title;
            card.appendChild(titleEl);
          }

          if (c.body) {
            const body = document.createElement('p');
            body.className = 'comment-body';
            if (comm && typeof comm.renderMentionBody === 'function') {
              comm.renderMentionBody(body, c.body, {
                subjectCode: c.subjectCode,
                isSiteForum: isForumChannel,
                nonInteractive: true
              });
            } else {
              body.textContent = c.body;
            }
            card.appendChild(body);
          }

          if (c.media && (c.media.status === 'approved' || c.media.status === 'unreviewed') && c.media.url) {
            const resolvedUrl = c.media.url.startsWith('/v1/media/') && comm
              ? (comm.RELAY_BASE_URL + c.media.url)
              : c.media.url;
            const isUnreviewedImg = c.media.status === 'unreviewed' && c.media.type !== 'gif';
            const thumbWrap = document.createElement('div');
            thumbWrap.className = 'recent-discussion-media' + (isUnreviewedImg ? ' is-blurred-preview' : '');
            const img = document.createElement('img');
            img.src = resolvedUrl;
            img.alt = c.media.alt || (c.media.type === 'gif' ? 'GIF' : 'Attached image');
            img.loading = 'lazy';
            img.decoding = 'async';
            img.referrerPolicy = 'no-referrer';
            img.className = 'recent-discussion-img' + (isUnreviewedImg ? ' is-blurred' : '');
            img.addEventListener('error', function () {
              thumbWrap.classList.remove('is-blurred-preview');
              thumbWrap.textContent = '';
              const ph = document.createElement('span');
              ph.className = 'comment-media-pending';
              ph.textContent = c.media.type === 'gif' ? 'GIF unavailable' : 'Image expired or unavailable';
              thumbWrap.appendChild(ph);
            });
            thumbWrap.appendChild(img);
            if (isUnreviewedImg) {
              const tag = document.createElement('span');
              tag.className = 'recent-unmod-tag';
              tag.textContent = 'Unmoderated image · open discussion to view';
              thumbWrap.appendChild(tag);
            }
            card.appendChild(thumbWrap);
          } else if (!c.body) {
            const body = document.createElement('p');
            body.className = 'comment-body';
            body.textContent = c.media && c.media.status === 'pending'
              ? 'Image pending approval'
              : '[Attachment]';
            card.appendChild(body);
          }

          const foot = document.createElement('div');
          foot.className = 'request-card-foot';
          const meta = document.createElement('span');
          meta.className = 'comment-time';
          meta.textContent = Number(c.upvotes || 0).toLocaleString('en-US') + ' upvotes' + (c.isPinned ? ' · Pinned' : '') + (c.isReply ? ' · Reply' : '');
          const openLbl = document.createElement('span');
          openLbl.className = 'inline-text-link';
          openLbl.textContent = 'Open Discussion';
          foot.appendChild(meta);
          foot.appendChild(openLbl);

          card.prepend(top);
          card.appendChild(foot);
          frag.appendChild(card);
        });
        recentDiscEl.appendChild(frag);
      }
    }
  }

  function renderRequests() {
    const comm = getCommunity();
    listEl.textContent = '';

    const openCount = loadedRequests.filter(function (i) { return !isRequestAvailable(i); }).length;
    if (hubReqCountEl) hubReqCountEl.textContent = ' (' + openCount.toLocaleString('en-US') + ')';

    const filtered = loadedRequests.filter(function (item) {
      const avail = isRequestAvailable(item);
      if (activeFilter === 'open') return !avail;
      if (activeFilter === 'available') return avail;
      return true;
    });

    filtered.sort(function (a, b) {
      if (activeSort === 'new') return String(b.createdAt).localeCompare(String(a.createdAt));
      return (b.upvotes - a.upvotes) || String(b.createdAt).localeCompare(String(a.createdAt));
    });

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = activeFilter === 'available'
        ? 'No fulfilled requests yet.'
        : 'No open requests yet. Submit a missing course above.';
      listEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach(function (item) {
      const matchedCourse = manifestByCode[item.subjectCode] || null;
      const available = isRequestAvailable(item);

      const card = document.createElement('article');
      card.className = 'request-card' + (available ? ' is-available' : '');

      const left = document.createElement('div');
      left.className = 'request-card-vote';
      const voteBtn = document.createElement('button');
      voteBtn.type = 'button';
      voteBtn.className = 'vote-btn is-stacked' + (item.votedByMe ? ' is-voted' : '');
      voteBtn.setAttribute('aria-pressed', item.votedByMe ? 'true' : 'false');
      const vCount = document.createElement('strong');
      vCount.textContent = Number(item.upvotes || 0).toLocaleString('en-US');
      const vLbl = document.createElement('span');
      vLbl.textContent = 'Upvote';
      voteBtn.appendChild(vCount);
      voteBtn.appendChild(vLbl);
      voteBtn.addEventListener('click', function () {
        if (!comm) return;
        voteBtn.disabled = true;
        comm.ensureGuestSession(checkinHostEl)
          .then(function () {
            renderGuestBar();
            mountRequestTurnstileIfNeeded(true);
            return comm.apiFetch('/v1/requests/' + encodeURIComponent(item.id) + '/vote', { method: 'POST' });
          })
          .then(function (res) {
            if (res.ok && res.data) {
              item.upvotes = Number(res.data.upvotes || 0);
              item.votedByMe = Boolean(res.data.voted);
              renderRequests();
            }
          })
          .catch(function () {})
          .finally(function () { voteBtn.disabled = false; });
      });
      left.appendChild(voteBtn);

      const body = document.createElement('div');
      body.className = 'request-card-body';

      const top = document.createElement('div');
      top.className = 'request-card-top';
      const codeTag = document.createElement('span');
      codeTag.className = 'course-code-tag';
      codeTag.textContent = item.subjectCode;
      top.appendChild(codeTag);

      if (available) {
        const availTag = document.createElement('span');
        availTag.className = 'qa-badge is-verified';
        availTag.textContent = 'Available Now';
        top.appendChild(availTag);
      }

      const title = document.createElement('h3');
      title.className = 'request-card-title';
      title.textContent = item.subjectTitle;

      body.appendChild(top);
      body.appendChild(title);

      if (item.note) {
        const noteP = document.createElement('p');
        noteP.className = 'request-card-note';
        noteP.textContent = item.note;
        body.appendChild(noteP);
      }

      const foot = document.createElement('div');
      foot.className = 'request-card-foot';
      const meta = document.createElement('span');
      meta.className = 'comment-time';
      meta.textContent = 'Requested by ' + item.nickname + (comm ? ' · ' + comm.formatRelativeTime(item.createdAt) : '');
      foot.appendChild(meta);

      const rightActs = document.createElement('div');
      rightActs.className = 'request-card-actions';
      if (matchedCourse && matchedCourse.canonicalPath) {
        const openLink = document.createElement('a');
        openLink.className = 'button outline compact-btn';
        openLink.href = matchedCourse.canonicalPath;
        openLink.textContent = 'Open Course';
        rightActs.appendChild(openLink);
      }
      if (!item.isOwn && comm) {
        const repBtn = document.createElement('button');
        repBtn.type = 'button';
        repBtn.className = 'comment-action-btn';
        repBtn.textContent = 'Report';
        repBtn.addEventListener('click', function () {
          repBtn.disabled = true;
          comm.ensureGuestSession(checkinHostEl)
            .then(function () {
              return comm.apiFetch('/v1/community/flag', {
                method: 'POST',
                body: { targetType: 'request', targetId: item.id, reason: 'spam' }
              });
            })
            .then(function (res) {
              if (res.ok) {
                repBtn.textContent = 'Reported';
                if (res.data && res.data.hidden) fetchRequests();
              } else {
                repBtn.disabled = false;
              }
            })
            .catch(function () { repBtn.disabled = false; });
        });
        rightActs.appendChild(repBtn);
      }
      foot.appendChild(rightActs);
      body.appendChild(foot);

      card.appendChild(left);
      card.appendChild(body);
      frag.appendChild(card);
    });
    listEl.appendChild(frag);
  }

  function fetchRequests() {
    const comm = getCommunity();
    if (!comm || window.location.protocol === 'file:') {
      listEl.textContent = '';
      const msg = document.createElement('div');
      msg.className = 'empty-state';
      msg.textContent = 'Community data loads on the live portal.';
      listEl.appendChild(msg);
      return;
    }
    comm.apiFetch('/v1/requests?sort=' + encodeURIComponent(activeSort))
      .then(function (res) {
        if (!res.ok || !res.data) throw new Error('Failed');
        if (res.data.turnstileSiteKey) comm.setSiteKey(res.data.turnstileSiteKey);
        loadedRequests = Array.isArray(res.data.requests) ? res.data.requests : [];
        renderRequests();
      })
      .catch(function () {
        listEl.textContent = '';
        const err = document.createElement('div');
        err.className = 'empty-state is-retryable';
        const txt = document.createElement('span');
        txt.textContent = 'Could not load requests right now.';
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'button outline compact-btn';
        retryBtn.textContent = 'Retry';
        retryBtn.addEventListener('click', function () {
          retryBtn.disabled = true;
          mountRequestTurnstileIfNeeded(true);
          fetchRequests();
        });
        err.appendChild(txt);
        err.appendChild(retryBtn);
        listEl.appendChild(err);
      });
  }

  function fetchSummary() {
    const comm = getCommunity();
    if (!comm || window.location.protocol === 'file:') return;
    comm.apiFetch('/v1/community/summary')
      .then(function (res) {
        if (res.ok && res.data) renderDiscussionsSummary(res.data);
      })
      .catch(function () {});
  }

  if (codeInput) {
    codeInput.addEventListener('input', checkExistingArchiveMatch);
  }

  if (filterTabsEl) {
    filterTabsEl.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-req-filter]');
      if (!btn) return;
      activeFilter = btn.getAttribute('data-req-filter') || 'open';
      filterTabsEl.querySelectorAll('[data-req-filter]').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      renderRequests();
    });
  }

  if (sortTabsEl) {
    sortTabsEl.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-req-sort]');
      if (!btn) return;
      activeSort = btn.getAttribute('data-req-sort') || 'top';
      sortTabsEl.querySelectorAll('[data-req-sort]').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      renderRequests();
    });
  }

  function clearFieldValidation(el) {
    if (!el) return;
    el.removeAttribute('aria-invalid');
    el.removeAttribute('aria-describedby');
  }

  function markFieldInvalid(el, msgElId) {
    if (!el) return;
    el.setAttribute('aria-invalid', 'true');
    if (msgElId) el.setAttribute('aria-describedby', msgElId);
    if (typeof el.focus === 'function') el.focus();
  }

  if (codeInput) {
    codeInput.addEventListener('input', function () {
      clearFieldValidation(codeInput);
    });
  }
  if (titleInput) {
    titleInput.addEventListener('input', function () {
      clearFieldValidation(titleInput);
    });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    const comm = getCommunity();
    if (!comm) return;
    clearFieldValidation(codeInput);
    clearFieldValidation(titleInput);
    const code = normalizeCode(codeInput.value);
    const title = String(titleInput.value || '').trim();
    const note = String(noteInput.value || '').trim();
    if (!/^[A-Z]{2,8}\d{3,5}[A-Z]?$/.test(code)) {
      msgEl.textContent = 'Enter a valid subject code (e.g. IT6399, GE6116).';
      markFieldInvalid(codeInput, 'reqFormMsg');
      return;
    }
    if (title.length < 3) {
      msgEl.textContent = 'Subject name must be at least 3 characters.';
      markFieldInvalid(titleInput, 'reqFormMsg');
      return;
    }
    msgEl.textContent = '';
    submitBtn.disabled = true;

    comm.ensureGuestSession(inlineCheckinSlot || checkinHostEl)
      .then(function () {
        inlineMounted = false;
        renderGuestBar();
        return comm.apiFetch('/v1/requests', {
          method: 'POST',
          body: {
            subjectCode: code,
            subjectTitle: title,
            note: note,
            website: honeypotInput ? honeypotInput.value : ''
          }
        });
      })
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.request) {
          msgEl.textContent = (res.data && res.data.error) || 'Could not submit request.';
          return;
        }
        if (res.data.guestSession && comm.updateGuestSession) {
          comm.updateGuestSession(res.data.guestSession);
          renderGuestBar();
          mountRequestTurnstileIfNeeded(true);
        }
        codeInput.value = '';
        titleInput.value = '';
        noteInput.value = '';
        checkExistingArchiveMatch();
        msgEl.textContent = res.data.merged
          ? (code + ' was already requested — added your upvote.')
          : ('Request submitted for ' + code + '.');
        fetchRequests();
        fetchSummary();
      })
      .catch(function (err) {
        if (err && err.message !== 'cancelled') {
          msgEl.textContent = 'Could not submit request.';
        }
      })
      .finally(function () { submitBtn.disabled = false; });
  });

  // --- Contribute Answers (Local Ctrl+S Moodle HTML / DOCX / TXT / WebP / PDF Prep) ---
  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function cleanChoiceText(raw) {
    return String(raw || '')
      .replace(/\s+/g, ' ')
      .replace(/^[a-z]\s*[.)]\s+/i, '')
      .trim();
  }

  function parseMoodleReviewHtml(htmlString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(String(htmlString || ''), 'text/html');
    const queNodes = Array.from(doc.querySelectorAll('.que'));
    const items = [];
    let verifiedCount = 0;
    let wrongOnlyCount = 0;

    queNodes.forEach(function (que) {
      const qTextEl = que.querySelector('.qtext');
      const question = qTextEl ? String(qTextEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
      if (!question || question.length < 4) return;

      const choices = [];
      const wrongAnswers = [];
      let answer = '';
      let verified = false;

      const rightAnsEl = que.querySelector('.rightanswer');
      if (rightAnsEl) {
        let ra = String(rightAnsEl.textContent || '').replace(/\s+/g, ' ').trim();
        ra = ra.replace(/^the correct answers? (?:is|are):\s*/i, '').trim();
        if (ra.startsWith("'") && ra.endsWith("'") && ra.length > 2) ra = ra.slice(1, -1).trim();
        if (ra) {
          answer = ra;
          verified = true;
        }
      }

      const answerRows = Array.from(que.querySelectorAll('.answer .r0, .answer .r1, .answer > div'));
      const isQueCorrect = que.classList.contains('correct');
      const isQueIncorrect = que.classList.contains('incorrect');

      answerRows.forEach(function (row) {
        const labelEl = row.querySelector('.flex-fill, label, [data-region="answer-label"]');
        const txt = cleanChoiceText(labelEl ? labelEl.textContent : row.textContent);
        if (!txt) return;
        if (choices.indexOf(txt) === -1) choices.push(txt);
        const inp = row.querySelector('input[type="radio"], input[type="checkbox"]');
        const isChecked = Boolean(inp && (inp.checked || inp.hasAttribute('checked')));
        if (row.classList.contains('correct') || (isQueCorrect && isChecked)) {
          if (!answer) {
            answer = txt;
            verified = true;
          }
        } else if (row.classList.contains('incorrect') || (isQueIncorrect && isChecked)) {
          if (wrongAnswers.indexOf(txt) === -1) wrongAnswers.push(txt);
        }
      });

      const textInp = que.querySelector('.answer input[type="text"]');
      if (textInp && textInp.value && textInp.value.trim()) {
        const typed = textInp.value.trim();
        if (isQueCorrect && !answer) {
          answer = typed;
          verified = true;
        } else if (isQueIncorrect && wrongAnswers.indexOf(typed) === -1) {
          wrongAnswers.push(typed);
        }
      }

      if (answer || wrongAnswers.length > 0) {
        if (verified && answer) verifiedCount += 1;
        else wrongOnlyCount += 1;
        items.push({
          question: question.slice(0, 1500),
          answer: answer.slice(0, 500),
          choices: choices.slice(0, 12),
          wrongAnswers: wrongAnswers.slice(0, 12),
          verified: verified,
          evidenceType: 'moodle_review_html'
        });
      }
    });

    return { items: items, verifiedCount: verifiedCount, wrongOnlyCount: wrongOnlyCount };
  }

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 8192;
    for (let i = 0; i < bytes.length; i += step) {
      const slice = bytes.subarray(i, Math.min(bytes.length, i + step));
      for (let j = 0; j < slice.length; j += 1) bin += String.fromCharCode(slice[j]);
    }
    return btoa(bin);
  }

  async function extractDocxPlainText(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    let offset = 0;
    while (offset + 30 <= bytes.length) {
      if (view.getUint32(offset, true) !== 0x04034b50) break;
      const compression = view.getUint16(offset + 8, true);
      const compSize = view.getUint32(offset + 18, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const nameStart = offset + 30;
      const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLen));
      const dataStart = nameStart + nameLen + extraLen;
      const dataEnd = dataStart + compSize;
      if (name === 'word/document.xml' && compSize > 0 && dataEnd <= bytes.length) {
        const compSlice = bytes.subarray(dataStart, dataEnd);
        let xmlBytes;
        if (compression === 0) {
          xmlBytes = compSlice;
        } else if (compression === 8 && typeof DecompressionStream === 'function') {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          writer.write(compSlice);
          writer.close();
          const outBuf = await new Response(ds.readable).arrayBuffer();
          xmlBytes = new Uint8Array(outBuf);
        } else {
          throw new Error('Browser cannot decompress this DOCX locally.');
        }
        const xmlStr = new TextDecoder('utf-8').decode(xmlBytes);
        const xmlDoc = new DOMParser().parseFromString(xmlStr, 'application/xml');
        const paras = Array.from(xmlDoc.getElementsByTagName('w:p'));
        const lines = [];
        paras.forEach(function (p) {
          const runs = Array.from(p.getElementsByTagName('w:t'));
          const line = runs.map(function (t) { return t.textContent || ''; }).join('').trim();
          if (line) lines.push(line);
        });
        return lines.join('\n');
      }
      if (compSize === 0) break;
      offset = dataEnd;
    }
    throw new Error('Could not find document text inside DOCX.');
  }

  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        const maxDim = 1600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          const scale = maxDim / Math.max(w, h);
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, w, h);

        function finishBlob(blob, mime) {
          if (!blob) return reject(new Error('Image compression failed'));
          blob.arrayBuffer().then(function (ab) {
            const u8 = new Uint8Array(ab);
            const ext = mime === 'image/webp' ? '.webp' : '.jpg';
            const cleanBase = String(file.name || 'image').replace(/\.[^.]+$/, '').slice(0, 80);
            resolve({
              fileName: cleanBase + ext,
              mimeType: mime,
              sizeBytes: u8.length,
              originalBytes: file.size,
              dataBase64: bytesToBase64(u8)
            });
          }).catch(reject);
        }

        canvas.toBlob(function (blob) {
          if (blob && blob.type === 'image/webp') {
            finishBlob(blob, 'image/webp');
          } else {
            canvas.toBlob(function (jpgBlob) {
              finishBlob(jpgBlob, 'image/jpeg');
            }, 'image/jpeg', 0.82);
          }
        }, 'image/webp', 0.78);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Could not decode image: ' + file.name));
      };
      img.src = url;
    });
  }

  function renderContribPreviews() {
    if (!contribPreviewList) return;
    contribPreviewList.textContent = '';
    const hasAnything = contribParsedSources.length > 0 || contribAttachments.length > 0;
    contribPreviewList.hidden = !hasAnything;
    if (!hasAnything) return;

    contribParsedSources.forEach(function (src, idx) {
      const row = document.createElement('div');
      row.className = 'contrib-chip is-parsed';
      const lbl = document.createElement('span');
      lbl.textContent = src.label;
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'comment-action-btn';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', function () {
        contribParsedSources.splice(idx, 1);
        contribParsedQa = [];
        contribParsedSources.forEach(function (s) {
          if (Array.isArray(s.items)) contribParsedQa = contribParsedQa.concat(s.items);
        });
        renderContribPreviews();
      });
      row.appendChild(lbl);
      row.appendChild(rmBtn);
      contribPreviewList.appendChild(row);
    });

    contribAttachments.forEach(function (att, idx) {
      const row = document.createElement('div');
      row.className = 'contrib-chip';
      const lbl = document.createElement('span');
      const savedNote = att.originalBytes && att.originalBytes > att.sizeBytes
        ? (' (' + formatBytes(att.originalBytes) + ' -> ' + formatBytes(att.sizeBytes) + ')')
        : (' (' + formatBytes(att.sizeBytes) + ')');
      lbl.textContent = att.fileName + savedNote;
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'comment-action-btn';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', function () {
        contribAttachments.splice(idx, 1);
        renderContribPreviews();
      });
      row.appendChild(lbl);
      row.appendChild(rmBtn);
      contribPreviewList.appendChild(row);
    });
  }

  async function handleSelectedFiles(fileList) {
    if (!fileList || fileList.length === 0) return;
    if (contribFormMsg) contribFormMsg.textContent = '';
    const files = Array.from(fileList);
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const nameLower = String(file.name || '').toLowerCase();
      try {
        if (nameLower.endsWith('.html') || nameLower.endsWith('.htm')) {
          const text = await file.text();
          const parsed = parseMoodleReviewHtml(text);
          if (parsed.items.length === 0) {
            if (contribFormMsg) contribFormMsg.textContent = file.name + ': No Moodle quiz question blocks (.que) found. Try pasting text or uploading screenshots.';
            continue;
          }
          contribParsedSources.push({
            label: file.name + ' — ' + parsed.items.length + ' Q&A extracted locally (0 personal info)',
            items: parsed.items
          });
          contribParsedQa = contribParsedQa.concat(parsed.items);
        } else if (nameLower.endsWith('.docx')) {
          const ab = await file.arrayBuffer();
          const docText = await extractDocxPlainText(ab);
          if (docText && contribTextInput) {
            contribTextInput.value = (contribTextInput.value ? contribTextInput.value + '\n\n' : '') + docText.slice(0, 48000);
            contribParsedSources.push({
              label: file.name + ' — extracted ' + docText.length.toLocaleString('en-US') + ' chars locally',
              items: []
            });
          }
        } else if (nameLower.endsWith('.txt') || nameLower.endsWith('.csv') || nameLower.endsWith('.md') || nameLower.endsWith('.json')) {
          const txt = await file.text();
          if (nameLower.endsWith('.json')) {
            try {
              const obj = JSON.parse(txt);
              const arr = Array.isArray(obj) ? obj : (Array.isArray(obj.questions) ? obj.questions : null);
              if (arr && arr.length > 0) {
                const cleaned = arr.filter(function (x) { return x && x.question && (x.answer || (Array.isArray(x.wrongAnswers) && x.wrongAnswers.length)); }).slice(0, 250);
                if (cleaned.length > 0) {
                  contribParsedSources.push({ label: file.name + ' — ' + cleaned.length + ' JSON entries', items: cleaned });
                  contribParsedQa = contribParsedQa.concat(cleaned);
                  continue;
                }
              }
            } catch (_) {}
          }
          if (contribTextInput) {
            contribTextInput.value = (contribTextInput.value ? contribTextInput.value + '\n\n' : '') + txt.slice(0, 48000);
            contribParsedSources.push({ label: file.name + ' — loaded into text box', items: [] });
          }
        } else if (file.type === 'application/pdf' || nameLower.endsWith('.pdf')) {
          if (contribAttachments.length >= 5) {
            if (contribFormMsg) contribFormMsg.textContent = 'Maximum 5 file attachments per submission.';
            break;
          }
          if (file.size > 1_572_864) {
            if (contribFormMsg) contribFormMsg.textContent = file.name + ' exceeds 1.5 MB PDF limit. Try pasting text or screenshots.';
            continue;
          }
          const ab = await file.arrayBuffer();
          const u8 = new Uint8Array(ab);
          if (u8.length < 5 || u8[0] !== 0x25 || u8[1] !== 0x50 || u8[2] !== 0x44 || u8[3] !== 0x46) {
            if (contribFormMsg) contribFormMsg.textContent = file.name + ' is not a valid PDF file.';
            continue;
          }
          contribAttachments.push({
            fileName: file.name,
            mimeType: 'application/pdf',
            sizeBytes: u8.length,
            originalBytes: u8.length,
            dataBase64: bytesToBase64(u8)
          });
        } else if (/^image\/(png|jpeg|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/.test(nameLower)) {
          if (contribAttachments.length >= 5) {
            if (contribFormMsg) contribFormMsg.textContent = 'Maximum 5 file attachments per submission.';
            break;
          }
          const compressed = await compressImageFile(file);
          if (compressed.sizeBytes > 1_572_864) {
            if (contribFormMsg) contribFormMsg.textContent = file.name + ' is still too large after compression.';
            continue;
          }
          contribAttachments.push(compressed);
        } else {
          if (contribFormMsg) contribFormMsg.textContent = 'Unsupported file type: ' + file.name;
        }
      } catch (err) {
        if (contribFormMsg) contribFormMsg.textContent = (err && err.message) || ('Could not process ' + file.name);
      }
    }
    renderContribPreviews();
  }

  if (contribDropzone && contribFileInput) {
    contribDropzone.addEventListener('click', function () { contribFileInput.click(); });
    contribDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); contribFileInput.click(); }
    });
    contribDropzone.addEventListener('dragover', function (e) {
      e.preventDefault();
      contribDropzone.classList.add('is-dragover');
    });
    contribDropzone.addEventListener('dragleave', function () {
      contribDropzone.classList.remove('is-dragover');
    });
    contribDropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      contribDropzone.classList.remove('is-dragover');
      if (e.dataTransfer && e.dataTransfer.files) handleSelectedFiles(e.dataTransfer.files);
    });
    contribFileInput.addEventListener('change', function () {
      if (contribFileInput.files) handleSelectedFiles(contribFileInput.files);
      contribFileInput.value = '';
    });
  }

  if (contribCodeInput && contribTitleInput) {
    contribCodeInput.addEventListener('blur', function () {
      const code = normalizeCode(contribCodeInput.value);
      if (code && !contribTitleInput.value.trim() && manifestByCode[code]) {
        contribTitleInput.value = manifestByCode[code].title || '';
      }
    });
  }

  if (contribCodeInput) {
    contribCodeInput.addEventListener('input', function () {
      clearFieldValidation(contribCodeInput);
    });
  }
  if (contribTitleInput) {
    contribTitleInput.addEventListener('input', function () {
      clearFieldValidation(contribTitleInput);
    });
  }
  if (contribTextInput) {
    contribTextInput.addEventListener('input', function () {
      clearFieldValidation(contribTextInput);
    });
  }

  if (contribForm) {
    contribForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const comm = getCommunity();
      if (!comm) return;
      clearFieldValidation(contribCodeInput);
      clearFieldValidation(contribTitleInput);
      clearFieldValidation(contribTextInput);
      const code = normalizeCode(contribCodeInput ? contribCodeInput.value : '');
      const title = String(contribTitleInput ? contribTitleInput.value : '').trim();
      const level = contribLevelSelect ? contribLevelSelect.value : 'college';
      const rawText = String(contribTextInput ? contribTextInput.value : '').trim();
      const notes = String(contribNotesInput ? contribNotesInput.value : '').trim();

      if (!/^[A-Z]{2,8}\d{3,5}[A-Z]?$/.test(code)) {
        contribFormMsg.textContent = 'Enter a valid subject code (e.g. IT6205A, SHS1105).';
        markFieldInvalid(contribCodeInput, 'contribFormMsg');
        return;
      }
      if (title.length < 3) {
        contribFormMsg.textContent = 'Subject name must be at least 3 characters.';
        markFieldInvalid(contribTitleInput, 'contribFormMsg');
        return;
      }
      if (contribParsedQa.length === 0 && rawText.length < 20 && contribAttachments.length === 0) {
        contribFormMsg.textContent = 'Upload at least one file (HTML/PDF/Image/DOCX) or paste at least 20 characters of Q&A text.';
        markFieldInvalid(contribTextInput, 'contribFormMsg');
        return;
      }
      const totalAttBytes = contribAttachments.reduce(function (s, a) { return s + (a.sizeBytes || 0); }, 0);
      if (totalAttBytes > 1_887_436) {
        contribFormMsg.textContent = 'Total attachments exceed 1.8 MB. Remove a file or split into two submissions.';
        return;
      }

      contribFormMsg.textContent = 'Submitting contribution...';
      if (contribSubmitBtn) contribSubmitBtn.disabled = true;

      comm.ensureGuestSession(contribInlineSlot || contribCheckinHost)
        .then(function () {
          contribInlineMounted = false;
          renderGuestBar();
          return comm.apiFetch('/v1/submissions', {
            method: 'POST',
            body: {
              subjectCode: code,
              subjectTitle: title,
              level: level,
              notes: notes,
              parsedQa: contribParsedQa.slice(0, 250),
              rawText: rawText,
              attachments: contribAttachments.map(function (a) {
                return { fileName: a.fileName, mimeType: a.mimeType, dataBase64: a.dataBase64 };
              }),
              website: contribHoneypot ? contribHoneypot.value : ''
            }
          });
        })
        .then(function (res) {
          if (!res.ok || !res.data || !res.data.submission) {
            contribFormMsg.textContent = (res.data && res.data.error) || 'Could not submit contribution.';
            return;
          }
          if (res.data.guestSession && comm.updateGuestSession) {
            comm.updateGuestSession(res.data.guestSession);
            renderGuestBar();
            mountContribTurnstileIfNeeded(true);
            mountRequestTurnstileIfNeeded(true);
          }
          contribParsedQa = [];
          contribAttachments = [];
          contribParsedSources = [];
          renderContribPreviews();
          if (contribTextInput) contribTextInput.value = '';
          if (contribNotesInput) contribNotesInput.value = '';
          contribFormMsg.textContent = 'Submitted for review (' + res.data.submission.subjectCode + '). Thank you for contributing!';
        })
        .catch(function (err) {
          if (err && err.message !== 'cancelled') {
            contribFormMsg.textContent = 'Could not submit contribution right now.';
          }
        })
        .finally(function () {
          if (contribSubmitBtn) contribSubmitBtn.disabled = false;
        });
    });
  }

  renderGuestBar();

  const urlParams = new URLSearchParams(window.location.search);
  const prefillCode = normalizeCode(urlParams.get('reqCode') || '');
  const prefillTitle = String(urlParams.get('reqTitle') || '').trim();
  if (prefillCode && codeInput) {
    codeInput.value = prefillCode;
  }
  if (prefillTitle && titleInput) {
    titleInput.value = prefillTitle;
  }

  const prefillSubCode = normalizeCode(urlParams.get('subCode') || '');
  const prefillSubTitle = String(urlParams.get('subTitle') || '').trim();
  const prefillSubLevel = String(urlParams.get('subLevel') || '').trim();
  if (prefillSubCode && contribCodeInput) contribCodeInput.value = prefillSubCode;
  if (prefillSubTitle && contribTitleInput) contribTitleInput.value = prefillSubTitle;
  if (prefillSubLevel && contribLevelSelect && (prefillSubLevel === 'college' || prefillSubLevel === 'shs11' || prefillSubLevel === 'shs12')) {
    contribLevelSelect.value = prefillSubLevel;
  }

  const initialTab = (prefillSubCode || window.location.hash === '#contribute')
    ? 'contribute'
    : ((prefillCode || window.location.hash === '#requests' || window.location.pathname.indexOf('/requests') !== -1)
      ? 'requests'
      : 'discussions');
  setHubTab(initialTab, false);

  window.addEventListener('hashchange', function () {
    if (window.location.hash === '#contribute') setHubTab('contribute', false);
    else if (window.location.hash === '#requests') setHubTab('requests', false);
    else if (!window.location.hash || window.location.hash === '#siteForumSection') setHubTab('discussions', false);
  });

  // Switch tabs in-place when clicking Forum or Contribute in the top navbar while already on /community
  const topNavForum = document.querySelector('#site-nav a[href="/community"]');
  const topNavContrib = document.querySelector('#site-nav a[href="/community#contribute"]');
  if (topNavForum) {
    topNavForum.addEventListener('click', function (ev) {
      ev.preventDefault();
      setHubTab('discussions', true);
    });
  }
  if (topNavContrib) {
    topNavContrib.addEventListener('click', function (ev) {
      ev.preventDefault();
      setHubTab('contribute', true);
    });
  }

  window.addEventListener('amaes:guest-changed', function () {
    renderGuestBar();
    if (requestsPane && !requestsPane.hidden) mountRequestTurnstileIfNeeded(true);
    if (contributePane && !contributePane.hidden) mountContribTurnstileIfNeeded(true);
  });

  const manifestReq = window.amaesPortal && typeof window.amaesPortal.getManifest === 'function'
    ? window.amaesPortal.getManifest()
    : fetch(window.location.protocol === 'file:' ? 'data/manifest.json' : '/data/manifest.json', { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; });
  manifestReq
    .then(function (m) {
      if (m && Array.isArray(m.courses)) {
        m.courses.forEach(function (c) {
          if (c && c.code) manifestByCode[String(c.code).toUpperCase()] = c;
        });
      }
      checkExistingArchiveMatch();
    })
    .catch(function () {})
    .finally(function () {
      fetchSummary();
      if (initialTab === 'requests') {
        requestsFetchedOnce = true;
        fetchRequests();
      }
    });
}());
