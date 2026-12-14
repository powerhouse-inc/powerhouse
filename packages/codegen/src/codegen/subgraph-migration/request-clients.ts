/**
 * Moves the converted class off the deprecated `reactorClient` facade: a
 * resolver reads through `ctx.clients.read` and, in a Mutation field, writes
 * through `ctx.clients.write`; code outside the resolvers reads through
 * `readClient`. A use with no faithful rewrite stays and is named in a note.
 */
import { REACTOR_API_PACKAGE } from "@powerhousedao/shared/clis";
import {
  type CallExpression,
  type ClassDeclaration,
  Node,
  type ParameterDeclaration,
  type PropertyAccessExpression,
  type SourceFile,
  SyntaxKind,
  type VariableDeclaration,
  VariableDeclarationKind,
} from "ts-morph";
import { callFrameOwner, freeName } from "../migration-ast.js";
import {
  type ClientMethod,
  clientMethod,
  DRIVE_READ_METHODS,
} from "./client-methods.js";
import { unwrap } from "./context.js";
import type { ResolverCall } from "./resolver-members.js";
import { type ImportedName, localBindings } from "./source-imports.js";

type Edit = {
  readonly start: number;
  readonly end: number;
  readonly text: string;
};

type ClassMember = Node & { getParent(): Node | undefined };

type FunctionNode = Node & {
  getParameters(): ParameterDeclaration[];
};

/** A class member getSchema calls as a resolver, and nothing else reads. */
type ResolverMember = {
  readonly name: string;
  readonly fn: FunctionNode;
  readonly coordinates: readonly string[];
  /** The index of the context parameter: 1 for resolveType, 2 for a field. */
  readonly position: number;
  /** Whether every coordinate only resolves while a mutation runs. */
  readonly writes: boolean;
};

/** How a resolver member reaches the request's clients, once settled. */
type ClientsAccess = {
  /** `ctx.clients`, or the name a destructured context binds them to. */
  readonly clients: string;
  readonly edits: readonly Edit[];
  /** The resolver's arity after a parameter was added. */
  readonly arity?: number;
  readonly importsContext: boolean;
};

export type ClientRewrite = {
  readonly calls: ReadonlyMap<string, ResolverCall>;
  /** What index.ts imports from reactor-api for the context parameters. */
  readonly imports: readonly ImportedName[];
  readonly notes: readonly string[];
};

/**
 * Rewrites the facade reads of `className` in `index`, which must already
 * hold the inlined resolvers, and returns `calls` with the arity of each
 * resolver given a context parameter. Resolvers of `writable` types, which
 * only resolve while a mutation runs, may write.
 */
