#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STRICT_PATTERN='(/home/ryme|ractopen|GITHUB_BOT_TOKEN|slmails\.com|github\.contend244)'
LEGACY_PATTERN='(Acads-Tools|acads-tools|amaestoolkit\.pages\.dev)'

ALL_CANDIDATES=(
  "$ROOT_DIR/extension/entrypoints"
  "$ROOT_DIR/extension/utils"
  "$ROOT_DIR/extension/wxt.config.ts"
  "$ROOT_DIR/extension/scripts/build-portal.mjs"
  "$ROOT_DIR/extension/scripts/generate-course-pages.mjs"
  "$ROOT_DIR/.github/workflows/deploy-portal.yml"
  "$ROOT_DIR/portal/index.html"
  "$ROOT_DIR/portal/install.html"
  "$ROOT_DIR/portal/dashboard.html"
  "$ROOT_DIR/portal/site.js"
  "$ROOT_DIR/portal/site.css"
  "$ROOT_DIR/portal/courses.js"
  "$ROOT_DIR/portal/dashboard.js"
  "$ROOT_DIR/portal/_headers"
  "$ROOT_DIR/portal/_redirects"
  "$ROOT_DIR/portal/updates.json"
  "$ROOT_DIR/database/scripts/generate_manifest.py"
  "$ROOT_DIR/database/relay/worker.js"
  "$ROOT_DIR/database/relay/wrangler.toml"
  "$ROOT_DIR/database/.github/workflows/daily-sync.yml"
  "$ROOT_DIR/HANDOFF.md"
)

# portal/index.html and portal/dashboard.html intentionally mention legacy URLs in their deprecation notice.
LEGACY_CANDIDATES=(
  "$ROOT_DIR/extension/entrypoints"
  "$ROOT_DIR/extension/utils"
  "$ROOT_DIR/extension/wxt.config.ts"
  "$ROOT_DIR/extension/scripts/build-portal.mjs"
  "$ROOT_DIR/extension/scripts/generate-course-pages.mjs"
  "$ROOT_DIR/.github/workflows/deploy-portal.yml"
  "$ROOT_DIR/portal/site.js"
  "$ROOT_DIR/portal/site.css"
  "$ROOT_DIR/portal/courses.js"
  "$ROOT_DIR/portal/dashboard.js"
  "$ROOT_DIR/portal/_headers"
  "$ROOT_DIR/portal/updates.json"
  "$ROOT_DIR/database/scripts/generate_manifest.py"
  "$ROOT_DIR/database/relay/worker.js"
  "$ROOT_DIR/database/relay/wrangler.toml"
  "$ROOT_DIR/database/.github/workflows/daily-sync.yml"
  "$ROOT_DIR/HANDOFF.md"
)

# Also scan fingerprinted CSS/JS bundles emitted into portal/assets/
shopt -s nullglob
for bundle in \
  "$ROOT_DIR"/portal/assets/site.*.css \
  "$ROOT_DIR"/portal/assets/site.*.js \
  "$ROOT_DIR"/portal/assets/courses.*.js \
  "$ROOT_DIR"/portal/assets/dashboard.*.js; do
  ALL_CANDIDATES+=("$bundle")
  LEGACY_CANDIDATES+=("$bundle")
done
shopt -u nullglob

STRICT_TARGETS=()
for path in "${ALL_CANDIDATES[@]}"; do
  if [ -e "$path" ]; then
    STRICT_TARGETS+=("$path")
  fi
done

LEGACY_TARGETS=()
for path in "${LEGACY_CANDIDATES[@]}"; do
  if [ -e "$path" ]; then
    LEGACY_TARGETS+=("$path")
  fi
done

echo "Scanning ${#STRICT_TARGETS[@]} path(s) for personal identifiers and secrets..."
if [ "${#STRICT_TARGETS[@]}" -gt 0 ] && rg -n "$STRICT_PATTERN" "${STRICT_TARGETS[@]}"; then
  echo "ERROR: Forbidden personal identifier or secret reference found."
  exit 1
fi

echo "Scanning ${#LEGACY_TARGETS[@]} code/config path(s) for legacy brand references..."
if [ "${#LEGACY_TARGETS[@]}" -gt 0 ] && rg -n "$LEGACY_PATTERN" "${LEGACY_TARGETS[@]}"; then
  echo "ERROR: Forbidden legacy org or domain reference found outside portal deprecation notice."
  exit 1
fi

echo "Identity & OPSEC check PASSED."
