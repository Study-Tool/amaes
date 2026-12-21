#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STRICT_PATTERN='((^|[^[:alnum:]_])ryme([^[:alnum:]_]|$)|197402134|file:///|BEGIN (RSA|OPENSSH|EC|PGP) PRIVATE KEY|/home/ryme|ractopen|GITHUB_BOT_TOKEN|slmails\.com|github\.contend244)'
LEGACY_PATTERN='(Acads-Tools|acads-tools|amaestoolkit\.pages\.dev)'

ALL_CANDIDATES=(
  "$ROOT_DIR/extension/entrypoints"
  "$ROOT_DIR/extension/utils"
  "$ROOT_DIR/extension/toolkit-src"
  "$ROOT_DIR/extension/README.md"
  "$ROOT_DIR/extension/docs"
  "$ROOT_DIR/extension/tests"
  "$ROOT_DIR/extension/scripts"
  "$ROOT_DIR/extension/wxt.config.ts"
  "$ROOT_DIR/database/scripts"
  "$ROOT_DIR/database/tests"
  "$ROOT_DIR/database/docs"
  "$ROOT_DIR/database/.github"
  "$ROOT_DIR/database/relay/worker.js"
  "$ROOT_DIR/database/relay/wrangler.toml"
  "$ROOT_DIR/database/relay/README.md"
  "$ROOT_DIR/database/relay/test_triage_and_hardening.mjs"
  "$ROOT_DIR/database/relay/test_portal_views.mjs"
  "$ROOT_DIR/.github"
  "$ROOT_DIR/docs"
  "$ROOT_DIR/README.md"
  "$ROOT_DIR/SECURITY.md"
  "$ROOT_DIR/CONTRIBUTING.md"
  "$ROOT_DIR/CHANGELOG.md"
  "$ROOT_DIR/HANDOFF.md"
  "$ROOT_DIR/portal/partials/footer.html"
  "$ROOT_DIR/portal/programs"
  "$ROOT_DIR/portal/data/course-aliases.json"
  "$ROOT_DIR/portal/data/programs.json"
  "$ROOT_DIR/portal/data/portal-stats.json"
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
  "$ROOT_DIR/legacy/amaes-discontinued.user.js"
)

