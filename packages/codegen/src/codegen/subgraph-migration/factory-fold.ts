/**
 * Folds the resolver factory's module into index.ts once nothing else reads
 * it: its imports take the place of index.ts's import of the factory, so
 * every module still loads in the same order, and its declarations move
 * above the class. A module that runs code as it loads, or that declares
 * what the resolvers do not read, stays.
 */
import { Node, type SourceFile, SyntaxKind } from "ts-morph";
import { importBindings, importMetaRead } from "../migration-ast.js";
import {
  dirnameOf,
  type Input,
  readerTargets,
  Refused,
  unwrap,
} from "./context.js";
import { withComments } from "./factory-declarations.js";
import type { ResolverFactory } from "./resolver-factory.js";
import {
  isReference,
  localBindings,
  referenceSymbol,
  topLevelNames,
} from "./source-imports.js";

export type FactoryFold = {
  /** The module's imports, in its order, replacing index.ts's import of the factory. */
  readonly imports: readonly string[];
  /** The module's other declarations, unexported, as index.ts declares them. */
  readonly declarations: readonly string[];
};

/** What folding needs from the factory file's plan. */
export type FoldInputs = {
  readonly input: Input;
  readonly index: SourceFile;
  readonly located: ResolverFactory;
  readonly filePath: string;
  /** Files besides index.ts's factory import that read the module. */
  readonly otherReaders: readonly string[];
  /**
   * The moved code's reads, including what the module's moved declarations
   * read: the local names of its imports, and its declarations. Throws
   * `Refused` when a read cannot move.
   */
  readonly reads: (roots: readonly Node[]) => {
    readonly imports: ReadonlySet<string>;
    readonly locals: ReadonlySet<Node>;
  };
  /**
   * The import local names index.ts gains for `names`: those it does not
   * already bind the same way. Throws `Refused` on a clash.
   */
  readonly added: (names: ReadonlySet<string>) => ReadonlySet<string>;
  /** Throws `Refused` when index.ts cannot declare `names` as they are. */
  readonly checkNames: (locals: ReadonlySet<Node>) => void;
  /** A specifier of the factory's file, as index.ts writes it. */
  readonly rebase: (specifier: string) => string;
};

/** The fold of the factory's module into index.ts, or why the module stays. */
export function factoryFold(
  inputs: FoldInputs,
): { readonly fold: FactoryFold } | { readonly reason: string } {
  const { index, located, filePath } = inputs;
  const { file, factory } = located;
  if (inputs.otherReaders.length > 0) {
    return {
      reason: `${inputs.otherReaders.join(", ")} also read${inputs.otherReaders.length === 1 ? "s" : ""} it`,
    };
  }
  const own = located.importSpecifier?.getImportDeclaration();
  if (
    own !== undefined &&
    importBindings(own).some(
      ({ local }) =>
        local !==
        (located.importSpecifier!.getAliasNode() ??
          located.importSpecifier!.getNameNode()),
    )
  ) {
    return { reason: `index.ts imports more than ${factory.name} from it` };
  }
  const indexPath = index.getFilePath().slice(1);
  for (const declaration of file.getImportDeclarations()) {
    const targets = readerTargets(
      inputs.input.files,
      dirnameOf(filePath),
      declaration.getModuleSpecifierValue(),
    );
    if (targets.includes(indexPath) && !declaration.isTypeOnly()) {
      return { reason: "it imports index.ts" };
    }
  }
  // An export list only names bindings for importers, and nothing else imports the module.
  const statements = file
    .getStatements()
    .filter(
      (statement) =>
        statement !== located.statement &&
        !Node.isImportDeclaration(statement) &&
        !(
          Node.isExportDeclaration(statement) &&
          statement.getModuleSpecifier() === undefined
        ),
    );
  for (const statement of statements) {
    const reason = staysBecause(statement);
    if (reason !== undefined) return { reason };
  }
  let reads: ReturnType<FoldInputs["reads"]>;
  let whole: ReturnType<FoldInputs["reads"]>;
  let added: ReadonlySet<string>;
  try {
    reads = closure(inputs, movingParts(located));
    whole = closure(inputs, [factory.node ?? located.map]);
    added = inputs.added(reads.imports);
    inputs.checkNames(topLevel(reads.locals, file));
  } catch (error) {
    if (error instanceof Refused)
      return { reason: error.refusal.reason.replace(/\.$/, "") };
    throw error;
  }
  const moved = new Set(
    [...reads.locals].map((node) => statementOf(node, file)),
  );
  const readNames = namesOf(topLevel(reads.locals, file));
  const factoryNames = namesOf(topLevel(whole.locals, file));
  const declarations: string[] = [];
  for (const statement of statements) {
    const names = topLevelNames(statement);
    const idle = names.filter((name) => !factoryNames.has(name));
    if (names.length === 0 || idle.length > 0) {
      return {
        reason: `it declares ${idle.join(", ") || statement.getText().split("\n")[0]}, which the resolvers do not read`,
      };
    }
    // What only the factory's own signature read goes with it.
    const carried = names.filter((name) => readNames.has(name));
    if (carried.length === 0) continue;
    if (carried.length < names.length) {
      return {
        reason: `\`${statement.getText().split("\n")[0]}\` declares ${names.filter((name) => !readNames.has(name)).join(", ")}, which only ${factory.name}'s signature reads, beside what the resolvers read`,
      };
    }
    declarations.push(withComments(statement, unexported(statement)));
  }
  const runtime = runtimeReads(file, [...movingParts(located), ...moved]);
  const everywhere = runtimeReads(
    file,
    file
      .getStatements()
      .filter((statement) => !Node.isImportDeclaration(statement)),
  );
  const fileRuntime = new Set(
    file
      .getImportDeclarations()
      .filter((declaration) =>
        importBindings(declaration).some(
          ({ local, isTypeOnly }) =>
            !isTypeOnly && everywhere.has(local.getText()),
        ),
      ),
  );
  const loadedBefore = new Set(
    (own === undefined
      ? []
      : index
          .getImportDeclarations()
          .filter((declaration) => declaration.getStart() < own.getStart())
    )
      .filter((declaration) => !declaration.isTypeOnly())
      .map((declaration) => declaration.getModuleSpecifierValue()),
  );
  const imports: string[] = [];
  for (const declaration of file.getImportDeclarations()) {
    const rebased = inputs.rebase(declaration.getModuleSpecifierValue());
    const specifier = JSON.stringify(rebased);
    const bindings = importBindings(declaration);
    const kept = bindings.filter(({ local }) => added.has(local.getText()));
    const declared =
      kept.length === 0 ? [] : [importText(declaration, kept, specifier)];
    if (bindings.length === 0) {
      imports.push(`import ${specifier};`);
    } else if (fileRuntime.has(declaration)) {
      // The module loaded here under every compiler setting, so it still does.
      const loads = kept.some(
        ({ local, isTypeOnly }) => !isTypeOnly && runtime.has(local.getText()),
      );
      imports.push(...(loads ? [] : [`import ${specifier};`]), ...declared);
    } else if (declaration.isTypeOnly() || declared.length > 0) {
      imports.push(...declared);
    } else if (!loadedBefore.has(rebased)) {
      // verbatimModuleSyntax loads a module whose bindings go unread, and
      // otherwise elides the import; `import {}` does the same.
      imports.push(`import {} from ${specifier};`);
    }
    if (!declaration.isTypeOnly()) loadedBefore.add(rebased);
  }
  return {
    fold: {
      imports,
      declarations,
    },
  };
}

