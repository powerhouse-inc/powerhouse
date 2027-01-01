import ts from "typescript-5.9";
import { type IndexSourceGraph, isConstant } from "./source-graph.js";

// Only static imports and re-exports complete before the importing
// module's body. A cycle does not establish an order between its members.
export function sourceOrder(graph: IndexSourceGraph) {
  const edges = new Map<ts.SourceFile, ts.SourceFile[]>();
  function imports(file: ts.SourceFile) {
    const known = edges.get(file);
    if (known) return known;
    const result: ts.SourceFile[] = [];
    const deps = graph.imports.get(file.fileName);
    if (deps)
      for (const node of file.statements) {
        if (
          !(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ||
          (ts.isExportDeclaration(node)
            ? node.isTypeOnly
            : node.importClause?.isTypeOnly) ||
          !node.moduleSpecifier ||
          !ts.isStringLiteralLike(node.moduleSpecifier)
        )
          continue;
        const path = deps.get(node.moduleSpecifier.text);
        const imported = path && graph.program.getSourceFile(path);
        if (imported) result.push(imported);
      }
    edges.set(file, result);
    return result;
  }
  function dependsOn(start: ts.SourceFile, dependency: ts.SourceFile) {
    const pending = new Set([start]);
    for (const file of pending) {
      for (const other of imports(file)) {
        if (other === dependency) return true;
        pending.add(other);
      }
    }
    return false;
  }

  // A wrapper's declaration can precede its calls. Only use their order
  // when all references are direct invocations of that local binding.
  return function precedes(write: ts.Node, read: ts.Node) {
    const source = write.getSourceFile();
    const pending = new Set([read]);
    let reached = false;
    for (const use of pending) {
      const fn = ts.findAncestor(use.parent, ts.isFunctionLike);
      if (!fn) {
        const target = use.getSourceFile();
        if (
          source === target
            ? write.end > use.pos
            : !dependsOn(target, source) || dependsOn(source, target)
        )
          return false;
        reached = true;
        continue;
      }
      if (
        pending.size > 64 ||
        !ts.isVariableDeclaration(fn.parent) ||
        !ts.isIdentifier(fn.parent.name) ||
        !isConstant(fn.parent) ||
        !ts.isVariableStatement(fn.parent.parent.parent) ||
        fn.parent.parent.parent.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        )
      )
        return false;
      const uses = graph.localUses(fn.parent);
      if (!uses.length) return false;
      for (const ref of uses) {
        if (!ts.isCallExpression(ref.parent) || ref.parent.expression !== ref)
          return false;
        pending.add(ref.parent);
      }
    }
    return reached;
  };
}
