# Changelog

All notable changes to **AMAES Toolkit** (`Study-Tool/amaes`) and its companion portal/relay documentation are recorded here.

---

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
