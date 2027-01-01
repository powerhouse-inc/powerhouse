import ts from "typescript-5.9";
import { sourceOrder } from "./source-order.js";
import type { Allocation } from "./construction-inputs.js";
import {
  type PropertyInputs,
  type Write,
  type Rebinding,
  type Store,
  type Assignments,
  type Collection,
  type Insertion,
  memberStore,
  recordAllocation,
  propertyStorage,
  fieldKeys,
  classInputs,
  literalInput,
  ownField,
  setterInputs,
} from "./property-lookup.js";
import {
  type Invocation,
  enclosingCall,
  argumentAt,
  positionalArgument,
  callParameter,
  directArgument,
  inputKey,
} from "./key-inputs.js";
import { arrayPositions } from "./array-positions.js";
import { type IndexSourceGraph, propertyName, unwrap } from "./source-graph.js";

import {
  type BindingReader,
  type CallInputs,
  sameCalls,
  callSites,
  returned,
  callable,
  parameterInput,
  callbackInput,
} from "./call-inputs.js";
import {
  type Add,
  type Path,
  arrayWriters,
  getterResult,
  ownEntry,
  keyOf,
} from "./collection-inputs.js";
// Indexing each store separately would walk the entire prefix of a fluent
// chain for every write. Direct calls returning an unchanged parameter or
// their receiver have one stable origin. Snapshot the direct calls before
// the work queue starts adding late bindings for callbacks.
function storeOrigins(graph: IndexSourceGraph, calls: Calls) {
  const direct = new Map(calls.byNode);
  const origins = new Map<ts.CallExpression, ts.Expression>();
  function next(call: ts.CallExpression) {
    const sites = direct.get(call);
    if (sites?.length !== 1) return;
    const [site] = sites;
    if (
      site.via ||
      site.list ||
      site.iteration ||
      calls.constructions.has(call)
    )
      return;
    const { fn, receiver } = site;
    if (calls.rebound.has(fn)) return;
    const results = new Set<ts.Expression | undefined>();
    returned(fn, (result) => results.add(result && unwrap(result)));
    if (results.size !== 1) return;
    const [result] = results;
    if (!result) return;
    if (result.kind === ts.SyntaxKind.ThisKeyword && !ts.isArrowFunction(fn))
      return receiver;
    if (!ts.isIdentifier(result) || site.args.some(ts.isSpreadElement)) return;
    const param = graph.symbol(result)?.valueDeclaration;
    if (
      param &&
      ts.isParameter(param) &&
      !param.initializer &&
      !calls.rebound.has(param)
    )
      return argumentAt(param, site);
  }
  return (call: ts.CallExpression) => {
    const visited = new Set<ts.CallExpression>();
    let value: ts.Expression = call;
    while (ts.isCallExpression(value) && !visited.has(value)) {
      const known = origins.get(value);
      if (known) {
        value = known;
        break;
      }
      visited.add(value);
      const input = next(value);
      if (!input) break;
      value = graph.resolve(input, "binding");
    }
    for (const item of visited) origins.set(item, value);
    return value;
  };
}

// A direct assignment immediately followed by a read always replaces the
// old slot in this invocation. A guard or a logical assignment can keep it.
function overwritten(read: ts.Expression, assignment: ts.Node) {
  if (
    !ts.isBinaryExpression(assignment) ||
    assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    !ts.isExpressionStatement(assignment.parent)
  )
    return false;
  const statement = ts.findAncestor(
    read.parent,
    (node) => ts.isStatement(node) || ts.isFunctionLike(node),
  );
  // Returning a function saves a reader. It can run after another write.
  return (
    !!statement &&
    ts.isStatement(statement) &&
    statement.parent === assignment.parent.parent &&
    statement.pos === assignment.parent.end
  );
}

// Reading a property into a top-level constant takes a snapshot. A later
// straight-line assignment to that slot cannot change the saved value.
function savedBefore(read: ts.Expression, write: Write) {
  const statement = write.statement;
  if (
    !statement ||
    statement.getSourceFile() !== read.getSourceFile() ||
    read.end >= statement.pos
  )
    return false;
  let current: ts.Node = read;
  while (
    ts.isPropertyAccessExpression(current.parent) ||
    ts.isElementAccessExpression(current.parent)
  )
    current = current.parent;
  if (ts.isSpreadAssignment(current.parent)) current = current.parent.parent;
  const variable = current.parent;
  return (
    ts.isVariableDeclaration(variable) &&
    variable.initializer === current &&
    (current !== read || !ts.isIdentifier(variable.name)) &&
    ts.isVariableDeclarationList(variable.parent) &&
    !!(variable.parent.flags & ts.NodeFlags.Const) &&
    ts.isVariableStatement(variable.parent.parent) &&
    ts.isSourceFile(variable.parent.parent.parent)
  );
}

function sameBinding(
  graph: IndexSourceGraph,
  input: ts.Expression,
  binding: ts.Declaration,
) {
  const value = unwrap(input);
  return (
    ts.isIdentifier(value) && graph.symbol(value)?.valueDeclaration === binding
  );
}

function plainAssignment(source: ts.Expression) {
  const parent = source.parent;
  return (
    ts.isVariableDeclaration(parent) ||
    (ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      parent.right === source)
  );
}

function onlyDefault(
  graph: IndexSourceGraph,
  parameter: ts.ParameterDeclaration,
  change: Rebinding | undefined,
) {
  if (
    !change ||
    change.path.length ||
    change.rest !== undefined ||
    !plainAssignment(change.source)
  )
    return false;
  const expr = unwrap(change.source);
  return (
    ts.isBinaryExpression(expr) &&
    (expr.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) &&
    sameBinding(graph, expr.left, parameter)
  );
}

