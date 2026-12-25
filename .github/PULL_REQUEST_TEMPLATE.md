## Summary

Describe the change and why it is needed.

## Scope & Checklist

- [ ] Changes adhere to PolyForm Noncommercial 1.0.0 and repository content-privacy rules (no private local paths or secrets; outside contributors keep their own Git identity).
- [ ] Zero generic emojis in UI, code, logs, or documentation.
- [ ] Local OPSEC and documentation parity checks pass (`bash extension/scripts/check-identity.sh` and `node extension/scripts/check-docs.mjs`).
- [ ] Extension tests and typecheck pass (`cd extension && npx vitest run && npx tsc --noEmit`).
- [ ] Portal parity verification passes if portal or course scripts changed (`node extension/scripts/build-portal.mjs --verify-only`).
