# AMAES Toolkit

**AMAES Toolkit** is an independent, source-available Manifest V3 browser extension, static web portal, and community-verified question archive for AMA Online Education (AMAOEd / AMAES) Moodle portals (`semestral.amaes.com` and `semestralexam.amaes.com`).

- **Official Web Portal & Installer:** [https://study-tool-amaes.pages.dev/](https://study-tool-amaes.pages.dev/)
- **Answer Lookup Dashboard:** [https://study-tool-amaes.pages.dev/dashboard](https://study-tool-amaes.pages.dev/dashboard)
- **Course Directory:** [https://study-tool-amaes.pages.dev/courses/](https://study-tool-amaes.pages.dev/courses/)
- **Extension Source & Docs:** [extension/README.md](extension/README.md)
- **Question Database:** [`Study-Tool/database`](https://github.com/Study-Tool/database)

---

## Repository Layout

| Path | Purpose |
| :--- | :--- |
| `extension/` | WXT Manifest V3 browser extension (`entrypoints/`, `utils/`, `toolkit-src/`, `scripts/`, `tests/`, `docs/`). See [extension/README.md](extension/README.md). |
| `portal/` | Static web installer, Answer Lookup Dashboard, generated crawlable course pages (`courses/`), and release download/update manifests (`updates.json`). |
| `docs/` | Operational runbooks and glossary/media documentation ([PORTAL_OPERATIONS.md](docs/PORTAL_OPERATIONS.md), [GLOSSARY_AND_MEDIA.md](docs/GLOSSARY_AND_MEDIA.md)). |
| `.github/workflows/` | CI (`ci.yml`), extension release packaging (`release.yml`), and Cloudflare Pages portal deployment (`deploy-portal.yml`). |
| `HANDOFF.md` | Maintainer operations, secrets inventory, and ownership transfer runbook ([HANDOFF.md](HANDOFF.md)). |
| `SECURITY.md` | Vulnerability reporting, OPSEC rules, and data-handling guarantees ([SECURITY.md](SECURITY.md)). |
| `CONTRIBUTING.md` | Contributor identity policy, local build/test checks, and PR guidelines ([CONTRIBUTING.md](CONTRIBUTING.md)). |
| `CHANGELOG.md` | Release history and architectural remediation milestones ([CHANGELOG.md](CHANGELOG.md)). |

> **Note:** In combined local workspaces, `database/` may be checked out alongside `extension/` and `portal/`, while on GitHub it is hosted separately as [`Study-Tool/database`](https://github.com/Study-Tool/database) and excluded by root `.gitignore`.

---

## Current Dataset Scale

- **54** archived courses
- **11,430** verified answers
- **12,950** total answer-bearing entries (**1,520** unverified study-guide entries)
- **13,308** raw question records across course JSON files

---

## Quick Verification Commands

```bash
# Build toolkit bundle, run TypeScript check, and run Vitest suite
node extension/scripts/build-toolkit-bundle.mjs
cd extension && npx tsc --noEmit && npx vitest run && cd ..

# Verify portal counts, fingerprinted assets, legal links, and QR payload
node extension/scripts/build-portal.mjs --verify-only

# Run OPSEC identity and documentation parity checks
bash extension/scripts/check-identity.sh
node extension/scripts/check-docs.mjs
```

---

## License & Terms

- **Source License:** [PolyForm Noncommercial License 1.0.0](LICENSE) (also mirrored at [extension/LICENSE](extension/LICENSE)).
- **Terms of Use & Privacy Disclosures:** [extension/docs/TERMS.md](extension/docs/TERMS.md).
