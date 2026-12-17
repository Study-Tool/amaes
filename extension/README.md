<p align="center">
  <img src="https://study-tool-amaes.pages.dev/assets/amaes-toolkit-logo.png" alt="AMAES Toolkit Logo" width="120" height="120">
</p>

<h1 align="center">AMAES Toolkit (Official Browser Extension)</h1>

<p align="center">
  <b>Official Assistive Study Extension &amp; Verified Question Bank for AMAOEd / AMAES Moodle Portals</b><br>
  <span>Designed for students on <code>semestral.amaes.com</code> and <code>semestralexam.amaes.com</code> (AMAES Moodle Toolkit)</span>
</p>

<p align="center">
  <a href="https://github.com/Study-Tool/amaes/releases"><img src="https://img.shields.io/badge/version-0.1.12-blue.svg" alt="Version 0.1.12"></a>
  <a href="https://study-tool-amaes.pages.dev/"><img src="https://img.shields.io/badge/platform-Chrome%20%7C%20Edge%20%7C%20Brave%20%7C%20Opera%20%7C%20Firefox%20MV3-darkblue.svg" alt="Platform Compatibility"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm_Noncommercial_1.0.0-yellow.svg" alt="License: PolyForm Noncommercial 1.0.0"></a>
  <a href="#privacy--telemetry-architecture"><img src="https://img.shields.io/badge/privacy-anonymous--telemetry%20(opt--out)-success.svg" alt="Privacy: Anonymous Telemetry (Opt-Out)"></a>
  <a href="../.github/workflows/release.yml"><img src="https://img.shields.io/badge/build-WXT%20MV3-brightgreen.svg" alt="WXT MV3 Extension"></a>
</p>

<p align="center">
  <a href="https://study-tool-amaes.pages.dev/"><strong>Open Official Web Installer &amp; Status Portal: https://study-tool-amaes.pages.dev</strong></a> ·
  <a href="https://study-tool-amaes.pages.dev/dashboard"><strong>Answer Lookup Dashboard</strong></a>
</p>

