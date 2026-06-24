import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface VersionConfig {
  doc_url: string;
  parser_profile: ParserProfile;
}

export type ParserProfile =
  | 'kodevelopment-legacy'
  | 'kodevelopment-old'
  | 'kodevelopment-mid'
  | 'kodevelopment-modern'
  | 'kodevelopment-latest'
  | 'goodbird';

export interface CsvEntry {
  class: string;      // full class path with / separator (e.g., noppes/npcs/api/entity/ICustomNpc)
  type: 'field' | 'method';
  name: string;       // method or field name
  desc: string;       // JVM descriptor (e.g., (Ljava/lang/String;)V, Z, I)
  access: 'public' | 'protected' | 'default' | 'private' | '';
  is_static: 'static' | 'non-static';
  sideonly: 'common';
}

export interface MappingInfo {
  [version: string]: string;
}

/**
 * Recursive tree structure for class hierarchy.
 * Each key is a class/interface path; its value is the subtree of its children.
 * Example: { "java/lang/Object": { "noppes/npcs/api/NpcAPI": {} } }
 */
export interface HierarchyTree {
  [classPath: string]: HierarchyTree;
}

/**
 * Complete hierarchy cache structure stored in JSON.
 * - subs: downward lookup tree (parent → children)
 * - parents: upward lookup table (child → [parent, grandparent, ..., root])
 */
export interface HierarchyCache {
  subs: HierarchyTree;
  parents: Record<string, string[]>;
}

/** CsvEntry extended with scoring info */
export interface ScoredMappingEntry extends CsvEntry {
  match: number;
  mismatch: number;
}

export const DEFAULT_LIMIT = 20;
/** Absolute path: cache always lives next to the MCP server, not in the caller's cwd. */
export const CACHE_DIR = resolve(__dirname, '..', '.javadoc-caches');
export const SEARCH_COLUMNS = ['class', 'name', 'desc', 'access', 'is_static'] as const;
