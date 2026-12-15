import { ts } from "ts-morph";

/**
 * Where the stored specification of a legacy document model is read from.
 * `generated` is a model without `<name>.json`: ph generate writes the whole
 * stored model into each `v<N>/gen/document-model.ts` as the `documentModel`
 * literal, so the latest one is read instead. `unreadable` is such a file
 * that exports no `documentModel` of plain data.
 */
export type StoredSpecification =
  | { readonly kind: "stored"; readonly path: string; readonly text: string }
  | { readonly kind: "generated"; readonly path: string; readonly text: string }
  | { readonly kind: "unreadable"; readonly path: string }
  | { readonly kind: "missing"; readonly path: string };

/**
 * @experimental The `<name>.json` text of the legacy document model in
 * `<modelsDir>/<dirName>/`, read from `files` by project-relative path.
 */
export function storedSpecification(
  files: ReadonlyMap<string, string>,
  modelsDir: string,
  dirName: string,
): StoredSpecification {
  const root = `${modelsDir}/${dirName}`;
  const specFile = `${root}/${dirName}.json`;
  const stored = files.get(specFile);
  if (stored !== undefined) {
    return { kind: "stored", path: specFile, text: stored };
  }
  const generated = new RegExp(
    `^${root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/v(\\d+)/gen/document-model\\.ts$`,
  );
  let latest: { version: number; path: string } | undefined;
  for (const path of files.keys()) {
    const version = Number(generated.exec(path)?.[1]);
    if (version > (latest?.version ?? 0)) latest = { version, path };
  }
  if (latest === undefined) return { kind: "missing", path: specFile };
  const value = generatedDocumentModel(latest.path, files.get(latest.path)!);
  return value === undefined
    ? { kind: "unreadable", path: latest.path }
    : { kind: "generated", path: latest.path, text: JSON.stringify(value) };
}

/**
 * The `documentModel` literal a `gen/document-model.ts` exports, or
 * undefined when it exports none of plain data.
 */
export function generatedDocumentModel(path: string, text: string): unknown {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  for (const statement of file.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      )
    ) {
      continue;
    }
    for (const declaration of statement.declarationList.declarations) {
      if (
        ts.isIdentifier(declaration.name) &&
        declaration.name.text === "documentModel" &&
        declaration.initializer !== undefined
      ) {
        const value = plainValue(declaration.initializer);
        return value === UNREADABLE ? undefined : value;
      }
    }
  }
  return undefined;
}

const UNREADABLE = Symbol("unreadable");

/** The value of a literal of plain data, or {@link UNREADABLE}. */
function plainValue(node: ts.Expression): unknown {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    return plainValue(node.expression);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return -Number(node.operand.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(node)) {
    const items: unknown[] = [];
    for (const element of node.elements) {
      const value = plainValue(element);
      if (value === UNREADABLE) return UNREADABLE;
      items.push(value);
    }
    return items;
  }
  if (ts.isObjectLiteralExpression(node)) {
    const entries: [string, unknown][] = [];
    for (const property of node.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
      ) {
        return UNREADABLE;
      }
      const value = plainValue(property.initializer);
      if (value === UNREADABLE) return UNREADABLE;
      entries.push([property.name.text, value]);
    }
    return Object.fromEntries(entries);
  }
  return UNREADABLE;
}