export function captureWrites(graph: IndexSourceGraph) {
  const writes: Write[] = [];
  const rebound = new Map<ts.Declaration, (Rebinding | undefined)[]>();
  const insertions = new Map<ts.Expression, Store>();
  const calls = {
    rebound,
    setterPaths: new WeakMap<CallInputs, Path>(),
    precedes: sourceOrder(graph),
    fieldKey: fieldKeys(graph),
    arrays: arrayPositions(graph),
    reordered: new Set<ts.ArrayLiteralExpression>(),
    insertions: new Map<Collection, Map<Insertion["node"], Insertion[]>>(),
    ...callSites(graph, rebound),
  };
  const merges: { to: ts.Expression; from: ts.ObjectLiteralExpression }[] = [];
  // Keep actual reassignments separate from call arguments. Reassigning
  // either half of a setter invalidates the caller's key/receiver pairing.
  function target(
    input: ts.Expression,
    source?: ts.Expression,
    path: Path = [],
    rest?: Rebinding["rest"],
  ) {
    const expr = unwrap(input);
    if (
      ts.isPropertyAccessExpression(expr) ||
      ts.isElementAccessExpression(expr)
    ) {
      const assignment = expr.parent;
      const statement =
        ts.isBinaryExpression(assignment) &&
        ts.isExpressionStatement(assignment.parent) &&
        ts.isSourceFile(assignment.parent.parent)
          ? assignment.parent
          : undefined;
      const write = {
        site: expr,
        target: expr.expression,
        key: ts.isElementAccessExpression(expr)
          ? keyOf(graph, expr.argumentExpression)
          : calls.fieldKey(expr.name),
        computed: ts.isElementAccessExpression(expr)
          ? expr.argumentExpression
          : undefined,
        statement,
      };
      writes.push(write);
      // A single destructuring assignment can fill multiple slots.
      // Keep the path from its right hand side to each destination.
      if (source)
        insertions.set(memberStore(source) ?? expr, {
          ...write,
          input: { source, path, rest },
        });
      else if (ts.isDeleteExpression(expr.parent))
        insertions.set(expr, { ...write, deleted: true });
    } else if (ts.isIdentifier(expr)) {
      const binding = graph.symbol(expr)?.valueDeclaration;
      if (!binding) return;
      // Only a plain identity assignment preserves the binding. Compound
      // assignments and destructuring read the source differently.
      if (
        source &&
        !path.length &&
        rest === undefined &&
        plainAssignment(source) &&
        sameBinding(graph, source, binding)
      )
        return;
      const values = rebound.get(binding) ?? [];
      // Remember unknown writes too, such as ++k or a for-in binding.
      values.push(source ? { source, path, rest } : undefined);
      rebound.set(binding, values);
    } else if (ts.isArrayLiteralExpression(expr)) {
      for (const [i, element] of expr.elements.entries()) {
        if (ts.isSpreadElement(element))
          target(element.expression, source, path, i);
        else target(element, source, [...path, String(i)]);
      }
    } else if (ts.isObjectLiteralExpression(expr)) {
      for (const member of expr.properties) {
        if (ts.isSpreadAssignment(member))
          target(member.expression, source, path, "object");
        else if (ts.isPropertyAssignment(member))
          target(member.initializer, source, [
            ...path,
            propertyName(member.name),
          ]);
        else if (ts.isShorthandPropertyAssignment(member)) {
          target(member.name, source, [...path, member.name.text]);
          if (member.objectAssignmentInitializer)
            target(member.name, member.objectAssignmentInitializer);
        }
      }
    } else if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.EqualsToken
    )
      target(expr.left, source, path);
  }

  // A var initializer can assign to a parameter or an earlier var in the
  // same function. Trace each assigned name, including loop bindings and
  // defaults, exactly as we do for a later assignment to that symbol.
  function redeclaration(node: ts.VariableDeclaration) {
    const list = node.parent;
    if (
      !ts.isVariableDeclarationList(list) ||
      list.flags & ts.NodeFlags.BlockScoped
    )
      return;
    const loop = list.parent;
    if (
      !node.initializer &&
      !ts.isForOfStatement(loop) &&
      !ts.isForInStatement(loop)
    )
      return;
    function visit(binding: ts.VariableDeclaration | ts.BindingElement) {
      const name = binding.name;
      if (!ts.isIdentifier(name)) {
        for (const field of name.elements)
          if (ts.isBindingElement(field)) visit(field);
        return;
      }
      const original = graph.symbol(name)?.valueDeclaration;
      if (!original || original === binding) return;
      const path: (string | undefined)[] = [];
      let rest: Rebinding["rest"];
      let current: ts.Node = binding;
      while (ts.isBindingElement(current)) {
        if (current.initializer)
          target(name, current.initializer, [...path], rest);
        if (current.dotDotDotToken) {
          const pattern = current.parent;
          rest = ts.isArrayBindingPattern(pattern)
            ? pattern.elements.indexOf(current)
            : "object";
        } else path.unshift(graph.bindingKey(current));
        current = current.parent.parent;
      }
      if (node.initializer) target(name, node.initializer, path, rest);
      else if (ts.isForOfStatement(loop))
        target(name, loop.expression, [undefined, ...path], rest);
      else target(name);
    }
    visit(node);
  }

  function call(
    node: ts.CallExpression | ts.NewExpression,
    callee: ts.Expression,
  ) {
    if (calls.collect(node, callee) || ts.isNewExpression(node)) return;
    const access = calls.collections.methodOf(node);
    if (!access?.key || typeof access.key !== "string") return;
    const { key, receiver, args } = access;
    if (key === "set" || key === "add" || arrayWriters.has(key))
      insertions.set(node, {
        target: receiver,
        computed: key === "set" ? positionalArgument(args, 0) : undefined,
      });
    if (arrayWriters.has(key)) writes.push({ site: node, target: receiver });
    const input = node.arguments.at(0);
    if (!input) return;
    const owner = graph.resolve(receiver);
    if (!ts.isIdentifier(owner) || graph.symbol(owner)?.valueDeclaration)
      return;
    const object = owner.text === "Object";
    if (!object && owner.text !== "Reflect") return;
    if (object && (key === "assign" || key === "defineProperties")) {
      for (const source of node.arguments.slice(1)) {
        insertions.set(source, {
          target: input,
          input: {
            source,
            path: [],
            copy: key === "assign" ? "properties" : "descriptors",
          },
        });
        const record = graph.resolve(source);
        if (!ts.isObjectLiteralExpression(record))
          writes.push({ site: node, target: input });
        else if (
          key !== "assign" ||
          !ts.isObjectLiteralExpression(unwrap(input))
        ) {
          merges.push({ to: input, from: record });
          for (const field of record.properties)
            writes.push({
              site: node,
              target: input,
              key: propertyName(field.name),
            });
        }
      }
    } else if (key === "setPrototypeOf") {
      writes.push({ site: node, target: input });
      const prototype = node.arguments.at(1);
      if (prototype)
        insertions.set(node, {
          target: input,
          input: { source: prototype, path: [], copy: "prototype" },
        });
    } else if (
      key === "defineProperty" ||
      (!object && (key === "set" || key === "deleteProperty"))
    ) {
      const arg = node.arguments.at(1);
      const write = {
        site: node,
        target: key === "set" ? (node.arguments.at(3) ?? input) : input,
        key: keyOf(graph, arg),
        computed: arg,
      };
      writes.push(write);
      const source = node.arguments.at(2);
      if (key === "deleteProperty")
        insertions.set(node, { ...write, deleted: true });
      else if (source) {
        insertions.set(node, {
          ...write,
          dispatch:
            key === "set" && node.arguments.length >= 4 ? input : undefined,
          input: {
            source,
            path: [],
            copy: key === "defineProperty" ? "descriptor" : undefined,
          },
        });
      }
    }
  }
  // A loop with a private, unmodified binding can only write the keys
  // in its tuple. Do not narrow a captured variable read after iteration.
  function iterationKeys(expr: ts.Expression) {
    if (!ts.isIdentifier(expr)) return;
    const owner = graph.symbol(expr)?.valueDeclaration;
    if (
      !owner ||
      !ts.isVariableDeclaration(owner) ||
      !ts.isIdentifier(owner.name) ||
      !ts.isVariableDeclarationList(owner.parent) ||
      !(owner.parent.flags & ts.NodeFlags.BlockScoped)
    )
      return;
    const loop = ts.findAncestor(
      expr,
      (node) => ts.isForOfStatement(node) || ts.isFunctionLike(node),
    );
    if (
      !loop ||
      !ts.isForOfStatement(loop) ||
      loop.awaitModifier ||
      expr.pos < loop.statement.pos
    )
      return;
    const binding = loop.initializer;
    if (
      binding !== owner.parent &&
      !(
        ts.isIdentifier(binding) &&
        graph.symbol(binding)?.valueDeclaration === owner
      )
    )
      return;
    const source = unwrap(loop.expression);
    if (
      !ts.isArrayLiteralExpression(source) ||
      !graph.localUses(owner).every((ref) => ref === expr || ref === binding)
    )
      return;
    const keys = new Set<string>();
    for (const value of source.elements) {
      const key = keyOf(graph, value);
      if (key === undefined) return;
      keys.add(key);
    }
    return keys;
  }
  // A generic setter may use the captured key on a different object.
  // Pair its receiver and key per invocation, or keep the broad write
  // if we cannot prove both came from that invocation.
  function paired(write: Write): Write[] {
    if (write.key !== undefined || !write.computed) return [write];
    const pairs: Write[] = [];
    const pending = [write];
    const seen = new Map<ts.Expression, Set<ts.Expression>>();
    for (const item of pending) {
      if (!item.computed || item.key !== undefined) {
        pairs.push(item);
        continue;
      }
      const keys = seen.get(item.target) ?? new Set();
      if (keys.has(item.computed)) continue;
      keys.add(item.computed);
      seen.set(item.target, keys);
      const values = iterationKeys(item.computed);
      if (values) {
        for (const key of values) pairs.push({ ...item, key });
        continue;
      }
      const computedKey = graph.resolveKey(item.computed);
      const key = callParameter(
        computedKey && graph.symbol(computedKey)?.valueDeclaration,
        calls,
      );
      const receiver = callParameter(
        graph.symbol(graph.resolve(item.target))?.valueDeclaration,
        calls,
      );
      if (
        !key ||
        !receiver ||
        receiver.parameter.parent !== key.parameter.parent ||
        receiver.parameter.initializer
      ) {
        pairs.push(item);
        continue;
      }
      const sites = calls.byFunction.get(key.parameter.parent);
      if (!sites?.length) return [write];
      for (const site of sites) {
        const target = directArgument(receiver, site);
        if (!target || site.via?.length) return [write];
        const computed = directArgument(key, site);
        pending.push({
          site: item.site,
          target,
          computed,
          key: keyOf(graph, computed),
        });
      }
    }
    return pairs.length ? pairs : [write];
  }

  function index(assignments: Assignments) {
    const bindSetters = setterInputs(graph, insertions, calls.precedes);
    const originOfStore = insertions.size
      ? storeOrigins(graph, calls)
      : undefined;
    // Index insertions and forwarded calls together. A collection may live
    // in a class field, constructor property or helper parameter.
    for (const [node, store] of insertions) {
      const { target } = store;
      calls.track(({ read, changed }) => {
        trace(
          graph,
          assignments,
          calls,
          target,
          (value, _, via, instance, pair) => {
            const member = graph.memberAccess(value);
            const owner =
              member?.key === "prototype"
                ? propertyStorage(graph, graph.resolve(member.receiver))
                : undefined;
            const onPrototype = !!owner && !recordAllocation(graph, owner);
            // Even a call with unknown implementation has a stable result
            // when saved in a variable. Record writes there as well as on
            // the arguments or shared object the function may have returned.
            const expr = onPrototype
              ? owner
              : ts.isNewExpression(value) ||
                  ts.isCallExpression(value) ||
                  ts.isArrayLiteralExpression(value)
                ? value
                : (store.input || store.deleted) &&
                  propertyStorage(graph, value);
            if (!expr) return false;
            const allocated =
              !ts.isCallExpression(value) ||
              calls.constructions.has(value) ||
              recordAllocation(graph, value) ||
              !!calls.collections.resultStorage(value);
            if (
              !store.input &&
              ts.isArrayLiteralExpression(expr) &&
              ts.isCallExpression(node) &&
              graph.memberAccess(node.expression)?.key !== "push"
            )
              calls.reordered.add(expr);
            // Rebinding a callback can revisit this store. Deduplicate
            // contexts only within that store, even for a large registry.
            const stores =
              calls.insertions.get(expr) ??
              new Map<Insertion["node"], Insertion[]>();
            const entries = stores.get(node) ?? [];
            if (
              entries.some(
                (entry) =>
                  entry.pair === pair &&
                  entry.instance === instance &&
                  entry.onPrototype === onPrototype &&
                  sameCalls(entry.via, via),
              )
            )
              return allocated;
            const entry = { node, ...store, via, instance, pair, onPrototype };
            const setters = bindSetters(expr, entry, (site, path) => {
              calls.record(site);
              if (path.length) calls.setterPaths.set(site, path);
              changed(site.fn);
            });
            entries.push({ ...entry, setters });
            stores.set(node, entries);
            calls.insertions.set(expr, stores);
            changed(expr);
            return allocated;
          },
          { read, originOfStore },
        );
      });
    }
    calls.resolve((callee, mark, observe) =>
      trace(graph, assignments, calls, callee, mark, observe),
    );
    // Eliminate a local parameter's fallback only after all its possible
    // callers have been collected. An indirect or missing argument is unknown.
    for (const [parameter, changes] of rebound) {
      if (
        !ts.isParameter(parameter) ||
        parameter.dotDotDotToken ||
        !changes.every((change) => onlyDefault(graph, parameter, change))
      )
        continue;
      const sites = calls.byFunction.get(parameter.parent);
      if (
        sites?.length &&
        calls.onlyDirectCalls(parameter.parent) &&
        sites.every((site) => {
          const arg = argumentAt(parameter, site);
          const value = arg && graph.resolveKey(arg);
          return (
            value &&
            (ts.isObjectLiteralExpression(value) ||
              ts.isArrayLiteralExpression(value) ||
              (ts.isStringLiteralLike(value) && value.text.length > 0) ||
              (ts.isNumericLiteral(value) && Number(value.text) !== 0))
          );
        })
      )
        rebound.delete(parameter);
    }
    // Trace each independent receiver once. A helper returning its input
    // can form a long chain. Keep links between receivers instead of
    // copying every earlier write into each result along the chain.
    type Origin = { writes: Write[]; incoming: Set<Origin> };
    const roots = new Map<ts.Expression, Origin>();
    const locations = new Map<ts.Expression, Set<Origin>>();
    function origin(expr: ts.Expression) {
      const value = graph.resolve(expr, "binding");
      let source = roots.get(value);
      if (!source) {
        source = { writes: [], incoming: new Set() };
        roots.set(value, source);
      }
      return source;
    }
    for (const write of writes)
      for (const pair of paired(write)) origin(pair.target).writes.push(pair);
    for (const { to } of merges) origin(to);
    for (const [root, source] of roots) {
      trace(graph, assignments, calls, root, (value, independent) => {
        const at = locations.get(value) ?? new Set<Origin>();
        at.add(source);
        locations.set(value, at);
        // The same parameter can mean different things in two calls.
        // Retain the active arguments until the trace leaves the call.
        if (!independent || value === root || !roots.has(value)) return false;
        origin(value).incoming.add(source);
        return true;
      });
    }
    for (const { from, to } of merges) {
      const target = origin(to);
      for (const source of locations.get(from) ?? [])
        target.incoming.add(source);
    }
    function* writesTo(receiver: ts.Expression, key: string | undefined) {
      const pending = new Set(locations.get(receiver));
      for (const source of pending) {
        for (const write of source.writes)
          if (key === undefined || write.key === undefined || key === write.key)
            yield write;
        for (const input of source.incoming) pending.add(input);
      }
    }
    function writeSite(expr: ts.Expression, selected?: readonly string[]) {
      const receiver = graph.resolve(expr);
      const key =
        ts.isArrayLiteralExpression(receiver) &&
        selected?.length &&
        ["map", "forEach", "length"].includes(selected[0])
          ? undefined
          : selected?.[0];
      for (const write of writesTo(receiver, key))
        if (!savedBefore(expr, write)) return write.site ?? write.target;
    }
    // Only plain records and unconditional module stores can establish a
    // fixed field. Resolve the whole receiver chain at the same read, so
    // changing a parent or writing through an alias also invalidates it.
    function stored(
      read: ts.Expression,
      receiver: ts.Expression,
      key: string,
      invokedAt: ts.Node,
      includeLiteral = false,
    ) {
      const deferred = ts.findAncestor(read, ts.isFunctionLike);
      const at = deferred ? invokedAt : read;
      const records = new Map<
        ts.Expression,
        ts.ObjectLiteralExpression | undefined
      >();
      function record(
        input: ts.Expression,
      ): ts.ObjectLiteralExpression | undefined {
        const expr = graph.resolve(input, "binding");
        if (records.has(expr)) return records.get(expr);
        if (records.size >= 64) return;
        records.set(expr, undefined);
        let value: ts.ObjectLiteralExpression | undefined;
        if (ts.isObjectLiteralExpression(expr)) {
          if (
            expr.properties.every(
              (field) =>
                (ts.isPropertyAssignment(field) ||
                  ts.isShorthandPropertyAssignment(field)) &&
                !ts.isComputedPropertyName(field.name) &&
                propertyName(field.name) !== "__proto__",
            )
          )
            value = expr;
        } else {
          const member = graph.memberAccess(expr);
          if (member?.key !== undefined) {
            const child = field(member.receiver, member.key, true);
            if (child) value = record(child);
          }
        }
        records.set(expr, value);
        return value;
      }
      function field(
        target: ts.Expression,
        name: string,
        parent: boolean,
      ): ts.Expression | undefined {
        if (name === "__proto__") return;
        const owner = record(target);
        if (!owner) return;
        // Keep an initializer's access path. Resolving it here would
        // erase a reassigned receiver before the write check sees it.
        const literal = owner.properties.findLast(
          (member) => member.name && propertyName(member.name) === name,
        );
        let input =
          literal && ts.isPropertyAssignment(literal)
            ? literal.initializer
            : literal && ts.isShorthandPropertyAssignment(literal)
              ? literal.name
              : undefined;
        // The ordinary evaluator already understands literal fields.
        if (input && !parent) return;
        for (const write of writesTo(owner, name)) {
          if (!deferred && savedBefore(read, write)) continue;
          const statement = write.statement;
          if (
            input ||
            write.key !== name ||
            !statement ||
            !ts.isExpressionStatement(statement) ||
            !calls.precedes(statement, at) ||
            record(write.target) !== owner
          )
            return;
          const assignment = statement.expression;
          if (
            !ts.isBinaryExpression(assignment) ||
            assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken
          )
            return;
          input = assignment.right;
        }
        return input;
      }
      return field(receiver, key, includeLiteral);
    }
    return { writeSite, stored, rebound };
  }
  return { target, redeclaration, call, index };
}

