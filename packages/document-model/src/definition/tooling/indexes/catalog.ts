import {
  bindModelIndexProgram,
  bindPackageIndexPrograms,
  validateModelIndex,
  validateIndexSelectorProgram,
  ModelIndexError,
  modelIndexOverlaps,
  type IndexHandle,
  type IndexSelectorProgram,
} from "@powerhousedao/shared/definition/internal";
import {
  canonicalJson,
  canonicalDigest,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import type {
  DefinitionDiagnostic,
  DefinitionPath,
  DefinitionRef,
} from "@powerhousedao/shared/document-model";
import type { NormalizedDocumentModelArtifact } from "../adapters/types.js";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import {
  compareIds,
  type IndexDeclarations,
  type IndexSource,
} from "./contract.js";
import {
  describeOperators,
  exampleFor,
  indexSignature,
} from "./description.js";
import { modelIndexExportName } from "./discovery.js";
import { collectPublications } from "./publications.js";
import type {
  IndexCoverage,
  IndexManifest,
  IndexManifestPlan,
  IndexSubgraph,
} from "./types.js";

export function indexLocation(
  { id, declaration }: Pick<IndexSource, "id" | "declaration">,
  path: DefinitionPath = [],
) {
  const definition: DefinitionRef =
    id.length === 3
      ? { kind: "document-model", key: id[0], version: id[1] }
      : { kind: "package", key: id[0] };
  return {
    definition,
    source: declaration,
    path: [
      ...(id.length === 3 ? ["version"] : []),
      "indexes",
      id.at(-1)!,
      ...path,
    ],
  };
}

function versionInventory(
  artifacts: readonly NormalizedDocumentModelArtifact[],
) {
  const versions = new Map<
    string,
    Map<number, NormalizedDocumentModelArtifact>
  >();
  for (const artifact of artifacts) {
    let byVersion = versions.get(artifact.documentType);
    if (!byVersion)
      versions.set(
        artifact.documentType,
        (byVersion = new Map<number, NormalizedDocumentModelArtifact>()),
      );
    if (!byVersion.has(artifact.version))
      byVersion.set(artifact.version, artifact);
  }
  return versions;
}

type Inventory = ReturnType<typeof versionInventory>;

function coverageFor(plan: IndexHandle, inventory: Inventory): IndexCoverage[] {
  const covered = new Map<string, Set<number>>();
  for (const { documentType, version, kind } of plan.dependencies) {
    if (kind === "drive-folder") continue;
    let versions = covered.get(documentType);
    if (!versions) covered.set(documentType, (versions = new Set()));
    versions.add(version);
  }
  return [...covered]
    .sort(([a], [b]) => compareCodeUnits(a, b))
    .map(([documentType, versions]) => {
      const known = inventory.get(documentType);
      const coveredVersions = [...versions].sort((a, b) => a - b);
      return known
        ? {
            documentType,
            coveredVersions,
            uncoveredVersions: [...known.keys()]
              .filter((v) => !versions.has(v))
              .sort((a, b) => a - b),
          }
        : { documentType, coveredVersions, inventory: "unknown" };
    });
}

function checkCoverage(
  plans: readonly IndexManifestPlan[],
  inventory: Inventory,
  diagnostics: DefinitionDiagnostic[],
) {
  const ids = new Map(plans.map((p) => [canonicalJson(p.id), p]));
  for (const entry of plans) {
    const { plan } = entry;
    for (const dependency of plan.dependencies) {
      const { documentType, version, alias, index, kind } = dependency;
      if (kind === "drive-folder") continue;
      const local = inventory.get(documentType);
      if (!local) continue;
      const source = local.get(version);
      const handle =
        index && ids.get(canonicalJson([documentType, version, index.name]));
      if (!source || (index && handle?.plan.planDigest !== index.planDigest)) {
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-SOURCE",
            ...indexLocation(entry, ["sources", alias]),
            message: `${plan.name} requires ${documentType}@${version}${index ? `.indexes.${index.name} with digest ${index.planDigest}` : ""}, which the package does not serve.`,
            repair:
              "Export the exact source version and regenerate every dependent plan.",
          }),
        );
      }
    }
    for (const coverage of entry.coverage) {
      const { documentType, uncoveredVersions } = coverage;
      if (!uncoveredVersions?.length) continue;
      if (plan.source === "model") {
        const next = [...(inventory.get(documentType)?.keys() ?? [])]
          .sort((a, b) => a - b)
          .find((v) => v > plan.version);
        if (!next || ids.has(canonicalJson([documentType, next, plan.name])))
          continue;
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-COVERAGE",
            ...indexLocation(entry),
            message: `${documentType}@${next} drops ${plan.name}, which is pinned to version ${plan.version}.`,
            repair: `Add a compatible ${plan.name} to version ${next}, or keep callers pinned to version ${plan.version}.`,
          }),
        );
      } else {
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-COVERAGE",
            ...indexLocation(entry, ["sources"]),
            message: `${plan.name} covers ${documentType} versions ${coverage.coveredVersions.join(", ")}. Known uncovered versions: ${uncoveredVersions.join(", ")}.`,
            repair:
              "Add an explicit source arm for each intended version or keep the narrower coverage pinned.",
          }),
        );
      }
    }
  }
}

