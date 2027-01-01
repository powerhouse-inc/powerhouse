import type {
  ConsistencyToken,
  IndexCatalogEntry,
  IndexPartition,
  IndexPartitionRead,
  IndexProbeTarget,
  IndexReleaseEvidence,
} from "@powerhousedao/reactor";
import {
  canonicalIndexJson,
  indexDigest,
  indexId,
  IndexQueryError,
  normalizeIndexQuery,
  type IndexDependency,
  type NormalizedIndexQuery,
} from "document-model";
import type { CallerIdentity, IndexRoutes, OwnerGrant } from "./admission.js";
import {
  checkBudget,
  immutable,
  opaqueToken,
  together,
  type CapturedQuery,
  type ReadBudget,
} from "./request.js";
import {
  INDEX_INPUT_WITHDRAWN,
  type IndexPlacementCut,
  type IndexRouteRequest,
  type RoutedIndexPlan,
  type RoutingIndexOptions,
} from "./types.js";

export type RouteCall = {
  readonly identity: CallerIdentity;
  readonly plan: RoutedIndexPlan;
  readonly digest: string;
  readonly kind: string;
  readonly version: number;
  readonly operation: IndexRouteRequest["operation"];
  readonly read: CapturedQuery | undefined;
};

export type Cut = {
  readonly current: () => boolean;
  readonly request: IndexRouteRequest;
  readonly query: NormalizedIndexQuery;
  readonly entry: IndexCatalogEntry;
  readonly partitions: readonly {
    partition: IndexPartition;
    grant: OwnerGrant;
  }[];
  readonly placement: IndexPlacementCut;
  readonly generation: string;
  readonly binding: string;
};

export function cursorBinding(
  call: RouteCall,
  query: NormalizedIndexQuery,
  host: RoutingIndexOptions,
): string {
  const { cursor: _cursor, timeoutMs: _timeout, ...semantic } = query;
  return indexDigest([
    call.identity,
    host.host,
    host.route,
    call.plan.publication,
    indexId(call.plan.handle),
    call.digest,
    semantic,
  ]);
}

function requireCapabilities(
  call: RouteCall,
  query: NormalizedIndexQuery,
  entry: IndexCatalogEntry,
) {
  const { modes } = entry;
  const { search } = entry.signature;
  const channels = search?.kind === "hybrid" ? search.channels : [search];
  const inputs = Array.isArray(query.search?.channels)
    ? query.search.channels
    : [query.search];
  const missingEncoder = channels.some((channel, i) => {
    const input: unknown = inputs[i];
    return (
      channel?.kind === "vector" &&
      !!input &&
      typeof input === "object" &&
      Object.hasOwn(input, "text") &&
      !modes.textEmbeddings?.includes(i)
    );
  });
  if (
    missingEncoder ||
    call.version !== 1 ||
    !modes.kinds.includes(call.plan.handle.kind) ||
    ("selector" in call.plan.handle &&
      !!call.plan.handle.selector &&
      !modes.isolatedSelectors) ||
    !modes.consistency.includes(query.consistency) ||
    (query.snapshot && !modes.snapshot) ||
    (call.operation === "subscribe" && !modes.subscribe)
  ) {
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  }
}

