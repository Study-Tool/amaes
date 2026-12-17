# Portal Operations & Build Pipeline

This guide documents how the static web portal at [https://study-tool-amaes.pages.dev/](https://study-tool-amaes.pages.dev/) is built, verified, and deployed from `portal/` and `extension/scripts/`.

---

## 1. Build Architecture

The portal build pipeline is driven by two Node.js ESM scripts with zero external runtime dependencies (optionally using `esbuild` from `extension/node_modules` for CSS/JS minification):

1. **`extension/scripts/build-portal.mjs`**:
   - Reads course banks from `DATABASE_DATA_DIR` (defaults to `./database/data`).
   - Emits content-hashed asset bundles in `portal/assets/` (`site.<hash>.css`, `site.<hash>.js`, `courses.<hash>.js`, `dashboard.<hash>.js`) and prunes superseded hashed variants.
   - Emits `portal/data/manifest.json`, per-course slim JSON files in `portal/data/courses/[CODE].json`, and `portal/data/build-meta.json`.
   - Calls `generateCoursePages()` from `extension/scripts/generate-course-pages.mjs` to generate crawlable static HTML pages under `portal/courses/<dept>/<slug>.html`, `portal/courses/index.html`, and `portal/sitemap.xml`.
   - Stamps live counts (`data-live-courses`, `data-live-verified`), `amaes-version`, and hashed asset references into `portal/index.html`, `portal/install.html`, and `portal/dashboard.html`.
   - Updates `portal/updates.json` (emitting `updates: []` unless a signed `.xpi` package exists at `portal/downloads/amaes-toolkit.xpi`).

2. **`extension/scripts/build-portal.mjs --verify-only`**:
   - Verifies parity between `database/data/manifest.json` (when present), `portal/data/manifest.json`, `portal/data/courses/*.json`, and `[data-live-courses]` / `[data-live-verified]` tags across HTML entry pages.
   - Confirms every referenced fingerprinted CSS/JS bundle exists on disk and contains zero generic emojis.
   - Confirms every crawlable course HTML file renders the exact expected `class="qa-card"` count (`totalEntries`).
   - Decodes `portal/assets/amaes-toolkit-qr.svg` in pure Node and asserts the payload matches `https://study-tool-amaes.pages.dev/`.
   - Verifies `portal/index.html` and `portal/install.html` link to `extension/LICENSE` and `extension/docs/TERMS.md`, checks `portal/updates.json` targets, and validates `portal/_headers` rule ordering (`/assets/*` before `/assets/site.*.css`).

---

## 2. Local Build & Verification

```bash
# Optional: specify a custom database data directory
export DATABASE_DATA_DIR=/path/to/database/data

# Build all portal data, course HTML pages, and hashed assets
node extension/scripts/build-portal.mjs

# Run read-only verification checks
node extension/scripts/build-portal.mjs --verify-only
```

---

## 3. Automated Deployment (`.github/workflows/deploy-portal.yml`)

Portal deployment runs on:
- Daily schedule (`30 3 * * *` UTC) when `portal/data/build-meta.json` differs from the latest `database/data/manifest.json` or `extension/package.json` version.
- `repository_dispatch` (`event_type: database-updated`) triggered by `Study-Tool/database`'s `daily-sync.yml` via `PORTAL_DISPATCH_TOKEN`.
- Pushes to `main` touching `portal/**`, `extension/scripts/build-portal.mjs`, `extension/scripts/generate-course-pages.mjs`, `extension/package.json`, or `.github/workflows/deploy-portal.yml`.
- Manual `workflow_dispatch`.

Deployment uses `wrangler pages deploy portal --project-name=study-tool-amaes --branch=main` with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (skipping gracefully if secrets are not configured).
