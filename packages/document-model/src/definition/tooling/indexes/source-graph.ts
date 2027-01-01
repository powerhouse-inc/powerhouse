import {
  pathWithin,
  readTypeScriptConfig,
} from "@powerhousedao/shared/clis/real-paths";
import {
  canonicalDigest,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import type {
  DefinitionDiagnostic,
  DefinitionSource,
} from "@powerhousedao/shared/document-model";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import ts from "typescript-5.9";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import { packageSpecifier } from "../model-directories.js";
import { runtimeImports } from "./runtime-imports.js";
import type { IndexSourceEvidence } from "./contract.js";

function isWrapper(node: ts.Node) {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  );
}

export function unwrap(node: ts.Expression): ts.Expression {
  while (isWrapper(node)) node = node.expression;
  return node;
}

export function outerExpression(node: ts.Expression): ts.Expression {
  while (isWrapper(node.parent) && node.parent.expression === node)
    node = node.parent;
  return node;
}

// Only a literal consumed immediately has a known single element.
// An alias could have gained another element since its declaration.
export function singleArrayItem(input: ts.Expression) {
  const array = unwrap(input);
  if (!ts.isArrayLiteralExpression(array) || array.elements.length !== 1)
    return;
  const [item] = array.elements;
  if (!ts.isSpreadElement(item) && !ts.isOmittedExpression(item)) return item;
}

export function globalName(graph: IndexSourceGraph, input: ts.Expression) {
  const value = graph.resolve(input);
  if (ts.isIdentifier(value) && !graph.symbol(value)?.valueDeclaration)
    return value.text;
}

export function propertyName(
  node: ts.PropertyName | undefined,
): string | undefined {
  if (!node) return undefined;
  if (
    ts.isIdentifier(node) ||
    ts.isStringLiteralLike(node) ||
    ts.isNumericLiteral(node)
  )
    return node.text;
  if (
    ts.isComputedPropertyName(node) &&
    ts.isStringLiteralLike(node.expression)
  )
    return node.expression.text;
}

export function memberName(expr: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  if (
    ts.isElementAccessExpression(expr) &&
    ts.isStringLiteralLike(expr.argumentExpression)
  )
    return expr.argumentExpression.text;
}

export function isConstant(declaration: ts.VariableDeclaration): boolean {
  return (
    ts.isVariableDeclarationList(declaration.parent) &&
    (declaration.parent.flags & ts.NodeFlags.Const) !== 0
  );
}

// Keep entry points and transitive imports in the same form as TypeScript's containing file.
function sourceFileName(file: string) {
  return resolve(realpathSync.native(file)).split(sep).join("/");
}

type Uses = Map<ts.Declaration, ts.Identifier[]>;
type KeyLiteral = ts.StringLiteralLike | ts.NumericLiteral;
export type KeyValue = ts.Expression | ts.MethodDeclaration;
type KeySource =
  | ts.VariableDeclaration
  | ts.ClassDeclaration
  | ts.EnumDeclaration;
type KeyTable = {
  readonly record: ts.ObjectLiteralExpression | undefined;
  readonly fields: Map<string, KeyValue | KeyTable>;
  exposed: boolean;
};

function literalKey(input: ts.Expression) {
  const value = unwrap(input);
  return ts.isStringLiteralLike(value) || ts.isNumericLiteral(value);
}

export class IndexSourceGraph {
  // One immutable program per check. A receiver can occur in many
  // call paths, even when TypeScript has no symbol for that expression.
  private readonly symbols = new Map<ts.Node, ts.Symbol | undefined>();
  private readonly references = new Map<ts.SourceFile, Uses>();
  private readonly keyRecords = new Map<
    KeySource,
    { table: KeyTable; frozen: boolean } | undefined
  >();
  private readonly stableKeyBindings = new Map<
    ts.FunctionDeclaration | ts.ClassDeclaration,
    boolean
  >();

