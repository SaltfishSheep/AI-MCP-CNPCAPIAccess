// ============================================================================
// JavaDoc HTML Parser — supports 6 parser profiles
// ============================================================================

import type { CsvEntry, HierarchyTree, ParserProfile } from '../types.js';
import { buildMethodDescriptor, javaTypeToDescriptor } from './descriptor.js';

// ============================================================================
// Types
// ============================================================================

export interface ParseResult {
  members: CsvEntry[];
}

// ============================================================================
// Common HTML Utilities
// ============================================================================

/**
 * Decode HTML entities in a string.
 */
export function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8203;/g, '')   // zero-width space
    .replace(/&#160;/g, ' ')
    .replace(/&#x200B;/g, '');
}

/**
 * Strip all HTML tags from a string, preserving text content.
 */
function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/**
 * Extract text content from an HTML snippet, decoding entities and stripping tags.
 */
function textContent(html: string): string {
  return decodeHtmlEntities(stripTags(html)).trim();
}

/**
 * Normalize whitespace: collapse runs of whitespace to single space.
 */
function normalizeWs(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

// ============================================================================
// Shared Entry Builder
// ============================================================================

function makeEntry(
  classPath: string,
  type: 'method' | 'field',
  name: string,
  descriptor: string,
  access: 'public' | 'protected' | 'default' | 'private' | '',
  isStatic: boolean
): CsvEntry {
  return {
    class: classPath,
    type,
    name,
    desc: descriptor,
    access,
    is_static: isStatic ? 'static' : 'non-static',
    sideonly: 'common',
  };
}

// ============================================================================
// Dispatch Function
// ============================================================================

/**
 * Parse a JavaDoc class page and return members.
 */
export function parseJavadocHtml(
  html: string,
  profile: ParserProfile,
  packageName: string,
  className: string
): ParseResult {
  switch (profile) {
    case 'kodevelopment-legacy':
    case 'kodevelopment-old':
    case 'kodevelopment-mid':
      return parseKodevelopmentLegacy(html, packageName, className);
    case 'kodevelopment-modern':
    case 'kodevelopment-latest':
      return parseKodevelopmentModern(html, packageName, className);
    case 'goodbird':
      return parseGoodbird(html, packageName, className);
    default:
      return { members: [] };
  }
}

/**
 * Parse a package summary page and return list of class names with hrefs.
 */
export function parsePackageSummary(html: string, profile: ParserProfile): Array<{ name: string; href: string }> {
  return parsePackageSummaryLegacy(html);
}

// ============================================================================
// Package Summary Parsers (list of classes in a package)
// ============================================================================

/**
 * Parse package summary for legacy/mid profiles.
 * Returns class names and their href links.
 */
function parsePackageSummaryLegacy(html: string): Array<{ name: string; href: string }> {
  const classes: Array<{ name: string; href: string }> = [];

  // Match links to class HTML files: <a href="ClassName.html" title="...">
  // or <a href="ClassName.html">ClassName</a>
  const linkRe = /<a\s+href="([^"]*?\.html)"[^>]*>([^<]+)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const href = m[1];
    const name = textContent(m[2]).trim();
    // Skip navigation/frame links
    if (name && !href.includes('package-') && !href.includes('index') &&
        !href.includes('overview') && !name.includes('Frames') && !name.includes('All Classes')) {
      classes.push({ name, href });
    }
  }

  return classes;
}

// ============================================================================
// kodevelopment-legacy (1.7.x — JDK 8 JavaDoc)
// ============================================================================

function parseKodevelopmentLegacy(html: string, packageName: string, className: string): ParseResult {
  const classPath = packageName + '/' + className;
  const members: CsvEntry[] = [];

  // Always parse method summary table to catch methods missing from detail section
  // Detail <pre> blocks take priority, so we parse summary first, then detail overwrites
  const summaryMembers: CsvEntry[] = [];
  parseMethodSummaryTableLegacy(html, classPath, packageName, summaryMembers);

  // Parse detail sections (<pre> blocks) — single pass for both methods and fields
  parseMemberDetailLegacy(html, classPath, packageName, members);

  // Merge: add summary methods that aren't already in detail results
  const detailNames = new Set(members.map(m => m.name));
  for (const m of summaryMembers) {
    if (!detailNames.has(m.name)) {
      members.push(m);
    }
  }

  return { members };
}

