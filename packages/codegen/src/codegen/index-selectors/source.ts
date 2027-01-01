import { readTypeScriptConfig } from "@powerhousedao/shared/clis/real-paths";
import type { DefinitionDiagnostic, DefinitionSource } from "document-model";
import { createIndexDeclarationResolver } from "document-model/tooling/index-declarations";
import { dirname, relative, resolve } from "node:path";
import { ts } from "ts-morph";

export type SelectorFunction =
  | ts.ArrowFunction
  | ts.FunctionExpression
  | ts.FunctionDeclaration
  | ts.MethodDeclaration;
export type Member = ts.Expression | ts.MethodDeclaration;
type Code = "SELECTOR" | "REVISION" | "LIMIT" | "REFERENCE" | "NAME" | "ACCESS";

export class SourceIssue extends Error {
  constructor(
    readonly node: ts.Node,
    message: string,
    readonly code: Code = "SELECTOR",
    readonly repair = "Use only the declared input, immutable constants and statically resolved pure helpers.",
    readonly received?: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export function unsupported(node: ts.Node, name = node.getText()): never {
  const capture = name.length > 180 ? name.slice(0, 180) + "…" : name;
  throw new SourceIssue(
    node,
    "Unsupported selector capture or operation " +
      JSON.stringify(capture) +
      ".",
    "SELECTOR",
    undefined,
    capture,
  );
}

function rejectWrite(node: ts.Node, code: "REFERENCE" | "SELECTOR"): never {
  const file = node.getSourceFile();
  const { line, character } = file.getLineAndCharacterOfPosition(
    node.getStart(),
  );
  throw new SourceIssue(
    node,
    `This write can change a value used to compile a selector (line ${line + 1}, column ${character + 1}).`,
    code,
    "Pass a fresh value or keep the original and its aliases immutable.",
  );
}

export function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node)
  )
    node = node.expression;
  return node;
}

export function propertyName(name: ts.PropertyName): string {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteralLike(name) ||
    ts.isNumericLiteral(name)
  )
    return name.text;
  if (ts.isComputedPropertyName(name)) {
    const literal = unwrap(name.expression);
    if (ts.isStringLiteralLike(literal)) return literal.text;
  }
  return unsupported(name);
}

export function immutable(
  node: ts.VariableDeclaration,
): node is ts.VariableDeclaration & { initializer: ts.Expression } {
  return (
    !!node.initializer &&
    ts.isVariableDeclarationList(node.parent) &&
    !!(node.parent.flags & ts.NodeFlags.Const)
  );
}

export function isFunction(node: ts.Node): node is SelectorFunction {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node)
  );
}

function runtimeImport(literal: ts.StringLiteralLike): boolean {
  const declaration = literal.parent;
  if (ts.isImportDeclaration(declaration)) {
    const clause = declaration.importClause;
    if (!clause) return true;
    if (clause.isTypeOnly) return false;
    const bindings = clause.namedBindings;
    return (
      !!clause.name ||
      !bindings ||
      !ts.isNamedImports(bindings) ||
      bindings.elements.some((item) => !item.isTypeOnly)
    );
  }
  if (!ts.isExportDeclaration(declaration) || declaration.isTypeOnly)
    return false;
  const names = declaration.exportClause;
  return (
    !names ||
    !ts.isNamedExports(names) ||
    names.elements.some((item) => !item.isTypeOnly)
  );
}

type Position = {
  readonly fileName: string;
  readonly start: number;
  readonly end: number;
};
type HelperInputs = ReadonlyMap<ts.Declaration, ts.Expression>;
export type SelectorCall = {
  readonly node: ts.CallExpression;
  readonly many: boolean;
  readonly inputs: HelperInputs;
};

export class SourceGraph {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly root: string;
  readonly entry: string;
  private assignments?: ReadonlyMap<ts.Symbol, ts.Expression>;
  private readonly imports = new Map<string, Map<string, string>>();
  private resolveDeclaration?: ReturnType<
    typeof createIndexDeclarationResolver
  >;
  private readonly calls = new Map<
    ts.SourceFile,
    Map<string, ts.CallExpression>
  >();
  private records = new Map<
    ts.ObjectLiteralExpression,
    ReadonlyMap<string, Member>
  >();
  private inputs?: HelperInputs;

