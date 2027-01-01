import { DOCUMENT_MODEL_ENTRY_FILES } from "@powerhousedao/shared/clis/definition-sources";
import { pathWithin } from "@powerhousedao/shared/clis/real-paths";
import {
  bindPackageIndex,
  indexId,
  validateIndexRestrictions,
  validatePackageIndex,
  ModelIndexError,
  permitsIndexDependency,
} from "@powerhousedao/shared/definition/internal";
import {
  canonicalJson,
  compareCodeUnits,
  snapshotRecord,
} from "@powerhousedao/shared/definition/kernel";
import type {
  DefinitionDiagnostic,
  DefinitionSource,
} from "@powerhousedao/shared/document-model";
import { pascalCase } from "change-case";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { NormalizedDocumentModelArtifact } from "../adapters/types.js";
import {
  readConfigObject,
  realModulePath,
  resolveDefinitionSources,
} from "../definition-source-resolution.js";
import { registrationSources } from "../model-sources.js";
import {
  containedPackageModule,
  type DefinitionSourceLoader,
} from "../definition-source-loader.js";
import type {
  DefinitionSourceLoadRequest,
  DefinitionSourceResolution,
  DefinitionSourceSelectionRequest,
  LoadedDefinitionSet,
} from "../definition-source-types.js";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import {
  authoredModelSource,
  isSourcePath,
  definitionPathStat,
  packageSpecifier,
} from "../model-directories.js";
import {
  INDEX_ENTRY,
  PACKAGE_SOURCE,
  compareIds,
  readPlan,
  restrictionSchema,
  type IndexDeclarations,
  type IndexSource,
} from "./contract.js";
import type { IndexAnalysis } from "./source-analysis.js";

type IndexLoad = {
  readonly indexDeclarations?: IndexDeclarations;
  readonly diagnostics: readonly DefinitionDiagnostic[];
  readonly sources: ReadonlyMap<string, DefinitionSource>;
  readonly models?: IndexAnalysis["models"];
};

export type IndexLoadRequest = DefinitionSourceLoadRequest & {
  readonly loader: DefinitionSourceLoader;
  readonly loaded: LoadedDefinitionSet;
  readonly artifacts: readonly NormalizedDocumentModelArtifact[];
  readonly importedFiles: (specifier: string) => readonly string[];
};

// Only the ambient ./indexes walk skips test and generated files. An explicit
// entry or runtime import may use those names, including a model named "gen".
const ignoredDirectory =
  /^(?:\.|__tests__$|tests?$|examples?$|fixtures?$|generated$|gen$|dist$|coverage$|node_modules$)/;
const ignoredFile = /\.(?:test|spec|stories|example|generated)\.[cm]?[jt]sx?$/;

function indexEntries(root: string) {
  const indexes = join(root, "indexes");
  const entries: DefinitionSource[] = [];
  let path = indexes;
  try {
    if (!definitionPathStat(indexes)?.isDirectory()) return { entries };
    for (const name of DOCUMENT_MODEL_ENTRY_FILES) {
      path = join(indexes, name);
      if (definitionPathStat(path)?.isFile())
        entries.push({ specifier: packageSpecifier(root, path) });
    }
    return { entries, directory: indexes };
  } catch {
    return {
      entries: [],
      diagnostic: toolingDiagnostics.create({
        code: "PH-CONFIG-SOURCE-INVALID",
        source: { specifier: packageSpecifier(root, path) },
        path: ["specifier"],
        message:
          "The index entry could not be resolved. Its exports cannot be determined.",
        repair:
          "Restore any missing link target or fix the path permissions and retry.",
      }),
    };
  }
}

function ambiguousEntry(
  entries: readonly DefinitionSource[],
  packageName: string,
) {
  return toolingDiagnostics.create({
    code: "PH-DM-INDEX-EXPORT",
    source: entries[0],
    definition: { kind: "package", key: packageName },
    path: ["indexes"],
    message:
      "Ambiguous index entry: " +
      entries.map(({ specifier }) => specifier).join(", ") +
      ".",
    repair:
      "Keep one authored entry in ./indexes and regenerate ./document-models.",
  });
}

