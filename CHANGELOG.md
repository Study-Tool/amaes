# Changelog

All notable changes to **AMAES Toolkit** (`Study-Tool/amaes`) and its companion portal/relay documentation are recorded here.

---

## [0.1.12] - 2026-12-17

### Uncategorized Study Archive Cross-Referencing, Global `/search` & IndexedDB Fallback
- **Uncategorized Study Archive Pipeline (`database/scripts/sync_archive_all.py`):** Ingested and sanitized the community study archive (`27,855` raw rows -> `27,337` unique questions), repairing mojibake, quoted-printable leaks, inverted columns, and prefix artifacts while flagging `255`-char truncations, Excel auto-date corruptions, and internal contradictions.
- **Automatic Cross-Referencing (`database/data/archive/_crossref.json`):** Cross-referenced `20,104` study-archive questions against the `134` categorized courses (`19,327` agreements, `777` conflicts) without diluting Moodle-verified ground truth (`11,430` verified answers).
- **Dedicated Portal `/search` & Paginated `UNCATEGORIZED` Archive:** Added a dedicated `/search` ("Search All") page backed by 3 lazy, content-hashed search shards (`search-verified`, `search-studyguide`, `search-uncategorized`) with a sorted 2-pointer inverted token index, cross-source agreement/conflict badges, and a JSON-paginated `/courses/other/uncategorized` archive (`7,233` net-new entries, `60` cards/page) keeping `/` and `/courses/` lightweight.
- **Extension IndexedDB Display-Only Fallback (`extension/utils/uncategorized-db.ts`):** Added lazy background-owned IndexedDB storage (`amaes_uncategorized_db`, zero `localStorage` / `GM_setValue` usage) that activates only on per-course misses on quiz pages and strictly enforces `autoSelect: false` (display-only hint) with length, token, truncation, and conflict guards.

## [0.1.11] - 2026-12-17

### AI Reliability & Provider Cleanup
- Implemented C1-C9 AI reliability fixes across the extension (`extension/entrypoints/background.ts`, `extension/utils/gm-shim.ts`, `extension/toolkit-src/ai/gemini.js`, `extension/toolkit-src/core/config.js`, `extension/toolkit-src/ui/theme.js`, `extension/toolkit-src/quiz/solver.js`) and Cloudflare Worker relay (`database/relay/worker.js`):
  - Added `GM_XHR_ABORT` cancellation via `activeGmXhrControllers` and an explicit `aborted` guard.
  - Added per-provider model hint normalization/compatibility (`amaes_ai_model_hints_by_provider`), multi-choice AI highlight/selection support, and shared AI fallback gating (`canUseSharedAi`).
  - Added Gemini `400` invalid/blocked/expired key detection (`isProviderAuthFailure`), `404` model fallback retry without key revocation, `MAX_TOKENS`/`SAFETY`/`RECITATION` empty-text non-cooldown guard, SQL filtering for minute/daily contributor limits, and `MAX_ACTIVE_KEYS_PER_OWNER = 5`.
- Removed the legacy TypeSafe Jev AI provider (`extension/toolkit-src/ai/jev.js`, `https://api.typesafe.ai/*` host permission, `POST /ai/jev`, and `TYPESAFE_API_KEY` / Workers AI Jev fallback).
- Added D1 migration `0006_contributor_pool_selection_index.sql` (`idx_contributor_keys_community_pool`, `idx_contributor_keys_owner_active`) for contributor pool selection performance.

