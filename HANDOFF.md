# Maintainer Handoff & Operations Runbook

This document describes how to operate, update, and cleanly transfer ownership of **AMAES Toolkit** (`Study-Tool/amaes` and `Study-Tool/database`) without exposing personal identities or relying on fragile GitHub-only endpoints.

---

## 1. Architecture Summary

- **Browser Extension (`extension/`)**: Built with WXT (MV3) for Chrome/Edge and Firefox. Fetches dynamic links, feature flags, remote rules, and version metadata from `GET /v1/config` on the Cloudflare Worker rather than hardcoding GitHub URLs.
- **Web Portal (`portal/`)**: Built via `extension/scripts/build-portal.mjs` (using `DATABASE_DATA_DIR`, defaulting to `./database/data`) and deployed to Cloudflare Pages (`study-tool-amaes.pages.dev`) by `.github/workflows/deploy-portal.yml`.
- **Cloudflare Relay (`database/relay/worker.js`)**: Stores community answer submissions, anomaly reports, bug reports, unknown question signatures, reviewability reports, encrypted contributor AI keys, setup transfers, and study-guide refresh requests directly in **Cloudflare D1**. Never calls the GitHub Issues API.
- **Daily Public Database Sync (`database/.github/workflows/daily-sync.yml`)**: Runs daily (`17 3 * * *` UTC), pages through pending D1 submissions via `database/scripts/import-d1-export.mjs` (`GET /v1/export?afterId=...`), runs `merge_contributions.py`, regenerates `data/manifest.json` and `README.md` via `generate_manifest.py`, runs the Python `unittest` suite, commits updates as `github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>`, acknowledges D1 via `POST /v1/export/ack`, and dispatches `database-updated` to `Study-Tool/amaes` when `PORTAL_DISPATCH_TOKEN` is configured.
- **Relay Triage Export (`database/scripts/export-d1-triage.mjs`)**: Calls `GET /v1/triage/export` (and optional `--ack` calling `POST /v1/triage/ack`) to inspect and acknowledge pending bug reports, anomaly reports, unknown question signatures, and study-guide refresh requests.
- **CI & Release Workflows**:
  - `.github/workflows/ci.yml`: Runs `check-identity.sh`, `check-docs.mjs`, extension tests/typecheck/builds, and `build-portal.mjs --verify-only`.
  - `.github/workflows/release.yml`: Builds and tests extension packages on `main` / `v*` tags and attaches `.zip` release artifacts.
  - `.github/workflows/deploy-portal.yml`: Rebuilds and deploys `portal/` to Cloudflare Pages on `repository_dispatch` (`database-updated`), portal commits, daily cron, or manual dispatch.
  - `database/.github/workflows/deploy-relay.yml`: Runs relay Node tests and applies D1 migrations + `wrangler deploy` when relay or migration files change (skipping cleanly when `CLOUDFLARE_API_TOKEN` is unset).

---

## 2. Initial Deployment Checklist

1. **Domain & DNS**:
   - Register or bind the Cloudflare Pages / Workers routes under the dedicated project account.
   - Bind `amaes-community-relay` in `database/relay/wrangler.toml` (`database_id`, `crons = ["47 3 * * *"]`).
2. **Cloudflare D1, Relay Secrets & Vars**:
   - Apply all SQL migrations in `database/migrations/` (`0001` through `0005`):
     ```sh
     wrangler d1 migrations apply amaes-community-relay --remote
     ```
   - Configure Wrangler secrets:
     - `EXPORT_SECRET`: shared secret for `GET /v1/export`, `POST /v1/export/ack`, `GET /v1/triage/export`, and `POST /v1/triage/ack`.
     - `ADMIN_KEY`: bearer token protecting `POST /admin/flags`, `/admin/killswitch`, and `/admin/config`.
     - `GEMINI_KEY_ENCRYPTION_SECRET`: server-side secret for `AES-GCM` encryption of contributor AI keys.
     - `TYPESAFE_API_KEY`: optional server-side key for `POST /ai/jev`.
     - `GEMINI_SHARED_KEY_1`, `GEMINI_SHARED_KEY_2`, `GEMINI_SHARED_KEY_3`: optional shared fallback keys.
   - Configure Wrangler vars (`database/relay/wrangler.toml` or Cloudflare Dashboard):
     - `PUBLIC_DATABASE_RAW_URL` (e.g., `https://raw.githubusercontent.com/Study-Tool/database/main`) for validating course codes on `POST /study-guides/refresh`.
     - `PUBLIC_HOMEPAGE_URL`, `PUBLIC_SUPPORT_URL`, `PUBLIC_REPO_URL`, `PUBLIC_DATABASE_URL`, `PUBLIC_MIRROR_URL`, `PUBLIC_EXTENSION_URL`, `PUBLIC_LOGO_URL`.
     - `MIN_CLIENT_VERSION`, `LATEST_CLIENT_VERSION`, `REQUIRE_CLIENT_VERSION`.