export function rewriteClientCalls(
  index: SourceFile,
  className: string,
  calls: ReadonlyMap<string, ResolverCall>,
  writable: ReadonlySet<string>,
): ClientRewrite {
  const cls = index.getClassOrThrow(className);
  const instance = instanceTest(cls);
  if (
    cls
      .getMembers()
      .some(
        (member) =>
          Node.hasName(member) && member.getName() === "reactorClient",
      )
  ) {
    return {
      calls,
      imports: [],
      notes: [
        `${className} declares its own reactorClient, so its uses were left as they are. Read through ctx.clients.read in resolvers and this.readClient elsewhere, and write through ctx.clients.write in Mutation fields.`,
      ],
    };
  }
  const fields = clientFields(cls, instance);
  const isClient = (node: Node): node is PropertyAccessExpression =>
    Node.isPropertyAccessExpression(node) &&
    !node.hasQuestionDotToken() &&
    instance(node.getExpression()) &&
    (node.getName() === "reactorClient" || fields.has(node.getName()));
  const resolvers = resolverMembers(cls, calls, writable);
  const contextName = contextTypeName(index);
  const access = new Map<ResolverMember, ClientsAccess | null>();
  const accessOf = (member: ResolverMember): ClientsAccess | null => {
    if (!access.has(member)) {
      access.set(member, clientsAccess(member, calls, contextName));
    }
    return access.get(member) ?? null;
  };

  const used = new Set<ResolverMember>();
  const edits: Edit[] = [];
  const kept: string[] = [];
  const keptFields = new Set<string>();
  const keep = (site: PropertyAccessExpression, where: string, why: string) => {
    if (!kept.includes(`${where} ${why}`)) kept.push(`${where} ${why}`);
    markKept(site, fields, keptFields);
  };
  const sites = cls
    .getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
    .filter(isClient)
    .filter((site) => !isFieldInitializer(site, fields));
  /** Where a node sits: its member, and the resolver whose function holds it. */
  const placeOf = (node: Node) => {
    const member = memberOf(node, cls);
    const resolver = resolvers.find(
      (candidate) =>
        candidate.fn === member ||
        candidate.fn.getAncestors().includes(member!),
    );
    const enclosing =
      resolver !== undefined && node.getAncestors().includes(resolver.fn)
        ? resolver
        : undefined;
    return {
      member,
      resolver,
      enclosing,
      clients:
        enclosing !== undefined && accessOf(enclosing) !== null
          ? enclosing
          : undefined,
    };
  };
  /** The read half at `place`: the request's in a resolver, else the instance's. */
  const readsAt = (place: ReturnType<typeof placeOf>, instanceText: string) => {
    if (place.clients === undefined) return `${instanceText}.readClient`;
    used.add(place.clients);
    return `${accessOf(place.clients)!.clients}.read`;
  };
  for (const site of sites) {
    const statement = site.getParent();
    if (
      Node.isVoidExpression(statement) &&
      Node.isExpressionStatement(statement.getParent())
    ) {
      const node = statement.getParentOrThrow();
      edits.push({ start: node.getFullStart(), end: node.getEnd(), text: "" });
      continue;
    }
    const place = placeOf(site);
    const { member, resolver, enclosing } = place;
    const where = resolver?.coordinates.join(", ") ?? memberLabel(member);
    const clients = () => {
      used.add(place.clients!);
      return accessOf(place.clients!)!.clients;
    };
    // A client the code reached through `as any` stays `any`, so its uses type-check as before.
    const typed = (text: string) =>
      anyTyped(site, fields) ? `(${text} as any)` : text;
    const reads = () => {
      const text = readsAt(place, site.getExpression().getText());
      // `(x as any).readClient` keeps the receiver's cast already.
      return place.clients === undefined && castsToAny(site.getExpression())
        ? text
        : typed(text);
    };
    const path = site.getParent();
    if (Node.isVariableDeclaration(path) && path.getInitializer() === site) {
      const uses = readAlias(path.getNameNode(), path);
      if (uses !== undefined) {
        edits.push(
          { start: site.getStart(), end: site.getEnd(), text: reads() },
          ...uses,
        );
        continue;
      }
    }
    if (!Node.isPropertyAccessExpression(path) || path.hasQuestionDotToken()) {
      keep(
        site,
        where,
        "uses reactorClient as a value (passed, stored or compared), which has no faithful rewrite.",
      );
      continue;
    }
    const name = path.getName();
    if (isRead(site)) {
      edits.push(readEdit(site, reads()));
      continue;
    }
    if (name === "write") {
      if (place.clients?.writes === true) {
        edits.push({
          start: site.getStart(),
          end: path.getEnd(),
          text: typed(`${clients()}.write`),
        });
      } else keep(site, where, unwritable("reactorClient.write", enclosing));
      continue;
    }
    if (name === "drives") {
      keep(
        site,
        where,
        "calls reactorClient.drives, whose writes the facade completes in ways the write half does not.",
      );
      continue;
    }
    const call = path.getParent();
    const method = clientMethod(name);
    if (
      method === undefined ||
      !Node.isCallExpression(call) ||
      call.getExpression() !== path ||
      call.hasQuestionDotToken()
    ) {
      keep(
        site,
        where,
        method === undefined
          ? `calls reactorClient.${name}, which has no exact counterpart on the write half.`
          : `reads reactorClient.${name} without calling it, which has no faithful rewrite.`,
      );
      continue;
    }
    if (place.clients?.writes !== true) {
      keep(site, where, unwritable(`reactorClient.${name}`, enclosing));
      continue;
    }
    const passed = trailingArguments(call, name, method);
    if (passed !== undefined) {
      keep(site, where, passed);
      continue;
    }
    if (method.result === "readables" && localBindings(index).has("Promise")) {
      keep(
        site,
        where,
        `calls reactorClient.${name}, and index.ts declares its own Promise.`,
      );
      continue;
    }
    edits.push(
      ...writeCall(
        call,
        site,
        typed(`${clients()}.write`),
        name,
        method,
        anyTyped(site, fields),
      ),
    );
  }

  // `const { reactorClient } = this` whose every use reads takes the read half.
  for (const declaration of cls.getDescendantsOfKind(
    SyntaxKind.VariableDeclaration,
  )) {
    const pattern = declaration.getNameNode();
    const value = declaration.getInitializer();
    if (
      !Node.isObjectBindingPattern(pattern) ||
      value === undefined ||
      !instance(value)
    ) {
      continue;
    }
    const elements = pattern.getElements();
    if (elements.length !== 1) continue;
    const [element] = elements;
    if (
      element.getDotDotDotToken() !== undefined ||
      element.getInitializer() !== undefined ||
      (element.getPropertyNameNode()?.getText() ?? element.getName()) !==
        "reactorClient"
    ) {
      continue;
    }
    const uses = readAlias(element.getNameNode(), declaration);
    if (uses === undefined) continue;
    const reads = readsAt(placeOf(declaration), value.getText());
    edits.push(
      {
        start: pattern.getStart(),
        end: value.getEnd(),
        text: `${element.getName()} = ${castsToAny(value) ? `(${reads} as any)` : reads}`,
      },
      ...uses,
    );
  }

  // Code outside the class that is handed the subgraph reads its readClient.
  const handed = subgraphTyped(index, className);
  for (const site of index.getDescendantsOfKind(
    SyntaxKind.PropertyAccessExpression,
  )) {
    if (
      site.getName() === "reactorClient" &&
      !site.hasQuestionDotToken() &&
      !site.getAncestors().includes(cls) &&
      handed(site.getExpression()) &&
      isRead(site)
    ) {
      edits.push(
        readEdit(site, `${site.getExpression().getText()}.readClient`),
      );
    }
  }

  const removedFields = [...fields.keys()].filter(
    (name) => !keptFields.has(name),
  );
  for (const name of removedFields) {
    const field = fields.get(name)!;
    edits.push({ start: field.getFullStart(), end: field.getEnd(), text: "" });
  }
  const updated = new Map(calls);
  let importsContext = false;
  for (const [member, settled] of access) {
    if (settled === null || !used.has(member)) continue;
    edits.push(...settled.edits);
    importsContext ||= settled.importsContext;
    if (settled.arity === undefined) continue;
    for (const coordinate of member.coordinates) {
      updated.set(coordinate, {
        ...calls.get(coordinate)!,
        arity: settled.arity,
      });
    }
  }
  const constructorEdit = emptiedConstructor(cls, edits);
  if (constructorEdit !== undefined) edits.push(constructorEdit);
  if (edits.length > 0) applyEdits(index, edits);
  return {
    calls: updated,
    imports: importsContext
      ? [
          {
            name: "Context",
            ...(contextName !== "Context" && { alias: contextName }),
            isTypeOnly: true,
          },
        ]
      : [],
    notes:
      kept.length === 0
        ? []
        : [
            `${className} still uses the deprecated reactorClient, which 6.5 removes at the earliest. Rewrite these uses by hand:\n${kept.map((line) => `  - ${line}`).join("\n")}`,
          ],
  };
}