type Calls = PropertyInputs &
  ReturnType<typeof callSites> & {
    rebound: ReadonlyMap<ts.Declaration, readonly (Rebinding | undefined)[]>;
    setterPaths: WeakMap<CallInputs, Path>;
    arrays: ReturnType<typeof arrayPositions>;
    reordered: ReadonlySet<ts.ArrayLiteralExpression>;
  };
type State = {
  expr: ts.Expression;
  path: Path;
  frame?: Invocation;
  via?: readonly CallInputs[];
  wide?: boolean;
  instance?: Allocation;
  lookup?: { receiver: Allocation; depth: number };
  read?: ts.Expression;
  initializer?: { owner: ts.PropertyDeclaration; receiver: ts.Expression };
};

function allocatesField(graph: IndexSourceGraph, initializer: ts.Expression) {
  const value = unwrap(initializer);
  return (
    ts.isArrayLiteralExpression(value) ||
    ts.isNewExpression(value) ||
    recordAllocation(graph, value)
  );
}

// A stored value can come from a previous call. Keep the invocation that
// owns the storage (for example a cache factory), not the current reader.
function storageFrame(storage: ts.Node, frame?: Invocation) {
  const owner = ts.findAncestor(storage.parent, ts.isFunctionLike);
  return owner && enclosingCall(frame, owner);
}

