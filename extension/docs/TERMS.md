# Terms of Use and Disclaimer

**Last Updated:** December 2026

Please read these Terms of Use and Disclaimer ("Terms") carefully before downloading, installing, accessing, using, or contributing to the **AMAES Toolkit** browser extension, web portal (`study-tool-amaes.pages.dev`), relay service, scripts, or documentation (collectively, the **"Software"**), or browsing or submitting to the public Q&amp;A archive (`Study-Tool/database`), Senior High School (SHS) catalog, Forum discussions, course requests, or manual answer submissions (collectively, **"Community Content"**).

By installing, enabling, accessing, or using the Software or Community Content, or by submitting content or clicking "I Agree", you acknowledge that you have read, understood, and agreed to be legally bound by these Terms. If you do not agree to these Terms in full, you must not install, access, or use the Software or Community Content and must immediately remove the extension from your device.

---

<a id="important-use-disclaimer"></a>

## 1. Independence, Unofficial Status &amp; Distinction Between Software and Community Content

AMAES Toolkit is an independent, unofficial, student-run assistive study project.

* Neither the Software nor Community Content is **affiliated with, endorsed by, sponsored by, authorized by, or operated by** the AMA Education System (AMAES), ACLC College, AMA University, AMA Online Education (OEd), Moodle Pty Ltd, or any browser vendor or educational institution.
* **Software vs. Community Content:** The **Software** consists of the extension, portal interface, relay worker, and scripts developed by project maintainers. **Community Content** consists of anonymized, user-contributed question-and-answer entries, unverified study guides, Forum discussions, course requests, and manually submitted study materials contributed by independent students and visitors. Community Content is **not** authored, verified as official school material, or guaranteed by the project maintainers.
* Any product names, course codes, trademarks, service marks, logos, or institutional identifiers referenced in the Software or Community Content are the property of their respective owners. Their inclusion is solely for factual compatibility and identification purposes and does not imply endorsement or partnership.

---

## 2. Permitted Use and Academic Integrity

The Software and Community Content are provided strictly for lawful study assistance, self-directed learning, review organization, and assistive interface convenience.

1. **User Responsibility:** You are solely and exclusively responsible for your conduct, your user accounts, your submitted coursework, your examination responses, any files or comments you submit, and your compliance with all applicable local, national, and international laws.
2. **Institutional Policies:** You are solely responsible for ensuring that your use of the Software and Community Content complies with the academic integrity policies, student handbooks, assessment guidelines, examination codes of conduct, and terms of service of your educational institution, instructors, and examination administrators.
3. **Prohibited Conduct:** You expressly agree that you will **NOT**:
   * Use the Software or Community Content to cheat, commit academic fraud, or misrepresent unassisted knowledge on proctored assessments where third-party aids are disallowed.
   * Impersonate any person or submit answers under unauthorized student identities.
   * Bypass, circumvent, or disable proctoring controls, browser lockdown systems, time limits, or access controls enforced by school administrators.
   * Upload personal information belonging to yourself or others (names, student IDs, emails, passwords, or private account screenshots), spam, malicious files, or content you do not have the right to share.
   * Interfere with, disrupt, overload, or harm the availability, servers, or networks of Moodle, AMAES, Cloudflare Workers/Pages, or any third-party services.
   * Distribute modified versions of the Software containing malicious code, tracking scripts, or data harvesters.

---

## 3. Data Flows, Privacy &amp; Anonymous Community Sharing

AMAES Toolkit is designed to minimize data collection and keep personal student records local to your browser:

