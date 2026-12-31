/* AMAES Toolkit Portal Offline Service Worker
 * - Cache-first for immutable content-hashed bundles & static media
 * - Network-first with offline cache fallback for visited pages & /data/courses/*.json
 * - Never intercepts cross-origin APIs, Turnstile, ads, or /mod
 */
'use strict';

const ASSET_CACHE = 'amaes-assets-v1';
const PAGE_CACHE = 'amaes-pages-v1';
const VALID_CACHES = [ASSET_CACHE, PAGE_CACHE];
const MAX_CACHED_PAGES = 160;

const IMMUTABLE_ASSET_RE = /^\/assets\/(?:(?:site|courses|dashboard|search|community|requests|mod|changelog)\.[a-f0-9]{8}\.(?:css|js)|search-[a-z]+\.[a-f0-9]{8}\.json|[^/]+\.(?:webp|png|svg))$/i;
const COURSE_DATA_RE = /^\/data\/(?:courses\/[A-Z0-9_-]+\.json|manifest\.json|shs-catalog\.json)$/i;

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (VALID_CACHES.indexOf(key) === -1 && key.indexOf('amaes-') === 0) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function trimPageCache() {
  return caches.open(PAGE_CACHE).then(function (cache) {
    return cache.keys().then(function (keys) {
      if (keys.length <= MAX_CACHED_PAGES) return;
      const excess = keys.slice(0, keys.length - MAX_CACHED_PAGES);
      return Promise.all(excess.map(function (req) { return cache.delete(req); }));
    });
  }).catch(function () {});
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  if (url.origin !== self.location.origin) return;
  const pathname = url.pathname || '/';
  if (
    pathname === '/sw.js' ||
    pathname === '/mod' ||
    pathname === '/mod.html' ||
    pathname === '/404' ||
    pathname === '/404.html' ||
    pathname === '/:403' ||
    pathname === '/:500' ||
    pathname.indexOf('/downloads/') === 0
  ) {
    return;
  }

  // 1. Immutable hashed bundles, search shards & static logos -> Cache-first
  if (IMMUTABLE_ASSET_RE.test(pathname)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(function (cache) {
        return cache.match(req).then(function (hit) {
          if (hit) return hit;
          return fetch(req).then(function (res) {
            if (res && res.status === 200 && res.type === 'basic') {
              cache.put(req, res.clone()).catch(function () {});
            }
            return res;
          });
        });
      })
    );
    return;
  }

  // 2. Course pages, portal navigations & course archive JSON -> Network-first with offline fallback
  if (req.mode === 'navigate' || COURSE_DATA_RE.test(pathname)) {
    event.respondWith(
      fetch(req)
        .then(function (res) {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(PAGE_CACHE).then(function (cache) {
              return cache.put(req, copy).then(trimPageCache);
            }).catch(function () {});
          }
          return res;
        })
        .catch(function () {
          return caches.open(PAGE_CACHE).then(function (cache) {
            return cache.match(req).then(function (cached) {
              if (cached) return cached;
              if (req.mode === 'navigate') {
                return cache.match('/') || new Response('Offline — connect to the internet to load uncached courses.', {
                  status: 503,
                  headers: { 'Content-Type': 'text/plain; charset=utf-8' }
                });
              }
              return new Response('{}', {
                status: 503,
                headers: { 'Content-Type': 'application/json' }
              });
            });
          });
        })
    );
  }
});
