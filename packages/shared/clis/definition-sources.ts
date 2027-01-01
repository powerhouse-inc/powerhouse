import type { DefinitionSource } from "../document-model/definition-types.js";

export type { DefinitionSource };

/**
 * The extensions a definition source may have. Hosts evaluate
 * every source as an ES module.
 */
export const DEFINITION_SOURCE_EXTENSION = /\.(?:[jt]sx?|m[jt]s)$/;

/** A CommonJS module, which cannot be a definition source. */
export const COMMONJS_DEFINITION_SOURCE = /\.c[jt]s$/;

/** How to make a CommonJS module a definition source. */
export const COMMONJS_DEFINITION_SOURCE_REPAIR =
  "Rename the module to .ts, .mts, .js or .mjs and declare its definitions with ES module exports.";

/**
 * The entry file names a `defineDocumentModel` model directory may use,
 * in the order a reader lists them. A directory with more than one is
 * ambiguous.
 */
export const DOCUMENT_MODEL_ENTRY_FILES = [
  "index.ts",
  "index.mts",
  "index.tsx",
  "index.js",
  "index.mjs",
  "index.jsx",
] as const;

/** Public entry points for the document model factories, in lookup order. */
export const MODEL_FACTORY_ENTRIES = [
  "document-model",
  "document-model/core",
  "@powerhousedao/shared/definition",
] as const;

/** Generated package entries and the models barrel each can re-export. */
const CODEGEN_BANNER = "This file is auto-generated and updated by codegen";

export const MODEL_PACKAGE_ENTRIES = [
  ["index.ts", "./document-models/index.js"],
  ["reactor/index.ts", "../document-models/index.js"],
] as const;

/** An example or string in authored code does not transfer ownership to codegen. */
export function hasCodegenBanner(source: string): boolean {
  const comments = /\s*(?:\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)/gy;
  for (
    let match = comments.exec(source);
    match;
    match = comments.exec(source)
  ) {
    if (match[0].includes(CODEGEN_BANNER)) return true;
  }
  return false;
}
