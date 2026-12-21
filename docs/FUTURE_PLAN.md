# AMAES Toolkit & Web Portal — Future Architecture & Roadmap (Phase 3)

This document captures the deferred Phase 3 roadmap and architectural decisions for the **AMAES Toolkit** web portal ([https://study-tool-amaes.pages.dev/](https://study-tool-amaes.pages.dev/)) and companion relay services. Active build operations live in [Portal Operations](./PORTAL_OPERATIONS.md), and privacy disclosures for currently shipped features live in [Terms of Use](../extension/docs/TERMS.md).

---

## 1. Forever-Free, Zero-Sleep Backend Stack

Community study tools require predictable availability without recurring hosting bills or idle-sleep cold starts:

| Layer | Planned Technology | Free-Tier Characteristics | Why Preferred Over Supabase Free |
| :--- | :--- | :--- | :--- |
| **Static Web & Search** | Cloudflare Pages + GitHub | Unlimited bandwidth, static JSON search shards, zero-latency CDN edge caching | Zero database queries for read/search traffic |
| **Edge API & Auth** | Cloudflare Workers | 100,000 requests/day free, sub-10ms cold start, runs alongside existing relay | Never pauses after inactivity |
| **Relational State** | Cloudflare D1 (SQLite) | 5 GB storage, 5M row reads/day, 100k row writes/day, zero 7-day auto-pause | Supabase Free pauses databases after 7 days of inactivity and caps egress/storage more tightly |
| **Media / Large Assets** | Cloudflare R2 | 10 GB storage/month, zero egress fees | Avoids egress surprise charges for downloadable study PDFs or assets |
| **Abuse Protection** | Cloudflare Turnstile | Free invisible/non-intrusive bot verification on write endpoints | Blocks automated spam without forcing email sign-up |

Because the core portal (course pages, search shards, programs directory, and monthly stats) compiles 100% into static HTML/JSON at build time, D1 is reserved exclusively for low-volume interactive writes and aggregated counters.

---

## 2. Privacy-Compliant Opt-In Anonymous Browser ID (Requests & Upvotes Only)

Interactive community features (such as requesting missing courses or upvoting prioritized study sets) must never compromise passive readers:

* **Zero Passive Tracking:** Reading, browsing, or searching answers requires zero cookies, zero consent banners, and zero persistent browser IDs.
* **Privacy Signal & Storage Guardrails:** Client code always checks `navigator.doNotTrack === '1'`, `navigator.globalPrivacyControl === true`, and `try/catch` guards around `localStorage` access.
* **Just-in-Time Consent Flow:**
  1. An opt-in prompt is shown **only** when a user explicitly clicks an interactive write action (for example, **Request Course** or **Upvote**).
  2. Upon consent, the browser generates a random UUID via `crypto.randomUUID()` and saves it to `localStorage` under `amaes_portal_anon_id`.
  3. On submission, the relay hashes the client token with a server-side secret pepper (`SHA-256`) before storing deduplication or vote records in D1—raw client IDs are never persisted on the server.
  4. Users get a 1-click **Clear Local ID / Opt Out** control that removes `amaes_portal_anon_id` immediately.
  5. If the user declines persistence, has DNT/GPC enabled, or blocks `localStorage`, the portal falls back to ephemeral single-request submission (when permitted) or read-only browsing without blocking access to study content.

---

## 3. Frictionless, Non-Spammable Accounts Without Email Verification

For future interactive features that benefit from continuity across devices (such as study-guide comments or cross-device saved lists), accounts will avoid email collection and inbox verification friction completely:

### Authentication Options (Zero Email, Zero PII)
1. **Passkey (WebAuthn):** Device-bound cryptographic sign-in backed by D1 credential records—zero passwords, zero email addresses, and zero recovery inbox flows.
2. **Handle + Recovery Key / Password:** Users pick a public handle plus a strong generated recovery key or passphrase hashed with `PBKDF2` or `Argon2id` in D1, issuing a signed `HttpOnly; SameSite=Lax` session cookie.
3. **Zero-Backend Comment Option (Giscus):** For static study-guide articles, comments can optionally mount [Giscus](https://giscus.app/) backed by GitHub Discussions so zero user credentials or comment tables are needed in D1.

### Multi-Layer Anti-Spam Controls (Without Email Gates)
* **Cloudflare Turnstile:** Required on account creation, comment posts, and request submissions.
* **Sliding-Window Rate Limits:** Per-IP-hash and per-account-hash quotas enforced at the Worker edge.
* **Honeypot Fields & Schema Bounds:** Strict payload size limits, hidden trap fields, and plain-text sanitization.
* **Unique Vote Constraints:** D1 composite primary keys (`(target_id, voter_hash)`) enforce one vote per identity.
* **Community Moderation:** Community **Flag / Report** actions automatically hide a comment or request once it reaches `>= 3` distinct flags pending maintainer review.

---

## 4. Shipped vs. Remaining Roadmap Backlog

### Shipped (Guest Community Layer)
* **Per-Subject Nested Discussions & Upvotes (`/courses/<dept>/<slug>`):** Lazy-loaded guest comment threads with nested replies, Cloudflare Turnstile 24h check-in, auto-generated guest handles, opt-in `localStorage` remember-me, plain-text/URL/neutrality sanitization, and 3-flag auto-hide moderation.
* **Course & Answer Requests (`/requests`):** Dedicated community board backed by D1 with duplicate-code auto-merging, instant existing-archive checks against `manifest.json`, and guest upvotes.

### Remaining Deferred Backlog
1. **Optional Accounts, Verified Account Badges & Guest-Post Claiming:**
   * Passkey (WebAuthn) or Handle + Recovery Key sign-in (zero email) that links existing `guest_hash` posts and votes to the nullable `user_id` column already present in D1 (`0008_community_interactions.sql`).
   * **Author Role Badge Contract (already wired in relay + portal UI):** `authorRole` resolves automatically from `user_id` (`maintainer_official` -> **`Maintainer`** badge; any signed-in `user_id` -> **`Verified Account`** badge; `NULL` -> **`Guest`** badge), so future sign-up/sign-in accounts display as **`Verified Account`** with zero UI rewrite.
2. **Aggregated Search Trends:**
   * Opt-in, sanitized query-token aggregation (strictly non-PII, minimum threshold cutoff `>= 10` searches before surfacing, zero raw query string logging) to identify missing course aliases and unindexed study topics.
3. **Static Study Guides & Blog Articles (`/guides/`):**
   * Build-time compiled Markdown study guides (exam prep checklists, course navigation guides, and subject study notes) served from Cloudflare Pages, keeping all copy compliant with [Source Neutrality Rules](./SOURCE_NEUTRALITY_RULES.md).

---

## 5. Explicit Scope Boundary

* **Professor Ratings Permanently Excluded:** Instructor reviews, professor rating boards, and personal faculty commentary are permanently out of scope. All portal features remain strictly focused on academic subjects, course materials, and student study tools.
