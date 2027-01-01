import { bindEmbeddings, type IndexEmbeddingProvider } from "./embeddings.js";
import {
  catalogRestrictions,
  sourceRestrictions,
  forbidsIndex,
} from "./restrictions.js";
import { isRecord } from "./records.js";
import type { IndexRecoveryPolicy } from "./recovery/index.js";
import type { IndexBarrierPolicy } from "./barrier.js";
import type {
  IndexSelectorHost,
  IndexSelectorHostOptions,
  IndexSelectorWorkerFactory,
} from "document-model/index-selector-host";
import {
  indexProviderBinding,
  type IndexProviderOptions,
} from "./providers/index.js";
import {
  indexHistoryBinding,
  type IndexHistoryPolicy,
} from "./history/index.js";
import {
  canonicalIndexJson,
  indexDigest,
  effectiveIndexLimits,
  defaultIndexLimits,
  type IndexLimits,
} from "document-model";
import type {
  AuthSubject,
  DocumentModelDefinition,
} from "@powerhousedao/shared/document-model";
import {
  type ModelIndexPackage,
  createIndexSelectorExecutor,
  indexId,
  ModelIndexError,
  validateIndexRestrictions,
  validateModelIndex,
  validatePackageIndex,
  type IndexDependency,
  type IndexHandle,
  type IndexId,
  type IndexRestriction,
  type IndexSelectorProgram,
  type ModelIndexOptions,
} from "document-model";
import type { IDocumentModelRegistry } from "../registry/interfaces.js";

export {
  appendIndexPackages,
  assertSameIndexExports,
  readIndexPackage,
  type ModelIndexPackage,
} from "document-model";

export interface IndexLocalPartition {
  readonly user: string;
  readonly device: string;
  readonly incarnation: string;
  /** A fresh session for each sign-in. Abort synchronously on sign-out or reset. */
  readonly session: string;
  readonly signal: AbortSignal;
  /** Attest exclusive ownership of this store and, when supplied, the requesting principal. */
  isCurrent(subject?: AuthSubject): boolean;
  /** Prove reconciliation with every authority this plan needs, including permissions. */
  ready(handle: IndexHandle): boolean;
}
export interface IndexStorageWithdrawal {
  readonly tenant: string;
  readonly authority: string;
  readonly policyRevision: string;
  readonly bindings: readonly string[];
  readonly generations: readonly string[];
}

export interface IndexStorageJournal {
  readonly timeoutMs?: number;
  /** Both writes are idempotent on authority. Persist the exact copy set independently of a restorable store. */
  record(
    withdrawal: IndexStorageWithdrawal,
    signal: AbortSignal,
  ): Promise<void>;
  confirm(
    withdrawal: IndexStorageWithdrawal,
    signal: AbortSignal,
  ): Promise<void>;
}

export interface IndexHostPolicy {
  readonly revision: string;
  readonly auditRetentionMs?: number;
  readonly storageJournal?: IndexStorageJournal;
  /** The policy service awaits the callback before acknowledging a withdrawal. */
  onChange?(reconcile: () => Promise<void>): () => void;
  readonly selectors?: IndexSelectorHostOptions | false;
  /** Keep unrelated plans available at startup if a selector conflicts with
   * the durable history. A running host always isolates conflicts on reload. */
  readonly selectorRevisionConflict?: "failStartup" | "isolate";
  /** Host-owned transport for environments without a nested Worker constructor. */
  readonly selectorWorker?: IndexSelectorWorkerFactory;
  readonly history?: IndexHistoryPolicy;
  readonly providers?: IndexProviderOptions;
  /** Approve a local encoder for each plan and vector model that accepts text. */
  readonly embeddings?: readonly IndexEmbeddingProvider[];
  readonly recovery?: IndexRecoveryPolicy;
  readonly barriers?: Omit<IndexBarrierPolicy, "tenant">;
  readonly tenant: string;
  readonly local?: IndexLocalPartition;
  readonly restrictions?: readonly IndexRestriction[];
  readonly limits?: Partial<IndexLimits>;
  /** Synchronous monotone stamp for live policy stores outside the document view. */
  authorizationRevision?(subject: AuthSubject): string | number;
  canProcess?(handle: IndexHandle, dependency: IndexDependency): boolean;
  allow?(subject: AuthSubject, handle: IndexHandle): boolean | Promise<boolean>;
  audience?(subject: AuthSubject, name: string): boolean | Promise<boolean>;
  canReadFolder?(
    subject: AuthSubject,
    drive: string,
    branch: string,
    folderId: string,
  ): boolean | Promise<boolean>;
  canRead?(
    subject: AuthSubject,
    documentId: string,
    branch: string,
    source: IndexDependency,
  ): boolean | Promise<boolean>;
}

