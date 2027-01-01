import {
  combineWriteReceipts,
  filterIndexBarrier,
  mergeWriteConsistencyTokens,
  resolveIndexBarrier,
  type ConsistencyToken,
  type IndexBarrierOccurrence,
  type InProcessReactorModule,
} from "@powerhousedao/reactor";
import { indexDigest, indexFailure, IndexQueryError } from "document-model";
import { immutable, opaqueToken, unrefTimer, withinBudget } from "./request.js";
import type {
  IndexBarrierWriter,
  IndexPlacementCut,
  IndexRouteRequest,
  RoutedBarrierVerdict,
  RoutedIndexBarriers,
  RoutingIndexOptions,
} from "./types.js";

type Member = readonly [origin: string, proof: string];

type Composition = {
  readonly binding: string;
  readonly expiresAt: number;
  readonly members: readonly Member[];
};

export interface IndexBarrierJournal {
  get(reference: string): Promise<Composition | undefined>;
  put(reference: string, composition: Composition): Promise<void>;
}

export type RoutedBarrierEvidence = {
  readonly origin: string;
  readonly owner: string;
  readonly occurrences: readonly IndexBarrierOccurrence[];
  readonly request: IndexRouteRequest;
  readonly placement: IndexPlacementCut;
};

export type IndexBarrierCoordinatorOptions = {
  readonly host: string;
  readonly tenant: string;
  readonly route: string;
  readonly origins?: Readonly<
    Record<string, InProcessReactorModule["database"]>
  >;
  readonly journal?: IndexBarrierJournal;
  readonly lifetimeMs?: number;
  irrelevant?(
    evidence: RoutedBarrierEvidence,
    signal: AbortSignal,
  ): Promise<boolean> | boolean;
};

function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export function contextKey(writer: IndexBarrierWriter): string {
  return indexDigest([
    writer.host,
    writer.tenant,
    writer.route,
    writer.binding,
    writer.subject.address ?? null,
    writer.subject.key ?? null,
    writer.expiresAt,
  ]);
}

function memoryJournal(): IndexBarrierJournal {
  const entries = new Map<string, Composition>();
  return {
    get(reference) {
      return Promise.resolve(entries.get(reference));
    },
    put(reference, composition) {
      entries.set(reference, composition);
      const timer = setTimeout(
        () => entries.delete(reference),
        composition.expiresAt - Date.now(),
      );
      unrefTimer(timer);
      return Promise.resolve();
    },
  };
}

export class IndexBarrierCoordinator implements RoutedIndexBarriers {
  private readonly journal: IndexBarrierJournal;
  private readonly lifetime: number;

  constructor(private readonly options: IndexBarrierCoordinatorOptions) {
    this.lifetime = options.lifetimeMs ?? 86_400_000;
    if (
      !Number.isSafeInteger(this.lifetime) ||
      this.lifetime <= 0 ||
      this.lifetime > 2_147_483_647 ||
      !options.tenant ||
      !options.host ||
      !options.route ||
      (options.origins
        ? !Object.keys(options.origins).length
        : !!options.irrelevant)
    ) {
      throw new TypeError("Invalid index barrier authority.");
    }
    this.journal = options.journal ?? memoryJournal();
  }

  private verifyWriter(writer: IndexBarrierWriter) {
    const { tenant, host, route } = this.options;
    if (
      tenant !== writer.tenant ||
      host !== writer.host ||
      route !== writer.route ||
      !writer.binding ||
      writer.expiresAt <= Date.now()
    )
      unavailable();
  }

  private async origin(member: Member, writer: IndexBarrierWriter) {
    const [origin, proof] = member;
    if (!this.options.origins) {
      if (!filterIndexBarrier(opaqueToken(proof), writer.subject).indexBarrier)
        unavailable();
      return { member, occurrences: [] };
    }
    if (!Object.hasOwn(this.options.origins, origin)) unavailable();
    const database = this.options.origins[origin];
    const occurrences = await resolveIndexBarrier(
      database,
      opaqueToken(proof),
      writer.subject,
    );
    if (
      occurrences.some(
        (row) => row.mappedFrom || row.origin[0] !== writer.tenant,
      )
    )
      unavailable();
    return { member, occurrences };
  }

  private async verify(proof: string, writer: IndexBarrierWriter) {
    if (!proof) unavailable();
    this.verifyWriter(writer);
    const stored = await this.journal.get(proof);
    if (
      !stored ||
      stored.binding !== contextKey(writer) ||
      stored.expiresAt <= Date.now() ||
      !stored.members.length
    )
      unavailable();
    const verified = await Promise.all(
      stored.members.map((member) => this.origin(member, writer)),
    );
    return { verified, expiresAt: stored.expiresAt };
  }

