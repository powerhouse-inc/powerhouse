import ts from "typescript-5.9";
import { type IndexSourceGraph, globalName } from "./source-graph.js";

export type Allocation = ts.NewExpression | ts.CallExpression;

export type CallInputs = {
  fn: ts.SignatureDeclaration;
  args: readonly ts.Expression[];
  receiver?: ts.Expression;
  list?: ts.Expression;
  iteration?: { source: ts.Expression; kind: "iterable" | "method" };
  via?: readonly CallInputs[];
};

export function classOf(graph: IndexSourceGraph, input: ts.Expression) {
  const value = graph.resolve(input);
  if (ts.isClassExpression(value)) return value;
  const declaration = graph.symbol(value)?.valueDeclaration;
  if (declaration && ts.isClassLike(declaration)) return declaration;
}

export function baseOf(owner: ts.ClassLikeDeclaration) {
  return owner.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  )?.types[0]?.expression;
}

export function construction(
  graph: IndexSourceGraph,
  node: Allocation,
  callee: ts.Expression,
) {
  if (ts.isNewExpression(node))
    return { target: callee, prototype: callee, args: node.arguments ?? [] };
  const method = graph.memberAccess(callee);
  if (
    method?.key !== "construct" ||
    globalName(graph, method.receiver) !== "Reflect"
  )
    return;
  const target = node.arguments.at(0);
  if (target)
    return {
      target,
      prototype: node.arguments.at(2) ?? target,
      args: [],
      list: node.arguments.at(1),
    };
}

export type Construction = NonNullable<ReturnType<typeof construction>>;
export type ConstructorArgs = Pick<CallInputs, "args" | "list" | "via">;
export type ConstructorInput = ConstructorArgs & {
  target: ts.Expression;
  base?: { reference: ts.Expression; value: ts.Expression };
};

function superCalls(fn: ts.ConstructorDeclaration) {
  const calls: ts.CallExpression[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.SuperKeyword
    )
      calls.push(node);
    else if (
      !ts.isClassLike(node) &&
      (!ts.isFunctionLike(node) || ts.isArrowFunction(node))
    )
      ts.forEachChild(node, visit);
  }
  if (fn.body) visit(fn.body);
  return calls;
}

// An immediately forwarded rest array still has its original positions.
// After other statements the array may have been changed or reordered.
function constructorArguments(
  graph: IndexSourceGraph,
  args: readonly ts.Expression[],
  list?: ts.Expression,
) {
  const [arg] = args;
  if (!list && args.length === 1 && ts.isSpreadElement(arg)) {
    const parameter = graph.symbol(arg.expression)?.valueDeclaration;
    if (parameter && ts.isParameter(parameter) && parameter.dotDotDotToken) {
      const fn = parameter.parent;
      const body = "body" in fn && fn.body;
      const call = arg.parent;
      if (
        body &&
        ((ts.isCallExpression(call) &&
          call.expression.kind === ts.SyntaxKind.SuperKeyword) ||
          (ts.isNewExpression(call) && ts.isIdentifier(call.expression))) &&
        (body === call ||
          (ts.isBlock(body) && body.statements[0] === call.parent))
      )
        return { args: [], list: arg.expression };
    }
  }
  return { args, list };
}

// A derived class allocates only once. Default constructors forward the
// original arguments. An explicit super call binds new arguments in the
// scope of the derived constructor, preserving that same receiver.
export function constructorSites(
  graph: IndexSourceGraph,
  receiver: Allocation,
  call: ConstructorInput,
  factory: (
    expr: ts.CallExpression,
  ) => { site: CallInputs; result: ts.Expression } | undefined,
  observe: (target: ts.Expression) => void,
) {
  const sites: CallInputs[] = [];
  const lineage: ts.ClassLikeDeclaration[] = [];
  const seen = new Set<ts.Node>();
  const factories = new Set<ts.CallExpression>();
  let incoming: ConstructorArgs[] = [call];
  let target: ts.Expression | undefined = call.target;
  while (target && incoming.length) {
    const resolved = graph.resolve(target);
    observe(resolved);
    const value =
      call.base?.reference === resolved ? call.base.value : resolved;
    // A mixin can return the same class expression for different bases.
    // Keep the factory invocation with the class and resolve its extends
    // parameter from that invocation alone.
    if (ts.isCallExpression(value)) {
      if (factories.has(value)) break;
      factories.add(value);
      seen.clear();
      const mixin = factory(value);
      if (!mixin) {
        const method = graph.memberAccess(graph.resolve(value.expression));
        if (method?.key !== "bind") break;
        incoming = incoming.map((input) => ({
          ...input,
          args: [...value.arguments.slice(1), ...input.args],
        }));
        target = method.receiver;
        continue;
      }
      incoming = incoming.map((input) => ({
        ...input,
        via: [mixin.site, ...(input.via ?? [])],
      }));
      target = mixin.result;
      continue;
    }
    const owner = classOf(graph, value);
    if (!owner) {
      const builtin = globalName(graph, value);
      if (builtin) return { sites, lineage, builtin, incoming };
      const declaration = ts.isFunctionExpression(value)
        ? value
        : graph.symbol(value)?.valueDeclaration;
      if (declaration && ts.isGetAccessorDeclaration(declaration))
        return { sites, lineage, unresolved: value };
      const binding = graph.bindingPath(declaration);
      const parameter = binding?.owner ?? declaration;
      // A mutable or destructured base is resolved by the same binding
      // walk as a forwarded constructor. Keep the derived super arguments.
      if (lineage.length && parameter && ts.isVariableDeclaration(parameter))
        return { sites, lineage, unresolved: value };
      if (parameter && ts.isParameter(parameter)) {
        const site = incoming[0].via?.find((s) => s.fn === parameter.parent);
        if (!site && lineage.length)
          return { sites, lineage, unresolved: value };
        if (!site || seen.has(value)) break;
        seen.add(value);
        const first = site.fn.parameters.at(0)?.name;
        const skipThis =
          first && ts.isIdentifier(first) && first.text === "this";
        const position =
          site.fn.parameters.indexOf(parameter) - (skipThis ? 1 : 0);
        if (position < 0) break;
        target =
          site.args.at(position) ??
          (site.list && graph.select(site.list, String(position))) ??
          parameter.initializer;
        for (const key of binding?.keys ?? [])
          if (target) target = graph.select(target, key);
        continue;
      }
      if (
        declaration &&
        (ts.isFunctionExpression(declaration) ||
          ts.isFunctionDeclaration(declaration))
      )
        for (const { args, list, via } of incoming)
          sites.push({ fn: declaration, args, list, via, receiver });
      break;
    }
    if (seen.has(owner)) break;
    seen.add(owner);
    lineage.push(owner);
    const fn = owner.members.find(
      (field): field is ts.ConstructorDeclaration =>
        ts.isConstructorDeclaration(field) && !!field.body,
    );
    if (fn) {
      const forwarded = superCalls(fn);
      const next: typeof incoming = [];
      for (const { args, list, via } of incoming) {
        const site = {
          fn,
          ...constructorArguments(graph, args, list),
          receiver,
          via,
        };
        sites.push(site);
        for (const base of forwarded)
          next.push({ args: base.arguments, via: [site, ...(via ?? [])] });
      }
      // Join the caller contexts at a branch rather than expanding the
      // product of every super call in a deep conditional hierarchy.
      incoming =
        next.length <= 64
          ? next
          : forwarded.map((base) => ({ args: base.arguments }));
    }
    target = baseOf(owner);
  }
  return { sites, lineage };
}
