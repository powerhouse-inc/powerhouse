import ts from "typescript-5.9";
import { type Allocation, baseOf, classOf } from "./construction-inputs.js";
import { type IndexSourceGraph, propertyName, unwrap } from "./source-graph.js";
import { type CallInputs, type callSites, callable } from "./call-inputs.js";
import {
  type Add,
  type FieldKey,
  type Path,
  globalName,
} from "./collection-inputs.js";

// A private name belongs to its declaring class. The trace compares keys
// by identity and serializes paths, so each slot needs one stable token.
export function fieldKeys(graph: IndexSourceGraph) {
  const slots = new Map<ts.Node, FieldKey>();
  return (name: ts.PropertyName) => {
    if (!ts.isPrivateIdentifier(name)) return propertyName(name);
    const owner = graph.symbol(name)?.valueDeclaration ?? name;
    let slot = slots.get(owner);
    if (!slot) {
      slot = { privateSlot: slots.size };
      slots.set(owner, slot);
    }
    return slot;
  };
}

export type Write = {
  site?: ts.Expression;
  target: ts.Expression;
  key?: FieldKey;
  computed?: ts.Expression;
  statement?: ts.Statement;
};
export type Rebinding = {
  source: ts.Expression;
  path: Path;
  rest?: number | "object";
};
export type Store = Write & {
  dispatch?: ts.Expression;
  deleted?: boolean;
  input?: Rebinding & {
    copy?: "properties" | "descriptors" | "descriptor" | "prototype";
  };
};
export type Assignments = ReadonlyMap<ts.Declaration, readonly ts.Expression[]>;

export type Collection =
  | Allocation
  | ts.ArrayLiteralExpression
  | ts.ObjectLiteralExpression
  | ts.ClassExpression
  | ts.ArrowFunction
  | ts.FunctionExpression
  | ts.Identifier;
export type Insertion = Store & {
  node: ts.Expression;
  onPrototype: boolean;
  /** The write is to a pair inside Object.entries(), not the outer array. */
  pair?: boolean;
  setters?: ReadonlySet<string>;
  via?: readonly CallInputs[];
  instance?: Allocation;
};
export type PropertyInputs = Pick<
  ReturnType<typeof callSites>,
  | "constructions"
  | "byFunction"
  | "invocation"
  | "constructorReceivers"
  | "lineage"
  | "lineageBySite"
  | "implicitClasses"
  | "byNode"
> & {
  precedes: (write: ts.Node, read: ts.Node) => boolean;
  fieldKey: ReturnType<typeof fieldKeys>;
  insertions: ReadonlyMap<
    Collection,
    ReadonlyMap<Insertion["node"], readonly Insertion[]>
  >;
};

export function memberStore(source: ts.Expression) {
  const assignment = source.parent;
  if (!ts.isBinaryExpression(assignment) || source !== assignment.right) return;
  const target = unwrap(assignment.left);
  if (
    ts.isPropertyAccessExpression(target) ||
    ts.isElementAccessExpression(target)
  )
    return assignment;
}

export function recordAllocation(
  graph: IndexSourceGraph,
  expr: ts.Expression,
): expr is ts.ObjectLiteralExpression | ts.CallExpression {
  if (ts.isObjectLiteralExpression(expr)) return true;
  if (!ts.isCallExpression(expr)) return false;
  const member = graph.memberAccess(graph.resolve(expr.expression));
  return (
    member?.key === "create" && globalName(graph, member.receiver) === "Object"
  );
}

// Functions and class constructors can also own properties. Unlike a
// variable initializer, references to a declaration have distinct nodes.
export function propertyStorage(graph: IndexSourceGraph, value: ts.Expression) {
  if (
    recordAllocation(graph, value) ||
    ts.isClassExpression(value) ||
    ts.isArrowFunction(value) ||
    ts.isFunctionExpression(value)
  )
    return value;
  if (ts.isIdentifier(value)) {
    const declaration = graph.symbol(value)?.valueDeclaration;
    if (
      declaration &&
      (ts.isClassDeclaration(declaration) ||
        ts.isFunctionDeclaration(declaration))
    )
      return declaration.name;
    if (
      declaration &&
      (ts.isClassExpression(declaration) ||
        ts.isFunctionExpression(declaration))
    )
      return declaration;
  }
}

