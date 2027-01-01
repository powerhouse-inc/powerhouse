import ts from "typescript-5.9";
import { captureWrites } from "./capture-writes.js";
import { type IndexSourceGraph, memberName, unwrap } from "./source-graph.js";

type Declaration = {
  readonly kind: "defineDocumentModel" | "defineDocumentModelFamily";
  readonly sites: readonly ts.CallExpression[];
  readonly materialized?: boolean;
  readonly options?: ts.Expression;
};

function returnedCall(graph: IndexSourceGraph, callee: ts.Expression) {
  const fn =
    ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)
      ? callee
      : graph.symbol(callee)?.valueDeclaration;
  if (!fn || !ts.isFunctionLike(fn) || !("body" in fn) || !fn.body) return;
  const body = fn.body;
  const statement = ts.isBlock(body) ? body.statements.at(-1) : undefined;
  const result = ts.isBlock(body)
    ? statement && ts.isReturnStatement(statement) && statement.expression
    : body;
  if (!result) return;
  const call = graph.resolve(result);
  if (ts.isCallExpression(call)) return { call, fn };
}

// A local builder can declare several models from one call in a shared
// helper. Account for its individual calls, including ones with no export.
export function modelDeclaration(
  graph: IndexSourceGraph,
  call: ts.CallExpression,
  seen = new Set<ts.CallExpression>(),
): Declaration | undefined {
  if (seen.has(call)) return;
  seen.add(call);
  let callee = graph.resolve(call.expression);
  const symbol = graph.symbol(callee)?.valueDeclaration;
  if (symbol && ts.isVariableDeclaration(symbol) && symbol.initializer)
    callee = graph.resolve(symbol.initializer);
  const kind = graph.factory(callee);
  if (kind === "defineDocumentModel" || kind === "defineDocumentModelFamily")
    return { kind, sites: [...seen], options: call.arguments[0] };
  if (kind === "materialize" && seen.size > 1 && call.arguments.length) {
    // A helper can create the entire module in one call. Only count
    // invocations that construct a definition, not lookups of an existing one.
    let token = graph.resolve(call.arguments[0]);
    if (
      ts.isCallExpression(token) &&
      (ts.isPropertyAccessExpression(token.expression) ||
        ts.isElementAccessExpression(token.expression)) &&
      memberName(token.expression) === "version"
    )
      token = graph.resolve(token.expression.expression);
    const owner = ts.findAncestor(call, ts.isFunctionLike);
    if (
      !ts.isCallExpression(token) ||
      !owner ||
      !ts.findAncestor(token, (node) => node === owner)
    )
      return;
    const origin = modelDeclaration(graph, token, seen);
    return origin && { ...origin, materialized: true };
  }
  if (kind) return;
  const wrapper = returnedCall(graph, callee);
  if (!wrapper || !ts.findAncestor(wrapper.call, (node) => node === wrapper.fn))
    return;
  const result = modelDeclaration(graph, wrapper.call, seen);
  if (!result?.options) return result;
  const param = graph.symbol(result.options)?.valueDeclaration;
  if (!param || !ts.isParameter(param)) return result;
  const index = wrapper.fn.parameters.indexOf(param);
  return index < 0
    ? result
    : {
        ...result,
        options: call.arguments[index] ?? param.initializer,
      };
}

export function modelIdentity(
  graph: IndexSourceGraph,
  declaration: Pick<Declaration, "options">,
) {
  // A const binding does not freeze its options. If the object is written
  // through any alias or passed to user code, its initializer cannot identify
  // the runtime model. Keep the declaration site and use the loaded identity.
  const options = declaration.options && graph.resolve(declaration.options);
  const { mutable } = modelWrites(graph);
  const literal = (key: string) => {
    const unresolved: ts.Node[] = [];
    const field = graph.option(declaration.options, key, (node) =>
      unresolved.push(node),
    );
    if (unresolved.length || !field || (options && mutable.has(options)))
      return;
    if (
      ts.findAncestor(
        field,
        (node) => ts.isObjectLiteralExpression(node) && mutable.has(node),
      )
    )
      return;
    return field;
  };
  const id = literal("id");
  const version = literal("version");
  return {
    id: id && ts.isStringLiteralLike(id) ? id.text : undefined,
    version:
      version && ts.isNumericLiteral(version)
        ? Number(version.text)
        : undefined,
  };
}