  readonly configDiagnostic?: DefinitionDiagnostic;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly packages = new Map<string, string>();
  readonly missingImports: ts.StringLiteralLike[] = [];
  readonly unpinned = new Map<string, Set<string>>();
  readonly root: string;
  readonly imports = new Map<string, Map<string, string>>();
  private readonly packageImports = new Map<string, Map<string, string>>();
  readonly exports = new Map<ts.SourceFile, Map<string, ts.Expression>>();
  constructor(
    ...input:
      | [
          snapshot: {
            readonly root: string;
            readonly program: ts.Program;
            readonly imports: ReadonlyMap<string, ReadonlyMap<string, string>>;
          },
        ]
      | [
          packageRoot: string,
          roots: readonly string[],
          authored: (file: string, kind: "module" | "asset") => boolean,
        ]
  ) {
    if (input.length === 1) {
      const [snapshot] = input;
      this.root = snapshot.root;
      this.program = snapshot.program;
      this.checker = this.program.getTypeChecker();
      for (const [file, imports] of snapshot.imports)
        this.imports.set(file, new Map(imports));
      return;
    }
    const [packageRoot, roots, authored] = input;
    this.root = realpathSync.native(packageRoot);
    const config = join(this.root, "tsconfig.json");
    const { options: raw, issue } = readTypeScriptConfig(
      ts,
      this.root,
      existsSync(config) ? config : undefined,
    );
    if (issue) {
      this.configDiagnostic = toolingDiagnostics.create({
        code: "PH-CONFIG-SOURCE-INVALID",
        source: { specifier: "./tsconfig.json" },
        path: ["compilerOptions"],
        message: "Cannot resolve imports using tsconfig.json. " + issue,
        repair: "Correct tsconfig.json or the file it extends and retry.",
      });
      this.program = ts.createProgram([], { noLib: true, types: [] });
      this.checker = this.program.getTypeChecker();
      return;
    }
    // Without baseUrl, relative mappings belong to the file that declared
    // paths, which may be several levels up an extends chain.
    const base =
      raw?.baseUrl ??
      (typeof raw?.pathsBasePath === "string" ? raw.pathsBasePath : this.root);
    const options: ts.CompilerOptions = {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.Latest,
      allowJs: true,
      resolveJsonModule: true,
      noLib: true,
      noEmit: true,
      types: [],
      skipLibCheck: true,
      jsx: ts.JsxEmit.Preserve,
      ...(raw?.baseUrl && { baseUrl: raw.baseUrl }),
      ...(raw?.paths && {
        paths: Object.fromEntries(
          Object.entries(raw.paths).map(([name, targets]) => [
            name,
            targets.map((target) => resolve(base, target).split(sep).join("/")),
          ]),
        ),
      }),
    };
    const host = ts.createCompilerHost(options, true);
    // The graph describes executable sources. A local .d.ts alongside a
    // .js file must neither mask its imports nor stand in for an absent file.
    const runtimeHost: ts.ModuleResolutionHost = {
      ...host,
      fileExists: (file) =>
        !/\.d\.[cm]?ts$/i.test(file) && host.fileExists(file),
    };
    const lookup = runtimeImports(this.root, options, runtimeHost);
    host.resolveModuleNameLiterals = (literals, from) =>
      literals.map((literal) => {
        const { text, parent } = literal;
        // With verbatimModuleSyntax, inline specifiers such as { type T }
        // can still emit a module reference. Only declaration-level type
        // imports and exports are guaranteed to erase that dependency.
        if (
          (ts.isImportDeclaration(parent) && parent.importClause?.isTypeOnly) ||
          (ts.isExportDeclaration(parent) && parent.isTypeOnly) ||
          (ts.isExternalModuleReference(parent) &&
            ts.isImportEqualsDeclaration(parent.parent) &&
            parent.parent.isTypeOnly) ||
          (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
        )
          return { resolvedModule: undefined };
        const target = lookup(text, from);
        if (target.kind === "missing" || target.kind === "asset") {
          if (
            ts.isImportDeclaration(parent) ||
            ts.isExportDeclaration(parent) ||
            ts.isExternalModuleReference(parent)
          ) {
            if (target.kind === "missing") this.missingImports.push(literal);
            else authored(target.file, "asset");
          }
          return { resolvedModule: undefined };
        }
        if (target.kind === "module") {
          const { resolved } = target;
          if (!authored(resolved.resolvedFileName, "module"))
            return { resolvedModule: undefined };
          const file = sourceFileName(resolved.resolvedFileName);
          const deps = this.imports.get(from) ?? new Map<string, string>();
          deps.set(text, file);
          this.imports.set(from, deps);
          return { resolvedModule: { ...resolved, resolvedFileName: file } };
        }
        if (target.specifier) {
          const deps =
            this.packageImports.get(from) ?? new Map<string, string>();
          deps.set(text, target.specifier);
          this.packageImports.set(from, deps);
        }
        const { name } = target;
        if (name) {
          // TypeScript may resolve @types/foo. Approval checks the runtime
          // package imported as foo, even when the two versions differ.
          const version = this.installedVersion(name, dirname(from));
          // The release manifest records one version per package. Check what
          // the publisher resolves at the project root independently of traversal order.
          const installed =
            this.packages.get(name) ?? this.installedVersion(name, this.root);
          if (
            version !== undefined &&
            (!version?.trim() || installed !== version)
          ) {
            const names = this.unpinned.get(from) ?? new Set<string>();
            names.add(name);
            this.unpinned.set(from, names);
          } else if (version) this.packages.set(name, version);
        }
        return { resolvedModule: undefined };
      });
    this.program = ts.createProgram([...roots], options, host);
    this.checker = this.program.getTypeChecker();
  }

  private installedVersion(name: string, directory: string) {
    for (let dir = directory; ; dir = dirname(dir)) {
      const metadata = join(dir, "node_modules", name, "package.json");
      if (existsSync(metadata)) {
        const value: unknown = JSON.parse(readFileSync(metadata, "utf8"));
        return value &&
          typeof value === "object" &&
          "version" in value &&
          typeof value.version === "string"
          ? value.version
          : null;
      }
      if (dir === dirname(dir)) return;
    }
  }

  sourceFile(source: DefinitionSource) {
    return this.program.getSourceFile(
      sourceFileName(join(this.root, source.specifier)),
    );
  }

  source(node: ts.Node): DefinitionSource {
    const file = node.getSourceFile();
    const specifier = packageSpecifier(this.root, file.fileName);
    const name = ts.findAncestor(node, ts.isVariableDeclaration)?.name;
    return {
      specifier,
      ...(name && ts.isIdentifier(name) && { exportPath: [name.text] }),
    };
  }

  private binding(node: ts.Node) {
    if (ts.isIdentifier(node)) {
      if (ts.isShorthandPropertyAssignment(node.parent))
        return this.checker.getShorthandAssignmentValueSymbol(node.parent);
      // TypeScript gives the name in "var f = ..." a separate declaration
      // symbol if a function f is hoisted into the same scope. The initializer
      // writes the binding that uses of f in that scope actually read.
      let binding = node.parent;
      if (
        (ts.isVariableDeclaration(binding) || ts.isBindingElement(binding)) &&
        binding.name === node
      ) {
        while (ts.isBindingElement(binding)) binding = binding.parent.parent;
        if (
          ts.isVariableDeclaration(binding) &&
          ts.isVariableDeclarationList(binding.parent) &&
          !(binding.parent.flags & ts.NodeFlags.BlockScoped)
        ) {
          const local = this.checker.resolveName(
            node.text,
            node,
            ts.SymbolFlags.Value,
            true,
          );
          if (
            local?.valueDeclaration &&
            ts.isFunctionDeclaration(local.valueDeclaration)
          )
            return local;
        }
      }
    }
    return this.checker.getSymbolAtLocation(node);
  }

  symbol(node: ts.Node): ts.Symbol | undefined {
    if (this.symbols.has(node)) return this.symbols.get(node);
    let symbol = this.binding(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
      const aliased = this.checker.getAliasedSymbol(symbol);
      if (aliased.declarations?.length) symbol = aliased;
    }
    this.symbols.set(node, symbol);
    return symbol;
  }

  localUses(binding: KeySource | ts.FunctionDeclaration) {
    const file = binding.getSourceFile();
    let index = this.references.get(file);
    if (!index) {
      const found: Uses = new Map();
      const visit = (node: ts.Node) => {
        // A type like (typeof Level)[keyof typeof Level] neither hands
        // out the key table nor writes to it. A class base runs at load.
        if (
          ts.isTypeAliasDeclaration(node) ||
          ts.isInterfaceDeclaration(node) ||
          (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))
        )
          return;
        if (ts.isIdentifier(node)) {
          const owner = this.symbol(node)?.valueDeclaration;
          if (
            owner &&
            (ts.isVariableDeclaration(owner) ||
              ts.isClassDeclaration(owner) ||
              ts.isEnumDeclaration(owner) ||
              ts.isFunctionDeclaration(owner)) &&
            owner.name !== node
          ) {
            const refs = found.get(owner) ?? [];
            refs.push(node);
            found.set(owner, refs);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
      index = found;
      this.references.set(file, index);
    }
    return index.get(binding) ?? [];
  }

  private keyLiteral(input: ts.Expression): KeyLiteral | undefined {
    const key = this.resolveKey(input);
    if (key && (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)))
      return key;
  }

  private keyName(name: ts.PropertyName) {
    return ts.isComputedPropertyName(name)
      ? this.keyLiteral(name.expression)?.text
      : propertyName(name);
  }

  // Accept a getter only when it returns a local constant. A longer body
  // can reassign another member or return a different key on the next read.
  private getterKey(member: ts.GetAccessorDeclaration) {
    const statements = member.body?.statements;
    if (statements?.length !== 1) return;
    const statement = statements[0];
    if (!ts.isReturnStatement(statement) || !statement.expression) return;
    const value = unwrap(statement.expression);
    if (!ts.isIdentifier(value)) return;
    const owner = this.symbol(value)?.valueDeclaration;
    if (
      owner &&
      ts.isVariableDeclaration(owner) &&
      isConstant(owner) &&
      owner.getSourceFile() === member.getSourceFile()
    )
      return this.resolveKey(value);
  }

  // TypeScript's symbol for F.a can refer to an earlier member even when
  // a later [name] overwrites it. Read the actual properties in source order.
  private keyTable(
    source:
      | ts.ObjectLiteralExpression
      | ts.ClassDeclaration
      | ts.EnumDeclaration,
  ): KeyTable | undefined {
    const fields: KeyTable["fields"] = new Map();
    const record = ts.isObjectLiteralExpression(source) ? source : undefined;
    const members = ts.isObjectLiteralExpression(source)
      ? source.properties
      : source.members;
    for (const member of members) {
      const key = member.name && this.keyName(member.name);
      // A spread or unknown name invalidates earlier fields. A later
      // assignment can still establish a fixed value for a particular key.
      if (key === undefined) {
        fields.clear();
        continue;
      }
      if (key === "__proto__") return;
      fields.delete(key);
      if (ts.isEnumMember(member)) {
        // A computed initializer can also edit earlier members. Numeric
        // reverse mappings must never overwrite an authored field.
        if (
          ts.isComputedPropertyName(member.name) ||
          String(Number(key)) === key ||
          (member.initializer &&
            !ts.isStringLiteralLike(unwrap(member.initializer)) &&
            !ts.isNumericLiteral(unwrap(member.initializer)))
        )
          return;
        const value = this.checker.getConstantValue(member);
        if (typeof value === "string")
          fields.set(key, ts.factory.createStringLiteral(value));
        else if (value !== undefined && Number.isSafeInteger(value))
          fields.set(key, ts.factory.createNumericLiteral(value));
        else return;
        continue;
      }
      if (ts.isPropertyDeclaration(member)) {
        if (member.initializer) fields.set(key, unwrap(member.initializer));
        continue;
      }
      if (ts.isGetAccessorDeclaration(member)) {
        const field = this.getterKey(member);
        if (field) fields.set(key, field);
        continue;
      }
      if (ts.isMethodDeclaration(member)) {
        fields.set(key, member);
        continue;
      }
      if (
        !ts.isPropertyAssignment(member) &&
        !ts.isShorthandPropertyAssignment(member)
      )
        continue;
      const value = ts.isShorthandPropertyAssignment(member)
        ? member.name
        : this.recordValue(member.initializer);
      const field = ts.isObjectLiteralExpression(value)
        ? this.keyTable(value)
        : this.resolveKey(value);
      if (field) fields.set(key, field);
    }
    return { record, fields, exposed: false };
  }

  // A helper can change a nested token's contents, but it cannot replace
  // the token in a private table. Only the identity survives that read.
  private keyRead(ref: ts.Expression, table: KeyTable): boolean {
    const access = ref.parent;
    if (
      ts.isVariableDeclaration(access) &&
      access.initializer === ref &&
      ts.isObjectBindingPattern(access.name) &&
      isConstant(access)
    )
      return access.name.elements.every((element) => {
        if (
          element.dotDotDotToken ||
          element.initializer ||
          !ts.isIdentifier(element.name)
        )
          return false;
        const key = propertyName(element.propertyName ?? element.name);
        const field = key === undefined ? undefined : table.fields.get(key);
        if (!field) return false;
        if ("record" in field) field.exposed = true;
        return true;
      });
    if (
      !(
        ts.isPropertyAccessExpression(access) ||
        ts.isElementAccessExpression(access)
      ) ||
      access.expression !== ref
    )
      return false;
    const name = memberName(access);
    const field = name === undefined ? undefined : table.fields.get(name);
    if (!field) return false;
    if ("record" in field) {
      if (this.keyRead(access, field)) return true;
      field.exposed = true;
    }
    return this.keyValueUse(access);
  }

  private keyValueUse(access: ts.Expression) {
    // A tuple or object literal can itself be a destructuring target.
    // Follow the container until the use is unambiguous.
    let value = outerExpression(access);
    for (;;) {
      const parent = value.parent;
      if (ts.isArrayLiteralExpression(parent) || ts.isSpreadElement(parent)) {
        value = outerExpression(parent);
      } else if (
        ((ts.isPropertyAssignment(parent) && parent.initializer === value) ||
          ts.isShorthandPropertyAssignment(parent)) &&
        ts.isObjectLiteralExpression(parent.parent)
      ) {
        value = outerExpression(parent.parent);
      } else break;
    }
    const parent = value.parent;
    return (
      ((ts.isPropertyAccessExpression(parent) ||
        ts.isElementAccessExpression(parent)) &&
        parent.expression === value) ||
      ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
        parent.expression !== value) ||
      (ts.isElementAccessExpression(parent) &&
        parent.argumentExpression === value) ||
      ((ts.isVariableDeclaration(parent) ||
        ts.isParameter(parent) ||
        ts.isBindingElement(parent) ||
        ts.isPropertyDeclaration(parent)) &&
        parent.initializer === value) ||
      (ts.isBinaryExpression(parent) &&
        (parent.right === value ||
          parent.operatorToken.kind < ts.SyntaxKind.FirstAssignment ||
          parent.operatorToken.kind > ts.SyntaxKind.LastAssignment)) ||
      (ts.isForOfStatement(parent) && parent.expression === value) ||
      (ts.isArrowFunction(parent) && parent.body === value) ||
      ts.isConditionalExpression(parent) ||
      ts.isReturnStatement(parent) ||
      ts.isCaseClause(parent) ||
      ts.isTemplateSpan(parent) ||
      ts.isComputedPropertyName(parent)
    );
  }

  // An importer cannot change an exported table before the module's own
  // straight-line reads unless initialization can suspend or import itself.
  private readsDuringLoad(file: ts.SourceFile, uses: readonly ts.Identifier[]) {
    if (
      uses.some((ref) =>
        ts.findAncestor(
          ref,
          (node) => ts.isFunctionLike(node) || ts.isClassLike(node),
        ),
      )
    )
      return false;
    function suspends(node: ts.Node): boolean {
      if (ts.isFunctionLike(node)) return false;
      return (
        ts.isAwaitExpression(node) ||
        (ts.isForOfStatement(node) && !!node.awaitModifier) ||
        !!ts.forEachChild(node, suspends)
      );
    }
    if (suspends(file)) return false;
    const reachable = new Set([file.fileName]);
    for (const source of reachable)
      for (const target of this.imports.get(source)?.values() ?? []) {
        if (target === file.fileName) return false;
        reachable.add(target);
      }
    return true;
  }

  // Class and function declarations are mutable bindings. A decorator
  // can also replace a class. Only use the declaration for stable reads.
  declarationKey(input: ts.Identifier) {
    const owner = this.symbol(input)?.valueDeclaration;
    if (
      !owner ||
      !(ts.isClassDeclaration(owner) || ts.isFunctionDeclaration(owner)) ||
      owner.getSourceFile() !== input.getSourceFile()
    )
      return;
    // Every lookup of this binding has the same set of uses in this program.
    let stable = this.stableKeyBindings.get(owner);
    if (stable === undefined) {
      stable =
        (ts.isClassDeclaration(owner)
          ? !ts.getDecorators(owner)?.length
          : !!owner.body) &&
        !(ts.getCombinedModifierFlags(owner) & ts.ModifierFlags.Ambient) &&
        this.localUses(owner).every((ref) => {
          const value = outerExpression(ref);
          const parent = value.parent;
          return (
            ts.isTypeNode(parent) ||
            (ts.isNewExpression(parent) && parent.expression === value) ||
            this.keyValueUse(value)
          );
        });
      this.stableKeyBindings.set(owner, stable);
    }
    if (stable) return owner;
  }

  private recordValue(input: ts.Expression) {
    const value = unwrap(input);
    if (ts.isCallExpression(value) && value.arguments.length === 1) {
      const fn = unwrap(value.expression);
      const record = unwrap(value.arguments[0]);
      if (
        ts.isPropertyAccessExpression(fn) &&
        fn.name.text === "freeze" &&
        ts.isIdentifier(fn.expression) &&
        fn.expression.text === "Object" &&
        !this.binding(fn.expression) &&
        ts.isObjectLiteralExpression(record)
      )
        return record;
    }
    return value;
  }

  private keySource(binding: KeySource) {
    if (
      binding.name &&
      ts.isIdentifier(binding.name) &&
      this.symbol(binding.name)?.declarations?.some(
        (other) =>
          other !== binding &&
          (ts.isEnumDeclaration(other) || ts.isModuleDeclaration(other)),
      )
    )
      return;
    if (ts.isEnumDeclaration(binding)) {
      if (!(ts.getCombinedModifierFlags(binding) & ts.ModifierFlags.Ambient))
        return { statement: binding, record: binding };
      return;
    }
    if (ts.isClassDeclaration(binding)) {
      if (
        ts.getDecorators(binding)?.length ||
        binding.heritageClauses?.length ||
        ts.getCombinedModifierFlags(binding) & ts.ModifierFlags.Ambient
      )
        return;
      // Allow only static fields with literal initializers. Computed
      // names, static blocks and decorators can change other entries.
      const plain = binding.members.every((member) => {
        if (
          !(
            ts.isGetAccessorDeclaration(member) ||
            ts.isMethodDeclaration(member) ||
            ts.isPropertyDeclaration(member)
          ) ||
          !(ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) ||
          ts.getDecorators(member)?.length ||
          ts.isComputedPropertyName(member.name)
        )
          return false;
        if (ts.isPropertyDeclaration(member))
          return (
            !ts.isAutoAccessorPropertyDeclaration(member) &&
            !!member.initializer &&
            literalKey(member.initializer)
          );
        return (
          !!member.body &&
          member.parameters.every(
            (parameter) => !ts.getDecorators(parameter)?.length,
          )
        );
      });
      if (plain) return { statement: binding, record: binding };
      return;
    }
    const statement = binding.parent.parent;
    if (
      !isConstant(binding) ||
      !binding.initializer ||
      !ts.isIdentifier(binding.name) ||
      !ts.isVariableStatement(statement)
    )
      return;
    const record = this.recordValue(binding.initializer);
    if (ts.isObjectLiteralExpression(record)) {
      // Object.freeze is shallow. Only primitive literal entries remain
      // fixed even if another file imports and retains the table.
      const frozen =
        record !== unwrap(binding.initializer) &&
        record.properties.every(
          (member) =>
            ts.isPropertyAssignment(member) &&
            !ts.isComputedPropertyName(member.name) &&
            literalKey(member.initializer),
        );
      return { statement, record, frozen };
    }
  }

  private constantRecord(binding: KeySource) {
    if (this.keyRecords.has(binding)) return this.keyRecords.get(binding);
    // A computed member can itself refer to the same table.
    this.keyRecords.set(binding, undefined);
    const source = this.keySource(binding);
    if (!source) return;
    const { record, statement } = source;
    const table = this.keyTable(record);
    if (!table) return;
    const uses = this.localUses(binding);
    if (
      !source.frozen &&
      (!uses.every((ref) => this.keyRead(ref, table)) ||
        (statement.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.ExportKeyword,
        ) &&
          !this.readsDuringLoad(binding.getSourceFile(), uses)))
    )
      return;
    const result = { table, frozen: !!source.frozen };
    this.keyRecords.set(binding, result);
    return result;
  }