export interface InstalledIndex {
  readonly embeddings?: ReadonlyMap<number, IndexEmbeddingProvider["embed"]>;
  readonly deployment?: {
    readonly tenant: string;
    readonly incarnation: string;
  };
  readonly authority?: string;
  readonly policyRevision?: string;
  readonly parents?: readonly IndexHandle[];
  readonly handle: IndexHandle;
  readonly id: IndexId;
  readonly identity: string;
  readonly binding: string;
  readonly projection: ModelIndexOptions;
  readonly limits?: IndexLimits;
  readonly blocked?:
    | "SOURCE"
    | "REVISION"
    | "SELECTOR"
    | "LOCAL"
    | "ACCESS"
    | "ACTIVATING";
}
type Module = ReturnType<IDocumentModelRegistry["getAllModules"]>[number];
type VersionedModule = Module & {
  readonly version: number;
  readonly definition: DocumentModelDefinition;
};

function freeze<T>(tree: T): T {
  if (tree && typeof tree === "object") {
    for (const item of Object.values(tree)) freeze(item);
    Object.freeze(tree);
  }
  return tree;
}

function snapshot<T>(value: T): T {
  return freeze(JSON.parse(canonicalIndexJson(value)) as T);
}

export function processingPermitted(
  policy: IndexHostPolicy,
  handle: IndexHandle,
  parents: readonly IndexHandle[] = [],
) {
  if (!policy.canProcess) return true;
  return [handle, ...parents].every((plan) =>
    plan.dependencies.every((dep) => policy.canProcess?.(plan, dep) === true),
  );
}

