import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { CsvEntry, HierarchyCache, MappingInfo } from '../types.js';
import { CACHE_DIR } from '../types.js';
import { getPackageVersion, sanitizeFilename, countNodes } from '../util.js';

// ============================================================================
// File System Helpers
// ============================================================================

/** Ensure a directory exists (creates recursively if missing). */
function ensureDir(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Atomically write content to a file: write to a temp file, then rename.
 * Cleans up the temp file on failure.
 */
function atomicWrite(targetPath: string, content: string): void {
  const dir = join(targetPath, '..');
  ensureDir(dir);

  const tmpPath = join(dir, `.tmp-${randomBytes(6).toString('hex')}-${Date.now()}`);
  try {
    writeFileSync(tmpPath, content, 'utf-8');
    renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (existsSync(tmpPath)) {
        unlinkSync(tmpPath);
      }
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

// ============================================================================
// CSV Helpers
// ============================================================================

/**
 * Escape a value for CSV output (wrap in quotes if it contains commas, quotes, or newlines).
 */
function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Serialize a CsvEntry array to CSV string with header.
 */
function entriesToCsv(entries: CsvEntry[]): string {
  const header = 'class,type,name,desc,access,is_static,sideonly';
  const rows = entries.map((e) =>
    [
      csvEscape(e.class),
      e.type,
      csvEscape(e.name),
      csvEscape(e.desc),
      csvEscape(e.access),
      e.is_static,
      e.sideonly,
    ].join(',')
  );
  return [header, ...rows].join('\n') + '\n';
}

// ============================================================================
// Cache Writing
// ============================================================================

/**
 * Write merged entries to CSV cache file using atomic write (write to temp, then rename).
 */
export function writeCache(entries: CsvEntry[], mcVersion: string, cacheDir: string = CACHE_DIR): void {
  const safeName = sanitizeFilename(mcVersion);
  const cachePath = join(cacheDir, `${safeName}.csv`);

  atomicWrite(cachePath, entriesToCsv(entries));

  // Update mapping-info.json
  updateMappingInfo(mcVersion, cacheDir);

  console.error('');
  console.error(`[OK] Cache written to: ${cachePath}`);
  console.error(`  Total entries: ${entries.length}`);

  const methods = entries.filter((e) => e.type === 'method').length;
  const fields = entries.filter((e) => e.type === 'field').length;
  console.error(`  Methods: ${methods}`);
  console.error(`  Fields: ${fields}`);
}

/**
 * Write class hierarchy cache (subs tree + parents lookup) to JSON file.
 *
 * @param cache HierarchyCache — { subs, parents }
 * @param mcVersion Version string (used in filename)
 * @param cacheDir Cache directory
 */
export function writeHierarchyCache(cache: HierarchyCache, mcVersion: string, cacheDir: string = CACHE_DIR): void {
  const safeName = sanitizeFilename(mcVersion);
  const cachePath = join(cacheDir, `${safeName}-class-hierarchy.json`);

  atomicWrite(cachePath, JSON.stringify(cache, null, 2));

  const subsCount = countNodes(cache.subs);
  const parentsCount = Object.keys(cache.parents).length;
  console.error(`[OK] Hierarchy written to: ${cachePath}`);
  console.error(`  Subs nodes: ${subsCount}, Parent entries: ${parentsCount}`);
}

// ============================================================================
// Mapping Info
// ============================================================================

/**
 * Update mapping-info.json with the current version's cache-version stamp.
 */
export function updateMappingInfo(mcVersion: string, cacheDir: string = CACHE_DIR): void {
  const mappingInfoPath = join(cacheDir, 'mapping-info.json');
  const cachesVersion = getPackageVersion();

  // Read existing mapping-info.json or create new
  let mappingInfo: MappingInfo = {};
  if (existsSync(mappingInfoPath)) {
    try {
      mappingInfo = JSON.parse(readFileSync(mappingInfoPath, 'utf-8')) as MappingInfo;
    } catch {
      // ignore parse errors
    }
  }

  mappingInfo[mcVersion] = cachesVersion;
  atomicWrite(mappingInfoPath, JSON.stringify(mappingInfo, null, '\t') + '\n');
}

// ============================================================================
// Hierarchy Cache Reading
// ============================================================================

/**
 * Read the class hierarchy cache for a given CNPC version.
 * Returns HierarchyCache { subs, parents } or null if missing.
 */
export function readHierarchyCache(mcVersion: string, cacheDir: string = CACHE_DIR): HierarchyCache | null {
  const safeName = sanitizeFilename(mcVersion);
  const hierarchyPath = join(cacheDir, `${safeName}-class-hierarchy.json`);
  if (!existsSync(hierarchyPath)) return null;
  try {
    return JSON.parse(readFileSync(hierarchyPath, 'utf-8')) as HierarchyCache;
  } catch {
    return null;
  }
}