function checkOverlap(
  plans: readonly IndexManifestPlan[],
  diagnostics: DefinitionDiagnostic[],
) {
  const models = new Map<string, Map<string, IndexManifestPlan>>();
  const packages = new Map<string, IndexManifestPlan>();
  const warn = (shorter: IndexManifestPlan, longer: IndexManifestPlan) => {
    const prefix = shorter.plan.key.length !== longer.plan.key.length;
    diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-DM-INDEX-OVERLAP",
        ...indexLocation(shorter, ["key"]),
        message: prefix
          ? `${shorter.plan.name} is a proven key prefix of ${longer.plan.name}. Longer keys may change tie order and pagination.`
          : `${shorter.plan.name} and ${longer.plan.name} have equivalent contributions, ordering and access requirements.`,
        repair: prefix
          ? "Use a prefix on the longer handle if its ordering and pagination meet the caller's contract."
          : "Reuse the existing handle if callers can share its logical ID.",
        related: [
          {
            source: longer.declaration,
            path: indexLocation(longer, ["key"]).path,
            message: `${longer.plan.name} is declared here.`,
          },
        ],
      }),
    );
  };
  for (const entry of plans) {
    if (entry.plan.source === "package") {
      const { name: _, planDigest: __, ...body } = entry.plan;
      const key = canonicalJson(body);
      const other = packages.get(key);
      if (other) warn(entry, other);
      else packages.set(key, entry);
    } else {
      const key = canonicalJson(entry.id.slice(0, 2));
      let group = models.get(key);
      if (!group)
        models.set(key, (group = new Map<string, IndexManifestPlan>()));
      group.set(entry.plan.name, entry);
    }
  }
  for (const group of models.values()) {
    const map = Object.fromEntries(
      [...group].map(([name, entry]) => [name, entry.plan]),
    );
    for (const { shorter, longer } of modelIndexOverlaps(map))
      warn(group.get(shorter)!, group.get(longer)!);
  }
}

export function catalogDigest(
  manifest: Pick<
    IndexManifest,
    | "packageName"
    | "plans"
    | "restrictions"
    | "exportsRestrictions"
    | "publications"
    | "sourceEvidence"
  >,
) {
  return canonicalDigest({
    formatVersion: 1,
    packageName: manifest.packageName,
    plans: manifest.plans.map(
      ({ id, plan, coverage, signature, operators, requiredCapabilities }) => ({
        id,
        plan,
        coverage,
        signature,
        operators,
        requiredCapabilities,
      }),
    ),
    restrictions: manifest.restrictions,
    exportsRestrictions: manifest.exportsRestrictions,
    dependencies: manifest.sourceEvidence.packages,
    publications: manifest.publications.map(
      ({ subgraph, coordinate, target, signature, binding }) => ({
        subgraph,
        coordinate,
        target,
        signature,
        binding,
      }),
    ),
  });
}

export function indexManifestDigest(manifest: IndexManifest) {
  return canonicalDigest(manifest);
}

function boundPlan(
  source: IndexSource,
  programs: readonly IndexSelectorProgram[],
): IndexManifestPlan["plan"] {
  const { plan } = source;
  if (plan.source === "package")
    return bindPackageIndexPrograms(plan, programs);
  validateModelIndex(plan);
  if (!plan.selector) return plan;
  const selector = plan.selector;
  const program = programs.find(
    (p) => canonicalJson(p.id) === canonicalJson(selector.id),
  );
  if (!program)
    throw new ModelIndexError(
      "SELECTOR",
      "The selector has no checked portable program.",
      ["selector"],
    );
  if (program.revision !== selector.revision)
    throw new ModelIndexError(
      "REVISION",
      "The selector program does not match the declared revision.",
      ["selector", "revision"],
    );
  return bindModelIndexProgram(plan, program.programDigest);
}