/** Whether `site`, a read of the facade, goes on to read: `.read`, a drive read, or a read method, called. */
function isRead(site: Node): boolean {
  const path = site.getParent();
  if (!Node.isPropertyAccessExpression(path) || path.hasQuestionDotToken())
    return false;
  if (path.getName() === "read") return true;
  const called = (member: Node | undefined): boolean => {
    const call = member?.getParent();
    return (
      Node.isCallExpression(call) &&
      call.getExpression() === member &&
      !call.hasQuestionDotToken()
    );
  };
  if (path.getName() === "drives") {
    const method = path.getParent();
    return (
      Node.isPropertyAccessExpression(method) &&
      !method.hasQuestionDotToken() &&
      DRIVE_READ_METHODS.has(method.getName()) &&
      called(method)
    );
  }
  return clientMethod(path.getName())?.half === "read" && called(path);
}

/** The edit that points a read `isRead` accepts at `reads`, the read half. */
function readEdit(site: Node, reads: string): Edit {
  const path = site.getParent() as PropertyAccessExpression;
  return path.getName() === "read"
    ? { start: site.getStart(), end: path.getEnd(), text: reads }
    : { start: site.getStart(), end: site.getEnd(), text: reads };
}

/**
 * The edits that let `name`, a const alias of the facade, hold the read half
 * instead, when every use of it reads; undefined when one does anything else.
 */
