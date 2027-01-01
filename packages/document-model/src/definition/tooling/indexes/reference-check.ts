import type {
  DefinitionDiagnostic,
  DefinitionPath,
  DefinitionRef,
  DefinitionSource,
} from "@powerhousedao/shared/document-model";
import ts from "typescript-5.9";
import { modelWrites } from "./model-inputs.js";
import { returned } from "./call-inputs.js";
import { classOf } from "./construction-inputs.js";
import { globalName } from "./collection-inputs.js";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import {
  type IndexSourceGraph,
  isConstant,
  memberName,
  propertyName,
  unwrap,
} from "./source-graph.js";

type Callback =
  | ts.ArrowFunction
  | ts.FunctionExpression
  | ts.FunctionDeclaration
  | ts.MethodDeclaration;
type IndexFactory = "index" | "compute" | "computeMany";

export type IndexCall = {
  readonly token: ts.CallExpression;
  readonly factory: IndexFactory;
  /** The authored argument of each helper parameter the call can read. */
  readonly inputs: HelperInputs;
};
type HelperInputs = ReadonlyMap<ts.Declaration, ts.Expression>;
/** One helper call in progress. A callback has no authored arguments. */
type Frame = {
  readonly fn: Callback;
  readonly call?: ts.CallExpression;
  readonly inputs: HelperInputs;
  readonly caller?: Frame;
};

type Value =
  | "reference"
  | "amount"
  | { readonly namespace: (name: string) => string | undefined }
  | { readonly registry: ts.Expression }
  | "fields"
  | "field"
  | "builder"
  | IndexFactory
  | IndexCall
  | "unknown"
  | "literal"
  | { readonly literal: string | number | boolean | null | undefined }
  | {
      readonly members: Map<string, Value>;
      readonly tuple?: boolean;
      readonly partial?: boolean;
    }
  | { readonly iterate: Map<string, Value>; readonly method: "map" | "forEach" }
  | { readonly fn: Callback };
type Environment = Map<ts.Symbol, Value>;
type Location = {
  readonly source: DefinitionSource;
  readonly definition?: DefinitionRef;
  readonly path: DefinitionPath;
};
type Issue = "REFERENCE" | "EXPRESSION" | "NAME" | "CYCLE";

const maxTupleLength = 256;
// Repeated doubling of a captured string can otherwise outgrow the
// evaluator's step budget long before it finishes the declaration.
const maxDerivedText = 1024 * 1024;

const possibleWrite =
  "A value used by this index may be modified after initialization";
const repair = {
  REFERENCE:
    'Use immutable references and statically resolvable helpers. Import ph from "document-model" or a local re-export. Use eb.case() or a selector for data-dependent choices.',
  EXPRESSION:
    "Remove type assertions and use the registered operator's result type or a checked result descriptor.",
  NAME: "Give each index and each of its fields one unique literal name.",
  CYCLE: "Remove the recursive call and use a finite declaration helper.",
};
const enumName =
  'Use a string literal or a constant object such as {Title: "byTitle"} as const. An enum can supply a name only if it is a string enum that is declared in this file, not exported and never modified.';

function contains(value: Value, ...targets: Value[]): boolean {
  const remaining = new Set([value]);
  for (const item of remaining) {
    if (targets.includes(item)) return true;
    if (typeof item === "object" && "members" in item)
      for (const child of item.members.values()) remaining.add(child);
  }
  return false;
}

function references(value: Value): boolean {
  return contains(value, "reference", "builder");
}

function tupleOf(values: Value[]): Value {
  return {
    members: new Map(values.map((value, i) => [String(i), value])),
    tuple: true,
  };
}

function isIndexFactory(value: Value): value is IndexFactory {
  return value === "index" || value === "compute" || value === "computeMany";
}

function isToken(value: Value) {
  return typeof value === "object" && "token" in value;
}

function isLiteral(value: Value) {
  return typeof value === "object" && "literal" in value;
}

function isRegistry(value: Value | undefined) {
  return typeof value === "object" && "registry" in value;
}

function literalKey(value: Value): string | undefined {
  return isLiteral(value) &&
    (typeof value.literal === "string" || typeof value.literal === "number")
    ? String(value.literal)
    : undefined;
}

function absent(value: Value, key: string | undefined) {
  return (
    key !== undefined &&
    typeof value === "object" &&
    "members" in value &&
    !value.partial &&
    !value.members.has("__proto__") &&
    !value.members.has(key) &&
    !(key in Object.prototype) &&
    !(value.tuple && key in Array.prototype)
  );
}

function nullish(value: Value) {
  return (
    isLiteral(value) && (value.literal === null || value.literal === undefined)
  );
}

function staticType(value: Value) {
  if (value === "field") return "function";
  if (typeof value !== "object") return;
  if ("literal" in value) return typeof value.literal;
  if ("fn" in value) return "function";
  if ("members" in value && !references(value)) return "object";
}

function child(value: Value, key: string | undefined): Value {
  if (key !== undefined && typeof value === "object" && "namespace" in value)
    return value.namespace(key) === "ph" ? "fields" : "unknown";
  if (value === "fields" && key !== undefined) return "field";
  if (value === "reference") return value;
  if (value === "index" && (key === "compute" || key === "computeMany"))
    return key;
  if (value === "builder" || isIndexFactory(value) || isToken(value))
    return value;
  if (key !== undefined && typeof value === "object" && "members" in value) {
    if (value.tuple) {
      if (key === "map" || key === "forEach")
        return { iterate: value.members, method: key };
      if (
        key === "length" &&
        [...value.members.keys()].every((name, i) => name === String(i))
      )
        return { literal: value.members.size };
    }
    return value.members.get(key) ?? "unknown";
  }
  return "unknown";
}