// No import journal can observe a file outside the entry graph. Follow
// its calls without entering unused helper bodies or evaluating the project.
// Track AST nodes, so recursion and shared callbacks are visited once.
export function dormantDeclaration(
  graph: IndexSourceGraph,
  source: ts.SourceFile,
) {
  const pending: ts.Node[] = [source];
  const seen = new Set<ts.Node>();
  const { assignments } = modelWrites(graph);
  function invoke(expression: ts.Expression) {
    const ref = graph.resolve(expression);
    if (seen.has(ref)) return;
    const fn = ts.isFunctionLike(ref)
      ? ref
      : graph.symbol(ref)?.valueDeclaration;
    if (!fn) return;
    if (ts.isParameter(fn)) {
      seen.add(ref);
      for (const arg of assignments.get(fn) ?? []) {
        // The enclosing call supplies the data parameter of a callback.
        if (!ts.isCallExpression(arg)) invoke(arg);
      }
    } else if (ts.isFunctionLike(fn) && "body" in fn && fn.body) {
      pending.push(fn.body);
    }
  }
  for (const node of pending) {
    if (seen.has(node) || ts.isFunctionLike(node) || ts.isTypeNode(node))
      continue;
    seen.add(node);
    if (ts.isCallExpression(node)) {
      const declaration = modelDeclaration(graph, node);
      if (declaration) return declaration;
      invoke(node.expression);
      const method = memberName(node.expression);
      if (method && iteration.has(method)) {
        // Array.from and groupBy take the input collection first.
        const offset =
          method === "from" || method === "fromAsync" || method === "groupBy"
            ? 1
            : 0;
        const callback = node.arguments.at(offset);
        if (callback) invoke(callback);
      }
    }
    ts.forEachChild(node, (child) => {
      pending.push(child);
    });
  }
}

const iteration = new Set([
  "from",
  "fromAsync",
  "groupBy",
  "map",
  "flatMap",
  "forEach",
  "filter",
  "some",
  "every",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "reduce",
  "reduceRight",
]);

// Index writes once per program. A collection can acquire its values after
// its initializer, even inside a loop or a helper that closes over it.
const writeCache = new WeakMap<
  IndexSourceGraph,
  ReturnType<typeof collectWrites>
>();
export function modelWrites(graph: IndexSourceGraph) {
  let writes = writeCache.get(graph);
  if (!writes) {
    writes = collectWrites(graph);
    writeCache.set(graph, writes);
  }
  return writes;
}