  resolveKey(input: ts.Expression): KeyValue | undefined {
    let expr = this.resolve(input, "binding");
    const path: string[] = [];
    if (ts.isIdentifier(expr)) {
      const declaration = this.symbol(expr)?.valueDeclaration;
      if (!declaration || !ts.isBindingElement(declaration)) return expr;
      const owner = declaration.parent.parent;
      if (ts.isParameter(owner)) return expr;
      if (
        !ts.isObjectBindingPattern(declaration.parent) ||
        !ts.isVariableDeclaration(owner) ||
        !owner.initializer ||
        !isConstant(owner) ||
        !ts.isIdentifier(declaration.name)
      )
        return;
      const key = propertyName(declaration.propertyName ?? declaration.name);
      if (key === undefined) return;
      path.push(key);
      expr = unwrap(owner.initializer);
    }
    while (
      ts.isPropertyAccessExpression(expr) ||
      ts.isElementAccessExpression(expr)
    ) {
      const name = memberName(expr);
      if (name === undefined) return;
      path.push(name);
      expr = unwrap(expr.expression);
    }
    if (!path.length) return this.recordValue(expr);
    let symbol = this.symbol(expr);
    // The first step in a namespace access selects an export. Apply the
    // same frozen-table rule as for a direct import, including re-exports.
    if (symbol?.valueDeclaration && ts.isSourceFile(symbol.valueDeclaration)) {
      const name = path.pop();
      const member = this.checker
        .getExportsOfModule(symbol)
        .find((entry) => entry.name === name);
      if (!member || member.declarations?.some(ts.isTypeOnlyExportDeclaration))
        return;
      symbol =
        member.flags & ts.SymbolFlags.Alias
          ? this.checker.getAliasedSymbol(member)
          : member;
    }
    const binding = symbol?.valueDeclaration;
    if (
      !binding ||
      !(
        ts.isVariableDeclaration(binding) ||
        ts.isClassDeclaration(binding) ||
        ts.isEnumDeclaration(binding)
      )
    )
      return;
    const record = this.constantRecord(binding);
    if (
      !record ||
      (!record.frozen && binding.getSourceFile() !== expr.getSourceFile())
    )
      return;
    let value: KeyTable | KeyValue | undefined = record.table;
    for (const name of path.reverse()) {
      if (!value || !("record" in value) || value.exposed) return;
      value = value.fields.get(name);
    }
    return value && "record" in value ? value.record : value;
  }