// Static property lookup follows the constructor chain. Instance lookup
// follows the corresponding prototype chain. A declared member masks the
// inherited one for a fixed key, but a computed read can select either.
export function classInputs(
  graph: IndexSourceGraph,
  calls: PropertyInputs,
  storage: ts.ClassExpression | ts.Identifier,
  path: Path,
  add: Add,
  getter: (field: ts.GetAccessorDeclaration, tail: Path) => void,
  inherit: (base?: ts.Expression) => void,
) {
  const owner = classOf(graph, storage);
  if (!owner) return;
  const prototype = path[0] === "prototype";
  const key = path[prototype ? 1 : 0];
  const tail = path.slice(prototype ? 2 : 1);
  if (prototype && path.length === 1) return;
  let setter = false;
  for (const field of owner.members) {
    if (!field.name || !ts.canHaveModifiers(field)) continue;
    const isStatic =
      ts
        .getModifiers(field)
        ?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword) ??
      false;
    if (isStatic === prototype) continue;
    const name = calls.fieldKey(field.name);
    if (name !== undefined && key !== undefined && name !== key) continue;
    if (ts.isPropertyDeclaration(field)) {
      // Instance fields are allocated per receiver and traced by classField.
      // They hide the prototype but are never shared prototype storage.
      if (!isStatic) continue;
      if (field.initializer) add(field.initializer, tail);
    } else if (ts.isGetAccessorDeclaration(field)) getter(field, tail);
    else if (ts.isMethodDeclaration(field) && ts.isIdentifier(field.name))
      add(field.name, tail);
    if (key !== undefined && name === key) {
      if (!ts.isSetAccessorDeclaration(field)) return;
      // A getter paired with this setter can occur later in the class.
      setter = true;
    }
  }
  if (!setter) inherit(baseOf(owner));
}

function literalPrototype(record: ts.ObjectLiteralExpression) {
  for (const field of record.properties)
    if (
      ts.isPropertyAssignment(field) &&
      !ts.isComputedPropertyName(field.name) &&
      propertyName(field.name) === "__proto__"
    )
      return field.initializer;
}

