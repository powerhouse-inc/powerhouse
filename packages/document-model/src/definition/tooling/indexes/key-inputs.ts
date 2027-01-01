import ts from "typescript-5.9";
import type { CallInputs, callSites } from "./call-inputs.js";
import type { MapKey } from "./collection-inputs.js";
import {
  type IndexSourceGraph,
  globalName,
  isConstant,
  propertyName,
  singleArrayItem,
  unwrap,
} from "./source-graph.js";

// Only the binding information used to choose one key. Unknown properties
// and Map entries stay distinct from any literal key, including "undefined".
type KeyCalls = Pick<ReturnType<typeof callSites>, "byNode" | "collections"> & {
  rebound: ReadonlyMap<ts.Declaration, unknown>;
};

export type Invocation = CallInputs & {
  site: CallInputs;
  parent?: Invocation;
  id: number;
};

export function enclosingCall(frame: Invocation | undefined, fn: ts.Node) {
  for (let current = frame; current; current = current.parent)
    if (current.fn === fn) return current;
}

function parameterIndex(parameter: ts.ParameterDeclaration) {
  const { parameters } = parameter.parent;
  const first = parameters.at(0)?.name;
  return (
    parameters.indexOf(parameter) -
    (first && ts.isIdentifier(first) && first.text === "this" ? 1 : 0)
  );
}

export function argumentAt(
  parameter: ts.ParameterDeclaration,
  site: CallInputs,
) {
  if (parameter.dotDotDotToken || parameter.parent !== site.fn) return;
  const index = parameterIndex(parameter);
  if (
    site.iteration?.kind === "method" &&
    index === site.args.length &&
    !site.args.some(ts.isSpreadElement)
  )
    return singleArrayItem(site.iteration.source);
  return positionalArgument(site.args, index);
}

// An inline literal has fixed positions. A named tuple or iterable may
// have changed by the time the call supplies its arguments.
export function positionalArgument(
  args: readonly ts.Expression[],
  index: number,
) {
  return argumentSlot(args, index) ?? undefined;
}

// An omitted slot (null) takes the default. An unknown argument
// (undefined) could also supply a value and must remain indeterminate.
function argumentSlot(args: readonly ts.Expression[], index: number) {
  if (index < 0) return;
  for (const arg of args) {
    if (!ts.isSpreadElement(arg)) {
      if (index === 0) return arg;
      index--;
      continue;
    }
    const tuple = unwrap(arg.expression);
    if (
      !ts.isArrayLiteralExpression(tuple) ||
      tuple.elements.some(ts.isSpreadElement)
    )
      return;
    if (index < tuple.elements.length) return tuple.elements[index];
    index -= tuple.elements.length;
  }
  return null;
}

type CallParameter = {
  parameter: ts.ParameterDeclaration;
  binding?: ts.BindingElement;
};

export function callParameter(
  declaration: ts.Declaration | undefined,
  calls: KeyCalls,
): CallParameter | undefined {
  if (!declaration || calls.rebound.has(declaration)) return;
  const binding = ts.isBindingElement(declaration) ? declaration : undefined;
  const parameter = binding?.parent.parent ?? declaration;
  if (!ts.isParameter(parameter) || parameter.dotDotDotToken) return;
  return { parameter, binding };
}

// The receiver and key must come from the same call, including when
// they are two fields of one destructured options parameter.
export function directArgument(
  { parameter, binding }: CallParameter,
  site: CallInputs,
) {
  const argument = argumentAt(parameter, site);
  if (!binding) return argument;
  if (!binding.initializer && argument)
    return bindingSlot(binding, argument) ?? undefined;
}

function bindingSlot(binding: ts.BindingElement, argument: ts.Expression) {
  // Only a direct options literal proves a destructured argument's key.
  const record = unwrap(argument);
  if (binding.dotDotDotToken || !ts.isIdentifier(binding.name)) return;
  if (
    ts.isArrayBindingPattern(binding.parent) &&
    ts.isArrayLiteralExpression(record)
  )
    return argumentSlot(
      record.elements,
      binding.parent.elements.indexOf(binding),
    );
  if (
    !ts.isObjectBindingPattern(binding.parent) ||
    !ts.isObjectLiteralExpression(record)
  )
    return;
  const field = propertyName(binding.propertyName ?? binding.name);
  if (field === undefined) return;
  let selected: ts.Expression | undefined;
  for (const member of record.properties) {
    if (
      ts.isShorthandPropertyAssignment(member) &&
      !member.objectAssignmentInitializer
    ) {
      if (member.name.text === field) selected = member.name;
      continue;
    }
    if (
      !ts.isPropertyAssignment(member) ||
      ts.isComputedPropertyName(member.name)
    )
      return;
    if (propertyName(member.name) === "__proto__") return;
    if (propertyName(member.name) === field) selected = member.initializer;
  }
  return (
    selected ?? (Object.hasOwn(Object.prototype, field) ? undefined : null)
  );
}