function collectWrites(graph: IndexSourceGraph) {
  const mutable = new Set<ts.Expression>();
  const captures = captureWrites(graph);
  const assignments = new Map<ts.Declaration, ts.Expression[]>();
  // A method can populate a user-defined registry as well as a Map or
  // array. Its arguments are possible inputs, never proof of registration.
  const owners = new Map<ts.Expression, ts.Expression>();
  function owner(expr: ts.Expression) {
    let receiver = unwrap(expr);
    const chain: ts.Expression[] = [];
    while (!owners.has(receiver)) {
      const member = ts.isCallExpression(receiver)
        ? unwrap(receiver.expression)
        : receiver;
      if (
        !ts.isPropertyAccessExpression(member) &&
        !ts.isElementAccessExpression(member)
      )
        break;
      chain.push(receiver);
      receiver = unwrap(member.expression);
    }
    const root = owners.get(receiver) ?? receiver;
    for (const element of chain) owners.set(element, root);
    return root;
  }
  const define = new Set(["assign", "defineProperty", "defineProperties"]);
  const writers = new Set(["push", "unshift", "splice", "fill", "set", "add"]);
  const collections = new Set(["Map", "Set", "Array", "WeakMap", "WeakSet"]);
  function canStore(
    receiver: ts.Expression,
    operation: ts.Expression,
    method?: string,
  ) {
    // Calling a schema factory through an alias does not insert its name
    // and options into every other field of the object holding that alias.
    const factory = graph.memberAccess(operation);
    if (factory && graph.factory(factory.receiver) === "ph") return false;
    if (!method || writers.has(method)) return true;
    const root = graph.resolve(owner(receiver));
    // A read like registry.has(m) cannot add m. For a project-defined
    // method we cannot tell until import whether it stored the argument.
    if (ts.isArrayLiteralExpression(root)) return false;
    return (
      !ts.isNewExpression(root) ||
      !ts.isIdentifier(root.expression) ||
      !collections.has(root.expression.text) ||
      !!graph.symbol(root.expression)?.valueDeclaration
    );
  }
  function add(target: ts.Declaration, inputs: readonly ts.Expression[]) {
    const list = assignments.get(target) ?? [];
    list.push(...inputs);
    assignments.set(target, list);
  }
  function collect(node: ts.Node) {
    let receiver: ts.Expression | undefined;
    let inputs: readonly ts.Expression[] = [];
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      receiver = node.left;
      captures.target(receiver, node.right);
      inputs = [node.right];
    } else if (ts.isVariableDeclaration(node)) captures.redeclaration(node);
    else if (ts.isDeleteExpression(node)) captures.target(node.expression);
    else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      captures.target(node.operand);
    } else if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      if (!ts.isVariableDeclarationList(node.initializer))
        captures.target(
          node.initializer,
          ts.isForOfStatement(node) ? node.expression : undefined,
          [undefined],
        );
      else if (ts.isForOfStatement(node)) {
        for (const target of node.initializer.declarations)
          add(target, [node.expression]);
      }
    } else if (ts.isNewExpression(node)) {
      captures.call(node, graph.resolve(node.expression));
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const operation = graph.resolve(callee);
      captures.call(node, operation);
      // The input to a callback may come from a receiver (forEach),
      // a local iterator or another argument. Trace the enclosing call.
      for (const argument of node.arguments) {
        const value = graph.resolve(argument);
        if (
          ts.isObjectLiteralExpression(value) &&
          graph.factory(callee) !== "defineDocumentModel"
        )
          mutable.add(value);
        const callback =
          ts.isArrowFunction(value) || ts.isFunctionExpression(value)
            ? value
            : ts.isIdentifier(value) && graph.symbol(value)?.valueDeclaration;
        if (callback && ts.isFunctionLike(callback))
          for (const parameter of callback.parameters) add(parameter, [node]);
      }
      if (
        ts.isPropertyAccessExpression(callee) ||
        ts.isElementAccessExpression(callee)
      ) {
        if (
          define.has(memberName(callee) ?? "") &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === "Object"
        ) {
          receiver = node.arguments[0];
          inputs = node.arguments.slice(1);
        } else if (
          node.arguments.length &&
          canStore(callee.expression, operation, memberName(callee))
        ) {
          receiver = callee.expression;
          inputs = node.arguments;
          const field = graph.symbol(receiver)?.valueDeclaration;
          if (field && ts.isPropertyDeclaration(field)) add(field, inputs);
        }
      }
      const fn =
        ts.isArrowFunction(operation) || ts.isFunctionExpression(operation)
          ? operation
          : graph.symbol(operation)?.valueDeclaration;
      if (fn && ts.isFunctionLike(fn))
        for (const [i, parameter] of fn.parameters.entries()) {
          const argument = node.arguments.at(i);
          if (argument)
            add(
              parameter,
              parameter.dotDotDotToken ? node.arguments.slice(i) : [argument],
            );
        }
    }
    if (receiver) {
      receiver = owner(receiver);
      const resolved = graph.resolve(receiver);
      mutable.add(resolved);
      const target = graph.symbol(receiver)?.valueDeclaration;
      if (target && ts.isVariableDeclaration(target)) add(target, inputs);
      if (
        ts.isVariableDeclaration(resolved.parent) &&
        resolved.parent !== target
      )
        add(resolved.parent, inputs);
    }
    ts.forEachChild(node, collect);
  }
  for (const source of graph.program.getSourceFiles()) collect(source);
  return { assignments, mutable, ...captures.index(assignments) };
}

