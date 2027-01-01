import ts from "typescript-5.9";
import {
  type IndexSourceGraph,
  type KeyValue,
  globalName,
  unwrap,
} from "./source-graph.js";
import {
  type Allocation,
  type ConstructorArgs,
  type CallInputs,
  baseOf,
  classOf,
  construction,
} from "./construction-inputs.js";

export { globalName };

// The result of reading an accessor is different from the getter
// function. Keep this step distinct from every user property name.
export const getterResult = { readGetter: true } as const;
export type MapKey = { readonly mapSlot: number };
export type FieldKey = string | { readonly privateSlot: number };
// Object.values and Object.entries enumerate the receiver's own
// properties. A computed access may also select a prototype property.
export const ownEntry = { ownEntry: true } as const;
export type Path = readonly (
  | FieldKey
  | MapKey
  | undefined
  | typeof getterResult
  | typeof ownEntry
)[];
export type Add = (expr: ts.Expression | undefined, path?: Path) => void;

const arrayInsertions = new Set(["push", "unshift", "splice", "fill"]);
export const arrayWriters = new Set([
  ...arrayInsertions,
  "pop",
  "shift",
  "reverse",
  "copyWithin",
  "sort",
]);

const copiesArray = new Set([
  "concat",
  "filter",
  "flat",
  "flatMap",
  "map",
  "slice",
  "splice",
  "toReversed",
  "toSorted",
  "toSpliced",
  "with",
]);

// Reading a method such as rows.at doesn't read an item in rows.
// Otherwise a stored function can hide the actual built-in method.
function arraySlot(key: Path[number]) {
  return (
    key === undefined ||
    key === ownEntry ||
    (typeof key === "string" && /^(0|[1-9]\d*)$/.test(key))
  );
}

function collectionKind(name: string | undefined) {
  if (name === "Map" || name === "WeakMap") return "map";
  if (name === "Set" || name === "WeakSet") return "set";
  if (name === "Array") return "array";
}

function collection(graph: IndexSourceGraph, input: ts.Expression) {
  const value = graph.resolve(input);
  if (!ts.isNewExpression(value) && !ts.isCallExpression(value)) return;
  return constructorKind(
    graph,
    construction(graph, value, graph.resolve(value.expression))?.target,
  );
}

function constructorKind(
  graph: IndexSourceGraph,
  target: ts.Expression | undefined,
) {
  const seen = new Set<ts.ClassLikeDeclaration>();
  while (target) {
    const kind = collectionKind(globalName(graph, target));
    if (kind) return kind;
    const owner = classOf(graph, target);
    if (!owner || seen.has(owner)) break;
    seen.add(owner);
    target = baseOf(owner);
  }
}

export function keyOf(graph: IndexSourceGraph, expr?: ts.Expression) {
  if (!expr) return;
  const key = graph.resolveKey(expr);
  if (key && (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)))
    return key.text;
}

type Changed = (
  array: ts.ArrayLiteralExpression | ts.CallExpression,
) => boolean;

// Only a stable tuple can rule a key out. A write to the input list
// can also add a tuple absent from its initializer.
function pairs(
  graph: IndexSourceGraph,
  source: ts.Expression | undefined,
  key: Path[number],
  path: Path,
  add: Add,
  readKey: (expression: ts.Expression) => string | MapKey | undefined,
  changed?: Changed,
) {
  if (!source) return;
  const entries = graph.resolve(source, "binding");
  if (
    ts.isArrayLiteralExpression(entries) &&
    key !== undefined &&
    !changed?.(entries)
  ) {
    for (const entry of entries.elements) {
      if (ts.isSpreadElement(entry)) {
        add(entry.expression, [undefined, ...path]);
        continue;
      }
      const pair = graph.resolve(entry, "binding");
      const first =
        ts.isArrayLiteralExpression(pair) &&
        pair.elements.length > 0 &&
        !changed?.(pair)
          ? readKey(pair.elements[0])
          : undefined;
      if (first === undefined || first === key) add(entry, path);
    }
  } else add(source, [undefined, ...path]);
}