**AMAES Toolkit** (also known as **AMAES Moodle Toolkit** and **AMAOEd Toolkit**) is the actively maintained, free ($0), source-available Manifest V3 browser extension for AMA Online Education Moodle portals (`semestral.amaes.com` and `semestralexam.amaes.com`). Its canonical home is **[https://study-tool-amaes.pages.dev/](https://study-tool-amaes.pages.dev/)**, with live subject search on the **[Answer Lookup Dashboard](https://study-tool-amaes.pages.dev/dashboard)** and source code hosted at **[https://github.com/Study-Tool/amaes](https://github.com/Study-Tool/amaes)**.

<a id="migration--version-status"></a>

## Migration &amp; Version Status

AMAES Toolkit moved from a legacy userscript to a standalone **Manifest V3 (MV3) browser extension** (`v0.1.12`, no Violentmonkey or Tampermonkey required). Dynamic version checks and announcements are fetched via the Cloudflare relay (`/v1/config`).

| Distribution | Status | Supported Platforms &amp; Sources | Canonical Links |
| :--- | :--- | :--- | :--- |
| **Official MV3 Browser Extension** | **Active (`v0.1.12`)** | Standalone MV3 extension for **Google Chrome, Microsoft Edge, Brave, Opera, and Mozilla Firefox (v109+)**; syncs **134 courses**, **11,430 verified answers**, **28,289 categorized entries**, plus **7,233 uncategorized study archive entries** | [Official Installer](https://study-tool-amaes.pages.dev/install) · [Course Directory](https://study-tool-amaes.pages.dev/courses/) · [Search All](https://study-tool-amaes.pages.dev/search) · [Study-Tool/amaes](https://github.com/Study-Tool/amaes) · [Study-Tool/database](https://github.com/Study-Tool/database) |
| **Legacy Userscript** | **Retired / Unmaintained** | Deprecated Violentmonkey / Tampermonkey userscript and stale mirrors (`Acads-Tools/amaes-toolkit`, Greasy Fork listing, `acads-tools.github.io`, `amaestoolkit.pages.dev`) | Do not use for updates; migrate to [study-tool-amaes.pages.dev](https://study-tool-amaes.pages.dev/) |

---

<p align="center">
  <a href="https://study-tool-amaes.pages.dev/">
    <img src="https://study-tool-amaes.pages.dev/assets/amaes-toolkit-live-demo-poster.webp" alt="AMAES Toolkit Live Interface Demo" width="100%" style="border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,0.25);">
  </a>
  <br>
  <em>Live in-quiz assistance: visual answer highlighting, display-only question cards, autonomous progress guard, and in-question AI controls (<a href="https://study-tool-amaes.pages.dev/">watch the live demo on the web portal</a>).</em>
</p>

---

## Table of Contents
* [Migration &amp; Version Status](#migration--version-status)
* [Prerequisites &amp; Supported Environment](#prerequisites--supported-environment)
* [Key Features](#features)
* [Usage &amp; Features Deep-Dive](#usage--features-deep-dive)
  * [4-Tier Answer Intelligence](#4-tier-answer-intelligence)
  * [Multi-Course Grades Harvester](#multi-course-grades-harvester-batch-scanner)
  * [Autonomous Solver vs Companion Mode](#autonomous-solver-vs-companion-mode)
  * [Activity Auto-Marker &amp; Passable Grade Guard (≥ 80%)](#activity-auto-marker--passable-grade-guard--80)
* [Installation &amp; Updating](#installation--setup)
* [Keyboard Shortcuts](#keyboard-shortcuts)
* [Developer &amp; Building from Source](#developer--contributing-guide)
  * [Forking &amp; Adapting for Other Moodle Portals](#forking--adapting-for-other-moodle-portals)
* [Privacy &amp; Telemetry Architecture](#privacy--telemetry-architecture)
* [End-User Troubleshooting](#end-user-troubleshooting)
* [Frequently Asked Questions](#frequently-asked-questions)
* [Academic Integrity &amp; Liability Disclaimer](#academic-integrity--liability-disclaimer)

---

<a id="prerequisites--supported-environment"></a>

## Prerequisites &amp; Supported Environment

Before installing, ensure your environment meets the following specifications:

| Requirement | Supported Specifications | Notes |
| :--- | :--- | :--- |
| **Chromium Browsers** | Google Chrome, Microsoft Edge, Brave, Opera | Uses Manifest V3 via **Developer mode** and **Load unpacked** (no third-party userscript manager needed). |
| **Mozilla Firefox** | Firefox v109+ (MV3) | Load unpacked `manifest.json` via `about:debugging#/runtime/this-firefox` or install packaged release builds. |
| **Target Moodle Portals** | `https://semestral.amaes.com/*`, `https://semestralexam.amaes.com/*` | Supports root domains and term subpaths (e.g., `/2612/`). |
| **Network Access** | Access to Moodle, `study-tool-amaes.pages.dev`, `amaes-community-relay.study-tool-amaes-relay.workers.dev`, and `raw.githubusercontent.com` | Required for course bank loading from [`Study-Tool/database`](https://github.com/Study-Tool/database) and optional AI relay fallback. |

---

<a id="features"></a>

## Features

### 1. Real-Time Answer Verification &amp; Auto-Quiz Assistance
* **Visual Answer Highlighting:** Automatically matches quiz questions against verified ground truth and highlights correct choices in clean green indicators.
* **Autonomous Progression (`Auto-Next`):** Automatically selects verified answers and smoothly advances across quiz pages in Companion or Auto-Pilot mode.
* **Landing Page 1-Click Auto-Arming:** Clicking **Start Auto-Quiz** directly on the quiz introduction page (`/mod/quiz/view.php`) arms the engine in advance so resolution begins immediately on load.
* **100%-Score Ground-Truth Harvesting:** When you earn a 100% quiz score (`moodle_100_percent`) on an eligible course—even if individual question review feedback is hidden—verified answers from your attempt are promoted and shared anonymously so classmates benefit on future attempts.
* **Dynamic Course Reviewability Protection:** If Moodle explicitly prohibits review or blocks ground truth on a restricted course, warnings and safeguards activate once reported by three distinct anonymous installations within 90 days.
* **External Study Guides (Community Study Guides &amp; Study Archives):** Dedicated status pills and course-aware match indicators for community study guides. Study-guide candidates remain clearly labeled and separated from Moodle-verified ground truth.
* **Click-to-Focus Quiz Notifications:** Deduplicated OS completion notifications (`Quiz Completed · AMAES Toolkit`) bring your originating Moodle browser tab and window into focus when clicked.
* **Live In-Question Controls:** Pause or resume automated assistance directly from the top banner inside any question without disrupting your workflow.

### 2. Comprehensive Question Type Support &amp; Display-Only Cards
* **Multiple Choice &amp; True/False (`multichoice`, `truefalse`):** Auto-picks verified choices by default when ground truth is confirmed.
* **Short Answer &amp; Fill-in-the-Blank (`shortanswer`):** Auto-fills verified text answers by default with manual-edit protection, type-mismatch guards, and brace/bracket-safe multi-blank splitting (preserving expressions such as `{3, 6}`, `{a,b}`, and `[(a+b)*]`).
* **Display-Only Dropdowns &amp; Drag-and-Drop (`match`, `gapselect`, `ddwtos`, `ddimageortext`, `ddmarker`):** Displays verified tokens cleanly inside unified `.amaes-answer-copy-card` cards with 1-click Copy buttons—never auto-filling dropdowns or drag-and-drop by default, and keeping dropdown rows clean with zero inline `+ AI` button clutter.
* **Smart Card Collapse Threshold:** Answer cards with **1 to 4 items** remain expanded automatically for immediate visibility; cards with **5 or more items** initialize collapsed with a `Show` / `Hide` toggle.

### 3. Multi-Course Grades Harvester (Batch Scanner)
* **One-Click Historical Review:** Scans completed past quiz attempts from Moodle grade reports (`/grade/report/user/index.php`) and catalogs verified answers into local storage.
* **Elimination Learning &amp; Cross-Entry Demotion:** Records choices confirmed wrong on Moodle review pages (`wrongAnswers` / elimination evidence) and immediately demotes conflicting stale local entries so Auto-Pick never repeats a known wrong choice.
* **Dashboard Coverage Badges:** Injects live coverage pills (e.g., `45 Verified Answers Cached`) onto course cards on the Moodle homepage.

### 4. Built-in Multi-Provider AI Assistant (`Ask AI`, `Stop AI`) &amp; Study Tools
* **Multi-Provider Support:** Configure **Google Gemini**, **Claude (Anthropic)**, **OpenAI**, or any **OpenAI-Compatible** endpoint directly inside the extension AI setup modal.
* **Display-Only AI by Default:** AI responses render cleanly inside the question card (`Ask AI` action header placed directly above the answer list with Copy button and AI badge) and option hints—never auto-selecting answers unless you explicitly enable AI Auto-Select.
* **Independent `Ask AI` &amp; `Stop AI` Controls:** Click **Stop AI** anytime in the panel or quiz toolbar to immediately abort queued and in-flight automatic AI solving without blocking manual per-question **Ask AI** requests.
* **Encrypted 30-Minute-Idle Multi-Provider Contributor Pool:**
  * Keys saved with contributor sharing enabled (default on, with explicit one-click opt-out) are encrypted (`AES-GCM`) on the Cloudflare Worker relay and used **only via server-side proxy (`POST /ai`)**—raw keys and owner metadata are never exposed to borrowers.
  * Your key enters the shared fallback pool **only after 30 minutes of your inactivity** and is **immediately paused and excluded** as soon as you resume Moodle/AI activity or turn sharing off.
  * Concurrency, per-minute, and daily rate caps protect your quota, and deleting or changing your key revokes the relay copy immediately.
* **Clean External Web AI Handoff:** Clicking **Gemini Web** (alongside ChatGPT and Perplexity buttons) copies the formatted prompt cleanly to your clipboard and opens `https://gemini.google.com/app` with no broken URL query parameters.
* **Confirmed Wrong Answer Elimination Guard:** Known incorrect choices are annotated in AI prompts (`[CONFIRMED WRONG - DO NOT SELECT]`) and excluded by solver guards. If only one valid choice remains, the solver deduces it automatically.
* **Session Caching &amp; Instant Shortcuts:** Cached per-question AI suggestions cost **0 tokens** when navigating back and forth; press `C` to copy formatted prompts or `V` to paste AI answers.

### 5. Course Tab: Activity Auto-Marker &amp; Passable Grade Guard (≥ 80%)
* **Lecture &amp; Video Batch Completer:** Checks off asynchronous lectures and video activities in 1 click.
* **Strict Passable Grade Safety Guard (≥ 80%):** Verifies actual scores via the Moodle Grade Report before marking quizzes complete:
  * **Passable (≥ 80%):** Quizzes and exams scoring 80% or higher (or marked passed) are safely marked done.
  * **Under 80% / Failing / Unattempted:** Strictly skipped and left untouched.
* **Full Reversibility:** Click **Undo** (`#btn-undo-all`) in the **Course** tab's **Activity Auto-Marker** card on non-exam portals to revert completions anytime, alongside **Lectures** (`#btn-mark-lec`) and **Quizzes (≥80%)** / **Exams (≥80%)** (`#btn-mark-quiz`) controls.
* **Fast Account Switcher &amp; Encrypted Setup Transfer:** Optionally save Moodle profiles in local browser extension storage for quick switching (`Accounts` tab), or transfer selected settings, profiles, and AI keys between browsers using a one-time client-encrypted transfer code.

### 6. Privacy-Safe Community Synchronization
* **Automatic Course Bank Loading:** Fetches verified questions across **134 courses** (**11,430 verified answers**, **28,289 total answer-bearing entries**, **36,858 raw entries**, plus **7,233 uncategorized**) from [`Study-Tool/database`](https://github.com/Study-Tool/database) upon opening Moodle, or browse subjects anytime on the **[Answer Lookup Dashboard](https://study-tool-amaes.pages.dev/dashboard)**.
* **Consensus-Driven Question Sharing:** Confirmed review answers and 100%-score attempts are pooled anonymously via the Cloudflare relay and synced daily to the public archive.
* **Privacy by Default:** Student names, student IDs, email addresses, grades, and Moodle session tokens are never collected for telemetry, community answers, or study services. Anonymous usage telemetry (`POST /telemetry`: 6-hour `heartbeat` pulse and `quiz_completed` counts with a random `anon_id`) and sanitized unknown-question format signature uploads (`POST /unknown-question`) are enabled by default and can be disabled anytime by setting `amaes_telemetry_opt_in = "false"` (which keeps unrecognized question signatures local-only in `localStorage['amaes_unknown_question_types']`).

---

<a id="usage--features-deep-dive"></a>

## Usage &amp; Features Deep-Dive

### 4-Tier Answer Intelligence
The toolkit evaluates every question through a 4-tier verification hierarchy to maximize accuracy and safety:

```mermaid
flowchart TD
    Q["Quiz Question Detected"] --> T1{"Tier 1: Local Review / 100%-Score Key"}
    T1 -- Found Ground Truth --> V1["Highlight Green Verified<br>(Confidence: 100%)"]
    T1 -- Not in Local Cache --> T2{"Tier 2: Community Consensus Bank (Study-Tool/database)"}
    T2 -- Found in Cloud Database --> V2["Highlight Blue Verified<br>(Confidence: 95%+)"]
    T2 -- Not in Community DB --> T3{"Tier 3: External Study Guides (Community Study Guides)"}
    T3 -- Found in Web Guide --> V3["Display Amber Study-Guide Card<br>(Unverified Student Guide)"]
    T3 -- No Online Match --> T4{"Tier 4: Multi-Provider AI (Gemini / Claude / OpenAI)"}
    T4 -- AI Key or Shared Pool Available --> V4["Display AI Card & Hint<br>(Display-Only by Default)"]
    T4 -- AI Stopped / Unavailable --> S["Safety Gate: Pause for Manual Review<br>(Click Ask AI or Press C to Copy)"]
```

1. **Tier 1 (Local Verified Ground Truth - 100%):** Harvested from your own Moodle review screens or 100%-score attempts (`moodle_100_percent`).
2. **Tier 2 (Community Verified Consensus Bank):** Merged from anonymous peer review keys and 100%-score evidence via [`Study-Tool/database`](https://github.com/Study-Tool/database).
3. **Tier 3 (External Study Guides - Community Study Guides):** Checks cached student study guides when no verified match exists, clearly labeled as unverified suggestions.
4. **Tier 4 (Multi-Provider AI Engine):** Uses your configured Gemini, Claude, OpenAI, or OpenAI-compatible key (with optional 30m-idle encrypted shared fallback) to render display-only AI answers inside the question card.

### Multi-Course Grades Harvester (Batch Scanner)
The Grades Harvester builds a local answer library for all your enrolled subjects by scanning past graded quizzes in seconds.

* **How it Works:** Inspects Moodle's User Grade Report (`/grade/report/user/index.php`), extracts confirmed review answers and eliminated wrong choices, and saves them into local browser storage.
* **How to Trigger:** Runs automatically once per session on your Moodle Dashboard, course pages, or grade report pages when **Auto-Collect Quizzes** (`#chk-auto-harvest-grades`) is enabled in the **Library** tab, alongside **Auto-Sync Community** (`#chk-auto-cloud-sync`) and **Auto-Share Reviews** (`#chk-auto-community-share`). Opening a course or triggering **Highlight Answers (`H`)** also refreshes missing cloud entries automatically when **Auto-Sync Community** is on.

### Autonomous Solver vs Companion Mode
* **Companion Mode (Default):** Highlights verified choices, auto-fills eligible MCQ/TrueFalse/Short-Answer fields when enabled, and shows display-only dropdown, drag-and-drop, and AI cards while leaving navigation in your hands.
* **Autonomous Auto-Quiz Solver:** Selects verified answers and advances pages automatically. Toggle **Auto-Quiz Mode** in the **Quiz** tab (shortcut `P`) or click **Start Auto-Quiz** on the quiz landing page. If an unanswered question has no confirmed ground truth, the solver safely pauses.

### Activity Auto-Marker &amp; Passable Grade Guard (≥ 80%)
Located in the **Course** tab under **Activity Auto-Marker**, this tool marks completed lectures and passing quizzes (≥ 80%) while leaving unattempted or below-80% quizzes untouched. Click **Undo** (`#btn-undo-all`) on standard course portals to revert marked completions.

---

<a id="installation--setup"></a>

## Installation &amp; Updating

### Step 1: Download the Extension Package
* Visit the **[AMAES Toolkit Web Installer](https://study-tool-amaes.pages.dev/)** (recommended—auto-detects your browser and shows live version/relay health) or download the latest `.zip` from **[Study-Tool/amaes Releases](https://github.com/Study-Tool/amaes/releases)**:
  * **Chromium (`amaes-toolkit-chrome-v*.zip`):** Google Chrome, Microsoft Edge, Brave, Opera.
  * **Firefox (`amaes-toolkit-firefox-v*.zip`):** Mozilla Firefox v109+.

### Step 2: Load the Extension in Your Browser
* **Google Chrome, Brave &amp; Opera:**
  1. Extract the downloaded `.zip` into a permanent folder you will keep.
  2. Open `chrome://extensions` in your address bar.
  3. Toggle **Developer mode** to **ON** (top-right corner).
  4. Click **Load unpacked** and select the extracted folder (containing `manifest.json`).
* **Microsoft Edge:**
  1. Extract the downloaded `.zip` into a permanent folder.
  2. Open `edge://extensions` and enable **Developer mode**.
  3. Click **Load unpacked** and select the extracted folder.
* **Mozilla Firefox (v109+):**
  1. Extract the downloaded `.zip` into a permanent folder.
  2. Open `about:debugging#/runtime/this-firefox` in your address bar.
  3. Click **Load Temporary Add-on...** and select `manifest.json` inside the extracted folder.
  4. **Firefox Persistence Note:** Temporary add-ons loaded via `about:debugging` are automatically unloaded whenever Firefox restarts and do not auto-update. Re-select `manifest.json` after restarting Firefox, or use Chrome/Edge/Brave for a persistent unpacked installation.

### Step 3: Open Moodle &amp; Verify
* Navigate to **[semestral.amaes.com](https://semestral.amaes.com/)** (or `semestralexam.amaes.com` / your term subpath such as `/2612/`) and log in.
* The toolkit panel appears in the bottom-right corner, or click **Check status** on **[study-tool-amaes.pages.dev](https://study-tool-amaes.pages.dev/)** to confirm detection.

### Updating Without Losing Settings
1. Download the latest `.zip` from **[https://study-tool-amaes.pages.dev/](https://study-tool-amaes.pages.dev/)** or **[Releases](https://github.com/Study-Tool/amaes/releases)**.
2. Extract the files directly over your existing AMAES folder (replace all files) so your extension ID and saved settings stay intact.
3. Open your extensions page (`chrome://extensions`, `edge://extensions`, or `about:debugging#/runtime/this-firefox`) and click **Reload** on AMAES Toolkit.

### Step 4: (Optional) Configure Multi-Provider AI Assistant
1. In the toolkit panel on Moodle, open **Course** -> **Smart AI Assistant** and click **Setup Free AI Assistant** (or **Quiz** -> **Advanced Settings** -> **Built-in AI** -> **Setup Free AI Key**).
2. Choose your provider (**Google Gemini**, **Claude (Anthropic)**, **OpenAI**, or **OpenAI-Compatible**), paste your API key (plus model/base URL if using a custom endpoint), and click **Test &amp; Save Key**.
3. **Contributor Key Sharing &amp; Security:** Contributor sharing is enabled by default unless unchecked in the setup modal so idle keys help classmates after **30 minutes of inactivity**. Keys are encrypted (`AES-GCM`) on the Cloudflare relay and proxied server-side only; unchecking sharing or deleting your key revokes the relay copy immediately. Review the full rules in the [relay documentation](https://github.com/Study-Tool/database/blob/main/relay/README.md#contributor-key-sharing).

---

<a id="keyboard-shortcuts"></a>

## Keyboard Shortcuts

| Key | Context | Action |
| :--- | :--- | :--- |
| `A` / `Enter` | Quiz Landing (`/mod/quiz/view.php`) | Start / Re-attempt Quiz and auto-confirm attempt dialog |
| `Enter` / `Space` / `N` | Quiz Attempt &amp; Summary | Advance to Next Unanswered Question / Next Page; on Summary, hasten auto-submit countdown (`-2s`) |
| `B` | Quiz Attempt &amp; Summary | Return to Previous Question / Page (or return to attempt on Summary) |
| `U` | Course Page &amp; Quiz Attempt | Dual behavior: on Course pages, highlights missing or below-80% quizzes; on Quiz attempts, jumps to first unanswered question |
| `[` / `]` | Academic, Quiz &amp; Exam Pages | Cycle Previous / Next Quiz or Exam in sequence |
| `P` | Quiz Attempt &amp; Summary | Pause / Resume Auto-Quiz Mode or Auto-Submit countdown |
| `C` | Quiz Attempt | 1-Click Copy formatted question (and visual snippet) for AI |
| `V` | Quiz Attempt | Paste AI answer from clipboard and auto-select matching choice |
| `1` – `9` / `A` – `D` | Quiz Attempt | Select choice option `1`–`9` (or `A`–`D`) |
| `H` | Quiz Attempt | Highlight answers from database and study guides immediately |
| `?` / `K` | Global | Open Quick Guide &amp; Shortcuts Modal |
| `` ``` `` | Global | Toggle Developer &amp; Diagnostics Console (triple backtick) |
| `Esc` | Global | First press closes open modal; subsequent press minimizes / expands toolkit panel |

---

<a id="developer--contributing-guide"></a>

## Developer &amp; Building from Source

Contributions, bug reports, and pull requests from students and developers are warmly welcomed.

### Technology Stack
* **Extension Framework:** WXT (Manifest V3) targeting Chromium and Firefox.
* **Core Language:** TypeScript (`entrypoints/`, `utils/`) + modular ES2022+ toolkit (`toolkit-src/`).
* **Styling &amp; UI:** Pure CSS3 Variables, CSS Grid / Flexbox, inline SVG Vector Icons.
* **Serverless Relay:** Cloudflare Workers &amp; Cloudflare D1 SQL database.
* **Automated Testing:** Vitest (`npm test`) and TypeScript compiler (`npm run typecheck`).

### Reporting Bugs &amp; Feature Requests
* **In-App Bug Reporter:** While on Moodle, click the **Bug icon** (`#amaes-bug-header-btn`) in the toolkit header—or **Report Bug** (`#amaes-bug-btn`) inside the Welcome/Help modal's *More Options* section—to submit sanitized diagnostic reports directly to the Cloudflare D1 relay (`POST /report-bug`).
* **GitHub Issues:** Open an issue via the [GitHub Issue Tracker](https://github.com/Study-Tool/amaes/issues).

### Modular Source Architecture &amp; Build Commands

```text
extension/
├── entrypoints/         # WXT MV3 background service worker, content script & popup
├── utils/               # Config client, storage wrapper, matching helpers & GM shim
├── toolkit-src/         # Modular Moodle detector, solver, AI client, harvester & UI
├── scripts/             # Bundle builder (build-toolkit-bundle.mjs) & OPSEC identity check
├── tests/               # Vitest unit & regression test suite
└── wxt.config.ts        # Manifest V3 permissions & browser configuration
```

Prerequisites: Node.js 20+.

```bash
# Clone the repository
git clone https://github.com/Study-Tool/amaes.git
cd amaes/extension

# Install dependencies
npm install

# Build toolkit bundle, run TypeScript check, and execute Vitest suite
npm run build:toolkit
npm run typecheck
npm test

# Build Chrome/Edge MV3 and Firefox MV3 packages
npm run build
npm run build:firefox

# Package release .zip archives
npm run zip
npm run zip:firefox

# Run OPSEC identity check before committing
bash scripts/check-identity.sh
```

### Forking &amp; Adapting for Other Moodle Portals

AMAES Toolkit is modular and adaptable to standard Moodle 3.x or 4.x installations:

1. **Portal Host Permissions (`extension/wxt.config.ts` &amp; `extension/entrypoints/content.ts`):** Update `matches`, `host_permissions`, and `SUPPORTED_AMAES_HOSTS` in `extension/toolkit-src/core/config.js` to point to your institution's Moodle domain.
2. **Relay &amp; Database Endpoints (`extension/utils/config.ts` &amp; `extension/scripts/build-toolkit-bundle.mjs`):** Update `API_BASE_URL` and `DEFAULT_REMOTE_CONFIG.links` in `extension/utils/config.ts`, **and** update the build-time rewrite constants (`RELAY_URL`, `PORTAL_URL`, and GitHub repo replacement rules) in `extension/scripts/build-toolkit-bundle.mjs`, because `npm run build:toolkit` rewrites `SCRIPT_VERSION`, relay URLs, portal URLs, and GitHub raw/repo URLs when compiling `toolkit-src/` into `extension/utils/toolkit-bundle.js`.
3. **Standard Moodle DOM Selectors (`extension/toolkit-src/moodle/detector.js`):** Standard `.que`, `.formulation`, `.qtext`, `.answer`, and `.submitbtns` selectors work across default Moodle themes and can be adjusted in `detector.js` for custom themes.
4. **Build &amp; Test:** Run `npm run build && npm test && npm run typecheck` to validate your changes.

### Privacy &amp; Contributor Rules
* **Mandatory Zero-PII Rule:** All commits must use a neutral project identity:
  ```bash
  git config user.name "RealGoodStudent"
  git config user.email "357379015+RealGoodStudent@users.noreply.github.com"
  ```
* Always run `bash extension/scripts/check-identity.sh` before committing or pushing to ensure no personal usernames, local paths, or legacy identifiers are present.

---

<a id="privacy--telemetry-architecture"></a>

## Privacy &amp; Telemetry Architecture

Privacy is the foundational design requirement of AMAES Toolkit:

* **100% Client-Side Quiz Execution:** Question matching, highlighting, and solver logic execute locally inside your browser tab.
* **Default-On Anonymous Usage Telemetry &amp; Unknown-Question Format Uploads (Opt-Out):** Anonymous usage pulses (`POST /telemetry`, `/telemetry/usage`—throttled to one `heartbeat` per 6 hours plus `quiz_completed` events, transmitting only a random installation `anon_id`, client `version`, `event`, `session_quizzes_solved`, and `fast_mode_enabled`) and sanitized unknown-question format signature uploads (`POST /unknown-question`, stripping embedded `data:image/...` base64 URIs and redacting `sesskey`/`attempt`/`token` parameters, storing only `signature`, `subject_code`, and `reported_at`) are **enabled by default**. To opt out, set `amaes_telemetry_opt_in = "false"` in toolkit storage or `localStorage`; when opted out, zero requests are sent to `/telemetry` or `/unknown-question` and unrecognized question format signatures are logged locally only in `localStorage` (`amaes_unknown_question_types`).
* **Anonymous Community Sync (`POST /`):** Shared review reports and 100%-score evidence strip student names, student IDs, emails, cookies, and session tokens, transmitting only anonymous question-and-answer evidence with an ephemeral deduplication `contributionId` (opt-out anytime via **Library** -> **Auto-Share Reviews**).
* **Safety-Critical Anomaly &amp; User-Triggered Bug Reports:** Automatic anomaly alerts (`POST /telemetry/anomaly`) fire only when a verified database answer fails during grading (`VERIFIED_ANSWER_FAILED`). Bug reports (`POST /report-bug`) fire only when explicitly submitted by the user.
* **Encrypted Contributor AI Proxy &amp; Setup Transfer:** Shared contributor keys (`POST /keys/register`) are encrypted at rest with `AES-GCM` in Cloudflare D1, activated only after 30 minutes of owner inactivity, proxied server-side (`POST /ai`) without exposing key material or owner identity, and immediately paused on owner activity or deleted on opt-out. Setup Transfers (`POST /transfer/create`, `/transfer/consume`) encrypt exported settings/accounts/keys client-side with `AES-GCM` before upload. Course reviewability reports and study-guide refresh requests use a `SHA-256` hash of an anonymous installation token for rate limiting.
* **Account Switcher Local Storage Caveat:** Optional saved Moodle profiles stay unencrypted in local browser extension storage (`browser.storage.local`) and are submitted only to Moodle login forms unless you explicitly export them via Encrypted Setup Transfer.

---

<a id="end-user-troubleshooting"></a>

## End-User Troubleshooting

* **`426 Upgrade Required` or Update Banner:** The relay enforces `MIN_CLIENT_VERSION` when `REQUIRE_CLIENT_VERSION = "true"`. Download the latest release package from [study-tool-amaes.pages.dev/install](https://study-tool-amaes.pages.dev/install), overwrite your unpacked folder, and click **Reload** in your browser's extensions page.
* **Firefox Unloaded After Restart:** Firefox's `about:debugging#/runtime/this-firefox` temporary add-on mechanism automatically unloads the extension whenever Firefox closes or restarts. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and re-select `manifest.json` from your extracted folder (or use Chrome/Edge/Brave for persistent unpacked loading).
* **Term Subpath URLs (e.g., `/2612/`):** Both `semestral.amaes.com` and `semestralexam.amaes.com` term subpaths are supported. If you navigate from an old bookmark or login redirect, reload the course or quiz page once so the panel attaches cleanly.
* **Course Reviewability Locks:** If a course restricts quiz review (`reviewPermitted: false`) and reaches 3 distinct anonymous installation reports within 90 days, community answer sharing is disabled for that course to respect course rules and prevent unreliable unreviewed entries.
* **Legacy Userscript Migration Notice:** If an older Violentmonkey/Tampermonkey userscript is still active, disable or remove it in your userscript manager so it does not conflict with the MV3 extension panel, then reload Moodle.

---

<a id="frequently-asked-questions"></a>

## Frequently Asked Questions

<details>
<summary><b>Is AMAES Toolkit discontinued?</b></summary>
<br>
<b>No.</b> AMAES Toolkit (also known as AMAES Moodle Toolkit and AMAOEd Toolkit) is actively maintained at <b>v0.1.12</b> as a free ($0), source-available Manifest V3 browser extension for Chrome, Edge, Brave, Opera, and Firefox. Only the legacy Violentmonkey/Tampermonkey userscript (<code>Acads-Tools/amaes-toolkit</code>, Greasy Fork, <code>acads-tools.github.io</code>, and <code>amaestoolkit.pages.dev</code>) was retired. Always install from <a href="https://study-tool-amaes.pages.dev/install">study-tool-amaes.pages.dev/install</a>, browse questions on the <a href="https://study-tool-amaes.pages.dev/courses/">Course Directory</a>, and follow source updates at <a href="https://github.com/Study-Tool/amaes">Study-Tool/amaes</a>.
</details>

<details>
<summary><b>Are acads-tools.github.io, amaestoolkit.pages.dev, or the Greasy Fork userscript still active?</b></summary>
<br>
<b>No.</b> The legacy Violentmonkey/Tampermonkey userscript, Greasy Fork entry, <code>Acads-Tools/amaes-toolkit</code>, <code>acads-tools.github.io</code>, and <code>amaestoolkit.pages.dev</code> are discontinued, stale, and no longer maintained. Use <a href="https://study-tool-amaes.pages.dev/">study-tool-amaes.pages.dev</a> and <a href="https://github.com/Study-Tool/amaes">Study-Tool/amaes</a> for the current MV3 browser extension.
</details>

<details>
<summary><b>Do I need Violentmonkey or Tampermonkey to use AMAES Toolkit?</b></summary>
<br>
<b>No.</b> AMAES Toolkit is now a standalone Manifest V3 browser extension for Chrome, Edge, Brave, Opera, and Firefox. Simply download the package from <a href="https://study-tool-amaes.pages.dev/">study-tool-amaes.pages.dev</a> and load it directly in your browser.
</details>

<details>
<summary><b>How do I update the extension without losing my saved settings or AI keys?</b></summary>
<br>
Download the latest <code>.zip</code> from <a href="https://study-tool-amaes.pages.dev/">study-tool-amaes.pages.dev</a>, extract and overwrite the files inside your existing AMAES folder, and click <b>Reload</b> on <code>chrome://extensions</code> (or <code>edge://extensions</code> / <code>about:debugging#/runtime/this-firefox</code>). Keeping the same folder preserves your extension ID and browser storage.
</details>

<details>
<summary><b>Does this tool transmit any personal student data?</b></summary>
<br>
<b>No.</b> The toolkit does not collect student names, student IDs, email addresses, grades, cookies, or Moodle session tokens for telemetry, community answers, or study services. Saved Account Switcher credentials remain in local browser extension storage and are submitted only to Moodle's login form unless you explicitly create an encrypted one-time setup transfer.
</details>

<details>
<summary><b>How does the Encrypted 30-Minute-Idle Contributor Pool protect my AI key?</b></summary>
<br>
Your API key is encrypted with <code>AES-GCM</code> on the Cloudflare relay and is only called via server-side proxy (<code>POST /ai</code>)—other users never see your key. It only enters the shared fallback pool after 30 minutes of inactivity on your account, pauses immediately the moment you resume activity, and is deleted immediately if you uncheck sharing or remove your key.
</details>

<details>
<summary><b>What happens when a question is not yet in the database?</b></summary>
<br>
The auto-solver safely pauses without guessing blindly, displays a notice explaining that no confirmed answer is available yet, and provides an in-card <b>Ask AI</b> button plus clipboard shortcuts (<code>C</code> / <code>V</code>) for manual review.
</details>

---

<a id="academic-integrity--liability-disclaimer"></a>

## Academic Integrity &amp; Liability Disclaimer

> [!CAUTION]
> ### Important Institutional &amp; Academic Integrity Notice
> AMAES Toolkit is developed and distributed solely as an assistive study companion, accessibility aid, and personal revision question repository.
>
> * **Provided "as is" for educational and accessibility purposes.** Intended for concept revision, self-testing, and assistive navigation.
> * **No Responsibility for Academic Outcomes:** The authors and contributors are not responsible for any academic penalties, account suspensions, or violations of institutional Terms of Service. Users are solely responsible for ensuring compliance with their school's Student Handbook, Academic Honesty Policies, assessment rules, and Moodle portal guidelines.
> * **Use at Your Own Risk:** Users assume all risks associated with deploying browser automation or assistive tools on institutional platforms.
> * **No Institutional Affiliation:** AMAES Toolkit is an independent, unofficial project. It is **not affiliated with, endorsed by, sponsored by, authorized by, or operated by** AMA Education System (AMAES), ACLC College, AMA University, Moodle Pty Ltd, or any browser vendor.
>
> The software is provided **"AS IS" and "AS AVAILABLE"** under the [PolyForm Noncommercial License 1.0.0](LICENSE), without warranty of any kind, express or implied. By installing or using this software, you accept full responsibility and risk. Review the complete [Terms of Use](docs/TERMS.md) before installing.

---

## License &amp; Commercial Use

Licensed under **[PolyForm Noncommercial License 1.0.0](LICENSE)** (`Required Notice: Copyright (c) 2026 RealGoodStudent`).

* **Allowed (Noncommercial):** You are free to use, study, fork, modify, and share this repository for personal, educational, or noncommercial purposes, provided you preserve the license and required copyright notices.
* **Commercial Use / Monetization:** Commercial use, paid redistribution, ad-wrapped forks, or monetized products using this code or database are **not permitted without prior written permission**. If you want to use or license this project commercially, contact `RealGoodStudent` by opening an issue on [GitHub Issues](https://github.com/Study-Tool/amaes/issues) (or referencing `357379015+RealGoodStudent@users.noreply.github.com`).

---

**Links:** [GitHub Repository](https://github.com/Study-Tool/amaes) • [Install &amp; Status Portal](https://study-tool-amaes.pages.dev/) • [Answer Lookup Dashboard](https://study-tool-amaes.pages.dev/dashboard) • [Question Database](https://github.com/Study-Tool/database) • [Releases](https://github.com/Study-Tool/amaes/releases) • [Terms of Use](docs/TERMS.md) • [PolyForm Noncommercial 1.0.0](LICENSE) • [Report a Bug / Request Feature](https://github.com/Study-Tool/amaes/issues)
