import { realpathSync } from "node:fs";
import { basename, join, posix, relative } from "node:path";
import { ts } from "ts-morph";
import { packageModuleTargets } from "./package-module-targets.js";
import { readProjectFiles, toPosix } from "./project-files.js";

const CODE_FILE = /\.[cm]?[jt]sx?$/;

/**
 * How a file uses a string: in an import or export declaration, an
 * `import()`, a `require`, a test runner's mock, or anything else.
 */
export type ReferenceKind =
  | "import"
  | "export"
  | "dynamic-import"
  | "require"
  | "mock"
  | "other";

export type ProjectModuleReference = {
  readonly file: string;
  readonly specifier: string;
  /** Each use of the string in the file, by its 1-based line. */
  readonly uses: readonly {
    readonly kind: ReferenceKind;
    readonly line: number;
  }[];
  /**
   * Some use of the specifier reads the module whole: a namespace import,
   * `export *`, or any use outside an import or export declaration, such as
   * a dynamic import.
   */
  readonly whole: boolean;
  readonly targets: readonly {
    readonly path: string;
    readonly throughPackage: boolean;
  }[];
};

/** Static module targets, including every package condition and redirected subpath. */
export function projectModuleReferences(
  projectDir: string,
): readonly ProjectModuleReference[] {
  const root = realpathSync(projectDir);
  const configPath = ts.findConfigFile(root, (file) => ts.sys.fileExists(file));
  const configured =
    configPath === undefined
      ? undefined
      : ts.getParsedCommandLineOfConfigFile(
          configPath,
          {},
          {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
              throw new Error(
                ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
              );
            },
          },
        );
  const options: ts.CompilerOptions = {
    ...configured?.options,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    resolvePackageJsonImports: true,
    resolvePackageJsonExports: true,
  };
  const resolutions = new Map<
    string,
    {
      file: string | undefined;
      packages: readonly string[];
    }
  >();
  const contents = new Map<string, string | undefined>();
  const packageTargets = packageModuleTargets(root);
  const references: ProjectModuleReference[] = [];
  for (const [sourcePath, bytes] of readProjectFiles(root, CODE_FILE)) {
    const source = ts.createSourceFile(
      sourcePath,
      bytes.toString("utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    /** Each literal, whether some use of it reads the module whole, and its uses. */
    const literals = new Map<
      string,
      { whole: boolean; uses: { kind: ReferenceKind; line: number }[] }
    >();
    const visit = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node)) {
        const entry = literals.get(node.text) ?? { whole: false, uses: [] };
        entry.whole = entry.whole || readsWhole(node);
        entry.uses.push({
          kind: referenceKind(node),
          line:
            source.getLineAndCharacterOfPosition(node.getStart(source)).line +
            1,
        });
        literals.set(node.text, entry);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    for (const [literal, { whole, uses }] of literals) {
      const targets = new Map<string, boolean>();
      const requests = new Map<string, { from: string; named: string }>();
      const enqueue = (from: string, literal: string) => {
        const unqualified =
          literal.slice(0, 1) + literal.slice(1).split(/[?#]/, 1)[0];
        for (const named of new Set([literal, unqualified])) {
          requests.set(JSON.stringify([from, named]), { from, named });
          try {
            const decoded = decodeURIComponent(named);
            requests.set(JSON.stringify([from, decoded]), {
              from,
              named: decoded,
            });
          } catch {
            // Preserve literals that are not valid URL encodings as written.
          }
        }
      };
      enqueue(sourcePath, literal);
      for (const { from, named } of requests.values()) {
        const isRelative = /^\.{1,2}\//.test(named);
        const protect = (target: string, throughPackage = false) => {
          targets.set(target, throughPackage || targets.get(target) === true);
        };
        const protectPackageTarget = (target: string) => {
          protect(target, true);
          const stem = target.replace(CODE_FILE, "");
          for (const extension of [
            "ts",
            "tsx",
            "mts",
            "cts",
            "js",
            "jsx",
            "mjs",
            "cjs",
          ]) {
            protect(`${stem}.${extension}`, true);
            protect(`${stem}/index.${extension}`, true);
          }
        };
        const mapping = packageTargets.imports(from, named);
        for (const redirect of mapping.redirects) {
          enqueue(redirect.from, redirect.specifier);
        }
        for (const target of mapping.targets) {
          protectPackageTarget(target);
        }
        for (const mode of [
          ts.ModuleKind.ESNext,
          ts.ModuleKind.CommonJS,
        ] as const) {
          const key = JSON.stringify([posix.dirname(from), named, mode]);
          let resolution = resolutions.get(key);
          if (resolution === undefined) {
            const consulted = new Set<string>();
            const resolved = ts.resolveModuleName(
              named,
              join(root, from),
              options,
              {
                ...ts.sys,
                readFile: (file) => {
                  if (!contents.has(file))
                    contents.set(file, ts.sys.readFile(file));
                  const text = contents.get(file);
                  if (text !== undefined && basename(file) === "package.json")
                    consulted.add(file);
                  return text;
                },
              },
              undefined,
              undefined,
              mode,
            ).resolvedModule;
            resolution = {
              file: resolved?.resolvedFileName,
              packages: [...consulted],
            };
            resolutions.set(key, resolution);
          }
          if (resolution.file !== undefined) {
            protect(toPosix(relative(root, resolution.file)));
          }
          for (const file of resolution.packages) {
            for (const target of packageTargets.entries(file, named))
              protectPackageTarget(target);
          }
        }
        // Keep complete paths even when the project's resolver cannot load them.
        const paths = isRelative
          ? [posix.join(posix.dirname(from), named)]
          : [...named.matchAll(/subgraphs\//g)].map((match) =>
              named.slice(match.index),
            );
        for (const path of paths) {
          const target = path.replace(CODE_FILE, "");
          protect(`${target}.ts`);
          protect(`${target}/index.ts`);
        }
      }
      if (targets.size > 0) {
        references.push({
          file: sourcePath,
          specifier: literal,
          uses,
          whole,
          targets: [...targets].map(([path, throughPackage]) => ({
            path,
            throughPackage,
          })),
        });
      }
    }
  }
  return references;
}

/** Calls whose first argument names a module to load or mock, by the called name. */
const MOCK_CALLS =
  /^(?:mock|doMock|setMock|unmock|doUnmock|dontMock|importActual|importMock|requireActual|requireMock|createMockFromModule)$/;

/** How `literal` is used: as a module name, and by what, or as any other string. */
function referenceKind(literal: ts.StringLiteralLike): ReferenceKind {
  let node: ts.Node = literal;
  while (
    ts.isParenthesizedExpression(node.parent) ||
    ts.isAsExpression(node.parent) ||
    ts.isAwaitExpression(node.parent) ||
    ts.isSatisfiesExpression(node.parent) ||
    ts.isNonNullExpression(node.parent)
  ) {
    node = node.parent;
  }
  const parent = node.parent;
  if (ts.isImportDeclaration(parent) || ts.isExternalModuleReference(parent)) {
    return "import";
  }
  if (ts.isExportDeclaration(parent)) return "export";
  if (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) {
    return "import";
  }
  if (
    !ts.isCallExpression(parent) ||
    !parent.arguments.includes(node as ts.Expression)
  ) {
    return "other";
  }
  if (parent.expression.kind === ts.SyntaxKind.ImportKeyword) {
    return "dynamic-import";
  }
  const name = (expression: ts.Expression): string | undefined =>
    ts.isIdentifier(expression)
      ? expression.text
      : ts.isPropertyAccessExpression(expression)
        ? expression.name.text
        : undefined;
  let callee: ts.Expression = parent.expression;
  let first = parent.arguments[0] === node;
  // `createRequire(import.meta.url)("…")` loads its argument as require does.
  if (
    ts.isCallExpression(callee) &&
    name(callee.expression) === "createRequire"
  ) {
    return first ? "require" : "other";
  }
  // `vi.doMock.call(vi, "…")` passes the module after the receiver.
  if (
    ts.isPropertyAccessExpression(callee) &&
    (callee.name.text === "call" || callee.name.text === "apply")
  ) {
    callee = callee.expression;
    first = true;
  }
  const called = name(callee);
  if (!first || called === undefined) return "other";
  if (called === "require") return "require";
  return MOCK_CALLS.test(called) ? "mock" : "other";
}

/** Whether `literal` reads its module whole, rather than by named bindings. */
function readsWhole(literal: ts.StringLiteralLike): boolean {
  const parent = literal.parent;
  if (ts.isImportDeclaration(parent)) {
    const bindings = parent.importClause?.namedBindings;
    return bindings !== undefined && ts.isNamespaceImport(bindings);
  }
  if (ts.isExportDeclaration(parent)) {
    return (
      parent.exportClause === undefined ||
      ts.isNamespaceExport(parent.exportClause)
    );
  }
  return true;
}
