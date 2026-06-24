// ============================================================================
// Java Type to JVM Descriptor Converter
// ============================================================================

/**
 * Primitive type mappings to JVM descriptor codes.
 */
const PRIMITIVE_MAP: Record<string, string> = {
  'boolean': 'Z',
  'byte': 'B',
  'char': 'C',
  'short': 'S',
  'int': 'I',
  'long': 'J',
  'float': 'F',
  'double': 'D',
  'void': 'V',
};

/**
 * Well-known fully-qualified class names that are commonly seen in JavaDoc.
 * Maps simple name -> full path with / separator.
 */
const WELL_KNOWN_CLASSES: Record<string, string> = {
  'String': 'java/lang/String',
  'Object': 'java/lang/Object',
  'Class': 'java/lang/Class',
  'List': 'java/util/List',
  'ArrayList': 'java/util/ArrayList',
  'Map': 'java/util/Map',
  'HashMap': 'java/util/HashMap',
  'Set': 'java/util/Set',
  'HashSet': 'java/util/HashSet',
  'Collection': 'java/util/Collection',
  'Iterator': 'java/util/Iterator',
  'Iterable': 'java/util/Iterable',
  'Optional': 'java/util/Optional',
  'File': 'java/io/File',
  'InputStream': 'java/io/InputStream',
  'OutputStream': 'java/io/OutputStream',
  'UUID': 'java/util/UUID',
  'Enum': 'java/lang/Enum',
  'Comparable': 'java/lang/Comparable',
  'Runnable': 'java/lang/Runnable',
  'Number': 'java/lang/Number',
  'Integer': 'java/lang/Integer',
  'Long': 'java/lang/Long',
  'Float': 'java/lang/Float',
  'Double': 'java/lang/Double',
  'Boolean': 'java/lang/Boolean',
  'Byte': 'java/lang/Byte',
  'Short': 'java/lang/Short',
  'Character': 'java/lang/Character',
};

/**
 * Convert a JavaDoc type string to a JVM descriptor.
 *
 * Handles:
 * - Primitives: boolean -> Z, int -> I, etc.
 * - Simple class names: String -> Ljava/lang/String;
 * - Fully qualified names: noppes.npcs.api.entity.IPlayer -> Lnoppes/npcs/api/entity/IPlayer;
 * - Generic types: strips generic parameters (List<String> -> Ljava/util/List;)
 * - Arrays: int[] -> [I, String[] -> [Ljava/lang/String;, int[][] -> [[I
 *
 * When a simple class name (no dots) is not a primitive and not well-known,
 * the packageName is prepended to form the full path.
 *
 * @param typeStr The Java type string from JavaDoc
 * @param packageName Current package context (e.g., "noppes/npcs/api/entity")
 */
export function javaTypeToDescriptor(typeStr: string, packageName?: string): string {
  // Strip whitespace and generic parameters for descriptor purposes
  let t = typeStr.trim();

  // Handle empty or wildcard
  if (!t || t === '?') {
    return 'Ljava/lang/Object;';
  }

  // Strip generics: List<String> -> List, Map<K,V> -> Map
  t = stripGenerics(t);

  // Handle arrays
  let arrayPrefix = '';
  while (t.endsWith('[]')) {
    arrayPrefix += '[';
    t = t.substring(0, t.length - 2);
  }

  // Check primitive
  const prim = PRIMITIVE_MAP[t];
  if (prim) {
    return arrayPrefix + prim;
  }

  // Check if fully qualified (contains dots)
  if (t.includes('.')) {
    return arrayPrefix + 'L' + t.replace(/\./g, '/') + ';';
  }

  // Check well-known classes
  const wellKnown = WELL_KNOWN_CLASSES[t];
  if (wellKnown) {
    return arrayPrefix + 'L' + wellKnown + ';';
  }

  // If packageName is provided, prepend it to form the full path
  if (packageName) {
    return arrayPrefix + 'L' + packageName + '/' + t + ';';
  }

  // Fallback: use simple name (shouldn't normally happen with proper context)
  return arrayPrefix + 'L' + t + ';';
}

/**
 * Strip generic type parameters from a type string.
 * Handles nested generics like Map<String, List<Integer>>
 */
function stripGenerics(typeStr: string): string {
  let depth = 0;
  let result = '';
  for (const ch of typeStr) {
    if (ch === '<') {
      depth++;
    } else if (ch === '>') {
      depth--;
    } else if (depth === 0) {
      result += ch;
    }
  }
  return result.trim();
}

/**
 * Build a full JVM method descriptor from return type and parameter types.
 *
 * @param returnType The Java return type string
 * @param paramTypes Array of Java parameter type strings
 * @param packageName Current package context for class name resolution
 * @returns JVM descriptor like (ILjava/lang/String;)V
 */
export function buildMethodDescriptor(
  returnType: string,
  paramTypes: string[],
  packageName?: string
): string {
  const paramDescs = paramTypes.map(p => javaTypeToDescriptor(p, packageName));
  const returnDesc = javaTypeToDescriptor(returnType, packageName);
  return `(${paramDescs.join('')})${returnDesc}`;
}
