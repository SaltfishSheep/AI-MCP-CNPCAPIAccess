#!/usr/bin/env node
/**
 * MCP Server for CustomNPCs (CNPC) JavaDoc API Lookup.
 *
 * Provides two tools:
 *   - `search` — search CNPC JavaDoc methods/fields with NativeMinecraftAccess-identical syntax
 *   - `show-hierarchy` — display class inheritance chain and direct subclasses
 *
 * Automatically builds the JavaDoc cache on first use for a given CNPC version.
 * Supports CNPC versions 1.7.10, 1.8.9, 1.9.4, 1.10.2, 1.11.2, 1.12.2, 1.16.5, 1.18.2, 1.20.1 and forks (CustomNPC+, Goodbird, BetaZavr).
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { VERSION_TABLE, getSupportedVersions } from './version-table.js';
import { buildJavadocCache } from './builder/index.js';
import { readHierarchyCache } from './builder/cache.js';
import { decodeHtmlEntities } from './builder/javadoc-parser.js';
import {
  parseExpression,
  validateCache,
  searchCacheAll,
  invalidateCache,
} from './search/index.js';
import { CACHE_DIR, DEFAULT_LIMIT, ScoredMappingEntry } from './types.js';
import { getPackageVersion } from './util.js';

// ── Constants ────────────────────────────────────────────────────────────────

const SUPPORTED_VERSIONS = getSupportedVersions();

// ── Per-version cache build lock ─────────────────────────────────────────────
// Prevents concurrent requests for the same version from triggering duplicate builds.
// The first request starts the build; subsequent requests await the same Promise.

const buildLocks = new Map<string, Promise<string | null>>();

const DEFAULT_OUTPUT =
  '[%type%] %class%/%name% %desc% %access% %is_static% %sideonly%';

// ── Output formatting ────────────────────────────────────────────────────────

/** Map a ScoredMappingEntry to a template variable dictionary. */
function entryVars(entry: ScoredMappingEntry): Record<string, string> {
  return {
    type: entry.type,
    class: entry.class,
    name: entry.name,
    desc: entry.desc,
    access: entry.access,
    is_static: entry.is_static,
    sideonly: entry.sideonly,
    match: entry.match.toFixed(1),
    mismatch: String(entry.mismatch),
  };
}

/**
 * Apply an output template to a single entry.
 * Template uses %variable% syntax (case-insensitive).
 * After substitution, consecutive runs of 2+ spaces are collapsed to one.
 */
function formatEntry(entry: ScoredMappingEntry, template: string): string {
  const vars = entryVars(entry);
  // Build a case-insensitive lookup map
  const lowerMap = new Map<string, string>();
  for (const [k, v] of Object.entries(vars)) {
    lowerMap.set(k.toLowerCase(), v);
  }

  const result = template.replace(/%([^%]+)%/gi, (_match, key: string) => {
    return lowerMap.get(key.toLowerCase()) ?? '';
  });

  // Collapse consecutive 2+ spaces into a single space, then trim
  return result.replace(/ {2,}/g, ' ').trim();
}

/**
 * Strip % delimiters from a template to produce a human-readable format header.
 * Example: "[%type%] %class%/%name%" → "[type] class/name"
 */
function formatHeader(template: string): string {
  return template.replace(/%/g, '');
}

/** Create a standard error response. */
function errorResponse(msg: string) {
  return { isError: true as const, content: [{ type: 'text' as const, text: `Error: ${msg}` }] };
}

/**
 * Ensure cache is available for a given MC version.
 * Auto-builds if missing. Returns an error response string if failed, or null on success.
 *
 * Uses a per-version Promise lock so concurrent requests for the same version
 * share a single build instead of racing each other.
 */
async function ensureCache(mcVersion: string): Promise<string | null> {
  // Fast path: cache already valid — no lock needed
  if (validateCache(mcVersion)) {
    return null;
  }

  // If a build is already in-flight for this version, await it
  const existing = buildLocks.get(mcVersion);
  if (existing) {
    return existing;
  }

  // Start a new build and store the Promise before any await
  const buildPromise = doBuild(mcVersion);
  buildLocks.set(mcVersion, buildPromise);

  try {
    return await buildPromise;
  } finally {
    // Remove lock whether build succeeded or failed
    buildLocks.delete(mcVersion);
  }
}