function takesDefault(graph: IndexSourceGraph, argument: ts.Expression | null) {
  if (argument === null) return true;
  const value = unwrap(argument);
  return (
    ts.isVoidExpression(value) ||
    ts.isOmittedExpression(value) ||
    globalName(graph, value) === "undefined"
  );
}

function keyArgument(
  graph: IndexSourceGraph,
  { parameter, binding }: CallParameter,
  bound: Invocation,
) {
  const list = bound.list && unwrap(bound.list);
  if (list && !ts.isArrayLiteralExpression(list)) return;
  const argument = bound.iteration
    ? argumentAt(parameter, bound)
    : argumentSlot(
        list ? [...bound.args, ...list.elements] : bound.args,
        parameterIndex(parameter),
      );
  if (argument === undefined) return;
  const fallback = takesDefault(graph, argument);
  const expr = fallback ? parameter.initializer : argument;
  if (!expr) return;
  const frame = fallback ? bound : bound.parent;
  if (!binding) return { expr, frame };
  const field = bindingSlot(binding, expr);
  if (field === undefined) return;
  if (takesDefault(graph, field))
    return { expr: binding.initializer, frame: bound };
  if (field && !binding.initializer) return { expr: field, frame };
}

function returnedKeyArgument(
  graph: IndexSourceGraph,
  calls: KeyCalls,
  value: ts.CallExpression,
) {
  const sites = calls.byNode.get(value);
  const site = sites?.length === 1 && sites[0];
  if (
    !site ||
    site.via ||
    site.list ||
    site.iteration ||
    calls.rebound.has(site.fn)
  )
    return;
  const { fn } = site;
  // A single synchronous return of an unchanged parameter preserves
  // the caller's key. A branch, generator, method or default may not.
  if (
    !(
      ts.isFunctionDeclaration(fn) ||
      ts.isArrowFunction(fn) ||
      ts.isFunctionExpression(fn)
    ) ||
    !fn.body ||
    fn.asteriskToken ||
    ts.getCombinedModifierFlags(fn) & ts.ModifierFlags.Async
  )
    return;
  const target = graph.resolve(value.expression, "binding");
  if (
    target !== fn &&
    !(ts.isIdentifier(target) && graph.symbol(target)?.valueDeclaration === fn)
  )
    return;
  let result: ts.Expression | undefined;
  if (ts.isBlock(fn.body)) {
    const [statement] = fn.body.statements;
    if (fn.body.statements.length !== 1 || !ts.isReturnStatement(statement))
      return;
    result = statement.expression;
  } else result = fn.body;
  if (!result || !ts.isIdentifier(result)) return;
  const input = callParameter(graph.symbol(result)?.valueDeclaration, calls);
  if (!input || input.parameter.initializer) return;
  return directArgument(input, site);
}

// The body of a synchronous loop over a single inline item can use
// that exact key. Only look through built-ins with a literal input.
function loopItem(graph: IndexSourceGraph, input: ts.Expression) {
  const source = unwrap(input);
  if (
    ts.isNewExpression(source) &&
    globalName(graph, source.expression) === "Set" &&
    source.arguments?.length === 1
  )
    return singleArrayItem(source.arguments[0]);
  if (ts.isCallExpression(source) && source.arguments.length === 1) {
    const member = graph.memberAccess(source.expression);
    const record = unwrap(source.arguments[0]);
    if (
      member?.key === "values" &&
      globalName(graph, member.receiver) === "Object" &&
      ts.isObjectLiteralExpression(record) &&
      record.properties.length === 1
    ) {
      const property = record.properties[0];
      if (
        ts.isPropertyAssignment(property) &&
        !ts.isComputedPropertyName(property.name) &&
        propertyName(property.name) !== "__proto__"
      )
        return property.initializer;
      if (ts.isShorthandPropertyAssignment(property)) return property.name;
    }
  }
  return singleArrayItem(source);
}

