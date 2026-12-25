import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { ts } from "ts-morph";

export function importDirectionViolations(
  root: string,
  overlay: ReadonlyMap<string, string> = new Map(),
): string[] {
  const read = (file: string) =>
    overlay.get(file) ?? readFileSync(file, "utf8");
  const walk = (dir: string): string[] => [
    ...(existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
          entry.isDirectory()
            ? walk(join(dir, entry.name))
            : /\.[mc]?[jt]sx?$/.test(entry.name)
              ? [join(dir, entry.name)]
              : [],
        )
      : []),
    ...[...overlay.keys()].filter(
      (file) => dirname(file) === dir && !existsSync(file),
    ),
  ];
  const isTest = (file: string) =>
    /\.(test|spec)\.[mc]?[jt]sx?$/.test(file) || /__tests__/.test(file);
  const posixPath = (file: string) => file.replaceAll("\\", "/");
  const rel = (file: string) => posixPath(relative(root, file));

  const dm = join(root, "packages/document-model/src");
  const shared = join(root, "packages/shared");
  const sharedModel = join(shared, "document-model") + sep;
  // The authoring kernel lives in shared; its tooling in document-model.
  const kernelRoots = ["definition", "scalars"].map((dir) => join(shared, dir));
  const inKernel = (file: string | undefined) =>
    file !== undefined && kernelRoots.some((dir) => file.startsWith(dir + sep));
  const ranks: Record<string, number> = {
    scalars: 0,
    kernel: 1,
    dsl: 2,
    compiler: 3,
    model: 4,
    subgraph: 4,
    runtime: 5,
    tooling: 6,
    entry: 7,
  };
  const siblings = new Set(["model", "subgraph"]);
  const layer = (file: string) => {
    if (inKernel(file)) {
      const parts = relative(shared, file).split(/[\\/]/);
      // definition/index.ts, kernel.ts and internal.ts, and scalars/index.ts.
      if (
        parts.length === 2 &&
        (parts[0] === "definition" || parts[1] === "index.ts")
      )
        return "entry";
      return parts[0] === "scalars" ? "scalars" : parts[1];
    }
    if (file.startsWith(join(dm, "definition", "tooling") + sep))
      return "tooling";
    // Only tooling is left in document-model: a kernel file added back here
    // has no layer.
    return file.startsWith(join(dm, "definition") + sep) ||
      file.startsWith(join(dm, "scalars") + sep)
      ? "unmapped"
      : "outside";
  };
  const externalAllowed: Record<string, RegExp> = {
    scalars: /^zod$/,
    kernel: /^$/,
    dsl: /^zod$/,
    compiler: /^(zod|change-case)$/,
    model: /^$/,
    subgraph: /^zod$/,
    runtime: /^zod$/,
    tooling:
      /^(node:.*|@powerhousedao\/shared(?:\/.*)?|graphql(?:\/.*)?|zod|remeda)$/,
    entry: /^$/,
  };
  const toolingSub = (file: string) => {
    const path = file.replaceAll("\\", "/");
    const nested =
      /packages\/document-model\/src\/definition\/tooling\/([^/]+)\//.exec(
        path,
      );
    if (nested) return nested[1];
    return /packages\/document-model\/src\/definition\/tooling\/[^/]+$/.test(
      path,
    )
      ? "root"
      : undefined;
  };
  const subRanks: Record<string, number> = {
    root: 0,
    graphql: 1,
    adapters: 2,
    report: 2,
    "schema-first": 2,
    check: 3,
    inspect: 3,
    release: 3,
    subgraph: 4,
    project: 5,
  };
  const cliRank = (file: string | undefined): [string, number] | undefined => {
    const match = /clis\/ph-cli\/src\/(.*)$/.exec(
      (file ?? "").replaceAll("\\", "/"),
    );
    if (!match) return undefined;
    const path = match[1];
    if (
      /^services\/package-build\/(pipeline\/|staging\/inventory\.ts$)/.test(
        path,
      )
    )
      return ["build-core", 0];
    if (
      /^services\/release\/(revision|approval|issuance|npm-args|scalar-bindings)\.ts$/.test(
        path,
      )
    )
      return ["release-pure", 0];
    if (/^services\/compiler-output\//.test(path))
      return ["compiler-output", 0];
    if (/^services\/package-build\/staging\//.test(path)) return ["staging", 1];
    if (/^services\/release\//.test(path)) return ["release", 1];
    if (/^services\/package-build\/steps\//.test(path)) return ["steps", 2];
    if (/^services\/(publish|model)\//.test(path))
      return [path.split("/")[1], 2];
    if (/^services\/(package-build\/run-build|build)\.ts$/.test(path))
      return ["run-build", 3];
    if (/^commands\//.test(path)) return ["commands", 4];
    return undefined;
  };
  const isCurrentForm = (path: string) =>
    (/^clis\/ph-cli\/src\//.test(path) ||
      /^packages\/codegen\/src\/.*(\/scaffold\/|definition-source)/.test(
        path,
      )) &&
    !/\/model-generation\.ts$|\/schema-first\//.test(path);
  const isFlagSwitch = (file: string) =>
    /\/(?:(?:model|subgraph)-generation\.ts|services\/generate-(?:document-model|subgraph)\.ts)$/.test(
      posixPath(file),
    );

  const generation = [
    ...walk(join(root, "packages/codegen/src")),
    ...walk(join(root, "clis/ph-cli/src")),
  ].filter((file) => !isTest(file));
  const generationSet = new Set(generation);
  const files = [
    ...walk(join(dm, "definition")),
    ...walk(join(dm, "scalars")),
    ...kernelRoots.flatMap(walk),
    ...generation,
  ];

  const compilerOptions = new Map<string | undefined, ts.CompilerOptions>();
  const host: ts.ModuleResolutionHost = {
    ...ts.sys,
    // TypeScript asks with "/" on Windows too; the overlay's keys use the
    // platform separator.
    fileExists: (file) => overlay.has(resolve(file)) || ts.sys.fileExists(file),
    readFile: (file) => overlay.get(resolve(file)) ?? ts.sys.readFile(file),
  };
  const resolveImport = (file: string, specifier: string) => {
    const configPath = ts.findConfigFile(dirname(file), (path) =>
      ts.sys.fileExists(path),
    );
    if (!compilerOptions.has(configPath)) {
      const config: unknown = configPath
        ? ts.readConfigFile(configPath, (path) => ts.sys.readFile(path)).config
        : {};
      compilerOptions.set(
        configPath,
        ts.parseJsonConfigFileContent(
          config,
          ts.sys,
          configPath ? dirname(configPath) : root,
        ).options,
      );
    }
    const resolved = ts.resolveModuleName(
      specifier,
      file,
      compilerOptions.get(configPath)!,
      host,
    ).resolvedModule?.resolvedFileName;
    // TypeScript answers with "/" on Windows too; the walked files use the
    // platform separator.
    return resolved === undefined ? undefined : resolve(resolved);
  };

  const errors: string[] = [];
  const fail = (file: string, specifier: string, why: string) =>
    errors.push(`${rel(file)} -> ${specifier}: ${why}`);
  const edges = new Map<string, Set<string>>();

  const specifierOf = (node: ts.Node): string | undefined => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      return node.moduleSpecifier.text;
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === "require")) &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    )
      return node.arguments[0].text;
    if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      ts.isStringLiteral(node.moduleReference.expression)
    )
      return node.moduleReference.expression.text;
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    )
      return node.argument.literal.text;
    return undefined;
  };
  const importedNames = (node: ts.Node) => {
    const bindings = ts.isImportDeclaration(node)
      ? node.importClause?.namedBindings
      : undefined;
    return bindings && ts.isNamedImports(bindings)
      ? bindings.elements.map(
          (element) => element.propertyName?.text ?? element.name.text,
        )
      : undefined;
  };

  const reexports = new Map<string, Map<string, string>>();
  /** Where each name a kernel file re-exports is declared. */
  const reexportsOf = (file: string): Map<string, string> => {
    const known = reexports.get(file);
    if (known) return known;
    const origins = new Map<string, string>();
    reexports.set(file, origins);
    const source = ts.createSourceFile(
      file,
      read(file),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const statement of source.statements) {
      if (
        !ts.isExportDeclaration(statement) ||
        !statement.moduleSpecifier ||
        !ts.isStringLiteral(statement.moduleSpecifier)
      )
        continue;
      const target = resolveImport(file, statement.moduleSpecifier.text);
      if (!inKernel(target)) continue;
      const behind = reexportsOf(target!);
      if (statement.exportClause && ts.isNamedExports(statement.exportClause))
        for (const element of statement.exportClause.elements)
          origins.set(
            element.name.text,
            behind.get(element.propertyName?.text ?? element.name.text) ??
              target!,
          );
      else for (const [name, origin] of behind) origins.set(name, origin);
    }
    return origins;
  };
  /**
   * The kernel files an import in tooling reaches. Tooling imports the
   * kernel through shared's entries, so each imported name is followed to
   * the file that declares it; an import that names nothing reaches the
   * entry itself.
   */
  const kernelFilesBehind = (node: ts.Node, target: string | undefined) => {
    if (!inKernel(target)) return [];
    const names =
      importedNames(node) ??
      (ts.isExportDeclaration(node) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
        ? node.exportClause.elements.map(
            (element) => element.propertyName?.text ?? element.name.text,
          )
        : undefined);
    if (!names) return [target!];
    const origins = reexportsOf(target!);
    return [...new Set(names.map((name) => origins.get(name) ?? target!))];
  };

  function checkImport(
    file: string,
    source: ts.SourceFile,
    node: ts.Node,
    specifier: string,
  ) {
    const target = resolveImport(file, specifier);
    const normalized = target?.replaceAll("\\", "/");
    const path = rel(file);
    if (
      specifier.startsWith(".") &&
      (target?.startsWith(dm) || inKernel(target))
    ) {
      if (!edges.has(file)) edges.set(file, new Set());
      edges.get(file)!.add(target!);
    }

    const from = layer(file);
    const reached = from === "tooling" ? kernelFilesBehind(node, target) : [];
    if (from !== "outside") {
      const tos =
        from === "tooling"
          ? reached.map(layer)
          : [target ? layer(target) : "outside"];
      for (const to of new Set(tos)) {
        if (to !== "outside" && ranks[to] > ranks[from])
          fail(file, specifier, `${from} cannot import ${to}`);
        if (from !== to && siblings.has(from) && siblings.has(to))
          fail(
            file,
            specifier,
            `${from} and ${to} are siblings; neither imports the other`,
          );
      }
      if (specifier === "change-case" && !path.endsWith("/compiler/naming.ts"))
        fail(file, specifier, "change-case belongs to naming only");
      if (from !== "tooling" && /^(node:|graphql$|ts-morph$)/.test(specifier))
        fail(file, specifier, "Node and heavy dependencies belong to tooling");
      if (from === "entry" && ts.isImportDeclaration(node) && !isTest(file))
        fail(file, specifier, "public entry is re-exports only");
      const clause = ts.isImportDeclaration(node)
        ? node.importClause
        : undefined;
      const typeOnly =
        clause?.isTypeOnly ||
        (clause?.namedBindings &&
          ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.every(
            (element) => element.isTypeOnly,
          )) ||
        (ts.isExportDeclaration(node) && node.isTypeOnly) ||
        ts.isImportTypeNode(node);
      if (!specifier.startsWith(".")) {
        if (
          !externalAllowed[from]?.test(specifier) &&
          // A test beside the kernel keeps the kernel's rules, plus its runner.
          !(specifier === "vitest" && isTest(file) && inKernel(file))
        )
          fail(file, specifier, "external import not allowed by layer");
        if (from === "subgraph" && specifier === "zod" && !typeOnly)
          fail(
            file,
            specifier,
            "subgraph imports zod types only; validators come from dsl/zod",
          );
      } else if (from !== "tooling" && !inKernel(target)) {
        if (!target?.startsWith(sharedModel))
          fail(
            file,
            specifier,
            "the kernel reaches only shared/document-model outside itself",
          );
        else if (!typeOnly) {
          if (from !== "runtime")
            fail(
              file,
              specifier,
              "lower layers import shared document-model types only",
            );
          else if (target === join(sharedModel, "index.ts"))
            fail(
              file,
              specifier,
              "runtime imports document-model values from their own files, never the barrel, so a model inside shared/document-model can import the kernel",
            );
        }
      }
    }

    if (generationSet.has(file)) {
      if (
        normalized?.includes("/packages/document-model/src/") ||
        inKernel(target)
      )
        fail(file, specifier, "use public document-model entrypoints");
      if (path.startsWith("packages/codegen/") && /ph-cli/.test(specifier))
        fail(file, specifier, "codegen cannot import CLI");
    }

    const fromSub = toolingSub(file);
    const toSub = normalized ? toolingSub(normalized) : undefined;
    if (fromSub && toSub) {
      if (!(fromSub in subRanks))
        fail(file, specifier, `unmapped tooling folder ${fromSub}`);
      else if (subRanks[toSub] > subRanks[fromSub])
        fail(
          file,
          specifier,
          `tooling/${fromSub} cannot import tooling/${toSub}`,
        );
    }
    if (fromSub && toSub === "release" && fromSub !== "release")
      fail(
        file,
        specifier,
        "only tooling/release imports tooling/release; check/ and inspect/ sit below it",
      );
    if (
      fromSub === "release" &&
      toSub !== undefined &&
      ["inspect", "project", "schema-first", "graphql"].includes(toSub)
    )
      fail(
        file,
        specifier,
        "tooling/release reads check types, report and adapters only",
      );

    const a = cliRank(file);
    const b = cliRank(normalized);
    if (a && b && b[1] > a[1])
      fail(
        file,
        specifier,
        `ph-cli ${a[0]} (rank ${a[1]}) cannot import ${b[0]} (rank ${b[1]})`,
      );
    if (
      a?.[0] === "publish" &&
      b &&
      ["steps", "run-build", "staging", "build-core", "model"].includes(b[0])
    )
      fail(file, specifier, "publish verifies through services/release only");
    if (
      a?.[0] === "model" &&
      b &&
      ["steps", "run-build", "staging", "build-core", "publish"].includes(b[0])
    )
      fail(
        file,
        specifier,
        "model reads the project and release; never the build or publish",
      );
    if (
      a?.[1] === 0 &&
      /^(node:)?(fs|fs\/promises|child_process|os)$/.test(specifier)
    )
      fail(
        file,
        specifier,
        "pure ph-cli module touches the filesystem or processes",
      );

    if (
      toSub === "schema-first" &&
      fromSub !== "schema-first" &&
      path !==
        "packages/document-model/src/definition/tooling/project/project-definitions.ts"
    )
      fail(
        file,
        specifier,
        "only tooling/project/project-definitions.ts may import tooling/schema-first",
      );
    if (
      normalized?.includes(
        "/packages/document-model/src/definition/tooling/subgraph/schema-first/",
      ) &&
      !path.startsWith(
        "packages/document-model/src/definition/tooling/subgraph/schema-first/",
      ) &&
      ![
        "packages/document-model/src/definition/tooling/subgraph/checks.ts",
        "packages/document-model/src/definition/tooling/subgraph/input.ts",
      ].includes(path)
    )
      fail(
        file,
        specifier,
        "only tooling/subgraph/checks.ts and input.ts reach the schema-first SDL reader",
      );
    const reachedLayers = new Set(reached.map(layer));
    if (
      fromSub !== undefined &&
      ["graphql", "report", "check", "inspect"].includes(fromSub) &&
      ["runtime", "model", "subgraph"].some((to) => reachedLayers.has(to))
    )
      fail(
        file,
        specifier,
        `tooling/${fromSub} reads normalized artifacts, not runtime/model/subgraph`,
      );
    if (
      ((fromSub !== undefined &&
        ["adapters", "schema-first", "subgraph"].includes(fromSub)) ||
        path.endsWith("/tooling/project/unregistered-definitions.ts")) &&
      ["runtime", "model"].some((to) => reachedLayers.has(to))
    )
      fail(
        file,
        specifier,
        `tooling/${fromSub} reads normalized artifacts, not runtime/model`,
      );
    if (
      fromSub === "release" &&
      [...reachedLayers].some((to) => to !== "kernel")
    )
      fail(file, specifier, "tooling/release reads the kernel only");
    for (const origin of reached) {
      if (fromSub === undefined || layer(origin) !== "subgraph") continue;
      const subgraphModule = relative(
        join(shared, "definition/subgraph"),
        origin,
      );
      if (fromSub !== "subgraph")
        fail(
          file,
          specifier,
          "only tooling/subgraph reads definition/subgraph",
        );
      else if (
        subgraphModule === "protocol.ts"
          ? !path.endsWith("/tooling/subgraph/read.ts")
          : subgraphModule !== "projection.ts"
      )
        fail(
          file,
          specifier,
          "tooling/subgraph reads classes through read.ts's protocol reader and projects with subgraph/projection.ts; it never builds or compiles a subgraph",
        );
    }
    // Reading schema-first SDL is the one edge from ph-cli code
    // into legacy code: `schemaFirstSource` of document-model's tooling,
    // from subgraphs.ts alone.
    const importText = node.getText(source);
    const readsSchemaFirstSdl =
      path !== "clis/ph-cli/src/services/model/subgraphs.ts" &&
      /\bschemaFirstSource\b/.test(importText);
    if (
      /^clis\/ph-cli\/src\/(commands\/model|services\/model\/)/.test(path) &&
      (specifier.includes("/schema-first") ||
        /adaptSchemaFirst/.test(importText) ||
        readsSchemaFirstSdl)
    )
      fail(file, specifier, "model commands read normalized artifacts only");

    const currentForm =
      isCurrentForm(path) ||
      /\/adapters\/document-model-source-adapter/.test(path);
    const names = importedNames(node);
    if (
      currentForm &&
      normalized &&
      /\/file-builders\/document-model\/(?!aggregates\.ts$|document-model-inventory\.ts$)/.test(
        normalized,
      )
    )
      fail(file, specifier, "the scaffold cannot import legacy model builders");
    if (
      currentForm &&
      normalized?.endsWith("/src/codegen/generate.ts") &&
      ts.isImportDeclaration(node)
    ) {
      const neutral = new Set([
        "generateAllApps",
        "generateAllPieces",
        "generateAllProcessors",
        "generateAllSubgraphs",
      ]);
      if (!names || names.some((name) => !neutral.has(name)))
        fail(
          file,
          specifier,
          "only neutral legacy generators may be imported by the scaffold",
        );
    }
    if (
      currentForm &&
      names?.some((name) => name.startsWith("adaptSchemaFirst"))
    )
      fail(
        file,
        specifier,
        "the scaffold cannot import legacy code through a barrel",
      );
    if (
      currentForm &&
      normalized &&
      (/\/schema-first\//.test(normalized) ||
        /\/templates\/document-editor\/editor\.ts$/.test(normalized))
    )
      fail(
        file,
        specifier,
        "the scaffold cannot import legacy-only implementation",
      );
    if (
      /\/adapters\/document-model-source-adapter/.test(path) &&
      normalized?.includes("/schema-first/")
    )
      fail(
        file,
        specifier,
        "the source adapter cannot import the legacy adapter",
      );
  }

  function checkNode(file: string, source: ts.SourceFile, node: ts.Node) {
    const specifier = specifierOf(node);
    if (specifier) checkImport(file, source, node, specifier);
    if (generationSet.has(file) && !isFlagSwitch(file)) {
      if (
        ts.isBindingElement(node) &&
        (node.propertyName?.getText(source) ?? node.name.getText(source)) ===
          "createAs"
      )
        fail(
          file,
          "createAs",
          "raw flag destructuring belongs to the package switch",
        );
      if (ts.isPropertyAccessExpression(node) && node.name.text === "createAs")
        fail(file, "createAs", "raw flag access belongs to the package switch");
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.endsWith("/generate.js") &&
      !posixPath(file).includes("/schema-first/")
    ) {
      const legacy = new Set([
        "generateDocumentModel",
        "generateAllDocumentModels",
        "generateEditor",
        "generateAllEditors",
        "generateAll",
        "generateFromFile",
      ]);
      if (importedNames(node)?.some((name) => legacy.has(name)))
        fail(
          file,
          node.moduleSpecifier.text,
          "legacy model/editor calls belong to schema-first boundary only",
        );
    }
    ts.forEachChild(node, (child) => checkNode(file, source, child));
  }

  for (const file of files) {
    if (layer(file) === "unmapped")
      errors.push(
        `${rel(file)}: unmapped definition layer; the kernel lives in packages/shared/definition and packages/shared/scalars`,
      );
    const source = ts.createSourceFile(
      file,
      read(file),
      ts.ScriptTarget.Latest,
      true,
    );
    checkNode(file, source, source);
  }

  const cycleIn = (
    graph: Map<string, Set<string>>,
    report: (cycle: string[]) => void,
  ) => {
    const state = new Map<string, 1 | 2>();
    const stack: string[] = [];
    const visit = (file: string) => {
      state.set(file, 1);
      stack.push(file);
      for (const next of graph.get(file) ?? []) {
        if (state.get(next) === 1)
          report([...stack.slice(stack.indexOf(next)), next].map(rel));
        else if (!state.has(next)) visit(next);
      }
      stack.pop();
      state.set(file, 2);
    };
    for (const file of graph.keys()) if (!state.has(file)) visit(file);
  };
  cycleIn(edges, (cycle) => errors.push(`cycle: ${cycle.join(" -> ")}`));

  const hosts = [
    "packages/reactor-api/src",
    "packages/reactor-mcp/src",
    "packages/reactor-browser/src",
    "packages/reactor-drive/src",
    "packages/reactor/src",
    "packages/reactor-workflow/src",
    "packages/workflow/pieces",
    "packages/vetra/document-models",
    "packages/vetra/editors",
    "apps/switchboard/src",
  ]
    .flatMap((directory) => walk(join(root, directory)))
    .filter((file) => !isTest(file));
  const selectors: Record<string, Set<string>> = {
    inspectDocumentModelDefinition: new Set([
      "packages/reactor-api/src/graphql/document-model-schema/source.ts",
      "packages/reactor-mcp/src/tools/model-operations.ts",
    ]),
    projectDocumentModelGraphQL: new Set([
      "packages/reactor-api/src/graphql/document-model-schema/source.ts",
    ]),
  };
  const hostFlags =
    /\b(definitionSources|DEFAULT_AUTHORING_MODE|parseDefinitionSourcesConfig|authoringMode)\b|compatibility\.(identity|serialization)/;
  const structured = [
    "packages/reactor-api/src/graphql/document-model-schema/structured-projection.ts",
    "packages/reactor-api/src/graphql/document-model-schema/package-scalars.ts",
  ];
  for (const file of hosts) {
    const path = rel(file);
    const text = read(file);
    for (const [name, allowed] of Object.entries(selectors))
      if (new RegExp(`\\b${name}\\b`).test(text) && !allowed.has(path))
        errors.push(
          `${path}: names ${name}; only ${[...allowed].join(", ")} selects native vs stored`,
        );
    const flag = hostFlags.exec(text);
    if (flag)
      errors.push(
        `${path}: reads ${flag[0]}; hosts choose the path from inspectDocumentModelDefinition, never from an authoring flag`,
      );
    if (/document-model\/(src|dist)\//.test(text))
      errors.push(`${path}: deep document-model path`);
    if (
      /(@powerhousedao\/shared|["'`](\.\.?\/)+(.*\/)?shared)\/(definition|scalars)[/"'`]/.test(
        text,
      )
    )
      errors.push(
        `${path}: imports the kernel from shared; import document-model or document-model/scalars`,
      );
    if (
      structured.includes(path) &&
      /\bspecifications\b|\.state\.\w+\.schema\b|parseSdl\s*\(/.test(text)
    )
      errors.push(`${path}: the structured path reads the stored model's SDL`);
  }

  const modeFlags =
    /\b(DEFAULT_AUTHORING_MODE|parseDefinitionSourcesConfig|authoringMode)\b|sourceSet\.mode|compatibility\.(identity|serialization)/;
  for (const dir of ["package-build", "release", "publish"])
    for (const file of walk(join(root, "clis/ph-cli/src/services", dir))) {
      const flag = modeFlags.exec(read(file));
      if (flag)
        errors.push(
          `${rel(file)}: reads ${flag[0]}; build, release and publish never branch on authoring mode`,
        );
    }

  const roots = ["clis/ph-cli/src", "packages/reactor-api/src"].map((dir) =>
    join(root, dir),
  );
  const edgeFiles = roots
    .flatMap(walk)
    .filter((file) => !isTest(file) && !/\.d\.[mc]?ts$/.test(file));
  const valueGraph = new Map<string, Set<string>>();
  for (const file of edgeFiles) {
    const source = ts.createSourceFile(
      file,
      read(file),
      ts.ScriptTarget.Latest,
      true,
    );
    const visit = (node: ts.Node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier) &&
        !(ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) &&
        !(ts.isExportDeclaration(node) && node.isTypeOnly) &&
        node.moduleSpecifier.text.startsWith(".")
      ) {
        const target = resolveImport(file, node.moduleSpecifier.text);
        if (target && roots.some((dir) => target.startsWith(dir + sep))) {
          if (!valueGraph.has(file)) valueGraph.set(file, new Set());
          valueGraph.get(file)!.add(target);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  const governed =
    /clis\/ph-cli\/src\/services\/(package-build|release|model)\/|clis\/ph-cli\/src\/services\/build\.ts|packages\/reactor-api\/src\/packages\/host-validation\.ts|graphql\/document-model-schema\//;
  const seen = new Set<string>();
  cycleIn(valueGraph, (cycle) => {
    const key = [...cycle.slice(0, -1)].sort().join("|");
    if (seen.has(key)) return;
    seen.add(key);
    const line = cycle.join(" -> ");
    if (governed.test(line))
      errors.push(`cycle (static, value imports): ${line}`);
  });

  const pure =
    /^clis\/ph-cli\/src\/services\/(package-build\/pipeline\/|package-build\/staging\/(inventory|compiler-output)\.ts$|release\/(revision|approval|issuance|npm-args|scalar-bindings)\.ts$|compiler-output\/)/;
  for (const file of edgeFiles) {
    if (!pure.test(rel(file))) continue;
    const code = read(file).replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "");
    if (/\bprocess\s*\.|from\s+["'](node:)?process["']/.test(code))
      errors.push(`${rel(file)}: pure module reads process state`);
  }

  return errors;
}