/** Resolve local value imports for migration before installing dependencies or evaluating project code. */
export async function checkMigrationSourcePaths(
  request: DefinitionSourceSelectionRequest,
): Promise<readonly DefinitionDiagnostic[]> {
  const selection = resolveDefinitionSources(request);
  if (selection.status === "failed") return selection.diagnostics;
  const root = selection.packageRootIdentity;
  const { entries, diagnostic } = indexEntries(root);
  if (diagnostic) return [diagnostic];
  if (entries.length > 1) {
    const metadata = readConfigObject(join(root, "package.json"));
    const name = metadata.ok ? metadata.value.name : undefined;
    return [ambiguousEntry(entries, typeof name === "string" ? name : "")];
  }
  const roots = { packageRoot: root, packageRootIdentity: root };
  const files = new Set<string>();
  for (const source of [...selection.sourceSet.sources, ...entries]) {
    const result = containedPackageModule(roots, source.specifier);
    if (!result.ok) return [result.diagnostic];
    files.add(result.moduleIdentity);
  }
  if (!files.size && !selection.directories.length) return [];
  const { IndexSourceGraph } = await import("./source-graph.js");
  const diagnostics = new Map<string, DefinitionDiagnostic>();
  const graph = new IndexSourceGraph(root, [...files], (file, kind) => {
    // Helpers may import JSON or Vite assets. Check their location even
    // when the file itself cannot be a definition entry.
    const specifier = packageSpecifier(root, file);
    const checked = realModulePath(root, root, specifier);
    if (!checked.ok || pathWithin(root, file) === null) {
      const outside = checked.ok || checked.reason === "outside";
      diagnostics.set(
        specifier,
        toolingDiagnostics.create({
          code: outside
            ? "PH-CONFIG-SOURCE-OUTSIDE-PACKAGE"
            : "PH-CONFIG-SOURCE-INVALID",
          source: { specifier },
          path: ["specifier"],
          message: outside
            ? "The local import leaves the package root."
            : "The local import could not be resolved.",
          repair:
            "Keep runtime imports inside the package or use an installed dependency. For types alone, use import type or export type at the start of the declaration.",
        }),
      );
      return false;
    }
    if (kind === "asset" || !isSourcePath(root, file)) return false;
    files.add(checked.moduleIdentity);
    return true;
  });
  if (graph.configDiagnostic) return [graph.configDiagnostic];
  for (const reference of graph.missingImports) {
    const file = reference.getSourceFile();
    const source = graph.source(reference);
    const { line, character } = file.getLineAndCharacterOfPosition(
      reference.getStart(file),
    );
    diagnostics.set(
      source.specifier,
      toolingDiagnostics.create({
        code: "PH-CONFIG-SOURCE-INVALID",
        source,
        path: ["specifier"],
        message: `Cannot resolve the local import "${reference.text}" before migration (line ${line + 1}, column ${character + 1}).`,
        repair:
          "Restore the runtime file or fix the import path. For types alone, use import type or export type.",
      }),
    );
  }
  // The TypeScript host reports a locked file as absent even if stat succeeded.
  for (const file of files) {
    const source = graph.program.getSourceFile(file);
    const specifier = packageSpecifier(root, file);
    if (source) {
      const error = graph.program.getSyntacticDiagnostics(source).at(0);
      if (!error) continue;
      const { line, character } = source.getLineAndCharacterOfPosition(
        error.start,
      );
      diagnostics.set(
        specifier,
        toolingDiagnostics.create({
          code: "PH-CONFIG-SOURCE-INVALID",
          source: { specifier },
          path: ["specifier"],
          message: `Cannot parse this source before migration (TS${error.code}, line ${line + 1}, column ${character + 1}).`,
          repair:
            "Fix the syntax error in the model or index source and retry migration.",
        }),
      );
      continue;
    }
    diagnostics.set(
      specifier,
      toolingDiagnostics.create({
        code: "PH-CONFIG-SOURCE-INVALID",
        source: { specifier },
        path: ["specifier"],
        message:
          "The model or index source could not be read before migration.",
        repair:
          "Check that the file exists and is readable. Wait for other tools to release it, then retry.",
      }),
    );
  }
  if (diagnostics.size) return [...diagnostics.values()];
  const candidates = registrationSources(selection, files);
  if (candidates.diagnostics.length || !candidates.files.length)
    return candidates.diagnostics;
  const { checkModelRegistrations } = await import("./model-registration.js");
  return checkModelRegistrations(selection, candidates.files, graph);
}