export async function openCut(
  routes: IndexRoutes,
  call: RouteCall,
  budget: ReadBudget,
): Promise<Cut> {
  const { plan, identity, read, operation } = call;
  const admission = await routes.admit(plan, identity, operation, budget);
  const { binding, compatible } = admission;
  if (!read) throw new IndexQueryError("INDEX_INVALID_QUERY");
  const query = immutable(
    normalizeIndexQuery(plan.handle, read.options, admission.entry.limits),
  );
  budget.constrain(binding.expiresAt, query.timeoutMs);
  const choice = query.search?.externalProcessing;
  const entry =
    choice === undefined
      ? admission.entry
      : await routes.withProviders(admission, budget);
  if (
    (choice !== undefined &&
      (typeof choice !== "string" ||
        !entry.externalProcessing.includes(choice))) ||
    (operation === "subscribe" &&
      (query.cursor !== undefined || query.snapshot))
  ) {
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  }
  const { cursor: _cursor, ...normalized } = query;
  const request: IndexRouteRequest = immutable({
    ...binding,
    deadline: budget.deadline,
    query: normalized,
  });
  const { cursor: _reference, ...options } = read.options;
  const partitions = await together(
    plan.owners.map(async (owner) => {
      const { reader, grant, current } = await routes.reader(
        plan,
        { ...request, owner },
        identity,
        budget,
      );
      const partition = await reader.open(plan.handle, {
        ...options,
        limit: query.limit,
        timeoutMs: query.timeoutMs,
        signal: budget.signal,
      });
      if (partition.tenant !== binding.tenant || !partition.generation)
        throw new IndexQueryError("INDEX_UNAVAILABLE");
      return { partition, grant, current };
    }),
  );
  if (
    !compatible ||
    call.digest !== binding.planDigest ||
    call.kind !== plan.handle.kind
  ) {
    throw new IndexQueryError("INDEX_PLAN_MISMATCH");
  }
  requireCapabilities(call, query, entry);
  const placement = await routes.options.placement.capture(
    request,
    budget.signal,
  );
  if (
    placement.tenant !== binding.tenant ||
    !placement.epoch ||
    placement.owners.length !== plan.owners.length ||
    !plan.owners.every((owner) => placement.owners.includes(owner))
  )
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const generation = indexDigest([
    placement.epoch,
    plan.owners.map((name, i) => [name, partitions[i].partition.generation]),
  ]);
  const key = cursorBinding(call, query, routes.options);
  checkBudget(budget);
  return {
    current: () =>
      placement.current() === true &&
      admission.current() &&
      partitions.every(
        ({ current, partition }) =>
          current() &&
          (!partition.catalogCurrent || partition.catalogCurrent() === true),
      ),
    request,
    query,
    entry,
    partitions,
    placement,
    generation,
    binding: key,
  };
}

export function ownerOf(
  cut: Cut,
  documentId: string,
  source: IndexDependency,
): string | undefined {
  const owner = cut.placement.ownerOf(documentId, cut.query.branch, source);
  if (owner === INDEX_INPUT_WITHDRAWN) return;
  if (!owner || !cut.request.owners.includes(owner))
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  return owner;
}

export type RoutedProofs = readonly (readonly ConsistencyToken[])[];

export async function classify(
  routes: IndexRoutes,
  cut: Cut,
  references: readonly string[],
  budget: ReadBudget,
): Promise<RoutedProofs> {
  const { owners } = cut.request;
  const { barriers } = routes.options;
  if (!barriers) return owners.map(() => references.map(opaqueToken));
  const obligations = owners.map(() => new Set<string>());
  for (const proof of references) {
    const verdicts = await barriers.classify(
      proof,
      cut.request,
      cut.placement,
      budget.signal,
    );
    if (verdicts.size !== owners.length)
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    owners.forEach((owner, i) => {
      const verdict = verdicts.get(owner);
      if (verdict?.status === "irrelevant") return;
      if (
        verdict?.status !== "required" ||
        !Array.isArray(verdict.proofs) ||
        !verdict.proofs.length
      ) {
        throw new IndexQueryError("INDEX_UNAVAILABLE");
      }
      for (const reference of verdict.proofs) {
        if (typeof reference !== "string" || !reference.trim())
          throw new IndexQueryError("INDEX_UNAVAILABLE");
        obligations[i].add(reference);
      }
    });
  }
  return obligations.map((proofs) => [...proofs].sort().map(opaqueToken));
}

class CurrentOwnership {
  private active?: Cut;
  constructor(private readonly owner: string) {}

  readonly owns = (id: string, source: IndexDependency): boolean => {
    if (!this.active) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return ownerOf(this.active, id, source) === this.owner;
  };

  async withCut<T>(cut: Cut, read: () => Promise<T>): Promise<T> {
    this.active = cut;
    try {
      return await read();
    } finally {
      this.active = undefined;
    }
  }
}

export type RoutedRead = IndexPartitionRead & {
  readonly grant: OwnerGrant;
  readonly ownership: CurrentOwnership;
};

function copyDocumentIds(ids: unknown): string[] | undefined {
  if (ids === undefined) return;
  if (!Array.isArray(ids)) throw new IndexQueryError("INDEX_UNAVAILABLE");
  const copy: string[] = [];
  for (const id of ids) {
    if (typeof id !== "string" || !id.trim())
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    copy.push(id);
  }
  return copy;
}