  // Enum members have no initializer that a write trace could follow. Return
  // the string only while every use of the enum keeps its members unchanged.
  enumMember(input: ts.Expression): { readonly text?: string } | undefined {
    const access = this.resolve(input, "binding");
    if (
      !(
        ts.isPropertyAccessExpression(access) ||
        ts.isElementAccessExpression(access)
      )
    )
      return;
    const owner = this.symbol(unwrap(access.expression))?.valueDeclaration;
    if (!owner || !ts.isEnumDeclaration(owner)) return;
    const value = this.resolveKey(access);
    return value && ts.isStringLiteralLike(value) ? { text: value.text } : {};
  }

  // A write trace needs the member access itself. Its initializer can be
  // only one of several values stored there during the module's lifetime.
  resolve(
    node: ts.Expression,
    mode: "value" | "binding" = "value",
  ): ts.Expression {
    const seen = new Set<ts.Expression>();
    let expression = unwrap(node);
    while (!seen.has(expression)) {
      seen.add(expression);
      const declaration = this.symbol(expression)?.valueDeclaration;
      if (!declaration) break;
      if (
        ts.isVariableDeclaration(declaration) &&
        isConstant(declaration) &&
        declaration.initializer
      )
        expression = unwrap(declaration.initializer);
      else if (mode === "value" && ts.isPropertyAssignment(declaration))
        expression = unwrap(declaration.initializer);
      else break;
    }
    return expression;
  }