  constructor(entry: string) {
    this.entry = resolve(entry);
    const dir = dirname(this.entry);
    const exists = (file: string) => ts.sys.fileExists(file);
    const pkg = ts.findConfigFile(dir, exists, "package.json");
    this.root = pkg ? dirname(pkg) : dir;
    const config = ts.findConfigFile(dir, exists);
    const { options: settings, issue } = readTypeScriptConfig(
      ts,
      this.root,
      config,
    );
    if (issue) throw new Error("Invalid tsconfig.json. " + issue);
    const options: ts.CompilerOptions = {
      ...settings,
      allowJs: true,
      noLib: true,
      types: [],
      noEmit: true,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ESNext,
      preserveSymlinks: true,
      maxNodeModuleJsDepth: 16,
    };
    const host = ts.createCompilerHost(options, true);
    host.fileExists = (file) => !/\.d\.[cm]?ts$/.test(file) && exists(file);
    host.resolveModuleNameLiterals = (literals, from) =>
      literals.map((literal) => {
        const name = literal.text;
        if (
          !runtimeImport(literal) ||
          name === "document-model" ||
          name.startsWith("document-model/")
        )
          return { resolvedModule: undefined };
        const resolvedModule = ts.resolveModuleName(
          name,
          from,
          options,
          host,
        ).resolvedModule;
        if (resolvedModule) {
          const edges = this.imports.get(from) ?? new Map<string, string>();
          edges.set(name, resolvedModule.resolvedFileName);
          this.imports.set(from, edges);
        }
        return { resolvedModule };
      });
    this.program = ts.createProgram([this.entry], options, host);
    // The snapshot is keyed by SourceFile.fileName. Two imports that differ
    // in case can refer to one file or two, as decided by this compiler host.
    for (const edges of this.imports.values()) {
      for (const [name, target] of edges) {
        const file = this.program.getSourceFile(target);
        if (file && file.fileName !== target) edges.set(name, file.fileName);
      }
    }
    this.checker = this.program.getTypeChecker();
  }

  // A fluent chain can have multiple calls at the same start position.
  // Index the source once even when many names come from that same file.
  private callAt(site: Position) {
    const file = this.program.getSourceFile(site.fileName);
    if (!file) return;
    let calls = this.calls.get(file);
    if (!calls) {
      const entries = new Map<string, ts.CallExpression>();
      function visit(node: ts.Node) {
        if (ts.isCallExpression(node))
          entries.set(node.getStart() + ":" + node.end, node);
        ts.forEachChild(node, visit);
      }
      visit(file);
      this.calls.set(file, entries);
      calls = entries;
    }
    return calls.get(site.start + ":" + site.end);
  }

  // A shorthand property and its name share one span, as do a parameter and
  // its name. The expected kind tells them apart.
  private nodeAt<T extends ts.Node>(
    site: Position,
    matches: (node: ts.Node) => node is T,
  ): T | undefined {
    function visit(node: ts.Node): T | undefined {
      if (node.end < site.end || node.pos > site.start) return;
      if (
        node.end === site.end &&
        node.getStart() === site.start &&
        matches(node)
      )
        return node;
      return ts.forEachChild(node, visit);
    }
    const file = this.program.getSourceFile(site.fileName);
    return file && visit(file);
  }

  /**
   * Read the same sources through the arguments of one helper call. A selector
   * body must use the original graph, where a parameter is never a constant.
   */
  withInputs(inputs: HelperInputs): SourceGraph {
    this.writes();
    const view = Object.create(this) as SourceGraph;
    view.inputs = inputs;
    view.records = new Map();
    return view;
  }

  /** Explain a helper parameter that has no single authored argument. */
  parameterRepair(node: ts.Node): string | undefined {
    const declaration = ts.isIdentifier(node) && this.declaration(node);
    if (
      declaration &&
      (ts.isParameter(declaration) || ts.isBindingElement(declaration))
    )
      return (
        "The helper parameter " +
        node.getText() +
        " has no single fixed argument. Pass the synchronous selector and its options directly in compute, or call the helper directly with one plain argument for each parameter."
      );
  }