function numeric(graph: IndexSourceGraph, input?: ts.Expression) {
  if (!input) return;
  const value = graph.resolve(input);
  if (ts.isNumericLiteral(value)) return Number(value.text);
  if (
    ts.isPrefixUnaryExpression(value) &&
    value.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(value.operand)
  )
    return -Number(value.operand.text);
}

// A copied array has its own slots, but the objects still reachable
// through those slots are shared. Resolve literal indexes when possible.
function copiedSlot(
  graph: IndexSourceGraph,
  receiver: ts.Expression,
  call: ts.CallExpression,
  replace: boolean,
  path: Path,
  add: Add,
) {
  if (!path.length) return;
  const [index, ...tail] = path;
  const args = call.arguments;
  const inserted = args.slice(replace ? 1 : 2);
  const known =
    ts.isArrayLiteralExpression(receiver) &&
    !receiver.elements.some(ts.isSpreadElement)
      ? receiver.elements.length
      : undefined;
  const start = numeric(graph, args[0]);
  const removed = replace ? 1 : numeric(graph, args[1]);
  const slot = Number(index);
  if (
    Number.isSafeInteger(slot) &&
    start !== undefined &&
    Number.isSafeInteger(start) &&
    (start >= 0 || known !== undefined) &&
    !args.some(ts.isSpreadElement)
  ) {
    const at =
      start < 0
        ? Math.max(0, (known ?? 0) + start)
        : Math.min(known ?? start, start);
    if (slot < at) return add(receiver, path);
    if (slot < at + inserted.length) return add(inserted[slot - at], tail);
    if (removed !== undefined && Number.isSafeInteger(removed))
      return add(receiver, [
        String(slot - inserted.length + Math.max(removed, 0)),
        ...tail,
      ]);
    if (args.length === 1 && !replace) return;
  }
  add(receiver, [undefined, ...tail]);
  for (const item of inserted) {
    if (ts.isSpreadElement(item)) add(item.expression, [undefined, ...tail]);
    else add(item, tail);
  }
}