function packageFiles(
  root: string,
  models: readonly DefinitionSource[],
  importedFiles: IndexLoadRequest["importedFiles"],
) {
  const { entries, directory, diagnostic } = indexEntries(root);
  if (diagnostic) return { entries, roots: [], diagnostic };
  const roots = new Set<string>();
  const add = (file: string) => {
    if (authoredModelSource(root, file)) roots.add(realpathSync.native(file));
  };
  for (const { specifier } of models) {
    add(join(root, specifier));
    for (const file of importedFiles(specifier)) add(file);
  }
  const visited = new Set<string>();
  function tree(directory: string) {
    const path = realpathSync.native(directory);
    if (visited.has(path) || pathWithin(root, path) === null) return;
    visited.add(path);
    for (const name of readdirSync(directory).sort(compareCodeUnits)) {
      if (ignoredDirectory.test(name) || ignoredFile.test(name)) continue;
      const file = join(directory, name);
      const stat = statSync(file, { throwIfNoEntry: false });
      if (stat?.isDirectory()) tree(file);
      else if (stat?.isFile()) add(file);
    }
  }
  if (directory) tree(directory);
  for (const dir of ["", "subgraphs", "processors", "editors"]) {
    for (const name of DOCUMENT_MODEL_ENTRY_FILES) add(join(root, dir, name));
  }
  return { entries, roots: [...roots].sort(compareCodeUnits) };
}

const empty = (): IndexLoad => ({ diagnostics: [], sources: new Map() });

export async function hasManagedIndexSources(
  selection: DefinitionSourceResolution,
) {
  const root = realpathSync.native(selection.packageRoot);
  const barrel = join(root, "document-models", "index.ts");
  if (
    existsSync(barrel) &&
    /\b(?:packageIndexSource|indexSelectorPrograms)\b/.test(
      readFileSync(barrel, "utf8"),
    )
  )
    return true;
  const { entries, roots, diagnostic } = packageFiles(
    root,
    selection.sourceSet.sources,
    () => [],
  );
  if (diagnostic || entries.length !== 0) return true;
  if (!roots.length) return false;
  const { analyzeIndexSources } = await import("./source-analysis.js");
  const analysis = analyzeIndexSources({
    root,
    roots,
    packageName: "",
    authored: (file) => authoredModelSource(root, file),
  });
  return (
    analysis.packages.length > 0 ||
    analysis.models.some((m) => m.names.length) ||
    analysis.diagnostics.length > 0
  );
}

function packageExportDiagnostic(
  source: DefinitionSource,
  packageName: string,
  message: string,
  name?: string,
): DefinitionDiagnostic {
  return toolingDiagnostics.create({
    code: "PH-DM-INDEX-EXPORT",
    source,
    definition: { kind: "package", key: packageName },
    path: name ? ["indexes", name] : ["indexes"],
    message,
    repair: `Export ${name ?? "each plan"} by its declared name from ${INDEX_ENTRY}, then regenerate ./document-models.`,
  });
}

export function modelIndexExportName(
  artifact: Pick<NormalizedDocumentModelArtifact, "definition" | "version">,
) {
  return `${pascalCase(artifact.definition.model.name)}V${artifact.version}`;
}

function readRestrictions(
  value: unknown,
  source: DefinitionSource,
  packageName: string,
  diagnostics: DefinitionDiagnostic[],
) {
  let data: unknown;
  try {
    data = JSON.parse(canonicalJson(value));
  } catch {
    data = undefined;
  }
  const result = z.array(restrictionSchema).safeParse(data);
  if (result.success) return result.data;
  diagnostics.push(
    toolingDiagnostics.create({
      code: "PH-DM-INDEX-ACCESS",
      source,
      definition: { kind: "package", key: packageName },
      path: [
        "indexRestrictions",
        ...result.error.issues[0].path.map((key) =>
          typeof key === "number" ? key : String(key),
        ),
      ],
      message:
        "A restriction must name an exact document type, version and array of denied descriptor paths.",
      repair:
        "Export indexRestrictions as an array of {documentType, version, deny} records with one segment string per path component.",
    }),
  );
  return [];
}

