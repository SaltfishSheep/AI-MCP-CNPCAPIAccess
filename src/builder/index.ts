import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveVersion } from '../version-table.js';
import { fetchText } from './download.js';
import { parseJavadocHtml, parsePackageSummary, parseOverviewTree, decodeHtmlEntities } from './javadoc-parser.js';
import type { CsvEntry, HierarchyCache, HierarchyTree, ParserProfile } from '../types.js';
import { writeCache, writeHierarchyCache } from './cache.js';
import { CACHE_DIR } from '../types.js';
import { sanitizeFilename, countNodes, getPackageVersion } from '../util.js';

// ============================================================================
// Concurrency-limited parallel execution
// ============================================================================

async function parallelMap<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  concurrency: number
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;

  async function worker(): Promise<void> {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i]);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * Build upward parent lookup table from the downward subs tree.
 * For each class, records the chain [immediateParent, grandparent, ..., root].
 */
function buildParentMap(subs: HierarchyTree): Record<string, string[]> {
  const parents: Record<string, string[]> = {};

  function traverse(node: HierarchyTree, ancestors: string[]): void {
    for (const className in node) {
      // Record parent chain (ancestors from immediate parent to root)
      parents[className] = [...ancestors];
      // Push self and recurse into children
      traverse(node[className], [className, ...ancestors]);
    }
  }

  traverse(subs, []);
  return parents;
}

/**
 * Shared post-processing: write caches, log stats.
 */
function finalizeCache(
  allMembers: CsvEntry[],
  subs: HierarchyTree,
  version: string,
  cacheDir: string
): void {
  const parents = buildParentMap(subs);
  const cache: HierarchyCache = { subs, parents };

  console.error(`  Members: ${allMembers.length}, Hierarchy nodes: ${countNodes(subs)}, Parent entries: ${Object.keys(parents).length}`);
  console.error('[4/6] Writing caches...');
  writeCache(allMembers, version, cacheDir);
  writeHierarchyCache(cache, version, cacheDir);
  console.error(`\n=== Done building cache for ${version} ===`);
}

// ============================================================================
// Search Index Parsing (for modern JavaDoc 1.12.2+ and goodbird)
// ============================================================================

interface TypeIndexEntry {
  p?: string; // package (e.g., "noppes.npcs.api.constants"), absent for header entries
  l: string;  // class name (e.g., "AnimationType", "BlockEvent.BreakEvent")
  u?: string; // URL (e.g., "allclasses-index.html" for header entry)
}

/**
 * Parse a JavaDoc search index .js file.
 * Format: varName = [{...}, {...}, ...];updateSearchResults();
 * Or HTML-encoded version with <pre> wrapper.
 */
function parseSearchIndex<T>(jsContent: string, varName: string): T[] {
  // Strip <pre> wrapper if present
  let content = jsContent.replace(/<\/?pre>/g, '').trim();

  // Decode HTML entities if present
  content = decodeHtmlEntities(content);

  // Extract JSON array between = and ;
  const match = content.match(new RegExp(`${varName}\\s*=\\s*(\\[.*?\\])\\s*;`, 's'));
  if (!match) return [];

  try {
    return JSON.parse(match[1]) as T[];
  } catch {
    return [];
  }
}

/**
 * Fetch and parse class hierarchy from overview-tree.html.
 * Shared by both fast-path and page-crawling builders.
 */
async function fetchHierarchy(docUrl: string): Promise<HierarchyTree> {
  console.error('  Fetching class hierarchy from overview-tree.html...');
  try {
    const treeHtml = await fetchText(docUrl + 'overview-tree.html');
    return parseOverviewTree(treeHtml);
  } catch (err) {
    console.error(`  [WARN] Failed to fetch overview-tree.html: ${err instanceof Error ? err.message : err}`);
    console.error('  Hierarchy data will be empty.');
    return {};
  }
}

/**
 * Discover classes using type-search-index.js (fast path for modern JavaDoc).
 * Returns empty array if the index is unavailable.
 */
async function discoverClassesFromIndex(docUrl: string): Promise<{ package: string; className: string; htmlName: string }[]> {
  console.error('[1/6] Fetching type search index...');
  const typeJs = await fetchText(docUrl + 'type-search-index.js').catch(() => '');
  const typeIndex = parseSearchIndex<TypeIndexEntry>(typeJs, 'typeSearchIndex');
  console.error(`  Types: ${typeIndex.length}`);

  if (typeIndex.length === 0) return [];

  const apiClasses: { package: string; className: string; htmlName: string }[] = [];
  for (const entry of typeIndex) {
    if (!entry.p || !entry.l) continue;  // skip header entries without package
    const pkg = entry.p;
    const classSimpleName = entry.l;  // e.g. "AnimationType" or "BlockEvent.BreakEvent"
    const htmlName = classSimpleName;  // dot form for URL
    const className = classSimpleName.replace(/\./g, '$');  // dollar form for cache
    apiClasses.push({ package: pkg, className, htmlName });
  }
  return apiClasses;
}

/**
 * Discover classes by crawling package summary pages (legacy fallback for 1.7.10-1.11.2).
 */