// An empty TypeScript constructor can copy arguments directly to own
// properties. Any other class code could change the value or the receiver.
function parameterProperties(graph: IndexSourceGraph, expr: ts.NewExpression) {
  const target = graph.resolve(expr.expression, "binding");
  if (!ts.isIdentifier(target) && !ts.isClassExpression(target)) return;
  const owner = classOf(graph, target);
  if (
    !owner ||
    owner.heritageClauses?.length ||
    ts.getDecorators(owner)?.length ||
    owner.members.length !== 1 ||
    modelWrites(graph).rebound.has(owner)
  )
    return;
  const [ctor] = owner.members;
  if (
    !ts.isConstructorDeclaration(ctor) ||
    !ctor.body ||
    ctor.body.statements.length ||
    ctor.parameters.length !== expr.arguments?.length ||
    expr.arguments.some(ts.isSpreadElement)
  )
    return;
  const fields: string[] = [];
  for (const param of ctor.parameters) {
    if (
      !ts.isParameterPropertyDeclaration(param, ctor) ||
      !ts.isIdentifier(param.name) ||
      param.name.text === "__proto__" ||
      param.initializer ||
      param.dotDotDotToken ||
      ts.getDecorators(param)?.length
    )
      return;
    fields.push(param.name.text);
  }
  return fields;
}

const context = {
  // The shared lookup table combines fields from several callback kinds.
  // Enumerating it would invent keys for any one callback.
  partial: true,
  members: new Map<string, Value>([
    ["doc", "reference"],
    ["index", "index"],
    ["eb", "builder"],
    ["db", "builder"],
    ["params", "builder"],
  ]),
};

const operatorResults = new Map([
  ["lower", "string"],
  ["upper", "string"],
  ["trim", "string"],
  ["concat", "string"],
  ["year", "number"],
  ["calendar_day", "string"],
  ["to_float", "number"],
  ["is_missing", "boolean"],
  ["to_decimal", "string"],
  ["divide_decimal", "string"],
]);