  /** Resolve the original compute/computeMany calls on the same source snapshot. */
  selectorCalls(version: ts.CallExpression) {
    this.resolveDeclaration ??= createIndexDeclarationResolver({
      root: this.root,
      files: new Map(
        this.program
          .getSourceFiles()
          .filter(
            (file) =>
              !file.isDeclarationFile &&
              !this.program.isSourceFileFromExternalLibrary(file),
          )
          .map((file) => [file.fileName, file.text]),
      ),
      imports: this.imports,
    });
    const resolved = this.resolveDeclaration({
      fileName: version.getSourceFile().fileName,
      start: version.getStart(),
      end: version.end,
    });
    if (!resolved)
      throw new SourceIssue(
        version,
        "Cannot resolve the index names.",
        "REFERENCE",
        "Return a record of named index declarations using immutable names.",
      );
    const result = new Map<string, SelectorCall>();
    const { diagnostics } = resolved;
    if (diagnostics.length) return { calls: result, diagnostics };
    for (const [name, site] of resolved.bindings) {
      const origin = this.callAt(site);
      if (!origin)
        throw new SourceIssue(
          version,
          "Cannot locate the builder call for " + name + ".",
          "REFERENCE",
        );
      const inputs = new Map<ts.Declaration, ts.Expression>();
      for (const { parameter, value } of site.inputs) {
        const target = this.nodeAt(
          parameter,
          (node): node is ts.ParameterDeclaration | ts.BindingElement =>
            ts.isParameter(node) || ts.isBindingElement(node),
        );
        const input = this.nodeAt(value, ts.isExpression);
        if (target && input) inputs.set(target, input);
      }
      result.set(name, { node: origin, many: site.many, inputs });
    }
    return { calls: result, diagnostics };
  }

  enumLiteral(node: ts.PropertyAccessExpression | ts.ElementAccessExpression) {
    const owner = this.symbol(unwrap(node.expression))?.valueDeclaration;
    if (!owner || !ts.isEnumDeclaration(owner)) return;
    const value = this.resolveDeclaration?.enumMember({
      fileName: node.getSourceFile().fileName,
      start: node.getStart(),
      end: node.end,
    });
    if (value === undefined)
      throw new SourceIssue(
        node,
        "Cannot prove that this selector reads a constant string enum member.",
        "SELECTOR",
        "Use a private string enum with literal members or Object.freeze a literal record of strings.",
        node.getText(),
      );
    return value;
  }