/** Actual build logic, separated so the lock wrapping is clean. */
async function doBuild(mcVersion: string): Promise<string | null> {
  console.error(`[cnpc-javadoc] Cache missing for CNPC ${mcVersion}, building...`);
  try {
    await buildJavadocCache(mcVersion, CACHE_DIR, false);
  } catch (e) {
    return `Failed to build cache for MC ${mcVersion}: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (!validateCache(mcVersion)) {
    return `Failed to build mapping cache for MC ${mcVersion}. Check server logs for details.`;
  }
  invalidateCache();
  return null;
}

// ── MCP Server ───────────────────────────────────────────────────────────────

const server = new McpServer({
  name: 'cnpc-javadoc-mcp-server',
  version: getPackageVersion(),
});

// ── Tool: search ─────────────────────────────────────────────────────────────

const SearchInputSchema = z.object({
  mc_version: z
    .string()
    .describe(
      `Minecraft version to search (e.g. "1.12.2", "1.20.1"). ` +
        `Supported: ${SUPPORTED_VERSIONS.join(', ')}`
    ),
  expression: z
    .string()
    .min(1, 'Expression must not be empty')
    .describe(
      `Boolean search expression (case-insensitive, exact case match scores higher). ` +
        `Syntax: term, term:modifier (substring match in column), term::modifier (exact match in column), ` +
        `a&b (AND), a|b (OR), {expr} (grouping with braces). ` +
        `Modifiers: all, class, classname, package, name, method, field, desc, modifier, side. ` +
        `& has higher precedence than |. ` +
        `Examples: "Entity::classname", "walk:method&static::modifier", "noppes/npcs/api/entity:package"`
    ),
  page: z
    .number()
    .int()
    .min(1)
    .default(1)
    .describe('Page number (1-indexed). Default: 1'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(DEFAULT_LIMIT)
    .describe(`Number of results per page (default: ${DEFAULT_LIMIT}, max: 100)`),
  output: z
    .string()
    .default(DEFAULT_OUTPUT)
    .describe(
      `Output format template using %variable% syntax (case-insensitive). ` +
        `Variables: %type%, %class% (full class path), %name% (method/field name), ` +
        `%desc% (JVM descriptor), %access%, %is_static% (static/non-static), ` +
        `%sideonly%, %match%, %mismatch%. ` +
        `Consecutive spaces collapsed. Identical outputs deduplicated.`
    ),
});

type SearchInput = z.infer<typeof SearchInputSchema>;

server.registerTool(
  'search',
  {
    title: 'Search CNPC JavaDoc',
    description: `Search CustomNPCs (CNPC) JavaDoc API — methods and fields across versions and forks.

expression syntax:
  term — case-insensitive substring
  term:modifier — substring match in column; term::modifier — exact match in column
  a&b (AND) | a|b (OR) | {expr} (grouping). & has higher precedence than |.
  "noppes.npcs.api.entity.ICustomNpc" auto-expands to "/" and "$" paths.

Modifiers:
  all (default) — all columns
  class — class (full path)
  classname — class name after last '/'
  package — package before last '/'
  name — name (methods+fields)
  method — same column, methods only
  field — same column, fields only
  desc — desc (JVM descriptor)
  modifier — access, is_static
  side — sideonly (always common for CNPC)

Scoring: exact case hit = 1.0, case-insensitive = 0.5, then by mismatch (less unmatched chars ranks higher).

Common patterns:
  "ICustomNpc::classname" → exact class name only
  "Script:classname" → all classes containing "Script"
  "noppes/npcs/api/entity:package" → all classes under a package
  "health:field" → fields only, no methods
  "()Z:desc" → methods returning boolean
  "get:method&static::modifier" → static methods containing "get"
  output="%class%" → deduplicated class list

Version format: "1.12.2" for standard, "cnpc+:1.7.10" for CustomNPC+ fork.`,
    inputSchema: SearchInputSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  async (params: SearchInput) => {
    try {
      // Validate MC version
      if (!VERSION_TABLE[params.mc_version]) {
        return errorResponse(`MC version "${params.mc_version}" is not supported.\nSupported versions: ${SUPPORTED_VERSIONS.join(', ')}`);
      }

      // Parse boolean expression
      let astRoot;
      try {
        astRoot = parseExpression(params.expression);
      } catch (e) {
        return errorResponse(`Invalid expression "${params.expression}": ${e instanceof Error ? e.message : String(e)}\nSyntax: term, a&b (AND), a|b (OR), {expr} (grouping with braces)`);
      }

      // Auto-build cache if missing or invalid
      const cacheError = await ensureCache(params.mc_version);
      if (cacheError) return errorResponse(cacheError);

      // Search all matching entries (no pagination yet)
      const allResults = searchCacheAll(params.mc_version, astRoot, CACHE_DIR);

      if (allResults.length === 0) {
        return {
          content: [
            {
              type: 'text' as const,
              text: `No results found for "${params.expression}" in MC ${params.mc_version}.`,
            },
          ],
        };
      }

      // Format and deduplicate in a single pass (preserving first occurrence order)
      const seen = new Set<string>();
      const deduplicated: string[] = [];
      for (const entry of allResults) {
        const f = formatEntry(entry, params.output);
        if (!seen.has(f)) {
          seen.add(f);
          deduplicated.push(f);
        }
      }

      // Paginate
      const total = deduplicated.length;
      const totalPages = Math.max(1, Math.ceil(total / params.limit));
      const clampedPage = Math.max(1, Math.min(params.page, totalPages));
      const start = (clampedPage - 1) * params.limit;
      const pageResults = deduplicated.slice(start, start + params.limit);

      // Build output
      const lines: string[] = [];
      lines.push(`Format: ${formatHeader(params.output)}`);
      lines.push(
        `Found ${total} results for "${params.expression}" in MC ${params.mc_version}` +
          (totalPages > 1 ? ` (page ${clampedPage}/${totalPages})` : '')
      );
      lines.push('');

      for (let i = 0; i < pageResults.length; i++) {
        const globalIdx = start + i + 1;
        lines.push(`  ${globalIdx}. ${pageResults[i]}`);
      }

      if (totalPages > 1 && clampedPage < totalPages) {
        lines.push('');
        lines.push(`Use page=${clampedPage + 1} to see more results.`);
      }

      return {
        content: [{ type: 'text' as const, text: lines.join('\n') }],
      };
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : String(error));
    }
  }
);

// ── Tool: show-hierarchy ─────────────────────────────────────────────────────

const ShowHierarchyInputSchema = z.object({
  mc_version: z
    .string()
    .describe(
      `CNPC version to query (e.g. "1.12.2", "cnpc+:1.7.10", "1.20.1"). ` +
        `Supported: ${SUPPORTED_VERSIONS.join(', ')}`
    ),
  class: z
    .string()
    .min(1, 'Class path must not be empty')
    .describe(
      `Fully-qualified class path using '/' separator (e.g. "noppes/npcs/api/entity/ICustomNpc"). ` +
        `Dot notation is also accepted (e.g. "noppes.npcs.api.entity.ICustomNpc").`
    ),
});

type ShowHierarchyInput = z.infer<typeof ShowHierarchyInputSchema>;

server.registerTool(
  'show-hierarchy',
  {
    title: 'Show CNPC Class Hierarchy',
    description: `Display the class inheritance hierarchy for a CustomNPCs (CNPC) class.

Returns two sections:
1. Hierarchy: inheritance chain from the class up to root (-> separated)
2. Subs: direct subclasses (if any)

Example output for BlockEvent:
  Hierarchy: BlockEvent -> CustomNPCsEvent -> Event -> Object
  Subs:
    BlockEvent$BreakEvent
    BlockEvent$ClickedEvent
    ...`,
    inputSchema: ShowHierarchyInputSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  async (params: ShowHierarchyInput) => {
    try {
      // Validate version
      if (!VERSION_TABLE[params.mc_version]) {
        return errorResponse(`CNPC version "${params.mc_version}" is not supported.\nSupported versions: ${SUPPORTED_VERSIONS.join(', ')}`);
      }

      // Normalize class path: dots to slashes (but handle inner classes with $)
      let classPath = params.class.replace(/\./g, '/');

      // Auto-build cache if missing
      const cacheError = await ensureCache(params.mc_version);
      if (cacheError) return errorResponse(cacheError);

      // Read hierarchy cache
      const hierarchy = readHierarchyCache(params.mc_version);
      if (!hierarchy) {
        return errorResponse(`Hierarchy cache not found for CNPC ${params.mc_version}. The cache may not have been built yet.`);
      }

      const { subs, parents } = hierarchy;

      // Check if the class exists in the hierarchy (either as a child or as a parent)
      // If not found and input used dot notation, try inner class convention (last dot → $)
      let inParents = !!parents[classPath];
      let inSubs = !!subs[classPath];
      if (!inParents && !inSubs && params.class.includes('.')) {
        const dollarPath = params.class.replace(/\.(?=[^.]*$)/, '$').replace(/\./g, '/');
        if (dollarPath !== classPath) {
          classPath = dollarPath;
          inParents = !!parents[classPath];
          inSubs = !!subs[classPath];
        }
      }
      if (!inParents && !inSubs) {
        // Try to find similar class names
        const className = classPath.split('/').pop() ?? classPath;
        const allKeys = new Set([...Object.keys(parents), ...Object.keys(subs)]);
        const similar = [...allKeys]
          .filter((k) => k.endsWith('/' + className) || k.includes(className))
          .slice(0, 5);

        let msg = `No hierarchy data found for ${classPath}`;
        if (similar.length > 0) {
          msg += `\nSimilar classes found:\n${similar.map((s) => '  ' + s).join('\n')}`;
        }
        return {
          content: [{ type: 'text' as const, text: msg }],
        };
      }

      const parts: string[] = [];

      // Build inheritance chain (from class up to root)
      const chain = parents[classPath] ?? [];
      const shortName = (p: string) => p.split('/').pop() ?? p;
      const chainDisplay = [classPath, ...chain].map(shortName).join(' -> ');
      parts.push(`Hierarchy: ${chainDisplay}`);

      // Build direct subs list
      const directSubs = subs[classPath] ? Object.keys(subs[classPath]) : [];
      if (directSubs.length > 0) {
        parts.push('Subs:');
        for (const sub of directSubs) {
          parts.push(`  ${shortName(sub)}`);
        }
      }

      return {
        content: [{ type: 'text' as const, text: parts.join('\n') }],
      };
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : String(error));
    }
  }
);

// ── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('cnpc-javadoc MCP server running via stdio');
}

main().catch((error) => {
  console.error('Server error:', error);
  process.exit(1);
});
