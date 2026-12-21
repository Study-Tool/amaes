# Terms of Use and Disclaimer

**Last Updated:** December 2026

Please read these Terms of Use and Disclaimer ("Terms") carefully before downloading, installing, enabling, or using the **AMAES Toolkit** browser extension, installer website, associated scripts, or documentation (collectively, the "Software").

By installing, enabling, running, or accessing the Software, or by clicking "I Agree", you acknowledge that you have read, understood, and agreed to be legally bound by these Terms. If you do not agree to these Terms in full, you must not install or use the Software and must immediately remove it from your device.

---

<a id="important-use-disclaimer"></a>

## 1. Independence and Unofficial Status

AMAES Toolkit is an independent, unofficial, community-driven study assistant and browser extension.

* The Software is **not affiliated with, endorsed by, sponsored by, authorized by, or operated by** the AMA Education System (AMAES), ACLC College, AMA University, Moodle Pty Ltd, or any browser vendor or educational institution.
* Any product names, trademarks, service marks, logos, or institutional identifiers referenced in the Software or repository are the property of their respective owners. Their inclusion is solely for factual compatibility and identification purposes and does not imply endorsement or partnership.

---

## 2. Permitted Use and Academic Integrity

The Software is developed and released strictly for lawful study assistance, self-directed learning, lecture resource organization, and assistive interface convenience.

1. **User Responsibility:** You are solely and exclusively responsible for your conduct, your user accounts, your submitted coursework, your examination responses, and your compliance with all applicable local, national, and international laws.
2. **Institutional Policies:** You are solely responsible for ensuring that your use of this Software complies with the academic integrity policies, student handbooks, assessment guidelines, examination codes of conduct, and terms of service of your educational institution, instructors, and examination administrators.
3. **Prohibited Conduct:** You expressly agree that you will **NOT**:
   * Use the Software to cheat, commit academic fraud, or misrepresent unassisted knowledge on proctored assessments where third-party aids are disallowed.
   * Impersonate any person or submit answers under unauthorized student identities.
   * Bypass, circumvent, or disable proctoring controls, browser lockdown systems, time limits, or access controls enforced by school administrators.
   * Interfere with, disrupt, overload, or harm the availability, servers, or networks of Moodle, AMAES, or any third-party services.
   * Distribute modified versions of the Software containing malicious code, tracking scripts, or data harvesters.

---

## 3. Data Flows, Privacy &amp; Anonymous Community Sharing

AMAES Toolkit is built to minimize data collection and keep personal student records local to your browser:

* **No Personal Student Identifiers:** The Software does **not** collect or transmit your name, student ID number, email address, physical location, grades, or Moodle authentication cookies/tokens to toolkit services.
* **Anonymous Verified &amp; Elimination Sharing (`POST /`):** By default, the Software synchronizes non-personal question-and-answer pairs and eliminated wrong choices extracted from confirmed post-quiz review feedback and 100%-score attempts. Submissions use an ephemeral, random client-side `contributionId` token strictly for deduplication and spam mitigation. You may opt out at any time in the toolkit settings under the **Library** tab (`Auto-Share Reviews`, preference `amaes_auto_community_share`) without losing core client-side highlighting and solver features.
* **Default-On Anonymous Usage Telemetry &amp; Unknown Question Format Uploads (Opt-Out):** By default, the Software sends anonymous usage pulses (`POST /telemetry`, `/telemetry/usage`—throttled to at most one `heartbeat` every 6 hours plus `quiz_completed` events containing only a random anonymous `anon_id`, client `version`, `event`, `session_quizzes_solved`, and `fast_mode_enabled`) and sanitized unknown-question format signatures (`POST /unknown-question`—stripping embedded base64 images, redacting `sesskey`/`attempt`/`token` parameters, and persisting only `signature`, `subject_code`, and `reported_at`). Student names, student ID numbers, email addresses, physical locations, IP addresses, passwords, grades, and Moodle session cookies/tokens are never collected. You may opt out at any time by setting `amaes_telemetry_opt_in = "false"` in toolkit storage or `localStorage`; when opted out, zero network requests are sent to `/telemetry` or `/unknown-question`, and unrecognized question format signatures are logged locally in `localStorage` (`amaes_unknown_question_types`) only.
* **Safety-Critical Anomaly &amp; User-Triggered Bug Reports:** If a verified database answer fails during a graded quiz (`VERIFIED_ANSWER_FAILED`), the Software dispatches an anonymous anomaly report (`POST /telemetry/anomaly`) to demote stale keys and protect other students. Bug reports (`POST /report-bug`) are sent **only** when you explicitly submit them via the **Report Bug** modal (`#amaes-bug-header-btn` or `#amaes-bug-btn`).
* **Contributor AI Key Sharing (`POST /keys/register`, `POST /ai`):** When configuring a personal AI key in the AI Setup modal, contributor sharing is checked by default unless you uncheck it. Shared keys are encrypted at rest with `AES-GCM` in Cloudflare D1, enter the shared fallback pool only after **30 minutes of owner inactivity**, and are used strictly via server-side proxy (`POST /ai`) without exposing raw keys or `owner_hash` to borrowers. Owner activity (`POST /keys/activity`) immediately pauses sharing, and revoking or deleting your key (`POST /keys/revoke`, `POST /keys/delete`) disables or removes the relay copy immediately.
* **Encrypted Setup Transfer (`POST /transfer/create`, `POST /transfer/consume`):** Optional device-to-device setup transfers encrypt your selected settings, accounts, and keys client-side with `AES-GCM` before upload, keyed by a `SHA-256` lookup hash. The relay stores only ciphertext and IV and applies rate limiting using a `SHA-256` hash of your anonymous `X-AMAES-Installation` identifier.
* **Course Reviewability &amp; Study-Guide Refresh Hashes:** Reporting a review-restricted course (`POST /course-reviewability/report`) or requesting a study-guide snapshot refresh (`POST /study-guides/refresh`) stores a `SHA-256` hash of your anonymous `X-AMAES-Installation` token alongside the course code solely for deduplication and 90-day / 30-day rate limits.
* **Aggregate Web Portal Pageview Counter (`POST /v1/portal-views`):** On the production web portal (`study-tool-amaes.pages.dev`), a lightweight deferred beacon records cookieless, zero-PII aggregate page and subject-code view counts without setting tracking cookies or persistent user identifiers; automated user-agents are excluded, 15-minute deduplication uses an ephemeral daily-salted hash purged automatically, and only monthly aggregate totals are published in `portal/data/portal-stats.json` and the live portal metrics chart.
* **Guest Course Discussions, Upvotes & Course Requests (`POST /v1/guest/verify`, `/v1/comments`, `/v1/requests`, `/v1/community/flag`):** Browsing comments and requests is anonymous and requires no cookies or local storage. When a visitor chooses to post a comment, reply, request a course, upvote, or report content, Cloudflare Turnstile verifies human activity and issues a 24-hour signed guest session tied to an auto-generated guest handle and a random client token hashed server-side with `SHA-256`. Saving the guest handle in `localStorage` is optional and can be cleared at any time with **Reset ID**; plain-text posts with external spam links or disallowed references are rejected, and items reported by 3 or more distinct guests are automatically hidden pending review.
* **Account Switcher Local Storage Caveat:** Optional credentials saved in the **Account Switcher** are stored unencrypted in local browser extension storage (`browser.storage.local` via the extension storage shim) and are used only to populate and submit the target Moodle site's login form. They are never transmitted to toolkit servers unless you explicitly include them in an Encrypted Setup Transfer. Anyone with access to your browser profile or device storage may be able to view locally saved credentials.