// Collect descriptors separately from ordinary stores. Defining a
// property can replace a setter or install one, even through an alias.
export function setterInputs(
  graph: IndexSourceGraph,
  stores: ReadonlyMap<ts.Expression, Store>,
  precedes: PropertyInputs["precedes"],
) {
  const descriptors = new Map<
    ts.Expression,
    { node: ts.Expression; store: Store }[]
  >();
  for (const [node, store] of stores) {
    const copy = store.input?.copy;
    if (
      !store.deleted &&
      copy !== "descriptor" &&
      copy !== "descriptors" &&
      copy !== "prototype"
    )
      continue;
    const target = graph.resolve(store.target, "binding");
    const entries = descriptors.get(target) ?? [];
    entries.push({ node, store });
    descriptors.set(target, entries);
  }

  // A setter sees the actual receiver, even when Reflect.set starts
  // lookup on a different object. Include inherited literal accessors and
  // descriptor functions as well as TypeScript's resolved declarations.
  return function bindSetters(
    receiver: Collection,
    entry: Insertion,
    bind: (site: CallInputs, path: Path) => void,
  ) {
    const input = entry.input;
    if (
      !input ||
      entry.onPrototype ||
      input.rest !== undefined ||
      (input.copy && input.copy !== "properties")
    )
      return;
    const properties = input.copy === "properties";
    const { source: argument, path } = input;
    if (!properties && typeof entry.key !== "string" && !entry.computed) return;
    const setters = new Set<string>();
    const uncertain = new Set<string>();
    let unknownDescriptor = false;
    const called = new Set<ts.SignatureDeclaration>();
    const start = entry.dispatch
      ? graph.resolve(entry.dispatch, "binding")
      : receiver;
    const sources = new Set<ts.Expression>([start]);
    const accepts = (name: string) =>
      typeof entry.key !== "string" || entry.key === name;
    function invoke(fn: ts.SignatureDeclaration, name: string) {
      if (called.has(fn) || entry.via?.some((site) => site.fn === fn)) return;
      called.add(fn);
      bind(
        { fn, receiver, args: [argument], via: entry.via },
        properties ? [name, ...path] : path,
      );
      setters.add(name);
    }
    function descriptor(
      source: ts.Expression,
      name: string,
      definite: boolean,
    ) {
      const method = graph.option(source, "set");
      const fn =
        method &&
        (ts.isMethodDeclaration(method) ? method : callable(graph, method));
      if (fn) invoke(fn, name);
      if (!fn || !definite) uncertain.add(name);
    }
    function definitions(bag: ts.Expression, definite: boolean) {
      const literal = graph.resolve(bag);
      if (!ts.isObjectLiteralExpression(literal)) return;
      for (const item of literal.properties) {
        if (!ts.isPropertyAssignment(item)) continue;
        const name = propertyName(item.name);
        if (name !== undefined && accepts(name))
          descriptor(item.initializer, name, definite);
      }
    }
    for (const source of sources) {
      const type = graph.checker.getTypeAtLocation(source);
      const fields =
        typeof entry.key === "string"
          ? [type.getProperty(entry.key)]
          : type.getProperties();
      for (const field of fields) {
        const fn = field?.declarations?.find(ts.isSetAccessorDeclaration);
        if (field && fn?.body) invoke(fn, field.getName());
      }
      if (ts.isCallExpression(source) && recordAllocation(graph, source)) {
        const prototype = source.arguments.at(0);
        const bag = source.arguments.at(1);
        if (prototype) sources.add(graph.resolve(prototype));
        if (bag) definitions(bag, true);
      }
      if (ts.isObjectLiteralExpression(source)) {
        const prototype = literalPrototype(source);
        if (prototype) sources.add(graph.resolve(prototype));
      }
      for (const { node, store } of descriptors.get(source) ?? []) {
        if (typeof store.key === "string" && !accepts(store.key)) continue;
        const definite =
          ts.isExpressionStatement(node.parent) &&
          ts.isSourceFile(node.parent.parent) &&
          precedes(node.parent, entry.node);
        if (store.input?.copy === "descriptor" && typeof store.key === "string")
          descriptor(store.input.source, store.key, definite);
        else if (store.input?.copy === "descriptors")
          definitions(store.input.source, definite);
        else {
          if (store.input?.copy === "prototype")
            sources.add(graph.resolve(store.input.source));
          if (typeof store.key === "string") uncertain.add(store.key);
          else unknownDescriptor = true;
        }
      }
    }
    if (unknownDescriptor) return;
    for (const name of uncertain) setters.delete(name);
    return setters.size ? setters : undefined;
  };
}