function reboundPath(input: Rebinding, path: Path) {
  if (input.rest !== undefined && !path.length) return;
  const keys = [...path];
  if (typeof input.rest === "number" && keys[0] !== undefined)
    keys[0] = String(input.rest + Number(keys[0]));
  return [...input.path, ...keys];
}

// Destructuring into a rest binding creates a shallow copy. A write
// to the copy does not reach the source. A write inside an element can.
function writeBinding(
  graph: IndexSourceGraph,
  declaration: ts.Declaration | undefined,
  path: Path,
  calls: Calls,
  frame?: Invocation,
) {
  if (!declaration || !ts.isBindingElement(declaration)) return;
  let current: ts.Node = declaration;
  const keys = [...path];
  while (ts.isBindingElement(current)) {
    if (!current.dotDotDotToken) {
      const name = current.propertyName;
      const key =
        name && ts.isComputedPropertyName(name)
          ? inputKey(graph, calls, name.expression, frame)
          : graph.bindingKey(current);
      keys.unshift(typeof key === "string" ? key : undefined);
    } else {
      if (!keys.length) return;
      const pattern = current.parent;
      if (ts.isArrayBindingPattern(pattern) && keys[0] !== undefined) {
        keys[0] = String(pattern.elements.indexOf(current) + Number(keys[0]));
      }
    }
    current = current.parent.parent;
  }
  if (ts.isVariableDeclaration(current) || ts.isParameter(current))
    return { owner: current, keys };
}