* **No Personal Student Identifiers Stored:** Toolkit services do **not** ask for or store your real name, student ID number, email address, physical address, passwords, grades, or Moodle authentication cookies/tokens. Like any web service hosted on Cloudflare, standard network connection metadata is processed at the edge and used transiently in memory for abuse/rate limiting (and as an ephemeral daily-salted `SHA-256` hash purged every 15 minutes for portal pageview deduplication), without logging raw IP addresses permanently in D1.
* **Anonymous Verified &amp; Elimination Sharing (`POST /`):** By default, the browser extension synchronizes non-personal question-and-answer pairs and eliminated wrong choices from confirmed post-quiz review feedback and 100%-score attempts using an ephemeral random `contributionId` token strictly for deduplication and spam mitigation. You may opt out at any time in the toolkit settings under the **Library** tab (`Auto-Share Reviews`, preference `amaes_auto_community_share`) without losing core client-side highlighting and solver features.
* **Default-On Anonymous Usage Telemetry &amp; Unknown Question Format Uploads (Opt-Out):** By default, the extension sends anonymous usage pulses (`POST /telemetry`, `/telemetry/usage`—throttled to at most one `heartbeat` every 6 hours plus `quiz_completed` events containing only a random anonymous `anon_id`, client `version`, `event`, `session_quizzes_solved`, and `fast_mode_enabled`) and sanitized unknown-question format signatures (`POST /unknown-question`—stripping embedded base64 images, redacting `sesskey`/`attempt`/`token` parameters, and persisting only `signature`, `subject_code`, and `reported_at`). You may opt out at any time by setting `amaes_telemetry_opt_in = "false"` in toolkit storage or `localStorage`; when opted out, zero network requests are sent to `/telemetry` or `/unknown-question`, and unrecognized question format signatures remain in local storage (`amaes_unknown_question_types`) only.
* **Safety-Critical Anomaly &amp; User-Triggered Bug Reports:** If a verified database answer fails during a graded quiz (`VERIFIED_ANSWER_FAILED`), the extension dispatches an anonymous anomaly report (`POST /telemetry/anomaly`) to demote stale keys and protect other students. Bug reports (`POST /report-bug`) are sent **only** when you explicitly submit them via the **Report Bug** modal (`#amaes-bug-header-btn` or `#amaes-bug-btn`).
* **Contributor AI Key Sharing (`POST /keys/register`, `POST /ai`):** When configuring a personal AI key in the AI Setup modal, contributor sharing is checked by default unless you uncheck it. Shared keys are encrypted at rest with `AES-GCM` in Cloudflare D1, enter the shared fallback pool only after **30 minutes of owner inactivity**, and are used strictly via server-side proxy (`POST /ai`) without exposing raw keys or `owner_hash` to borrowers. Owner activity (`POST /keys/activity`) immediately pauses sharing, and revoking or deleting your key (`POST /keys/revoke`, `POST /keys/delete`) disables or removes the relay copy immediately.
* **Encrypted Setup Transfer (`POST /transfer/create`, `POST /transfer/consume`):** Optional device-to-device setup transfers encrypt your selected settings, accounts, and keys client-side with `AES-GCM` before upload, keyed by a `SHA-256` lookup hash. The relay stores only ciphertext and IV and applies rate limiting using a `SHA-256` hash of your anonymous `X-AMAES-Installation` identifier.
* **Course Reviewability &amp; Study-Guide Refresh Hashes:** Reporting a review-restricted course (`POST /course-reviewability/report`) or requesting a study-guide snapshot refresh (`POST /study-guides/refresh`) stores a `SHA-256` hash of your anonymous `X-AMAES-Installation` token alongside the course code solely for deduplication and 90-day / 30-day rate limits.
* **Aggregate Web Portal Pageview Counter (`POST /v1/portal-views`):** On the production web portal (`study-tool-amaes.pages.dev`), a lightweight deferred beacon records cookieless, zero-PII aggregate page and subject-code view counts without setting tracking cookies or persistent user identifiers; automated user-agents are excluded, 15-minute deduplication uses an ephemeral daily-salted hash purged automatically, and only monthly aggregate totals are published in `portal/data/portal-stats.json` and live portal charts.
* **Guest Forum, Course Discussions, Upvotes &amp; Requests (`POST /v1/guest/verify`, `/v1/guest/reroll`, `/v1/comments`, `/v1/requests`, `/v1/community/flag`):** Browsing the Forum (`GENERAL`, `TOOLKIT`, `SHS`), course discussions, and requests requires no account, cookies, or local storage. When a visitor chooses to post, reply, request a course, upvote, or report content, Cloudflare Turnstile verifies human activity and issues a 24-hour signed guest session tied to an auto-generated guest handle and a random client token hashed server-side with `SHA-256`. Before their first post, guests may reroll their handle freely; once a guest posts their first comment, request, or contribution, that handle locks for their browser token so threads remain consistent. Saving the guest session in `localStorage` is optional and may be removed anytime by clearing browser site data. Plain-text posts with external spam links or disallowed references are rejected, and items reported by 3 or more distinct guests are automatically hidden pending review.
* **Manual Answer Contributions (`POST /v1/submissions`):** Visitors may voluntarily submit study materials through the **Contribute** tab (`/community#contribute`), including saved Moodle quiz review `.html`/`.htm` files (parsed locally in the browser to strip page headers, names, emails, and student IDs before upload), `.docx`/`.txt`/`.csv`/`.json`/`.md` text, auto-compressed WebP screenshots, or PDF files (up to 1.5 MB per file, max 5 files). You are solely responsible for verifying that any screenshots, PDFs, or pasted text do **not** contain personal information before uploading. All manual submissions sit in a private pending review queue with **no promise or guarantee** that submitted material will be reviewed, merged, or published. Binary attachments are purged automatically from D1 once marked `merged` or `rejected`, and any unreviewed binary attachments are deleted automatically within 30 days.
* **Account Switcher Local Storage Caveat:** Optional credentials saved in the **Account Switcher** are stored unencrypted in local browser extension storage (`browser.storage.local` via the extension storage shim) and are used only to populate and submit the target Moodle site's login form. They are never transmitted to toolkit servers unless you explicitly include them in an Encrypted Setup Transfer. Anyone with access to your browser profile or device storage may be able to view locally saved credentials.

