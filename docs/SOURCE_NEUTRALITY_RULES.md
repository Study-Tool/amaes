# Source Neutrality Rules

This repository (`Study-Tool/amaes`) enforces strict source neutrality across all public web portal pages, SEO metadata, manifests, user-facing extension UI strings, documentation, changelogs, and workflows. Companion dataset rules live in `database/docs/SOURCE_NEUTRALITY_RULES.md`.

## 1. Core Principle

Public-facing surfaces MUST NOT name external third-party study-guide websites, link to third-party study-guide URLs, expose `sourceUrl` provenance fields in published JSON/portal output, or describe data collection using scraping terminology. Internal automated sync and refresh fetchers MUST remain functional behind neutral public schemas and allowlisted internal modules.

## 2. Two-Tier Banned Pattern Specification

Case-insensitive checks apply across public and UI surfaces:

1. **Brand & URL Pattern (`BRAND_URL_RE`):**
   ```regex
   (amauoed|jennysonline|jenny['\u2019]?\s*s\s*online|blogspot|docs\.google\.com/spreadsheets|sourceUrl)
   ```
   - **Institutional Exception:** `AMAOEd` (referring to the school/LMS itself in prose and SEO metadata) is permitted; `AMAUOED` (the third-party study-guide site) is banned on public surfaces.
   - **False-Positive Exclusions:** Bare `jenny` (appears in legitimate math/business quiz stems) and generic `google sheet` / `spreadsheets` (appears in IT quiz stems) are excluded from the regex.

2. **Scraping Pattern (`SCRAP_RE`):**
   ```regex
   (scrap(?:e|ed|es|ing|er|ers)|web[-_ ]?scrap|auto[-_]?scrap)
   ```
   - **False-Positive Exclusions:** Bare `scrap` noun (e.g., `"scrap tires"` in quiz questions) is excluded.
   - **Quiz Content Scoping:** Legitimate IT quiz choices/stems (e.g., `"web scraping"` in `ITE6220`) exist inside quiz payloads (`database/data/**/*.json`, `portal/data/courses/*.json`, `portal/assets/search-*.json`, and `<section class="qa-list">` / `<article class="qa-card">` elements in `portal/courses/**/*.html`). `SCRAP_RE` is scoped away from quiz payloads so genuine curriculum questions remain intact.

## 3. Neutral Terminology & Schema Contracts

- **User-Facing Labels & Copy:**
  - Study-guide tier: `"Study Guide"` / `"Community Study Guides"` / `"External Study Guides"`.
  - Archive tier: `"Study Guide Archive"` / `"Uncategorized Study Archive"` / `"Alternate archive"`.
  - Agreement / conflict badges: `"Verified + Archive Agree"`, `"Multi-Source Agreement"`, `"Cross-Source Conflict: View alternate archive answer"`.
  - Status/log/toast copy: `"Syncing study guides..."`, `"Loaded X study-guide entries"`, `"Checking study archive..."`, `"Answer capture is safely paused."`, `"unverified study-guide archives"`.
- **Public Directories & JSON Schemas:**
  - Study-guide files: `database/data/study-guides/<CODE>.json` (`sourceName: "Study Guide"`, `source: "study_guide"`, `tier: "study_guide"` or `"study_guide_legacy"`, zero `sourceUrl`).
  - Archive files: `database/data/archive/<CODE>.json`, `_uncategorized.json`, `_crossref.json` (`source: "study_guide_archive"` / `"uncategorized_archive"`, `_crossref.json` field `archiveAnswer`, zero `sourceUrl`).
  - Portal manifest (`portal/data/manifest.json`): omit `rawPath` when no root `data/<CODE>.json` exists; `portal/dashboard.js` loads `/data/courses/<CODE>.json` directly.

## 4. Scanning Scope & Explicit Allowlist

