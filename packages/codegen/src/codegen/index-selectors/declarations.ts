import { ts } from "ts-morph";
import type { SourceGraph } from "./source.js";
import { unwrap, type CompilerInput } from "./source.js";

function method(target: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(target)) return target.name.text;
  if (
    ts.isElementAccessExpression(target) &&
    ts.isStringLiteralLike(target.argumentExpression)
  )
    return target.argumentExpression.text;
}

function owningVersion(
  graph: SourceGraph,
  call: ts.CallExpression,
  input: CompilerInput,
) {
  const target = unwrap(call.expression);
  if (
    !ts.isPropertyAccessExpression(target) &&
    !ts.isElementAccessExpression(target)
  )
    return false;
  const owner = graph.resolve(target.expression);
  if (ts.isObjectLiteralExpression(owner) || ts.isNewExpression(owner))
    return false;
  if (!ts.isCallExpression(owner) || owner.arguments.length === 0) return true;
  const model = graph.resolve(owner.arguments[0]);
  if (!ts.isObjectLiteralExpression(model)) return true;
  const fields = graph.fields(model);
  const id = fields.get("id");
  const version = fields.get("version");
  const type = id && graph.resolve(id);
  const number = version && graph.resolve(version);
  return !(
    (type &&
      ts.isStringLiteralLike(type) &&
      type.text !== input.documentType) ||
    (number &&
      ts.isNumericLiteral(number) &&
      Number(number.text) !== input.version)
  );
}

export function versionEntries(graph: SourceGraph, input: CompilerInput) {
  const entries: ts.CallExpression[] = [];
  function visit(node: ts.Node) {
    if (ts.isFunctionLike(node)) return;
    if (
      ts.isCallExpression(node) &&
      method(unwrap(node.expression)) === "version" &&
      node.arguments.length > 0 &&
      owningVersion(graph, node, input)
    ) {
      const options = graph.resolve(node.arguments[0]);
      if (ts.isObjectLiteralExpression(options)) {
        const indexes = graph.fields(options).get("indexes");
        if (indexes) entries.push(node);
      }
      return;
    }
    ts.forEachChild(node, visit);
  }
  for (const file of graph.program.getSourceFiles()) {
    if (
      !file.isDeclarationFile &&
      !graph.program.isSourceFileFromExternalLibrary(file)
    )
      visit(file);
  }
  return entries;
}