/**
 * Strip Java modifiers from a text string.
 */
function stripModifiers(text: string, extra: string[] = []): string {
  const base = ['public', 'protected', 'private', 'static', 'abstract', 'final', 'native', 'synchronized', 'default'];
  let result = text;
  for (const mod of [...base, ...extra]) {
    result = result.replace(new RegExp(`\\b${mod}\\b`, 'g'), '');
  }
  return result.trim();
}

/**
 * Parse method and field detail sections from legacy JavaDoc <pre> blocks.
 * Single-pass scan that classifies each block as method (has parentheses) or field.
 */
function parseMemberDetailLegacy(html: string, classPath: string, packageName: string, members: CsvEntry[]): void {
  const blockRe = /<a\s+(?:name|id)="([^"]*?)"[^>]*>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null) {
    const anchorName = m[1];
    const preContent = m[2];

    // Skip section-level anchors
    if (anchorName.endsWith('.detail') || anchorName.endsWith('.summary')) continue;
    if (anchorName.startsWith('navbar.') || anchorName.startsWith('skip.')) continue;
    if (anchorName.startsWith('methods.inherited') || anchorName.startsWith('fields.inherited')) continue;

    const rawText = normalizeWs(textContent(preContent));
    if (!rawText || rawText.length < 3) continue;

    const isStatic = /\bstatic\b/.test(rawText);
    const access = detectAccess(rawText);

    if (rawText.includes('(')) {
      // ── Method ──
      const cleaned = stripModifiers(rawText);
      const openParen = cleaned.indexOf('(');
      if (openParen === -1) continue;

      const beforeParen = cleaned.substring(0, openParen).trim();
      const paramsStr = cleaned.substring(openParen + 1).replace(/\)\s*$/, '').trim();

      const parts = beforeParen.split(/\s+/);
      let returnType: string;
      let methodName: string;

      if (parts.length >= 2) {
        returnType = parts.slice(0, -1).join(' ');
        methodName = parts[parts.length - 1];
      } else {
        // Constructor or single word — extract name before first dash in anchor
        const dashIdx = anchorName.indexOf('-');
        methodName = parts[0] || (dashIdx >= 0 ? anchorName.substring(0, dashIdx) : anchorName);
        returnType = 'void';
      }

      // Skip constructors (methodName matches class name)
      const simpleClassName = classPath.split('/').pop() || '';
      if (methodName === simpleClassName) continue;

      const paramTypes = parseParamTypes(paramsStr);
      const descriptor = buildMethodDescriptor(returnType, paramTypes, packageName);
      members.push(makeEntry(classPath, 'method', methodName, descriptor, access, isStatic));
    } else {
      // ── Field ──
      const cleaned = stripModifiers(rawText, ['transient', 'volatile']);
      const parts = cleaned.split(/\s+/);
      if (parts.length >= 2) {
        const fieldType = parts[0];
        const fieldName = parts[1];
        const descriptor = javaTypeToDescriptor(fieldType, packageName);
        members.push(makeEntry(classPath, 'field', fieldName, descriptor, access, isStatic));
      }
    }
  }
}

/**
 * Fallback parser for legacy JavaDoc: parse method summary table.
 * Used when <pre> blocks are missing for methods (some 1.11- pages).
 * The table has class "memberSummary" with columns: return type, name and parameters.
 */
