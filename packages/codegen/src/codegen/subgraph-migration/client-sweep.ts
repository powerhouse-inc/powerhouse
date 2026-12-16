/** Finds the reactorClient uses the client rewrite does not reach. */
import { Node, type SourceFile, SyntaxKind } from "ts-morph";
import { REACTOR_API_PACKAGE } from "@powerhousedao/shared/clis";
import { instanceTest } from "./request-clients.js";

/**
 * Each read of `reactorClient` in `final`, or object property that supplies
 * one, as `path:line`. Leaves out the subgraph class's reads through its
 * instance, which the rewrite settles or reports itself, and marks the lines
 * in the kept factory, which the subgraph no longer calls.
 */
export function remainingClientReads(
  final: ReadonlyMap<string, SourceFile>,
  indexPath: string,
  className: string,
  keptFactory?: { readonly path: string; readonly factory: string },
): string[] {
  const found: string[] = [];
  for (const [path, file] of final) {
    const cls = path === indexPath ? file.getClass(className) : undefined;
    const instance = cls === undefined ? undefined : instanceTest(cls);
    const factory =
      path === keptFactory?.path
        ? (file.getFunction(keptFactory.factory) ??
          file.getVariableDeclaration(keptFactory.factory))
        : undefined;
    for (const node of file.getDescendants()) {
      if (!readsClient(node)) continue;
      const where = `${path}:${node.getStartLineNumber()}`;
      if (factory !== undefined && node.getAncestors().includes(factory)) {
        found.push(
          `${where}, in ${keptFactory!.factory}, which the subgraph no longer calls`,
        );
        continue;
      }
      if (
        instance !== undefined &&
        Node.isPropertyAccessExpression(node) &&
        instance(node.getExpression())
      ) {
        continue;
      }
      found.push(where);
    }
  }
  return [...new Set(found)];
}

/**
 * Each call in the subgraph class that hands the instance to a function
 * imported from outside the subgraph's folder, which the conversion does not
 * read, as `path:line passes it to name from specifier`.
 */
export function handedOutside(
  final: ReadonlyMap<string, SourceFile>,
  indexPath: string,
  className: string,
): string[] {
  const cls = final.get(indexPath)?.getClass(className);
  if (cls === undefined) return [];
  const instance = instanceTest(cls);
  const found: string[] = [];
  // The instance itself, or an object literal holding it, as an argument.
  const hands = (argument: Node) =>
    instance(argument) ||
    (Node.isObjectLiteralExpression(argument) &&
      argument
        .getProperties()
        .some(
          (property) =>
            (Node.isPropertyAssignment(property) &&
              instance(property.getInitializerOrThrow())) ||
            (Node.isShorthandPropertyAssignment(property) &&
              instance(property.getNameNode())),
        ));
  for (const call of [
    ...cls.getDescendantsOfKind(SyntaxKind.CallExpression),
    ...cls.getDescendantsOfKind(SyntaxKind.NewExpression),
  ]) {
    if (!(call.getArguments() as Node[]).some(hands)) continue;
    const callee = call.getExpression();
    const root = Node.isPropertyAccessExpression(callee)
      ? callee.getExpression()
      : callee;
    if (!Node.isIdentifier(root)) continue;
    const specifier = root
      .getSymbol()
      ?.getDeclarations()
      .map((declaration) =>
        declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration),
      )
      .find((declaration) => declaration !== undefined)
      ?.getModuleSpecifierValue();
    if (
      specifier === undefined ||
      specifier.startsWith("./") ||
      specifier === REACTOR_API_PACKAGE
    ) {
      continue;
    }
    found.push(
      `${indexPath}:${call.getStartLineNumber()} passes it to ${callee.getText()} from ${specifier}`,
    );
  }
  return [...new Set(found)];
}

function readsClient(node: Node): boolean {
  if (Node.isPropertyAccessExpression(node)) {
    return node.getName() === "reactorClient";
  }
  if (Node.isElementAccessExpression(node)) {
    const key = node.getArgumentExpression();
    return (
      key !== undefined &&
      (Node.isStringLiteral(key) ||
        Node.isNoSubstitutionTemplateLiteral(key)) &&
      key.getLiteralValue() === "reactorClient"
    );
  }
  if (
    Node.isPropertyAssignment(node) ||
    Node.isShorthandPropertyAssignment(node)
  ) {
    const key = node.getNameNode();
    return (
      (Node.isIdentifier(key) || Node.isStringLiteral(key)) &&
      (Node.isStringLiteral(key) ? key.getLiteralValue() : key.getText()) ===
        "reactorClient"
    );
  }
  if (Node.isBindingElement(node)) {
    const key = node.getPropertyNameNode() ?? node.getNameNode();
    return (
      node.getParent().getKind() === SyntaxKind.ObjectBindingPattern &&
      (Node.isIdentifier(key) || Node.isStringLiteral(key)) &&
      (Node.isStringLiteral(key) ? key.getLiteralValue() : key.getText()) ===
        "reactorClient"
    );
  }
  return false;
}
