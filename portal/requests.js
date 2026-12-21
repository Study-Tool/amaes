(function () {
  'use strict';

  if (typeof document === 'undefined') return;
  const form = document.getElementById('courseRequestForm');
  const listEl = document.getElementById('requestsList');
  if (!form || !listEl) return;

  const codeInput = document.getElementById('reqCodeInput');
  const titleInput = document.getElementById('reqTitleInput');
  const noteInput = document.getElementById('reqNoteInput');
  const honeypotInput = document.getElementById('reqHoneypot');
  const existingMatchEl = document.getElementById('reqExistingMatch');
  const msgEl = document.getElementById('reqFormMsg');
  const submitBtn = document.getElementById('reqSubmitBtn');
  const guestBarEl = document.getElementById('requestsGuestBar');
  const checkinHostEl = document.getElementById('requestsCheckinHost');
  const filterTabsEl = document.getElementById('reqFilterTabs');
  const sortTabsEl = document.getElementById('reqSortTabs');

  let manifestByCode = Object.create(null);
  let loadedRequests = [];
  let activeFilter = 'open';
  let activeSort = 'top';

  function getCommunity() {
    return typeof globalThis !== 'undefined' ? globalThis.AMAESCommunity : null;
  }

  function renderGuestBar() {
    if (!guestBarEl) return;
    guestBarEl.textContent = '';
    const comm = getCommunity();
    if (!comm) return;
    const sess = comm.loadGuestSession();
    if (!sess) return;
    const badge = document.createElement('span');
    badge.className = 'guest-session-pill';
    badge.textContent = 'Guest: ' + sess.nickname;
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'comment-action-btn';
    resetBtn.textContent = 'Reset ID';
    resetBtn.addEventListener('click', function () {
      comm.clearGuestSession();
      renderGuestBar();
      fetchRequests();
    });
    guestBarEl.appendChild(badge);
    guestBarEl.appendChild(resetBtn);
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

  function renderRequests() {
    const comm = getCommunity();
    listEl.textContent = '';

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
      msg.textContent = 'Requests load on the live portal.';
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
        err.className = 'empty-state';
        err.textContent = 'Could not load requests right now.';
        listEl.appendChild(err);
      });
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

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    const comm = getCommunity();
    if (!comm) return;
    const code = normalizeCode(codeInput.value);
    const title = String(titleInput.value || '').trim();
    const note = String(noteInput.value || '').trim();
    if (!/^[A-Z]{2,8}\d{3,5}[A-Z]?$/.test(code)) {
      msgEl.textContent = 'Enter a valid subject code (e.g. IT6399, GE6116).';
      return;
    }
    if (title.length < 3) {
      msgEl.textContent = 'Subject name must be at least 3 characters.';
      return;
    }
    msgEl.textContent = '';
    submitBtn.disabled = true;

    comm.ensureGuestSession(checkinHostEl)
      .then(function () {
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
        codeInput.value = '';
        titleInput.value = '';
        noteInput.value = '';
        checkExistingArchiveMatch();
        msgEl.textContent = res.data.merged
          ? (code + ' was already requested — added your upvote.')
          : ('Request submitted for ' + code + '.');
        fetchRequests();
      })
      .catch(function (err) {
        if (err && err.message !== 'cancelled') {
          msgEl.textContent = 'Could not submit request.';
        }
      })
      .finally(function () { submitBtn.disabled = false; });
  });

  renderGuestBar();

  const manifestUrl = window.location.protocol === 'file:' ? 'data/manifest.json' : '/data/manifest.json';
  fetch(manifestUrl, { cache: 'no-cache', headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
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
      fetchRequests();
    });
}());