// An ordinary assignment may invoke a setter without creating a property.
// Follow prototype sources only for the receiver being written. A setter
// on an unrelated object with the same property name has no effect here.
function mayInvokeSetter(
  graph: IndexSourceGraph,
  calls: PropertyInputs,
  storage: Collection,
  key: string,
) {
  const pending = new Set<Collection>([storage]);
  function follow(input?: ts.Expression) {
    if (!input) return;
    const source = graph.resolve(input);
    const value = propertyStorage(graph, source);
    if (value) pending.add(value);
  }
  for (const value of pending) {
    if (ts.isNewExpression(value) || ts.isCallExpression(value)) {
      const allocation = calls.constructions.get(value);
      if (allocation) follow(allocation.prototype);
      else if (ts.isCallExpression(value)) follow(value.arguments.at(0));
    } else {
      const owner = classOf(graph, value);
      const record = ts.isObjectLiteralExpression(value) ? value : undefined;
      if (owner) follow(baseOf(owner));
      if (record) follow(literalPrototype(record));
      for (const field of owner?.members ?? record?.properties ?? []) {
        if (!ts.isSetAccessorDeclaration(field)) continue;
        if (
          ts
            .getModifiers(field)
            ?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)
        )
          continue;
        const name = calls.fieldKey(field.name);
        if (name === undefined || name === key) return true;
      }
    }
    for (const entries of calls.insertions.get(value)?.values() ?? []) {
      for (const { input, key: name } of entries) {
        if (!input) continue;
        if (
          input.copy === "prototype" ||
          name === "__proto__" ||
          name === "prototype"
        )
          follow(input.source);
        else if (
          input.copy === "descriptor" &&
          (name === undefined || name === key)
        ) {
          if (!graph.option(input.source, "value")) return true;
        } else if (input.copy === "descriptors") {
          const descriptor = graph.select(input.source, key);
          if (descriptor && !graph.option(descriptor, "value")) return true;
        }
      }
    }
  }
  return false;
}

// Walk the callers of a read, including callbacks and helper chains.
// An alias saved in a constructor can outlive the original field.
function initializationPoint(
  calls: PropertyInputs,
  storage: Allocation,
  read: ts.Expression,
  chain: readonly ts.ClassLikeDeclaration[] | undefined,
) {
  // Only class fields and a call receiving this allocation as its own
  // receiver can observe it during initialization. A native Map has neither,
  // so looking up each key need not walk every caller of the same helper.
  if (!chain?.length && !calls.constructorReceivers.has(storage)) return;
  const pending = new Set<ts.Node>([read]);
  let point:
    | { owner: ts.SignatureDeclaration | ts.PropertyDeclaration; node: ts.Node }
    | undefined;
  let outside = false;
  for (const node of pending) {
    const owner = ts.findAncestor(
      node.parent,
      (n) => ts.isFunctionLike(n) || ts.isPropertyDeclaration(n),
    );
    if (!owner) {
      outside = true;
      continue;
    }
    if (ts.isPropertyDeclaration(owner)) {
      if (chain?.includes(owner.parent)) {
        if (point && point.node !== node) return null;
        point = { owner, node };
      }
      continue;
    }
    if (!ts.isFunctionLike(owner)) continue;
    const sites = calls.byFunction.get(owner);
    for (const site of sites ?? []) {
      const at = calls.invocation.get(site);
      if (at === storage && site.receiver === storage) {
        if (point && point.node !== node) return null;
        point = { owner, node };
        continue;
      }
      const caller = at ?? site.receiver;
      if (caller) pending.add(caller);
    }
    if (!sites && ts.isArrowFunction(owner)) pending.add(owner);
  }
  // The same method can be called both before and after an override.
  // No single assignment is enough to mask every earlier value then.
  return outside && point ? null : point;
}

function canReturn(node: ts.Node): boolean {
  return (
    ts.isReturnStatement(node) ||
    (!ts.isFunctionLike(node) &&
      !ts.isClassLike(node) &&
      !!ts.forEachChild(node, canReturn))
  );
}

// Only propagate a write through a complete choice. A conditional return
// before a later assignment can leave an inherited property in place.
function definiteWrites(
  statements: Set<ts.Statement>,
  assigned: (statement: ts.Statement) => void,
) {
  for (const statement of statements) {
    const parent = statement.parent;
    if (ts.isIfStatement(parent)) {
      if (
        parent.elseStatement &&
        statements.has(parent.thenStatement) &&
        statements.has(parent.elseStatement)
      )
        statements.add(parent);
    } else if (ts.isBlock(parent)) {
      if (parent.statements.some((s) => s.pos < statement.pos && canReturn(s)))
        continue;
      if (ts.isFunctionLike(parent.parent)) assigned(statement);
      else statements.add(parent);
    } else if (ts.isSourceFile(parent)) assigned(statement);
  }
}