function parseMethodSummaryTableLegacy(html: string, classPath: string, packageName: string, members: CsvEntry[]): void {
  // Find ALL memberSummary tables (there may be separate ones for constructors, methods, fields)
  const tables = [...html.matchAll(/<table\s+class="memberSummary"[^>]*>([\s\S]*?)<\/table>/gi)];
  if (tables.length === 0) return;

  for (const tableMatch of tables) {
    const tableContent = tableMatch[1];

    // Parse rows: each <tr> has <td> cells for modifiers/return type, name+params
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let m: RegExpExecArray | null;

    while ((m = rowRe.exec(tableContent)) !== null) {
      const rowHtml = m[1];

      // Get all <td> cells
      const cells: string[] = [];
      const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRe.exec(rowHtml)) !== null) {
        cells.push(cellMatch[1]);
      }

      if (cells.length < 2) continue;

      // First cell: return type (for methods) or field type
      const firstCell = textContent(cells[0]).trim();
      // Second cell: name with possible params
      const secondCell = cells[1];

      // Extract the anchor/link text for the name
      const nameMatch = secondCell.match(/<a[^>]*>([^<]+)<\/a>/);
      if (!nameMatch) continue;

      const memberName = nameMatch[1].trim();
      if (!memberName) continue;

      // Skip constructors (name matches class name)
      const simpleClassName = classPath.split('/').pop() || '';
      if (memberName === simpleClassName) continue;

      // Check if it has parameters (method) by looking for parentheses in the cell
      const fullSecondText = textContent(secondCell);
      const hasParen = fullSecondText.includes('(');

      // Detect static from first cell
      const isStatic = /\bstatic\b/.test(firstCell) || /\bstatic\b/.test(textContent(rowHtml));
      const access = detectAccess(textContent(rowHtml));

      if (hasParen) {
        // Method
        const returnType = firstCell || 'void';

        // Try to extract parameter types from the text
        const paramMatch = fullSecondText.match(/\(([^)]*)\)/);
        const paramTypes = paramMatch ? parseParamTypes(paramMatch[1]) : [];

        const descriptor = buildMethodDescriptor(returnType, paramTypes, packageName);
        members.push(makeEntry(classPath, 'method', memberName, descriptor, access, isStatic));
      } else {
        // Field
        const fieldType = firstCell;
        if (fieldType) {
          const descriptor = javaTypeToDescriptor(fieldType, packageName);
          members.push(makeEntry(classPath, 'field', memberName, descriptor, access, isStatic));
        }
      }
    }
  }
}

// ============================================================================
// kodevelopment-modern (1.12.x+ — HTML5 JavaDoc)
// ============================================================================

function parseKodevelopmentModern(html: string, packageName: string, className: string): ParseResult {
  const classPath = packageName + '/' + className;
  const members: CsvEntry[] = [];

  // Parse method and field detail sections (single function handles both)
  parseMemberDetailModern(html, classPath, packageName, members);

  return { members };
}

/**
 * Parse method and field detail from modern JavaDoc member-signature divs.
 * Single-pass scan that classifies each signature as method or field, with a second
 * pass to catch any fields that were missed by the section-based heuristic.
 */
function parseMemberDetailModern(html: string, classPath: string, packageName: string, members: CsvEntry[]): void {
  const sigRe = /<div\s+class="member-signature"[^>]*>([\s\S]*?)<\/div>/gi;
  let m: RegExpExecArray | null;

  // First pass: classify by section context (method-detail vs field-detail)
  while ((m = sigRe.exec(html)) !== null) {
    const sigHtml = m[1];

    const beforeSig = html.substring(Math.max(0, m.index - 3000), m.index);
    const lastMethodDetail = beforeSig.lastIndexOf('method-detail');
    const lastFieldDetail = beforeSig.lastIndexOf('field-detail');
    const isInMethodSection = lastMethodDetail > lastFieldDetail;

    const memberName = extractMemberName(sigHtml);
    if (!memberName) continue;

    const returnTypeSpan = sigHtml.match(/<span\s+class="return-type"[^>]*>([\s\S]*?)<\/span>/i);
    const paramsSpan = sigHtml.match(/<span\s+class="parameters"[^>]*>([\s\S]*?)<\/span>/i);
    const hasParen = sigHtml.includes('(');

    const isStatic = /\bstatic\b/.test(sigHtml);
    const access = detectAccess(textContent(sigHtml));

    if (paramsSpan || hasParen) {
      // Method
      let returnType = returnTypeSpan ? textContent(returnTypeSpan[1]).trim() : 'void';
      let paramTypes: string[] = [];

      if (paramsSpan) {
        const paramText = textContent(paramsSpan[1]);
        paramTypes = parseParamTypes(paramText);
      }

      const descriptor = buildMethodDescriptor(returnType, paramTypes, packageName);
      members.push(makeEntry(classPath, 'method', memberName, descriptor, access, isStatic));
    } else if (returnTypeSpan && isInMethodSection) {
      // Method with no params (like getter)
      const returnType = textContent(returnTypeSpan[1]).trim();
      const descriptor = buildMethodDescriptor(returnType, [], packageName);
      members.push(makeEntry(classPath, 'method', memberName, descriptor, access, isStatic));
    } else if (returnTypeSpan) {
      // Field
      const fieldType = textContent(returnTypeSpan[1]).trim();
      const descriptor = javaTypeToDescriptor(fieldType, packageName);
      members.push(makeEntry(classPath, 'field', memberName, descriptor, access, isStatic));
    }
  }

  // Second pass: catch any fields missed by section heuristic (safety net)
  const existingNames = new Set(members.map(e => e.name));
  sigRe.lastIndex = 0;
  while ((m = sigRe.exec(html)) !== null) {
    const sigHtml = m[1];
    const memberName = extractMemberName(sigHtml);
    if (!memberName) continue;
    if (existingNames.has(memberName)) continue;

    if (sigHtml.includes('<span class="parameters"')) continue;
    if (sigHtml.includes('(')) continue;

    const returnTypeSpan = sigHtml.match(/<span\s+class="return-type"[^>]*>([\s\S]*?)<\/span>/i);
    if (!returnTypeSpan) continue;

    const isStatic = /\bstatic\b/.test(sigHtml);
    const access = detectAccess(textContent(sigHtml));
    const fieldType = textContent(returnTypeSpan[1]).trim();
    const descriptor = javaTypeToDescriptor(fieldType, packageName);

    members.push(makeEntry(classPath, 'field', memberName, descriptor, access, isStatic));
    existingNames.add(memberName);
  }

  // Fallback: try <pre> blocks if no member-signature results
  if (members.length === 0) {
    parseMemberDetailLegacy(html, classPath, packageName, members);
  }
}

