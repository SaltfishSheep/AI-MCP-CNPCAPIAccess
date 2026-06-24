import type { VersionConfig } from './types.js';

const KODEVELOPMENT_BASE = 'https://www.kodevelopment.nl/customnpcs/api';
const KAMKEEL_BASE = 'https://kamkeel.github.io/CustomNPC-Plus/releases';
const GOODBIRD_BASE = 'https://goodbird-git.github.io/CNPC-Unofficial-1.20.1-ScriptingDoc';

export const VERSION_TABLE: Record<string, VersionConfig> = {
  // ======================================================================
  // kodevelopment.nl — Legacy JavaDoc (1.7.x, JDK 8)
  // Package: noppes.npcs.scripted
  // ======================================================================
  '1.7.10': {
    doc_url: `${KODEVELOPMENT_BASE}/1.7.10/`,
    parser_profile: 'kodevelopment-legacy',
  },

  // ======================================================================
  // kodevelopment.nl — Old JavaDoc (1.8.x–1.9.x)
  // Package: noppes.npcs.api
  // NOTE: 1.8, 1.8.8, 1.9 excluded — no CNPC mod release for those versions
  // ======================================================================
  '1.8.9': {
    doc_url: `${KODEVELOPMENT_BASE}/1.8.9/`,
    parser_profile: 'kodevelopment-old',
  },
  '1.9.4': {
    doc_url: `${KODEVELOPMENT_BASE}/1.9.4/`,
    parser_profile: 'kodevelopment-old',
  },

  // ======================================================================
  // kodevelopment.nl — Mid JavaDoc (1.10.x–1.11.x)
  // Package: noppes.npcs.api
  // NOTE: 1.11 excluded — no CNPC mod release for that version
  // ======================================================================
  '1.10.2': {
    doc_url: `${KODEVELOPMENT_BASE}/1.10.2/`,
    parser_profile: 'kodevelopment-mid',
  },
  '1.11.2': {
    doc_url: `${KODEVELOPMENT_BASE}/1.11.2/`,
    parser_profile: 'kodevelopment-mid',
  },

  // ======================================================================
  // kodevelopment.nl — Modern JavaDoc (1.12.x+, JDK 15)
  // Package: noppes.npcs.api
  // NOTE: 1.13–1.15.2 excluded — no CNPC mod release for those versions
  // ======================================================================
  '1.12.2': {
    doc_url: `${KODEVELOPMENT_BASE}/1.12.2/`,
    parser_profile: 'kodevelopment-modern',
  },

  // ======================================================================
  // kodevelopment.nl — Latest JavaDoc (1.16.x, 1.18.x)
  // Same modern layout, different API surface
  // ======================================================================
  '1.16.5': {
    doc_url: `${KODEVELOPMENT_BASE}/1.16.5/`,
    parser_profile: 'kodevelopment-latest',
  },
  '1.18.2': {
    doc_url: `${KODEVELOPMENT_BASE}/1.18.2/`,
    parser_profile: 'kodevelopment-latest',
  },

  // ======================================================================
  // Kamkeel CustomNPC-Plus (fork for MC 1.7.10)
  // GitHub Pages: kamkeel.github.io/CustomNPC-Plus/releases/<version>/
  // ======================================================================
  'cnpc+:1.7.10': {
    doc_url: `${KAMKEEL_BASE}/1.11.1/`,
    parser_profile: 'kodevelopment-legacy',
  },

  // ======================================================================
  // Goodbird — Unofficial CNPC port (1.19.2+)
  // GitHub Pages: goodbird-git.github.io
  // Treated as standard version — uses goodbird parser profile
  // ======================================================================
  '1.20.1': {
    doc_url: `${GOODBIRD_BASE}/`,
    parser_profile: 'goodbird',
  },

  // ======================================================================
  // BetaZavr — Unofficial fork (extends original CNPC API)
  // Uses standard kodevelopment.nl JavaDoc as base
  // ======================================================================
  'BetaZavr:1.12.2': {
    doc_url: `${KODEVELOPMENT_BASE}/1.12.2/`,
    parser_profile: 'kodevelopment-modern',
  },
  'BetaZavr:1.20.1': {
    doc_url: `${GOODBIRD_BASE}/`,
    parser_profile: 'goodbird',
  },
};

/**
 * Resolve a version string to its doc_url and parser_profile.
 * Supports standard versions and fork:version format.
 *
 * @returns VersionConfig or null if version not found
 */
export function resolveVersion(version: string): VersionConfig | null {
  return VERSION_TABLE[version] ?? null;
}

/**
 * Get all supported version strings, sorted.
 */
export function getSupportedVersions(): string[] {
  return Object.keys(VERSION_TABLE).sort();
}
