import {
  encodeIndexText,
  embeddedIndexQuery,
  indexScoringDigest,
} from "./embeddings.js";
import { readPublishedEntry } from "./published-entry.js";
import { authorityRevision, beginRelease, finishRelease } from "./authority.js";
import type { ProviderRequestGuard } from "./providers/serving.js";
import type { IndexProbeTarget } from "./probe.js";
import { matches, readCandidates, type IndexProbeEvidence } from "./scan.js";
import { IndexReadSuperseded, type IndexReadCut } from "./cuts.js";
import { readIndexCandidates } from "./materialized/index.js";
import { readIndexHistory } from "./history/read.js";
import { indexDigest } from "document-model";
import {
  compareIndexHits,
  evaluatePackageIndex,
  IndexQueryError,
  type IndexContribution,
  type IndexDependency,
  type IndexHit,
} from "document-model";
import { IndexReaderIdentity, IndexVisibility } from "./access.js";
import type { IndexPage } from "./types.js";

export interface Witness {
  readonly documentId: string;
  readonly dependency: IndexDependency;
  readonly allowed: boolean;
  readonly source: "known" | "unresolved";
}
export interface IndexResult extends AuthorizationEvidence {
  readonly hits: readonly IndexHit[];
  readonly partial: boolean;
  readonly ranking?: IndexPage["ranking"];
  readonly scoring?: string;
  readonly witnesses: readonly Witness[];
  readonly folders: readonly [string, string][];
  readonly generation: string;
}

export function contributionRows(
  dependencies: readonly IndexDependency[],
): Record<string, IndexContribution[]> {
  return Object.fromEntries(
    dependencies.map(
      ({ alias }) => [alias, [] as IndexContribution[]] as const,
    ),
  );
}

function folderWitness(visibility: IndexVisibility, alias: string) {
  const group = visibility.folders(alias);
  if (!group) throw new IndexQueryError("INDEX_UNAVAILABLE");
  return indexDigest([group.drive, [...group.folders].sort()]);
}

export interface IndexPartitionInput {
  readonly dependency: IndexDependency;
  readonly documentId: string;
  readonly hit?: IndexHit;
  readonly contribution?: IndexContribution;
  readonly failure?: string;
  readonly required?: boolean;
}
export interface AuthorizationEvidence {
  readonly cut?: IndexReadCut;
  readonly probe?: IndexProbeEvidence;
  readonly historyDocuments?: ReadonlySet<string>;
  readonly generation: string;
  readonly witnesses: readonly Witness[];
  readonly folders: readonly [string, string][];
  readonly inheritance?: ReturnType<IndexVisibility["inheritance"]>;
  readonly revalidate?: (
    signal: AbortSignal,
    visibility: IndexVisibility,
  ) => Promise<boolean>;
}
export interface VisibleInputs extends AuthorizationEvidence {
  readonly unavailable: boolean;
  readonly inputs: readonly IndexPartitionInput[];
}

interface InputOptions {
  readonly after?: IndexHit;
  readonly required: ReadonlySet<string>;
  readonly owns?: (documentId: string, dependency: IndexDependency) => boolean;
  readonly livePage?: boolean;
  readonly probe?: IndexProbeTarget;
}