// A computed name can change before evaluation. Report that write instead of
// inferring a second error from the missing key. Keep other versions independent.
function unresolvedModelKeys(
  analysis: IndexAnalysis,
  artifact: NormalizedDocumentModelArtifact,
): boolean {
  return analysis.diagnostics.some(
    ({ code, severity, definition, path }) =>
      code === "PH-DM-INDEX-REFERENCE" &&
      severity === "error" &&
      definition?.kind === "document-model" &&
      definition.key === artifact.documentType &&
      definition.version === artifact.version &&
      path.length === 2 &&
      path[0] === "version" &&
      path[1] === "indexes",
  );
}

function declaringSource(
  analysis: IndexAnalysis,
  artifact: NormalizedDocumentModelArtifact,
  name: string,
): DefinitionSource | undefined {
  const candidates = analysis.models.filter(
    (item) =>
      (!item.documentType || item.documentType === artifact.documentType) &&
      (item.version === undefined || item.version === artifact.version) &&
      (item.names.length === 0 || item.names.includes(name)),
  );
  if (candidates.length === 1) return candidates[0].source;
  return candidates.find(
    (candidate) => candidate.source.specifier === artifact.source.specifier,
  )?.source;
}

export function locateIndexDiagnostic(
  diagnostic: DefinitionDiagnostic,
  load: IndexLoad,
): DefinitionDiagnostic {
  if (!diagnostic.code.startsWith("PH-DM-INDEX-") || !load.sources.size)
    return diagnostic;
  const { definition } = diagnostic;
  const names = diagnostic.path.filter(
    (part): part is string => typeof part === "string",
  );
  const leaf = names.at(-1);
  if (diagnostic.code === "PH-DM-INDEX-PATH" && leaf) {
    const locations = (load.models ?? [])
      .filter(
        (m) =>
          !definition ||
          (definition.key === m.documentType &&
            (!definition.version || definition.version === m.version)),
      )
      .flatMap((m) =>
        (m.references.get(leaf) ?? []).map((path) => ({ path, model: m })),
      );
    if (locations.length === 1) {
      const { path, model } = locations[0];
      return {
        ...diagnostic,
        path,
        source: model.source,
        received: leaf,
        ...(model.documentType && {
          definition: {
            kind: "document-model",
            key: model.documentType,
            version: model.version,
          },
        }),
      };
    }
  }
  const candidates = [...load.sources].filter(([key]) => {
    const [type, version, name] = JSON.parse(key) as [
      string,
      number | null,
      string,
    ];
    if (
      definition?.kind === "document-model" &&
      (type !== definition.key ||
        (definition.version !== undefined && definition.version !== version))
    )
      return false;
    return names.includes(name) || load.sources.size === 1;
  });
  if (candidates.length !== 1) return diagnostic;
  const [key, source] = candidates[0];
  const [type, version, name] = JSON.parse(key) as [
    string,
    number | null,
    string,
  ];
  const index = diagnostic.path.indexOf("indexes");
  return {
    ...diagnostic,
    source,
    definition:
      version === null
        ? { kind: "package", key: type }
        : { kind: "document-model", key: type, version },
    path:
      index >= 0
        ? diagnostic.path
        : [
            ...(version === null ? [] : ["version"]),
            "indexes",
            name,
            ...diagnostic.path,
          ],
  };
}