// ============================================================================
// goodbird (1.19.2+ — Div-based layout)
// ============================================================================

function parseGoodbird(html: string, packageName: string, className: string): ParseResult {
  const classPath = packageName + '/' + className;
  const members: CsvEntry[] = [];

  // Parse member signatures — goodbird uses .member-signature with .element-name
  parseGoodbirdMembers(html, classPath, packageName, members);

  return { members };
}

function parseGoodbirdMembers(html: string, classPath: string, packageName: string, members: CsvEntry[]): void {
  // Goodbird uses <div class="member-signature"> with <span class="element-name">
  const sigRe = /<div\s+class="member-signature"[^>]*>([\s\S]*?)<\/div>/gi;
  let m: RegExpExecArray | null;

  while ((m = sigRe.exec(html)) !== null) {
    const sigHtml = m[1];

    // goodbird uses .element-name instead of .member-name
    const memberName = extractMemberName(sigHtml);
    if (!memberName) continue;

    // goodbird may use <wbr> tags
    const cleanSig = sigHtml.replace(/<wbr\s*\/?>/gi, '');

    const paramsSpan = cleanSig.match(/<span\s+class="parameters"[^>]*>([\s\S]*?)<\/span>/i);
    const returnTypeSpan = cleanSig.match(/<span\s+class="return-type"[^>]*>([\s\S]*?)<\/span>/i);

    const isStatic = /\bstatic\b/.test(cleanSig);
    const access = detectAccess(textContent(cleanSig));

    if (paramsSpan || cleanSig.includes('(')) {
      // Method
      let returnType = returnTypeSpan ? textContent(returnTypeSpan[1]).trim() : 'void';
      let paramTypes: string[] = [];

      if (paramsSpan) {
        const paramText = textContent(paramsSpan[1]);
        paramTypes = parseParamTypes(paramText);
      }

      const descriptor = buildMethodDescriptor(returnType, paramTypes, packageName);
      members.push(makeEntry(classPath, 'method', memberName, descriptor, access, isStatic));
    } else if (returnTypeSpan) {
      // Field
      const fieldType = textContent(returnTypeSpan[1]).trim();
      const descriptor = javaTypeToDescriptor(fieldType, packageName);
      members.push(makeEntry(classPath, 'field', memberName, descriptor, access, isStatic));
    }
  }

  // Fallback: try standard method/field detail parsing if no results
  if (members.length === 0) {
    parseMemberDetailLegacy(html, classPath, packageName, members);
    // Also try modern
    if (members.length === 0) {
      parseMemberDetailModern(html, classPath, packageName, members);
    }
  }
}

// ============================================================================
// Shared Parsing Utilities
// ============================================================================

/**
 * Extract the member name from a member-signature HTML snippet.
 * Supports "element-name", "member-name", and "member-name-link" class names.
 */