export async function visibleInputs(
  visibility: IndexVisibility,
  generation: string,
  {
    after,
    required,
    owns = () => true,
    livePage = false,
    probe: target,
  }: InputOptions,
): Promise<VisibleInputs> {
  const { plan, query, signal } = visibility;
  const { handle } = plan;
  const { cut, found, probe } = await readCandidates(
    { visibility, generation, after, owns, probe: target },
    livePage,
  );
  const witnesses = new Map<string, Witness>();
  const folders: [string, string][] = [];
  const inputs: IndexPartitionInput[] = [];
  let unavailable = false;
  for (const dep of handle.dependencies) {
    if (!probe && dep.kind === "drive-folder") {
      const group = visibility.folders(dep.alias);
      if (!group) throw new IndexQueryError("INDEX_UNAVAILABLE");
      if (!owns(group.drive, dep)) continue;
      folders.push([dep.alias, folderWitness(visibility, dep.alias)]);
      for (const nodeId of group.folders)
        inputs.push({
          dependency: dep,
          documentId: group.drive,
          contribution: {
            branch: query.branch,
            documentId: group.drive,
            columns: { nodeId },
          },
        });
    }
  }
  for (let offset = 0; offset < found.length; offset += 64) {
    signal.throwIfAborted();
    const batch = found
      .slice(offset, offset + 64)
      .filter((row) => owns(row.documentId, row.dependency));
    await visibility.prefetch(batch);
    for (const candidate of batch) {
      const { documentId, dependency: dep } = candidate;
      const source = candidate.unknown ? "unresolved" : "known";
      const allowed = await visibility.permits(documentId, dep, source);
      const key = JSON.stringify([
        documentId,
        dep.alias,
        dep.documentType,
        dep.version,
        source,
      ]);
      witnesses.set(key, { documentId, dependency: dep, allowed, source });
      if (!allowed || (probe && !candidate.failure)) continue;
      const base = {
        documentId,
        dependency: dep,
        ...(required.has(documentId) && { required: true }),
      };
      if (candidate.unknown) {
        if (query.consistency === "complete" || required.has(documentId))
          unavailable = true;
        else inputs.push({ ...base, failure: "PH-DM-INDEX-SOURCE" });
      } else if (candidate.failure) {
        inputs.push({ ...base, failure: candidate.failure });
      } else if (candidate.entry !== undefined) {
        const record = readPublishedEntry(
          handle,
          query,
          documentId,
          candidate.entry,
          candidate.sortKey,
        );
        if (!record) unavailable = true;
        else if (
          "contribution" in record ||
          matches(handle, record.hit, query, after)
        )
          inputs.push({ ...base, ...record });
      }
    }
  }
  const evidence = {
    cut,
    ...(probe && { probe }),
    inputs,
    unavailable,
    witnesses: [...witnesses.values()],
    folders,
    generation,
  };
  const historical = handle.dependencies.filter(
    (dep) => dep.kind === "operations" || dep.kind === "external",
  );
  if (probe || !historical.length)
    return { ...evidence, inheritance: visibility.inheritance() };
  const history = await readIndexHistory(visibility, generation, owns);
  const historyDocuments = new Set<string>();
  for (const dep of historical) {
    for (const contribution of history.rows[dep.alias] ?? []) {
      const { documentId } = contribution;
      if (!owns(documentId, dep)) continue;
      historyDocuments.add(documentId);
      inputs.push({ documentId, dependency: dep, contribution });
    }
  }
  return {
    ...evidence,
    inheritance: visibility.inheritance(),
    revalidate: history.revalidate,
    historyDocuments,
  };
}

export async function executeIndex(
  visibility: IndexVisibility,
  generation: string,
  after: IndexHit | undefined,
  required: ReadonlySet<string>,
  holdSnapshot: boolean,
) {
  const evidence = await visibleInputs(visibility, generation, {
    after,
    required,
    livePage: true,
  }).catch((error: unknown) => {
    if (error instanceof IndexReadSuperseded) return undefined;
    throw error;
  });
  if (!evidence) return;
  const outcome = await evaluateVisible(visibility, evidence, after).then(
    (result) => ({ ok: true as const, result }),
    (error) => ({ ok: false as const, error: error as unknown }),
  );
  const { retention } = visibility.context.store;
  if (
    outcome.ok &&
    (holdSnapshot || outcome.result.hits.length > visibility.query.limit)
  )
    await retention.reserve(visibility.signal);
  const revision = retention.revision;
  if (
    !(await checkRelease(visibility, evidence)) ||
    revision !== retention.revision
  )
    return;
  if (!outcome.ok) throw outcome.error;
  return outcome.result;
}