// Start at the receiver of a write. Walk back through the property path,
// destructuring and concrete helper arguments that supplied the receiver.
// An unknown key selects any element, as does iteration over a collection.
function trace(
  graph: IndexSourceGraph,
  assignments: Assignments,
  calls: Calls,
  root: ts.Expression,
  mark: (
    value: ts.Expression,
    independent: boolean,
    via?: readonly CallInputs[],
    instance?: Allocation,
    pair?: boolean,
  ) => boolean,
  traceCalls?: BindingReader & {
    originOfStore?: ReturnType<typeof storeOrigins>;
  },
) {
  const getterReads = new WeakMap<CallInputs, ts.Expression>();
  const pending: State[] = [];
  const seen = new Map<
    ts.Expression,
    Map<CallInputs | undefined, Set<string>>
  >();
  let invocation = 0;
  const callIds = new Map<CallInputs | ts.Node, number>();
  function callId(site: CallInputs | ts.Node) {
    if (!callIds.has(site)) callIds.set(site, callIds.size);
    return callIds.get(site);
  }
  // A registry may return its own receiver. Revisiting the same call
  // under the same parent is a cycle, not a fresh invocation.
  const frames = new Map<Invocation | undefined, Map<CallInputs, Invocation>>();
  function enter(site: CallInputs, parent?: Invocation): Invocation {
    let children = frames.get(parent);
    if (!children) {
      children = new Map();
      frames.set(parent, children);
    }
    const known = children.get(site);
    if (known) return known;
    const frame = { ...site, site, parent, id: ++invocation };
    children.set(site, frame);
    return frame;
  }
  function scope(site: Pick<CallInputs, "via">, frame?: Invocation) {
    if (!site.via) return frame;
    let parent = frame;
    // Follow the path from the callback back to its caller. A helper
    // return may already have fixed some of these arguments.
    let current = frame;
    while (current && !site.via.some((input) => input.fn === current?.fn))
      current = current.parent;
    const active = current
      ? site.via.findIndex((input) => input.fn === current?.fn)
      : -1;
    if (active >= 0) {
      for (const input of site.via.slice(active)) {
        if (!current) break;
        if (current.site !== input) return null;
        current = current.parent;
      }
    }
    const end = active < 0 ? site.via.length : active;
    for (let i = end - 1; i >= 0; i--) parent = enter(site.via[i], parent);
    return parent;
  }
  // A key forwarded through save(k,v) then put(k,v) resolves from
  // the inside out. Insert each newly discovered caller outside its
  // callee so that the value follows the same chain as the key.
  function supply(
    site: CallInputs,
    frame: Invocation | undefined,
    outside: Invocation | undefined,
  ) {
    const parent = scope(site, outside);
    if (parent === null) return null;
    const inner: CallInputs[] = [];
    for (
      let current = frame;
      current && current !== outside;
      current = current.parent
    )
      inner.push(current.site);
    let result = enter(site, parent);
    for (let index = inner.length - 1; index >= 0; index--)
      result = enter(inner[index], result);
    return result;
  }
  // Even a local loop variable can capture the collection of the
  // particular factory call on which this method was invoked.
  const method = ts.findAncestor(root.parent, ts.isFunctionLike);
  if (
    method &&
    ts.isMethodDeclaration(method) &&
    ts.isObjectLiteralExpression(method.parent)
  ) {
    traceCalls?.read(method);
    const sites = calls.byFunction.get(method);
    if (sites?.length && sites.every((site) => site.via?.length))
      for (const site of sites)
        pending.push({
          expr: root,
          path: [],
          frame: enter(site, scope(site) ?? undefined),
          via:
            traceCalls && ts.isCallExpression(root)
              ? [site, ...(site.via ?? [])]
              : undefined,
        });
  }
  if (!pending.length) pending.push({ expr: root, path: [] });
  function arrayChanged(array: ts.ArrayLiteralExpression | ts.CallExpression) {
    traceCalls?.read(array);
    return calls.insertions.has(array);
  }
  for (const state of pending) {
    const resolved = graph.resolve(state.expr, "binding");
    const value =
      traceCalls?.originOfStore &&
      !state.frame &&
      !state.path.length &&
      ts.isCallExpression(resolved)
        ? traceCalls.originOfStore(resolved)
        : resolved;
    // Limit expanding paths within one call. Independent callers of a
    // popular helper must not use up one another's recursion budget.
    const callers =
      seen.get(value) ?? new Map<CallInputs | undefined, Set<string>>();
    const caller = state.wide
      ? undefined
      : (state.frame?.site ?? state.via?.[0]);
    const paths = callers.get(caller) ?? new Set<string>();
    if (paths.has("*")) continue;
    const wide = state.wide || paths.size >= 64 || state.path.length > 64;
    const frame = wide ? undefined : state.frame;
    const ownOnly =
      !wide &&
      state.path[0] === ownEntry &&
      (ts.isNewExpression(value) ||
        (ts.isCallExpression(value) && calls.constructions.has(value)) ||
        ts.isArrayLiteralExpression(value) ||
        !!propertyStorage(graph, value));
    const path = wide
      ? [undefined]
      : ownOnly
        ? [undefined, ...state.path.slice(1)]
        : state.path;
    const via = wide ? undefined : state.via;
    // Resolving an aliased constructor may prepend paths (for example,
    // the key of a destructured binding). Only its original prototype
    // lookup should bind the getter to the allocated instance.
    const lookup = wide ? undefined : state.lookup;
    const instance = wide
      ? undefined
      : lookup?.depth === path.length
        ? lookup.receiver
        : state.instance;
    const read = wide ? undefined : state.read;
    const initializer = wide ? undefined : state.initializer;
    const id = wide
      ? "*"
      : JSON.stringify([
          frame?.id,
          state.path,
          via?.map(callId),
          instance && callId(instance),
          lookup && callId(lookup.receiver),
          lookup?.depth,
          read && callId(read),
          initializer && callId(initializer.owner),
          initializer && callId(initializer.receiver),
        ]);
    if (paths.has(id)) continue;
    paths.add(id);
    callers.set(caller, paths);
    seen.set(value, callers);
    function enqueue(
      expr: ts.Expression | undefined,
      keys: Path,
      context?: Invocation,
      callers = via,
      access = read,
    ) {
      if (expr)
        pending.push({
          expr,
          path: keys,
          frame: context,
          via: callers,
          wide,
          read: access,
          lookup:
            lookup && keys[keys.length - lookup.depth] === "prototype"
              ? lookup
              : undefined,
          initializer,
        });
    }
    // A computed property and a Map lookup can both select a key
    // supplied by a caller. Revisit the entire read in that invocation,
    // so the receiver and the key still refer to the same arguments.
    function followKeyCalls(key: ReturnType<typeof inputKey> | Path[number]) {
      if (
        typeof key !== "object" ||
        !("parent" in key) ||
        wide ||
        enclosingCall(frame, key.parent) ||
        (!traceCalls && !calls.onlyDirectCalls(key.parent))
      )
        return false;
      traceCalls?.read(key.parent);
      const candidates = calls.byFunction.get(key.parent);
      if (!candidates?.length) return false;
      for (const site of candidates) {
        const context = supply(site, frame, key.outside);
        if (context === null || via?.includes(site)) continue;
        enqueue(value, path, context, [
          ...(via ?? []),
          site,
          ...(site.via ?? []),
        ]);
      }
      return true;
    }
    const add: Add = (next, keys = path) => enqueue(next, keys, frame);
    function addCreators(sites: CallInputs[], creator?: Invocation) {
      while (creator && !sites.includes(creator.site)) {
        sites.push(creator.site);
        const call = calls.invocation.get(creator.site);
        creator = call && storageFrame(call, creator.parent);
      }
    }
    function captured(node: ts.Node) {
      if (!traceCalls || !frame) return via;
      const bound = ts.findAncestor(
        node.parent,
        (n) => ts.isFunctionLike(n) && !!enclosingCall(frame, n),
      );
      // A forwarded method may already include the call that owns its
      // callback. Adding that call twice would hide the outer factory.
      if (!bound || via?.includes(frame.site)) return via;
      const sites = [...(via ?? []), frame.site, ...(frame.via ?? [])];
      // A constructor can allocate storage for multiple factory calls.
      // Match its enclosing creator too, even when both instances use
      // the same new expression in the factory body.
      if (ts.isConstructorDeclaration(frame.fn) && frame.receiver)
        addCreators(sites, storageFrame(frame.receiver, frame.parent));
      return sites;
    }
    // A field is initialized once per allocation. Follow the calls that
    // actually produced the allocation. A later reader returning a cached
    // instance does not own it, even when reached through another helper.
    function classField(expr: ts.Expression, storage: Allocation, keys: Path) {
      const allocated = allocatesField(graph, expr);
      const factory = storageFrame(storage, frame);
      const receiver =
        (factory && calls.invocation.get(factory.site)) ?? storage;
      const instance = allocated ? receiver : undefined;
      const context = allocated ? factory : frame;
      let callers = via;
      if (allocated && factory && traceCalls?.originOfStore && !wide) {
        const owners = [...(callers ?? [])];
        addCreators(owners, factory);
        callers = owners;
      }
      pending.push({
        expr,
        path: keys,
        frame: context,
        via: callers,
        wide,
        instance,
        read,
        initializer: ts.isPropertyDeclaration(expr.parent)
          ? { owner: expr.parent, receiver }
          : initializer,
      });
    }
    function inserted(
      value: Collection,
      keys: Path,
      own?: ReturnType<typeof ownField>,
    ) {
      if (!keys.length) return;
      traceCalls?.read(value);
      const sites = calls.insertions.get(value);
      if (!sites?.size) return;
      // A method can also reach a collection shared by every factory
      // invocation. Its current receiver cannot restrict earlier inserts.
      const active = instance ? frame : storageFrame(value, frame);
      for (const entries of sites.values())
        for (const entry of entries) {
          if (
            entry.deleted ||
            own?.ignored.has(entry) ||
            (entry.via && own?.hidden.has(entry.via[0]?.fn))
          )
            continue;
          // Function statics and prototype fields can have the same key.
          if (entry.onPrototype && (keys[0] !== "prototype" || keys.length < 2))
            continue;
          // An entries array can be reordered. A numeric read may select
          // any of its pairs, but the field inside the pair remains precise.
          if (entry.pair && keys.length < 2) continue;
          const path = entry.onPrototype || entry.pair ? keys.slice(1) : keys;
          // Assigning through an accessor calls its setter. Only the
          // getter can tell us what was saved for subsequent reads.
          if (typeof path[0] === "string" && entry.setters?.has(path[0]))
            continue;
          if (entry.instance && instance && entry.instance !== instance) {
            const creator = storageFrame(entry.instance, frame);
            if (
              !ts.isNewExpression(entry.instance) ||
              !creator ||
              calls.invocation.get(creator.site) !== instance
            )
              continue;
          }
          if (savedBefore(state.expr, entry)) continue;
          if (
            !entry.input &&
            ts.isCallExpression(entry.node) &&
            ts.isArrayLiteralExpression(value) &&
            !calls.reordered.has(value) &&
            path[0] !== undefined
          ) {
            const offset = calls.arrays.position(value, entry.node);
            if (offset !== undefined) {
              const i = Number(path[0]) - offset;
              if (Number.isSafeInteger(i) && i >= 0)
                add(entry.node.arguments.at(i), path.slice(1));
              continue;
            }
          }
          const current =
            path[0] !== undefined &&
            ts.isBinaryExpression(entry.node) &&
            overwritten(state.expr, entry.node) &&
            graph.resolve(entry.target, "binding") === value &&
            (entry.key ?? inputKey(graph, calls, entry.computed, frame)) ===
              path[0];
          const first = scope(entry, current ? frame : active);
          if (first === null) continue;
          // A shared record or Map can be filled by many calls to one wrapper.
          // Keep the value and its key in the same invocation even when
          // resolving the receiver itself didn't need any arguments.
          const contexts = [first];
          for (const context of contexts) {
            const key =
              entry.key ??
              inputKey(
                graph,
                calls,
                entry.computed,
                context,
                entry.input ? "property" : "map",
              );
            if (typeof key === "object" && "parent" in key && !wide) {
              traceCalls?.read(key.parent);
              const candidates = calls.byFunction.get(key.parent);
              if (candidates?.length && !enclosingCall(context, key.parent)) {
                for (const site of candidates) {
                  const next = supply(site, context, key.outside);
                  if (next !== null) contexts.push(next);
                }
                continue;
              }
            }
            if (entry.input) {
              if (entry.input.copy === "prototype" || key === "__proto__") {
                if (!ownOnly && !own?.masksPrototype)
                  enqueue(entry.input.source, path, context);
                if (entry.input.copy === "prototype") continue;
              }
              if (
                path[0] !== undefined &&
                (typeof key === "string" || (key && "privateSlot" in key)) &&
                path[0] !== key
              )
                continue;
              const { source, copy } = entry.input;
              if (copy === "descriptors" || copy === "descriptor") {
                const fields = copy === "descriptors" ? [path[0]] : [];
                const tail = path.slice(1);
                enqueue(source, [...fields, "value", ...tail], context);
                const descriptor =
                  copy === "descriptor"
                    ? source
                    : typeof path[0] === "string"
                      ? graph.select(source, path[0])
                      : undefined;
                const method = graph.option(descriptor, "get");
                const getter =
                  method &&
                  (ts.isMethodDeclaration(method)
                    ? method
                    : callable(graph, method));
                if (getter) getterValue(getter, value, tail, context);
                else
                  enqueue(
                    source,
                    [...fields, "get", getterResult, ...tail],
                    context,
                  );
              } else {
                const keys =
                  copy === "properties"
                    ? path
                    : reboundPath(entry.input, path.slice(1));
                if (keys) enqueue(source, keys, context);
              }
            } else if (
              ts.isCallExpression(entry.node) &&
              (ts.isArrayLiteralExpression(value) ||
                ts.isNewExpression(value) ||
                ts.isCallExpression(value))
            )
              calls.collections.inserted(
                value,
                entry.node,
                path,
                (expr, keys = path) => enqueue(expr, keys, context),
                typeof key === "object" && "mapSlot" in key ? key : undefined,
              );
          }
        }
      if (ts.isArrayLiteralExpression(value))
        return new Set<ts.Node>(sites.keys());
    }
    if (path[0] === getterResult) {
      const getter = callable(graph, value);
      if (getter && returned(getter, (expr) => add(expr, path.slice(1))))
        continue;
    }
    if (ts.isSpreadElement(value)) {
      add(value.expression, [undefined, ...path]);
      continue;
    }
    // Resolving a callable can stop this branch. Queue assignments first
    // so a callback obtained through another helper keeps its alternatives.
    const declaration = graph.symbol(value)?.valueDeclaration;
    if (declaration) {
      for (const input of calls.rebound.get(declaration) ?? []) {
        if (!input) continue;
        const keys = reboundPath(input, path);
        if (!keys) continue;
        const context = overwritten(value, input.source.parent)
          ? frame
          : storageFrame(declaration, frame);
        enqueue(input.source, keys, context);
      }
    }
    if (
      traceCalls?.originOfStore &&
      path.length === 1 &&
      ts.isCallExpression(value) &&
      calls.collections.resultStorage(value) === "pairs"
    ) {
      // Object.entries creates both an array and a fresh pair per slot.
      // The pair can escape into a local variable, loop or helper.
      mark(value, !frame && !wide, captured(value), instance, true);
    }
    if (!path.length || wide) {
      // A returned callback or collection belongs to its allocating call.
      // A collection declared outside the factory remains shared.
      const closure =
        ts.isFunctionLike(value) ||
        ts.isObjectLiteralExpression(value) ||
        ts.isCallExpression(value) ||
        ts.isArrayLiteralExpression(value) ||
        ts.isNewExpression(value)
          ? captured(value)
          : via;
      if (mark(value, !frame && !wide, closure, instance)) continue;
    }
    function getterValue(
      getter: ts.SignatureDeclaration,
      receiver: ts.Expression,
      tail: Path,
      parent = frame,
    ) {
      if (enclosingCall(parent, getter)) return;
      const context = enter({ fn: getter, receiver, args: [] }, parent);
      getterReads.set(context.site, read ?? root);
      returned(getter, (expr) => enqueue(expr, tail, context));
    }
    if (
      ts.isObjectLiteralExpression(value) ||
      ts.isArrayLiteralExpression(value)
    ) {
      const own = ts.isObjectLiteralExpression(value)
        ? ownField(
            graph,
            calls,
            value,
            path[0],
            read ?? root,
            (site) => scope(site, frame) !== null,
          )
        : undefined;
      const handled = inserted(value, path, own);
      // Reordering also invalidates the positions of the initial items.
      const keys =
        ts.isArrayLiteralExpression(value) &&
        calls.reordered.has(value) &&
        Number.isSafeInteger(Number(path[0]))
          ? [undefined, ...path.slice(1)]
          : path;
      literalInput(
        graph,
        value,
        keys,
        assignments,
        handled,
        add,
        ownOnly || !!own?.masksPrototype,
        (getter, tail) => getterValue(getter, value, tail),
      );
      continue;
    }
    if (path.length && !ts.isCallExpression(value)) {
      const storage = propertyStorage(graph, value);
      if (storage) {
        inserted(storage, path);
        if (ts.isClassExpression(storage) || ts.isIdentifier(storage))
          classInputs(
            graph,
            calls,
            storage,
            path,
            add,
            (getter, tail) => getterValue(getter, instance ?? storage, tail),
            (base) => {
              if (base && !ownOnly)
                pending.push({
                  expr: base,
                  path,
                  frame,
                  via,
                  wide,
                  instance,
                  lookup,
                  read,
                  initializer,
                });
            },
          );
      }
    }
    if (ts.isAwaitExpression(value)) {
      add(value.expression);
      continue;
    }
    if (ts.isBinaryExpression(value)) {
      const op = value.operatorToken.kind;
      if (
        op === ts.SyntaxKind.QuestionQuestionEqualsToken ||
        op === ts.SyntaxKind.BarBarEqualsToken ||
        op === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
        op === ts.SyntaxKind.QuestionQuestionToken ||
        op === ts.SyntaxKind.BarBarToken ||
        op === ts.SyntaxKind.AmpersandAmpersandToken
      ) {
        add(value.left);
        add(value.right);
        continue;
      }
      if (op === ts.SyntaxKind.CommaToken || op === ts.SyntaxKind.EqualsToken) {
        add(value.right);
        continue;
      }
    }
    if (ts.isConditionalExpression(value)) {
      add(value.whenTrue);
      add(value.whenFalse);
      continue;
    }
    if (
      declaration &&
      ts.isParameter(declaration) &&
      ts.isParameterPropertyDeclaration(declaration, declaration.parent)
    ) {
      const member = graph.memberAccess(value);
      if (member) {
        enqueue(member.receiver, [member.key, ...path], frame, via, value);
        continue;
      }
    }
    const binding = writeBinding(graph, declaration, path, calls, frame);
    const owner = binding?.owner ?? declaration;
    if (owner && (ts.isParameter(owner) || ts.isVariableDeclaration(owner))) {
      if (declaration && ts.isBindingElement(declaration))
        add(declaration.initializer);
      const keys = binding?.keys ?? path;
      if (ts.isParameter(owner)) {
        if (!keys.length && traceCalls?.fulfill) {
          for (const source of calls.resolvers.get(owner) ?? [])
            traceCalls.fulfill(source, captured(source));
        }
        // An argument from the module can point to a different instance of
        // the same factory. Do not read its value inside the callee's closure.
        const argumentsOf = (
          site: CallInputs,
          context?: Invocation,
          callers = via,
        ) =>
          parameterInput(
            graph,
            calls.collections,
            owner,
            site,
            keys,
            (arg, path = keys) => {
              const prefix = calls.setterPaths.get(site);
              if (prefix && site.args[0] === arg) path = [...prefix, ...path];
              const outside =
                site.via &&
                arg &&
                !ts.findAncestor(arg.parent, ts.isFunctionLike);
              enqueue(arg, path, outside ? undefined : context, callers);
            },
          );
        const bound = enclosingCall(frame, owner.parent);
        if (bound) {
          const callers =
            traceCalls && !wide && bound.via && !via
              ? [bound.site, ...bound.via]
              : via;
          argumentsOf(bound.site, bound.parent, callers);
          continue;
        }
        traceCalls?.read(owner.parent);
        const sites = calls.byFunction.get(owner.parent);
        if (sites) {
          for (const site of sites) {
            const context = scope(site, frame);
            if (context === null || via?.includes(site)) continue;
            const callers =
              traceCalls && !wide
                ? [...(via ?? []), site, ...(site.via ?? [])]
                : via;
            argumentsOf(site, context, callers);
          }
        } else add(owner.initializer, keys);
        for (const arg of assignments.get(owner) ?? []) {
          if (
            !callbackInput(graph, calls.collections, owner, arg, keys, add) &&
            !sites
          )
            add(arg, keys);
        }
      } else {
        enqueue(
          owner.initializer,
          keys,
          frame,
          via,
          binding ? owner.initializer : read,
        );
        for (const arg of assignments.get(owner) ?? []) {
          if (memberStore(arg)) continue;
          add(
            arg,
            ts.isForOfStatement(owner.parent.parent)
              ? [undefined, ...keys]
              : keys,
          );
        }
      }
      continue;
    }
    const args =
      !declaration && ts.isIdentifier(value) && value.text === "arguments";
    if (
      value.kind === ts.SyntaxKind.ThisKeyword ||
      value.kind === ts.SyntaxKind.SuperKeyword ||
      args
    ) {
      const fn = ts.findAncestor(
        value,
        (n) =>
          ts.isClassStaticBlockDeclaration(n) ||
          ts.isPropertyDeclaration(n) ||
          (ts.isFunctionLike(n) &&
            (!ts.isArrowFunction(n) || ts.isPropertyDeclaration(n.parent))),
      );
      if (initializer && fn === initializer.owner && !args)
        add(initializer.receiver);
      if (fn && ts.isClassStaticBlockDeclaration(fn))
        add(ts.isClassExpression(fn.parent) ? fn.parent : fn.parent.name);
      if (fn && ts.isFunctionLike(fn)) {
        const bound = enclosingCall(frame, fn);
        if (bound) {
          if (args)
            parameterInput(
              graph,
              calls.collections,
              undefined,
              bound,
              path,
              (arg, keys = path) => enqueue(arg, keys, bound.parent),
            );
          else
            enqueue(
              bound.receiver,
              path,
              bound.parent,
              via,
              getterReads.get(bound.site) ?? read,
            );
        } else {
          if (!args && ts.isObjectLiteralExpression(fn.parent)) add(fn.parent);
          traceCalls?.read(fn);
          for (const site of calls.byFunction.get(fn) ?? []) {
            const context = scope(site, frame);
            if (context === null || via?.includes(site)) continue;
            const callers =
              traceCalls && !wide
                ? [...(via ?? []), site, ...(site.via ?? [])]
                : via;
            if (args)
              parameterInput(
                graph,
                calls.collections,
                undefined,
                site,
                path,
                (arg, keys = path) => enqueue(arg, keys, context, callers),
              );
            else enqueue(site.receiver, path, context, callers);
          }
        }
      }
      continue;
    }
    // super starts lookup at the base prototype while retaining this.
    // Looking the name up again on the instance would select the override.
    if (declaration && ts.isGetAccessorDeclaration(declaration)) {
      const receiver = graph.memberAccess(value)?.receiver;
      if (receiver?.kind === ts.SyntaxKind.SuperKeyword) {
        getterValue(declaration, receiver, path);
        continue;
      }
    }
    if (ts.isCallExpression(value) || ts.isNewExpression(value)) {
      traceCalls?.read(value);
      const pair = ts.isCallExpression(value) && calls.pairs.has(value);
      if (pair && path.length === 1 && path[0] === "resolve") {
        traceCalls?.fulfill?.(value, captured(value));
      }
      if (!pair || path[0] === "promise") {
        for (const result of calls.fulfillments.get(value) ?? []) {
          const context = scope(result, frame);
          if (context !== null)
            enqueue(
              result.expr,
              [...result.path, ...(pair ? path.slice(1) : path)],
              context,
            );
        }
      }
      const sites = calls.byNode.get(value);
      const allocation = calls.constructions.get(value);
      const own =
        allocation || recordAllocation(graph, value)
          ? ownField(
              graph,
              calls,
              value,
              path[0],
              read ?? root,
              (site) => scope(site, frame) !== null,
            )
          : undefined;
      // Keep the own-entry marker for calls which forward a record.
      // This call's own writes can match any enumerated property.
      inserted(
        value,
        path[0] === ownEntry ? [undefined, ...path.slice(1)] : path,
        own,
      );
      if (allocation && path.length) {
        if (!ownOnly && !own?.masksPrototype)
          pending.push({
            expr: allocation.prototype,
            path: ["prototype", ...path],
            frame,
            via,
            wide,
            lookup: { receiver: value, depth: path.length + 1 },
            read,
            initializer,
          });
        for (const field of own?.fields ?? [])
          classField(field, value, path.slice(1));
      }
      // A built-in base has no source body. Follow the arguments passed
      // to super in the allocating constructor's own invocation.
      if (path.length)
        for (const init of calls.collections.initializers.get(value) ?? []) {
          const parent = scope(init, frame);
          if (parent === null) continue;
          calls.collections.created(
            init,
            path,
            (expr, keys = path) => enqueue(expr, keys, parent),
            arrayChanged,
            (expr) => {
              let source = unwrap(expr);
              let context = parent;
              while (context && ts.isIdentifier(source)) {
                const param = callParameter(
                  graph.symbol(source)?.valueDeclaration,
                  calls,
                );
                if (!param || param.parameter.initializer) break;
                const site = enclosingCall(context, param.parameter.parent);
                if (!site) break;
                const input = directArgument(param, site);
                if (!input) break;
                source = unwrap(input);
                context = site.parent;
              }
              return source;
            },
          );
        }
      for (const inputs of sites ?? []) {
        const parent = scope(inputs, frame);
        if (parent === null) continue;
        const inner = enter(inputs, parent);
        const result: Add = (expr, keys = path) => enqueue(expr, keys, inner);
        if (ts.isNewExpression(value) || allocation) {
          const fn = inputs.fn;
          if (
            path.length &&
            ts.isConstructorDeclaration(fn) &&
            !own?.hidden.has(fn)
          ) {
            for (const parameter of fn.parameters) {
              if (
                ts.isParameterPropertyDeclaration(parameter, fn) &&
                (path[0] === undefined ||
                  propertyName(parameter.name) === path[0])
              )
                parameterInput(
                  graph,
                  calls.collections,
                  parameter,
                  inputs,
                  path.slice(1),
                  (arg, keys = path.slice(1)) => enqueue(arg, keys, parent),
                );
            }
          }
          // A constructor can return an object in place of its receiver.
          returned(inputs.fn, result, path);
          continue;
        }
        if (
          inputs.args[0] !== value.arguments[0] ||
          !calls.arrays.projected(value, inputs.fn, path, result)
        )
          returned(inputs.fn, result, path);
      }
      if (
        !sites ||
        (ts.isCallExpression(value) &&
          calls.collections.arrayFactories.has(value))
      ) {
        if (ts.isCallExpression(value)) {
          const access = calls.collections.methodOf(value);
          const method = access?.key;
          const key =
            access && (method === "get" || method === "set")
              ? inputKey(
                  graph,
                  calls,
                  positionalArgument(access.args, 0),
                  frame,
                  "map",
                )
              : undefined;
          if (method === "get" && followKeyCalls(key)) continue;
          calls.collections.result(
            value,
            path,
            add,
            ownOnly || !!own?.masksPrototype,
            typeof key === "object" && "mapSlot" in key ? key : undefined,
            (arg, keys) => {
              const callbacks = calls.callbacks.get(value);
              if (!callbacks) {
                returned(
                  callable(graph, arg),
                  (expr, next = keys) => enqueue(expr, next, frame),
                  keys,
                );
                return;
              }
              for (const callback of callbacks) {
                const parent = scope(callback, frame);
                if (parent === null) continue;
                const input =
                  method === "map"
                    ? calls.arrays.mapped(value, callback, path[0])
                    : callback;
                const context = enter(input, parent);
                returned(
                  callback.fn,
                  (expr, next = keys) => enqueue(expr, next, context),
                  keys,
                );
              }
            },
            arrayChanged,
          );
        }
      }
      continue;
    }
    const member = graph.memberAccess(value);
    if (member) {
      const key = ts.isElementAccessExpression(value)
        ? inputKey(graph, calls, value.argumentExpression, frame)
        : ts.isPropertyAccessExpression(value)
          ? calls.fieldKey(value.name)
          : member.key;
      if (followKeyCalls(key)) continue;
      // A registry may hold a reference captured during construction.
      // Check masking at the member read, even if the write is much later.
      enqueue(
        member.receiver,
        [typeof key === "object" && "parent" in key ? undefined : key, ...path],
        frame,
        via,
        value,
      );
    }
  }
}