### Strict Zero-Tolerance Surfaces
- **Full-file (`BRAND_URL_RE` and `SCRAP_RE`):**
  - Root docs & workflows: `README.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `HANDOFF.md`, `GEMINI.md`, `docs/**` (except `docs/SOURCE_NEUTRALITY_RULES.md`), `extension/README.md`, `extension/docs/**`, `.github/**`.
  - Extension entrypoints, utilities & portal scripts: `extension/entrypoints/**`, `extension/utils/uncategorized-db.ts`, `extension/scripts/build-portal.mjs`, `extension/scripts/generate-course-pages.mjs`, `extension/scripts/build-toolkit-bundle.mjs`.
  - Static portal files: `portal/index.html`, `portal/search.html`, `portal/install.html`, `portal/dashboard.html`, `portal/courses/index.html`, `portal/*.js`, `portal/*.css`, `portal/assets/*.js`, `portal/assets/*.css`, `portal/data/manifest.json`, `portal/data/search-manifest.json`, `portal/data/build-meta.json`, `portal/sitemap.xml`, `portal/_redirects`.
  - When `database/` is present: `database/README.md`, `database/TERMS.md`, `database/SECURITY.md`, `database/AGENTS.md`, `database/docs/**` (except `database/docs/SOURCE_NEUTRALITY_RULES.md`), `database/relay/README.md`, `database/.github/**`.
- **Quiz-Payload-Scoped (`BRAND_URL_RE` full-file; `SCRAP_RE` metadata/chrome only):**
  - `portal/courses/<dept>/<slug>.html` (scan non-card chrome outside `<section class="qa-list">...</section>` / `<article class="qa-card">...</article>` for `SCRAP_RE`).
  - `portal/data/courses/*.json` and `portal/assets/search-*.json` (scan top-level metadata keys/values and per-entry metadata fields for `SCRAP_RE`, excluding question/answer/choice payloads).
  - `database/data/**/*.json` when `database/` is present (scan metadata fields `tier`, `source`, `sourceName`, `sourceFormat`, `sourceUrl`, `evidenceType`, `conflictHistory[].rejectedAnswer`, `alternateAnswers[].answer`, and top-level keys for `SCRAP_RE`).
- **UI-String Surface Check (`extension/toolkit-src/**` & `extension/utils/toolkit-bundle.js`):**
  - Must have zero matches for `BRAND_URL_RE` or `SCRAP_RE` inside user-visible strings (`showToast(...)`, `setLog(...)`, `title=...`, `sourceLabel`, `label:`, HTML template copy in `ui/panel.js`, `ui/modals.js`, `ui/icons.js`, `sync/study-guides.js` `checkUrlCourseMatch`, and external `href`s in `quiz/solver.js`).

### Explicit Internal Allowlist
Internal live-fetchers, legacy `localStorage` keys (preserving existing user caches and preferences), legacy `source` compatibility checks, host permissions, and test/guardrail files are allowlisted:
- `extension/toolkit-src/sync/study-guides.js` (upstream catalog fetch, `KNOWN_AMAUOED_COURSES`, legacy `amaes_amauoed_*` storage keys, `sharingDisabled` filter).
- `extension/toolkit-src/sync/archive-guides.js` (legacy `amaes_jennysonline_cache_v1_*` & `'jennysonline'` compatibility check).
- `extension/toolkit-src/sync/harvester.js`, `quiz/solver.js`, `ui/icons.js`, `quiz/events.js`, `ai/prompts.js`, `init.js`, `core/config.js`, `moodle/account-transfer.js`, `ui/theme.js`, `utils/storage.ts` (internal legacy cache keys `amaes_auto_scrape_amauoed`, `amaes_study_guide_amauoed_v1_*`, legacy `source` compatibility checks, and internal sync function calls).
- `extension/wxt.config.ts` (`host_permissions` for silent background fetching).
- `database/scripts/refresh_study_guides.py`, `database/scripts/sync_archive_all.py`, `database/scripts/merge_study_guide_scratch.py`, `database/scripts/merge_contributions.py`, `database/relay/worker.js` (internal upstream URLs, `AMAUOED_CATALOG_URL` alias, transitional fallback).
- `extension/tests/**`, `database/tests/**`, `database/relay/test_*.mjs`, `docs/SOURCE_NEUTRALITY_RULES.md`, `database/docs/SOURCE_NEUTRALITY_RULES.md`, `extension/scripts/check-source-neutrality.mjs`, `database/scripts/check_source_neutrality.py`, `extension/scripts/check-identity.sh`, `.githooks/privacy-check`, `database/.githooks/privacy-check`, `database/.github/workflows/privacy-check.yml`.

## 5. Automated Enforcement & Verification Commands

The guardrail is wired into `extension/scripts/check-identity.sh`, `.githooks/privacy-check`, `.github/workflows/ci.yml`, and `.github/workflows/deploy-portal.yml`. Run locally before committing:

```bash
node extension/scripts/check-source-neutrality.mjs
bash extension/scripts/check-identity.sh
node extension/scripts/check-docs.mjs
bash .githooks/privacy-check
```