function descriptor(module: Module): module is VersionedModule {
  return (
    typeof module.version === "number" &&
    "definition" in module &&
    !!module.definition
  );
}
function selectorBinding({
  id,
  revision,
  programDigest,
  runtime,
  decoder,
}: Pick<IndexSelectorProgram, "id" | "revision" | "runtime" | "decoder"> & {
  readonly programDigest?: string;
}) {
  return canonicalIndexJson([
    id,
    revision,
    programDigest ?? null,
    runtime,
    decoder,
  ]);
}
export function compileCatalog(
  modules: readonly Module[],
  packages: readonly ModelIndexPackage[],
  policy: IndexHostPolicy,
  host?: IndexSelectorHost | "staging",
  incarnation = "",
  restrictions: readonly IndexRestriction[] = catalogRestrictions(
    policy,
    packages,
  ).rules,
  localEpoch?: string,
  refusedArtifacts?: Pick<ReadonlySet<string>, "has">,
): ReadonlyMap<string, InstalledIndex> {
  const available = modules.filter(descriptor);
  const installed = new Map<string, InstalledIndex>();
  const journalTimeout = policy.storageJournal?.timeoutMs;
  if (
    journalTimeout !== undefined &&
    (!Number.isSafeInteger(journalTimeout) ||
      journalTimeout < 1 ||
      journalTimeout > defaultIndexLimits.maxTimeoutMs)
  ) {
    throw new ModelIndexError(
      "INPUT",
      "Choose a storageJournal timeout between 1 and 30000 milliseconds.",
    );
  }
  const programs = packages.flatMap((p) => p.indexSelectorPrograms ?? []);
  createIndexSelectorExecutor(programs);
  const approved = refusedArtifacts
    ? programs.filter(
        (program) => !refusedArtifacts.has(program.artifactDigest),
      )
    : programs;
  const selectorExecutor =
    host === "staging" ? undefined : host?.bind(approved);
  const bindings = new Map(
    programs.map((program) => [
      selectorBinding(program),
      program.artifactDigest,
    ]),
  );
  for (const restriction of restrictions) {
    if (
      available.some(
        (m) =>
          m.documentModel.global.id === restriction.documentType &&
          m.version === restriction.version,
      )
    ) {
      validateIndexRestrictions([restriction], available);
    }
  }
  const activeRestrictions = snapshot(restrictions);
  function install(handle: IndexHandle, blocked?: InstalledIndex["blocked"]) {
    if (
      policy.recovery?.mode === "protected" &&
      (policy.canProcess || handle.scope === "local") &&
      (typeof policy.storageJournal?.record !== "function" ||
        typeof policy.storageJournal.confirm !== "function")
    ) {
      throw new ModelIndexError(
        "INPUT",
        "Provide a storageJournal for revocable processing on a restorable store.",
      );
    }
    const id = indexId(handle);
    const identity = canonicalIndexJson(id);
    const previous = installed.get(identity);
    if (previous && previous.handle.planDigest !== handle.planDigest) {
      throw new ModelIndexError(
        "EXPORT",
        "Different plans claim one index identity.",
        id,
      );
    }
    const local = handle.scope === "local" ? policy.local : undefined;
    if (
      handle.scope === "local" &&
      (!local ||
        !localEpoch ||
        local.signal.aborted ||
        !local.user ||
        !local.device ||
        !local.incarnation ||
        !local.session ||
        local.isCurrent() !== true)
    )
      blocked = "LOCAL";
    const applicable = sourceRestrictions(
      handle.dependencies,
      activeRestrictions,
    );
    if (forbidsIndex(handle.dependencies, applicable)) blocked = "ACCESS";
    const parents = handle.dependencies.flatMap((dep) => {
      if (!dep.index) return [];
      const parent = installed.get(
        canonicalIndexJson([dep.documentType, dep.version, dep.index.name]),
      );
      return parent ? [parent.handle] : [];
    });
    if (!processingPermitted(policy, handle, parents)) blocked = "ACCESS";
    const policyRevision = policy.revision;
    if (!policyRevision.trim())
      throw new ModelIndexError("INPUT", "Supply a storage policy revision.");
    const authority = indexDigest([
      policy.tenant,
      policyRevision,
      identity,
      handle.planDigest,
      local ? [local.user, local.device, local.incarnation] : null,
    ]);
    const binding = indexDigest([
      identity,
      handle.planDigest,
      policy.tenant,
      incarnation,
      policyRevision,
      applicable,
      indexProviderBinding(policy.providers, handle),
      indexHistoryBinding(handle, policy.history),
      policy.limits ?? {},
      policy.selectors ?? {},
      ...(localEpoch ? [localEpoch] : []),
      local
        ? [local.user, local.device, local.incarnation, local.session]
        : null,
    ]);
    const limits = effectiveIndexLimits(handle, policy.limits);
    const { items, rows, bytes, keyBytes } = limits;
    const projection: ModelIndexOptions = {
      selectorExecutor,
      restrictions: Object.freeze(applicable),
      limits: { items, rows, bytes, keyBytes },
    };
    const embeddings = bindEmbeddings(handle, policy.embeddings);
    installed.set(identity, {
      ...(embeddings.size && { embeddings }),
      id,
      identity,
      binding,
      handle,
      projection,
      limits,
      blocked,
      policyRevision,
      authority,
      parents,
      deployment: { tenant: policy.tenant, incarnation },
    });
  }
  for (const module of modules) {
    if (module.indexes === undefined) continue;
    if (!isRecord(module.indexes))
      throw new ModelIndexError("EXPORT", "Invalid model index map.");
    for (const [name, handle] of Object.entries(snapshot(module.indexes))) {
      validateModelIndex(handle, module);
      if (handle.name !== name)
        throw new ModelIndexError(
          "EXPORT",
          "Index map name differs from the plan name.",
          [name],
        );
      const selector = handle.selector;
      const artifact = selector && bindings.get(selectorBinding(selector));
      if (selector && !artifact) install(handle, "SELECTOR");
      else if (artifact && refusedArtifacts?.has(artifact))
        install(handle, "REVISION");
      else if (selector && host === "staging") install(handle, "ACTIVATING");
      else
        install(handle, selector && !selectorExecutor ? "SELECTOR" : undefined);
    }
  }
  for (const source of packages) {
    for (const handle of Object.values(source.indexes ?? {})) {
      const missing = handle.dependencies.some(
        (dep) =>
          dep.kind !== "drive-folder" &&
          dep.kind !== "external" &&
          !available.some(
            (m) =>
              m.documentModel.global.id === dep.documentType &&
              m.version === dep.version,
          ),
      );
      let blocked: InstalledIndex["blocked"] = missing ? "SOURCE" : undefined;
      for (const dep of handle.dependencies) {
        if (!dep.index) continue;
        const parent = installed.get(
          canonicalIndexJson([dep.documentType, dep.version, dep.index.name]),
        );
        if (!parent || parent.handle.planDigest !== dep.index.planDigest)
          blocked = "SOURCE";
        else if (parent.blocked) blocked = parent.blocked;
      }
      validatePackageIndex(
        handle,
        blocked === "SOURCE" ? undefined : available,
      );
      install(handle, blocked);
    }
  }
  return installed;
}