export async function loadIndexDeclarations(
  request: IndexLoadRequest,
): Promise<IndexLoad & { readonly graph?: IndexAnalysis["graph"] }> {
  const { loaded, artifacts, loader, importedFiles, ...load } = request;
  if (
    loaded.documentModelsDir === undefined ||
    loaded.diagnostics.some(
      (d) => d.phase === "configuration" && d.severity === "error",
    )
  )
    return empty();
  const root = realpathSync.native(loaded.packageRoot);
  const { entries, roots, diagnostic } = packageFiles(
    root,
    loaded.sourceSet.sources,
    importedFiles,
  );
  if (diagnostic) return { ...empty(), diagnostics: [diagnostic] };
  const hasIndexes = artifacts.some(
    (a) => Object.keys(a.indexes ?? {}).length > 0,
  );
  if (
    !entries.length &&
    !hasIndexes &&
    !loaded.diagnostics.some((d) => d.code.startsWith("PH-DM-INDEX-")) &&
    !roots.some((file) =>
      /\b(?:defineIndex|indexRestrictions|indexes)\b|(?:from|import)\s*["'][.#]/.test(
        readFileSync(file, "utf8"),
      ),
    )
  )
    return empty();
  const metadata = readConfigObject(join(root, "package.json"));
  const pkg = metadata.ok ? metadata.value : {};
  const packageName =
    typeof pkg.name === "string" && pkg.name.trim() ? pkg.name : "";
  const diagnostics: DefinitionDiagnostic[] = [];
  if (entries.length > 1) {
    diagnostics.push(ambiguousEntry(entries, packageName));
    return { ...empty(), diagnostics };
  }
  const entry = entries.at(0);
  const { analyzeIndexSources } = await import("./source-analysis.js");
  const analysis = analyzeIndexSources({
    root,
    roots,
    entry,
    packageName,
    authored: (file) => authoredModelSource(root, file),
  });
  if (analysis.graph.configDiagnostic)
    return { ...empty(), diagnostics: [analysis.graph.configDiagnostic] };
  const sources = new Map<string, DefinitionSource>();
  for (const item of analysis.models)
    for (const name of item.names) {
      if (item.documentType && item.version)
        sources.set(
          JSON.stringify([item.documentType, item.version, name]),
          item.source,
        );
    }
  for (const item of analysis.packages)
    sources.set(JSON.stringify([packageName, null, item.name]), item.source);
  diagnostics.push(...analysis.diagnostics);
  const plans: IndexSource[] = [];
  for (const artifact of artifacts)
    for (const plan of Object.values(artifact.indexes ?? {})) {
      const declaration = declaringSource(analysis, artifact, plan.name);
      if (!declaration && !unresolvedModelKeys(analysis, artifact))
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-EXPORT",
            source: artifact.source,
            definition: {
              kind: "document-model",
              key: artifact.documentType,
              version: artifact.version,
            },
            path: ["version", "indexes", plan.name],
            message: `Cannot locate the declaration of ${plan.name} in the authored model graph.`,
            repair: `Declare ${plan.name} in the indexes callback of the model's version. Export the unmodified materialized version from its family entry.`,
          }),
        );
      plans.push({
        id: indexId(plan),
        declaration: declaration ?? artifact.source,
        plan,
      });
    }
  if (
    !loaded.diagnostics.some((issue) => issue.severity === "error") &&
    !diagnostics.some((issue) => issue.severity === "error")
  ) {
    for (const declaration of analysis.models) {
      for (const name of declaration.names) {
        if (
          plans.some(
            ({ plan }) =>
              plan.name === name &&
              (declaration.documentType === undefined ||
                declaration.documentType === plan.documentType) &&
              (declaration.version === undefined ||
                declaration.version === plan.version),
          )
        )
          continue;
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-EXPORT",
            source: declaration.source,
            ...(declaration.documentType && {
              definition: {
                kind: "document-model",
                key: declaration.documentType,
                version: declaration.version,
              },
            }),
            path: ["version", "indexes", name],
            message: `The authored model index ${name} is missing from every served version of its declaring model.`,
            repair:
              "Export the unmodified materialized version from the model's authored family entry and regenerate ./document-models.",
          }),
        );
      }
    }
  }
  let restrictions: IndexDeclarations["restrictions"] = [];
  let exportsRestrictions = false;
  if (entry && !diagnostics.some((d) => d.severity === "error")) {
    const result = await loader.importPackageModule({
      ...load,
      specifier: entry.specifier,
    });
    if (!result.ok) {
      diagnostics.push(
        ...result.diagnostics.map((d) =>
          locateIndexDiagnostic(d, { sources, diagnostics }),
        ),
      );
    } else {
      const namespace = result.namespace;
      const taken = new Set([
        "indexes",
        "indexRestrictions",
        "indexSelectorPrograms",
        "documentModels",
        "upgradeManifests",
        ...artifacts.map(modelIndexExportName),
      ]);
      for (const [name, value] of Object.entries(namespace).sort(([a], [b]) =>
        compareCodeUnits(a, b),
      )) {
        const source = { ...entry, exportPath: [name] };
        if (name === "indexRestrictions") {
          exportsRestrictions = true;
          restrictions = readRestrictions(
            value,
            source,
            packageName,
            diagnostics,
          );
          continue;
        }
        const declared = analysis.packages.find((item) => item.name === name);
        const shape = snapshotRecord(value, undefined, []);
        if (
          !declared &&
          name !== "indexes" &&
          (!shape.ok || shape.value.source !== "package")
        )
          continue;
        const plan = readPlan(value);
        if (
          !plan ||
          plan.source !== "package" ||
          plan.name !== name ||
          taken.has(name) ||
          (plan.packageName !== undefined &&
            plan.packageName !== packageName) ||
          !declared
        ) {
          diagnostics.push(
            packageExportDiagnostic(
              source,
              packageName,
              `Export ${name} must be a uniquely named defineIndex declaration belonging to ${packageName} and cannot collide with a generated symbol.`,
              name,
            ),
          );
          continue;
        }
        if (!packageName) continue;
        try {
          validatePackageIndex(plan);
        } catch (error) {
          diagnostics.push(
            toolingDiagnostics.create({
              code:
                error instanceof ModelIndexError
                  ? error.code
                  : "PH-DM-INDEX-SOURCE",
              source: declared.source,
              definition: { kind: "package", key: packageName },
              path: [
                "indexes",
                name,
                ...(error instanceof ModelIndexError ? error.path : []),
              ],
              message:
                error instanceof ModelIndexError
                  ? error.message
                  : `The package plan for ${name} is incomplete.`,
              repair:
                "Recompile the plan from the declared source versions and export it unchanged.",
            }),
          );
          continue;
        }
        const bound = bindPackageIndex(packageName, plan);
        plans.push({
          id: indexId(bound),
          declaration: declared.source,
          plan: bound,
          latestAliases: declared.latestAliases,
        });
      }
      for (const item of analysis.packages)
        if (!Object.hasOwn(namespace, item.name)) {
          diagnostics.push(
            packageExportDiagnostic(
              item.source,
              packageName,
              `The runtime entry omits ${item.name}.`,
              item.name,
            ),
          );
        }
    }
  }
  if (
    !plans.length &&
    !exportsRestrictions &&
    !analysis.packages.length &&
    !analysis.models.some((m) => m.names.length)
  )
    return { diagnostics, sources, graph: analysis.graph };
  if (!packageName) {
    diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-DM-INDEX-EXPORT",
        source: PACKAGE_SOURCE,
        path: ["name"],
        message: "Managed indexes need a package identity.",
        repair: "Give the package a nonempty name in package.json.",
      }),
    );
  }
  if (exportsRestrictions && entry) {
    try {
      validateIndexRestrictions(
        restrictions,
        artifacts.length ? artifacts : undefined,
      );
    } catch (error) {
      if (!(error instanceof ModelIndexError)) throw error;
      diagnostics.push(
        toolingDiagnostics.create({
          code: "PH-DM-INDEX-ACCESS",
          source: {
            specifier: entry.specifier,
            exportPath: ["indexRestrictions"],
          },
          definition: { kind: "package", key: packageName },
          path: ["indexRestrictions", ...error.path],
          message: error.message,
          repair:
            "Choose a descriptor path present on the exact source model version, without list indices.",
        }),
      );
    }
    for (const { plan, declaration, id } of plans) {
      const blocked = plan.dependencies.find(
        (dep) => !permitsIndexDependency(dep, restrictions),
      );
      if (!blocked) continue;
      diagnostics.push(
        toolingDiagnostics.create({
          code: "PH-DM-INDEX-ACCESS",
          source: declaration,
          definition:
            id.length === 3
              ? { kind: "document-model", key: id[0], version: id[1] }
              : { kind: "package", key: id[0] },
          path: [
            ...(id.length === 3 ? ["version"] : []),
            "indexes",
            plan.name,
            "sources",
            blocked.alias,
          ],
          message: `${plan.name} reads a restricted path of ${blocked.documentType}@${blocked.version} through ${blocked.alias}.`,
          repair:
            "Replace broad reads with approved input paths, or remove the prohibited projection.",
          related: [
            {
              source: entry,
              path: ["indexRestrictions"],
              message: "The source package declares the restriction here.",
            },
          ],
        }),
      );
    }
  }
  const indexDeclarations: IndexDeclarations = {
    packageName,
    ...(typeof pkg.version === "string" && { packageVersion: pkg.version }),
    ...(entry &&
      (exportsRestrictions ||
        plans.some(({ plan }) => plan.source === "package")) && { entry }),
    plans: plans.sort((a, b) => compareIds(a.id, b.id)),
    restrictions,
    exportsRestrictions,
    sourceEvidence: analysis.evidence,
  };
  return {
    indexDeclarations,
    diagnostics,
    sources,
    models: analysis.models,
    graph: analysis.graph,
  };
}