export function checkDeclarationCallback(
  graph: IndexSourceGraph,
  callback: ts.Expression | ts.MethodDeclaration,
  location: Location,
  diagnostics: DefinitionDiagnostic[],
  kind:
    | "indexes"
    | "from"
    | "query"
    | { readonly bindings: Map<string, IndexCall> },
  registeredAt: ts.CallExpression,
  referencesAt?: Map<string, DefinitionPath[]>,
) {
  const { writeSite, stored } = modelWrites(graph);
  let invokedAt = registeredAt;
  const active = new Set<ts.Node>();
  const failed = new Set<ts.Node>();
  const calls = new Map<Callback, Value[]>();
  let frame: Frame | undefined;
  let depth = 0;
  let remaining = 20000;
  function report(
    node: ts.Node,
    path: DefinitionPath,
    kind: Issue,
    reason: string,
    write?: ts.Expression,
    advice = repair[kind],
  ): Value {
    if (failed.has(node)) return "unknown";
    for (let owner = node; ; owner = owner.parent) {
      failed.add(owner);
      if (ts.isFunctionLike(owner) || ts.isSourceFile(owner)) break;
    }
    const file = node.getSourceFile();
    const { line, character } = file.getLineAndCharacterOfPosition(
      node.getStart(file),
    );
    const source = graph.source(node);
    const display = node.getText(file).slice(0, 180);
    const related: NonNullable<DefinitionDiagnostic["related"]>[number][] = [];
    if (location.source.specifier !== source.specifier)
      related.push({
        source,
        path: [],
        message: `The helper uses ${display} here.`,
      });
    let message = `${reason} (${source.specifier}, line ${line + 1}, column ${character + 1}).`;
    if (write) {
      const owner = write.getSourceFile();
      const at = owner.getLineAndCharacterOfPosition(write.getStart(owner));
      const origin = graph.source(write);
      const hint = `Check the write at ${origin.specifier}, line ${at.line + 1}, column ${at.character + 1}.`;
      related.push({ source: origin, path: [], message: hint });
      message += ` ${hint}`;
    }
    diagnostics.push(
      toolingDiagnostics.create({
        code: `PH-DM-INDEX-${kind}`,
        ...location,
        path,
        message,
        received: display,
        repair: write
          ? "Keep the index input constant. If the write targets another entry, use a literal key or keep the editable values in a separate object."
          : advice,
        ...(related.length ? { related } : {}),
      }),
    );
    return "unknown";
  }

  function reportName(
    node: ts.Node,
    key: ts.Expression,
    path: DefinitionPath,
    reason: string,
  ) {
    const advice = graph.enumMember(key) ? enumName : undefined;
    return report(node, path, "REFERENCE", reason, undefined, advice);
  }

  function localValue(expr: ts.Expression, env: Environment) {
    if (!ts.isIdentifier(expr)) return;
    const symbol = graph.symbol(expr);
    return symbol && env.get(symbol);
  }

  // Passing a module record to a helper or saving a local alias reads no
  // fields yet. Keep its receiver until a binding or a property selects one.
  function registryBinding(
    source: ts.Expression,
    name: ts.BindingName,
    env: Environment,
  ) {
    const expr = unwrap(source);
    let input = expr;
    const local = localValue(expr, env);
    if (local) return isRegistry(local) ? local : undefined;
    if (!ts.isIdentifier(expr)) {
      const key = memberName(expr);
      if (
        key === undefined ||
        !(
          ts.isPropertyAccessExpression(expr) ||
          ts.isElementAccessExpression(expr)
        )
      )
        return;
      input = stored(expr, expr.expression, key, invokedAt, true) ?? expr;
    }
    const record = graph.resolve(input, "binding");
    // Preserve ordinary value identity for recursive descent through
    // immutable literals. Only a store or named projection needs a receiver.
    if (
      ts.isObjectLiteralExpression(record) &&
      !ts.findAncestor(record, ts.isFunctionLike) &&
      (ts.isObjectBindingPattern(name) || writeSite(input))
    )
      return { registry: expr };
  }

  function bind(
    env: Environment,
    name: ts.BindingName,
    input: Value,
    path: DefinitionPath,
    initializer?: ts.Expression,
  ): void {
    if (isRegistry(input) && !ts.isIdentifier(name)) {
      if (
        ts.isObjectBindingPattern(name) &&
        destructure(name, input.registry, env, path)
      )
        return;
      input = evaluate(input.registry, env, path);
    }
    if (initializer && input === "unknown")
      report(
        name,
        path,
        "REFERENCE",
        "A dynamic input cannot choose whether a default argument is used",
      );
    const missing = isLiteral(input) && input.literal === undefined;
    // Unknown arguments may be present at runtime. Only use the
    // initializer when the argument is known to be undefined.
    const value =
      missing && initializer ? evaluate(initializer, env, path) : input;
    if (ts.isIdentifier(name)) {
      const symbol = graph.symbol(name);
      if (symbol) env.set(symbol, value);
      return;
    }
    name.elements.forEach((element, i) => {
      if (!ts.isBindingElement(element)) return;
      const key = graph.bindingKey(element, i);
      bind(
        env,
        element.name,
        absent(value, key) ? { literal: undefined } : child(value, key),
        path,
        element.initializer,
      );
    });
  }

  function capturedValue(
    source: ts.Expression,
    env: Environment,
    path: DefinitionPath,
    selected?: readonly string[],
  ): Value {
    // A record in a single-assignment slot can still be changed through an alias.
    const write = writeSite(source, selected);
    if (write) return report(source, path, "REFERENCE", possibleWrite, write);
    if (active.has(source) || active.size >= 64)
      return report(
        source,
        path,
        "REFERENCE",
        "Cannot resolve the captured binding",
      );
    active.add(source);
    try {
      const value = evaluate(source, env, path, selected);
      return value === "unknown"
        ? report(
            source,
            path,
            "REFERENCE",
            "Cannot resolve the stored index input",
          )
        : value;
    } finally {
      active.delete(source);
    }
  }

  // Destructuring a captured registry reads only the named slots. Prove
  // each store at the original read, even for a nested binding pattern.
  function destructure(
    pattern: ts.ObjectBindingPattern,
    read: ts.Expression,
    env: Environment,
    path: DefinitionPath,
    source = read,
  ): boolean {
    const fields = [];
    for (const element of pattern.elements) {
      const key = graph.bindingKey(element);
      if (key === undefined || element.dotDotDotToken) return false;
      const nested = ts.isObjectBindingPattern(element.name)
        ? element.name
        : undefined;
      const input = stored(read, source, key, invokedAt, !!nested);
      fields.push({ element, key, input, nested });
    }
    if (!fields.some(({ input }) => input)) return false;
    for (const { element, key, input, nested } of fields) {
      if (nested && input && destructure(nested, read, env, path, input))
        continue;
      let value: Value;
      if (input) value = capturedValue(input, env, path);
      else {
        const record = capturedValue(source, env, path, [key]);
        value = absent(record, key)
          ? { literal: undefined }
          : child(record, key);
      }
      bind(env, element.name, value, path, element.initializer);
    }
    return true;
  }

  // Keep each argument as written. A rest or nested default has no single
  // source expression, so the parameter stays unresolved.
  function helperInputs(
    fn: Callback,
    call: ts.CallExpression,
    args: Value[],
  ): HelperInputs {
    const inputs = new Map<ts.Declaration, ts.Expression>();
    const parameters = fn.parameters.filter(
      ({ name }) => !(ts.isIdentifier(name) && name.text === "this"),
    );
    for (const [i, parameter] of parameters.entries()) {
      const value = args.at(i);
      const missing =
        !value || (isLiteral(value) && value.literal === undefined);
      const input = missing ? parameter.initializer : call.arguments[i];
      if (!input || parameter.dotDotDotToken) continue;
      if (ts.isIdentifier(parameter.name)) {
        inputs.set(parameter, input);
        continue;
      }
      const record = graph.resolve(input, "binding");
      if (
        !ts.isObjectBindingPattern(parameter.name) ||
        !ts.isObjectLiteralExpression(record) ||
        record.properties.some((p) => propertyName(p.name) === undefined)
      )
        continue;
      for (const element of parameter.name.elements) {
        const key = graph.bindingKey(element);
        const field = record.properties.findLast(
          (p) => propertyName(p.name) === key,
        );
        if (element.dotDotDotToken || element.initializer || !field) continue;
        if (ts.isPropertyAssignment(field))
          inputs.set(element, field.initializer);
        else if (ts.isShorthandPropertyAssignment(field))
          inputs.set(element, field.name);
      }
    }
    return inputs;
  }

  // Follow each argument into the call that supplied it. A closure can outlive
  // its own call and recursion repeats a parameter, so never combine the
  // arguments of functions where one contains or repeats another.
  function callInputs(call: ts.CallExpression): HelperInputs {
    const inputs = new Map<ts.Declaration, ts.Expression>();
    let site: ts.Node | undefined = call;
    const entered = new Set<Callback>();
    for (let current = frame; site && current; current = current.caller) {
      if (ts.findAncestor(site.parent, ts.isFunctionLike) !== current.fn) break;
      const { fn } = current;
      const within = (node: ts.Node, owner: ts.Node) =>
        !!ts.findAncestor(node, (parent) => parent === owner);
      if ([...entered].some((callee) => within(fn, callee))) return new Map();
      if ([...entered].some((callee) => within(callee, fn))) break;
      entered.add(fn);
      for (const [parameter, input] of current.inputs)
        inputs.set(parameter, input);
      site = current.call;
    }
    return inputs;
  }

  function apply(
    fn: Callback,
    args: Value[],
    parent: Environment,
    path: DefinitionPath,
    call?: ts.CallExpression,
  ): Value {
    const inputs = calls.get(fn) ?? [];
    const prior = inputs.at(-1);
    const first = args[0] ?? "unknown";
    // A recursive walk is finite when every call descends into a known
    // child of the previous record. Rebuilding the input is not descent.
    if (
      prior !== undefined &&
      !(
        typeof prior === "object" &&
        "members" in prior &&
        !inputs.includes(first) &&
        [...prior.members.values()].includes(first)
      )
    )
      return report(
        fn,
        path,
        "CYCLE",
        "A declaration helper calls itself without descending into a fixed child",
      );
    if (!fn.body || active.size + depth >= 64)
      return report(
        fn,
        path,
        "REFERENCE",
        "The helper's implementation could not be resolved",
      );
    inputs.push(first);
    calls.set(fn, inputs);
    depth++;
    const caller = frame;
    frame = {
      fn,
      call,
      inputs:
        call && typeof kind === "object"
          ? helperInputs(fn, call, args)
          : new Map(),
      caller,
    };
    try {
      const env = new Map(parent);
      let i = 0;
      for (const param of fn.parameters) {
        if (
          i === 0 &&
          ts.isIdentifier(param.name) &&
          param.name.text === "this"
        )
          continue;
        const value: Value = param.dotDotDotToken
          ? tupleOf(args.slice(i))
          : (args[i] ?? (call ? { literal: undefined } : "unknown"));
        bind(env, param.name, value, path, param.initializer);
        i++;
      }
      return ts.isBlock(fn.body)
        ? (block(fn.body, env, path) ?? { literal: undefined })
        : evaluate(fn.body, env, path);
    } finally {
      frame = caller;
      depth--;
      inputs.pop();
    }
  }

  function condition(
    node: ts.Expression,
    env: Environment,
    path: DefinitionPath,
  ): boolean | undefined {
    const input = unwrap(node);
    if (
      ts.isPrefixUnaryExpression(input) &&
      input.operator === ts.SyntaxKind.ExclamationToken
    ) {
      if (remaining-- <= 0) return;
      const test = condition(input.operand, env, path);
      return test === undefined ? undefined : !test;
    }
    if (ts.isBinaryExpression(input)) {
      const op = input.operatorToken.kind;
      if (
        op === ts.SyntaxKind.AmpersandAmpersandToken ||
        op === ts.SyntaxKind.BarBarToken
      ) {
        if (remaining-- <= 0) return;
        const left = condition(input.left, env, path);
        if (left === undefined || left === (op === ts.SyntaxKind.BarBarToken))
          return left;
        return condition(input.right, env, path);
      }
      if (
        op === ts.SyntaxKind.LessThanToken ||
        op === ts.SyntaxKind.LessThanEqualsToken ||
        op === ts.SyntaxKind.GreaterThanToken ||
        op === ts.SyntaxKind.GreaterThanEqualsToken
      ) {
        const left = evaluate(input.left, env, path);
        const right = evaluate(input.right, env, path);
        if (
          !isLiteral(left) ||
          typeof left.literal !== "number" ||
          !isLiteral(right) ||
          typeof right.literal !== "number"
        )
          return;
        if (op === ts.SyntaxKind.LessThanToken)
          return left.literal < right.literal;
        if (op === ts.SyntaxKind.LessThanEqualsToken)
          return left.literal <= right.literal;
        if (op === ts.SyntaxKind.GreaterThanToken)
          return left.literal > right.literal;
        return left.literal >= right.literal;
      }
      if (
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsToken
      ) {
        const left = evaluate(input.left, env, path);
        const right = evaluate(input.right, env, path);
        if (
          op === ts.SyntaxKind.EqualsEqualsToken ||
          op === ts.SyntaxKind.ExclamationEqualsToken
        ) {
          // Only the null/undefined equivalence is independent of coercion.
          if (!staticType(left) || !staticType(right)) return;
          const a = nullish(left);
          const b = nullish(right);
          if (!a && !b) return;
          return (a === b) === (op === ts.SyntaxKind.EqualsEqualsToken);
        }
        if (isLiteral(left) && isLiteral(right))
          return (
            (left.literal === right.literal) ===
            (op === ts.SyntaxKind.EqualsEqualsEqualsToken)
          );
        return;
      }
    }
    const value = evaluate(input, env, path);
    if (isLiteral(value)) return Boolean(value.literal);
    if (staticType(value)) return true;
  }

  function block(
    body: ts.Statement,
    env: Environment,
    path: DefinitionPath,
  ): Value | undefined {
    if (remaining-- <= 0) return "unknown";
    if (ts.isBlock(body)) {
      for (const statement of body.statements) {
        const result = block(statement, env, path);
        if (result !== undefined) return result;
      }
      return;
    }
    if (ts.isVariableStatement(body)) {
      for (const declaration of body.declarationList.declarations) {
        if (!isConstant(declaration) || !declaration.initializer) {
          report(
            declaration,
            path,
            "REFERENCE",
            "Mutable declarations cannot establish a fixed set of index inputs",
          );
          continue;
        }
        const input = declaration.initializer;
        bind(
          env,
          declaration.name,
          registryBinding(input, declaration.name, env) ??
            evaluate(input, env, path),
          path,
        );
      }
    } else if (ts.isReturnStatement(body))
      return body.expression
        ? evaluate(body.expression, env, path)
        : { literal: undefined };
    else if (ts.isExpressionStatement(body))
      evaluate(body.expression, env, path);
    else if (
      ts.isForOfStatement(body) &&
      ts.isVariableDeclarationList(body.initializer)
    ) {
      const tuple = evaluate(body.expression, env, path);
      if (
        typeof tuple !== "object" ||
        !("members" in tuple) ||
        !tuple.tuple ||
        tuple.members.size > maxTupleLength
      )
        return report(
          body.expression,
          path,
          "REFERENCE",
          "Expand only a fixed tuple of bindings",
        );
      for (const item of tuple.members.values()) {
        const scoped = new Map(env);
        bind(scoped, body.initializer.declarations[0].name, item, path);
        const result = block(body.statement, scoped, path);
        if (result !== undefined) return result;
      }
    } else if (ts.isIfStatement(body)) {
      const test = condition(body.expression, env, path);
      if (test === undefined)
        return report(
          body.expression,
          path,
          "REFERENCE",
          "A reference or dynamic value cannot choose a JavaScript branch",
        );
      const branch = test ? body.thenStatement : body.elseStatement;
      if (branch) return block(branch, new Map(env), path);
    } else if (ts.isSwitchStatement(body)) {
      const input = evaluate(body.expression, env, path);
      if (!isLiteral(input))
        return report(
          body.expression,
          path,
          "REFERENCE",
          "A switch requires a fixed literal input",
        );
      let fallback: ts.ReturnStatement | undefined;
      let matched = false;
      let defaultArm = false;
      for (const clause of body.caseBlock.clauses) {
        if (ts.isDefaultClause(clause)) defaultArm = true;
        else if (!matched) {
          const label = evaluate(clause.expression, env, path);
          if (!isLiteral(label))
            return report(
              clause.expression,
              path,
              "REFERENCE",
              "A case requires a fixed literal label",
            );
          matched = label.literal === input.literal;
        }
        // Empty labels share the next arm. Default only wins once all the
        // remaining case labels have been tested.
        if (!clause.statements.length) continue;
        const first = clause.statements[0];
        const statements = ts.isBlock(first)
          ? first.statements
          : clause.statements;
        const [statement] = statements;
        if (
          clause.statements.length !== 1 ||
          statements.length !== 1 ||
          !ts.isReturnStatement(statement)
        )
          return report(
            clause,
            path,
            "REFERENCE",
            "Each switch arm must return directly",
          );
        if (matched) return block(statement, env, path);
        if (defaultArm) fallback = statement;
        defaultArm = false;
      }
      if (!matched && fallback) return block(fallback, env, path);
    } else if (
      !ts.isFunctionDeclaration(body) &&
      !ts.isTypeAliasDeclaration(body) &&
      !ts.isEmptyStatement(body)
    ) {
      report(
        body,
        path,
        "REFERENCE",
        "This declaration has unresolvable control flow",
      );
    }
    return;
  }

  function keyOf(
    expr: ts.Expression,
    env: Environment,
    path: DefinitionPath,
  ): string | undefined {
    return literalKey(evaluate(expr, env, path));
  }

  function namedMembers(path: DefinitionPath) {
    const members = new Map<string, Value>();
    function add(name: string, value: Value, at: ts.Node) {
      if (members.has(name)) {
        report(
          at,
          [...path, name],
          "NAME",
          `The literal name ${name} is declared twice`,
        );
        return false;
      }
      members.set(name, value);
      return true;
    }
    return { members, add };
  }

  function objectCall(
    call: ts.CallExpression,
    key: string,
    args: Value[],
    path: DefinitionPath,
  ): Value {
    const record = args[0];
    if (key === "freeze") return record;
    const { members, add } = namedMembers(path);
    if (key === "assign") {
      // Only construction of a fresh record is a declaration. Updating
      // an existing object can affect every other capture of that object.
      if (!ts.isObjectLiteralExpression(unwrap(call.arguments[0])))
        return report(
          call,
          path,
          "REFERENCE",
          "Assign fields only to a new record",
        );
      for (const source of args) {
        if (
          typeof source !== "object" ||
          !("members" in source) ||
          source.tuple ||
          source.partial ||
          source.members.has("__proto__")
        )
          return report(call, path, "REFERENCE", "Merge only fixed records");
        for (const [name, value] of source.members)
          if (!add(name, value, call)) return "unknown";
      }
      return { members };
    }
    if (
      typeof record !== "object" ||
      !("members" in record) ||
      record.partial ||
      record.members.size > maxTupleLength ||
      record.members.has("__proto__") ||
      contains(record, "unknown")
    )
      return report(
        call,
        path,
        "REFERENCE",
        `Object.${key} requires fixed bindings`,
      );
    if (key === "fromEntries") {
      if (!record.tuple)
        return report(call, path, "REFERENCE", "Use a fixed tuple of entries");
      for (const entry of record.members.values()) {
        if (
          typeof entry !== "object" ||
          !("members" in entry) ||
          !entry.tuple ||
          entry.members.size !== 2
        )
          return report(
            call,
            path,
            "REFERENCE",
            "Each entry must be a fixed pair",
          );
        const name = literalKey(child(entry, "0"));
        if (name === undefined)
          return report(
            call,
            path,
            "REFERENCE",
            "Each entry requires a fixed name",
          );
        if (!add(name, child(entry, "1"), call)) return "unknown";
      }
      return { members };
    }
    // Enumerate integer keys in JavaScript property order, preserving
    // each abstract binding without inspecting reference values.
    const entries = Object.entries(Object.fromEntries(record.members));
    return tupleOf(
      entries.map(([name, value]) => {
        if (key === "values") return value;
        const field = { literal: name };
        return key === "keys" ? field : tupleOf([field, value]);
      }),
    );
  }

  function invoke(
    call: ts.CallExpression,
    env: Environment,
    path: DefinitionPath,
    selected?: readonly string[],
  ): Value {
    const expr = unwrap(call.expression);
    const key = memberName(expr);
    const target = evaluate(expr, env, path);
    // The binding pass needs the call that created a plan. Its selector
    // arguments are checked by Codegen with field-specific diagnostics.
    const plan = isIndexFactory(target)
      ? { token: call, factory: target, inputs: callInputs(call) }
      : isToken(target)
        ? target
        : undefined;
    if (typeof kind === "object" && plan) return plan;
    if (key === "$castTo" || key === "$notNull" || key === "$narrowType")
      return report(
        call,
        path,
        "EXPRESSION",
        `${key} discards the checked expression type`,
      );
    if (call.typeArguments?.length && target === "builder") {
      const operand = call.arguments.at(0);
      const result =
        key === "fn" && operand && ts.isStringLiteralLike(operand)
          ? operatorResults.get(operand.text)
          : undefined;
      if (
        !result ||
        call.typeArguments.length !== 1 ||
        call.typeArguments[0].getText() !== result
      )
        return report(
          call,
          path,
          "EXPRESSION",
          "This explicit result type does not match the operator signature",
        );
    }
    const helper =
      typeof target === "object" && "fn" in target ? target.fn : undefined;
    const first = helper?.parameters.at(0)?.name;
    const offset =
      first && ts.isIdentifier(first) && first.text === "this" ? 1 : 0;
    // Only an identity return can carry the caller's field selection
    // into a fresh object. The helper still sees all of the object's fields.
    let returnedInput: number | undefined;
    if (
      selected?.length &&
      helper &&
      !call.arguments.some(ts.isSpreadElement)
    ) {
      const results = new Set<ts.Declaration | undefined>();
      returned(helper, (result) =>
        results.add(
          result && ts.isIdentifier(result)
            ? graph.symbol(result)?.valueDeclaration
            : undefined,
        ),
      );
      const [binding] = results;
      if (
        results.size === 1 &&
        binding &&
        ts.isParameter(binding) &&
        binding.parent === helper &&
        ts.isIdentifier(binding.name) &&
        !binding.dotDotDotToken
      ) {
        returnedInput = helper.parameters.indexOf(binding) - offset;
      }
    }
    const spread = helper && call.arguments.find(ts.isSpreadElement);
    if (spread && typeof kind === "object")
      return report(
        spread,
        path,
        "REFERENCE",
        "A spread argument does not identify one helper parameter",
        undefined,
        "Pass each helper argument separately, or pass the synchronous selector and its options directly in compute.",
      );
    const args = call.arguments.map((arg, i) => {
      const parameter = helper?.parameters.at(i + offset);
      if (parameter && !parameter.dotDotDotToken) {
        const registry = registryBinding(arg, parameter.name, env);
        if (registry) return registry;
      }
      const argumentPath =
        isToken(target) &&
        key &&
        ["include", "where", "order", "access", "limits"].includes(key)
          ? [...path, key]
          : isIndexFactory(target) &&
              key === undefined &&
              i === 0 &&
              !ts.isObjectLiteralExpression(arg)
            ? [...path, "key", ...(ts.isArrayLiteralExpression(arg) ? [] : [0])]
            : path;
      const value = evaluate(
        arg,
        env,
        argumentPath,
        undefined,
        i === returnedInput && ts.isObjectLiteralExpression(unwrap(arg))
          ? selected
          : undefined,
      );
      if (
        typeof value === "object" &&
        "fn" in value &&
        (isIndexFactory(target) || target === "builder")
      ) {
        return apply(
          value.fn,
          [
            isIndexFactory(target) ? "reference" : "builder",
            key === "pairs" ? "reference" : "builder",
          ],
          env,
          path,
        );
      }
      if (key === "match" && typeof value === "object" && "members" in value)
        for (const [arm, handler] of value.members)
          if (typeof handler === "object" && "fn" in handler)
            apply(handler.fn, ["reference"], env, [...path, "match", arm]);
      return value;
    });
    if (helper) return apply(helper, args, env, path, call);
    if (typeof target === "object" && "iterate" in target) {
      const callback = args.at(0);
      if (
        !callback ||
        typeof callback !== "object" ||
        !("fn" in callback) ||
        target.iterate.size > maxTupleLength
      )
        return report(
          call,
          path,
          "REFERENCE",
          "Map only a fixed tuple with a statically resolvable helper",
        );
      const members = new Map<string, Value>();
      const tuple = { members: target.iterate, tuple: true };
      for (const [position, value] of target.iterate)
        members.set(
          position,
          apply(
            callback.fn,
            [value, { literal: Number(position) }, tuple],
            env,
            path,
          ),
        );
      return target.method === "map"
        ? { members, tuple: true }
        : { literal: undefined };
    }
    if (
      key &&
      ["assign", "freeze", "keys", "entries", "values", "fromEntries"].includes(
        key,
      ) &&
      args.length > 0 &&
      (ts.isPropertyAccessExpression(expr) ||
        ts.isElementAccessExpression(expr)) &&
      globalName(graph, expr.expression) === "Object"
    )
      return objectCall(call, key, args, path);
    if (target === "amount") {
      if (args.length !== 2 || args[0] !== "reference" || references(args[1]))
        return report(
          call,
          path,
          "REFERENCE",
          "Use an Amount path and fixed conversion options",
        );
      return {
        members: new Map<string, Value>([
          ["minor", "reference"],
          ["unit", "reference"],
        ]),
      };
    }
    if (target === "field") return "literal";
    if (plan) return plan;
    if (target === "builder") return "builder";
    if (target === "reference")
      return report(
        call,
        path,
        "REFERENCE",
        "An index reference cannot call a JavaScript value method",
      );
    if (graph.factory(call.expression)) return "literal";
    return report(
      call,
      path,
      "REFERENCE",
      "This declaration helper or its captured inputs could not be statically resolved",
    );
  }

  function evaluate(
    node: ts.Expression,
    env: Environment,
    path: DefinitionPath,
    selected?: readonly string[],
    captured = selected,
  ): Value {
    if (remaining-- <= 0) return "unknown";
    const expr = unwrap(node);
    if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr))
      return { fn: expr };
    if (ts.isStringLiteralLike(expr)) return { literal: expr.text };
    if (ts.isNumericLiteral(expr)) return { literal: Number(expr.text) };
    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    ) {
      const value = evaluate(expr.left, env, path, selected);
      if (nullish(value)) return evaluate(expr.right, env, path, selected);
      if (staticType(value)) return value;
      return report(
        expr,
        path,
        "REFERENCE",
        "A reference or dynamic value cannot choose a fallback",
      );
    }
    if (ts.isTypeOfExpression(expr)) {
      const type = staticType(evaluate(expr.expression, env, path));
      return type === undefined
        ? report(
            expr,
            path,
            "REFERENCE",
            "A reference or dynamic value cannot be inspected with typeof",
          )
        : { literal: type };
    }
    if (ts.isIdentifier(expr)) {
      const symbol = graph.symbol(expr);
      const local = symbol && env.get(symbol);
      if (local)
        return isRegistry(local)
          ? evaluate(local.registry, env, path, selected)
          : local;
      if (expr.text === "undefined" && !symbol?.valueDeclaration)
        return { literal: undefined };
      const write = writeSite(expr, selected);
      if (write) return report(expr, path, "REFERENCE", possibleWrite, write);
      const declaration = symbol?.valueDeclaration;
      if (
        declaration &&
        ts.isVariableDeclaration(declaration) &&
        !isConstant(declaration)
      )
        return report(
          expr,
          path,
          "REFERENCE",
          "A mutable variable cannot supply a fixed index input",
        );
      const member = graph.destructuredMember(declaration);
      if (member) {
        if (active.has(member.receiver) || active.size >= 64)
          return report(
            expr,
            path,
            "REFERENCE",
            "Cannot resolve the captured binding",
          );
        active.add(member.receiver);
        try {
          let source = member.receiver;
          let offset = 0;
          for (const key of member.keys) {
            const value = stored(member.receiver, source, key, invokedAt);
            if (!value) break;
            source = value;
            offset++;
          }
          const keys = member.keys.slice(offset);
          const read = offset ? capturedValue : evaluate;
          return keys.reduce<Value>(
            child,
            read(source, env, path, [...keys, ...(selected ?? [])]),
          );
        } finally {
          active.delete(member.receiver);
        }
      }
      if (declaration && ts.isFunctionDeclaration(declaration))
        return { fn: declaration };
      // Follow an alias one link at a time. Jumping straight to the
      // initializer of box.fields would skip any writes to box.
      const resolved =
        declaration &&
        ts.isVariableDeclaration(declaration) &&
        isConstant(declaration)
          ? declaration.initializer
          : undefined;
      if (resolved && !active.has(resolved) && active.size < 64) {
        active.add(resolved);
        try {
          if (
            ts.isCallExpression(resolved) &&
            graph.factory(resolved.expression) === "ph"
          )
            return "literal";
          return evaluate(resolved, env, path, selected);
        } finally {
          active.delete(resolved);
        }
      }
      if (resolved)
        return report(
          expr,
          path,
          "REFERENCE",
          "Cannot resolve the captured binding",
        );
      if (graph.factory(expr) === "ph") return "fields";
      const namespace = graph.namespace(expr);
      if (namespace) return { namespace };
      return "unknown";
    }
    if (ts.isAwaitExpression(expr)) {
      const namespace = graph.namespace(expr);
      if (namespace) return { namespace };
    }
    if (ts.isNewExpression(expr) && expr.arguments) {
      const fields = parameterProperties(graph, expr);
      if (fields && !writeSite(expr, selected)) {
        const { members, add } = namedMembers(path);
        for (const [i, input] of expr.arguments.entries()) {
          const value = evaluate(input, env, path);
          if (!isLiteral(value))
            return report(
              input,
              path,
              "REFERENCE",
              "Use fixed literal values for constructor properties",
            );
          add(fields[i], value, input);
        }
        return { members, partial: true };
      }
    }
    if (ts.isCallExpression(expr)) {
      // A module initializer can call a captured helper before the model
      // itself is registered. Its fields must already exist at that call.
      const outer = invokedAt;
      if (!ts.findAncestor(expr, ts.isFunctionLike)) invokedAt = expr;
      try {
        return invoke(expr, env, path, selected);
      } finally {
        invokedAt = outer;
      }
    }
    if (
      ts.isPropertyAccessExpression(expr) ||
      ts.isElementAccessExpression(expr)
    ) {
      // A nullish receiver skips the computed key and all of its effects.
      const receiver =
        expr.questionDotToken && ts.isElementAccessExpression(expr)
          ? evaluate(expr.expression, env, path)
          : undefined;
      if (receiver && nullish(receiver)) return { literal: undefined };
      const name = ts.isPropertyAccessExpression(expr)
        ? expr.name.text
        : keyOf(expr.argumentExpression, env, path);
      if (name === undefined)
        return reportName(
          expr,
          ts.isElementAccessExpression(expr) ? expr.argumentExpression : expr,
          path,
          "A computed name does not have a fixed binding",
        );
      const member = graph.enumMember(expr);
      if (member?.text !== undefined) return { literal: member.text };
      const local = localValue(unwrap(expr.expression), env);
      const source = isRegistry(local) ? local.registry : expr.expression;
      const initializer = !receiver && stored(expr, source, name, invokedAt);
      if (initializer) return capturedValue(initializer, env, path, selected);
      const value =
        receiver ??
        evaluate(expr.expression, env, path, [name, ...(selected ?? [])]);
      if (graph.factory(expr) === "ph") return "fields";
      if (expr.questionDotToken) {
        if (references(value) || value === "unknown")
          return report(
            expr,
            path,
            "REFERENCE",
            "Optional chaining cannot test a reference or dynamic value",
          );
        if (nullish(value) || absent(value, name))
          return { literal: undefined };
      }
      if (value === "reference" && referencesAt) {
        const previous = referencesAt.get(name) ?? [];
        previous.push(path);
        referencesAt.set(name, previous);
      }
      const declaration = graph.symbol(expr)?.valueDeclaration;
      if (declaration && ts.isFunctionDeclaration(declaration))
        return { fn: declaration };
      if (
        declaration &&
        ts.isVariableDeclaration(declaration) &&
        isConstant(declaration) &&
        declaration.initializer
      )
        return ts.isIdentifier(declaration.name)
          ? evaluate(declaration.name, env, path, selected)
          : evaluate(declaration.initializer, env, path, selected);
      return child(value, name);
    }
    if (
      (ts.isObjectLiteralExpression(expr) ||
        ts.isArrayLiteralExpression(expr)) &&
      !active.has(node) &&
      // A declaration callback can build a local result in a fixed loop.
      // Nested values of captured initializers must stay fixed instead.
      ts.findAncestor(
        expr,
        (parent) => !ts.isFunctionLike(parent) && active.has(parent),
      )
    ) {
      const write = writeSite(expr, captured);
      if (write) return report(expr, path, "REFERENCE", possibleWrite, write);
    }
    if (ts.isObjectLiteralExpression(expr)) {
      const { members, add } = namedMembers(path);
      // Reading a fixed property depends only on its own initializer.
      // Spreads, accessors and computed names can change which member wins.
      const picked =
        selected?.length &&
        expr.properties.every(
          (property) =>
            (ts.isPropertyAssignment(property) ||
              ts.isShorthandPropertyAssignment(property)) &&
            !ts.isComputedPropertyName(property.name) &&
            propertyName(property.name) !== "__proto__",
        )
          ? selected
          : undefined;
      for (const property of expr.properties) {
        if (ts.isSpreadAssignment(property)) {
          const spread = evaluate(property.expression, env, path);
          if (nullish(spread)) continue;
          if (
            typeof spread !== "object" ||
            !("members" in spread) ||
            spread.partial
          )
            report(
              property,
              path,
              "REFERENCE",
              "The spread does not have statically known fields",
            );
          else
            for (const [key, value] of spread.members)
              add(key, value, property);
          continue;
        }
        const computed =
          ts.isComputedPropertyName(property.name) && property.name.expression;
        const key = computed
          ? keyOf(computed, env, path)
          : propertyName(property.name);
        if (key === undefined) {
          reportName(
            property,
            computed || expr,
            path,
            "This computed name cannot be established before evaluation",
          );
          continue;
        }
        if (
          ts.isPropertyAssignment(property) ||
          ts.isShorthandPropertyAssignment(property)
        ) {
          const input = ts.isPropertyAssignment(property)
            ? property.initializer
            : property.name;
          if (picked && key !== picked[0]) continue;
          const value = evaluate(input, env, [...path, key], picked?.slice(1));
          add(key, value, property);
        } else if (ts.isMethodDeclaration(property))
          add(key, { fn: property }, property);
        else
          report(
            property,
            path,
            "REFERENCE",
            "Index declarations must use plain properties",
          );
      }
      return { members };
    }
    if (ts.isArrayLiteralExpression(expr)) {
      const members = new Map<string, Value>();
      const hasSpread = expr.elements.some(ts.isSpreadElement);
      const picked =
        selected?.length &&
        !["map", "forEach", "length"].includes(selected[0]) &&
        !hasSpread
          ? selected
          : undefined;
      for (const [i, element] of expr.elements.entries()) {
        if (picked && String(i) !== picked[0]) continue;
        const slot = picked ? i : members.size;
        if (ts.isSpreadElement(element)) {
          const items = evaluate(element.expression, env, [...path, slot]);
          if (
            typeof items !== "object" ||
            !("members" in items) ||
            !items.tuple ||
            items.partial ||
            slot + items.members.size > maxTupleLength
          )
            return report(
              element,
              path,
              "REFERENCE",
              "Spread only a fixed tuple within the declaration limit",
              undefined,
              `Pass the constant tuple directly or expand at most ${maxTupleLength} items.`,
            );
          for (const value of items.members.values())
            members.set(String(members.size), value);
          continue;
        }
        if (hasSpread && slot >= maxTupleLength)
          return report(
            element,
            path,
            "REFERENCE",
            `Expanded tuples can have at most ${maxTupleLength} items`,
          );
        members.set(
          String(slot),
          evaluate(element, env, [...path, slot], picked?.slice(1)),
        );
      }
      return { members, tuple: true };
    }
    if (ts.isConditionalExpression(expr)) {
      const test = condition(expr.condition, env, path);
      if (test === undefined)
        return report(
          expr,
          path,
          "REFERENCE",
          "A reference or dynamic value cannot choose a JavaScript branch",
        );
      return evaluate(test ? expr.whenTrue : expr.whenFalse, env, path);
    }
    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      (ts.isElementAccessExpression(expr.left) ||
        ts.isPropertyAccessExpression(expr.left))
    ) {
      const record = evaluate(expr.left.expression, env, path);
      const key = ts.isElementAccessExpression(expr.left)
        ? keyOf(expr.left.argumentExpression, env, path)
        : expr.left.name.text;
      if (
        !key ||
        key === "__proto__" ||
        typeof record !== "object" ||
        !("members" in record) ||
        record.partial ||
        record.tuple
      )
        return report(
          expr,
          path,
          "REFERENCE",
          "Assign fixed names only to plain records",
        );
      if (record.members.has(key))
        return report(
          expr,
          [...path, key],
          "NAME",
          `This assignment overwrites the previously declared field ${key}`,
          undefined,
          "Keep each declaration immutable. Pass a new record when a helper needs different options.",
        );
      const value = evaluate(expr.right, env, [...path, key]);
      record.members.set(key, value);
      return value;
    }
    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.PlusToken
    ) {
      const left = evaluate(expr.left, env, path);
      const right = evaluate(expr.right, env, path);
      if (
        isLiteral(left) &&
        typeof left.literal === "number" &&
        isLiteral(right) &&
        typeof right.literal === "number"
      ) {
        const sum = left.literal + right.literal;
        if (Number.isFinite(sum)) return { literal: sum };
      }
      if (
        isLiteral(left) &&
        isLiteral(right) &&
        (typeof left.literal === "string" || typeof right.literal === "string")
      ) {
        const prefix = literalKey(left);
        const suffix = literalKey(right);
        if (
          prefix !== undefined &&
          suffix !== undefined &&
          prefix.length + suffix.length <= maxDerivedText
        )
          return { literal: prefix + suffix };
      }
      return report(
        expr,
        path,
        "REFERENCE",
        "Add only fixed numbers or concatenate fixed strings and numbers within the source analysis limit",
      );
    }
    if (ts.isTemplateExpression(expr)) {
      let text = expr.head.text;
      for (const span of expr.templateSpans) {
        const literal = keyOf(span.expression, env, path);
        if (literal === undefined)
          return report(
            expr,
            path,
            "REFERENCE",
            "A reference or dynamic value cannot be interpolated",
          );
        if (
          text.length + literal.length + span.literal.text.length >
          maxDerivedText
        )
          return report(
            expr,
            path,
            "REFERENCE",
            "Interpolated text exceeds the source analysis limit",
          );
        text += literal + span.literal.text;
      }
      return { literal: text };
    }
    if (expr.kind === ts.SyntaxKind.TrueKeyword) return { literal: true };
    if (expr.kind === ts.SyntaxKind.FalseKeyword) return { literal: false };
    if (expr.kind === ts.SyntaxKind.NullKeyword) return { literal: null };
    if (ts.isPrefixUnaryExpression(expr) && ts.isNumericLiteral(expr.operand)) {
      const value = Number(expr.operand.text);
      if (expr.operator === ts.SyntaxKind.MinusToken)
        return { literal: -value };
      if (expr.operator === ts.SyntaxKind.PlusToken) return { literal: value };
    }
    return report(
      expr,
      path,
      "REFERENCE",
      "JavaScript operators, coercion and unresolved bindings cannot be used in an index declaration",
    );
  }

  const env: Environment = new Map();
  const value = ts.isMethodDeclaration(callback)
    ? { fn: callback }
    : evaluate(callback, env, location.path);
  if (typeof value !== "object" || !("fn" in value)) {
    report(
      callback,
      location.path,
      "REFERENCE",
      "The callback could not be resolved to a fixed declaration",
    );
    return [];
  }
  const result = apply(
    value.fn,
    [
      kind === "from"
        ? {
            partial: true,
            members: new Map([
              ...context.members,
              ["amount", "amount"],
              ["key", "reference"],
              ["value", "reference"],
              ["itemId", "reference"],
              ["documentId", "reference"],
            ]),
          }
        : context,
    ],
    env,
    location.path,
  );
  if (remaining < 0)
    report(
      callback,
      location.path,
      "REFERENCE",
      "The declaration exceeds the static expansion limit",
    );
  if (
    typeof kind === "object" &&
    !(
      typeof result === "object" &&
      "members" in result &&
      !result.tuple &&
      !result.partial
    )
  ) {
    if (!diagnostics.length)
      report(
        callback,
        location.path,
        "REFERENCE",
        "Return a record of named index declarations",
      );
    return [];
  }
  if (
    (kind === "indexes" || typeof kind === "object") &&
    typeof result === "object" &&
    "members" in result
  ) {
    for (const [name, plan] of result.members) {
      if (isToken(plan) && typeof kind === "object")
        kind.bindings.set(name, plan);
      if (isLiteral(plan) && plan.literal === undefined)
        report(
          callback,
          [...location.path, name],
          "REFERENCE",
          "The helper must return an index on this path",
        );
    }
    return [...result.members.keys()];
  }
  return [];
}
