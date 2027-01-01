import ts from "typescript-5.9";
import {
  type Allocation,
  type CallInputs,
  type Construction,
  type ConstructorInput,
  construction,
  constructorSites,
} from "./construction-inputs.js";
import {
  type IndexSourceGraph,
  isConstant,
  outerExpression,
  singleArrayItem,
  unwrap,
} from "./source-graph.js";
import {
  type Add,
  type Path,
  collectionInputs,
  globalName,
} from "./collection-inputs.js";

const iteratorMethods = new Set([
  "forEach",
  "map",
  "flatMap",
  "find",
  "findLast",
  "filter",
  "some",
  "every",
  "findIndex",
  "findLastIndex",
  "from",
  "fromAsync",
]);

export type { CallInputs };

export type PromiseSource = ts.NewExpression | ts.CallExpression;
export type BindingReader = {
  read: (owner: ts.Node) => void;
  fulfill?(source: PromiseSource, via?: readonly CallInputs[]): void;
};

export function sameCalls(
  a?: readonly CallInputs[],
  b?: readonly CallInputs[],
) {
  return (
    a?.length === b?.length && a?.every((step, i) => step === b?.[i]) !== false
  );
}

type BindingTask = (inputs: {
  read: (owner: ts.Node) => void;
  changed: (owner: ts.Node) => void;
}) => void;

/** Bind direct calls during collection, then resolve forwarded parameters
 * against the complete graph. Keep callback sites distinct from the
 * built-in methods which invoke them. */
