import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import {
  IndexQueryError,
  ModelIndexError,
  bindModelIndexProgram,
  bindPackageIndexPrograms,
  normalizeIndexQuery,
  projectModelIndex,
  validateIndexAccess,
  validateIndexRestrictions,
  validateModelIndex,
  validatePackageIndex,
  type IndexError,
  type IndexHandle,
  type IndexHitOf,
  type IndexOptions,
  type IndexProjection,
  type IndexRestriction,
  type IndexSelectorProgram,
  type IndexSourceDocument,
  type ModelIndexOptions,
  type ModelIndexPlan,
  type PackagePlan,
} from "@powerhousedao/shared/definition/internal";
import { canonicalJson } from "@powerhousedao/shared/definition/kernel";
import {
  IndexSelectorHost,
  type IndexSelectorHostOptions,
} from "../../../index-selector-host/index.js";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import { describeOperators, indexSignature } from "./description.js";
import { dependencyTrace, describeSelector } from "./trace.js";
import {
  documentFixture,
  previewPackage,
  record,
  type PackageIndexFixture,
} from "./preview-fixtures.js";

export type {
  IndexPreviewGrant,
  IndexPreviewMembership,
  PackageIndexFixture,
} from "./preview-fixtures.js";

export interface IndexPreviewOptions {
  readonly programs?: readonly IndexSelectorProgram[];
  readonly restrictions?: readonly IndexRestriction[];
  readonly selectorLimits?: IndexSelectorHostOptions;
  readonly limits?: ModelIndexOptions["limits"];
  readonly signal?: AbortSignal;
}

type Kind = "powerhouse.index-preview" | "powerhouse.index-explanation";
type Report<K extends Kind> = {
  readonly kind: K;
  readonly formatVersion: 1;
  readonly diagnostics: readonly DefinitionDiagnostic[];
};
type Failure<K extends Kind> = Report<K> & {
  readonly status: "unsupported" | "invalid";
  readonly error?: IndexError;
};
export type IndexPreviewReport<H extends IndexHandle = IndexHandle> =
  | Failure<"powerhouse.index-preview">
  | (Report<"powerhouse.index-preview"> & {
      readonly status: "ok";
      readonly entries: readonly IndexHitOf<H>[];
      readonly skipped: IndexProjection["skipped"];
    });

function failure<K extends Kind>(kind: K, cause: unknown): Failure<K> {
  const error = cause instanceof IndexQueryError ? cause.toJSON() : undefined;
  const unsupported =
    error?.code === "INDEX_CAPABILITY_MISSING" ||
    (cause instanceof ModelIndexError &&
      cause.code === "PH-DM-INDEX-CAPABILITY");
  const problem =
    cause instanceof ModelIndexError
      ? cause
      : new ModelIndexError(
          unsupported ? "CAPABILITY" : "INPUT",
          error?.message ??
            "Expected an index handle and a complete plain data fixture.",
        );
  const diagnostic = toolingDiagnostics.create({
    code: problem.code,
    message: problem.message,
    path: problem.path,
    repair: problem.repair,
    ...(problem.relatedPaths.length && {
      related: problem.relatedPaths.map((path) => ({
        path,
        message: "The conflicting identity also occurs here.",
      })),
    }),
  });
  return {
    kind,
    formatVersion: 1,
    status: unsupported ? "unsupported" : "invalid",
    diagnostics: [diagnostic],
    ...(error && { error }),
  };
}

function checked(handle: IndexHandle): ModelIndexPlan | PackagePlan {
  const snapshot: unknown = JSON.parse(canonicalJson(handle));
  if (record(snapshot, []).source === "model") validateModelIndex(snapshot);
  else validatePackageIndex(snapshot);
  return snapshot;
}

function bindPrograms(
  plan: ModelIndexPlan | PackagePlan,
  programs: readonly IndexSelectorProgram[],
) {
  if (plan.source === "package")
    return bindPackageIndexPrograms(plan, programs);
  const selector = plan.selector;
  if (!selector) return plan;
  const program = programs.find(
    (p) =>
      canonicalJson(p.id) === canonicalJson(selector.id) &&
      p.revision === selector.revision,
  );
  if (!program)
    throw new ModelIndexError(
      "CAPABILITY",
      "Preview requires a verified program matching this selector revision.",
    );
  return bindModelIndexProgram(plan, program.programDigest);
}

type Fixture<H extends IndexHandle> = H extends { source: "model" }
  ? IndexSourceDocument
  : H extends { source: "package" }
    ? PackageIndexFixture
    : IndexSourceDocument | PackageIndexFixture;
