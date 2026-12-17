#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DATABASE_DIR = path.join(ROOT_DIR, 'database');
const HAS_DATABASE_DIR = fs.existsSync(DATABASE_DIR);

const GENERIC_EMOJI_RE = /[\u{2600}-\u{27BF}\u{1F300}-\u{1FAFF}]/gu;
const FORBIDDEN_SECRET_TOKEN = 'GITHUB_' + 'BOT_TOKEN';

function collectActiveMarkdownFiles() {
  const candidates = [
    path.join(ROOT_DIR, 'README.md'),
    path.join(ROOT_DIR, 'SECURITY.md'),
    path.join(ROOT_DIR, 'CONTRIBUTING.md'),
    path.join(ROOT_DIR, 'CHANGELOG.md'),
    path.join(ROOT_DIR, 'GEMINI.md'),
    path.join(ROOT_DIR, 'HANDOFF.md'),
    path.join(ROOT_DIR, 'extension', 'README.md'),
  ];

  const listDirMd = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        candidates.push(path.join(dir, entry.name));
      }
    }
  };

  listDirMd(path.join(ROOT_DIR, 'docs'));
  listDirMd(path.join(ROOT_DIR, 'extension', 'docs'));

  if (HAS_DATABASE_DIR) {
    candidates.push(
      path.join(DATABASE_DIR, 'README.md'),
      path.join(DATABASE_DIR, 'SECURITY.md'),
      path.join(DATABASE_DIR, 'TERMS.md'),
      path.join(DATABASE_DIR, 'GEMINI.md'),
      path.join(DATABASE_DIR, 'AGENTS.md'),
      path.join(DATABASE_DIR, 'relay', 'README.md'),
    );
    listDirMd(path.join(DATABASE_DIR, 'docs'));
  }

  return candidates.filter((p) => fs.existsSync(p));
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function githubHeadingSlug(rawHeading) {
  const stripped = decodeHtmlEntities(rawHeading)
    .replace(/<[^>]+>/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .trim()
    .toLowerCase();
  return stripped
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');
}

function stripFencedCodeBlocks(markdown) {
  return markdown.replace(/^[ \t]*```[^\n]*\n[\s\S]*?^[ \t]*```[ \t]*$/gm, (m) =>
    m.replace(/[^\n]/g, ' ')
  );
}

function stripCodeBlocksAndInlineCode(markdown) {
  const withoutFences = stripFencedCodeBlocks(markdown);
  return withoutFences
    .replace(/``[^`\n]*(?:`[^`\n]+)*``/g, (m) => ' '.repeat(m.length))
    .replace(/`[^`\n]+`/g, (m) => ' '.repeat(m.length));
}

const anchorCache = new Map();

function getAnchorsForFile(filePath) {
  const resolved = path.resolve(filePath);
  if (anchorCache.has(resolved)) return anchorCache.get(resolved);

  const anchors = new Set();
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    anchorCache.set(resolved, anchors);
    return anchors;
  }

  const content = fs.readFileSync(resolved, 'utf8');
  const slugCounts = new Map();

  // Explicit <a id="...">, <a name="...">, or id="..." on heading elements
  for (const m of content.matchAll(/<a\b[^>]*\b(?:id|name)=["']([^"']+)["'][^>]*>/gi)) {
    anchors.add(m[1].trim());
  }
  for (const m of content.matchAll(/<h[1-6]\b[^>]*\bid=["']([^"']+)["'][^>]*>/gi)) {
    anchors.add(m[1].trim());
  }

  // Markdown ATX headings (# Heading) outside fenced code blocks
  const stripped = stripFencedCodeBlocks(content);
  for (const m of stripped.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = githubHeadingSlug(m[1]);
    if (!base) continue;
    const count = slugCounts.get(base) || 0;
    slugCounts.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }

  // HTML headings (<h1>..</h1>)
  for (const m of stripped.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)) {
    const base = githubHeadingSlug(m[1]);
    if (!base) continue;
    const count = slugCounts.get(base) || 0;
    slugCounts.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }

  anchorCache.set(resolved, anchors);
  return anchors;
}

function extractLinks(markdown) {
  const cleaned = stripCodeBlocksAndInlineCode(markdown);
  const links = [];

  // Markdown [label](url) (skip image ![alt](url))
  const mdRe = /(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const m of cleaned.matchAll(mdRe)) {
    const idx = m.index || 0;
    const line = cleaned.slice(0, idx).split('\n').length;
    links.push({ raw: m[1].trim(), line });
  }

  // HTML <a href="...">
  const htmlRe = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;
  for (const m of cleaned.matchAll(htmlRe)) {
    const idx = m.index || 0;
    const line = cleaned.slice(0, idx).split('\n').length;
    links.push({ raw: m[1].trim(), line });
  }

  return links;
}

function resolveTarget(sourceFile, rawHref) {
  if (!rawHref || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
    return { kind: 'external' };
  }

  if (rawHref.startsWith('#')) {
    return {
      kind: 'local',
      filePath: sourceFile,
      anchor: decodeURIComponent(rawHref.slice(1)),
    };
  }

  const ghMatch = rawHref.match(
    /^https:\/\/github\.com\/Study-Tool\/(amaes|database)\/(?:blob|tree)\/main\/([^#]+?)(?:#(.+))?$/
  );
  if (ghMatch) {
    const repo = ghMatch[1];
    const relPath = decodeURIComponent(ghMatch[2]);
    const anchor = ghMatch[3] ? decodeURIComponent(ghMatch[3]) : '';
    if (repo === 'database' && !HAS_DATABASE_DIR) {
      return { kind: 'external' };
    }
    const baseDir = repo === 'database' ? DATABASE_DIR : ROOT_DIR;
    return {
      kind: 'local',
      filePath: path.resolve(baseDir, relPath),
      anchor,
    };
  }

  if (/^https?:\/\//i.test(rawHref)) {
    return { kind: 'external' };
  }

  const hashIdx = rawHref.indexOf('#');
  const relPart = hashIdx === -1 ? rawHref : rawHref.slice(0, hashIdx);
  const anchor = hashIdx === -1 ? '' : decodeURIComponent(rawHref.slice(hashIdx + 1));
  const cleanRel = decodeURIComponent(relPart.split('?')[0]);
  return {
    kind: 'local',
    filePath: path.resolve(path.dirname(sourceFile), cleanRel),
    anchor,
  };
}

function main() {
  const errors = [];
  const docFiles = collectActiveMarkdownFiles();

  for (const filePath of docFiles) {
    const rel = path.relative(ROOT_DIR, filePath);
    const content = fs.readFileSync(filePath, 'utf8');

    // 1. Zero generic emojis
    const emojiMatch = content.match(GENERIC_EMOJI_RE);
    if (emojiMatch) {
      errors.push(`${rel}: contains forbidden generic emoji character (${emojiMatch[0]})`);
    }

    // 2. No leaked retired bot-token identifier in docs
    if (content.includes(FORBIDDEN_SECRET_TOKEN)) {
      errors.push(`${rel}: contains retired secret identifier`);
    }

    // 3. Retired branding / obsolete claims in database/docs/*
    const normalizedRel = rel.replace(/\\/g, '/');
    if (normalizedRel.startsWith('database/docs/')) {
      for (const forbidden of [
        'Acads-Tools',
        'acads-tools',
        'amaes-toolkit.user.js',
        'amaestoolkit.pages.dev',
        'issues.opened',
      ]) {
        if (content.includes(forbidden)) {
          errors.push(`${rel}: contains retired reference "${forbidden}"`);
        }
      }
    }

    // 4. Local link & anchor verification
    for (const { raw, line } of extractLinks(content)) {
      const target = resolveTarget(filePath, raw);
      if (target.kind !== 'local') continue;

      if (!fs.existsSync(target.filePath)) {
        errors.push(`${rel}:${line}: broken local link "${raw}" -> missing ${path.relative(ROOT_DIR, target.filePath)}`);
        continue;
      }

      if (target.anchor) {
        const stat = fs.statSync(target.filePath);
        if (stat.isFile() && target.filePath.endsWith('.md')) {
          const anchors = getAnchorsForFile(target.filePath);
          if (!anchors.has(target.anchor)) {
            errors.push(`${rel}:${line}: missing anchor "#${target.anchor}" in ${path.relative(ROOT_DIR, target.filePath)}`);
          }
        }
      }
    }
  }

  // 5. Version parity check: extension/package.json vs extension/README.md
  const extPkgPath = path.join(ROOT_DIR, 'extension', 'package.json');
  const extReadmePath = path.join(ROOT_DIR, 'extension', 'README.md');
  if (fs.existsSync(extPkgPath) && fs.existsSync(extReadmePath)) {
    const extVersion = String(JSON.parse(fs.readFileSync(extPkgPath, 'utf8')).version || '').trim();
    const extReadme = fs.readFileSync(extReadmePath, 'utf8');
    if (!extVersion) {
      errors.push('extension/package.json: missing version');
    } else {
      if (!extReadme.includes(`version-${extVersion}-`) || !extReadme.includes(`v${extVersion}`)) {
        errors.push(`extension/README.md: missing expected extension version ${extVersion}`);
      }
    }
  }

  // 6. Verify extension/README.md does not reference missing amaes-toolkit-live-demo.gif
  if (fs.existsSync(extReadmePath)) {
    const extReadme = fs.readFileSync(extReadmePath, 'utf8');
    if (extReadme.includes('amaes-toolkit-live-demo.gif')) {
      errors.push('extension/README.md: still references missing amaes-toolkit-live-demo.gif');
    }
  }

  if (errors.length > 0) {
    console.error(`Documentation parity check FAILED (${errors.length} issue(s)):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`Documentation parity check PASSED (${docFiles.length} markdown files verified).`);
}

main();