function readAlias(
  name: Node,
  declaration: VariableDeclaration,
): Edit[] | undefined {
  const statement = declaration.getVariableStatement();
  const symbol = name.getSymbol()?.compilerSymbol;
  // An annotation such as `IReactorClient` would not accept the read half.
  if (
    declaration.getTypeNode() !== undefined ||
    !Node.isIdentifier(name) ||
    symbol === undefined ||
    statement?.getDeclarationKind() !== VariableDeclarationKind.Const
  ) {
    return undefined;
  }
  const edits: Edit[] = [];
  for (const use of statement
    .getParentOrThrow()
    .getDescendantsOfKind(SyntaxKind.Identifier)) {
    if (use === name || use.getText() !== name.getText()) continue;
    const parent = use.getParent();
    if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === use)
      continue;
    if (use.getSymbol()?.compilerSymbol !== symbol || !isRead(use)) {
      return undefined;
    }
    const path = parent as PropertyAccessExpression;
    if (path.getName() === "read") edits.push(readEdit(use, use.getText()));
  }
  return edits;
}

/**
 * Whether a node names the subgraph by declaration: a parameter, or a const,
 * typed as the class or as reactor-api's BaseSubgraph or Subgraph.
 */
function subgraphTyped(
  index: SourceFile,
  className: string,
): (node: Node) => boolean {
  const bound = localBindings(index);
  const names = new Set([className]);
  for (const [name, binding] of bound) {
    if (
      binding === `${REACTOR_API_PACKAGE}#BaseSubgraph` ||
      binding === `${REACTOR_API_PACKAGE}#Subgraph`
    ) {
      names.add(name);
    }
  }
  return (node) => {
    const value = unwrap(node);
    if (!Node.isIdentifier(value)) return false;
    const declarations = value.getSymbol()?.getDeclarations() ?? [];
    if (declarations.length !== 1) return false;
    const [declaration] = declarations;
    const typed =
      Node.isParameterDeclaration(declaration) ||
      (Node.isVariableDeclaration(declaration) &&
        declaration.getVariableStatement()?.getDeclarationKind() ===
          VariableDeclarationKind.Const);
    if (!typed) return false;
    const type = declaration.getTypeNode();
    return (
      Node.isTypeReference(type) &&
      Node.isIdentifier(type.getTypeName()) &&
      names.has(type.getTypeName().getText())
    );
  };
}

/** Why a write in `resolver`, or outside any resolver, stays on the facade. */
function unwritable(what: string, resolver: ResolverMember | undefined) {
  if (resolver === undefined) {
    return `calls ${what}, a write, outside a resolver; ctx.clients.write is only available while a mutation runs. Move the write into a Mutation field, or pass this code ctx.clients.write from one.`;
  }
  return resolver.writes
    ? `calls ${what}, a write, in a Mutation field whose context parameter the conversion cannot use: it is shadowed, or gathered into a rest parameter or element. Write through that field's ctx.clients.write by hand.`
    : `calls ${what}, a write, in a field a query or subscription can resolve; ctx.clients.write is only available while a mutation runs. Move the write into a Mutation field.`;
}

/**
 * The hand step for a write call that passes more than the write half takes,
 * or undefined when it does not. The facade passes its signal to the write
 * and to the read-back, and execute's subject to the read-back only.
 */
function trailingArguments(
  call: CallExpression,
  name: string,
  method: ClientMethod,
): string | undefined {
  if (method.signalAt === undefined) return undefined;
  const args = call.getArguments();
  if (args.some(Node.isSpreadElement)) {
    return `spreads its arguments into reactorClient.${name}. Call ctx.clients.write.${name} with the arguments up to the signal, then read back with handle.document(undefined, signal).`;
  }
  if (args.length <= method.signalAt) return undefined;
  if (args.length > method.signalAt + 1) {
    return `passes a subject to reactorClient.${name}. Call ctx.clients.write.${name} with the arguments up to the signal, then read back with handle.document({ subject }, signal).`;
  }
  return `passes a signal to reactorClient.${name}. Call ctx.clients.write.${name} with it, then read back with handle.document(undefined, signal).`;
}