type PreviewQuery<H extends IndexHandle> = IndexOptions<H> & {
  readonly limit?: never;
  readonly cursor?: never;
  readonly signal?: never;
  readonly snapshot?: never;
  readonly consistency?: never;
  readonly timeoutMs?: never;
  readonly failOnProjectionError?: never;
};

function offlineQuery(plan: IndexHandle, request: unknown) {
  const result = normalizeIndexQuery(plan, request);
  if (result.search && Object.hasOwn(result.search, "externalProcessing"))
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  return result;
}

export async function previewIndex<H extends IndexHandle>(
  handle: H,
  fixture: Fixture<H>,
  query?: PreviewQuery<H>,
  options: IndexPreviewOptions = {},
): Promise<IndexPreviewReport<H>> {
  const kind = "powerhouse.index-preview";
  const {
    signal,
    restrictions = [],
    programs = [],
    selectorLimits,
    limits,
  } = options;
  signal?.throwIfAborted();
  let host: IndexSelectorHost | undefined;
  try {
    const checkedPlan = checked(handle);
    validateIndexRestrictions(restrictions);
    validateIndexAccess(checkedPlan, restrictions);
    const input: unknown = JSON.parse(canonicalJson(fixture));
    if (programs.length) {
      host = new IndexSelectorHost(selectorLimits);
      await host.start(programs, signal);
      signal?.throwIfAborted();
      if (!host.available)
        throw new ModelIndexError(
          "CAPABILITY",
          "No isolated selector runtime is available for preview.",
        );
    }
    const runtime: ModelIndexOptions = {
      signal,
      limits,
      restrictions,
      selectorExecutor: host?.bind(programs),
    };
    const plan = bindPrograms(checkedPlan, programs);
    let projection: IndexProjection;
    if (plan.source === "model") {
      if (query !== undefined && Object.keys(record(query, ["query"])).length)
        throw new ModelIndexError(
          "INPUT",
          "A model preview returns all contributions before any query.",
          ["query"],
        );
      projection = await projectModelIndex(
        plan,
        documentFixture(input),
        runtime,
      );
    } else {
      if (
        plan.dependencies.some(
          (dep) => dep.kind === "operations" || dep.kind === "external",
        )
      )
        throw new ModelIndexError(
          "CAPABILITY",
          "Historical previews need an approved event or external source.",
        );
      const request = record(query ?? {}, ["query"]);
      const live = [
        "limit",
        "cursor",
        "signal",
        "snapshot",
        "consistency",
        "timeoutMs",
        "failOnProjectionError",
        "consistencyToken",
      ];
      if (live.some((key) => Object.hasOwn(request, key)))
        throw new IndexQueryError("INDEX_INVALID_QUERY");
      projection = await previewPackage(
        plan,
        input,
        offlineQuery(plan, request),
        runtime,
      );
    }
    signal?.throwIfAborted();
    return {
      kind,
      formatVersion: 1,
      status: "ok",
      diagnostics: [],
      entries: projection.entries as readonly IndexHitOf<H>[],
      skipped: projection.skipped,
    };
  } catch (error) {
    signal?.throwIfAborted();
    return failure(kind, error);
  } finally {
    await host?.shutdown();
  }
}

type ExplanationStep = {
  readonly operation: string;
  readonly [key: string]: unknown;
};

function explainRelation(
  plan: PackagePlan,
  query: PackagePlan["query"],
): ExplanationStep[] {
  if (query.kind !== "select")
    return [
      {
        operation: query.kind,
        arms: query.arms.map((arm) => explainRelation(plan, arm)),
      },
    ];
  const steps: ExplanationStep[] = [];
  if (query.derived) steps.push(...explainRelation(plan, query.derived));
  steps.push({
    operation: "from",
    alias: query.from,
    ...(query.probes.length && { probes: query.probes }),
  });
  const { where, exists } = query;
  function probes(expression: NonNullable<typeof where>) {
    const entries: ExplanationStep[] = [];
    function walk(node: typeof expression) {
      if (node.kind === "operation") node.args.forEach(walk);
      if (node.kind === "reference" && node.alias === "$exists")
        entries.push({
          operation: "exists",
          position: node.path[0],
          steps: explainRelation(plan, exists[Number(node.path[0])]),
        });
    }
    walk(expression);
    return entries;
  }
  for (const join of query.joins)
    steps.push({
      operation: join.kind === "left" ? "leftJoin" : "innerJoin",
      alias: join.alias,
      on: join.on,
      probes: join.probes,
      exists: probes(join.on),
      cardinality: plan.cardinality[join.alias] ?? "many",
      fallback: join.kind === "left" ? "after-on" : "none",
    });
  if (where)
    steps.push({ operation: "where", predicate: where, exists: probes(where) });
  if (query.groupBy.length || query.aggregates.length)
    steps.push({
      operation: "reduce",
      dimensions: query.groupBy,
      measures: query.aggregates,
      grain: plan.grain ?? "row",
    });
  if (query.having)
    steps.push({ operation: "having", predicate: query.having });
  steps.push({ operation: "project", columns: query.select });
  if (query.distinct)
    steps.push({ operation: "distinct", identity: "selected-tuple" });
  return steps;
}

