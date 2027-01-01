import type { DocumentModelModule } from "../../../document-model/index.js";
import { canonicalJson } from "../../kernel/primitives.js";
import {
  bindPackageIndex,
  immutableIndexData,
  indexId,
  type IndexHandle,
  type IndexRestriction,
} from "./contract.js";
import { ModelIndexError } from "./model/error.js";
import { validatePackageIndex } from "./relations/compile.js";
import { validateIndexRestrictions } from "./restrictions.js";
import {
  checkIndexSelectorRevision,
  createIndexSelectorExecutor,
  type IndexSelectorProgram,
  type IndexSelectorRevision,
  validateIndexSelectorProgram,
} from "./selectors/index.js";

export interface ModelIndexPackage {
  readonly packageName: string;
  readonly indexes?: Readonly<Record<string, IndexHandle>>;
  readonly indexRestrictions?: readonly IndexRestriction[];
  readonly indexSelectorPrograms?: readonly IndexSelectorProgram[];
}

function snapshotIndexExports(indexes: object) {
  const tag = Object.getOwnPropertyDescriptor(indexes, Symbol.toStringTag);
  if (
    tag?.value !== "Module" ||
    tag.enumerable ||
    tag.configurable ||
    tag.writable ||
    Object.getPrototypeOf(indexes) !== null
  )
    return immutableIndexData(indexes);

  // Keep the descriptors so canonical validation can still reject accessors,
  // hidden exports and unexpected symbols in the declaration or nested plan.
  const descriptors = Object.getOwnPropertyDescriptors(indexes);
  Reflect.deleteProperty(descriptors, Symbol.toStringTag);
  return immutableIndexData(Object.defineProperties({}, descriptors));
}

export function readIndexPackage(
  packageName: string,
  exports: Readonly<Record<string, unknown>>,
): ModelIndexPackage | undefined {
  const { indexes, indexRestrictions, indexSelectorPrograms } = exports;
  if (
    indexes === undefined &&
    indexRestrictions === undefined &&
    indexSelectorPrograms === undefined
  )
    return;
  if (
    !packageName.trim() ||
    packageName !== packageName.trim() ||
    packageName.includes("\0")
  ) {
    throw new ModelIndexError(
      "NAME",
      "Provide the declaring package name for index exports.",
    );
  }
  const source: ModelIndexPackage = { packageName };
  if (indexes !== undefined) {
    if (!indexes || typeof indexes !== "object" || Array.isArray(indexes))
      throw new ModelIndexError("EXPORT", "Expected an indexes export map.");
    const plans = Object.entries(snapshotIndexExports(indexes)).map(
      ([name, handle]) => {
        validatePackageIndex(handle);
        if (name !== handle.name)
          throw new ModelIndexError(
            "EXPORT",
            "The exported name differs from the declared index name.",
            [name],
          );
        return [name, bindPackageIndex(packageName, handle)] as const;
      },
    );
    Object.assign(source, {
      indexes: Object.freeze(Object.fromEntries(plans)),
    });
  }
  if (indexRestrictions !== undefined) {
    validateIndexRestrictions(indexRestrictions);
    Object.assign(source, {
      indexRestrictions: immutableIndexData(indexRestrictions),
    });
  }
  if (indexSelectorPrograms !== undefined) {
    if (!Array.isArray(indexSelectorPrograms))
      throw new ModelIndexError(
        "SELECTOR",
        "Expected selector program artifacts.",
      );
    Object.assign(source, {
      indexSelectorPrograms: Object.freeze(
        immutableIndexData(indexSelectorPrograms).map((candidate) =>
          validateIndexSelectorProgram(candidate),
        ),
      ),
    });
  }
  return Object.freeze(source);
}

export function appendIndexPackages(
  existing: readonly ModelIndexPackage[],
  incoming: readonly ModelIndexPackage[],
) {
  const next: ModelIndexPackage[] = [];
  const identities = new Map<string, string>();
  const seen = new Set<string>();
  for (const pkg of [...existing, ...incoming]) {
    const serialized = canonicalJson(pkg);
    if (seen.has(serialized)) continue;
    seen.add(serialized);
    for (const handle of Object.values(pkg.indexes ?? {})) {
      const id = indexId(handle);
      const key = canonicalJson(id);
      const prior = identities.get(key);
      if (prior && prior !== handle.planDigest)
        throw new ModelIndexError(
          "EXPORT",
          "Different plans claim one index identity.",
          id,
        );
      identities.set(key, handle.planDigest);
    }
    next.push(pkg);
  }
  createIndexSelectorExecutor(
    next.flatMap((pkg) => pkg.indexSelectorPrograms ?? []),
  );
  return next;
}

/** Session receipts for checked packages. Only the store can prove approval of a rollback. */
export class IndexSelectorHistory {
  private records = new Map<string, readonly IndexSelectorRevision[]>();

  withPackages(
    packages: readonly ModelIndexPackage[],
    {
      refused,
      approved,
      onConflict,
    }: {
      readonly refused?: Pick<ReadonlySet<string>, "has">;
      readonly approved?: Pick<ReadonlySet<string>, "has">;
      readonly onConflict?: (observed: readonly string[]) => void;
    } = {},
  ): IndexSelectorHistory {
    let next: IndexSelectorHistory | undefined;
    const batch = new Set<string>();
    for (const pkg of packages) {
      for (const program of pkg.indexSelectorPrograms ?? []) {
        const {
          id,
          revision,
          programDigest,
          targetDigest,
          toolchainDigest,
          artifactDigest,
        } = program;
        const key = canonicalJson([id, revision]);
        // A cold loader may observe a package before its store opens. An
        // artifact the store refused must not reserve the revision on reload.
        const seen = (next ?? this).records.get(key) ?? [];
        // A worker can load a correction before it sees the tab's first
        // version. Its durable approval supersedes only earlier provisional
        // observations, never another approval or a sibling in this batch.
        const restoring =
          approved?.has(artifactDigest) && !refused?.has(artifactDigest);
        batch.add(artifactDigest);
        const prior = seen.filter(
          (record) =>
            !refused?.has(record.artifactDigest) &&
            (!restoring ||
              batch.has(record.artifactDigest) ||
              approved?.has(record.artifactDigest) ||
              record.programDigest === programDigest),
        );
        if (prior.some((record) => record.artifactDigest === artifactDigest))
          continue;
        try {
          checkIndexSelectorRevision(program, prior);
        } catch (error) {
          // A delayed refusal can invalidate a receipt from an earlier
          // installation, even after an uninstall or a revision change.
          onConflict?.(prior.map((entry) => entry.artifactDigest));
          throw error;
        }
        // An unrelated edit can replay a still-isolated source.
        if (refused?.has(artifactDigest)) continue;
        if (!next) {
          next = new IndexSelectorHistory();
          next.records = new Map(this.records);
        }
        next.records.set(key, [
          ...prior,
          {
            id,
            revision,
            programDigest,
            targetDigest,
            toolchainDigest,
            artifactDigest,
          },
        ]);
      }
    }
    return next ?? this;
  }
}

type ModelExports = Pick<
  DocumentModelModule,
  "documentModel" | "version" | "indexes"
>;

export function assertSameIndexExports(
  first: ModelExports,
  other: ModelExports,
) {
  if (
    canonicalJson(first.indexes ?? {}) !== canonicalJson(other.indexes ?? {})
  ) {
    throw new ModelIndexError(
      "EXPORT",
      "Conflicting indexes for the same model version.",
      [first.documentModel.global.id, first.version ?? 1],
    );
  }
}
