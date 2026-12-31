(function () {
  var group = document.getElementById('changelogFilterGroup');
  var entries = document.querySelectorAll('.changelog-entry');
  if (group) {
    group.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-cl-filter]') : null;
      if (!btn) return;
      var filter = btn.getAttribute('data-cl-filter') || 'all';
      group.querySelectorAll('[data-cl-filter]').forEach(function (b) {
        var active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      entries.forEach(function (card) {
        var scope = card.getAttribute('data-cl-scope') || '';
        card.hidden = filter !== 'all' && scope !== filter;
      });
    });
  }

  if (window.location.protocol !== 'file:' && typeof fetch === 'function') {
    var base = 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev';
    var stRelay = document.getElementById('stRelay');
    var stRelayDot = document.getElementById('stRelayDot');
    var stDb = document.getElementById('stDb');
    var stDbDot = document.getElementById('stDbDot');

    fetch(base + '/v1/config', { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('err');
        if (stRelay) stRelay.textContent = 'Operational';
        if (stRelayDot) stRelayDot.classList.add('is-ok');
      })
      .catch(function () {
        if (stRelay) stRelay.textContent = 'Degraded';
        if (stRelayDot) stRelayDot.classList.add('is-warn');
      });

    fetch(base + '/v1/community/summary', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(function () {
        if (stDb) stDb.textContent = 'Operational';
        if (stDbDot) stDbDot.classList.add('is-ok');
      })
      .catch(function () {
        if (stDb) stDb.textContent = 'Degraded';
        if (stDbDot) stDbDot.classList.add('is-warn');
      });
  }
}());