# Exempt R4-frozen extension/toolkit-src/, build-toolkit-bundle.mjs, toolkit-bundle.test.ts,
# portal deprecation notices (index.html/dashboard.html), check-identity.sh/check-docs.mjs,
# and unowned mock fixtures (test_anomaly_report.mjs, test_review_elimination.mjs) from LEGACY_PATTERN,
# while enforcing zero legacy matches on built extension/utils/toolkit-bundle.js and active code/configs.
LEGACY_CANDIDATES=(
  "$ROOT_DIR/extension/entrypoints"
  "$ROOT_DIR/extension/utils"
  "$ROOT_DIR/extension/wxt.config.ts"
  "$ROOT_DIR/extension/scripts/build-portal.mjs"
  "$ROOT_DIR/extension/scripts/generate-course-pages.mjs"
  "$ROOT_DIR/extension/scripts/sync-portal-stats.mjs"
  "$ROOT_DIR/.github"
  "$ROOT_DIR/portal/partials/footer.html"
  "$ROOT_DIR/portal/programs"
  "$ROOT_DIR/portal/data/course-aliases.json"
  "$ROOT_DIR/portal/data/programs.json"
  "$ROOT_DIR/portal/data/portal-stats.json"
  "$ROOT_DIR/portal/site.js"
  "$ROOT_DIR/portal/site.css"
  "$ROOT_DIR/portal/courses.js"
  "$ROOT_DIR/portal/dashboard.js"
  "$ROOT_DIR/portal/_headers"
  "$ROOT_DIR/portal/updates.json"
  "$ROOT_DIR/database/scripts"
  "$ROOT_DIR/database/docs"
  "$ROOT_DIR/database/.github"
  "$ROOT_DIR/database/relay/worker.js"
  "$ROOT_DIR/database/relay/wrangler.toml"
  "$ROOT_DIR/database/relay/README.md"
  "$ROOT_DIR/database/relay/test_triage_and_hardening.mjs"
  "$ROOT_DIR/database/relay/test_portal_views.mjs"
  "$ROOT_DIR/HANDOFF.md"
  "$ROOT_DIR/legacy/amaes-discontinued.user.js"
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

STRICT_EXCLUDES=(
  --glob '!**/check-identity.sh'
  --glob '!**/workflows/privacy-check.yml'
  --glob '!**/.githooks/privacy-check'
  --glob '!**/test_anomaly_report.mjs'
  --glob '!**/test_review_elimination.mjs'
)

echo "Scanning ${#STRICT_TARGETS[@]} path(s) for personal identifiers and secrets..."
if [ "${#STRICT_TARGETS[@]}" -gt 0 ] && rg -n "${STRICT_EXCLUDES[@]}" "$STRICT_PATTERN" "${STRICT_TARGETS[@]}"; then
  echo "ERROR: Forbidden personal identifier or secret reference found."
  exit 1
fi

echo "Scanning ${#LEGACY_TARGETS[@]} code/config path(s) for legacy brand references..."
if [ "${#LEGACY_TARGETS[@]}" -gt 0 ] && rg -n "$LEGACY_PATTERN" "${LEGACY_TARGETS[@]}"; then
  echo "ERROR: Forbidden legacy org or domain reference found outside exempt notices/fixtures."
  exit 1
fi

QR_SVG="$ROOT_DIR/portal/assets/amaes-toolkit-qr.svg"
if [ -f "$QR_SVG" ]; then
  echo "Verifying portal QR SVG payload..."
  if rg -n 'amaestoolkit\.pages\.dev' "$QR_SVG"; then
    echo "ERROR: portal/assets/amaes-toolkit-qr.svg contains legacy domain."
    exit 1
  fi
  node -e '
    const fs = require("node:fs");
    const svg = fs.readFileSync(process.argv[1], "utf8");
    const vbMatch = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    if (!vbMatch) throw new Error("QR SVG missing viewBox");
    const width = Number(vbMatch[1]);
    const grid = Array.from({ length: width }, () => Array(width).fill(0));
    const transMatch = svg.match(/transform="translate\((\d+),\s*(\d+)\)"/);
    const ox = transMatch ? Number(transMatch[1]) : 0;
    const oy = transMatch ? Number(transMatch[2]) : 0;
    for (const m of svg.matchAll(/<rect[^>]*x="(\d+)"[^>]*y="(\d+)"[^>]*width="(\d+)"[^>]*height="(\d+)"[^>]*fill="#000000"/g)) {
      const x = Number(m[1]) + ox, y = Number(m[2]) + oy, rw = Number(m[3]), rh = Number(m[4]);
      for (let dy = 0; dy < rh; dy++) for (let dx = 0; dx < rw; dx++) if (grid[y + dy] && x + dx < width) grid[y + dy][x + dx] = 1;
    }
    const pathMatch = svg.match(/<path[^>]*stroke="#000000"[^>]*d="([^"]+)"/);
    if (pathMatch) {
      let cx = 0, cy = 0;
      for (const cmd of pathMatch[1].matchAll(/([MmHh])([^MmHh]*)/g)) {
        const op = cmd[1], nums = (cmd[2].trim().match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
        if (op === "M") { cx = nums[0]; cy = nums[1]; }
        else if (op === "m") { cx += nums[0]; cy += nums[1]; }
        else if (op === "H") { const nx = nums[0], y = Math.floor(cy); for (let x = Math.min(cx, nx); x < Math.max(cx, nx); x++) grid[y][x] = 1; cx = nx; }
        else if (op === "h") { const len = nums[0], y = Math.floor(cy); for (let x = cx; x < cx + len; x++) grid[y][x] = 1; cx += len; }
      }
    }
    let minX = width, minY = width, maxX = -1, maxY = -1;
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) if (grid[y][x]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const size = maxX - minX + 1;
    const version = (size - 17) / 4;
    const mat = Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => grid[minY + r][minX + c]));
    let fmt = 0;
    for (const [r, c] of [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]]) fmt = (fmt << 1) | mat[r][c];
    const maskIdx = ((fmt ^ 0x5412) >> 10) & 7;
    const isFunc = Array.from({ length: size }, () => Array(size).fill(false));
    const markRect = (r0, c0, h, w) => {
      for (let r = Math.max(0, r0); r < Math.min(size, r0 + h); r++)
        for (let c = Math.max(0, c0); c < Math.min(size, c0 + w); c++) isFunc[r][c] = true;
    };
    markRect(0, 0, 9, 9); markRect(0, size - 8, 9, 8); markRect(size - 8, 0, 8, 9);
    for (let i = 0; i < size; i++) { isFunc[6][i] = true; isFunc[i][6] = true; }
    const align = { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34] }[version] || [];
    for (const r of align) for (const c of align) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      markRect(r - 2, c - 2, 5, 5);
    }
    const maskFn = (r, c) => [
      (r + c) % 2 === 0, r % 2 === 0, c % 3 === 0, (r + c) % 3 === 0,
      (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, ((r * c) % 2 + (r * c) % 3) === 0,
      (((r * c) % 2 + (r * c) % 3) % 2) === 0, (((r + c) % 2 + (r * c) % 3) % 2) === 0
    ][maskIdx];
    const bits = [];
    let dir = -1;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right--;
      for (let step = 0; step < size; step++) {
        const r = dir === -1 ? size - 1 - step : step;
        for (const c of [right, right - 1]) if (!isFunc[r][c]) bits.push(mat[r][c] ^ (maskFn(r, c) ? 1 : 0));
      }
      dir *= -1;
    }
    const read = (off, cnt) => { let v = 0; for (let i = 0; i < cnt; i++) v = (v << 1) | bits[off + i]; return v; };
    const mode = read(0, 4);
    if (mode !== 4) throw new Error("Unsupported QR mode " + mode);
    const lenBits = version <= 9 ? 8 : 16;
    const len = read(4, lenBits);
    let out = "", pos = 4 + lenBits;
    for (let i = 0; i < len; i++) { out += String.fromCharCode(read(pos, 8)); pos += 8; }
    if (out.includes("amaestoolkit.pages.dev") || out !== "https://study-tool-amaes.pages.dev/") {
      throw new Error(`Unexpected QR payload: ${out}`);
    }
  ' "$QR_SVG"
fi

if [ "${AMAES_SKIP_SOURCE_NEUTRALITY:-0}" != "1" ] && [ -f "$ROOT_DIR/extension/scripts/check-source-neutrality.mjs" ]; then
  echo "Running source neutrality check..."
  node "$ROOT_DIR/extension/scripts/check-source-neutrality.mjs"
fi

echo "Identity & OPSEC check PASSED."
