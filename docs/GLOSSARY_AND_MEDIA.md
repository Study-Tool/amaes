# Glossary & Media Assets

Reference guide for AMAES Toolkit terminology, data tiers, and canonical portal media assets.

---

## 1. Terminology & Data Tiers

| Term | Definition |
| :--- | :--- |
| **Verified Library (Tier 1 / Tier 2)** | Questions backed by local Moodle review-screen ground truth (`review_screen`, `Grades-Harvester`), 100%-score attempts (`moodle_100_percent`), or multi-submission community consensus (`data/verified/[CODE].json`). |
| **Study Guides (Tier 3)** | Unverified reference entries synced from community study guides (`data/study-guides/`) and study-guide archives (`data/archive/`). Always marked `verified: false` and displayed distinctly from verified ground truth. |
| **Eliminated Wrong (`wrongAnswers`)** | Options proven incorrect via Moodle quiz review feedback (`moodle_review_elimination`). Used to prevent auto-pick and AI prompts from selecting known wrong answers. |
| **Anomaly Demotion (`anomaly_demoted`)** | Automatic safeguard triggered by `POST /telemetry/anomaly` (`VERIFIED_ANSWER_FAILED`) when a previously verified answer fails during grading. Demoted entries are protected against low-trust replays. |
| **Course Reviewability Guard** | Automated restriction (`POST /course-reviewability/report`) that disables community answer sharing for a course once 3 distinct anonymous installations report `reviewPermitted: false` within 90 days. |
| **Contributor Key Pool** | Opt-in encrypted AI keys (`AES-GCM` in Cloudflare D1) shared server-side via `POST /ai` only after 30 minutes of owner inactivity. |
| **Encrypted Setup Transfer** | Optional one-time transfer (`POST /transfer/create`, `/transfer/consume`) encrypted client-side with `AES-GCM` and indexed via `SHA-256` lookup hash. |
| **Canonical Counts** | Derived from `database/scripts/generate_manifest.py` into `database/data/manifest.json`: **134** courses, **11,430** verified answers, **28,289** total answer-bearing entries (**16,859** study-guide entries), and **36,858** raw entries (plus **7,233** uncategorized study archive entries). |

---

## 2. Canonical Media & Portal Assets

All static portal media assets live under `portal/assets/` and are served from `https://study-tool-amaes.pages.dev/assets/`:

| File | Purpose & Requirements |
| :--- | :--- |
| `portal/assets/amaes-toolkit-logo.png` | Official toolkit icon referenced by the extension UI, portal pages, and relay `/favicon.png`. |
| `portal/assets/amaes-toolkit-live-demo.mp4` | Live in-quiz demo video embedded on the web portal. |
| `portal/assets/amaes-toolkit-live-demo-poster.webp` | Poster image for the live demo video; also referenced in `extension/README.md`. |
| `portal/assets/amaes-toolkit-qr.svg` | Vector QR code encoding `https://study-tool-amaes.pages.dev/`. Regenerate with `qrencode -t SVG -l M -m 4 -o portal/assets/amaes-toolkit-qr.svg "https://study-tool-amaes.pages.dev/"` and verify via `node extension/scripts/build-portal.mjs --verify-only`. |
| `portal/assets/amaes-toolkit-qr.png` | Raster QR code fallback for `https://study-tool-amaes.pages.dev/`. |
| `portal/assets/icon-chrome.svg`, `icon-edge.svg`, `icon-firefox.svg` | Browser badges used on the portal installer UI. |

---

## 3. UI & Documentation Standards

- **Zero Generic Emojis:** All UI labels, portal pages, logs, commit messages, and documentation must use clean semantic text or inline SVG icons—never generic Unicode emojis (`U+2600`–`U+27BF`, `U+1F300`–`U+1FAFF`).
- **OPSEC & Retired Branding:** Never introduce personal usernames, local system paths, personal/alias emails, or retired org/domain references (`Acads-Tools`, `amaestoolkit.pages.dev`, `amaes-toolkit.user.js`, or retired bot-token identifiers) into active documentation or build outputs.