function extractMemberName(sigHtml: string): string | null {
  const match = sigHtml.match(/<span\s+class="element-name"[^>]*>([\s\S]*?)<\/span>/i)
             || sigHtml.match(/<span\s+class="member-name(?:-link)?"[^>]*>([\s\S]*?)<\/span>/i);
  return match ? textContent(match[1]).trim() : null;
}

/**
 * Detect access modifier from a text string.
 * For web-fetched JavaDoc, defaults to 'public' since only public API is exposed.
 */
function detectAccess(text: string): 'public' | 'protected' | 'default' | 'private' | '' {
  if (/\bpublic\b/.test(text)) return 'public';
  if (/\bprotected\b/.test(text)) return 'protected';
  if (/\bprivate\b/.test(text)) return 'private';
  // Web-fetched JavaDoc only exposes public API — default to 'public'
  return 'public';
}

/**
 * Parse parameter types from a parameter list string.
 * Handles: "int x, String y, List&lt;String&gt; z"
 * Returns: ["int", "String", "List<String>"]
 */
function parseParamTypes(paramsStr: string): string[] {
  if (!paramsStr || paramsStr.trim() === '') return [];

  const types: string[] = [];
  let depth = 0; // track generic depth
  let current = '';

  for (const ch of paramsStr) {
    if (ch === '<') {
      depth++;
      current += ch;
    } else if (ch === '>') {
      depth--;
      current += ch;
    } else if (ch === ',' && depth === 0) {
      const t = extractType(current.trim());
      if (t) types.push(t);
      current = '';
    } else {
      current += ch;
    }
  }

  const t = extractType(current.trim());
  if (t) types.push(t);

  return types;
}

/**
 * Extract type from a "type paramName" or just "type" string.
 */
function extractType(s: string): string {
  if (!s) return '';
  // Remove annotations like @Nullable
  s = s.replace(/@\w+(\([^)]*\))?\s*/g, '').trim();
  // Split on whitespace — first part is type, rest is param name
  const parts = s.split(/\s+/);
  return parts[0] || '';
}

// ============================================================================
// Overview Tree Parser (for hierarchy from overview-tree.html)
// ============================================================================

/**
 * Find the matching closing tag for an opening tag at the given position.
 * Returns the index after the closing tag.
 */
function findMatchingClose(html: string, openTag: string, closeTag: string, startPos: number): number {
  let depth = 1;
  let pos = startPos;
  while (pos < html.length && depth > 0) {
    const nextOpen = html.indexOf(openTag, pos);
    const nextClose = html.indexOf(closeTag, pos);
    if (nextClose === -1) return html.length; // no more close tags
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++;
      pos = nextOpen + openTag.length;
    } else {
      depth--;
      if (depth === 0) return nextClose + closeTag.length;
      pos = nextClose + closeTag.length;
    }
  }
  return pos;
}

/**
 * Extract the class path from an <li> element.
 * Prefers the <a> href path (which has correct slash/dot distinction),
 * falls back to full text content (like java.lang.Object).
 *
 * Handles two JavaDoc styles for external classes:
 *   - Legacy:     <li>java.lang.Object</li>
 *   - Modern:     <li>java.lang.<a href="...">Object</a></li>
 *
 * Strips annotations like "(implements ...)" or "(extends ...)" from text.
 */
function extractClassPathFromLi(liInner: string): string | null {
  // Get the text before the first nested <ul>
  const ulIdx = liInner.indexOf('<ul');
  const textPart = ulIdx >= 0 ? liInner.substring(0, ulIdx) : liInner;

  // Try to extract from <a href="..."> — the href has the correct path format
  const hrefMatch = textPart.match(/<a[^>]*href="(?:[^"]*\/)?(noppes\/npcs\/[^"]*?)\.html"/);
  if (hrefMatch) {
    // Convert "noppes/npcs/api/event/BlockEvent.BreakEvent" → "noppes/npcs/api/event/BlockEvent$BreakEvent"
    return hrefMatch[1].replace(/\./g, '$');
  }

  // Extract full text content (including plain text before <a> and text inside <a>)
  // This correctly handles "java.lang.<a>Object</a>" → "java.lang.Object"
  let raw = textPart.replace(/<[^>]*>/g, '');
  const name = decodeHtmlEntities(raw).trim();
  if (!name) return null;
  // Strip annotations like "(implements net.minecraft.command.ICommand)" or "(extends ...)"
  const cleanName = name.replace(/\s*\(.*\)\s*$/, '').trim();
  if (!cleanName) return null;
  // Convert dots to slashes (for plain text class names like java.lang.Object)
  return cleanName.replace(/\./g, '/');
}