  async issue(
    origin: string,
    proof: string,
    writer: IndexBarrierWriter,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    this.verifyWriter(writer);
    signal.throwIfAborted();
    const member: Member = [origin, proof];
    try {
      await this.origin(member, writer);
    } catch {
      return;
    }
    const expiresAt = Math.min(writer.expiresAt, Date.now() + this.lifetime);
    if (expiresAt <= Date.now()) unavailable();
    const reference = crypto.randomUUID();
    signal.throwIfAborted();
    await this.journal.put(
      reference,
      immutable({ binding: contextKey(writer), expiresAt, members: [member] }),
    );
    return reference;
  }

  async combine(
    proofs: readonly string[],
    writer: IndexBarrierWriter,
    signal: AbortSignal,
  ): Promise<string> {
    if (!proofs.length) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    const members = new Map<string, Member>();
    let expiresAt = Math.min(writer.expiresAt, Date.now() + this.lifetime);
    for (const proof of new Set(proofs)) {
      signal.throwIfAborted();
      const result = await this.verify(proof, writer);
      expiresAt = Math.min(expiresAt, result.expiresAt);
      for (const { member } of result.verified)
        members.set(JSON.stringify(member), member);
    }
    signal.throwIfAborted();
    if (expiresAt <= Date.now()) unavailable();
    const reference = crypto.randomUUID();
    await this.journal.put(
      reference,
      immutable({
        binding: contextKey(writer),
        expiresAt,
        members: [...members.values()],
      }),
    );
    return reference;
  }

  async classify(
    proof: string,
    request: IndexRouteRequest,
    placement: IndexPlacementCut,
    signal: AbortSignal,
  ): Promise<ReadonlyMap<string, RoutedBarrierVerdict>> {
    signal.throwIfAborted();
    const { verified, expiresAt } = await this.verify(proof, request);
    const verdicts = new Map<string, RoutedBarrierVerdict>();
    for (const owner of request.owners) {
      const required: string[] = [];
      for (const {
        member: [origin, reference],
        occurrences,
      } of verified) {
        signal.throwIfAborted();
        const evidence = { origin, owner, occurrences, request, placement };
        if ((await this.options.irrelevant?.(evidence, signal)) !== true)
          required.push(reference);
      }
      verdicts.set(
        owner,
        required.length
          ? { status: "required", proofs: required }
          : { status: "irrelevant" },
      );
    }
    if (expiresAt <= Date.now()) unavailable();
    return verdicts;
  }
}

export function currentWriter(
  options: RoutingIndexOptions,
): IndexBarrierWriter {
  const caller = options.caller();
  if (
    !caller?.subject ||
    !caller.binding ||
    caller.tenant !== options.tenant ||
    !Number.isSafeInteger(caller.expiresAt) ||
    caller.expiresAt <= Date.now()
  )
    throw new IndexQueryError("INDEX_DENIED");
  const { host, tenant, route } = options;
  return immutable({
    host,
    tenant,
    route,
    binding: caller.binding,
    subject: {
      ...(caller.subject.address !== undefined && {
        address: caller.subject.address,
      }),
      ...(caller.subject.key !== undefined && { key: caller.subject.key }),
    },
    expiresAt: caller.expiresAt,
  });
}

export async function combineRoutedWrites(
  options: RoutingIndexOptions | undefined,
  tokens: readonly ConsistencyToken[],
  signal?: AbortSignal,
): Promise<ConsistencyToken> {
  try {
    signal?.throwIfAborted();
    const receipts = structuredClone(tokens);
    if (!options?.barriers?.combine)
      return await mergeWriteConsistencyTokens(receipts);
    const barriers = options.barriers;
    return await withinBudget({ options: {}, signal }, async (budget) =>
      combineWriteReceipts(receipts, async (parts) => {
        const writer = currentWriter(options);
        const proof = await barriers.combine!(
          parts.map((part) => part.indexBarrier!),
          writer,
          budget.signal,
        );
        if (contextKey(writer) !== contextKey(currentWriter(options)))
          throw new IndexQueryError("INDEX_DENIED");
        return proof;
      }),
    );
  } catch (error) {
    throw new IndexQueryError(
      signal?.aborted ? "INDEX_TIMEOUT" : indexFailure(error).code,
      true,
    );
  }
}
