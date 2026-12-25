# Contributing to AMAES Toolkit

Contributions to the extension, static web portal, documentation, and verification tooling are welcome. Please follow the identity, OPSEC, and testing standards below before opening a pull request.

---

## 1. Contributor Identity & OPSEC Rules

Outside contributors should keep their **own** Git author and committer identity so commits are accurately attributed. Git commit metadata (`user.name` and `user.email`) is separate from the GitHub account used to authenticate a push.

- **Outside Contributors:** Use your own Git author and committer identity. Do **not** impersonate the project maintainer (`RealGoodStudent`). If you want to keep your personal email address private in commit metadata, you may optionally configure your GitHub-provided noreply email (for example, `<id>+<username>@users.noreply.github.com`), though this is optional.
- **Maintainers & Automated CI:** Maintainers may continue using `RealGoodStudent <357379015+RealGoodStudent@users.noreply.github.com>`, and automated daily snapshots in `Study-Tool/database`'s `daily-sync.yml` use `github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>`.
- **Content Privacy & Quality Rules (Mandatory for Everyone):** Never commit personal local filesystem paths, secrets/private keys, generic emojis, or banned third-party study-guide naming/URLs. Read [GEMINI.md](GEMINI.md) and [SECURITY.md](SECURITY.md) before opening a pull request.

---

## 2. Development Setup & Build Workflow

Prerequisites: **Node.js 20+** (22 recommended) and **npm**.

```bash
cd extension
npm ci
npm run build:toolkit   # Compiles extension/toolkit-src/ -> extension/utils/toolkit-bundle.js
npm run typecheck       # Runs tsc --noEmit
npm test                # Runs Vitest suite
npm run build           # Builds Chromium MV3 output
npm run build:firefox   # Builds Firefox MV3 output
```

> **Important:** `extension/utils/toolkit-bundle.js` is generated from `extension/toolkit-src/` by `extension/scripts/build-toolkit-bundle.mjs`. Always edit modules under `extension/toolkit-src/` and run `npm run build:toolkit` rather than hand-editing the compiled bundle.

---

## 3. Portal & Documentation Verification

When updating `portal/`, `extension/scripts/build-portal.mjs`, `extension/scripts/generate-course-pages.mjs`, or any Markdown documentation:

```bash
# Rebuild portal (set DATABASE_DATA_DIR if database/ is outside ./database/data)
node extension/scripts/build-portal.mjs
node extension/scripts/build-portal.mjs --verify-only

# Verify OPSEC patterns and documentation links/anchors/emojis
bash extension/scripts/check-identity.sh
node extension/scripts/check-docs.mjs
```

---

## 4. Pull Request Checklist

- [ ] `cd extension && npm run build:toolkit && npm run typecheck && npm test` passes.
- [ ] `node extension/scripts/build-portal.mjs --verify-only` passes.
- [ ] `bash extension/scripts/check-identity.sh` and `node extension/scripts/check-docs.mjs` pass.
- [ ] Zero generic emojis in code, UI strings, logs, or documentation.
- [ ] Commits use your own Git author/committer identity (or the maintainer identity if you are a repository maintainer) and contain no private local paths or secrets.