/** What of the factory moves into the class: its body, and a parameter's type when the parameter becomes a field. */
function movingParts(located: ResolverFactory): Node[] {
  const fn = located.factory.node;
  if (fn === undefined) return [located.map];
  const body = fn.getBody();
  const type = located.param?.getTypeNode();
  const field =
    type !== undefined &&
    located.argument !== undefined &&
    unwrap(located.argument).getKind() !== SyntaxKind.ThisKeyword;
  return [...(body === undefined ? [] : [body]), ...(field ? [type] : [])];
}

/** The module's own declarations among `locals`, without those nested in them. */
function topLevel(
  locals: ReadonlySet<Node>,
  file: SourceFile,
): ReadonlySet<Node> {
  return new Set(
    [...locals].filter((node) =>
      Node.isVariableDeclaration(node)
        ? node.getVariableStatement()?.getParent() === file
        : node.getParent() === file,
    ),
  );
}

function namesOf(locals: ReadonlySet<Node>): ReadonlySet<string> {
  return new Set(
    [...locals].flatMap(
      (node) =>
        (node as { getName?: () => string | undefined }).getName?.() ?? [],
    ),
  );
}

/** The reads of `roots`, and of every declaration of the module they reach. */
function closure(inputs: FoldInputs, roots: readonly Node[]) {
  const { file } = inputs.located;
  let current = inputs.reads(roots);
  for (;;) {
    const statements = new Set(
      [...current.locals].map((node) => statementOf(node, file)),
    );
    const next = inputs.reads([...roots, ...statements]);
    if (
      next.locals.size === current.locals.size &&
      next.imports.size === current.imports.size
    ) {
      return next;
    }
    current = next;
  }
}

function statementOf(node: Node, file: SourceFile): Node {
  let statement = node;
  while (statement.getParent() !== file)
    statement = statement.getParentOrThrow();
  return statement;
}

/** The import names read outside types, which TypeScript keeps at runtime. */
function runtimeReads(
  file: SourceFile,
  roots: readonly Node[],
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const root of roots) {
    for (const identifier of root
      .getDescendantsOfKind(SyntaxKind.Identifier)
      .filter(isReference)) {
      if (
        identifier.getFirstAncestor((ancestor) => Node.isTypeNode(ancestor)) !==
        undefined
      )
        continue;
      const fromImport = (
        referenceSymbol(identifier)?.getDeclarations() ?? []
      ).some(
        (declaration) =>
          declaration.getSourceFile() === file &&
          declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration) !==
            undefined,
      );
      if (fromImport) names.add(identifier.getText());
    }
  }
  return names;
}