export function createIndexManifest(
  declarations: IndexDeclarations,
  artifacts: readonly NormalizedDocumentModelArtifact[],
  options: {
    readonly releaseLine: string;
    readonly subgraphs?: readonly IndexSubgraph[];
    readonly programs?: readonly IndexSelectorProgram[];
  },
) {
  const diagnostics: DefinitionDiagnostic[] = [];
  const inventory = versionInventory(artifacts);
  const {
    packageName,
    packageVersion,
    restrictions,
    exportsRestrictions,
    sourceEvidence,
  } = declarations;
  const selectors: IndexSelectorProgram[] = [];
  const plans: IndexManifestPlan[] = [];
  const seen = new Map<string, IndexSource>();
  for (const value of options.programs ?? []) {
    try {
      const program = validateIndexSelectorProgram(value);
      const key = canonicalJson(program.id);
      const previous = selectors.find((p) => canonicalJson(p.id) === key);
      if (previous && previous.artifactDigest === program.artifactDigest)
        continue;
      if (
        previous ||
        !declarations.plans.some(
          ({ plan }) =>
            plan.source === "model" &&
            "selector" in plan &&
            plan.selector &&
            typeof plan.selector === "object" &&
            "id" in plan.selector &&
            canonicalJson(plan.selector.id) === key,
        )
      )
        throw new ModelIndexError(
          "REVISION",
          "A selector artifact is orphaned or its ID has conflicting implementations.",
        );
      selectors.push(program);
    } catch (error) {
      diagnostics.push(
        toolingDiagnostics.create({
          code:
            error instanceof ModelIndexError
              ? error.code
              : "PH-DM-INDEX-SELECTOR",
          path: ["selectors", selectors.length],
          definition: { kind: "package", key: packageName },
          message:
            error instanceof ModelIndexError
              ? error.message
              : "Invalid portable selector program.",
          repair:
            "Compile exactly one verified selector artifact for each declared selector.",
        }),
      );
    }
  }
  selectors.sort((a, b) =>
    compareIds([a.id[0], a.id[1], a.id[2]], [b.id[0], b.id[1], b.id[2]]),
  );
  for (const source of declarations.plans) {
    const { id, declaration, latestAliases } = source;
    const model =
      id.length === 3 ? inventory.get(id[0])?.get(id[1]) : undefined;
    const key = canonicalJson(id);
    const previous = seen.get(key);
    if (previous) {
      if (
        previous.plan.planDigest !== source.plan.planDigest ||
        canonicalJson(previous.declaration) !== canonicalJson(declaration)
      )
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-NAME",
            ...indexLocation(source),
            message: `Multiple declarations claim ${key}.`,
            repair:
              "Re-export the same declaration or assign distinct logical IDs.",
            related: [
              {
                source: previous.declaration,
                path: indexLocation(previous).path,
                message: "The first declaration is here.",
              },
            ],
          }),
        );
      continue;
    }
    seen.set(key, source);
    try {
      if (id.length === 3 && !model)
        throw new ModelIndexError(
          "SOURCE",
          "The exact model version is missing from the loaded package.",
        );
      const plan = boundPlan(source, selectors);
      exampleFor(plan);
      const handle = {
        specifier: `${packageName}/document-models`,
        exportPath: [
          ...(model ? [modelIndexExportName(model)] : []),
          "indexes",
          plan.name,
        ],
      };
      plans.push({
        id,
        plan,
        declaration,
        handle,
        signature: indexSignature(plan),
        coverage: coverageFor(plan, inventory),
        ...describeOperators(plan),
        ...(latestAliases?.length && { latestAliases }),
      });
    } catch (error) {
      diagnostics.push(
        toolingDiagnostics.create({
          code:
            error instanceof ModelIndexError
              ? error.code
              : "PH-DM-INDEX-SOURCE",
          ...indexLocation(
            source,
            error instanceof ModelIndexError ? error.path : [],
          ),
          message:
            error instanceof ModelIndexError
              ? error.message
              : `The plan for ${key} cannot be bound to this inventory.`,
          repair:
            error instanceof ModelIndexError
              ? error.repair
              : "Regenerate the plan from the checked sources.",
        }),
      );
    }
  }
  plans.sort((a, b) => compareIds(a.id, b.id));
  checkCoverage(plans, inventory, diagnostics);
  checkOverlap(plans, diagnostics);
  const publications = collectPublications(
    options.subgraphs ?? [],
    packageName,
    declarations.plans,
    plans,
    diagnostics,
  );
  const catalog = {
    packageName,
    plans,
    restrictions,
    exportsRestrictions,
    publications,
    sourceEvidence,
  };
  const manifest: IndexManifest = {
    kind: "powerhouse.index-manifest",
    formatVersion: 1,
    ...catalog,
    ...(packageVersion && { packageVersion }),
    releaseLine: options.releaseLine,
    selectors,
    catalogDigest: catalogDigest(catalog),
  };
  return { manifest, diagnostics };
}
