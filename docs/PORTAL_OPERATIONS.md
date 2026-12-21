# Portal Operations & Build Pipeline

This guide documents how the static web portal at [https://study-tool-amaes.pages.dev/](https://study-tool-amaes.pages.dev/) is built, verified, and deployed from `portal/` and `extension/scripts/`.

---

## 1. Build Architecture

The portal build pipeline is driven by two Node.js ESM scripts with zero external runtime dependencies (optionally using `esbuild` from `extension/node_modules` for CSS/JS minification):

1. **`extension/scripts/build-portal.mjs`**:
   - Reads course banks from `DATABASE_DATA_DIR` (defaults to `./database/data`).
   - Emits content-hashed asset bundles in `portal/assets/` (`site.<hash>.css`, `site.<hash>.js`, `courses.<hash>.js`, `dashboard.<hash>.js`, `search.<hash>.js`) and prunes superseded hashed variants.
   - Emits `portal/data/manifest.json`, per-course slim JSON files in `portal/data/courses/[CODE].json`, and `portal/data/build-meta.json`.
   - Compiles `portal/partials/footer.html` into static entry pages (`portal/index.html`, `portal/install.html`, `portal/search.html`, `portal/dashboard.html`) between `<!-- PORTAL:FOOTER:START -->` and `<!-- PORTAL:FOOTER:END -->` with zero runtime JS overhead.
   - Calls `generateCoursePages()` from `extension/scripts/generate-course-pages.mjs` to generate crawlable static HTML pages under `portal/courses/<dept>/<slug>.html`, `portal/courses/index.html`, `portal/programs/`, and `portal/sitemap.xml`, injecting the same compiled footer partial via `renderUnifiedFooter()`.
   - Stamps live counts (`data-live-courses`, `data-live-verified`, `data-live-pageviews`), `amaes-version`, and hashed asset references into `portal/index.html`, `portal/install.html`, `portal/search.html`, and `portal/dashboard.html`.
   - Updates `portal/updates.json` (emitting `updates: []` unless a signed `.xpi` package exists at `portal/downloads/amaes-toolkit.xpi`).

2. **`extension/scripts/build-portal.mjs --verify-only`**:
   - Verifies parity between `database/data/manifest.json` (when present), `portal/data/manifest.json`, `portal/data/courses/*.json`, and `[data-live-courses]` / `[data-live-verified]` tags across HTML entry pages.
   - Confirms every referenced fingerprinted CSS/JS bundle exists on disk and contains zero generic emojis.
   - Confirms every crawlable course HTML file renders the exact expected `class="qa-card"` count (`totalEntries`).
   - Decodes `portal/assets/amaes-toolkit-qr.svg` in pure Node and asserts the payload matches `https://study-tool-amaes.pages.dev/`.
   - Verifies `portal/index.html` and `portal/install.html` link to `extension/LICENSE` and `extension/docs/TERMS.md`, verifies unified footer parity across all static and generated pages, checks `portal/updates.json` targets, and validates `portal/_headers` rule ordering (`/assets/*` before `/assets/site.*.css`).

---

## 2. Unified Footer Partial & Non-Repetitive Legal Notice Policy

### Single-Source Footer Partial (`portal/partials/footer.html`)
- All portal pages share a single canonical 3-column `<footer class="site-footer">` template (`Browse`, `Tools & Project`, `Legal & Policies`) plus an independence and community-contributed notice strip.
- Depth-relative placeholders (`{{ROOT_REL}}`, `{{COURSES_REL}}`, `{{COURSES_REL_DIR}}`, `{{PROGRAMS_REL}}`, `{{RAW_DB_HREF}}`) are resolved at build time so `file://` local previews work via `data-local-href` without any client-side footer rendering JS.
- Preserved DOM IDs (`#footer-db-link`, `#footer-repo-link`, `#footer-support-link`) allow `/v1/config` overrides in `portal/site.js` while keeping per-course `/blob/main/data/` links intact.

### Non-Repetitive Legal Notice Policy
- **Canonical Full Terms:** Maintained in [`extension/docs/TERMS.md`](../extension/docs/TERMS.md) and summarized in `portal/index.html#terms`, with the independence notice present in the unified footer on every page.
- **Trimmed Redundant Top Banners:** `portal/index.html`, `portal/search.html`, `portal/dashboard.html`, `portal/courses/index.html`, `portal/programs/`, and standard course detail pages omit repetitive top `<aside class="always-disclaimer">` banners.
- **Page-Specific Notices Retained Where Essential:**
  - `portal/install.html` retains `#terms-summary` (explicit install-time Terms agreement notice).
  - `portal/courses/other/uncategorized` (and `/page/<n>`) retains the unverified archive notice warning that entries lack course metadata and are display-only.

---

## 3. Local Build & Verification

```bash
# Optional: specify a custom database data directory
export DATABASE_DATA_DIR=/path/to/database/data

# Build all portal data, course HTML pages, and hashed assets
node extension/scripts/build-portal.mjs

# Run read-only verification checks
node extension/scripts/build-portal.mjs --verify-only
```

---

## 4. Automated Deployment (`.github/workflows/deploy-portal.yml`)

Portal deployment runs on:
- Daily schedule (`30 3 * * *` UTC) when `portal/data/build-meta.json` differs from the latest `database/data/manifest.json` or `extension/package.json` version.
- `repository_dispatch` (`event_type: database-updated`) triggered by `Study-Tool/database`'s `daily-sync.yml` via `PORTAL_DISPATCH_TOKEN`.
- Pushes to `main` touching `portal/**`, `extension/scripts/build-portal.mjs`, `extension/scripts/generate-course-pages.mjs`, `extension/package.json`, or `.github/workflows/deploy-portal.yml`.
- Manual `workflow_dispatch`.

Deployment uses `wrangler pages deploy portal --project-name=study-tool-amaes --branch=main` with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (skipping gracefully if secrets are not configured).