/**
 * Parse the overview-tree.html page to extract the complete class hierarchy
 * as a recursive tree structure (acyclic parent→children map).
 *
 * Returns HierarchyTree where each key is a class/interface path and its value
 * is the subtree of its direct children.
 * Example: { "java/lang/Object": { "noppes/npcs/api/NpcAPI": {} } }
 *
 * Includes ALL classes (both CNPC and external) to preserve the full tree.
 *
 * Parsing strategy: locate the <h2> headers "Class Hierarchy" and
 * "Interface Hierarchy", then parse the <ul> block that follows each header.
 * This works across all JavaDoc versions (legacy JDK 8, modern JDK 15/17).
 */
export function parseOverviewTree(html: string): HierarchyTree {
  const result: HierarchyTree = {};

  /**
   * Parse a <ul> content string recursively, returning a subtree.
   * Each <li> becomes a key whose value is the subtree of its nested <ul> children.
   */
  function parseUlContent(content: string): HierarchyTree {
    const node: HierarchyTree = {};
    let pos = 0;
    while (pos < content.length) {
      const liIdx = content.indexOf('<li', pos);
      if (liIdx === -1) break;

      const liContentStart = content.indexOf('>', liIdx) + 1;
      if (liContentStart <= 0) break;

      const liEnd = findMatchingClose(content, '<li', '</li>', liContentStart);
      const liInner = content.substring(liContentStart, liEnd - '</li>'.length);

      const classPath = extractClassPathFromLi(liInner);
      if (classPath) {
        // Check for nested <ul> (children)
        const nestedUlIdx = liInner.indexOf('<ul');
        if (nestedUlIdx !== -1) {
          const nestedUlStart = liInner.indexOf('>', nestedUlIdx) + 1;
          if (nestedUlStart > 0) {
            node[classPath] = parseUlContent(liInner.substring(nestedUlStart));
          } else {
            node[classPath] = {};
          }
        } else {
          node[classPath] = {};
        }
      }

      pos = liEnd;
    }
    return node;
  }

  // Find the first <ul>...</ul> block starting after `startPos` and return its
  // inner content (between <ul...> and </ul>) plus the position after </ul>.
  function findNextUlBlock(startPos: number): { inner: string; endPos: number } | null {
    const ulIdx = html.indexOf('<ul', startPos);
    if (ulIdx === -1) return null;

    // Find the closing ">" of the <ul> tag (may have attributes)
    const gtIdx = html.indexOf('>', ulIdx);
    if (gtIdx === -1) return null;
    const contentStart = gtIdx + 1;

    const ulEnd = findMatchingClose(html, '<ul', '</ul>', contentStart);
    const inner = html.substring(contentStart, ulEnd - '</ul>'.length);
    return { inner, endPos: ulEnd };
  }

  // Locate <h2> headers for "Class Hierarchy" and "Interface Hierarchy".
  // The header format is: <h2 title="Class Hierarchy">Class Hierarchy</h2>
  // (or just <h2>Class Hierarchy</h2> in older JDK layouts).
  // After each header, the immediately following <ul> is the hierarchy tree.

  // Use regex to find all <h2...>...Class/Interface Hierarchy...</h2> positions
  const headerRegex = /<h2[^>]*>\s*(Class Hierarchy|Interface Hierarchy)\s*<\/h2>/gi;
  let headerMatch: RegExpExecArray | null;

  while ((headerMatch = headerRegex.exec(html)) !== null) {
    const afterHeader = headerMatch.index + headerMatch[0].length;

    const ulBlock = findNextUlBlock(afterHeader);
    if (ulBlock) {
      const subtree = parseUlContent(ulBlock.inner);
      // Merge subtree roots into result (Class Hierarchy and Interface Hierarchy
      // are separate forests that share the same top-level map)
      for (const key in subtree) {
        result[key] = subtree[key];
      }
    }
  }

  return result;
}