function constructorChain(
  graph: IndexSourceGraph,
  calls: PropertyInputs,
  storage: Allocation,
  target: ts.Expression,
  matches: (site: CallInputs) => boolean,
) {
  if (calls.lineage.has(storage)) {
    const known = calls.lineage.get(storage);
    if (known) return known;
    if (calls.implicitClasses.has(storage)) return;
    let selected: readonly ts.ClassLikeDeclaration[] | undefined;
    for (const site of calls.byNode.get(storage) ?? []) {
      if (!matches(site)) continue;
      const chain = calls.lineageBySite.get(site);
      if (
        !chain ||
        (selected &&
          (selected.length !== chain.length ||
            selected.some((entry, index) => entry !== chain[index])))
      )
        return;
      selected = chain;
    }
    return selected;
  }
  let owner = classOf(graph, target);
  const seen = new Set<ts.ClassLikeDeclaration>();
  while (owner && !seen.has(owner)) {
    seen.add(owner);
    const base = baseOf(owner);
    owner = base ? classOf(graph, base) : undefined;
  }
  return [...seen];
}

function instanceField(
  member: ts.ClassElement,
): member is ts.PropertyDeclaration & {
  initializer: ts.Expression;
} {
  return (
    ts.isPropertyDeclaration(member) &&
    !!member.initializer &&
    !ts
      .getModifiers(member)
      ?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)
  );
}

