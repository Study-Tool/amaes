# Repository Identity & Privacy Rules

## Contributor & Maintainer Identity
- **Maintainer & Automated-Agent Commits**: When staging, committing, or pushing maintainer changes in this repository (`Study-Tool/amaes`), `Study-Tool/database`, or any connected repo:
  - **Git Author & Committer**: Must ALWAYS be strictly:
    - **Name:** `RealGoodStudent`
    - **Email:** `357379015+RealGoodStudent@users.noreply.github.com`
  - Commits MUST be made using `--author="RealGoodStudent <357379015+RealGoodStudent@users.noreply.github.com>"` and verified with `git config user.name "RealGoodStudent"` and `git config user.email "357379015+RealGoodStudent@users.noreply.github.com"`.
  - Always verify `git log -1` to confirm author is `RealGoodStudent` before pushing maintainer commits to remote.
- **External Community Contributors**:
  - Outside contributors keep their own Git author and committer identity (and must NOT be required to impersonate `RealGoodStudent`). Git commit metadata is separate from GitHub push authentication; contributors may optionally use a GitHub noreply email for privacy.
- **Automated CI Snapshot Exception**:
  - Automated daily database snapshot commits executed by `database/.github/workflows/daily-sync.yml` use `github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>` (as permitted in `database/.github/workflows/privacy-check.yml`).
- **Content Privacy & OPSEC (Mandatory for All Commits)**:
  - NEVER commit personal local file paths, credentials, secrets, or private keys. Always keep `.githooks/privacy-check` and `extension/scripts/check-identity.sh` active.

# Visual Style & Professionalism Rules

## Zero Generic Emojis Policy
- **Never use generic emojis** (such as checkmarks, crosses, warning signs, rockets, gears, arrows, locks, or decorative symbols) in user-facing UI, labels, buttons, notifications, toasts, logs, commit messages, or assistant responses.
- Generic emojis look unprofessional and render inconsistently across platforms.
- Always use clean, semantic text, standard punctuation, or professional SVG icons/badges instead.

# Source Neutrality Policy

- **No Public Third-Party Study-Guide Naming or Extraction Terms**: Public web pages, SEO metadata, portal JSON/manifests, user-facing extension UI strings (toasts, logs, badges, tooltips, modals), documentation, changelogs, and workflows MUST NOT expose external third-party study-guide brand names, third-party source URLs, source-URL metadata fields, or crawler/extraction terminology while keeping internal sync/fetchers and legacy local cache keys working silently.
- **Canonical Specification**: Follow [docs/SOURCE_NEUTRALITY_RULES.md](docs/SOURCE_NEUTRALITY_RULES.md) (and `database/docs/SOURCE_NEUTRALITY_RULES.md` inside `database/`).
- **Pre-Commit Enforcement**: Always run `node extension/scripts/check-source-neutrality.mjs` and `bash extension/scripts/check-identity.sh` before committing.