  source(node?: ts.Node): DefinitionSource {
    const file = node?.getSourceFile().fileName ?? this.entry;
    let name: string | undefined;
    for (let current = node; current; current = current.parent) {
      if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name))
        name = current.name.text;
      if (ts.isSourceFile(current)) break;
      if (!ts.isSourceFile(current.parent)) continue;
      if (ts.isFunctionDeclaration(current)) name = current.name?.text;
      const modifiers = ts.canHaveModifiers(current)
        ? ts.getModifiers(current)
        : undefined;
      if (
        ts.isExportAssignment(current) ||
        modifiers?.some((item) => item.kind === ts.SyntaxKind.DefaultKeyword)
      )
        name = "default";
      else if (
        !modifiers?.some((item) => item.kind === ts.SyntaxKind.ExportKeyword)
      )
        name = undefined;
      break;
    }
    return {
      specifier: ("./" +
        relative(this.root, file).replaceAll("\\", "/")) as `./${string}`,
      ...(name && { exportPath: [name] }),
    };
  }

  symbol(node: ts.Node): ts.Symbol | undefined {
    let symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? this.checker.getShorthandAssignmentValueSymbol(node.parent)
      : this.checker.getSymbolAtLocation(node);
    let remaining = 128;
    while (symbol && symbol.flags & ts.SymbolFlags.Alias) {
      if (
        --remaining <= 0 ||
        symbol.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)
      )
        unsupported(node);
      symbol = this.checker.getImmediateAliasedSymbol(symbol);
    }
    return symbol;
  }

  private writes(): ReadonlyMap<ts.Symbol, ts.Expression> {
    if (this.assignments) return this.assignments;
    const symbols = new Map<ts.Symbol, ts.Expression>();
    const record = (value: ts.Expression, write = value) => {
      let target = unwrap(value);
      if (ts.isArrayLiteralExpression(target)) {
        for (const element of target.elements) record(element);
        return;
      }
      if (ts.isObjectLiteralExpression(target)) {
        for (const property of target.properties) {
          if (ts.isPropertyAssignment(property)) record(property.initializer);
          else if (ts.isShorthandPropertyAssignment(property))
            record(property.name);
        }
        return;
      }
      while (
        ts.isPropertyAccessExpression(target) ||
        ts.isElementAccessExpression(target)
      ) {
        if (ts.isIdentifier(target.expression)) {
          const receiver = this.checker.getSymbolAtLocation(target.expression);
          if (receiver && receiver.declarations?.some(ts.isNamespaceImport))
            break;
        }
        target = unwrap(target.expression);
      }
      let symbol = ts.isShorthandPropertyAssignment(target.parent)
        ? this.checker.getShorthandAssignmentValueSymbol(target.parent)
        : this.checker.getSymbolAtLocation(target);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias)
        symbol = this.checker.getAliasedSymbol(symbol);
      if (!symbol || symbols.has(symbol)) return;
      symbols.set(symbol, write);
      const declaration = symbol.valueDeclaration;
      if (
        declaration &&
        ts.isVariableDeclaration(declaration) &&
        immutable(declaration)
      ) {
        const alias = unwrap(declaration.initializer);
        if (
          ts.isIdentifier(alias) ||
          ts.isPropertyAccessExpression(alias) ||
          ts.isElementAccessExpression(alias)
        )
          record(alias, write);
      }
    };
    function visit(node: ts.Node) {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      )
        record(node.left);
      if (ts.isDeleteExpression(node)) record(node.expression);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression)
      ) {
        const target = node.expression.expression;
        const name = node.expression.name.text;
        if (
          ts.isIdentifier(target) &&
          ((target.text === "Object" &&
            [
              "assign",
              "defineProperty",
              "defineProperties",
              "setPrototypeOf",
            ].includes(name)) ||
            (target.text === "Reflect" &&
              [
                "set",
                "deleteProperty",
                "defineProperty",
                "setPrototypeOf",
              ].includes(name))) &&
          node.arguments.length
        )
          record(node.arguments[0]);
        else if (
          [
            "push",
            "pop",
            "shift",
            "unshift",
            "splice",
            "sort",
            "reverse",
            "fill",
            "copyWithin",
          ].includes(name)
        )
          record(target);
      }
      if (
        ts.isPostfixUnaryExpression(node) ||
        (ts.isPrefixUnaryExpression(node) &&
          (node.operator === ts.SyntaxKind.PlusPlusToken ||
            node.operator === ts.SyntaxKind.MinusMinusToken))
      )
        record(node.operand);
      ts.forEachChild(node, visit);
    }
    for (const file of this.program.getSourceFiles()) {
      if (!file.isDeclarationFile) visit(file);
    }
    this.assignments = symbols;
    return symbols;
  }

  declaration(node: ts.Expression): ts.Declaration | undefined {
    if (ts.isPropertyAccessExpression(node)) {
      if (
        !ts.isIdentifier(node.expression) ||
        !ts.isSourceFile(this.symbol(node.expression)?.valueDeclaration ?? node)
      )
        return;
    } else if (!ts.isIdentifier(node)) return;
    const symbol = this.symbol(node);
    const declaration = symbol?.valueDeclaration;
    if (!declaration || declaration.getSourceFile().isDeclarationFile) return;
    if (
      ts.isFunctionDeclaration(declaration) ||
      ts.isVariableDeclaration(declaration)
    ) {
      const write = this.writes().get(symbol);
      if (write) rejectWrite(write, "SELECTOR");
    }
    if (ts.isFunctionDeclaration(declaration) && !declaration.body) {
      return symbol.declarations?.find(
        (item) => ts.isFunctionDeclaration(item) && item.body,
      );
    }
    return declaration;
  }

  resolve(node: Member): ts.Expression | SelectorFunction {
    return this.trace(node).value;
  }

  /** Only options can read literal records or parameters from a helper call. */
  private inputField(node: ts.Expression, records: Set<ts.Node>) {
    if (
      !this.inputs ||
      !(
        ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)
      )
    )
      return;
    const receiver = this.declaration(unwrap(node.expression));
    if (!receiver) return;
    const argument =
      this.inputs.get(receiver) ??
      (ts.isVariableDeclaration(receiver) &&
      immutable(receiver) &&
      ts.isObjectLiteralExpression(unwrap(receiver.initializer))
        ? receiver.initializer
        : undefined);
    if (!argument) return;
    const key = ts.isPropertyAccessExpression(node)
      ? node.name.text
      : ts.isStringLiteralLike(node.argumentExpression)
        ? node.argumentExpression.text
        : undefined;
    if (key === undefined || records.has(node) || records.size >= 64)
      unsupported(node);
    records.add(node);
    const value = this.fields(argument, records).get(key);
    records.delete(node);
    return value;
  }

  /** Also return the member to stamp: the last argument a helper forwarded. */
  trace(
    node: Member,
    records = new Set<ts.Node>(),
  ): {
    value: ts.Expression | SelectorFunction;
    member: Member;
  } {
    const seen = new Set<ts.Node>();
    let member = node;
    let current: ts.Expression | SelectorFunction = node;
    while (!isFunction(current)) {
      current = unwrap(current);
      const field = this.inputField(current, records);
      if (field) {
        if (seen.has(field) || seen.size > 128) unsupported(current);
        seen.add(field);
        member = current = field;
        continue;
      }
      const declaration = this.declaration(current);
      if (!declaration) break;
      if (seen.has(declaration) || seen.size > 128) unsupported(current);
      seen.add(declaration);
      const input = this.inputs?.get(declaration);
      if (input) member = current = input;
      else if (ts.isFunctionDeclaration(declaration)) current = declaration;
      else if (ts.isVariableDeclaration(declaration) && immutable(declaration))
        current = declaration.initializer;
      else if (ts.isExportAssignment(declaration))
        current = declaration.expression;
      else break;
    }
    // Standalone binding also needs the declaration checker's view of writes
    // through function parameters, including arguments forwarded as options.
    if (
      this.inputs &&
      (ts.isObjectLiteralExpression(current) ||
        ts.isArrayLiteralExpression(current))
    ) {
      const write = this.resolveDeclaration?.optionWrite({
        fileName: current.getSourceFile().fileName,
        start: current.getStart(),
        end: current.end,
      });
      if (write)
        rejectWrite(this.nodeAt(write, ts.isExpression) ?? node, "REFERENCE");
    }
    return { value: current, member };
  }

  fields(node: Member, seen = new Set<ts.Node>()): ReadonlyMap<string, Member> {
    const record = this.trace(node, seen).value;
    if (
      !ts.isObjectLiteralExpression(record) ||
      seen.has(record) ||
      seen.size >= 64
    ) {
      throw new SourceIssue(
        record,
        "The declaration must be a statically resolvable record.",
        "REFERENCE",
        this.parameterRepair(record) ??
          "Use a literal record or an immutable alias with known properties.",
      );
    }
    const cached = this.records.get(record);
    if (cached) return cached;
    seen.add(record);
    const result = new Map<string, Member>();
    function add(name: string, value: Member) {
      if (result.has(name))
        throw new SourceIssue(
          value,
          "Duplicate declaration " + name + ".",
          "NAME",
          "Give every entry a unique name.",
          name,
        );
      result.set(name, value);
    }
    for (const member of record.properties) {
      if (ts.isSpreadAssignment(member)) {
        for (const [name, value] of this.fields(member.expression, seen))
          add(name, value);
      } else if (ts.isPropertyAssignment(member))
        add(propertyName(member.name), member.initializer);
      else if (
        ts.isShorthandPropertyAssignment(member) &&
        !member.objectAssignmentInitializer
      )
        add(member.name.text, member.name);
      else if (ts.isMethodDeclaration(member))
        add(propertyName(member.name), member);
      else unsupported(member);
    }
    seen.delete(record);
    this.records.set(record, result);
    return result;
  }
}

export type CompilerInput = {
  readonly entry: string;
  readonly documentType: string;
  readonly version: number;
};

export function diagnostic(
  graph: SourceGraph,
  input: CompilerInput,
  issue: SourceIssue,
  name?: string,
  field?: string,
  origin?: ts.Node,
): DefinitionDiagnostic {
  const path = [
    "version",
    "indexes",
    ...(name ? [name] : []),
    ...(field ? [field] : []),
  ];
  const source = graph.source(issue.node);
  return {
    code: ("PH-DM-INDEX-" + issue.code) as DefinitionDiagnostic["code"],
    severity: "error",
    phase: "definition",
    source,
    definition: {
      kind: "document-model",
      key: input.documentType,
      version: input.version,
    },
    path,
    message: issue.message,
    repair: issue.repair,
    ...(issue.received !== undefined && { received: issue.received }),
    ...(origin &&
      graph.source(origin).specifier !== source.specifier && {
        related: [
          {
            source: graph.source(origin),
            path,
            message: "The selector is declared here.",
          },
        ],
      }),
  };
}