/** Whether a node evaluates to the subgraph instance: `this` in an instance member, or a const bound to it. */
export function instanceTest(cls: ClassDeclaration): (node: Node) => boolean {
  const isInstanceThis = (node: Node) => {
    if (node.getKind() !== SyntaxKind.ThisKeyword) return false;
    const owner = callFrameOwner(node);
    return (
      owner !== undefined &&
      owner.getParent() === cls &&
      !(Node.isStaticable(owner) && owner.isStatic())
    );
  };
  return (node) => {
    const value = unwrap(node);
    if (isInstanceThis(value)) return true;
    if (!Node.isIdentifier(value)) return false;
    const declarations = value.getSymbol()?.getDeclarations() ?? [];
    return (
      declarations.length === 1 &&
      Node.isVariableDeclaration(declarations[0]) &&
      declarations[0].getVariableStatement()?.getDeclarationKind() ===
        VariableDeclarationKind.Const &&
      declarations[0].getInitializer() !== undefined &&
      isInstanceThis(unwrap(declarations[0].getInitializerOrThrow()))
    );
  };
}

/** The readonly private fields that hold the facade, by name, including aliases of one another. */
function clientFields(
  cls: ClassDeclaration,
  instance: (node: Node) => boolean,
): Map<string, Node> {
  const fields = new Map<string, Node>();
  for (let grown = true; grown;) {
    grown = false;
    for (const property of cls.getProperties()) {
      const name = property.getName();
      if (
        fields.has(name) ||
        !name.startsWith("#") ||
        !property.isReadonly() ||
        property.isStatic()
      ) {
        continue;
      }
      const value = property.getInitializer();
      const read = value === undefined ? undefined : unwrap(value);
      if (
        read !== undefined &&
        Node.isPropertyAccessExpression(read) &&
        !read.hasQuestionDotToken() &&
        instance(read.getExpression()) &&
        (read.getName() === "reactorClient" || fields.has(read.getName()))
      ) {
        fields.set(name, property);
        grown = true;
      }
    }
  }
  return fields;
}

/** Whether `node` is cast to `any`, through any parentheses and casts around it. */
function castsToAny(node: Node): boolean {
  for (let current = node; ;) {
    if (
      Node.isAsExpression(current) &&
      current.getTypeNode()?.getKind() === SyntaxKind.AnyKeyword
    ) {
      return true;
    }
    if (
      !Node.isParenthesizedExpression(current) &&
      !Node.isAsExpression(current) &&
      !Node.isSatisfiesExpression(current)
    ) {
      return false;
    }
    current = current.getExpression();
  }
}

/** Whether a read of the facade, or of a field that holds it, is typed `any`. */
function anyTyped(
  site: PropertyAccessExpression,
  fields: ReadonlyMap<string, Node>,
): boolean {
  if (castsToAny(site.getExpression())) return true;
  const field = fields.get(site.getName());
  if (field === undefined || !Node.isPropertyDeclaration(field)) return false;
  if (field.getTypeNode()?.getKind() === SyntaxKind.AnyKeyword) return true;
  const value = field.getInitializer();
  if (value === undefined) return false;
  if (castsToAny(value)) return true;
  const read = unwrap(value);
  return Node.isPropertyAccessExpression(read) && anyTyped(read, fields);
}

const isFieldInitializer = (site: Node, fields: ReadonlyMap<string, Node>) =>
  [...fields.values()].some(
    (field) =>
      Node.isPropertyDeclaration(field) &&
      field.getInitializer() !== undefined &&
      unwrap(field.getInitializerOrThrow()) === site,
  );