/** Why a top-level statement cannot move into index.ts, if it cannot. */
function staysBecause(statement: Node): string | undefined {
  const first = statement.getText().split("\n")[0];
  if (Node.isExportDeclaration(statement)) {
    return `\`${first}\` loads another module as it loads`;
  }
  if (Node.isExportAssignment(statement)) {
    return `it exports with \`${first}\``;
  }
  if (importMetaRead(statement) !== undefined) {
    return `\`${first}\` reads import.meta, which names another module in index.ts`;
  }
  if (
    Node.isTypeAliasDeclaration(statement) ||
    Node.isInterfaceDeclaration(statement) ||
    Node.isFunctionDeclaration(statement)
  ) {
    return undefined;
  }
  if (Node.isEnumDeclaration(statement)) {
    return statement.getMembers().every((member) => {
      const value = member.getInitializer();
      return value === undefined || isLiteral(value);
    })
      ? undefined
      : `the enum ${statement.getName()} computes its members as it loads`;
  }
  if (Node.isVariableStatement(statement)) {
    const busy = statement.getDeclarations().find((declaration) => {
      const value = declaration.getInitializer();
      return (
        !Node.isIdentifier(declaration.getNameNode()) ||
        (value !== undefined && !inert(value))
      );
    });
    return busy === undefined
      ? undefined
      : `\`${first}\` runs code as the module loads`;
  }
  return `\`${first}\` runs as the module loads`;
}

function isLiteral(node: Node): boolean {
  return (
    Node.isStringLiteral(node) ||
    Node.isNoSubstitutionTemplateLiteral(node) ||
    Node.isNumericLiteral(node) ||
    Node.isBigIntLiteral(node) ||
    Node.isRegularExpressionLiteral(node) ||
    node.getKind() === SyntaxKind.TrueKeyword ||
    node.getKind() === SyntaxKind.FalseKeyword ||
    node.getKind() === SyntaxKind.NullKeyword ||
    (Node.isPrefixUnaryExpression(node) && isLiteral(node.getOperand()))
  );
}

const COLLECTIONS = new Set(["Map", "Set", "WeakMap", "WeakSet"]);

/** Whether evaluating `node` has no effect and reads nothing another module could change. */
function inert(node: Node): boolean {
  if (isLiteral(node)) return true;
  if (
    Node.isParenthesizedExpression(node) ||
    Node.isAsExpression(node) ||
    Node.isSatisfiesExpression(node) ||
    Node.isNonNullExpression(node)
  ) {
    return inert(node.getExpression());
  }
  if (Node.isArrowFunction(node) || Node.isFunctionExpression(node))
    return true;
  if (Node.isArrayLiteralExpression(node))
    return node.getElements().every(inert);
  if (Node.isObjectLiteralExpression(node)) {
    return node.getProperties().every((property) => {
      if (Node.isMethodDeclaration(property))
        return !Node.isComputedPropertyName(property.getNameNode());
      if (!Node.isPropertyAssignment(property)) return false;
      return (
        !Node.isComputedPropertyName(property.getNameNode()) &&
        inert(property.getInitializerOrThrow())
      );
    });
  }
  if (Node.isNewExpression(node)) {
    const callee = node.getExpression();
    return (
      Node.isIdentifier(callee) &&
      COLLECTIONS.has(callee.getText()) &&
      node.getArguments().length <= 1 &&
      node
        .getArguments()
        .every(
          (argument) =>
            Node.isArrayLiteralExpression(argument) && inert(argument),
        ) &&
      !localBindings(node.getSourceFile()).has(callee.getText())
    );
  }
  return false;
}

/** A statement's text without its `export` keyword. */
function unexported(statement: Node): string {
  const text = statement.getText();
  return Node.isExportable(statement) && statement.isExported()
    ? text.replace(/^export\s+/, "")
    : text;
}

function importText(
  declaration: ReturnType<SourceFile["getImportDeclarations"]>[number],
  kept: ReturnType<typeof importBindings>,
  specifier: string,
): string {
  const typeOnly = declaration.isTypeOnly() ? "type " : "";
  const parts: string[] = [];
  const named: string[] = [];
  for (const binding of kept) {
    const local = binding.local.getText();
    if (binding.imported === "default") parts.push(local);
    else if (binding.imported === "*") parts.push(`* as ${local}`);
    else {
      const element = declaration
        .getNamedImports()
        .find(
          (node) =>
            (node.getAliasNode() ?? node.getNameNode()) === binding.local,
        )!;
      named.push(
        `${element.isTypeOnly() ? "type " : ""}${element.getName() === local ? local : `${element.getName()} as ${local}`}`,
      );
    }
  }
  if (named.length > 0) parts.push(`{ ${named.join(", ")} }`);
  return `import ${typeOnly}${parts.join(", ")} from ${specifier};`;
}
