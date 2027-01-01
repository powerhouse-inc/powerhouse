import { fileExistsSync, isDirectory } from "@powerhousedao/shared/clis";
import {
  DocumentModelGlobalStateSchema,
  type DocumentModelGlobalState,
} from "@powerhousedao/shared/document-model";
import { type Dirent } from "fs";
import { loadJsonFileSync } from "load-json-file";
import path from "path";
import {
  conditional,
  constant,
  filter,
  find,
  flatMap,
  isDefined,
  isIncludedIn,
  isStrictEqual,
  isString,
  map,
  pipe,
} from "remeda";
import type { SourceFile } from "ts-morph";
import { SyntaxKind } from "ts-morph";

export function getVariableDeclarationByTypeName(
  sourceFile: SourceFile,
  typeName: string,
) {
  const declaration = sourceFile.getVariableDeclaration((declaration) => {
    // First try matching the type annotation text (more reliable when types
    // can't be fully resolved, e.g. in external projects with linked deps)
    const annotation =
      declaration.getTypeNode() ??
      declaration
        .getInitializerIfKind(SyntaxKind.SatisfiesExpression)
        ?.getTypeNode();
    if (annotation?.getText().includes(typeName)) return true;
    // Fall back to resolved type text
    return declaration.getType().getText().includes(typeName);
  });
  return declaration;
}

// A generated model's public value can follow another variable whose type
// mentions the model, for example Partial<DocumentModelModule<...>>.
// Prefer the declaration of the model itself over a substring match.
export function getModelBinding(
  file: SourceFile,
  kind: "DocumentModel" | "UpgradeManifest",
) {
  const direct = file.getVariableDeclaration((variable) => {
    const type =
      variable.getTypeNode() ??
      variable
        .getInitializerIfKind(SyntaxKind.SatisfiesExpression)
        ?.getTypeNode();
    if (!type || !type.isKind(SyntaxKind.TypeReference)) return false;
    const target = type.getTypeName();
    const name = target.isKind(SyntaxKind.QualifiedName)
      ? target.getRight().getText()
      : target.getText();
    return (
      name === kind ||
      (kind === "DocumentModel" && name === "DocumentModelModule")
    );
  });
  return direct ?? getVariableDeclarationByTypeName(file, kind);
}

export function getProperyAssignmentByName(
  sourceFile: SourceFile | undefined,
  propertyName: string,
) {
  if (!isDefined(sourceFile)) return undefined;

  return find(
    sourceFile.getDescendantsOfKind(SyntaxKind.PropertyAssignment),
    (assignment) => isStrictEqual(assignment.getName(), propertyName),
  );
}

export function getStringPropertyValue(
  sourceFile: SourceFile | undefined,
  propertyName: string,
) {
  return getProperyAssignmentByName(sourceFile, propertyName)
    ?.getFirstDescendantByKind(SyntaxKind.StringLiteral)
    ?.getLiteralValue();
}

export function getStringArrayPropertyElements(
  sourceFile: SourceFile | undefined,
  propertyName: string,
) {
  return pipe(
    getProperyAssignmentByName(sourceFile, propertyName)
      ?.getFirstDescendantByKind(SyntaxKind.ArrayLiteralExpression)
      ?.getElements() ?? [],
    map((element) =>
      element.asKind(SyntaxKind.StringLiteral)?.getLiteralValue(),
    ),
    filter(isString),
  );
}

export function getBooleanPropertyValue(
  sourceFile: SourceFile | undefined,
  propertyName: string,
  fallback?: boolean,
) {
  return pipe(
    getProperyAssignmentByName(sourceFile, propertyName)?.getDescendants() ??
      [],
    map((descendant) => descendant.getKind()),
    conditional(
      [(kinds) => isIncludedIn(SyntaxKind.TrueKeyword, kinds), constant(true)],
      [
        (kinds) => isIncludedIn(SyntaxKind.FalseKeyword, kinds),
        constant(false),
      ],
      constant(fallback),
    ),
  );
}

export function loadDocumentModelInDir(
  dirent: Dirent | undefined,
): DocumentModelGlobalState | undefined {
  if (!isDirectory(dirent)) return undefined;

  const specPath = path.join(
    dirent.parentPath,
    `${dirent.name}/${dirent.name}.json`,
  );
  return loadDocumentModelSpec(specPath);
}

export function loadDocumentModelSpec(
  specPath: string,
): DocumentModelGlobalState | undefined {
  if (!fileExistsSync(specPath)) return undefined;
  const parseResult = pipe(specPath, loadJsonFileSync, (stateFile) =>
    DocumentModelGlobalStateSchema().safeParse(stateFile),
  );

  if (!parseResult.success) {
    console.error(parseResult.error);
    return undefined;
  }

  return parseResult.data;
}

export function getAllImportNames(sourceFile: SourceFile | undefined) {
  return pipe(
    sourceFile?.getImportDeclarations() ?? [],
    flatMap((importDeclaration) => importDeclaration.getNamedImports()),
    map((importSpecifier) => importSpecifier.getText()),
  );
}