---

## 4. Disclaimer of Warranties

THE SOFTWARE IS PROVIDED ON AN **"AS IS"** AND **"AS AVAILABLE"** BASIS, WITHOUT WARRANTIES, GUARANTEES, OR CONDITIONS OF ANY KIND, WHETHER EXPRESS, IMPLIED, STATUTORY, OR OTHERWISE.

To the maximum extent permitted by applicable law, the developer, authors, maintainers, contributors, and copyright holders expressly disclaim all warranties, including but not limited to:
* Implied warranties of merchantability, fitness for a particular purpose, and non-infringement.
* Any warranty that the Software will meet your requirements, be compatible with future Moodle or browser updates, operate without interruption, or be completely bug-free or secure.
* Any warranty regarding the accuracy, correctness, completeness, or reliability of any answers, hints, confidence scores, unverified study-guide archives, or community submissions provided by or through the Software.

---

## 5. Limitation of Liability

TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL THE DEVELOPER, AUTHORS, MAINTAINERS, CONTRIBUTORS, OR COPYRIGHT HOLDERS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, CONSEQUENTIAL, OR PUNITIVE DAMAGES, INCLUDING BUT NOT LIMITED TO:

* Academic penalties, failing grades, reprimands, disciplinary actions, suspensions, or expulsions imposed by your educational institution.
* Disruption of coursework, loss of academic credit, or loss of access to institutional portals.
* Account suspensions, credential lockouts, or administrative sanctions on Moodle or school portals.
* Loss of data, device malfunction, browser crashes, or service interruptions.
* Any other loss, harm, or legal claim arising out of or in connection with the download, installation, use, misuse, or inability to use the Software, even if advised of the possibility of such damages.

---

## 6. Indemnification

You agree to defend, indemnify, and hold harmless the developer, authors, maintainers, and contributors of the Software from and against any claims, liabilities, damages, judgments, awards, losses, costs, expenses, or fees (including reasonable legal fees) resulting from or arising out of:
* Your violation of these Terms;
* Your violation of any academic integrity rules, institutional regulations, or student honor codes;
* Your violation of any applicable laws, rules, or third-party rights.

---

## 7. Modifications and Updates

The authors reserve the right to revise or modify these Terms at any time by updating this file in the Software repository. Continued access or use of the Software following any changes constitutes your binding acceptance of the updated Terms.

---

## 8. Governing License

The source code of the Software is released under the [PolyForm Noncommercial License 1.0.0](../LICENSE). In the event of any conflict between the PolyForm Noncommercial License 1.0.0 terms and these Terms of Use regarding code distribution or permitted noncommercial use, the PolyForm Noncommercial License 1.0.0 governs license rights, while these Terms govern user conduct and conditions of use.