3. **GitHub Organization & Repository Secrets/Variables**:
   - Keep Organization membership **Private** in GitHub Org settings.
   - In `Study-Tool/database` repository settings:
     - Variable `RELAY_BASE_URL`: relay base URL (`https://amaes-community-relay.study-tool-amaes-relay.workers.dev`).
     - Secret `EXPORT_SECRET`: matching the Cloudflare Worker `EXPORT_SECRET`.
     - Secret `PORTAL_DISPATCH_TOKEN`: fine-grained PAT with `contents:write` on `Study-Tool/amaes` so `daily-sync.yml` can trigger `repository_dispatch` (`database-updated`).
     - Secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`: used by `database/.github/workflows/deploy-relay.yml`.
   - In `Study-Tool/amaes` repository settings:
     - Secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`: used by `.github/workflows/deploy-portal.yml`.
   - When building the portal locally against a custom database checkout, set `DATABASE_DATA_DIR=/path/to/database/data` before running `node extension/scripts/build-portal.mjs`.

---

## 3. Maintainer OPSEC Rules

- **Git Author Hygiene**: Always commit via CLI using the project role identity (`git config user.name "RealGoodStudent"` and `git config user.email "357379015+RealGoodStudent@users.noreply.github.com"`). Automated CI snapshot commits in `daily-sync.yml` are the sole exception (`github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>`).
- **Avoid Web UI Edits/Merges on Public Repos**: Using the GitHub Web UI "Edit" or "Merge" button attaches your personal GitHub account username to the commit history.
- **Run Identity & Doc Checks Before Pushing**: Run `bash extension/scripts/check-identity.sh`, `node extension/scripts/check-docs.mjs`, and `cd database && bash .githooks/privacy-check`.
- **No Code Obfuscation**: Keep the extension source-available (PolyForm Noncommercial 1.0.0) and use standard WXT/Vite production builds (`npm run build`, `npm run zip`) so browser store or manual reviews remain auditable.

---

## 4. How to Hand Off to the Next Maintainer

1. **GitHub Organization**:
   - Go to **Org Settings -> People -> Invite member** and invite the next maintainer's GitHub account as **Owner**.
   - Once they accept, remove your own account from the Org.
2. **Cloudflare & Domain Registrar**:
   - Invite the next maintainer as **Super Administrator** on the Cloudflare account (or transfer the domain/email alias forwarding and reset 2FA together).
   - Once verified, remove your own Cloudflare access.
3. **Rotate All Secrets**:
   - Rotate `EXPORT_SECRET` in both Cloudflare (`wrangler secret put EXPORT_SECRET`) and GitHub Actions (`secrets.EXPORT_SECRET`).
   - Rotate `ADMIN_KEY`, `GEMINI_KEY_ENCRYPTION_SECRET`, `TYPESAFE_API_KEY`, `PORTAL_DISPATCH_TOKEN`, and `CLOUDFLARE_API_TOKEN`.
   - Note: rotating `GEMINI_KEY_ENCRYPTION_SECRET` invalidates previously encrypted D1 rows in `contributor_gemini_keys`; contributors can re-save their key in the AI Setup modal.
4. **Store Publisher Accounts**:
   - Transfer any Chrome Web Store / Firefox AMO publisher listings to the new maintainer's publisher group/account.