// A property on an instance hides the prototype only if that property is
// definitely present at this read. Conditional, late and deleted stores
// still require tracing the inherited value.
export function ownField(
  graph: IndexSourceGraph,
  calls: PropertyInputs,
  storage: Collection,
  key: Path[number],
  read: ts.Expression,
  matches: (site: CallInputs) => boolean,
) {
  if (key === "__proto__" || (typeof key === "object" && "readGetter" in key))
    return;
  const allocation =
    ts.isNewExpression(storage) || ts.isCallExpression(storage)
      ? storage
      : undefined;
  const construction = allocation && calls.constructions.get(allocation);
  const chain =
    allocation && construction
      ? constructorChain(graph, calls, allocation, construction.target, matches)
      : undefined;
  const point =
    allocation && construction
      ? initializationPoint(calls, allocation, read, chain)
      : undefined;
  const fields: ts.Expression[] = [];
  const hidden = new Set<ts.Node>();
  const ignored = new Set<Insertion>();
  const stores = calls.insertions.get(storage);
  // An unknown key can select any public instance field. A delete can
  // expose the prototype, but a conditional or later one cannot erase
  // references already read from the original field.
  let uncertain =
    point === null || key === undefined || (construction && !chain);
  for (const entries of stores?.values() ?? []) {
    for (const entry of entries) {
      if (!entry.deleted || (entry.key !== undefined && entry.key !== key))
        continue;
      uncertain = true;
      let statement = ts.isDeleteExpression(entry.node.parent)
        ? entry.node.parent.parent
        : entry.node.parent;
      const branch = statement.parent;
      if (
        ts.isIfStatement(branch) &&
        ((branch.thenStatement === statement &&
          graph.resolve(branch.expression).kind ===
            ts.SyntaxKind.TrueKeyword) ||
          (branch.elseStatement === statement &&
            graph.resolve(branch.expression).kind ===
              ts.SyntaxKind.FalseKeyword))
      )
        statement = branch;
      if (
        key !== undefined &&
        entry.key === key &&
        (ts.isExpressionStatement(statement) || ts.isIfStatement(statement)) &&
        ts.isSourceFile(statement.parent) &&
        graph.resolve(entry.target, "binding") === storage &&
        calls.precedes(statement, read)
      ) {
        for (const site of (allocation
          ? calls.byNode.get(allocation)
          : undefined) ?? [])
          hidden.add(site.fn);
        return { masksPrototype: false, hidden, fields, ignored };
      }
    }
  }
  if (uncertain) {
    const candidates =
      chain ??
      ((allocation ? calls.byNode.get(allocation) : undefined) ?? []).flatMap(
        (site) => (matches(site) ? (calls.lineageBySite.get(site) ?? []) : []),
      );
    const owners = new Set(candidates);
    if (!chain && allocation)
      for (const owner of calls.implicitClasses.get(allocation) ?? [])
        owners.add(owner);
    for (const owner of owners) {
      for (const member of owner.members) {
        if (!instanceField(member)) continue;
        const name = calls.fieldKey(member.name);
        if (
          key === undefined
            ? !ts.isPrivateIdentifier(member.name)
            : name === key || name === undefined
        )
          fields.push(member.initializer);
      }
    }
    return { masksPrototype: false, fields, hidden, ignored };
  }
  const assignments = new Set<ts.Statement>();
  const initialized = new Set<ts.Node>();
  let intercepted: boolean | undefined;
  let own = ts.isObjectLiteralExpression(storage)
    ? storage.properties.some(
        (field) =>
          !ts.isSpreadAssignment(field) && propertyName(field.name) === key,
      )
    : !construction &&
      ts.isCallExpression(storage) &&
      typeof key === "string" &&
      !!graph.option(storage.arguments.at(1), key);
  for (const entries of stores?.values() ?? []) {
    for (const entry of entries) {
      if (entry.key !== undefined && entry.key !== key) continue;
      const copy = entry.input?.copy;
      if (!entry.input || copy === "prototype") continue;
      const merge = copy === "properties" || copy === "descriptors";
      if (
        merge
          ? typeof key !== "string" || !graph.option(entry.input.source, key)
          : entry.key !== key
      )
        continue;
      if (
        typeof key === "string" &&
        copy !== "descriptor" &&
        copy !== "descriptors"
      ) {
        intercepted ??= mayInvokeSetter(graph, calls, storage, key);
        if (intercepted) continue;
      }
      const write = merge ? entry.node.parent : entry.node;
      if (
        !ts.isCallExpression(write) &&
        !(
          ts.isBinaryExpression(write) &&
          write.operatorToken.kind === ts.SyntaxKind.EqualsToken
        )
      )
        continue;
      const statement = write.parent;
      if (entry.target.kind === ts.SyntaxKind.ThisKeyword) {
        if (!ts.isExpressionStatement(statement)) continue;
        const ctor = ts.findAncestor(statement, ts.isFunctionLike);
        if (
          !ctor ||
          (!ts.isConstructorDeclaration(ctor) &&
            !ts.isFunctionDeclaration(ctor) &&
            !ts.isFunctionExpression(ctor))
        )
          continue;
        const site = entry.via?.[0];
        if (site?.fn !== ctor || site.receiver !== storage || !matches(site))
          continue;
        if (point?.owner === ctor && statement.end > point.node.pos) {
          ignored.add(entry);
          continue;
        }
        assignments.add(statement);
      } else if (
        graph.resolve(entry.target, "binding") === storage &&
        !ts.findAncestor(statement, ts.isFunctionLike)
      ) {
        if (ts.isExpressionStatement(statement)) assignments.add(statement);
        else if (
          ts.isVariableDeclaration(statement) &&
          ts.isVariableStatement(statement.parent.parent)
        )
          assignments.add(statement.parent.parent);
      }
    }
  }
  definiteWrites(assignments, (top) => {
    if (ts.isSourceFile(top.parent)) {
      if (calls.precedes(top, read)) own = true;
    } else initialized.add(top.parent.parent);
  });
  if (chain) {
    if (!chain.length && initialized.size) own = true;
    // During base initialization a derived constructor and its fields
    // have not run. A field initializer sees only preceding fields on
    // the same class. Constructor bodies run after their initializers.
    const start = point ? chain.findIndex((c) => c === point.owner.parent) : -1;
    for (const [index, owner] of chain.entries()) {
      const ctor = owner.members.find(
        (member) => ts.isConstructorDeclaration(member) && !!member.body,
      );
      const limit =
        point &&
        point.owner.parent === owner &&
        ts.isPropertyDeclaration(point.owner)
          ? point.owner
          : undefined;
      if (ctor && (own || limit || index < start)) hidden.add(ctor);
      if (own || index < start) continue;
      if (
        !limit &&
        ctor &&
        (initialized.has(ctor) ||
          (ts.isConstructorDeclaration(ctor) &&
            ctor.parameters.some(
              (p) =>
                ts.isParameterPropertyDeclaration(p, ctor) &&
                propertyName(p.name) === key,
            )))
      )
        own = true;
      else {
        for (const member of owner.members) {
          if (!instanceField(member) || (limit && member.pos >= limit.pos))
            continue;
          const name = calls.fieldKey(member.name);
          if (name !== undefined && name !== key) continue;
          fields.push(member.initializer);
          if (name === key) own = true;
        }
      }
    }
  }
  return { masksPrototype: own, hidden, fields, ignored };
}

