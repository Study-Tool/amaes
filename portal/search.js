(function () {
  'use strict';

  const MAX_RESULTS = 50;
  const MAX_HIGHLIGHT_SPANS = 16;

  function createWorkerScope(hostMode) {
    'use strict';

    const FLAG_CONFLICTED = 1;
    const FLAG_TRUNCATED = 2;
    const FLAG_EXCEL_DATE = 4;
    const FLAG_UNANSWERED = 8;
    const FLAG_BROKEN_KEY = 16;
    const WORKER_MAX_RESULTS = 50;
    const TIER_RANK = {
      verified: 0,
      study_guide: 1,
      uncategorized: 2,
      unanswered: 3
    };
    const IDB_NAME = 'amaes_portal_search_cache_v1';
    const IDB_VERSION = 1;
    const IDB_STORE = 'shards';

    const NON_ASCII_RE = /[^\x00-\x7f]/;

    function normalizeText(text) {
      let str = String(text || '');
      if (!NON_ASCII_RE.test(str)) {
        return str.toLowerCase().replace(/\s+/g, ' ').trim();
      }
      str = str
        .toLowerCase()
        .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
        .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
        .replace(/[\u2013\u2014]/g, '-');
      if (typeof str.normalize === 'function') {
        str = str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      }
      return str.replace(/\s+/g, ' ').trim();
    }

    function splitQueryTerms(normalizedQuery) {
      const str = String(normalizedQuery || '').trim();
      if (!str) return [];
      const raw = str.split(/\s+/);
      const terms = [];
      const seen = Object.create(null);

      for (let i = 0; i < raw.length; i += 1) {
        let tok = raw[i];
        if (!tok) continue;

        // Strip outer leading sentence punctuation while keeping a single leading dot before alphanumeric (e.g. ".net")
        tok = tok.replace(/^[(\[{"',;!?]+/, '');
        if (/^\.\.+/.test(tok)) {
          tok = tok.replace(/^\.+/, '');
        } else if (/^\.(?![a-z0-9])/i.test(tok)) {
          tok = tok.slice(1);
        }

        // Strip outer trailing sentence punctuation & trailing dots while preserving '+', '#', and internal dots (e.g. "c++", "c#", "0.1225")
        tok = tok.replace(/[)\]}"',;:!?.]+$/, '');

        if (!tok) continue;
        if (!seen[tok]) {
          seen[tok] = true;
          terms.push(tok);
        }
      }
      return terms;
    }

    function tokenize(text) {
      return splitQueryTerms(normalizeText(text));
    }

    function isSpaceCode(code) {
      return code === 32 || (code >= 9 && code <= 13) || code === 160;
    }

    function isBeforeBoundaryCode(code) {
      // [\s(\[{"'`,;:/-]
      if (isSpaceCode(code)) return true;
      return code === 40 || code === 91 || code === 123 || code === 34 || code === 39
        || code === 96 || code === 44 || code === 59 || code === 58 || code === 47 || code === 45;
    }

    function isAfterBoundaryCode(code) {
      // [\s)\]}"'`,;.?:!/\-]
      if (isSpaceCode(code)) return true;
      return code === 41 || code === 93 || code === 125 || code === 34 || code === 39
        || code === 96 || code === 44 || code === 59 || code === 46 || code === 63
        || code === 58 || code === 33 || code === 47 || code === 92 || code === 45;
    }

    function hasBoundaryMatch(haystack, needle) {
      if (!haystack || !needle) return false;
      const nLen = needle.length;
      const hLen = haystack.length;
      let pos = 0;
      while (pos <= hLen - nLen) {
        const idx = haystack.indexOf(needle, pos);
        if (idx === -1) return false;
        const okBefore = idx === 0 || isBeforeBoundaryCode(haystack.charCodeAt(idx - 1));
        if (okBefore) {
          const endIdx = idx + nLen;
          const okAfter = endIdx === hLen || isAfterBoundaryCode(haystack.charCodeAt(endIdx));
          if (okAfter) return true;
        }
        pos = idx + 1;
      }
      return false;
    }

    function createSearchEngine() {
      let docs = [];
      let courses = Object.create(null);
      let courseAliasMap = Object.create(null);
      let tierCounts = { verified: 0, study_guide: 0, uncategorized: 0, unanswered: 0 };
      let loadedTiers = { verified: false, study_guide: false, uncategorized: false, unanswered: false };

      function registerCourseAliasEntry(code, meta) {
        if (!code || !meta || typeof meta !== 'object') return;
        const codeNorm = normalizeText(code);
        const title = String(meta.t || code);
        const titleNorm = normalizeText(title);
        const rawAliases = Array.isArray(meta.a) ? meta.a : [];
        const aliases = [];
        const aliasNorms = [];
        const seenNorm = Object.create(null);
        for (let i = 0; i < rawAliases.length; i += 1) {
          const clean = String(rawAliases[i] || '').trim();
          const norm = normalizeText(clean);
          if (clean && norm && !seenNorm[norm]) {
            seenNorm[norm] = true;
            aliases.push(clean);
            aliasNorms.push(norm);
          }
        }
        const parts = [];
        if (codeNorm) parts.push(codeNorm);
        if (titleNorm && titleNorm !== codeNorm) parts.push(titleNorm);
        for (let i = 0; i < aliasNorms.length; i += 1) {
          parts.push(aliasNorms[i]);
        }
        courseAliasMap[code] = {
          code: code,
          title: title,
          path: String(meta.p || '/courses/'),
          dept: String(meta.d || 'other'),
          aliases: aliases,
          codeNorm: codeNorm,
          titleNorm: titleNorm,
          aliasNorms: aliasNorms,
          combinedNorm: parts.join(' ')
        };
      }

      function reset() {
        docs = [];
        courses = Object.create(null);
        courseAliasMap = Object.create(null);
        tierCounts = { verified: 0, study_guide: 0, uncategorized: 0, unanswered: 0 };
        loadedTiers = { verified: false, study_guide: false, uncategorized: false, unanswered: false };
      }

      function addShard(shard) {
        if (!shard || typeof shard !== 'object' || !Array.isArray(shard.items)) return 0;
        const tier = shard.tier || 'study_guide';
        const tierRank = Object.prototype.hasOwnProperty.call(TIER_RANK, tier) ? TIER_RANK[tier] : 3;

        if (shard.courses && typeof shard.courses === 'object') {
          const keys = Object.keys(shard.courses);
          for (let i = 0; i < keys.length; i += 1) {
            const code = keys[i];
            const incoming = shard.courses[code];
            if (!courses[code]) {
              courses[code] = incoming;
            } else if (
              incoming &&
              Array.isArray(incoming.a) &&
              incoming.a.length > 0 &&
              (!Array.isArray(courses[code].a) || courses[code].a.length === 0)
            ) {
              courses[code] = Object.assign({}, courses[code], { a: incoming.a.slice() });
            }
            registerCourseAliasEntry(code, courses[code]);
          }
        }

        const items = shard.items;
        let added = 0;
        for (let i = 0; i < items.length; i += 1) {
          const raw = items[i];
          if (!raw) continue;
          const q = String(raw.q || '');
          const a = String(raw.a || '');
          const wa = Array.isArray(raw.wa)
            ? raw.wa.map(function (v) { return String(v || '').trim(); }).filter(Boolean)
            : [];
          const ch = Array.isArray(raw.ch)
            ? raw.ch.map(function (v) { return String(v || '').trim(); }).filter(Boolean)
            : [];
          if (!q || (!a && wa.length === 0)) continue;

          const codes = Array.isArray(raw.c)
            ? raw.c.filter(Boolean).map(String)
            : (raw.c ? [String(raw.c)] : (tier === 'uncategorized' ? ['UNCATEGORIZED'] : []));
          const id = docs.length;
          const qNorm = normalizeText(q);
          const aNorm = normalizeText(a);
          const waNorm = wa.length > 0 ? normalizeText(wa.join(' ')) : '';
          const codeNorm = normalizeText(codes.join(' '));
          const rawFlags = Number(raw.f) || 0;
          const isUnanswered = !a || tier === 'unanswered' || (rawFlags & FLAG_UNANSWERED) !== 0;
          const finalFlags = isUnanswered ? (rawFlags | FLAG_UNANSWERED) : rawFlags;
          const qaKey = isUnanswered
            ? ('unanswered\0' + ((finalFlags & FLAG_BROKEN_KEY) ? '1\0' : '0\0') + qNorm)
            : (qNorm + '\0' + aNorm);
          const blobParts = [];
          if (codeNorm) blobParts.push(codeNorm);
          blobParts.push(qNorm);
          if (aNorm) blobParts.push(aNorm);
          if (waNorm) blobParts.push(waNorm);
          const blob = blobParts.join(' ');

          docs.push({
            id: id,
            tier: tier,
            tierRank: tierRank,
            codes: codes,
            q: q,
            a: a,
            wa: wa,
            ch: ch,
            qNorm: qNorm,
            aNorm: aNorm,
            waNorm: waNorm,
            codeNorm: codeNorm,
            qaKey: qaKey,
            blob: blob,
            xr: raw.xr === 'agree' || raw.xr === 'conflict' ? raw.xr : '',
            xa: raw.xa || null,
            f: finalFlags
          });

          added += 1;
        }

        tierCounts[tier] = (tierCounts[tier] || 0) + added;
        loadedTiers[tier] = true;
        return added;
      }

      function matchesFilters(doc, scope, agreeOnly) {
        if (scope && scope !== 'all' && doc.tier !== scope) return false;
        if (agreeOnly && doc.xr !== 'agree') return false;
        return true;
      }

      function scoreDoc(doc, qNormQuery, queryUpper, uniqueTerms, matchedCount, isRelaxed, matchedCourseCodeSet) {
        let score = 0;

        let exactCodeMatch = false;
        let bestAliasRank = 0;
        for (let i = 0; i < doc.codes.length; i += 1) {
          const codeStr = String(doc.codes[i]);
          if (codeStr.toUpperCase() === queryUpper) {
            exactCodeMatch = true;
            break;
          }
          const aliasRank = matchedCourseCodeSet && matchedCourseCodeSet[codeStr] ? matchedCourseCodeSet[codeStr] : 0;
          if (aliasRank > bestAliasRank) bestAliasRank = aliasRank;
        }
        if (exactCodeMatch) {
          score += 10000;
        } else if (bestAliasRank === 2) {
          score += 8000;
        } else if (bestAliasRank === 1) {
          score += 3000;
        }

        if (qNormQuery) {
          const qIdx = doc.qNorm.indexOf(qNormQuery);
          if (qIdx !== -1) {
            score += 4000;
            if (hasBoundaryMatch(doc.qNorm, qNormQuery)) {
              score += 1500;
            }
            if (qIdx === 0) {
              score += 300;
            }
          }

          if (doc.aNorm && doc.aNorm.indexOf(qNormQuery) !== -1) {
            score += 2500;
            if (hasBoundaryMatch(doc.aNorm, qNormQuery)) {
              score += 1000;
            }
          }

          if (doc.waNorm && doc.waNorm.indexOf(qNormQuery) !== -1) {
            score += 1200;
          }
        }

        let boundaryHits = 0;
        const termCount = uniqueTerms.length;
        for (let i = 0; i < termCount; i += 1) {
          if (hasBoundaryMatch(doc.blob, uniqueTerms[i])) {
            boundaryHits += 1;
          }
        }

        if (!isRelaxed) {
          score += 1200;
          if (termCount > 0) {
            score += Math.round((boundaryHits / termCount) * 1200);
          }
        } else if (termCount > 0) {
          score += Math.round((matchedCount / termCount) * 800)
            + Math.round((boundaryHits / termCount) * 400);
        }

        if (doc.tier === 'verified') score += 180;
        else if (doc.tier === 'study_guide') score += 90;
        else if (doc.tier === 'unanswered') {
          score += (doc.f & FLAG_BROKEN_KEY) ? -55 : -40;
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
        const limit = Number(opts.limit) > 0 ? Number(opts.limit) : WORKER_MAX_RESULTS;
        const trimmed = String(rawQuery || '').trim();
        const qNormQuery = normalizeText(trimmed);
        const uniqueTerms = splitQueryTerms(qNormQuery);

        if (!trimmed || uniqueTerms.length === 0) {
          return {
            tooShort: true,
            query: trimmed,
            totalMatches: 0,
            totalRawMatches: 0,
            relaxed: false,
            matchedCourses: [],
            results: []
          };
        }

        const queryUpper = trimmed.toUpperCase();
        const termCount = uniqueTerms.length;

        // 0. Check course codes, titles, and aliases first
        const matchedCourseCodeSet = Object.create(null);
        const matchedCourseEntries = [];
        const courseKeys = Object.keys(courseAliasMap);
        for (let i = 0; i < courseKeys.length; i += 1) {
          const entry = courseAliasMap[courseKeys[i]];
          if (!entry) continue;
          let isExact = false;
          if (qNormQuery && (entry.codeNorm === qNormQuery || entry.titleNorm === qNormQuery)) {
            isExact = true;
          } else if (qNormQuery) {
            for (let k = 0; k < entry.aliasNorms.length; k += 1) {
              if (entry.aliasNorms[k] === qNormQuery) {
                isExact = true;
                break;
              }
            }
          }
          let allTermsInCourse = false;
          if (!isExact && entry.combinedNorm && termCount > 0) {
            allTermsInCourse = true;
            for (let t = 0; t < termCount; t += 1) {
              if (!hasBoundaryMatch(entry.combinedNorm, uniqueTerms[t])) {
                allTermsInCourse = false;
                break;
              }
            }
          }
          if (isExact || allTermsInCourse) {
            matchedCourseCodeSet[entry.code] = isExact ? 2 : 1;
            matchedCourseEntries.push({
              code: entry.code,
              title: entry.title,
              path: entry.path,
              aliases: entry.aliases.slice(),
              exact: isExact
            });
          }
        }
        matchedCourseEntries.sort(function (a, b) {
          if (a.exact !== b.exact) return a.exact ? -1 : 1;
          return a.code.localeCompare(b.code);
        });
        const matchedCourses = matchedCourseEntries.slice(0, 6).map(function (mc) {
          return {
            code: mc.code,
            title: mc.title,
            path: mc.path,
            aliases: mc.aliases
          };
        });

        // 1. Filter + Strict All-Terms Substring AND-Scan (or course alias/title/code match)
        const filtered = [];
        const strictMatched = [];
        for (let i = 0; i < docs.length; i += 1) {
          const doc = docs[i];
          if (!matchesFilters(doc, scope, agreeOnly)) continue;
          filtered.push(doc);

          let aliasMatched = false;
          for (let c = 0; c < doc.codes.length; c += 1) {
            if (matchedCourseCodeSet[doc.codes[c]]) {
              aliasMatched = true;
              break;
            }
          }

          let allMatched = aliasMatched;
          if (!allMatched) {
            allMatched = true;
            for (let t = 0; t < termCount; t += 1) {
              if (doc.blob.indexOf(uniqueTerms[t]) === -1) {
                allMatched = false;
                break;
              }
            }
          }
          if (allMatched) {
            strictMatched.push(doc);
          }
        }

        // 2. Relaxed Most-Terms Fallback ONLY when strict AND yields 0 AND >= 2 terms
        let isRelaxed = false;
        const candidates = [];
        if (strictMatched.length > 0) {
          for (let i = 0; i < strictMatched.length; i += 1) {
            candidates.push({ doc: strictMatched[i], matchedCount: termCount });
          }
        } else if (termCount >= 2) {
          const minNeeded = Math.max(2, Math.ceil(termCount * 0.6));
          for (let i = 0; i < filtered.length; i += 1) {
            const doc = filtered[i];
            let matchedCount = 0;
            for (let t = 0; t < termCount; t += 1) {
              if (doc.blob.indexOf(uniqueTerms[t]) !== -1) {
                matchedCount += 1;
              }
            }
            if (matchedCount >= minNeeded) {
              candidates.push({ doc: doc, matchedCount: matchedCount });
            }
          }
          if (candidates.length > 0) {
            isRelaxed = true;
          }
        }

        // 3. Score
        const scored = [];
        for (let i = 0; i < candidates.length; i += 1) {
          const item = candidates[i];
          scored.push({
            doc: item.doc,
            score: scoreDoc(item.doc, qNormQuery, queryUpper, uniqueTerms, item.matchedCount, isRelaxed, matchedCourseCodeSet)
          });
        }

        // 4. Sort
        scored.sort(function (a, b) {
          if (b.score !== a.score) return b.score - a.score;
          if (a.doc.tierRank !== b.doc.tierRank) return a.doc.tierRank - b.doc.tierRank;
          return a.doc.id - b.doc.id;
        });

        const totalRawMatches = scored.length;

        // 5. Cross-Tier Deduplication into shallow-cloned result objects (never mutating docs[])
        const deduped = [];
        if (scope === 'all') {
          const verifiedCoveredByQ = new Map();
          for (let i = 0; i < scored.length; i += 1) {
            const d = scored[i].doc;
            if (d.tier === 'verified') {
              let codeSet = verifiedCoveredByQ.get(d.qNorm);
              if (!codeSet) {
                codeSet = new Set();
                verifiedCoveredByQ.set(d.qNorm, codeSet);
              }
              for (let c = 0; c < d.codes.length; c += 1) {
                if (d.codes[c]) codeSet.add(d.codes[c]);
              }
            }
          }

          const seenQa = new Map();
          for (let i = 0; i < scored.length; i += 1) {
            const doc = scored[i].doc;
            const isBrokenKeyDoc = (doc.f & FLAG_BROKEN_KEY) !== 0;
            let effectiveCodes = doc.codes;
            if (doc.tier === 'unanswered' && !isBrokenKeyDoc) {
              const coveredSet = verifiedCoveredByQ.get(doc.qNorm);
              if (coveredSet && effectiveCodes.length > 0) {
                const remainingCodes = [];
                for (let c = 0; c < effectiveCodes.length; c += 1) {
                  if (!coveredSet.has(effectiveCodes[c])) {
                    remainingCodes.push(effectiveCodes[c]);
                  }
                }
                if (remainingCodes.length === 0) continue;
                effectiveCodes = remainingCodes;
              }
            }

            const existingIdx = seenQa.get(doc.qaKey);
            if (existingIdx === undefined) {
              const clone = Object.assign({}, doc, {
                codes: effectiveCodes.slice(),
                wa: doc.wa ? doc.wa.slice() : [],
                ch: doc.ch ? doc.ch.slice() : [],
                alsoInTiers: []
              });
              seenQa.set(doc.qaKey, deduped.length);
              deduped.push(clone);
            } else {
              const keeper = deduped[existingIdx];
              for (let c = 0; c < effectiveCodes.length; c += 1) {
                const code = effectiveCodes[c];
                if (code && keeper.codes.indexOf(code) === -1) {
                  keeper.codes.push(code);
                }
              }
              if (doc.tier && doc.tier !== keeper.tier && keeper.alsoInTiers.indexOf(doc.tier) === -1) {
                keeper.alsoInTiers.push(doc.tier);
              }
            }
          }
        } else {
          for (let i = 0; i < scored.length; i += 1) {
            const doc = scored[i].doc;
            deduped.push(Object.assign({}, doc, {
              codes: doc.codes.slice(),
              wa: doc.wa ? doc.wa.slice() : [],
              ch: doc.ch ? doc.ch.slice() : [],
              alsoInTiers: []
            }));
          }
        }

        // 6. Slice to limit
        const cap = Math.min(limit, deduped.length);
        const out = deduped.slice(0, cap);

        return {
          tooShort: false,
          query: trimmed,
          totalMatches: deduped.length,
          totalRawMatches: totalRawMatches,
          relaxed: isRelaxed,
          matchedCourses: matchedCourses,
          results: out
        };
      }

      return {
        addShard: addShard,
        reset: reset,
        search: search,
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

    // IndexedDB persistence helpers (safe non-blocking fallback on any error/quota/private mode)
    function getIdbFactory() {
      try {
        if (typeof indexedDB !== 'undefined' && indexedDB) return indexedDB;
        if (typeof self !== 'undefined' && self && self.indexedDB) return self.indexedDB;
      } catch (_) {}
      return null;
    }

    function openSearchCacheDb() {
      return new Promise(function (resolve) {
        const idb = getIdbFactory();
        if (!idb || typeof idb.open !== 'function') {
          resolve(null);
          return;
        }
        try {
          const req = idb.open(IDB_NAME, IDB_VERSION);
          let settled = false;
          function finish(db) {
            if (settled) return;
            settled = true;
            resolve(db);
          }
          req.onupgradeneeded = function () {
            try {
              const db = req.result;
              if (db && !db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE, { keyPath: 'path' });
              }
            } catch (_) {}
          };
          req.onsuccess = function () {
            const db = req.result || null;
            if (db) {
              db.onversionchange = function () {
                try { db.close(); } catch (_) {}
              };
            }
            finish(db);
          };
          req.onerror = function () { finish(null); };
          req.onblocked = function () { finish(null); };
        } catch (_) {
          resolve(null);
        }
      });
    }

    function deleteCachedShard(db, shardPath) {
      return new Promise(function (resolve) {
        if (!db) {
          resolve();
          return;
        }
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          const store = tx.objectStore(IDB_STORE);
          store.delete(shardPath);
          tx.oncomplete = function () { resolve(); };
          tx.onerror = function () { resolve(); };
          tx.onabort = function () { resolve(); };
        } catch (_) {
          resolve();
        }
      });
    }

    function readCachedShard(shardPath, expectedTier) {
      return openSearchCacheDb().then(function (db) {
        if (!db) return null;
        return new Promise(function (resolve) {
          try {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const store = tx.objectStore(IDB_STORE);
            const req = store.get(shardPath);
            let settled = false;
            function finish(val) {
              if (settled) return;
              settled = true;
              resolve(val);
            }
            req.onsuccess = function () {
              const rec = req.result;
              if (!rec) {
                finish(null);
                return;
              }
              const valid = typeof rec === 'object'
                && rec.schemaVersion === 1
                && rec.tier === expectedTier
                && Array.isArray(rec.items);
              if (!valid) {
                deleteCachedShard(db, shardPath).then(function () {
                  finish(null);
                });
                return;
              }
              finish(rec);
            };
            req.onerror = function () { finish(null); };
            tx.onabort = function () { finish(null); };
            tx.onerror = function () { finish(null); };
          } catch (_) {
            resolve(null);
          }
        });
      });
    }

    function writeCachedShard(shardPath, shard) {
      return openSearchCacheDb().then(function (db) {
        if (!db || !shard || shard.schemaVersion !== 1 || !Array.isArray(shard.items)) return;
        return new Promise(function (resolve) {
          try {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const store = tx.objectStore(IDB_STORE);
            store.put({
              path: shardPath,
              schemaVersion: shard.schemaVersion,
              tier: shard.tier,
              courses: shard.courses || {},
              items: shard.items,
              savedAt: Date.now()
            });
            tx.oncomplete = function () { resolve(); };
            tx.onerror = function () { resolve(); };
            tx.onabort = function () { resolve(); };
          } catch (_) {
            resolve();
          }
        });
      });
    }

    function evictStaleShards(activePaths) {
      const keep = Object.create(null);
      if (Array.isArray(activePaths)) {
        for (let i = 0; i < activePaths.length; i += 1) {
          if (activePaths[i]) keep[String(activePaths[i])] = true;
        }
      }
      return openSearchCacheDb().then(function (db) {
        if (!db) return;
        return new Promise(function (resolve) {
          try {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const store = tx.objectStore(IDB_STORE);
            if (typeof store.getAllKeys === 'function') {
              const req = store.getAllKeys();
              req.onsuccess = function () {
                const keys = Array.isArray(req.result) ? req.result : [];
                for (let i = 0; i < keys.length; i += 1) {
                  const k = keys[i];
                  if (!keep[String(k)]) {
                    try { store.delete(k); } catch (_) {}
                  }
                }
              };
            } else if (typeof store.openCursor === 'function') {
              const req = store.openCursor();
              req.onsuccess = function () {
                const cursor = req.result;
                if (!cursor) return;
                if (!keep[String(cursor.key)]) {
                  try { cursor.delete(); } catch (_) {}
                }
                cursor.continue();
              };
            }
            tx.oncomplete = function () { resolve(); };
            tx.onerror = function () { resolve(); };
            tx.onabort = function () { resolve(); };
          } catch (_) {
            resolve();
          }
        });
      });
    }

    if (hostMode === true) {
      return {
        FLAG_CONFLICTED: FLAG_CONFLICTED,
        FLAG_TRUNCATED: FLAG_TRUNCATED,
        FLAG_EXCEL_DATE: FLAG_EXCEL_DATE,
        FLAG_UNANSWERED: FLAG_UNANSWERED,
        FLAG_BROKEN_KEY: FLAG_BROKEN_KEY,
        normalizeText: normalizeText,
        splitQueryTerms: splitQueryTerms,
        tokenize: tokenize,
        createSearchEngine: createSearchEngine,
        readCachedShard: readCachedShard,
        writeCachedShard: writeCachedShard,
        evictStaleShards: evictStaleShards
      };
    }

    // Isolated Web Worker message loop
    const workerEngine = createSearchEngine();

    async function loadShardInWorker(msg) {
      const tier = msg.tier;
      const shardPath = msg.path;
      const url = msg.url;
      try {
        let shard = await readCachedShard(shardPath, tier);
        const cached = Boolean(shard);
        if (!shard) {
          const res = await fetch(url, {
            cache: 'force-cache',
            headers: { Accept: 'application/json' }
          });
          if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
          shard = await res.json();
          if (!shard || shard.schemaVersion !== 1 || !Array.isArray(shard.items)) {
            throw new Error('Invalid shard payload for ' + tier);
          }
          writeCachedShard(shardPath, shard).catch(function () {});
        }
        workerEngine.addShard(shard);
        self.postMessage({
          type: 'shardLoaded',
          tier: tier,
          path: shardPath,
          cached: cached,
          stats: workerEngine.getStats(),
          courses: shard.courses || {}
        });
      } catch (err) {
        self.postMessage({
          type: 'shardError',
          tier: tier,
          path: shardPath,
          error: err && err.message ? err.message : 'network error'
        });
      }
    }

    if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
      self.onmessage = function (ev) {
        const msg = ev && ev.data ? ev.data : null;
        if (!msg || typeof msg.type !== 'string') return;
        if (msg.type === 'loadShard') {
          loadShardInWorker(msg);
        } else if (msg.type === 'evictCache') {
          evictStaleShards(msg.activePaths).catch(function () {});
        } else if (msg.type === 'reset') {
          workerEngine.reset();
        } else if (msg.type === 'search') {
          const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now()
            : 0;
          const result = workerEngine.search(msg.query, msg.options);
          const elapsedMs = typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? (performance.now() - t0)
            : 0;
          self.postMessage({
            type: 'searchResult',
            requestId: msg.requestId,
            result: result,
            elapsedMs: elapsedMs
          });
        }
      };
      self.postMessage({ type: 'ready' });
    }
  }

  const core = createWorkerScope(true);
  const FLAG_CONFLICTED = core.FLAG_CONFLICTED;
  const FLAG_TRUNCATED = core.FLAG_TRUNCATED;
  const FLAG_EXCEL_DATE = core.FLAG_EXCEL_DATE;
  const FLAG_UNANSWERED = core.FLAG_UNANSWERED;
  const FLAG_BROKEN_KEY = core.FLAG_BROKEN_KEY;
  const normalizeText = core.normalizeText;
  const splitQueryTerms = core.splitQueryTerms;
  const tokenize = core.tokenize;
  const createSearchEngine = core.createSearchEngine;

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

  function buildHighlightSegments(text, terms, fullPhrase) {
    const raw = String(text || '');
    if (!raw) return [];

    // Build grapheme-safe normalized units with exact UTF-16 [start, end) ranges
    const units = [];
    const rawLen = raw.length;
    let idx = 0;
    while (idx < rawLen) {
      const unitStart = idx;
      const cp = raw.codePointAt(idx);
      const step = cp > 0xffff ? 2 : 1;
      idx += step;
      while (idx < rawLen) {
        const nextCode = raw.charCodeAt(idx);
        if (nextCode >= 0x0300 && nextCode <= 0x036f) {
          idx += 1;
        } else {
          break;
        }
      }
      const slice = raw.slice(unitStart, idx);
      if (/^\s+$/.test(slice)) {
        units.push({ normPiece: ' ', start: unitStart, end: idx, isSpace: true });
      } else {
        let piece = slice
          .toLowerCase()
          .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
          .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
          .replace(/[\u2013\u2014]/g, '-');
        if (typeof piece.normalize === 'function') {
          piece = piece.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        }
        units.push({ normPiece: piece, start: unitStart, end: idx, isSpace: false });
      }
    }

    // Trim leading/trailing whitespace and collapse runs just like normalizeText()
    let firstNonSpace = 0;
    while (firstNonSpace < units.length && units[firstNonSpace].isSpace) firstNonSpace += 1;
    let lastNonSpace = units.length - 1;
    while (lastNonSpace >= firstNonSpace && units[lastNonSpace].isSpace) lastNonSpace -= 1;

    if (firstNonSpace > lastNonSpace) {
      return [{ text: raw, match: false }];
    }

    let normStr = '';
    const normRanges = [];
    for (let u = firstNonSpace; u <= lastNonSpace; u += 1) {
      const unit = units[u];
      if (unit.isSpace) {
        const spaceStart = unit.start;
        let spaceEnd = unit.end;
        while (u + 1 <= lastNonSpace && units[u + 1].isSpace) {
          u += 1;
          spaceEnd = units[u].end;
        }
        normStr += ' ';
        normRanges.push([spaceStart, spaceEnd]);
      } else {
        const piece = unit.normPiece;
        for (let c = 0; c < piece.length; c += 1) {
          normStr += piece.charAt(c);
          normRanges.push([unit.start, unit.end]);
        }
      }
    }

    if (!normStr) {
      return [{ text: raw, match: false }];
    }

    const rawIntervals = [];
    const phraseNorm = normalizeText(fullPhrase);
    if (phraseNorm) {
      let pos = 0;
      let hits = 0;
      while (hits < MAX_HIGHLIGHT_SPANS) {
        const found = normStr.indexOf(phraseNorm, pos);
        if (found === -1) break;
        const startOff = normRanges[found][0];
        const endOff = normRanges[found + phraseNorm.length - 1][1];
        if (endOff > startOff) {
          rawIntervals.push([startOff, endOff]);
          hits += 1;
        }
        pos = found + phraseNorm.length;
      }
    }

    const cleanTerms = [];
    const seenTerm = Object.create(null);
    if (Array.isArray(terms)) {
      for (let i = 0; i < terms.length; i += 1) {
        const t = normalizeText(terms[i]);
        if (t && !seenTerm[t]) {
          seenTerm[t] = true;
          cleanTerms.push(t);
        }
      }
    }

    for (let tIdx = 0; tIdx < cleanTerms.length; tIdx += 1) {
      const term = cleanTerms[tIdx];
      let pos = 0;
      let hits = 0;
      while (hits < 32) {
        const found = normStr.indexOf(term, pos);
        if (found === -1) break;
        const startOff = normRanges[found][0];
        const endOff = normRanges[found + term.length - 1][1];
        if (endOff > startOff) {
          rawIntervals.push([startOff, endOff]);
          hits += 1;
        }
        pos = found + term.length;
      }
    }

    if (rawIntervals.length === 0) {
      return [{ text: raw, match: false }];
    }

    rawIntervals.sort(function (a, b) {
      return a[0] - b[0] || b[1] - a[1];
    });

    const merged = [];
    for (let i = 0; i < rawIntervals.length; i += 1) {
      const cur = rawIntervals[i];
      if (merged.length === 0) {
        merged.push([cur[0], cur[1]]);
      } else {
        const prev = merged[merged.length - 1];
        if (cur[0] <= prev[1]) {
          if (cur[1] > prev[1]) prev[1] = cur[1];
        } else {
          if (merged.length >= MAX_HIGHLIGHT_SPANS) break;
          merged.push([cur[0], cur[1]]);
        }
      }
    }

    const segments = [];
    let cursor = 0;
    for (let i = 0; i < merged.length; i += 1) {
      const span = merged[i];
      if (span[0] > cursor) {
        segments.push({ text: raw.slice(cursor, span[0]), match: false });
      }
      if (span[1] > span[0]) {
        segments.push({ text: raw.slice(span[0], span[1]), match: true });
      }
      cursor = span[1];
    }
    if (cursor < rawLen) {
      segments.push({ text: raw.slice(cursor), match: false });
    }
    return segments;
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
    const raw = String(canonicalPath || '/courses/').replace(/^\/+/, '');
    if (!isFileProtocol) {
      return '/' + raw;
    }
    const hashIdx = raw.indexOf('#');
    const hashPart = hashIdx !== -1 ? raw.slice(hashIdx) : '';
    const noHash = hashIdx !== -1 ? raw.slice(0, hashIdx) : raw;
    const qIdx = noHash.indexOf('?');
    const pathPart = qIdx !== -1 ? noHash.slice(0, qIdx) : noHash;
    const queryPart = qIdx !== -1 ? noHash.slice(qIdx) : '';
    let htmlPath;
    if (!pathPart) {
      htmlPath = 'index.html';
    } else if (pathPart.endsWith('/')) {
      htmlPath = pathPart + 'index.html';
    } else {
      htmlPath = pathPart.endsWith('.html') ? pathPart : pathPart + '.html';
    }
    return htmlPath + queryPart + hashPart;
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

  function appendHighlightedText(parentEl, text, terms, phrase) {
    const segs = buildHighlightSegments(text, terms, phrase);
    for (let i = 0; i < segs.length; i += 1) {
      const seg = segs[i];
      if (!seg.text) continue;
      if (seg.match) {
        const mark = document.createElement('mark');
        mark.className = 'search-hl';
        mark.textContent = seg.text;
        parentEl.appendChild(mark);
      } else {
        parentEl.appendChild(document.createTextNode(seg.text));
      }
    }
  }

  const TIER_LABELS = {
    verified: 'Verified',
    study_guide: 'Study Guide',
    uncategorized: 'Uncategorized',
    unanswered: 'Unanswered'
  };

  function renderResultCard(doc, courseMap, rankIndex, isFileProtocol, highlightTerms) {
    const flags = Number(doc.f) || 0;
    const isUnanswered = doc.tier === 'unanswered' || (flags & FLAG_UNANSWERED) !== 0 || !doc.a;
    const isBrokenKey = isUnanswered && (flags & FLAG_BROKEN_KEY) !== 0;

    const card = document.createElement('article');
    card.className = 'qa-card search-result-card'
      + (isUnanswered ? ' qa-unanswered-card' : '')
      + (isBrokenKey ? ' is-broken-key' : '');
    card.setAttribute('data-tier', doc.tier || (isUnanswered ? 'unanswered' : 'study_guide'));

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

    if (isUnanswered) {
      const unansBadge = document.createElement('span');
      unansBadge.className = 'qa-badge is-unanswered';
      unansBadge.textContent = 'Unanswered';
      badges.appendChild(unansBadge);

      const statusBadge = document.createElement('span');
      if (isBrokenKey) {
        statusBadge.className = 'qa-badge is-broken-key';
        statusBadge.textContent = 'Broken / Updated Key Warning';
      } else {
        statusBadge.className = 'qa-badge is-known-wrong';
        statusBadge.textContent = 'Known Wrong';
      }
      badges.appendChild(statusBadge);
    } else {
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
    }

    if (Array.isArray(doc.alsoInTiers) && doc.alsoInTiers.length > 0) {
      const alsoLabels = [];
      for (let i = 0; i < doc.alsoInTiers.length; i += 1) {
        const label = TIER_LABELS[doc.alsoInTiers[i]];
        if (label && alsoLabels.indexOf(label) === -1) {
          alsoLabels.push(label);
        }
      }
      if (alsoLabels.length > 0) {
        const alsoBadge = document.createElement('span');
        alsoBadge.className = 'qa-badge is-also-tier';
        alsoBadge.textContent = 'Also in ' + alsoLabels.join(' & ');
        badges.appendChild(alsoBadge);
      }
    }

    if (doc.xr === 'agree') {
      const agreeBadge = document.createElement('span');
      agreeBadge.className = 'qa-badge is-agree';
      agreeBadge.textContent = doc.tier === 'verified'
        ? 'Verified + Archive Agree'
        : 'Multi-Source Agreement';
      badges.appendChild(agreeBadge);
    } else if (doc.xr === 'conflict') {
      const conflictBadge = document.createElement('span');
      conflictBadge.className = 'qa-badge is-conflict';
      conflictBadge.textContent = 'Cross-Source Conflict';
      badges.appendChild(conflictBadge);
    } else if (flags & FLAG_CONFLICTED) {
      const conflictBadge = document.createElement('span');
      conflictBadge.className = 'qa-badge is-conflict';
      conflictBadge.textContent = 'Source Conflict';
      badges.appendChild(conflictBadge);
    }

    if (flags & FLAG_TRUNCATED) {
      const truncBadge = document.createElement('span');
      truncBadge.className = 'qa-badge is-caution';
      truncBadge.textContent = 'Truncated (255-char)';
      badges.appendChild(truncBadge);
    }

    if (flags & FLAG_EXCEL_DATE) {
      const dateBadge = document.createElement('span');
      dateBadge.className = 'qa-badge is-caution';
      dateBadge.textContent = 'Excel Date Suspect';
      badges.appendChild(dateBadge);
    }

    top.appendChild(leftGroup);
    top.appendChild(badges);

    let hlTerms = null;
    let hlPhrase = '';
    if (Array.isArray(highlightTerms) && highlightTerms.length > 0) {
      hlTerms = highlightTerms;
    } else if (highlightTerms && typeof highlightTerms === 'object') {
      if (Array.isArray(highlightTerms.terms) && highlightTerms.terms.length > 0) {
        hlTerms = highlightTerms.terms;
      }
      if (highlightTerms.phrase) {
        hlPhrase = String(highlightTerms.phrase);
      }
    }

    const qEl = document.createElement('div');
    qEl.className = 'qa-question';
    if (hlTerms || hlPhrase) {
      appendHighlightedText(qEl, doc.q, hlTerms || [], hlPhrase);
    } else {
      qEl.textContent = doc.q;
    }

    card.appendChild(top);
    card.appendChild(qEl);

    if (isUnanswered) {
      const waList = Array.isArray(doc.wa)
        ? doc.wa.map(function (v) { return String(v || '').trim(); }).filter(Boolean)
        : [];
      const chList = Array.isArray(doc.ch)
        ? doc.ch.map(function (v) { return String(v || '').trim(); }).filter(Boolean)
        : [];

      if (isBrokenKey) {
        const totalChoices = chList.length >= 2 ? chList.length : waList.length;
        const callout = document.createElement('div');
        callout.className = 'qa-broken-key-callout';
        callout.textContent = 'All recorded choices (' + totalChoices + ' of ' + totalChoices +
          ') were marked incorrect in past Moodle reviews. The instructor key may be broken or updated; do not rely on elimination alone.';
        card.appendChild(callout);
      }

      if (waList.length > 0) {
        const wrongRow = document.createElement('div');
        wrongRow.className = 'qa-wrong-row';
        const wrongLabel = document.createElement('span');
        wrongLabel.className = 'qa-wrong-label';
        wrongLabel.textContent = isBrokenKey ? 'Recorded Wrong Choices' : 'Known Wrong Choices';
        wrongRow.appendChild(wrongLabel);

        const wrongPills = document.createElement('div');
        wrongPills.className = 'qa-wrong-pills';
        for (let i = 0; i < waList.length; i += 1) {
          const pill = document.createElement('span');
          pill.className = 'qa-wrong-pill';
          if (hlTerms || hlPhrase) {
            appendHighlightedText(pill, waList[i], hlTerms || [], hlPhrase);
          } else {
            pill.textContent = waList[i];
          }
          wrongPills.appendChild(pill);
        }
        wrongRow.appendChild(wrongPills);
        card.appendChild(wrongRow);
      }

      if (!isBrokenKey && chList.length > 0) {
        const wrongKeySet = new Set();
        for (let i = 0; i < waList.length; i += 1) {
          const wk = normalizeOptionKey(waList[i]);
          if (wk) wrongKeySet.add(wk);
        }
        const remaining = [];
        for (let i = 0; i < chList.length; i += 1) {
          const ck = normalizeOptionKey(chList[i]);
          if (!ck || !wrongKeySet.has(ck)) {
            remaining.push(chList[i]);
          }
        }
        if (remaining.length > 0) {
          const remRow = document.createElement('div');
          remRow.className = 'qa-remaining-row';
          const remLabel = document.createElement('span');
          remLabel.className = 'qa-remaining-label';
          remLabel.textContent = 'Remaining Choices (Unverified)';
          remRow.appendChild(remLabel);

          const remPills = document.createElement('div');
          remPills.className = 'qa-wrong-pills';
          for (let i = 0; i < remaining.length; i += 1) {
            const pill = document.createElement('span');
            pill.className = 'qa-remaining-pill';
            if (hlTerms || hlPhrase) {
              appendHighlightedText(pill, remaining[i], hlTerms || [], hlPhrase);
            } else {
              pill.textContent = remaining[i];
            }
            remPills.appendChild(pill);
          }
          remRow.appendChild(remPills);
          card.appendChild(remRow);
        }
      }

      if (!isBrokenKey) {
        const note = document.createElement('p');
        note.className = 'qa-unanswered-note';
        note.textContent = 'No verified answer yet. Excluded options were marked incorrect in past Moodle reviews; check remaining choices carefully.';
        card.appendChild(note);
      }

      return card;
    }

    const ansRow = document.createElement('div');
    ansRow.className = 'qa-answer-row';

    const ansBox = document.createElement('div');
    ansBox.className = 'qa-answer-text';
    const ansLabel = document.createElement('span');
    ansLabel.className = 'qa-answer-label';
    ansLabel.textContent = doc.tier === 'verified' ? 'Answer' : 'Suggested Answer';
    const ansStrong = document.createElement('strong');
    if (hlTerms || hlPhrase) {
      appendHighlightedText(ansStrong, doc.a, hlTerms || [], hlPhrase);
    } else {
      ansStrong.textContent = doc.a;
    }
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

    card.appendChild(ansRow);

    const altList = Array.isArray(doc.xa)
      ? doc.xa
      : (typeof doc.xa === 'string' && doc.xa.trim() ? [doc.xa.trim()] : []);
    if (altList.length > 0 && (doc.xr === 'conflict' || (flags & FLAG_CONFLICTED))) {
      const details = document.createElement('details');
      details.className = 'qa-conflict-details';
      const summary = document.createElement('summary');
      summary.textContent = doc.xr === 'conflict'
        ? 'Cross-Source Conflict: View alternate archive answer'
        : 'View alternate conflicting answer(s)';
      const note = document.createElement('p');
      note.className = 'qa-conflict-note';
      const prefixText = doc.xr === 'conflict'
        ? 'Alternate archive reported a different answer: '
        : 'Alternate answer(s) found in source archive: ';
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
    FLAG_CONFLICTED: FLAG_CONFLICTED,
    FLAG_TRUNCATED: FLAG_TRUNCATED,
    FLAG_EXCEL_DATE: FLAG_EXCEL_DATE,
    FLAG_UNANSWERED: FLAG_UNANSWERED,
    FLAG_BROKEN_KEY: FLAG_BROKEN_KEY,
    normalizeText: normalizeText,
    splitQueryTerms: splitQueryTerms,
    tokenize: tokenize,
    buildHighlightSegments: buildHighlightSegments,
    intersectSorted: intersectSorted,
    mergeSortedUnique: mergeSortedUnique,
    resolveCourseHref: resolveCourseHref,
    createSearchEngine: createSearchEngine,
    renderResultCard: renderResultCard,
    copyTextWithFallback: copyTextWithFallback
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
  const retryBtn = document.getElementById('searchRetryBtn');
  const resultsEl = document.getElementById('globalSearchResults');
  const promptEl = document.getElementById('globalSearchPrompt');
  const emptyEl = document.getElementById('globalSearchEmpty');
  const countAllEl = document.getElementById('scopeCountAll');
  const countVerifiedEl = document.getElementById('scopeCountVerified');
  const countStudyEl = document.getElementById('scopeCountStudyGuide');
  const countUncatEl = document.getElementById('scopeCountUncategorized');
  const countUnansweredEl = document.getElementById('scopeCountUnanswered');

  if (!searchInput || !resultsEl) return;

  const isFileProtocol = typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
  const VALID_SCOPES = { all: true, verified: true, study_guide: true, uncategorized: true, unanswered: true };
  const SHARD_TIERS = ['verified', 'study_guide', 'uncategorized', 'unanswered'];

  const shardState = {
    verified: { status: 'pending', error: null, cached: false, path: null },
    study_guide: { status: 'pending', error: null, cached: false, path: null },
    uncategorized: { status: 'pending', error: null, cached: false, path: null },
    unanswered: { status: 'pending', error: null, cached: false, path: null }
  };

  let activeScope = 'all';
  let agreeOnly = false;
  let debounceTimer = null;
  let manifestLoaded = false;
  let manifestError = null;
  let manifestData = null;
  let isLoadingManifest = false;
  let retryInFlight = false;
  let latestSearchRequestId = 0;

  let latestStats = {
    totalIndexed: 0,
    tierCounts: { verified: 0, study_guide: 0, uncategorized: 0, unanswered: 0 },
    loadedTiers: { verified: false, study_guide: false, uncategorized: false, unanswered: false }
  };
  const mainCourseMap = Object.create(null);

  // Worker + synchronous main-thread fallback state
  let workerMode = 'fallback'; // 'booting' | 'ready' | 'fallback'
  let workerInstance = null;
  let workerBlobUrl = null;
  let workerWatchdogTimer = null;
  let fallbackEngine = null;
  const pendingWorkerQueue = [];
  const shardWaiters = Object.create(null); // tier -> Array<resolveFn>
  const shardRequests = Object.create(null); // tier -> { path, url }

  function mergeCoursesIntoMap(coursesObj) {
    if (!coursesObj || typeof coursesObj !== 'object') return;
    const keys = Object.keys(coursesObj);
    for (let i = 0; i < keys.length; i += 1) {
      const code = keys[i];
      const incoming = coursesObj[code];
      if (!mainCourseMap[code]) {
        mainCourseMap[code] = incoming;
      } else if (
        incoming &&
        Array.isArray(incoming.a) &&
        incoming.a.length > 0 &&
        (!Array.isArray(mainCourseMap[code].a) || mainCourseMap[code].a.length === 0)
      ) {
        mainCourseMap[code] = Object.assign({}, mainCourseMap[code], { a: incoming.a.slice() });
      }
    }
  }

  function resolveAssetUrl(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    return isFileProtocol ? clean : '/' + clean;
  }

  function resolveAbsoluteUrl(relPath) {
    const resolved = resolveAssetUrl(relPath);
    try {
      if (typeof URL === 'function' && typeof window !== 'undefined' && window.location && window.location.href) {
        return new URL(resolved, window.location.href).href;
      }
    } catch (_) {}
    return resolved;
  }

  function syncUrlState() {
    if (isFileProtocol || typeof window === 'undefined' || !window.history || !window.history.replaceState) return;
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
    if (!scopeTabs || typeof scopeTabs.querySelectorAll !== 'function') return;
    scopeTabs.querySelectorAll('[data-scope]').forEach(function (btn) {
      const isActive = btn.getAttribute('data-scope') === activeScope;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
  }

  function formatLoadError(err) {
    const detail = err && err.message ? err.message : (typeof err === 'string' ? err : 'network error');
    return isFileProtocol
      ? 'Could not load search shards over file:// (browser CORS restriction). Open via local HTTP server or study-tool-amaes.pages.dev.'
      : 'Failed to load search index: ' + detail;
  }

  function getStats() {
    if (workerMode === 'fallback' && fallbackEngine) {
      return fallbackEngine.getStats();
    }
    return latestStats;
  }

  function updateStatusDisplay(loadingNote, isError) {
    const stats = getStats();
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
    if (countUnansweredEl && stats.loadedTiers.unanswered) {
      countUnansweredEl.textContent = '(' + stats.tierCounts.unanswered.toLocaleString() + ')';
    }

    let readyCount = 0;
    let loadingCount = 0;
    let errorCount = 0;
    const failedNames = [];
    for (let i = 0; i < SHARD_TIERS.length; i += 1) {
      const t = SHARD_TIERS[i];
      const st = shardState[t].status;
      if (st === 'ready') readyCount += 1;
      else if (st === 'loading') loadingCount += 1;
      else if (st === 'error') {
        errorCount += 1;
        failedNames.push(TIER_LABELS[t] || t);
      }
    }

    const allDone = readyCount === SHARD_TIERS.length && errorCount === 0 && !isLoadingManifest && !manifestError;
    const hardError = Boolean(isError)
      || (!manifestLoaded && Boolean(manifestError) && !isLoadingManifest)
      || (errorCount === SHARD_TIERS.length && readyCount === 0 && loadingCount === 0 && !isLoadingManifest);

    if (statusDot) {
      let dotClass = 'is-loading';
      if (hardError) {
        dotClass = 'is-err';
      } else if (isLoadingManifest || loadingCount > 0) {
        dotClass = 'is-loading';
      } else if (errorCount > 0 && readyCount > 0) {
        dotClass = 'is-warn';
      } else if (allDone) {
        dotClass = 'is-ok';
      }
      statusDot.className = 'status-dot-sm ' + dotClass;
    }

    if (statusText) {
      const loadedParts = [];
      if (stats.loadedTiers.verified) loadedParts.push(stats.tierCounts.verified.toLocaleString() + ' Verified');
      if (stats.loadedTiers.study_guide) loadedParts.push(stats.tierCounts.study_guide.toLocaleString() + ' Study Guide');
      if (stats.loadedTiers.uncategorized) loadedParts.push(stats.tierCounts.uncategorized.toLocaleString() + ' Uncategorized');
      if (stats.loadedTiers.unanswered) loadedParts.push(stats.tierCounts.unanswered.toLocaleString() + ' Unanswered');

      if (loadingNote) {
        statusText.textContent = loadingNote;
      } else if (!manifestLoaded && manifestError) {
        statusText.textContent = manifestError;
      } else if (allDone) {
        const tierSummaryParts = [
          stats.tierCounts.verified.toLocaleString() + ' Verified',
          stats.tierCounts.study_guide.toLocaleString() + ' Study Guide',
          stats.tierCounts.uncategorized.toLocaleString() + ' Uncategorized'
        ];
        if (stats.loadedTiers.unanswered) {
          tierSummaryParts.push((stats.tierCounts.unanswered || 0).toLocaleString() + ' Unanswered');
        }
        statusText.textContent = 'All shards ready: ' + stats.totalIndexed.toLocaleString() +
          ' indexed (' + tierSummaryParts.join(', ') + ')';
      } else if (errorCount > 0 && loadingCount === 0 && !isLoadingManifest) {
        statusText.textContent = loadedParts.length > 0
          ? 'Loaded ' + loadedParts.join(' + ') + '; failed to load ' + failedNames.join(', ') + '.'
          : 'Failed to load search shards (' + failedNames.join(', ') + ').';
      } else {
        statusText.textContent = loadedParts.length > 0
          ? 'Loaded ' + loadedParts.join(' + ') + ' — loading remaining shards...'
          : 'Loading search index...';
      }
    }

    if (retryBtn) {
      const needsRetry = (!manifestLoaded && Boolean(manifestError)) || errorCount > 0;
      const busy = retryInFlight || isLoadingManifest || loadingCount > 0;
      retryBtn.hidden = !needsRetry && !retryInFlight;
      retryBtn.disabled = busy;
    }

    if (resultMeta && !searchInput.value.trim()) {
      if (hardError) {
        resultMeta.textContent = 'Index unavailable';
      } else if (stats.totalIndexed > 0) {
        resultMeta.textContent = stats.totalIndexed.toLocaleString() + ' indexed';
      } else {
        resultMeta.textContent = 'Loading...';
      }
    }
  }

  function renderMatchedCoursesStrip(matchedCourses) {
    const strip = document.createElement('div');
    strip.className = 'matched-courses-strip';
    strip.setAttribute('aria-label', 'Matching courses');

    const label = document.createElement('div');
    label.className = 'matched-courses-label';
    label.textContent = 'Matching Courses';
    strip.appendChild(label);

    for (let i = 0; i < matchedCourses.length; i += 1) {
      const mc = matchedCourses[i];
      if (!mc) continue;
      const card = document.createElement('a');
      card.className = 'matched-course-card';
      card.setAttribute('href', resolveCourseHref(mc.path || '/courses/', isFileProtocol));
      card.setAttribute('data-code', String(mc.code || ''));

      const codeEl = document.createElement('strong');
      codeEl.textContent = String(mc.code || '');
      card.appendChild(codeEl);

      const titleEl = document.createElement('span');
      titleEl.textContent = String(mc.title || mc.code || '');
      card.appendChild(titleEl);

      if (Array.isArray(mc.aliases) && mc.aliases.length > 0) {
        const aliasEl = document.createElement('span');
        aliasEl.textContent = mc.aliases.slice(0, 3).join(' · ');
        card.appendChild(aliasEl);
      }

      strip.appendChild(card);
    }

    return strip;
  }

  function renderSearchResult(res, elapsedMs, trimmedQuery) {
    resultsEl.textContent = '';

    if (!res || res.tooShort) {
      if (promptEl) promptEl.hidden = false;
      if (emptyEl) emptyEl.hidden = true;
      updateStatusDisplay('', false);
      return;
    }

    if (promptEl) promptEl.hidden = true;

    const stillLoading = isLoadingManifest
      || shardState.verified.status === 'pending'
      || shardState.verified.status === 'loading'
      || shardState.study_guide.status === 'pending'
      || shardState.study_guide.status === 'loading'
      || shardState.uncategorized.status === 'pending'
      || shardState.uncategorized.status === 'loading'
      || shardState.unanswered.status === 'pending'
      || shardState.unanswered.status === 'loading';

    const matchedCourses = Array.isArray(res.matchedCourses) ? res.matchedCourses : [];

    if (res.results.length === 0 && matchedCourses.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      if (resultMeta) {
        resultMeta.textContent = stillLoading ? '0 matches so far (loading shards...)' : '0 matches';
      }
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    const frag = document.createDocumentFragment();
    if (matchedCourses.length > 0) {
      frag.appendChild(renderMatchedCoursesStrip(matchedCourses));
    }

    const courseMap = workerMode === 'fallback' && fallbackEngine ? fallbackEngine.getCourses() : mainCourseMap;
    const normQuery = normalizeText(trimmedQuery);
    const highlightSpec = {
      terms: splitQueryTerms(normQuery),
      phrase: normQuery
    };

    for (let i = 0; i < res.results.length; i += 1) {
      frag.appendChild(renderResultCard(res.results[i], courseMap, i, isFileProtocol, highlightSpec));
    }
    resultsEl.appendChild(frag);

    if (resultMeta) {
      if (res.results.length === 0 && matchedCourses.length > 0) {
        resultMeta.textContent = matchedCourses.length.toLocaleString()
          + (matchedCourses.length === 1 ? ' matching course' : ' matching courses')
          + ' (' + elapsedMs.toFixed(1) + ' ms)';
      } else {
        const shownLabel = res.totalMatches > res.results.length
          ? 'Top ' + res.results.length + ' of ' + res.totalMatches.toLocaleString() + ' matches'
          : res.totalMatches.toLocaleString() + (res.totalMatches === 1 ? ' match' : ' matches');
        resultMeta.textContent = shownLabel + ' (' + elapsedMs.toFixed(1) + ' ms)';
      }
    }
  }

  function resolveShardWaiters(tier) {
    const list = shardWaiters[tier];
    if (!list || list.length === 0) return;
    shardWaiters[tier] = [];
    for (let i = 0; i < list.length; i += 1) {
      try { list[i](); } catch (_) {}
    }
  }

  async function loadShardOnMain(tier, shardPath, absUrl) {
    if (!fallbackEngine) fallbackEngine = createSearchEngine();
    try {
      let shard = await core.readCachedShard(shardPath, tier);
      const cached = Boolean(shard);
      if (!shard) {
        const res = await fetch(absUrl, {
          cache: 'force-cache',
          headers: { Accept: 'application/json' }
        });
        if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + absUrl);
        shard = await res.json();
        if (!shard || shard.schemaVersion !== 1 || !Array.isArray(shard.items)) {
          throw new Error('Invalid shard payload for ' + tier);
        }
        core.writeCachedShard(shardPath, shard).catch(function () {});
      }
      fallbackEngine.addShard(shard);
      mergeCoursesIntoMap(shard.courses);
      latestStats = fallbackEngine.getStats();
      shardState[tier].status = 'ready';
      shardState[tier].cached = cached;
      shardState[tier].error = null;
      updateStatusDisplay('', false);
      if (searchInput.value.trim().length > 0) runSearch();
    } catch (err) {
      shardState[tier].status = 'error';
      shardState[tier].error = err && err.message ? err.message : 'network error';
      updateStatusDisplay('', false);
    } finally {
      resolveShardWaiters(tier);
    }
  }

  function revokeWorkerBlobUrl() {
    if (workerBlobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(workerBlobUrl); } catch (_) {}
    }
    workerBlobUrl = null;
  }

  function fallbackToMainThread() {
    if (workerMode === 'fallback') return;
    workerMode = 'fallback';
    clearTimeout(workerWatchdogTimer);
    workerWatchdogTimer = null;
    revokeWorkerBlobUrl();
    if (workerInstance) {
      try { workerInstance.terminate(); } catch (_) {}
      workerInstance = null;
    }
    if (!fallbackEngine) fallbackEngine = createSearchEngine();

    // Drain any queued Worker commands and replay any already-loaded or in-flight shards on main thread
    const replayQueue = pendingWorkerQueue.splice(0, pendingWorkerQueue.length);
    const replayedTiers = Object.create(null);

    for (let i = 0; i < SHARD_TIERS.length; i += 1) {
      const tier = SHARD_TIERS[i];
      const req = shardRequests[tier];
      const st = shardState[tier].status;
      if (req && (st === 'ready' || st === 'loading')) {
        replayedTiers[tier] = true;
        shardState[tier].status = 'loading';
        loadShardOnMain(tier, req.path, req.url);
      }
    }

    for (let i = 0; i < replayQueue.length; i += 1) {
      const msg = replayQueue[i];
      if (!msg) continue;
      if (msg.type === 'evictCache') {
        core.evictStaleShards(msg.activePaths).catch(function () {});
      } else if (msg.type === 'loadShard' && !replayedTiers[msg.tier]) {
        replayedTiers[msg.tier] = true;
        loadShardOnMain(msg.tier, msg.path, msg.url);
      }
    }

    if (searchInput.value.trim().length > 0) {
      runSearch();
    }
  }

  function initWorker() {
    if (isFileProtocol) {
      fallbackEngine = createSearchEngine();
      workerMode = 'fallback';
      return;
    }
    if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      fallbackEngine = createSearchEngine();
      workerMode = 'fallback';
      return;
    }
    try {
      const workerCode = '(' + createWorkerScope.toString() + ')(false);';
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      workerBlobUrl = URL.createObjectURL(blob);
      workerMode = 'booting';
      workerInstance = new Worker(workerBlobUrl);

      workerWatchdogTimer = setTimeout(function () {
        if (workerMode === 'booting') {
          fallbackToMainThread();
        }
      }, 3000);

      workerInstance.onmessage = function (ev) {
        const msg = ev && ev.data ? ev.data : null;
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'ready') {
          clearTimeout(workerWatchdogTimer);
          workerWatchdogTimer = null;
          workerMode = 'ready';
          revokeWorkerBlobUrl();
          const queued = pendingWorkerQueue.splice(0, pendingWorkerQueue.length);
          for (let i = 0; i < queued.length; i += 1) {
            try { workerInstance.postMessage(queued[i]); } catch (_) {
              fallbackToMainThread();
              return;
            }
          }
          if (searchInput.value.trim().length > 0) runSearch();
          return;
        }

        if (msg.type === 'shardLoaded') {
          if (msg.stats) latestStats = msg.stats;
          mergeCoursesIntoMap(msg.courses);
          shardState[msg.tier].status = 'ready';
          shardState[msg.tier].cached = Boolean(msg.cached);
          shardState[msg.tier].error = null;
          updateStatusDisplay('', false);
          resolveShardWaiters(msg.tier);
          if (searchInput.value.trim().length > 0) runSearch();
          return;
        }

        if (msg.type === 'shardError') {
          shardState[msg.tier].status = 'error';
          shardState[msg.tier].error = msg.error || 'network error';
          updateStatusDisplay('', false);
          resolveShardWaiters(msg.tier);
          return;
        }

        if (msg.type === 'searchResult') {
          if (msg.requestId !== latestSearchRequestId) return;
          renderSearchResult(msg.result, Number(msg.elapsedMs) || 0, searchInput.value.trim());
        }
      };

      workerInstance.onerror = function (err) {
        if (err && typeof err.preventDefault === 'function') err.preventDefault();
        fallbackToMainThread();
      };
    } catch (_) {
      fallbackToMainThread();
    }
  }

  function postOrQueueWorker(msg) {
    if (workerMode === 'ready' && workerInstance) {
      try {
        workerInstance.postMessage(msg);
        return true;
      } catch (_) {
        fallbackToMainThread();
        return false;
      }
    }
    if (workerMode === 'booting') {
      pendingWorkerQueue.push(msg);
      return true;
    }
    return false;
  }

  function dispatchEvictCache(activePaths) {
    if (postOrQueueWorker({ type: 'evictCache', activePaths: activePaths })) return;
    core.evictStaleShards(activePaths).catch(function () {});
  }

  function loadSingleShard(tier) {
    const shards = manifestData && manifestData.shards ? manifestData.shards : {};
    const meta = shards[tier];
    if (!meta || !meta.path) {
      shardState[tier].status = 'ready';
      return Promise.resolve();
    }

    const st = shardState[tier].status;
    if (st === 'ready') return Promise.resolve();
    if (st === 'loading') {
      return new Promise(function (resolve) {
        if (!shardWaiters[tier]) shardWaiters[tier] = [];
        shardWaiters[tier].push(resolve);
      });
    }

    const shardPath = String(meta.path);
    const absUrl = resolveAbsoluteUrl(shardPath);
    shardState[tier].path = shardPath;
    shardState[tier].status = 'loading';
    shardState[tier].error = null;
    shardRequests[tier] = { path: shardPath, url: absUrl };
    updateStatusDisplay('', false);

    return new Promise(function (resolve) {
      if (!shardWaiters[tier]) shardWaiters[tier] = [];
      shardWaiters[tier].push(resolve);

      if (postOrQueueWorker({ type: 'loadShard', tier: tier, path: shardPath, url: absUrl })) {
        return;
      }
      loadShardOnMain(tier, shardPath, absUrl);
    });
  }

  async function loadMissingShards() {
    // 1. Load Verified shard FIRST (continue to remaining shards even if Verified fails)
    if (shardState.verified.status === 'pending' || shardState.verified.status === 'error') {
      await loadSingleShard('verified');
    }

    // 2. Load Study Guide + Uncategorized + Unanswered shards in parallel via Promise.allSettled
    const remaining = [];
    if (shardState.study_guide.status === 'pending' || shardState.study_guide.status === 'error') {
      remaining.push(loadSingleShard('study_guide'));
    }
    if (shardState.uncategorized.status === 'pending' || shardState.uncategorized.status === 'error') {
      remaining.push(loadSingleShard('uncategorized'));
    }
    if (shardState.unanswered.status === 'pending' || shardState.unanswered.status === 'error') {
      remaining.push(loadSingleShard('unanswered'));
    }
    if (remaining.length > 0) {
      await Promise.allSettled(remaining);
    }

    updateStatusDisplay('', false);
    if (searchInput.value.trim().length > 0) runSearch();
  }

  async function fetchJson(url, cacheMode) {
    const res = await fetch(url, { cache: cacheMode || 'default', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
    return res.json();
  }

  async function loadShardsProgressively() {
    if (isLoadingManifest) return;
    isLoadingManifest = true;
    manifestError = null;
    updateStatusDisplay('Fetching search manifest...', false);

    try {
      const manifestUrl = resolveAbsoluteUrl('data/search-manifest.json');
      const manifest = await fetchJson(manifestUrl, 'no-cache');
      manifestData = manifest;
      manifestLoaded = true;
      isLoadingManifest = false;

      const shards = manifest && manifest.shards ? manifest.shards : {};
      const activePaths = [];
      for (let i = 0; i < SHARD_TIERS.length; i += 1) {
        const tier = SHARD_TIERS[i];
        if (shards[tier] && shards[tier].path) {
          const p = String(shards[tier].path);
          shardState[tier].path = p;
          activePaths.push(p);
        }
      }
      dispatchEvictCache(activePaths);

      await loadMissingShards();
    } catch (err) {
      isLoadingManifest = false;
      manifestLoaded = false;
      manifestError = formatLoadError(err);
      updateStatusDisplay(manifestError, true);
    }
  }

  async function retryFailedShards() {
    if (retryInFlight) return;
    retryInFlight = true;
    updateStatusDisplay('', false);
    try {
      if (!manifestLoaded) {
        await loadShardsProgressively();
      } else {
        await loadMissingShards();
      }
    } finally {
      retryInFlight = false;
      updateStatusDisplay('', false);
    }
  }

  function runSearch() {
    const raw = searchInput.value;
    const trimmed = raw.trim();
    if (clearBtn) clearBtn.hidden = !trimmed;
    syncUrlState();

    latestSearchRequestId += 1;
    const reqId = latestSearchRequestId;

    const normQuery = normalizeText(trimmed);
    const terms = splitQueryTerms(normQuery);
    if (!trimmed || terms.length === 0) {
      renderSearchResult({ tooShort: true, query: trimmed, totalMatches: 0, totalRawMatches: 0, relaxed: false, results: [] }, 0, trimmed);
      return;
    }

    const searchOpts = {
      scope: activeScope,
      agreeOnly: agreeOnly,
      limit: MAX_RESULTS
    };

    if (workerMode === 'ready' && workerInstance) {
      try {
        workerInstance.postMessage({
          type: 'search',
          requestId: reqId,
          query: trimmed,
          options: searchOpts
        });
        return;
      } catch (_) {
        fallbackToMainThread();
      }
    }

    // While Worker is booting or in fallback mode, ensure main-thread responsiveness
    if (workerMode === 'booting') {
      // Wait for Worker ready or fallback; if query is already pending, replay on ready/fallback
      return;
    }

    if (!fallbackEngine) fallbackEngine = createSearchEngine();
    const t0 = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0;
    const res = fallbackEngine.search(trimmed, searchOpts);
    const elapsedMs = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? (performance.now() - t0)
      : 0;
    if (reqId === latestSearchRequestId) {
      renderSearchResult(res, elapsedMs, trimmed);
    }
  }

  // Hydrate initial URL parameters (?q=, ?scope=, ?agree=1)
  const params = typeof URLSearchParams === 'function' && typeof window !== 'undefined' && window.location
    ? new URLSearchParams(window.location.search || '')
    : null;
  const initQ = params ? params.get('q') : null;
  const initScope = params ? (params.get('scope') || '').trim().toLowerCase() : '';
  const initAgree = params ? params.get('agree') : null;

  if (VALID_SCOPES[initScope]) activeScope = initScope;
  if (initAgree === '1' || initAgree === 'true') agreeOnly = true;
  if (agreeOnlyToggle) agreeOnlyToggle.checked = agreeOnly;
  if (initQ) searchInput.value = initQ;
  if (clearBtn) clearBtn.hidden = !searchInput.value.trim();
  updateScopeButtons();

  searchInput.addEventListener('input', function () {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runSearch, 60);
  });

  searchInput.addEventListener('keydown', function (e) {
    if (e && e.key === 'Escape' && searchInput.value) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      clearTimeout(debounceTimer);
      searchInput.value = '';
      runSearch();
    }
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      clearTimeout(debounceTimer);
      searchInput.value = '';
      runSearch();
      if (typeof searchInput.focus === 'function') searchInput.focus();
    });
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', function () {
      if (retryInFlight) return;
      retryFailedShards();
    });
  }

  if (scopeTabs) {
    if (typeof scopeTabs.querySelectorAll === 'function') {
      scopeTabs.querySelectorAll('[data-scope]').forEach(function (btn) {
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-controls', 'globalSearchResults');
        }
      });
    }
    if (typeof window !== 'undefined' && window.amaesPortal && typeof window.amaesPortal.bindTablistKeyboard === 'function') {
      window.amaesPortal.bindTablistKeyboard(scopeTabs, '[data-scope]');
    }
    scopeTabs.addEventListener('click', function (e) {
      const btn = e && e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-scope]') : null;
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
  if (topBtn && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('scroll', function () {
      topBtn.hidden = window.scrollY < 420;
    }, { passive: true });
    topBtn.addEventListener('click', function () {
      if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  }

  initWorker();
  if (initQ && initQ.trim().length > 0) runSearch();
  loadShardsProgressively();
}());