// A key can be a constant, a caller's argument, or a template built from
// either. An unbound parameter asks the trace to visit its calls separately.
// Unknown keys reach all entries, including when a parameter was reassigned.
export function inputKey(
  graph: IndexSourceGraph,
  calls: KeyCalls,
  key: ts.Expression | undefined,
  context?: Invocation,
  mode: "property" | "map" = "property",
) {
  if (!key) return;
  let remaining = 256;
  function resolve(
    expr: ts.Expression | undefined,
    frame: Invocation | undefined,
    kind: "property" | "map",
  ):
    | string
    | MapKey
    | { parent: ts.SignatureDeclaration; outside?: Invocation }
    | undefined {
    if (!expr || --remaining < 0) return;
    const source = graph.resolve(expr, "binding");
    if (ts.isIdentifier(source)) {
      const declaration = graph.symbol(source)?.valueDeclaration;
      const binding =
        declaration && ts.isBindingElement(declaration)
          ? declaration
          : undefined;
      const owner = binding?.parent.parent ?? declaration;
      if (
        owner &&
        ts.isVariableDeclaration(owner) &&
        isConstant(owner) &&
        ts.isForOfStatement(owner.parent.parent) &&
        !owner.parent.parent.awaitModifier
      ) {
        if (
          calls.rebound.has(owner) ||
          (binding && (binding.initializer || calls.rebound.has(binding)))
        )
          return;
        const item = loopItem(graph, owner.parent.parent.expression);
        return resolve(
          (binding && item ? bindingSlot(binding, item) : item) ?? undefined,
          frame,
          kind,
        );
      }
    }
    if (ts.isElementAccessExpression(source)) {
      const array = unwrap(source.expression);
      const index = unwrap(source.argumentExpression);
      if (
        ts.isArrayLiteralExpression(array) &&
        ts.isNumericLiteral(index) &&
        Number.isSafeInteger(Number(index.text))
      )
        return resolve(
          positionalArgument(array.elements, Number(index.text)),
          frame,
          kind,
        );
    }
    const value = graph.resolveKey(expr);
    if (!value) return;
    if (kind === "map") {
      const slot = calls.collections.mapSlot(value);
      if (slot !== undefined) return slot;
    }
    if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value))
      return value.text;
    if (ts.isTemplateExpression(value)) {
      let text = value.head.text;
      for (const span of value.templateSpans) {
        const part = resolve(span.expression, frame, "property");
        if (typeof part !== "string") return part;
        text += part + span.literal.text;
      }
      return kind === "map" ? calls.collections.mapSlot(text) : text;
    }
    if (ts.isBinaryExpression(value)) {
      const operator = value.operatorToken.kind;
      const left = graph.resolve(value.left, "binding");
      if (
        operator === ts.SyntaxKind.CommaToken ||
        (operator === ts.SyntaxKind.QuestionQuestionToken &&
          (left.kind === ts.SyntaxKind.NullKeyword ||
            takesDefault(graph, left)))
      )
        return resolve(value.right, frame, kind);
      if (
        operator === ts.SyntaxKind.PlusToken &&
        (ts.isStringLiteralLike(left) ||
          ts.isStringLiteralLike(graph.resolve(value.right, "binding")))
      ) {
        const a = resolve(value.left, frame, "property");
        const b = resolve(value.right, frame, "property");
        if (typeof a !== "string") return a;
        if (typeof b !== "string") return b;
        return kind === "map" ? calls.collections.mapSlot(a + b) : a + b;
      }
    }
    if (ts.isCallExpression(value)) {
      if (
        globalName(graph, value.expression) === "String" &&
        value.arguments.length === 1
      ) {
        const text = resolve(value.arguments[0], frame, "property");
        return kind === "map" && typeof text === "string"
          ? calls.collections.mapSlot(text)
          : text;
      }
      return resolve(returnedKeyArgument(graph, calls, value), frame, kind);
    }
    const declaration = graph.symbol(value)?.valueDeclaration;

    const input = callParameter(declaration, calls);
    if (!input) return;
    const bound = enclosingCall(frame, input.parameter.parent);
    if (!bound) return { parent: input.parameter.parent, outside: frame };
    const argument = keyArgument(graph, input, bound);
    return resolve(argument?.expr, argument?.frame, kind);
  }
  return resolve(key, context, mode);
}