function explain(handle: IndexHandle, query: unknown) {
  const plan = checked(handle);
  const {
    signal: _signal,
    consistencyToken,
    ...request
  } = record(query, ["query"]);
  const {
    cursor: _cursor,
    cut,
    limit,
    timeoutMs,
    ...normalized
  } = offlineQuery(plan, request);
  const disclosedCut =
    cut?.kind === "streams"
      ? {
          kind: cut.kind,
          streams: cut.streams.map(
            ({ evidence: _evidence, ...stream }) => stream,
          ),
        }
      : cut && { kind: cut.kind };
  const { requiredCapabilities, operators } = describeOperators(plan);
  const steps: ExplanationStep[] = [
    { operation: "admit", access: plan.access ?? {}, scope: plan.scope },
    { operation: "authorize", sources: plan.dependencies },
    {
      operation: "barrier",
      consistency: normalized.consistency,
      proof: consistencyToken !== undefined,
      snapshot: normalized.snapshot,
    },
    {
      operation: "predicates",
      ordering: "left-to-right",
      and: "stop-on-false",
      or: "stop-on-true",
      unknown: "continue",
    },
  ];
  if (plan.source === "model") {
    if (plan.each) steps.push({ operation: "each", bindings: plan.each });
    if (plan.where) steps.push({ operation: "where", predicates: plan.where });
    if (plan.selector)
      steps.push({
        operation: "selector",
        ...describeSelector(plan.selector),
      });
    else
      steps.push({
        operation: "project",
        key: plan.expressions ?? plan.match,
        values: plan.values ?? {},
      });
  } else {
    steps.push(...explainRelation(plan, plan.query));
    if (plan.search) steps.push({ operation: "rank", search: plan.search });
  }
  steps.push(
    { operation: "bounds" },
    { operation: "order" },
    { operation: "page" },
  );
  const documentRoot =
    plan.source === "model" || plan.arms?.some((arm) => arm.mode === "row");
  const ties =
    plan.source === "package" &&
    (plan.dependencies.length > 1 ||
      plan.dependencies.some((d) => d.index || d.kind === "drive-folder"));
  const tieBreakers = [
    ...(plan.mode === "union" ? ["arm"] : []),
    ...(documentRoot ? ["documentId"] : []),
    ...(plan.itemId || plan.arms?.some((arm) => arm.itemId) ? ["itemId"] : []),
    ...(documentRoot || plan.arms?.some((arm) => arm.mode === "folder")
      ? ["branch"]
      : []),
    ...(ties &&
    plan.arms?.some((arm) => arm.mode === "row" || arm.mode === "folder")
      ? ["remaining-source-identities"]
      : []),
  ];
  return {
    kind: "powerhouse.index-explanation",
    formatVersion: 1,
    status: "ok",
    diagnostics: [],
    planDigest: plan.planDigest,
    normalized: {
      ...normalized,
      ...(disclosedCut && { cut: disclosedCut }),
      ...("limit" in request && { limit }),
      ...("timeoutMs" in request && { timeoutMs }),
    },
    order: { key: plan.key, direction: normalized.direction, tieBreakers },
    hit: indexSignature(plan),
    dependencies: plan.dependencies,
    trace: dependencyTrace(plan),
    steps,
    operators,
    requiredCapabilities,
    host: { limits: "unresolved", strategy: "unresolved" },
  } as const;
}

export type IndexExplanationReport =
  | ReturnType<typeof explain>
  | Failure<"powerhouse.index-explanation">;

export function explainIndex<H extends IndexHandle>(
  handle: H,
  query?: IndexOptions<H>,
): Promise<IndexExplanationReport> {
  return Promise.resolve().then(() => {
    const signal = query?.signal;
    signal?.throwIfAborted();
    try {
      return explain(handle, query ?? {});
    } catch (error) {
      return failure("powerhouse.index-explanation", error);
    }
  });
}