export function callSites(
  graph: IndexSourceGraph,
  rebound: ReadonlyMap<ts.Declaration, unknown>,
) {
  type Forward = {
    node?: ts.CallExpression | ts.NewExpression;
    callback?: ts.CallExpression;
    callee: ts.Expression;
    constructorTarget?: ts.Expression;
    original?: CallInputs;
    args: readonly ts.Expression[];
    receiver?: ts.Expression;
    list?: ts.Expression;
    iteration?: CallInputs["iteration"];
  };
  const forwarded = new Set<Forward>();
  const constructorBindings = new Map<Allocation, Set<ts.Expression>>();
  const pending = new Set<BindingTask>();
  const staticArrays = new Map<
    ts.CallExpression,
    { owner: ts.Expression; method: string }
  >();
  const closures = new Map<CallInputs, ts.CallExpression>();
  function track(task: BindingTask) {
    pending.add(task);
  }
  const calls = {
    collections: collectionInputs(graph),
    resolvers: new Map<ts.ParameterDeclaration, Set<ts.NewExpression>>(),
    pairs: new Set<ts.CallExpression>(),
    fulfillments: new Map<
      PromiseSource,
      {
        expr: ts.Expression;
        path: Path;
        via?: readonly CallInputs[];
      }[]
    >(),
    constructions: new Map<Allocation, Construction>(),
    implicitClasses: new Map<Allocation, Set<ts.ClassLikeDeclaration>>(),
    lineage: new Map<
      Allocation,
      readonly ts.ClassLikeDeclaration[] | undefined
    >(),
    lineageBySite: new WeakMap<
      CallInputs,
      readonly ts.ClassLikeDeclaration[]
    >(),
    invocation: new Map<CallInputs, Allocation>(),
    constructorReceivers: new WeakSet<Allocation>(),
    byNode: new Map<Allocation, CallInputs[]>(),
    byFunction: new Map<ts.SignatureDeclaration, CallInputs[]>(),
    callbacks: new Map<ts.CallExpression, CallInputs[]>(),
  };
  function record(input: CallInputs, node?: Allocation) {
    if (node) {
      calls.invocation.set(input, node);
      if (input.receiver === node) calls.constructorReceivers.add(node);
    }
    const list = calls.byFunction.get(input.fn) ?? [];
    list.push(input);
    calls.byFunction.set(input.fn, list);
  }

  function factory(expr: ts.CallExpression) {
    const known = calls.byNode.get(expr);
    if (known && known.length !== 1) return;
    const site =
      known?.[0] ??
      callInputs(graph, graph.resolve(expr.expression), expr.arguments);
    if (!site) return;
    const results = new Set<ts.Expression | undefined>();
    returned(site.fn, (result) => results.add(result && graph.resolve(result)));
    const [result] = results;
    if (results.size === 1 && result) return { site, result };
  }

  function construct(node: Allocation, input: ConstructorInput) {
    const { sites, lineage, unresolved, builtin, incoming } = constructorSites(
      graph,
      node,
      input,
      factory,
      (target) => {
        if (calls.constructions.has(node) || !ts.isIdentifier(target)) return;
        const binding = graph.symbol(target)?.valueDeclaration;
        if (
          !binding ||
          !(ts.isFunctionDeclaration(binding) || ts.isClassDeclaration(binding))
        )
          return;
        const targets =
          constructorBindings.get(node) ?? new Set<ts.Expression>();
        targets.add(target);
        constructorBindings.set(node, targets);
      },
    );
    // An accessor or a base parameter from an enclosing helper needs the
    // completed call graph. Revisit the original chain for each binding.
    if (unresolved && !calls.constructions.has(node)) {
      forwarded.add({
        node,
        callee: unresolved,
        constructorTarget: input.target,
        args: input.args,
        list: input.list,
      });
      return [];
    }
    if (builtin) calls.collections.initialize(node, builtin, incoming);
    if (!sites.length && !lineage.length && !builtin) return;
    if (!sites.length && lineage.length) {
      const classes =
        calls.implicitClasses.get(node) ?? new Set<ts.ClassLikeDeclaration>();
      for (const owner of lineage) classes.add(owner);
      calls.implicitClasses.set(node, classes);
    }
    // Only a unique class chain can establish which inherited fields are hidden.
    for (const site of sites) calls.lineageBySite.set(site, lineage);
    const known = calls.lineage.get(node);
    if (!calls.lineage.has(node)) calls.lineage.set(node, lineage);
    else if (
      known &&
      (known.length !== lineage.length ||
        known.some((owner, i) => owner !== lineage[i]))
    )
      calls.lineage.set(node, undefined);
    return sites;
  }

  function bindCallback(
    node: ts.CallExpression,
    callee: ts.Expression,
    args: readonly ts.Expression[],
    thisArg?: ts.Expression,
    iteration?: CallInputs["iteration"],
  ) {
    const invocation = callInputs(
      graph,
      callee,
      args,
      (target, args, self, list) => {
        if (indirect(graph, target))
          forwarded.add({
            callback: node,
            callee: target,
            args,
            receiver: self ?? thisArg,
            list,
            iteration,
          });
      },
    );
    if (invocation) {
      const site = {
        ...invocation,
        receiver: invocation.receiver ?? thisArg,
        iteration,
      };
      calls.callbacks.set(node, [site]);
      record(site, node);
    }
  }

  function call(
    node: ts.CallExpression | ts.NewExpression,
    callee: ts.Expression,
  ) {
    if (ts.isNewExpression(node) && globalName(graph, callee) === "Promise") {
      const executor = node.arguments?.at(0);
      const resolve = executor && callable(graph, executor)?.parameters.at(0);
      if (resolve) {
        const sources =
          calls.resolvers.get(resolve) ?? new Set<ts.NewExpression>();
        sources.add(node);
        calls.resolvers.set(resolve, sources);
      }
    }
    if (callee.kind === ts.SyntaxKind.SuperKeyword) return true;
    const allocation = construction(graph, node, callee);
    const constructors = allocation && construct(node, allocation);
    const inputs =
      !constructors &&
      callInputs(
        graph,
        callee,
        node.arguments ?? [],
        (target, args, receiver, list) => {
          if (ts.isCallExpression(node) && target !== callee)
            calls.collections.forward(node, target, receiver, args, list);
          if (indirect(graph, target))
            forwarded.add({ node, callee: target, args, receiver, list });
        },
      );
    if (allocation) {
      calls.constructions.set(node, allocation);
      const sites =
        constructors ?? (inputs ? [{ ...inputs, receiver: node }] : []);
      if (sites.length) calls.byNode.set(node, sites);
      for (const site of sites) record(site, node);
      return true;
    }
    if (inputs) {
      const access = graph.memberAccess(unwrap(node.expression));
      let source = access?.receiver;
      const seen = new Set<ts.Expression>();
      while (source && !seen.has(source)) {
        seen.add(source);
        const resolved = graph.resolve(source);
        if (ts.isCallExpression(resolved)) {
          closures.set(inputs, resolved);
          break;
        }
        source =
          graph.memberAccess(unwrap(source))?.receiver ??
          graph.memberAccess(resolved)?.receiver;
      }
      calls.byNode.set(node, [inputs]);
      record(inputs, node);
    }
    if (ts.isNewExpression(node) || inputs) return true;

    const access = calls.collections.methodOf(node);
    const scheduler =
      access && globalName(graph, access.receiver) === "globalThis"
        ? access.key
        : globalName(graph, callee);
    const first = node.arguments.at(0);
    if (
      first &&
      (scheduler === "setTimeout" ||
        scheduler === "setInterval" ||
        scheduler === "setImmediate" ||
        scheduler === "queueMicrotask")
    ) {
      const args =
        scheduler === "queueMicrotask"
          ? []
          : node.arguments.slice(scheduler === "setImmediate" ? 1 : 2);
      bindCallback(node, graph.resolve(first), args);
      return false;
    }
    if (!access || typeof access.key !== "string") {
      calls.collections.arrayFactory(node, callee);
      return false;
    }
    const { key, receiver } = access;
    // Only a single invocation has a known accumulator. On subsequent
    // iterations the reducer's previous return value supplies it.
    if (
      (key === "reduce" || key === "reduceRight") &&
      singleArrayItem(receiver) &&
      node.arguments.length === 2 &&
      !node.arguments.some(ts.isSpreadElement)
    ) {
      const [reducer, seed] = node.arguments;
      bindCallback(node, graph.resolve(reducer), [seed], undefined, {
        source: receiver,
        kind: "method",
      });
      return false;
    }
    if (
      (key === "of" || key === "from" || key === "fromAsync") &&
      !calls.collections.arrayFactory(node, receiver, key)
    )
      staticArrays.set(node, { owner: receiver, method: key });
    if (key === "withResolvers" && globalName(graph, receiver) === "Promise")
      calls.pairs.add(node);
    const offset = key === "from" || key === "fromAsync" ? 1 : 0;
    const callback = access.args.at(offset);
    if (callback && (key === "then" || iteratorMethods.has(key))) {
      const callee = graph.resolve(callback);
      const args = key === "then" ? [receiver] : [];
      const iteration: CallInputs["iteration"] =
        key === "then"
          ? undefined
          : offset
            ? { source: access.args[0], kind: "iterable" }
            : { source: receiver, kind: "method" };
      const thisArg = iteration ? access.args[offset + 1] : undefined;
      bindCallback(node, callee, args, thisArg, iteration);
    }
    return false;
  }
  function resolve(
    trace: (
      callee: ts.Expression,
      mark: (
        value: ts.Expression,
        independent: boolean,
        via?: readonly CallInputs[],
      ) => boolean,
      observe: BindingReader,
    ) => void,
  ) {
    // Reading a method from an object returned by a factory also selects
    // the factory's parameters. The receiver can occur later in the AST.
    for (const [method, receiver] of closures) {
      const owner = ts.findAncestor(method.fn.parent, ts.isFunctionLike);
      if (!owner) continue;
      const seen = new Set<ts.CallExpression>();
      let current: ts.Expression = receiver;
      while (ts.isCallExpression(current) && !seen.has(current)) {
        seen.add(current);
        const factory = calls.byNode.get(current);
        if (factory?.length !== 1) break;
        const [site] = factory;
        if (site.fn === owner) {
          method.via = [site];
          break;
        }
        // A method returning the factory's local API object preserves
        // its captured bindings across the next call in a fluent chain.
        if (!site.receiver || !ts.isObjectLiteralExpression(site.fn.parent))
          break;
        const object = site.fn.parent;
        const results = new Set<ts.Expression | undefined>();
        returned(site.fn, (result) =>
          results.add(result && graph.resolve(result)),
        );
        if (results.size !== 1 || !results.has(object)) break;
        current = graph.resolve(site.receiver);
      }
    }
    // A hoisted function can be reassigned, including by a later var
    // initializer. Keep the original and trace the other possible callees
    // after the entire scope has been visited.
    function followReassignment(
      original: CallInputs | undefined,
      owner: { node: Allocation } | { callback: ts.CallExpression },
    ) {
      if (
        !original ||
        !ts.isFunctionDeclaration(original.fn) ||
        !original.fn.name ||
        !rebound.has(original.fn)
      )
        return;
      // callInputs already unpacked call/apply/bind. The callee written
      // at the call site may be a wrapper or the method taking a callback.
      forwarded.add({
        ...owner,
        callee: original.fn.name,
        original,
        args: original.args,
        receiver: original.receiver,
        list: original.list,
        iteration: original.iteration,
      });
    }
    for (const [node, sites] of calls.byNode)
      if (ts.isCallExpression(node) && !calls.constructions.has(node))
        followReassignment(sites.at(0), { node });
    for (const [callback, sites] of calls.callbacks)
      followReassignment(sites.at(0), { callback });
    // Even a class with an implicit constructor has a replaceable binding.
    // Resolve each such target from the original chain so bound arguments
    // and the receiver passed to super survive the replacement.
    for (const [node, targets] of constructorBindings) {
      const construction = calls.constructions.get(node);
      if (!construction) continue;
      for (const callee of targets) {
        const binding = graph.symbol(callee)?.valueDeclaration;
        if (binding && rebound.has(binding))
          forwarded.add({
            node,
            callee,
            constructorTarget: construction.target,
            args: construction.args,
            list: construction.list,
          });
      }
    }
    // A static factory may be reached through a mutable binding or a
    // helper. A user-defined method called "from" alone is not evidence
    // that its first argument supplies the returned values.
    for (const [node, { owner, method }] of staticArrays) {
      track(({ read, changed }) => {
        trace(
          owner,
          (value) => {
            if (!calls.collections.arrayFactory(node, value, method))
              return false;
            changed(node);
            return true;
          },
          { read },
        );
      });
    }
    const constructorSitesByNode = new Map<Allocation, CallInputs[]>();
    for (const call of forwarded) {
      let sites: CallInputs[] = call.original ? [call.original] : [];
      if (call.node && call.constructorTarget) {
        // Several references in one extends chain may be rebound. Keep
        // the alternatives from every reference on the same allocation.
        sites =
          constructorSitesByNode.get(call.node) ??
          calls.byNode.get(call.node) ??
          [];
        constructorSitesByNode.set(call.node, sites);
      }
      const seen = new Map<
        ts.Expression,
        (readonly CallInputs[] | undefined)[]
      >();
      const allocation =
        call.node && calls.constructions.has(call.node) ? call.node : undefined;
      track(({ read, changed }) => {
        const additions: CallInputs[] = [];
        trace(
          call.callee,
          (value, _, via) => {
            if (
              (call.constructorTarget || call.original) &&
              value === call.callee
            )
              return false;
            // A recursive forwarding path already has an invocation here.
            if (via?.some((site) => sites.includes(site))) return true;
            const bindings = seen.get(value) ?? [];
            if (bindings.some((existing) => sameCalls(existing, via)))
              return true;
            if (
              !allocation &&
              call.node &&
              ts.isCallExpression(call.node) &&
              calls.collections.arrayFactory(call.node, value, undefined, {
                args: call.args,
                list: call.list,
              })
            ) {
              changed(call.node);
              return true;
            }
            let next =
              allocation &&
              construct(allocation, {
                target: call.constructorTarget ?? value,
                base: call.constructorTarget
                  ? { reference: call.callee, value }
                  : undefined,
                args: call.args,
                list: call.list,
                via,
              });
            if (!next) {
              const input = callInputs(graph, value, call.args);
              // A getter can occur anywhere along a forwarded constructor
              // path. Continue tracing the value it returns.
              if (
                !input ||
                (allocation && ts.isGetAccessorDeclaration(input.fn))
              )
                return false;
              next = [
                {
                  ...input,
                  via,
                  receiver: allocation ?? input.receiver ?? call.receiver,
                  list: input.list ?? call.list,
                  iteration: call.iteration,
                },
              ];
            }
            bindings.push(via);
            seen.set(value, bindings);
            // An implicit constructor or built-in adds fields or collection
            // contents even when it creates no source-level call sites.
            if (allocation && !next.length) changed(allocation);
            for (const site of next) {
              sites.push(site);
              additions.push(site);
            }
            return true;
          },
          {
            read,
            // Resolution can happen outside the executor or be forwarded
            // like any other callback. Rejection is a different binding.
            fulfill(source, via) {
              const first = call.args.at(0);
              let expr = first ?? call.list ?? call.iteration?.source;
              if (!expr) return;
              let paths: Path[] = [[]];
              if (ts.isSpreadElement(expr)) {
                expr = expr.expression;
                paths = [["0"]];
              } else if (!first)
                paths = call.list
                  ? [["0"]]
                  : call.iteration
                    ? calls.collections.iterationPaths(call.iteration, 0, [])
                    : [[]];
              const values = calls.fulfillments.get(source) ?? [];
              const before = values.length;
              for (const path of paths) {
                if (
                  values.some(
                    (item) =>
                      item.expr === expr &&
                      sameCalls(item.via, via) &&
                      item.path.length === path.length &&
                      item.path.every((v, i) => v === path[i]),
                  )
                )
                  continue;
                values.push({ expr, path, via });
              }
              if (values.length === before) return;
              calls.fulfillments.set(source, values);
              changed(source);
            },
          },
        );
        if (!additions.length) return;
        if (call.callback) {
          calls.callbacks.set(call.callback, sites);
          changed(call.callback);
        }
        if (call.node) {
          calls.byNode.set(call.node, sites);
          changed(call.node);
        }
        for (const site of additions) {
          record(site, call.node ?? call.callback);
          changed(site.fn);
        }
      });
    }

    // A callback can fill a registry that supplies a different callback.
    // Whichever appears first, revisit only readers of newly bound inputs.
    const readers = new Map<ts.Node, Set<BindingTask>>();
    for (const task of pending) {
      pending.delete(task);
      task({
        read(owner) {
          const uses = readers.get(owner) ?? new Set<BindingTask>();
          uses.add(task);
          readers.set(owner, uses);
        },
        changed(owner) {
          for (const reader of readers.get(owner) ?? []) pending.add(reader);
        },
      });
    }
  }
  // A write through map.get(parameter) can use the exact arguments once
  // binding is complete, provided the helper never leaves the local calls.
  const closed = new Map<ts.SignatureDeclaration, boolean>();
  function onlyDirectCalls(fn: ts.SignatureDeclaration) {
    const known = closed.get(fn);
    if (known !== undefined) return known;
    const complete = localCalls(fn);
    closed.set(fn, complete);
    return complete;
  }
  function localCalls(fn: ts.SignatureDeclaration) {
    const bindings = new Set<ts.VariableDeclaration | ts.FunctionDeclaration>();
    function localUse(input: ts.Expression) {
      const expr = outerExpression(input);
      const site = expr.parent;
      if (ts.isTypeQueryNode(site) || ts.isTypeOfExpression(site)) return true;
      if (
        ts.isVariableDeclaration(site) &&
        site.initializer === expr &&
        ts.isIdentifier(site.name) &&
        isConstant(site)
      ) {
        bindings.add(site);
        return true;
      }
      if (
        (ts.isPropertyAccessExpression(site) ||
          ts.isElementAccessExpression(site)) &&
        site.expression === expr
      ) {
        const method = graph.memberAccess(site);
        if (
          !method ||
          !(
            method.key === "call" ||
            method.key === "apply" ||
            method.key === "bind"
          )
        )
          return false;
        const immediate = outerExpression(site);
        const invoked = immediate.parent;
        if (!ts.isCallExpression(invoked) || invoked.expression !== immediate)
          return false;
        const target =
          method.key === "bind" ? outerExpression(invoked).parent : invoked;
        return (
          ts.isCallExpression(target) &&
          (target === invoked ||
            target.expression === outerExpression(invoked)) &&
          calls.byNode.get(target)?.some((input) => input.fn === fn) === true
        );
      }
      if (ts.isCallExpression(site) && site.arguments[0] === expr) {
        const apply = graph.memberAccess(graph.resolve(site.expression));
        if (
          apply?.key === "apply" &&
          globalName(graph, apply.receiver) === "Reflect"
        )
          return (
            calls.byNode.get(site)?.some((input) => input.fn === fn) === true
          );
      }
      if (
        ts.isCallExpression(site) &&
        site.arguments[0] === expr &&
        calls.callbacks
          .get(site)
          ?.some(
            (entry) =>
              entry.fn === fn &&
              entry.iteration?.kind === "method" &&
              ts.isArrayLiteralExpression(unwrap(entry.iteration.source)),
          )
      )
        return true;
      return (
        ts.isCallExpression(site) &&
        site.expression === expr &&
        calls.byNode.get(site)?.some((call) => call.fn === fn) === true
      );
    }
    if (ts.isFunctionDeclaration(fn) && fn.name) bindings.add(fn);
    else if (
      ts.isArrowFunction(fn) ||
      (ts.isFunctionExpression(fn) && !fn.name)
    ) {
      if (!localUse(fn)) return false;
    } else return false;

    // A reference can pass through several const aliases. Every binding
    // must stay local, including the last alias at the end of a chain.
    for (const binding of bindings) {
      if (
        ts.getCombinedModifierFlags(binding) & ts.ModifierFlags.Export ||
        !graph.localUses(binding).every(localUse)
      )
        return false;
    }
    return true;
  }
  return { ...calls, record, collect: call, track, resolve, onlyDirectCalls };
}