export function readPartitions(
  cut: Cut,
  proofs: RoutedProofs,
  probe?: IndexProbeTarget,
): Promise<RoutedRead[]> {
  return together(
    cut.partitions.map(async ({ partition, grant }, i) => {
      const ownership = new CurrentOwnership(cut.request.owners[i]);
      const read = await ownership.withCut(cut, () =>
        partition.read(
          proofs[i],
          ownership.owns,
          cut.request.operation === "explain" ? "explain" : "read",
          probe,
          cut.current,
        ),
      );
      const retainedBytes = cut.query.snapshot ? read.retainedBytes : undefined;
      const internalBytes = cut.query.snapshot ? read.internalBytes : undefined;
      if (
        cut.query.snapshot &&
        (retainedBytes === undefined ||
          !Number.isSafeInteger(retainedBytes) ||
          retainedBytes < 0 ||
          (internalBytes !== undefined &&
            (!Number.isSafeInteger(internalBytes) ||
              internalBytes < retainedBytes)))
      )
        throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      return {
        inputs: structuredClone(read.inputs),
        ...(read.embeddings && {
          embeddings: structuredClone(read.embeddings),
        }),
        grant,
        ownership,
        retainedBytes,
        internalBytes,
        retainedDocuments: copyDocumentIds(read.retainedDocuments),
        retainedAuthority: copyDocumentIds(read.retainedAuthority),
        revalidate: read.revalidate.bind(read),
        confirmProbe: read.confirmProbe?.bind(read),
      };
    }),
  );
}

export async function revalidate(
  routes: IndexRoutes,
  call: RouteCall,
  cut: Cut,
  reads: readonly RoutedRead[],
  references: readonly string[],
  proofs: RoutedProofs,
  pinned: boolean,
  budget: ReadBudget,
): Promise<Cut | undefined> {
  for (;;) {
    const current = await openCut(routes, call, budget);
    if (
      current.generation !== cut.generation ||
      current.binding !== cut.binding
    )
      return;
    const reviewed = await classify(routes, current, references, budget);
    if (canonicalIndexJson(proofs) !== canonicalIndexJson(reviewed)) return;
    const stored: IndexReleaseEvidence[] = [];
    const valid = await together(
      reads.map(async (read, i) =>
        read.grant.revalidate(
          current.partitions[i].grant,
          () =>
            read.ownership.withCut(current, async () => {
              checkBudget(budget);
              if (
                pinned &&
                read.inputs.some(
                  (input) =>
                    !read.ownership.owns(input.documentId, input.dependency),
                )
              )
                return false;
              return read.revalidate(
                pinned ? "snapshot" : "live",
                reviewed[i],
                budget.signal,
              );
            }),
          (confirm, current) => stored.push({ confirm, current }),
        ),
      ),
    );
    checkBudget(budget);
    // Let adapters without a synchronous guard finish their asynchronous
    // decisions before taking a common cut across the owners' stores.
    const pending = stored.filter((proof) => !proof.current);
    const ready =
      pending.length && valid.every((value) => value === true)
        ? await together(pending.map((proof) => proof.confirm(budget.signal)))
        : [];
    checkBudget(budget);
    await routes.checkCaller(call.plan, call.identity);
    checkBudget(budget);
    if (!valid.every((value) => value === true)) return;
    if (!ready.every((value) => value === true)) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      continue;
    }
    if (
      call.operation === "explain" &&
      !pinned &&
      reads.some((read) => typeof read.confirmProbe === "function")
    ) {
      const confirmed = await together(
        reads.map(async (read) =>
          read.confirmProbe ? read.confirmProbe(budget.signal) : true,
        ),
      );
      checkBudget(budget);
      routes.caller(call.identity);
      if (!confirmed.every((value) => value === true)) return;
    }
    if (cut.placement.current() !== true) return;
    // Revalidate the same inputs against a fresh cut if a later callback changed
    // the catalog, the owner policy, the transfer grant or the caller.
    if (current.current()) {
      const confirmed = await together(
        stored.map((proof) => proof.confirm(budget.signal)),
      );
      checkBudget(budget);
      routes.caller(call.identity);
      const live = () =>
        current.current() &&
        stored.every((proof) => !proof.current || proof.current() === true);
      if (confirmed.every((ok) => ok === true) && live())
        return { ...current, current: live };
    }
    checkBudget(budget);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}