### Study-Guide Syncing, Queueing & Fallback Auto-Selection
- **Sequential Dashboard Course Queueing (Gap A):** Replaced concurrent `dashCourses.forEach(...)` sync bursts in `extension/toolkit-src/init.js` and `extension/toolkit-src/quiz/events.js` with a deduplicated sequential queue that prioritizes courses missing from local cache, throttles between courses, and sets `amaes_cloud_synced_*` session flags only after sync completion.
- **Brand-New Course Study-Guide Refresh Support (Gap B):** Updated `POST /study-guides/refresh` in `database/relay/worker.js` and `database/scripts/refresh_study_guides.py` to validate and refresh courses present in `data/study-guides/<CODE>.json` or the external study-guide catalog (such as `CS6302`) before a primary `database/data/<CODE>.json` exists, returning `503` on upstream catalog lookup errors and `404` only when confirmed absent.
- **7-Course Community Study-Guide Multi-Page Refresh & Legacy Migration:** Synced all `?page=2..N` subpages for `IT6200`, `GE6116`, `ITE6202`, `CS6209`, `MATH6200`, `CS6207`, and `CS6302` into clean unverified `tier: "study_guide"` snapshots in `database/data/study-guides/`, added `--migrate-legacy` to `refresh_study_guides.py` for the 5 legacy files whose verified rows already live in `data/` and `data/verified/`, and protected `study_guide` snapshots from Tier 3 overwrites in `database/scripts/merge_contributions.py`.
- **Unverified Community Study-Guide Fallback Auto-Selection:** Enabled fallback auto-selection of unverified community study-guide answers when no verified Moodle/community answer exists (preserving strict precedence of verified answers, `isCourseNonReviewable` display-only restrictions, `allWrongList` elimination guards, and verified `evidenceType` protection in `extension/toolkit-src/sync/harvester.js`).

## [0.1.10] - 2026-12-17

### Security, Privacy & Telemetry Alignment
- Updated anonymous usage telemetry (`POST /telemetry`, 6-hour `heartbeat` and `quiz_completed`) and sanitized unknown-question format signature uploads (`POST /unknown-question`) to default-on with opt-out via `amaes_telemetry_opt_in = "false"` (when opted out, zero telemetry requests are sent and unknown question signatures continue logging locally in `localStorage['amaes_unknown_question_types']`).
- Updated `extension/docs/TERMS.md` and `database/TERMS.md` (`December 2026`) to disclose all active data flows: default-on anonymous telemetry (with `amaes_telemetry_opt_in = "false"` opt-out), anonymous verified/elimination sharing, safety-critical anomaly alerts, user-triggered bug reports, 30-minute-idle AES-GCM contributor AI key sharing, client-encrypted Setup Transfer, installation hashes for reviewability/study-guide refresh, and Account Switcher local storage behavior.
- Hardened Cloudflare Worker relay (`database/relay/worker.js`): added constant-time secret verification (`timingSafeEqual`), strict admin CORS headers, bounded JSON parsing (`readBoundedJson`), sliding-window rate limiting, 90-day scheduled TTL cleanup, and consolidated runtime D1 tables into `0005_consolidate_runtime_tables.sql`.
- Removed dead GitHub Issue API builders from the Cloudflare Worker (completing the migration off the retired GitHub bot token) and added D1 triage export/ack endpoints (`/v1/triage/export`, `/v1/triage/ack`) plus paginated `/v1/export?afterId=...`.

### Portal, Distribution & Link Fixes
- Regenerated `portal/assets/amaes-toolkit-qr.svg` to encode `https://study-tool-amaes.pages.dev/` and added a pure-Node QR payload verifier to `extension/scripts/build-portal.mjs --verify-only`.
- Fixed `LICENSE` and `TERMS.md` links in `portal/index.html`, `portal/install.html`, and `extension/toolkit-src/ui/modals.js` to point to `extension/LICENSE` and `extension/docs/TERMS.md`.
- Fixed missing demo asset and `#contributor-key-sharing` / `#supported-providers` anchor links across `extension/README.md`, `database/relay/README.md`, and `extension/toolkit-src/ai/gemini.js`.
- Resolved Firefox MV3 `updates.json` distribution mismatch (removed invalid `.zip` `update_url` from `extension/wxt.config.ts`, updated `portal/updates.json`, and documented temporary add-on reload behavior on `portal/install.html` and `extension/README.md`).

### Database Integrity & Governance
- Cleaned AI prompt-leak fragments from `wrongAnswers`, preserved `source: "anomaly_demoted"` during elimination merges, removed duplicate `conflictHistory` bloat, and synced canonical counts (**54** courses, **11,430** verified answers, **12,950** total answer-bearing entries, **13,308** raw entries).
- Added root governance and operations docs (`README.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `docs/PORTAL_OPERATIONS.md`, `docs/GLOSSARY_AND_MEDIA.md`), automated doc-parity checking (`extension/scripts/check-docs.mjs`), and root CI/release workflows.
