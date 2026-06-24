import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HierarchyTree } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_JSON_PATH = path.resolve(__dirname, '..', 'package.json');

let cachedPackageVersion: string | null = null;

export function getPackageVersion(): string {
  if (cachedPackageVersion !== null) return cachedPackageVersion;
  try {
    const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf-8')) as Record<string, unknown>;
    cachedPackageVersion = (pkg['version'] as string) ?? 'unknown';
  } catch {
    cachedPackageVersion = 'unknown';
  }
  return cachedPackageVersion;
}

/**
 * Sanitize a version string for use as a filename.
 * Replaces characters that are invalid in Windows filenames.
 */
export function sanitizeFilename(version: string): string {
  return version.replace(/[<>:"/\\|?*]/g, '_');
}

export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
  }
  result.push(current);
  return result;
}

/**
 * Count total nodes in a recursive HierarchyTree structure.
 */
export function countNodes(tree: HierarchyTree): number {
  let count = 0;
  for (const key in tree) {
    count += 1 + countNodes(tree[key]);
  }
  return count;
}