// Map and WeakMap compare objects by identity. Different literal sites
// cannot allocate the same object. Two calls at one site may, however,
// reach the same key, so keep them together. A constructor or arbitrary
// helper may return a shared object and must stay unresolved.
function mapIdentity(graph: IndexSourceGraph, value: KeyValue) {
  // Each direct Symbol call is fresh. Symbol.for and local factories can
  // share a value even if they occur at two different sites.
  if (
    ts.isCallExpression(value) &&
    ts.isIdentifier(value.expression) &&
    value.expression.text === "Symbol" &&
    !graph.symbol(value.expression)
  )
    return value;
  if (ts.isIdentifier(value)) return graph.declarationKey(value);
  if (ts.isTemplateExpression(value)) {
    let text = value.head.text;
    for (const span of value.templateSpans) {
      const fragment = keyOf(graph, span.expression);
      if (fragment === undefined) return;
      text += fragment + span.literal.text;
    }
    return text;
  }
  if (ts.isStringLiteralLike(value)) return value.text;
  if (ts.isNumericLiteral(value)) return Number(value.text);
  if (value.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (value.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (value.kind === ts.SyntaxKind.NullKeyword) return null;
  if (
    ts.isObjectLiteralExpression(value) ||
    ts.isArrayLiteralExpression(value) ||
    ts.isMethodDeclaration(value) ||
    ts.isFunctionExpression(value) ||
    ts.isArrowFunction(value) ||
    (ts.isClassExpression(value) && !ts.getDecorators(value)?.length) ||
    ts.isRegularExpressionLiteral(value)
  )
    return value;
}

type CollectionMethod = {
  key: string | typeof Symbol.iterator;
  receiver: ts.Expression;
  args: readonly ts.Expression[];
  list?: ts.Expression;
};

export function collectionInputs(graph: IndexSourceGraph) {
  type Initializer = ConstructorArgs & {
    kind: NonNullable<ReturnType<typeof collectionKind>>;
  };
  const initializers = new WeakMap<Allocation, Initializer[]>();
  function initialize(
    node: Allocation,
    name: string,
    inputs: readonly ConstructorArgs[],
  ) {
    const kind = collectionKind(name);
    if (!kind) return;
    const all = initializers.get(node) ?? [];
    for (const input of inputs) all.push({ ...input, kind });
    initializers.set(node, all);
  }

  // Array() and Array.of() take the same positional items as new Array().
  // Array.from() instead visits the iterable and its optional mapper.
  const arrayFactories = new WeakSet<ts.CallExpression>();
  function arrayFactory(
    node: ts.CallExpression,
    owner: ts.Expression,
    method?: string,
    input: ConstructorArgs = forwarded.get(node) ?? { args: node.arguments },
  ) {
    if (arrayFactories.has(node)) return false;
    if (
      method
        ? constructorKind(graph, owner) !== "array"
        : globalName(graph, owner) !== "Array"
    )
      return false;
    arrayFactories.add(node);
    if (!method || method === "of") initialize(node, "Array", [input]);
    return true;
  }

  // A constructor may come from a parameter, a rebound class or a
  // bound function. Its name at the allocation is only one possibility.
  function kindsOf(input: ts.Expression) {
    const value = graph.resolve(input);
    const inputs =
      (ts.isNewExpression(value) || ts.isCallExpression(value)) &&
      initializers.get(value);
    if (inputs && inputs.length)
      return new Set(inputs.map((entry) => entry.kind));
    const kind = collection(graph, value);
    return new Set(kind ? [kind] : []);
  }

  // Map.forEach takes value and key, Set.forEach takes the value twice.
  // Array.from always supplies the entire iterable item and its ordinal.
  function iterationPaths(
    iteration: NonNullable<CallInputs["iteration"]>,
    position: number,
    path: Path,
  ): Path[] {
    if (iteration.kind === "iterable")
      return position === 0 ? [[undefined, ...path]] : [];
    if (position === 2) return [path];
    const kinds = kindsOf(iteration.source);
    const result: Path[] = [];
    if (kinds.has("map") && position < 2)
      result.push([undefined, position ? "0" : "1", ...path]);
    if (
      (!position && (!kinds.has("map") || kinds.size > 1)) ||
      (position === 1 && kinds.has("set"))
    )
      result.push([undefined, ...path]);
    return result;
  }

  const forwarded = new WeakMap<ts.CallExpression, CollectionMethod>();

  // Reuse the local call binder's resolution of call, apply and bind.
  // A borrowed method reads and updates its actual receiver. A named
  // apply list can change, so only inline lists have fixed arguments.
  function forward(
    call: ts.CallExpression,
    target: ts.Expression,
    receiver: ts.Expression | undefined,
    args: readonly ts.Expression[],
    list?: ts.Expression,
  ) {
    const method = graph.memberAccess(target);
    const key = method?.key;
    if (!key) {
      arrayFactory(call, target, undefined, { args, list });
      return;
    }
    // An Array static retains its factory even if the supplied this is
    // null. An instance method instead reads the borrowed receiver.
    const factory = key === "of" || key === "from" || key === "fromAsync";
    if (
      !factory &&
      !arrayWriters.has(key) &&
      !["get", "set", "add", "keys", "values", "entries", "at"].includes(key)
    )
      return;
    const owner = factory ? method.receiver : receiver;
    if (!owner) return;
    const tuple = list && unwrap(list);
    forwarded.set(
      call,
      tuple && ts.isArrayLiteralExpression(tuple)
        ? { key, receiver: owner, args: [...args, ...tuple.elements] }
        : { key, receiver: owner, args, list },
    );
  }

  function inlineArguments(args: readonly ts.Expression[]) {
    if (!args.some(ts.isSpreadElement)) return args;
    return args.flatMap((arg) => {
      const tuple = ts.isSpreadElement(arg) && unwrap(arg.expression);
      return tuple && ts.isArrayLiteralExpression(tuple)
        ? [...tuple.elements]
        : [arg];
    });
  }

  function methodOf(call: ts.CallExpression): CollectionMethod | undefined {
    const bound = forwarded.get(call);
    if (bound) return { ...bound, args: inlineArguments(bound.args) };
    const target = graph.resolve(call.expression);
    const access = graph.memberAccess(target);
    if (!access) return;
    if (access.key)
      return {
        key: access.key,
        receiver: access.receiver,
        args: inlineArguments(call.arguments),
      };
    if (!ts.isElementAccessExpression(target)) return;
    const symbol = graph.memberAccess(graph.resolve(target.argumentExpression));
    if (
      symbol?.key === "iterator" &&
      globalName(graph, symbol.receiver) === "Symbol"
    )
      return {
        key: Symbol.iterator,
        receiver: access.receiver,
        args: call.arguments,
      };
  }

  const slots = new Map<ReturnType<typeof mapIdentity>, MapKey>();
  const propertyNames = new WeakMap<MapKey, string>();
  // A Map entry named "get" cannot supply the method in w.get(key).
  // Intern string keys too. Plain strings in a path name object properties.
  function mapSlot(value: string | KeyValue) {
    const identity =
      typeof value === "string" ? value : mapIdentity(graph, value);
    if (identity === undefined) return;
    const known = slots.get(identity);
    if (known) return known;
    const slot = { mapSlot: slots.size };
    slots.set(identity, slot);
    if (typeof identity === "string") propertyNames.set(slot, identity);
    return slot;
  }

  function readMapKey(expr: ts.Expression) {
    const value = graph.resolveKey(expr);
    return value && mapSlot(value);
  }

  // An array binding can consume a Map iterator by position. A position
  // doesn't identify a key. Other named members never read an entry.
  function entryKey(step: Path[number]) {
    if (step === undefined) return;
    if (typeof step === "string")
      return /^(0|[1-9]\d*)$/.test(step) ? undefined : false;
    return "mapSlot" in step ? step : false;
  }

  // A pair copied without changing either component keeps the source
  // key. Mapping a different key or applying a default breaks that link.
  function sameEntry(mapper: ts.Expression) {
    const fn = unwrap(mapper);
    if (
      !ts.isArrowFunction(fn) ||
      fn.parameters.length !== 1 ||
      ts.getCombinedModifierFlags(fn) & ts.ModifierFlags.Async
    )
      return false;
    const [item] = fn.parameters;
    if (item.initializer || item.dotDotDotToken || ts.isBlock(fn.body))
      return false;
    const result = unwrap(fn.body);
    if (ts.isIdentifier(item.name))
      return (
        ts.isIdentifier(result) &&
        graph.symbol(result)?.valueDeclaration === item
      );
    if (!ts.isArrayLiteralExpression(result) || result.elements.length !== 2)
      return false;
    return unchangedPair(item, result.elements);
  }

  // A direct copy of a literal pair list has not escaped. Preserve its
  // keys, including the string conversion performed by fromEntries. A
  // named result might have been changed after construction.
  function pairSource(input: ts.Expression, fromEntries = false) {
    let source = unwrap(input);
    if (
      fromEntries &&
      ts.isNewExpression(source) &&
      globalName(graph, source.expression) === "Map" &&
      source.arguments?.length === 1 &&
      !ts.isSpreadElement(source.arguments[0])
    )
      source = unwrap(source.arguments[0]);
    if (
      ts.isCallExpression(source) &&
      source.arguments.length === 1 &&
      sameEntry(source.arguments[0])
    ) {
      const method = graph.memberAccess(source.expression);
      if (
        method?.key === "map" &&
        ts.isArrayLiteralExpression(unwrap(method.receiver))
      )
        source = unwrap(method.receiver);
    }
    return ts.isArrayLiteralExpression(source) ? source : input;
  }

  function unchangedPair(
    item: ts.ParameterDeclaration,
    args: readonly ts.Expression[],
  ) {
    if (
      item.dotDotDotToken ||
      item.initializer ||
      !ts.isArrayBindingPattern(item.name) ||
      args.length !== 2
    )
      return false;
    for (const [index, arg] of args.entries()) {
      const binding = item.name.elements.at(index);
      if (
        !binding ||
        !ts.isBindingElement(binding) ||
        binding.initializer ||
        binding.dotDotDotToken ||
        !ts.isIdentifier(binding.name) ||
        !ts.isIdentifier(unwrap(arg)) ||
        graph.symbol(unwrap(arg))?.valueDeclaration !== binding
      )
        return false;
    }
    return true;
  }

  // These built-ins allocate a new container. A write to it must not
  // be attributed to the source record or array it was copied from.
  function resultStorage(call: ts.CallExpression) {
    if (arrayFactories.has(call)) return "array";
    const method = methodOf(call);
    if (!method || typeof method.key !== "string") return;
    const { key } = method;
    const receiver = graph.resolve(method.receiver);
    const owner = globalName(graph, receiver);
    if (owner === "Object") {
      if (key === "entries") return "pairs";
      if (key === "values" || key === "keys") return "array";
      if (key === "fromEntries") return "object";
    }
    if (
      copiesArray.has(key) &&
      (ts.isArrayLiteralExpression(receiver) ||
        collection(graph, receiver) === "array")
    )
      return "array";
  }

  function copiedMap(input: ts.Expression) {
    if (collection(graph, input) === "map") return input;
    const source = unwrap(input);
    if (ts.isArrayLiteralExpression(source) && source.elements.length === 1) {
      const [item] = source.elements;
      if (
        ts.isSpreadElement(item) &&
        collection(graph, item.expression) === "map"
      )
        return item.expression;
    }
    if (!ts.isCallExpression(source)) return;
    const method = methodOf(source);
    if (!method) return;
    if (method.key === Symbol.iterator || method.key === "entries")
      return collection(graph, method.receiver) === "map" ? source : undefined;
    if (method.key !== "from" || !arrayFactories.has(source)) return;
    const entries = method.args.at(0);
    const mapper = method.args.at(1);
    if (!entries || (mapper && !sameEntry(mapper))) return;
    if (collection(graph, entries) === "map") return entries;
  }

  // Arguments before the first spread have fixed positions. An
  // unmeasured spread can be empty, so later items can still fill the
  // requested slot. Never read past it just because extra arguments exist.
  function visitArgument(
    { args, list }: Pick<ConstructorArgs, "args" | "list">,
    index: number | undefined,
    visit: (source: ts.Expression, prefix: Path) => void,
    resolve: (arg: ts.Expression) => ts.Expression = unwrap,
    changed?: Changed,
  ) {
    let remaining = index;
    function item(value: ts.Expression) {
      if (remaining === undefined || remaining === 0) visit(value, []);
      if (remaining !== undefined) return remaining-- === 0;
      return false;
    }
    function spread(input: ts.Expression) {
      const values = resolve(input);
      if (
        ts.isArrayLiteralExpression(values) &&
        !values.elements.some(ts.isSpreadElement) &&
        !changed?.(values)
      )
        return values.elements.some(item);
      visit(values, [remaining === undefined ? undefined : String(remaining)]);
      // Subsequent spreads may start at any position up to this slot.
      remaining = undefined;
      return false;
    }
    for (const arg of args)
      if (ts.isSpreadElement(arg) ? spread(arg.expression) : item(arg)) return;
    if (list) spread(list);
  }

  function created(
    init: Initializer,
    path: Path,
    add: Add,
    changed: Changed,
    argument: (expr: ts.Expression) => ts.Expression,
  ) {
    if (!path.length) return;
    const key = entryKey(path[0]);
    if (key === false) return;
    const tail = path.slice(1);
    // Array takes positional items. Map and Set take one iterable.
    const index =
      init.kind !== "array"
        ? 0
        : path[0] === undefined
          ? undefined
          : Number(path[0]);
    visitArgument(
      init,
      index,
      (expr, prefix) => {
        if (init.kind === "array") return add(expr, [...prefix, ...tail]);
        if (prefix.length || init.kind === "set")
          return add(expr, [...prefix, undefined, ...tail]);
        const source = argument(expr);
        // When Object.entries is consumed directly, the string key of
        // each pair is the source field. Once the array escapes, a write
        // can change either slot, so use the general pair trace below.
        const name = key && propertyNames.get(key);
        if (
          name !== undefined &&
          tail[0] === "1" &&
          ts.isCallExpression(source) &&
          resultStorage(source) === "pairs" &&
          !changed(source)
        ) {
          const record = methodOf(source)?.args.at(0);
          if (record && !ts.isSpreadElement(record))
            return add(record, [name, ...tail.slice(1)]);
        }
        const copy = copiedMap(source);
        if (copy) return add(copy, path);
        pairs(graph, pairSource(source), key, tail, add, readMapKey, changed);
      },
      argument,
      changed,
    );
  }

  function inserted(
    expr: Allocation | ts.ArrayLiteralExpression,
    call: ts.CallExpression,
    path: Path,
    add: Add,
    mapKey: MapKey | undefined,
  ) {
    if (!path.length) return;
    const kinds = kindsOf(expr);
    const method = methodOf(call);
    const operation = method?.key;
    if (
      method &&
      arraySlot(path[0]) &&
      (ts.isArrayLiteralExpression(expr) ||
        kinds.has("array") ||
        ts.isCallExpression(expr))
    ) {
      const { args, list } = method;
      if (operation === "fill") {
        visitArgument(method, 0, (value, prefix) =>
          add(value, [...prefix, ...path.slice(1)]),
        );
      } else if (
        operation === "push" ||
        operation === "unshift" ||
        operation === "splice"
      ) {
        // A spread before the splice offset may already contain items.
        let skip = operation === "splice" ? 2 : 0;
        for (const item of args) {
          if (ts.isSpreadElement(item)) {
            skip = 0;
            add(item.expression, [undefined, ...path.slice(1)]);
          } else if (skip) skip--;
          else add(item, path.slice(1));
        }
        if (list) add(list, [undefined, ...path.slice(1)]);
      }
    }
    if (
      operation === "add" &&
      kinds.has("set") &&
      entryKey(path[0]) !== false
    ) {
      visitArgument(
        forwarded.get(call) ?? { args: call.arguments },
        0,
        (expr, prefix) => add(expr, [...prefix, ...path.slice(1)]),
      );
    }
    if (operation === "set" && kinds.has("map")) entry(call, path, add, mapKey);
  }

  function entry(
    call: ts.CallExpression,
    path: Path,
    add: Add,
    mapKey: MapKey | undefined,
  ) {
    if (!path.length) return;
    const key = entryKey(path[0]);
    if (
      key === false ||
      (key !== undefined && mapKey !== undefined && key !== mapKey)
    )
      return;
    const [, position, ...tail] = path;
    if (mapKey === undefined) {
      const reduced = reducedPairs(call);
      if (reduced) {
        pairs(graph, reduced.entries, key, path.slice(1), add, readMapKey);
        return reduced.seed;
      }
    }
    const input = forwarded.get(call) ?? { args: call.arguments };
    const read = (expr: ts.Expression, prefix: Path) =>
      add(expr, [...prefix, ...tail]);
    if (position !== "0") visitArgument(input, 1, read);
    if (position !== "1") visitArgument(input, 0, read);
  }

  // An inline (map, [k, v]) => map.set(k, v) retains the same pairings as
  // new Map(entries). A different key, a default or an aliased tuple can
  // change those pairings, so fall back to tracing the callback arguments.
  function reducedPairs(set: ts.CallExpression) {
    const fn = set.parent;
    if (
      !ts.isArrowFunction(fn) ||
      fn.parameters.length !== 2 ||
      fn.body !== set
    )
      return;
    const reduce = fn.parent;
    if (
      !ts.isCallExpression(reduce) ||
      reduce.arguments[0] !== fn ||
      reduce.arguments.length !== 2 ||
      collection(graph, reduce.arguments[1]) !== "map"
    )
      return;
    const method = graph.memberAccess(reduce.expression);
    if (method?.key !== "reduce" && method?.key !== "reduceRight") return;
    const entries = unwrap(method.receiver);
    if (
      !ts.isArrayLiteralExpression(entries) ||
      !entries.elements.every((item) =>
        ts.isArrayLiteralExpression(unwrap(item)),
      )
    )
      return;
    const receiver = graph.memberAccess(set.expression)?.receiver;
    const [accumulator, item] = fn.parameters;
    if (
      !receiver ||
      graph.symbol(receiver)?.valueDeclaration !== accumulator ||
      !unchangedPair(item, set.arguments)
    )
      return;
    return { entries, seed: reduce.arguments[1] };
  }

  function result(
    call: ts.CallExpression,
    path: Path,
    add: Add,
    own: boolean,
    mapKey: MapKey | undefined,
    returned: (fn: ts.Expression, path: Path) => void,
    changed: Changed,
  ) {
    const method = methodOf(call);
    if (!method) return;
    const receiver = graph.resolve(method.receiver);
    const owner = globalName(graph, receiver);
    const object = owner === "Object";
    const argument = method.args.at(0);
    const source = object ? argument : receiver;
    if (
      path.length &&
      typeof method.key === "string" &&
      copiesArray.has(method.key) &&
      !arraySlot(path[0])
    )
      return;
    const tail = path.slice(1);
    switch (method.key) {
      case "with":
      case "toSpliced":
        copiedSlot(graph, receiver, call, method.key === "with", path, add);
        break;
      case "resolve":
      case "all":
        if (owner === "Promise") add(argument);
        break;
      case "allSettled":
        if (
          owner === "Promise" &&
          path.length > 1 &&
          (path[1] === "value" || path[1] === undefined)
        )
          add(argument, [path[0], ...path.slice(2)]);
        break;
      case "any":
      case "race":
        if (owner === "Promise") add(argument, [undefined, ...path]);
        break;
      case "finally":
        add(receiver);
        break;
      case "then":
      case "catch":
        if (argument) returned(argument, path);
        if (!argument || method.key === "catch") add(receiver);
        break;
      case "reduce":
      case "reduceRight":
        // The result can be the initial accumulator, an element (without
        // an initial value) or the return value of a reducer invocation.
        if (call.arguments.length > 1) add(call.arguments[1]);
        else add(receiver, [undefined, ...path]);
        if (argument) returned(argument, path);
        break;
      case "groupBy":
        if (object && path.length > 1)
          add(argument, [undefined, ...path.slice(2)]);
        if (owner === "Map" && path.length > 2 && path[1] !== "0")
          add(argument, [undefined, ...path.slice(3)]);
        break;
      case "next":
        if (path.length && (path[0] === undefined || path[0] === "value"))
          add(receiver, [undefined, ...tail]);
        break;
      case "at": {
        const index = argument
          ? numeric(graph, argument)
          : method.list
            ? undefined
            : 0;
        let key: string | undefined;
        if (index !== undefined && Number.isSafeInteger(index)) {
          if (index >= 0) key = String(index);
          // A negative offset depends on the length at the read. If the
          // array can grow or shrink, any slot may supply the result.
          else if (
            ts.isArrayLiteralExpression(receiver) &&
            !receiver.elements.some(ts.isSpreadElement) &&
            !changed(receiver)
          )
            key = String(receiver.elements.length + index);
        }
        add(source, [key, ...path]);
        break;
      }
      case "get":
        if (owner === "Reflect")
          add(argument, [keyOf(graph, call.arguments[1]), ...path]);
        else {
          add(receiver, [mapKey, "1", ...path]);
          // A descriptor's get method returns the original accessor value.
          add(receiver, ["get", getterResult, ...path]);
        }
        break;
      case "set":
        add(entry(call, path, add, mapKey) ?? receiver);
        break;
      case "add":
        add(receiver);
        if (path.length) add(argument, tail);
        break;
      case "find":
      case "findLast":
      case "pop":
      case "shift":
        add(source, [undefined, ...path]);
        break;
      case "reverse":
      case "sort":
      case "fill":
      case "copyWithin":
        if (!path.length) add(receiver);
        else {
          add(receiver, [undefined, ...tail]);
          if (method.key === "fill") add(argument, tail);
        }
        break;
      case "values":
      case "keys": {
        const kinds = kindsOf(receiver);
        if (path.length && kinds.has("map"))
          add(receiver, [
            undefined,
            method.key === "keys" ? "0" : "1",
            ...tail,
          ]);
        if (
          path.length &&
          (!kinds.has("map") || kinds.size > 1) &&
          (method.key === "values" || kinds.has("set"))
        )
          add(source, [object ? ownEntry : undefined, ...tail]);
        break;
      }
      case Symbol.iterator:
        if (path.length) add(receiver, path);
        break;
      case "toArray":
      case "slice":
      case "filter":
      case "splice":
      case "toSorted":
      case "toReversed":
        if (path.length) add(source, [undefined, ...tail]);
        break;
      case "entries": {
        const kinds = kindsOf(receiver);
        if (path.length && kinds.has("map")) add(receiver, path);
        if (
          path.length &&
          (!kinds.has("map") || kinds.size > 1) &&
          (tail[0] !== "0" || kinds.has("set"))
        )
          add(source, [object ? ownEntry : undefined, ...tail.slice(1)]);
        break;
      }
      case "fromEntries":
        if (object && path.length)
          pairs(
            graph,
            argument && pairSource(argument, true),
            path[0],
            ["1", ...tail],
            add,
            (expr) => keyOf(graph, expr),
            changed,
          );
        break;
      case "concat":
        if (path.length) {
          add(receiver, [undefined, ...tail]);
          for (const arg of call.arguments) {
            if (!ts.isArrayLiteralExpression(graph.resolve(arg)))
              add(arg, tail);
            add(arg, [undefined, ...tail]);
          }
        }
        break;
      case "flat":
        if (path.length) {
          const levels = argument ? Number(keyOf(graph, argument)) : 1;
          const depth = Number.isFinite(levels)
            ? Math.max(0, Math.min(64, levels))
            : 64;
          for (let i = 0; i <= depth; i++)
            add(receiver, [
              ...Array<undefined>(i + 1).fill(undefined),
              ...tail,
            ]);
        }
        break;
      case "from":
      case "fromAsync":
        if (arrayFactories.has(call) && path.length && arraySlot(path[0])) {
          const mapper = method.args.at(1);
          if (mapper && !ts.isSpreadElement(mapper)) returned(mapper, tail);
          if (!mapper || method.args.some(ts.isSpreadElement))
            visitArgument(method, 0, (value, prefix) =>
              add(value, [...prefix, undefined, ...tail]),
            );
        }
        break;
      case "map":
      case "flatMap":
        if (path.length && argument) {
          returned(argument, tail);
          if (method.key === "flatMap")
            returned(argument, [undefined, ...tail]);
        }
        break;
      case "getOwnPropertyDescriptors":
      case "getOwnPropertyDescriptor": {
        const all = method.key === "getOwnPropertyDescriptors";
        if (!object && (owner !== "Reflect" || all)) break;
        const field = all ? path[0] : keyOf(graph, call.arguments[1]);
        const keys = all ? tail : path;
        if (keys[0] === "value") add(argument, [field, ...keys.slice(1)]);
        if (keys[0] === "get" && keys[1] === getterResult)
          add(argument, [field, ...keys.slice(2)]);
        break;
      }
      case "create":
        if (object && path.length) {
          const descriptors = call.arguments.at(1);
          if (!own) add(argument);
          add(descriptors, [path[0], "value", ...tail]);
          add(descriptors, [path[0], "get", getterResult, ...tail]);
        }
        break;
      case "getPrototypeOf":
        if ((object || owner === "Reflect") && argument) {
          const target = graph.resolve(argument);
          if (ts.isCallExpression(target)) {
            const key = graph.memberAccess(graph.resolve(target.expression));
            if (key && globalName(graph, key.receiver) === "Object") {
              if (key.key === "create") add(target.arguments.at(0));
              if (key.key === "setPrototypeOf") add(target.arguments.at(1));
            }
          } else if (ts.isNewExpression(target))
            add(target.expression, ["prototype", ...path]);
        }
        break;
      case "assign":
        if (object) {
          add(argument);
          if (path.length) for (const arg of call.arguments.slice(1)) add(arg);
        }
        break;
      case "freeze":
      case "seal":
      case "setPrototypeOf":
      case "defineProperty":
      case "defineProperties":
        if (object) add(argument);
        break;
    }
  }
  return {
    initialize,
    arrayFactory,
    arrayFactories,
    initializers,
    iterationPaths,
    created,
    inserted,
    result,
    mapSlot,
    forward,
    methodOf,
    resultStorage,
  };
}