// A direct callback has no call expression of its own in the source.
// Only methods returning the mapped values can publish these modules.
export function mappedDefinitions(
  graph: IndexSourceGraph,
  call: ts.CallExpression,
) {
  const member = graph.resolve(call.expression);
  if (
    !ts.isPropertyAccessExpression(member) &&
    !ts.isElementAccessExpression(member)
  )
    return;
  const method = memberName(member);
  const owner = graph.resolve(member.expression);
  const from =
    (method === "from" || method === "fromAsync") &&
    ts.isIdentifier(owner) &&
    owner.text === "Array" &&
    !graph.symbol(owner)?.valueDeclaration;
  if (!from && method !== "map" && method !== "flatMap") return;
  const callback = call.arguments.at(from ? 1 : 0);
  if (callback && graph.factory(callback) === "materialize")
    return from ? call.arguments.at(0) : member.expression;
}

export function methodReceiver(
  expr: ts.Node,
  parameters: ReadonlyMap<ts.Declaration, ts.Expression>,
) {
  if (expr.kind !== ts.SyntaxKind.ThisKeyword) return;
  const fn = ts.findAncestor(
    expr,
    (n) => ts.isFunctionLike(n) && !ts.isArrowFunction(n),
  );
  if (fn && ts.isFunctionLike(fn)) return parameters.get(fn);
}

// Preview cannot evaluate arbitrary JavaScript. For a dynamic result trace
// the values it could contain, then check the actual modules after import.
// Ignore the rest of the file so an unrelated export cannot hide a lost model.
export function runtimeInputs(
  graph: IndexSourceGraph,
  { assignments }: ReturnType<typeof modelWrites>,
  parameters: ReadonlyMap<ts.Declaration, ts.Expression>,
  {
    models,
    tokens,
  }: {
    models: Set<ts.CallExpression>;
    tokens: Set<ts.Expression>;
  },
) {
  function scope() {
    return { module: new Set<ts.Node>(), definition: new Set<ts.Node>() };
  }
  const shared = scope();
  function follow(input: ts.Node, definition = false) {
    const visited = parameters.size ? scope() : shared;
    const pending = [{ node: input, materialized: definition }];
    for (const { node, materialized } of pending) {
      const seen = materialized ? visited.definition : visited.module;
      if (seen.has(node) || ts.isTypeNode(node)) continue;
      seen.add(node);
      const add = (child: ts.Node) => {
        pending.push({ node: child, materialized });
      };
      const receiver = methodReceiver(node, parameters);
      if (receiver) {
        add(receiver);
        continue;
      }
      if (materialized && ts.isExpression(node)) tokens.add(node);
      if (ts.isSourceFile(node)) {
        for (const value of graph.exported(node).values()) add(value);
        continue;
      }
      if (ts.isCallExpression(node)) {
        const declaration = modelDeclaration(graph, node);
        if (declaration) for (const site of declaration.sites) models.add(site);
        const argument = node.arguments.at(0);
        // A collection can publish a standalone copy of a family member.
        // Only inputs of materialize can cover that exact version token.
        const input =
          graph.factory(node.expression) === "materialize"
            ? argument
            : mappedDefinitions(graph, node);
        if (input) {
          pending.push({ node: input, materialized: true });
          continue;
        }
        if (
          node.expression.kind === ts.SyntaxKind.ImportKeyword &&
          argument &&
          ts.isStringLiteralLike(argument)
        ) {
          const file = graph.imports
            .get(node.getSourceFile().fileName)
            ?.get(argument.text);
          const source = file && graph.program.getSourceFile(file);
          if (source) add(source);
        }
      }
      if (ts.isIdentifier(node)) {
        let target = graph.symbol(node)?.valueDeclaration;
        if (!target) continue;
        while (ts.isBindingElement(target)) target = target.parent.parent;
        const argument = parameters.get(target);
        if (argument) add(argument);
        else {
          for (const item of assignments.get(target) ?? []) add(item);
          add(target);
        }
        continue;
      }
      if (
        ts.isPropertyAccessExpression(node) &&
        memberName(node) === "documentType"
      )
        continue;
      ts.forEachChild(node, add);
    }
  }
  function writes(declaration: ts.Declaration) {
    for (const value of assignments.get(declaration) ?? []) follow(value);
  }
  return { follow, writes };
}