async function discoverClassesFromPackages(docUrl: string, profile: ParserProfile): Promise<{ package: string; className: string; htmlName: string }[]> {
  console.error('[1/6] Discovering classes from known packages...');
  const packages = guessPackages();
  console.error(`  Packages: ${packages.length}`);

  console.error('  Fetching package summaries...');
  const allClasses: { package: string; className: string; htmlName: string }[] = [];

  const pkgResults = await parallelMap(
    packages,
    async (pkg) => {
      const pkgSummaryUrl = docUrl + pkg + '/package-summary.html';
      try {
        const html = await fetchText(pkgSummaryUrl);
        const classList = parsePackageSummary(html, profile);
        return { packagePath: pkg, classes: classList };
      } catch {
        return { packagePath: pkg, classes: [] };
      }
    },
    5
  );

  for (const result of pkgResults) {
    for (const cls of result.classes) {
      allClasses.push({
        package: result.packagePath.replace(/\//g, '.'),
        className: cls.name.replace(/\./g, '$'),
        htmlName: cls.name,
      });
    }
  }
  console.error(`  Found ${allClasses.length} class(es)`);
  return allClasses;
}

/**
 * Build JavaDoc cache: discover classes → fetch pages → parse members → write caches.
 */
async function buildCache(
  version: string,
  docUrl: string,
  profile: ParserProfile,
  resolvedCacheDir: string
): Promise<void> {
  const CONCURRENCY = 10;

  // Step 1: Discover classes — try search index first, fall back to package crawling
  let apiClasses = await discoverClassesFromIndex(docUrl);
  if (apiClasses.length === 0) {
    console.error('  [WARN] Type search index empty, falling back to package crawling');
    apiClasses = await discoverClassesFromPackages(docUrl, profile);
  }
  console.error(`  API classes to fetch: ${apiClasses.length}`);

  // Step 2: Fetch class pages in parallel
  console.error(`[2/6] Fetching class pages (concurrency=${CONCURRENCY})...`);
  const allMembers: CsvEntry[] = [];
  let fetched = 0;
  let failed = 0;

  const classResults = await parallelMap(
    apiClasses,
    async (cls) => {
      const packagePath = cls.package.replace(/\./g, '/');
      const classUrl = `${docUrl}${packagePath}/${cls.htmlName}.html`;

      try {
        const html = await fetchText(classUrl);
        fetched++;
        if (fetched % 20 === 0) {
          process.stderr.write(`  Fetched ${fetched}/${apiClasses.length} classes...\r`);
        }
        return { html, package: cls.package, className: cls.className, success: true };
      } catch {
        failed++;
        return { html: '', package: cls.package, className: cls.className, success: false };
      }
    },
    CONCURRENCY
  );

  console.error(`\n  Fetched: ${fetched}, Failed: ${failed}`);

  // Step 3: Parse all class pages
  console.error('[3/6] Parsing class pages...');
  for (const result of classResults) {
    if (!result.success) continue;

    const packagePath = result.package.replace(/\./g, '/');
    const parsed = parseJavadocHtml(result.html, profile, packagePath, result.className);
    allMembers.push(...parsed.members);
  }

  // Step 4: Fetch and parse class hierarchy
  const hierarchy = await fetchHierarchy(docUrl);

  // Step 5: Write caches
  finalizeCache(allMembers, hierarchy, version, resolvedCacheDir);
}

// ============================================================================
// Main Entry Point
// ============================================================================

/**
 * Build JavaDoc cache for a given CNPC version.
 *
 * Uses the fast path (search index files) for modern JavaDoc (1.12.2+) and goodbird,
 * falls back to page crawling for legacy JavaDoc (1.7.10-1.11.2).
 */
export async function buildJavadocCache(
  version: string,
  cacheDir?: string,
  force?: boolean
): Promise<void> {
  const resolvedCacheDir = cacheDir ?? CACHE_DIR;
  const safeName = sanitizeFilename(version);
  const csvPath = join(resolvedCacheDir, `${safeName}.csv`);
  const hierarchyPath = join(resolvedCacheDir, `${safeName}-class-hierarchy.json`);

  if (!force && existsSync(csvPath) && existsSync(hierarchyPath)) {
    // Also verify version stamp — rebuild if package version has changed
    const mappingInfoPath = join(resolvedCacheDir, 'mapping-info.json');
    if (existsSync(mappingInfoPath)) {
      try {
        const mappingInfo = JSON.parse(readFileSync(mappingInfoPath, 'utf-8')) as Record<string, string>;
        if (mappingInfo[version] === getPackageVersion()) {
          console.error(`Cache already exists: ${csvPath}`);
          console.error('Use --force to rebuild');
          return;
        }
      } catch {
        // mapping-info.json corrupted — fall through to rebuild
      }
    }
    // Version stamp mismatch or missing — rebuild silently
  }

  const versionConfig = resolveVersion(version);
  if (!versionConfig) {
    throw new Error(`Version "${version}" is not supported.`);
  }

  const { doc_url, parser_profile } = versionConfig;

  console.error('');
  console.error(`=== Building JavaDoc cache for ${version} ===`);
  console.error(`  URL: ${doc_url}`);
  console.error(`  Profile: ${parser_profile}`);

  await buildCache(version, doc_url, parser_profile, resolvedCacheDir);
}

function guessPackages(): string[] {
  return [
    // 1.7.10 legacy packages
    'noppes/npcs/scripted',
    'noppes/npcs/scripted/constants',
    'noppes/npcs/scripted/roles',
    // 1.8.9+ modern packages
    'noppes/npcs/api',
    'noppes/npcs/api/block',
    'noppes/npcs/api/constants',
    'noppes/npcs/api/entity',
    'noppes/npcs/api/entity/data',
    'noppes/npcs/api/entity/data/role',
    'noppes/npcs/api/event',
    'noppes/npcs/api/handler',
    'noppes/npcs/api/handler/data',
    'noppes/npcs/api/item',
    'noppes/npcs/api/gui',
  ];
}