/** Marks the field a kept use reads, and the fields that field aliases. */
function markKept(
  site: PropertyAccessExpression,
  fields: ReadonlyMap<string, Node>,
  kept: Set<string>,
) {
  for (let name: string | undefined = site.getName(); name !== undefined;) {
    const field = fields.get(name);
    if (field === undefined || kept.has(name)) return;
    kept.add(name);
    const value = Node.isPropertyDeclaration(field)
      ? field.getInitializer()
      : undefined;
    const read = value === undefined ? undefined : unwrap(value);
    name =
      read !== undefined && Node.isPropertyAccessExpression(read)
        ? read.getName()
        : undefined;
  }
}

/** The member of `cls` a node is in. */
function memberOf(node: Node, cls: ClassDeclaration): ClassMember | undefined {
  return node.getFirstAncestor((ancestor) => ancestor.getParent() === cls) as
    | ClassMember
    | undefined;
}

function memberLabel(member: ClassMember | undefined): string {
  if (member === undefined) return "The class";
  if (Node.isConstructorDeclaration(member)) return "The constructor";
  return Node.hasName(member) ? member.getName() : "A class member";
}

/** The function a member holds: a method, an arrow or function field, or a name-keeping wrapper around one. */
function memberFunction(member: Node): FunctionNode | undefined {
  if (Node.isMethodDeclaration(member)) return member;
  if (!Node.isPropertyDeclaration(member)) return undefined;
  const value = member.getInitializer();
  let node = value === undefined ? undefined : unwrap(value);
  // ({ ["name"]: fn } satisfies ...)["name"] keeps the function's name.
  if (node !== undefined && Node.isElementAccessExpression(node)) {
    const holder = unwrap(node.getExpression());
    if (Node.isObjectLiteralExpression(holder)) {
      const [property] = holder.getProperties();
      node =
        holder.getProperties().length === 1 &&
        Node.isPropertyAssignment(property)
          ? unwrap(property.getInitializerOrThrow())
          : undefined;
    }
  }
  return node !== undefined &&
    (Node.isArrowFunction(node) || Node.isFunctionExpression(node))
    ? node
    : undefined;
}