export function returned(
  fn: ts.SignatureDeclaration | undefined,
  add: Add,
  path?: Path,
) {
  if (!fn || !("body" in fn) || !fn.body) return false;
  const visit = (node: ts.Node) => {
    if (ts.isYieldExpression(node) && path?.length)
      add(node.expression, node.asteriskToken ? path : path.slice(1));
    else if (ts.isReturnStatement(node)) add(node.expression);
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  if (ts.isBlock(fn.body)) visit(fn.body);
  else add(fn.body);
  return true;
}

function indirect(graph: IndexSourceGraph, callee: ts.Expression) {
  if (ts.isCallExpression(callee) || ts.isConditionalExpression(callee))
    return true;
  let receiver = callee;
  while (
    ts.isPropertyAccessExpression(receiver) ||
    ts.isElementAccessExpression(receiver)
  ) {
    receiver = unwrap(receiver.expression);
  }
  const resolved = graph.resolve(receiver);
  const owner = graph.symbol(resolved)?.valueDeclaration;
  return (
    (callee !== receiver &&
      (ts.isNewExpression(resolved) ||
        ts.isCallExpression(resolved) ||
        ts.isArrayLiteralExpression(resolved) ||
        ts.isObjectLiteralExpression(resolved) ||
        resolved.kind === ts.SyntaxKind.ThisKeyword)) ||
    ts.isArrayLiteralExpression(receiver) ||
    (ts.isElementAccessExpression(callee) &&
      ts.isArrayLiteralExpression(graph.resolve(receiver))) ||
    !!(
      owner &&
      (ts.isParameter(owner) ||
        ts.isClassDeclaration(owner) ||
        ts.isBindingElement(owner) ||
        (ts.isVariableDeclaration(owner) &&
          (!isConstant(owner) ||
            ts.isForOfStatement(owner.parent.parent) ||
            graph.memberAccess(callee)?.key === "resolve" ||
            (callee !== receiver &&
              ts.isCallExpression(graph.resolve(receiver))))))
    )
  );
}

export function callable(graph: IndexSourceGraph, input: ts.Expression) {
  const expr = graph.resolve(input);
  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) return expr;
  const declaration = graph.symbol(expr)?.valueDeclaration;
  if (
    declaration &&
    ts.isFunctionLike(declaration) &&
    "body" in declaration &&
    declaration.body
  )
    return declaration;
  if (
    declaration &&
    ts.isPropertyDeclaration(declaration) &&
    declaration.initializer
  ) {
    const value = unwrap(declaration.initializer);
    if (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
      return value;
  }
  if (declaration && ts.isClassLike(declaration))
    return declaration.members.find(ts.isConstructorDeclaration);
}

// A function can be invoked with a different receiver or a separately
// supplied argument list. Only follow local functions. A method named
// "apply" on an ordinary object is not Function.prototype.apply.
function callInputs(
  graph: IndexSourceGraph,
  callee: ts.Expression,
  parameters: readonly ts.Expression[],
  unresolved?: (
    callee: ts.Expression,
    args: readonly ts.Expression[],
    receiver?: ts.Expression,
    list?: ts.Expression,
  ) => void,
): CallInputs | undefined {
  const method = graph.memberAccess(callee);
  const direct = callable(graph, callee);
  if (direct)
    return { fn: direct, args: parameters, receiver: method?.receiver };
  let target = callee;
  let args = parameters;
  let receiver: ts.Expression | undefined;
  let list: ts.Expression | undefined;
  if (method?.key === "construct" && args.length) {
    const owner = graph.resolve(method.receiver);
    if (
      !ts.isIdentifier(owner) ||
      owner.text !== "Reflect" ||
      graph.symbol(owner)?.valueDeclaration
    )
      return;
    target = graph.resolve(args[0]);
    list = args[1];
    args = [];
  } else if (method?.key === "call" || method?.key === "apply") {
    target = graph.resolve(method.receiver);
    if (
      method.key === "apply" &&
      ts.isIdentifier(target) &&
      target.text === "Reflect" &&
      !graph.symbol(target)?.valueDeclaration
    ) {
      if (!args.length) return;
      target = graph.resolve(args[0]);
      args = args.slice(1);
    }
    receiver = args[0];
    if (method.key === "apply") {
      list = args[1];
      args = [];
    } else args = args.slice(1);
  } else if (!ts.isCallExpression(target)) {
    // A later binding resolves the method name. Keep the receiver from the
    // original call even when TypeScript could not resolve its declaration.
    unresolved?.(callee, args, method?.receiver);
    return;
  }
  // The first bind owns 'this'. Bound arguments precede those at the call.
  const seen = new Set<ts.Expression>();
  while (ts.isCallExpression(target)) {
    const bind = graph.memberAccess(graph.resolve(target.expression));
    if (bind?.key !== "bind" || seen.has(target)) {
      unresolved?.(target, args, receiver, list);
      return;
    }
    seen.add(target);
    receiver = target.arguments[0];
    args = [...target.arguments.slice(1), ...args];
    target = graph.resolve(bind.receiver);
  }
  const fn = callable(graph, target);
  if (fn) return { fn, args, receiver, list };
  unresolved?.(target, args, receiver, list);
}

export function parameterInput(
  graph: IndexSourceGraph,
  collections: ReturnType<typeof collectionInputs>,
  parameter: ts.ParameterDeclaration | undefined,
  inputs: CallInputs,
  keys: Path,
  add: Add,
) {
  const { fn, args, list, iteration } = inputs;
  const first = fn.parameters.at(0)?.name;
  const skipThis = first && ts.isIdentifier(first) && first.text === "this";
  // The local arguments object behaves like a rest binding at index zero.
  const index = parameter
    ? fn.parameters.indexOf(parameter) - (skipThis ? 1 : 0)
    : 0;
  if (index < 0) return;
  // A rest parameter is a fresh array. Replacing a slot or pushing to the
  // array leaves the arguments untouched. Following a slot consumes one key.
  const rest = !parameter || !!parameter.dotDotDotToken;
  if (rest && !keys.length) return;
  const offset = rest ? keys[0] : "0";
  const tail = rest ? keys.slice(1) : keys;
  const position = offset === undefined ? undefined : index + Number(offset);
  const spread = args.findIndex(ts.isSpreadElement);
  if (position !== undefined && (spread < 0 || position < spread)) {
    const arg = args.at(position);
    add(arg, tail);
    if (position >= args.length) {
      const entry = position - args.length;
      if (list) add(list, [String(entry), ...tail]);
      if (iteration) {
        for (const next of collections.iterationPaths(iteration, entry, tail))
          add(iteration.source, next);
      }
    }
    if (parameter?.initializer) {
      const value = arg && graph.resolve(arg);
      if (
        !value ||
        !(
          ts.isObjectLiteralExpression(value) ||
          ts.isArrayLiteralExpression(value) ||
          ts.isLiteralExpression(value)
        )
      )
        add(parameter.initializer, keys);
    }
    return;
  }
  // Spread lengths can be unknown. Only arguments at or beyond the first
  // spread could have slid into the selected position.
  for (const arg of args.slice(spread < 0 ? index : Math.min(spread, index))) {
    if (ts.isSpreadElement(arg)) add(arg.expression, [undefined, ...tail]);
    else add(arg, tail);
  }
  if (list) add(list, [undefined, ...tail]);
  if (iteration) add(iteration.source, [undefined, ...tail]);
  add(parameter?.initializer, keys);
}

export function callbackInput(
  graph: IndexSourceGraph,
  collections: ReturnType<typeof collectionInputs>,
  owner: ts.ParameterDeclaration,
  arg: ts.Expression,
  keys: Path,
  add: Add,
) {
  if (
    !ts.isCallExpression(arg) ||
    !arg.arguments.some((a) => callable(graph, a) === owner.parent)
  )
    return false;
  const method = graph.memberAccess(graph.resolve(arg.expression));
  if (
    !method ||
    callable(graph, arg.expression) ||
    !method.key ||
    (!iteratorMethods.has(method.key) &&
      !["reduce", "reduceRight", "groupBy"].includes(method.key))
  )
    return true;
  const iterable =
    method.key === "from" ||
    method.key === "fromAsync" ||
    method.key === "groupBy";
  const input = iterable ? arg.arguments.at(0) : method.receiver;
  if (!input) return true;
  const position = owner.parent.parameters.indexOf(owner);
  if (method.key === "reduce" || method.key === "reduceRight") {
    if (!position) add(arg.arguments[1], keys);
    if (position <= 1) add(input, [undefined, ...keys]);
    if (position === 3) add(input, keys);
  } else {
    for (const next of collections.iterationPaths(
      { source: input, kind: iterable ? "iterable" : "method" },
      position,
      keys,
    ))
      add(input, next);
  }
  return true;
}
