# Security Policy

## Scope & Safeguards

These rules apply to every file, commit, issue, pull request, release package, workflow, portal asset, and relay endpoint in `Study-Tool/amaes` and connected services.

### Never Commit Sensitive Material

Do **not** commit or upload:
- API keys, access tokens, secrets, passwords, cookies, or Moodle session tokens (`sesskey`, `MoodleSession`).
- Student names, student ID numbers, personal email addresses, grades, or identifiable screenshots.
- Local system paths, personal usernames, or `.env` configuration files.

Run the local OPSEC checks before committing:

```bash
bash extension/scripts/check-identity.sh
node extension/scripts/check-docs.mjs
```

### Reporting Security Issues or Accidental Disclosures

1. **Do not post live secrets, credentials, or personal data in a public GitHub issue or pull request.**
2. If an exposure occurs:
   - Stop sharing or serving the affected artifact immediately.
   - Revoke or rotate exposed secrets (`EXPORT_SECRET`, `ADMIN_KEY`, `GEMINI_KEY_ENCRYPTION_SECRET`, `TYPESAFE_API_KEY`, `PORTAL_DISPATCH_TOKEN`, `CLOUDFLARE_API_TOKEN`) and affected API keys.
   - Report the issue via GitHub's private security advisory mechanism (or contact `RealGoodStudent` referencing `357379015+RealGoodStudent@users.noreply.github.com` without attaching live secret values).

### Data Minimization Summary

- **Default-On Anonymous Telemetry (Opt-Out):** Anonymous usage pulses (`POST /telemetry`, 6-hour `heartbeat` and `quiz_completed`) and sanitized unknown-question format signature uploads (`POST /unknown-question`) are enabled by default and can be disabled anytime by setting `amaes_telemetry_opt_in = "false"` (which keeps unrecognized question signatures local-only in `localStorage['amaes_unknown_question_types']`). No student PII, grades, or Moodle session tokens are collected.
- **Contributor Key Encryption:** Optional shared AI keys (`POST /keys/register`) are encrypted at rest with `AES-GCM` in Cloudflare D1, activated only after 30 minutes of owner inactivity, proxied server-side only, and immediately paused or deleted on owner activity or opt-out.
- **Encrypted Setup Transfer:** Optional device transfers (`POST /transfer/create`, `/transfer/consume`) encrypt payloads client-side with `AES-GCM` and index them via `SHA-256` lookup hashes.
- **Full Terms & Data Flows:** See [extension/docs/TERMS.md](extension/docs/TERMS.md).
