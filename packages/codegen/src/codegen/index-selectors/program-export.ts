import { ts } from "ts-morph";

const programName = "indexSelectorPrograms";

function bindsPrograms(name: ts.BindingName): boolean {
  if (ts.isIdentifier(name)) return name.text === programName;
  return name.elements.some(
    (element) => ts.isBindingElement(element) && bindsPrograms(element.name),
  );
}

// Look at the local name of an import and the public name of a re-export.
// A reference, a type or a binding in a nested scope does not claim this slot.
function conflicts(statement: ts.Statement): boolean {
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) return false;
    if (clause.name?.text === programName) return true;
    const bindings = clause.namedBindings;
    if (!bindings) return false;
    if (ts.isNamespaceImport(bindings))
      return bindings.name.text === programName;
    return bindings.elements.some(
      (item) => !item.isTypeOnly && item.name.text === programName,
    );
  }
  if (ts.isExportDeclaration(statement)) {
    const clause = statement.exportClause;
    if (!clause || statement.isTypeOnly) return false;
    if (ts.isNamespaceExport(clause)) return clause.name.text === programName;
    return clause.elements.some(
      (item) => !item.isTypeOnly && item.name.text === programName,
    );
  }
  return (
    ts.isDeclarationStatement(statement) &&
    !ts.isTypeAliasDeclaration(statement) &&
    !ts.isInterfaceDeclaration(statement) &&
    !ts.isTypeOnlyImportOrExportDeclaration(statement) &&
    statement.name?.text === programName
  );
}

/** Checking, rebuilding and filling the entry must agree on the one replaceable export. */
export function findSelectorProgramExport(
  file: ts.SourceFile,
): ts.ArrayLiteralExpression | "invalid" | "missing" {
  let placeholder: ts.ArrayLiteralExpression | undefined;
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) {
      if (conflicts(statement)) return "invalid";
      continue;
    }
    const list = statement.declarationList;
    for (const declaration of list.declarations) {
      if (!bindsPrograms(declaration.name)) continue;
      const value = declaration.initializer;
      if (
        placeholder ||
        !ts.isIdentifier(declaration.name) ||
        statement.modifiers?.length !== 1 ||
        statement.modifiers[0].kind !== ts.SyntaxKind.ExportKeyword ||
        !(list.flags & ts.NodeFlags.Const) ||
        (list.flags & ts.NodeFlags.Using) !== 0 ||
        !value ||
        !ts.isArrayLiteralExpression(value) ||
        value.elements.length
      )
        return "invalid";
      placeholder = value;
    }
  }
  return placeholder ?? "missing";
}

export function selectorProgramExport(path: string, source: string) {
  return findSelectorProgramExport(
    ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true),
  );
}