export function literalInput(
  graph: IndexSourceGraph,
  value: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression,
  path: Path,
  assignments: Assignments,
  inserted: ReadonlySet<ts.Node> | undefined,
  add: Add,
  own: boolean,
  getter: (member: ts.GetAccessorDeclaration, tail: Path) => void,
) {
  if (!path.length) return;
  const [key, ...tail] = path;
  if (typeof key === "object") return;
  // Collect values inserted after the literal was initialized as well.
  if (
    ts.isVariableDeclaration(value.parent) ||
    ts.isPropertyDeclaration(value.parent)
  ) {
    // A nested member store belongs to its exact receiver. The broad
    // assignment list also includes stores made through its ancestors.
    for (const item of assignments.get(value.parent) ?? [])
      if (!memberStore(item) && !inserted?.has(item.parent)) add(item, tail);
  }
  if (ts.isArrayLiteralExpression(value)) {
    if (key !== undefined && !value.elements.some(ts.isSpreadElement))
      add(graph.select(value, key), tail);
    else
      for (const item of value.elements)
        if (ts.isSpreadElement(item))
          add(item.expression, [undefined, ...tail]);
        else add(item, tail);
  } else if (key !== undefined) {
    // Looking up only a literal field misses properties added to a spread
    // source later. A subsequent explicit field masks all earlier spreads.
    if (!own) add(literalPrototype(value));
    for (let i = value.properties.length - 1; i >= 0; i--) {
      const field = value.properties[i];
      if (ts.isSpreadAssignment(field)) add(field.expression);
      else if (propertyName(field.name) === key) {
        if (ts.isSetAccessorDeclaration(field)) continue;
        if (ts.isGetAccessorDeclaration(field)) getter(field, tail);
        break;
      }
    }
    const member = graph.option(value, key, (name) => {
      // A later computed field may replace the last known value of this key.
      if (
        ts.isComputedPropertyName(name) &&
        ts.isPropertyAssignment(name.parent)
      )
        add(name.parent.initializer, tail);
    });
    if (member && ts.isMethodDeclaration(member)) {
      if (ts.isIdentifier(member.name)) add(member.name, tail);
    } else add(member, tail);
  } else
    for (const member of value.properties) {
      if (ts.isSpreadAssignment(member)) add(member.expression);
      else if (ts.isGetAccessorDeclaration(member)) getter(member, tail);
      else if (ts.isPropertyAssignment(member)) add(member.initializer, tail);
      else if (ts.isShorthandPropertyAssignment(member)) add(member.name, tail);
    }
}