---

## 4. Disclaimer of Warranties

THE SOFTWARE AND ALL COMMUNITY CONTENT ARE PROVIDED ON AN **"AS IS"** AND **"AS AVAILABLE"** BASIS, WITHOUT WARRANTIES, GUARANTEES, OR CONDITIONS OF ANY KIND, WHETHER EXPRESS, IMPLIED, STATUTORY, OR OTHERWISE.

To the maximum extent permitted by applicable law, the developer, authors, maintainers, contributors, and copyright holders expressly disclaim all warranties, including but not limited to:
* Implied warranties of merchantability, fitness for a particular purpose, and non-infringement.
* Any warranty that the Software or Community Content will meet your requirements, be compatible with future Moodle or browser updates, operate without interruption, or be completely bug-free or secure.
* Any warranty regarding the accuracy, correctness, completeness, timeliness, or reliability of any answers, hints, confidence scores, Senior High School (SHS) catalog previews, unverified study-guide archives, Forum posts, or community submissions provided by or through the Software.

---

## 5. Limitation of Liability

TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL THE DEVELOPER, AUTHORS, MAINTAINERS, CONTRIBUTORS, OR COPYRIGHT HOLDERS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, CONSEQUENTIAL, OR PUNITIVE DAMAGES, INCLUDING BUT NOT LIMITED TO:

* Academic penalties, failing grades, reprimands, disciplinary actions, suspensions, or expulsions imposed by your educational institution.
* Disruption of coursework, loss of academic credit, or loss of access to institutional portals.
* Account suspensions, credential lockouts, or administrative sanctions on Moodle or school portals.
* Loss of data, accidental disclosure of personal information included in user-uploaded files or posts, device malfunction, browser crashes, or service interruptions.
* Any other loss, harm, or legal claim arising out of or in connection with the download, installation, access, submission, use, misuse, or inability to use the Software or Community Content, even if advised of the possibility of such damages.

---

## 6. Indemnification

You agree to defend, indemnify, and hold harmless the developer, authors, maintainers, and contributors of the Software from and against any claims, liabilities, damages, judgments, awards, losses, costs, expenses, or fees (including reasonable legal fees) resulting from or arising out of:
* Your violation of these Terms;
* Any files, text, comments, or requests you submit to the Software or Community Content;
* Your violation of any academic integrity rules, institutional regulations, or student honor codes;
* Your violation of any applicable laws, rules, or third-party rights.

---

## 7. Moderation, Content Removal &amp; Takedown Requests

* **Discretionary Moderation:** Maintainers reserve the right to review, hide, edit, decline, delete, or purge any Forum post, course comment, course request, manual contribution, or archive entry at any time without prior notice, including for spam, personal information exposure, inaccuracy, or third-party rights concerns.
* **No Obligation to Publish:** Submitting an answer, file, or course request does not create any obligation to merge, host, or publish that material.
* **Removal / Takedown Requests:** If you believe any Community Content or archived item contains personal information or infringes your rights, please open an issue at [Study-Tool/amaes/issues](https://github.com/Study-Tool/amaes/issues) or [Study-Tool/database/issues](https://github.com/Study-Tool/database/issues) identifying the exact URL or item so it can be reviewed and removed promptly.

---

## 8. Modifications and Updates

The authors reserve the right to revise or modify these Terms at any time by updating this file in the repository. Continued access or use of the Software or Community Content following any changes constitutes your binding acceptance of the updated Terms.

---

## 9. Governing License

The source code of the Software is released under the [PolyForm Noncommercial License 1.0.0](../LICENSE). Community Content is user-contributed educational reference data and is not claimed as proprietary institutional coursework. In the event of any conflict between the PolyForm Noncommercial License 1.0.0 terms and these Terms of Use regarding source code distribution or permitted noncommercial use, the PolyForm Noncommercial License 1.0.0 governs license rights, while these Terms govern user conduct, submissions, and conditions of use.