async function evaluateVisible(
  visibility: IndexVisibility,
  { inputs, unavailable, ...evidence }: VisibleInputs,
  after?: IndexHit,
): Promise<IndexResult> {
  if (unavailable) throw new IndexQueryError("INDEX_UNAVAILABLE");
  const { plan, query: requested } = visibility;
  const { handle } = plan;
  const query = requested.search
    ? embeddedIndexQuery(
        handle,
        requested,
        await encodeIndexText(visibility),
        plan.limits,
      )
    : requested;
  const { generation } = evidence;
  const rows = contributionRows(handle.dependencies);
  const hits: IndexHit[] = [];
  let ranking: IndexPage["ranking"];
  let partial = false;
  for (const input of inputs) {
    if (input.failure) {
      if (
        query.failOnProjectionError ||
        handle.requiresStrict ||
        query.snapshot ||
        input.required
      )
        throw new IndexQueryError("INDEX_INCOMPLETE");
      partial = true;
    }
    if (input.hit) hits.push(input.hit);
    if (input.contribution)
      rows[input.dependency.alias].push(input.contribution);
  }
  if (handle.source === "package") {
    const { providers } = visibility.context.store;
    const candidates = await readIndexCandidates(
      visibility.context.store.database,
      handle,
      generation,
      query.branch,
      rows,
      plan.limits,
    );
    const computed =
      providers && handle.kind !== "ordered"
        ? await providers.evaluate(
            plan,
            generation,
            rows,
            query,
            visibility.signal,
            providerRequestGuard(visibility, evidence),
          )
        : evaluatePackageIndex(handle, rows, query, candidates, plan.limits);
    for (const hit of computed)
      if (matches(handle, hit, query, after)) hits.push(hit);
    ranking = computed.ranking;
    if ("partial" in computed && computed.partial === true) {
      if (
        query.failOnProjectionError ||
        query.snapshot ||
        handle.requiresStrict
      )
        throw new IndexQueryError("INDEX_INCOMPLETE");
      partial = true;
    }
  }
  hits.sort(
    (a, b) =>
      compareIndexHits(handle, a, b) * (query.direction === "desc" ? -1 : 1),
  );
  return {
    hits,
    partial,
    ...evidence,
    ...(ranking && { ranking }),
    scoring: indexScoringDigest(query, rows, ranking),
  };
}

/** A refused request may still use the local result, subject to the usual release checks. */
export function providerRequestGuard(
  visibility: IndexVisibility,
  evidence: AuthorizationEvidence,
  transferCurrent?: () => boolean,
): ProviderRequestGuard | undefined {
  const { context, subject, query, plan } = visibility;
  if (query.search?.externalProcessing === undefined) return;
  const reader = new IndexReaderIdentity(context, subject);
  const revision = authorityRevision(context, subject);
  const catalog = context.store.catalogVersion;
  const current = () => {
    try {
      return (
        (!transferCurrent || transferCurrent() === true) &&
        reader.matches(context, plan) &&
        context.store.current(plan) &&
        context.store.catalogVersion === catalog &&
        authorityRevision(context, subject) === revision
      );
    } catch {
      return false;
    }
  };
  return {
    current,
    confirm: async () =>
      current() &&
      (await checkRelease(visibility, evidence).catch(() => false)),
  };
}

async function confirmWitnesses(
  current: IndexVisibility,
  witnesses: readonly Witness[],
) {
  for (let offset = 0; offset < witnesses.length; offset += 64) {
    const batch = witnesses.slice(offset, offset + 64);
    await current.prefetch(batch);
    for (const row of batch) {
      try {
        if (
          (await current.permits(
            row.documentId,
            row.dependency,
            row.source,
          )) !== row.allowed
        )
          return false;
      } catch (error) {
        if (error instanceof IndexReadSuperseded) return false;
        throw error;
      }
    }
  }
  return true;
}

export async function checkRelease(
  visibility: IndexVisibility,
  result: AuthorizationEvidence,
  excluded: readonly Witness[] = [],
) {
  const evidence = excluded.length
    ? { ...result, witnesses: [...result.witnesses, ...excluded] }
    : result;
  const { context, plan, query, subject, signal } = visibility;
  for (;;) {
    signal.throwIfAborted();
    const current = new IndexVisibility(context, subject, plan, query, signal);
    const start = await beginRelease(current);
    await current.requireAdmission();
    await current.authorizeContainers();
    if (
      (await context.store.serving(plan, signal)).generation !==
      result.generation
    )
      return false;
    if (result.cut && result.cut.expires <= Date.now())
      throw new IndexQueryError("INDEX_CURSOR_STALE");
    if (result.revalidate && !(await result.revalidate(signal, current)))
      return false;
    for (const [alias, digest] of result.folders)
      if (folderWitness(current, alias) !== digest) return false;
    if (!(await confirmWitnesses(current, result.witnesses))) return false;
    // A new proof can be too recent without invalidating the original cursor.
    if (excluded.length && !(await confirmWitnesses(current, excluded)))
      throw new IndexQueryError("INDEX_CURSOR_STALE");
    if (result.inheritance?.digest !== current.inheritance()?.digest)
      return false;
    const decision = await finishRelease(current, evidence, start);
    if (decision !== "retry") return decision === "current";
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}