  private importedFactory(
    file: ts.SourceFile,
    specifier: string,
    name: string,
    seen: Set<string>,
  ): string | undefined {
    const entry =
      this.packageImports.get(file.fileName)?.get(specifier) ?? specifier;
    if (
      /^document-model(?:\/|$)/.test(entry) ||
      entry === "@powerhousedao/shared/definition"
    )
      return name;
    const resolved = this.imports.get(file.fileName)?.get(specifier);
    if (!resolved) return;
    const key = JSON.stringify([resolved, name]);
    if (seen.has(key)) return;
    seen.add(key);
    const target = this.program.getSourceFile(resolved);
    if (!target) return;
    // An explicit local binding takes priority over export *, even when
    // the wildcard occurs first. Resolve its origin before trusting its name.
    const exports = this.checker.getSymbolAtLocation(target)?.exports;
    const direct = exports?.get(ts.escapeLeadingUnderscores(name));
    if (direct) {
      const declaration = direct.declarations?.[0];
      if (!declaration) return;
      if (ts.isExportSpecifier(declaration)) {
        const statement = declaration.parent.parent;
        if (declaration.isTypeOnly || statement.isTypeOnly) return;
        const original = declaration.propertyName ?? declaration.name;
        const source = statement.moduleSpecifier;
        if (source && ts.isStringLiteral(source))
          return this.importedFactory(target, source.text, original.text, seen);
        const local =
          this.checker.getExportSpecifierLocalTargetSymbol(declaration)
            ?.declarations?.[0];
        if (
          local &&
          (ts.isImportSpecifier(local) ||
            ts.isVariableDeclaration(local) ||
            ts.isBindingElement(local)) &&
          ts.isIdentifier(local.name)
        )
          return this.factory(local.name, seen);
      }
      if (
        (ts.isVariableDeclaration(declaration) ||
          ts.isBindingElement(declaration)) &&
        ts.isIdentifier(declaration.name)
      )
        return this.factory(declaration.name, seen);
      if (ts.isExportAssignment(declaration))
        return this.factory(declaration.expression, seen);
      return;
    }
    for (const statement of target.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        statement.isTypeOnly ||
        statement.exportClause
      )
        continue;
      const source = statement.moduleSpecifier;
      if (source && ts.isStringLiteral(source)) {
        const found = this.importedFactory(target, source.text, name, seen);
        if (found) return found;
      }
    }
  }

  bindingKey(element: ts.BindingElement, position?: number) {
    const pattern = element.parent;
    if (ts.isArrayBindingPattern(pattern))
      return String(position ?? pattern.elements.indexOf(element));
    const name =
      element.propertyName ??
      (ts.isIdentifier(element.name) ? element.name : undefined);
    return name && this.keyName(name);
  }

  bindingPath(decl?: ts.Declaration) {
    if (!decl || !ts.isBindingElement(decl)) return;
    const keys: string[] = [];
    let current: ts.Node = decl;
    while (ts.isBindingElement(current)) {
      if (current.dotDotDotToken) return;
      const key = this.bindingKey(current);
      if (key === undefined) return;
      keys.push(key);
      current = current.parent.parent;
    }
    if (ts.isVariableDeclaration(current) || ts.isParameter(current))
      return { owner: current, keys: keys.reverse() };
  }

  destructuredMember(decl?: ts.Declaration) {
    const path = this.bindingPath(decl);
    if (
      !path ||
      !ts.isVariableDeclaration(path.owner) ||
      !isConstant(path.owner) ||
      !path.owner.initializer
    )
      return;
    return { receiver: path.owner.initializer, keys: path.keys };
  }

  select(input: ts.Expression, key: string) {
    const collection = this.resolve(input);
    if (ts.isArrayLiteralExpression(collection)) {
      const index = Number(key);
      return String(index) === key && Number.isInteger(index) && index >= 0
        ? collection.elements[index]
        : undefined;
    }
    const field = this.option(collection, key);
    return field && !ts.isMethodDeclaration(field) ? field : undefined;
  }

  memberAccess(expression: ts.Expression) {
    if (ts.isPropertyAccessExpression(expression))
      return { receiver: expression.expression, key: expression.name.text };
    if (ts.isElementAccessExpression(expression))
      return {
        receiver: expression.expression,
        key: this.keyLiteral(expression.argumentExpression)?.text,
      };
    if (ts.isIdentifier(expression)) {
      const member = this.destructuredMember(
        this.symbol(expression)?.valueDeclaration,
      );
      if (member?.keys.length === 1)
        return { receiver: member.receiver, key: member.keys[0] };
    }
  }

  factory(node: ts.Expression, seen = new Set<string>()): string | undefined {
    const expr = this.resolve(node);
    const decl = this.binding(expr)?.declarations?.[0];
    if (decl && ts.isImportSpecifier(decl) && !decl.isTypeOnly) {
      const parent = decl.parent.parent.parent;
      if (
        ts.isImportDeclaration(parent) &&
        !parent.importClause?.isTypeOnly &&
        ts.isStringLiteral(parent.moduleSpecifier)
      )
        return this.importedFactory(
          parent.getSourceFile(),
          parent.moduleSpecifier.text,
          (decl.propertyName ?? decl.name).text,
          seen,
        );
    }
    const member = this.destructuredMember(decl);
    if (member?.keys.length === 1)
      return this.namespace(member.receiver)?.(member.keys[0]!, seen);
    if (
      ts.isPropertyAccessExpression(expr) ||
      ts.isElementAccessExpression(expr)
    ) {
      const name = memberName(expr);
      if (name) return this.namespace(expr.expression)?.(name, seen);
    }
  }

  namespace(input: ts.Expression) {
    const value = this.resolve(input);
    let binding = this.binding(value);
    let ns = binding?.declarations?.[0];
    const visited = new Set<ts.Symbol>();
    while (
      binding &&
      ns &&
      (ts.isImportSpecifier(ns) || ts.isExportSpecifier(ns))
    ) {
      if (
        visited.has(binding) ||
        ns.isTypeOnly ||
        ns.parent.parent.isTypeOnly ||
        !(binding.flags & ts.SymbolFlags.Alias)
      )
        return;
      visited.add(binding);
      binding = this.checker.getImmediateAliasedSymbol(binding);
      ns = binding?.declarations?.[0];
    }
    let source: ts.StringLiteralLike | undefined;
    if (ns && ts.isNamespaceImport(ns)) {
      const parent = ns.parent.parent;
      if (
        ts.isImportDeclaration(parent) &&
        !parent.importClause?.isTypeOnly &&
        ts.isStringLiteral(parent.moduleSpecifier)
      )
        source = parent.moduleSpecifier;
    } else if (ns && ts.isNamespaceExport(ns)) {
      const statement = ns.parent;
      if (
        !statement.isTypeOnly &&
        statement.moduleSpecifier &&
        ts.isStringLiteral(statement.moduleSpecifier)
      )
        source = statement.moduleSpecifier;
    } else if (ts.isAwaitExpression(value)) {
      const call = this.resolve(value.expression);
      if (
        ts.isCallExpression(call) &&
        call.expression.kind === ts.SyntaxKind.ImportKeyword
      ) {
        const specifier = call.arguments.at(0);
        if (specifier && ts.isStringLiteralLike(specifier)) source = specifier;
      }
    }
    if (!source) return;
    const file = source.getSourceFile();
    const specifier = source.text;
    return (name: string, seen = new Set<string>()) =>
      this.importedFactory(file, specifier, name, seen);
  }

  exported(file: ts.SourceFile): ReadonlyMap<string, ts.Expression> {
    let bindings = this.exports.get(file);
    if (bindings) return bindings;
    bindings = new Map();
    this.exports.set(file, bindings);
    const symbol = this.checker.getSymbolAtLocation(file);
    if (symbol)
      for (const member of this.checker.getExportsOfModule(symbol)) {
        if (member.declarations?.some(ts.isTypeOnlyExportDeclaration)) continue;
        const target =
          member.flags & ts.SymbolFlags.Alias
            ? this.checker.getAliasedSymbol(member)
            : member;
        const declaration = target.valueDeclaration;
        if (
          declaration &&
          ts.isVariableDeclaration(declaration) &&
          declaration.initializer
        )
          bindings.set(member.name, this.resolve(declaration.initializer));
        else if (
          declaration &&
          ts.isBindingElement(declaration) &&
          ts.isIdentifier(declaration.name)
        )
          bindings.set(member.name, declaration.name);
        else if (declaration && ts.isExportAssignment(declaration))
          bindings.set(member.name, this.resolve(declaration.expression));
      }
    return bindings;
  }

  option(
    input: ts.Expression | undefined,
    key: string,
    unresolved?: (node: ts.Node) => void,
    seen = new Set<ts.Expression>(),
  ): ts.Expression | ts.MethodDeclaration | undefined {
    if (!input) return;
    const object = this.resolve(input);
    if (seen.has(object)) return;
    if (!ts.isObjectLiteralExpression(object)) {
      unresolved?.(object);
      return;
    }
    seen.add(object);
    for (const member of [...object.properties].reverse()) {
      if (ts.isSpreadAssignment(member)) {
        const value = this.option(member.expression, key, unresolved, seen);
        if (value) return value;
        continue;
      }
      const name = this.keyName(member.name);
      if (name === undefined) unresolved?.(member.name);
      if (name !== key) continue;
      if (ts.isMethodDeclaration(member)) return member;
      if (ts.isPropertyAssignment(member))
        return this.resolve(member.initializer);
      if (ts.isShorthandPropertyAssignment(member))
        return this.resolve(member.name);
    }
  }

  evidence(): IndexSourceEvidence {
    const files = this.program
      .getSourceFiles()
      .filter((file) => pathWithin(this.root, file.fileName) !== null)
      .map((file) => ({
        specifier: packageSpecifier(this.root, file.fileName),
        digest: canonicalDigest(file.text),
      }))
      .sort((a, b) => compareCodeUnits(a.specifier, b.specifier));
    const packages = [...this.packages]
      .sort(([a], [b]) => compareCodeUnits(a, b))
      .map(([name, version]) => ({ name, version }));
    return { formatVersion: 1, files, packages };
  }
}