/** The members getSchema calls as resolvers and nothing else reads. */
function resolverMembers(
  cls: ClassDeclaration,
  calls: ReadonlyMap<string, ResolverCall>,
  writable: ReadonlySet<string>,
): ResolverMember[] {
  const byName = new Map<string, string[]>();
  for (const [coordinate, call] of calls) {
    const name = /^subgraph\.(#[\w$]+)$/.exec(call.callee)?.[1];
    if (name === undefined) continue;
    byName.set(name, [...(byName.get(name) ?? []), coordinate]);
  }
  const members: ResolverMember[] = [];
  for (const [name, coordinates] of byName) {
    const member = cls
      .getMembers()
      .find(
        (candidate) => Node.hasName(candidate) && candidate.getName() === name,
      );
    const fn = member === undefined ? undefined : memberFunction(member);
    if (member === undefined || fn === undefined) continue;
    const readElsewhere = cls
      .getDescendantsOfKind(SyntaxKind.PrivateIdentifier)
      .some(
        (identifier) =>
          identifier.getText() === name &&
          identifier !== (member as { getNameNode(): Node }).getNameNode(),
      );
    if (readElsewhere) continue;
    const positions = new Set(
      coordinates.map((coordinate) =>
        coordinate.endsWith(".__resolveType") ? 1 : 2,
      ),
    );
    if (positions.size !== 1) continue;
    members.push({
      name,
      fn,
      coordinates,
      position: [...positions][0],
      writes: coordinates.every((coordinate) =>
        writable.has(coordinate.slice(0, coordinate.indexOf("."))),
      ),
    });
  }
  return members;
}

/** The local name of reactor-api's Context in index.ts, taken or free. */
function contextTypeName(index: SourceFile): string {
  const bound = localBindings(index);
  for (const [name, binding] of bound) {
    if (binding === `${REACTOR_API_PACKAGE}#Context`) return name;
  }
  return freeName(bound, "Context");
}

/** Names declared inside `fn`, other than by `except`. */
function declaredInside(fn: Node, except?: Node): Set<string> {
  const names = new Set<string>();
  for (const node of fn.getDescendants()) {
    if (node === except) continue;
    if (
      Node.isVariableDeclaration(node) ||
      Node.isParameterDeclaration(node) ||
      Node.isBindingElement(node) ||
      Node.isFunctionDeclaration(node) ||
      Node.isClassDeclaration(node)
    ) {
      const nameNode = node.getNameNode();
      if (nameNode !== undefined && Node.isIdentifier(nameNode)) {
        names.add(nameNode.getText());
      }
    }
  }
  return names;
}

/**
 * How a resolver member reaches the request's clients: through its own
 * context parameter, a `clients` binding added to its destructured context,
 * or a `ctx` parameter added after placeholders. Null when none is safe.
 */
function clientsAccess(
  member: ResolverMember,
  calls: ReadonlyMap<string, ResolverCall>,
  contextName: string,
): ClientsAccess | null {
  const { fn, position } = member;
  const parameters = fn.getParameters();
  const restAt = parameters.findIndex((parameter) =>
    parameter.isRestParameter(),
  );
  if (restAt !== -1 && restAt <= position) return null;
  const typed = (parameter: ParameterDeclaration): Edit[] => {
    const type = parameter.getTypeNode();
    if (type === undefined || type.getKind() === SyntaxKind.AnyKeyword)
      return [];
    if (Node.isTypeReference(type) && type.getText() === contextName) return [];
    return [
      {
        start: type.getStart(),
        end: type.getEnd(),
        text: `(${type.getText()}) & Pick<${contextName}, "clients">`,
      },
    ];
  };
  const existing = parameters.at(position);
  if (existing !== undefined) {
    const nameNode = existing.getNameNode();
    if (Node.isIdentifier(nameNode)) {
      const name = nameNode.getText();
      if (declaredInside(fn, existing).has(name)) return null;
      const edits = typed(existing);
      return {
        clients: `${name}.clients`,
        edits,
        importsContext: edits.length > 0,
      };
    }
    if (!Node.isObjectBindingPattern(nameNode)) return null;
    const elements = nameNode.getElements();
    if (elements.some((element) => element.getDotDotDotToken() !== undefined)) {
      return null;
    }
    const own = elements.find(
      (element) =>
        (element.getPropertyNameNode()?.getText() ?? element.getName()) ===
          "clients" && Node.isIdentifier(element.getNameNode()),
    );
    if (own !== undefined) {
      const name = own.getName();
      const shadowed = declaredInside(fn, own).has(name);
      return shadowed
        ? null
        : { clients: name, edits: [], importsContext: false };
    }
    const taken = new Set([
      ...declaredInside(fn),
      ...fn
        .getDescendantsOfKind(SyntaxKind.Identifier)
        .map((node) => node.getText()),
    ]);
    const local = freeName(taken, "clients");
    const last = elements.at(-1);
    const binding = local === "clients" ? "clients" : `clients: ${local}`;
    const insert =
      last === undefined
        ? {
            start: nameNode.getStart() + 1,
            end: nameNode.getStart() + 1,
            text: ` ${binding} `,
          }
        : { start: last.getEnd(), end: last.getEnd(), text: `, ${binding}` };
    const edits = [insert, ...typed(existing)];
    return { clients: local, edits, importsContext: edits.length > 1 };
  }
  const arity = member.coordinates
    .map((coordinate) => calls.get(coordinate)?.arity)
    .reduce<number | undefined>(
      (widest, value) =>
        widest === undefined || value === undefined
          ? undefined
          : Math.max(widest, value),
      0,
    );
  const taken = new Set(
    fn
      .getDescendantsOfKind(SyntaxKind.Identifier)
      .map((node) => node.getText()),
  );
  const placeholders = (position === 1 ? ["_value"] : ["_parent", "_args"])
    .slice(parameters.length)
    .map((wanted) => {
      const name = freeName(taken, wanted);
      taken.add(name);
      return `${name}: unknown`;
    });
  const ctx = freeName(taken, "ctx");
  const added = [...placeholders, `${ctx}: ${contextName}`].join(", ");
  const last = parameters.at(-1);
  let edits: Edit[];
  if (last !== undefined) {
    const parenthesized =
      fn.getFirstChildByKind(SyntaxKind.OpenParenToken) !== undefined;
    edits = parenthesized
      ? [{ start: last.getEnd(), end: last.getEnd(), text: `, ${added}` }]
      : [
          {
            start: last.getStart(),
            end: last.getEnd(),
            text: `(${last.getText()}, ${added})`,
          },
        ];
  } else {
    const open = fn.getFirstChildByKindOrThrow(SyntaxKind.OpenParenToken);
    edits = [{ start: open.getEnd(), end: open.getEnd(), text: added }];
  }
  return {
    clients: `${ctx}.clients`,
    edits,
    ...(arity !== undefined && { arity: position + 1 }),
    importsContext: true,
  };
}

/**
 * The edits that turn a facade write into the write half and rebuild the
 * facade's result, as `reactor-client.ts` does: the handle's document, its
 * readable stage, or the batch's jobs. On an `any` client the callbacks
 * annotate their parameters, which nothing else types.
 */
function writeCall(
  call: CallExpression,
  site: Node,
  write: string,
  name: string,
  method: ClientMethod,
  untyped: boolean,
): Edit[] {
  const any = untyped ? ": any" : "";
  const open = call.getFirstChildByKindOrThrow(SyntaxKind.OpenParenToken);
  const typeArguments = call.getTypeArguments().map((node) => node.getText());
  const typed =
    typeArguments.length === 0 ? "" : `<${typeArguments.join(", ")}>`;
  const callee = (prefix: string): Edit => ({
    start: site.getStart(),
    end: open.getStart(),
    text: `${prefix}${write}.${name}`,
  });
  const after = (text: string): Edit => ({
    start: call.getEnd(),
    end: call.getEnd(),
    text,
  });
  switch (method.result) {
    case "same":
      return [callee("")];
    case "document":
      return Node.isAwaitExpression(call.getParent())
        ? [callee("(await "), after(`).document${typed}()`)]
        : [
            callee(""),
            after(`.then((handle${any}) => handle.document${typed}())`),
          ];
    case "readable":
      return [
        callee(""),
        after(`.then(async (handle${any}) => { await handle.readable; })`),
      ];
    case "readables":
      return [
        callee(""),
        after(
          `.then(async (handles${any}) => { await Promise.all(handles.map((handle${any}) => handle.readable)); })`,
        ),
      ];
    case "batch":
      return [
        callee(""),
        after(
          `.then(async (batch${any}) => { await batch.readable; return { jobs: batch.jobs }; })`,
        ),
      ];
  }
}

/** Removes the forwarding constructor the conversion added once its preserved reads are gone. */
function emptiedConstructor(
  cls: ClassDeclaration,
  edits: readonly Edit[],
): Edit | undefined {
  for (const constructor of cls.getConstructors()) {
    const body = constructor.getBody();
    if (body === undefined || !Node.isBlock(body)) continue;
    const parameters = constructor
      .getParameters()
      .map((node) => node.getText());
    if (
      parameters.length !== 1 ||
      parameters[0] !== "...args: ConstructorParameters<typeof Subgraph>"
    ) {
      continue;
    }
    const remaining = body
      .getStatements()
      .filter(
        (statement) =>
          !edits.some(
            (edit) =>
              edit.text === "" &&
              edit.start <= statement.getStart() &&
              edit.end >= statement.getEnd(),
          ),
      );
    if (
      remaining.length === 1 &&
      remaining[0].getText() === "super(...args);"
    ) {
      return {
        start: constructor.getFullStart(),
        end: constructor.getEnd(),
        text: "",
      };
    }
  }
  return undefined;
}

/** Applies non-overlapping edits to the file's text, last first. */
function applyEdits(index: SourceFile, edits: readonly Edit[]) {
  const sorted = [...edits].sort(
    (left, right) => right.start - left.start || right.end - left.end,
  );
  // An edit inside a removed member goes with it.
  const outer = sorted.filter(
    (edit) =>
      !sorted.some(
        (other) =>
          other !== edit &&
          other.text === "" &&
          other.start <= edit.start &&
          other.end >= edit.end &&
          (other.start !== edit.start || other.end !== edit.end),
      ),
  );
  for (let at = 1; at < outer.length; at++) {
    if (outer[at].end > outer[at - 1].start) {
      throw new Error(
        `Overlapping client rewrites at ${outer[at].start} and ${outer[at - 1].start}.`,
      );
    }
  }
  let text = index.getFullText();
  for (const edit of outer) {
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  }
  index.replaceWithText(text);
}
