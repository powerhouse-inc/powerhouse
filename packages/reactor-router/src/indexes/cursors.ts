import { IndexCursorStore, indexRetentionBytes } from "@powerhousedao/reactor";
import {
  indexDigest,
  indexId,
  indexHitPosition,
  indexHitRetentionBytes,
  IndexQueryError,
  normalizeIndexQuery,
  type IndexHit,
  type IndexLimits,
} from "document-model";
import type { CallerIdentity } from "./admission.js";
import {
  cursorBinding,
  type Cut,
  type RouteCall,
  type RoutedRead,
} from "./cut.js";
import type { RoutedResult } from "./evaluate.js";
import { RetentionWatch } from "./retention.js";
import type {
  IndexRouteBinding,
  RoutedIndexPlan,
  RoutingIndexOptions,
} from "./types.js";

type PinnedCut = {
  readonly reads: readonly RoutedRead[];
  readonly result: RoutedResult;
  readonly bytes: number;
  readonly internalBytes: number;
};

type Position = {
  readonly id: string;
  readonly binding: string;
  readonly generation: string;
  readonly expires: number;
  readonly last: IndexHit;
  readonly proofs: readonly string[];
  readonly limits: IndexLimits;
  readonly scoring?: string;
  readonly snapshot?: PinnedCut;
  readonly watch: RetentionWatch;
};

function readerKey(
  { tenant, subject, binding }: CallerIdentity,
  { host, route }: RoutingIndexOptions,
  {
    publication,
    id,
    planDigest,
  }: Pick<IndexRouteBinding, "publication" | "id" | "planDigest">,
) {
  return indexDigest([
    tenant,
    host,
    route,
    subject,
    binding,
    publication,
    id,
    planDigest,
  ]);
}

function pin(
  cut: Cut,
  reads: readonly RoutedRead[],
  result: RoutedResult,
  watch: RetentionWatch,
): PinnedCut {
  const inputs = reads.map((read) => read.inputs);
  let bytes =
    watch.bytes() + indexRetentionBytes([inputs, result, cut.request]);
  let privateBytes = watch.privateBytes();
  for (const read of reads) {
    if (read.retainedBytes === undefined)
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    bytes +=
      indexRetentionBytes([read.inputs, read.retainedDocuments]) +
      read.retainedBytes;
    privateBytes +=
      (read.internalBytes ?? read.retainedBytes) -
      read.retainedBytes +
      indexRetentionBytes(read.retainedAuthority);
  }
  for (const hit of result.hits) bytes += indexHitRetentionBytes(hit);
  return { reads, result, bytes, internalBytes: bytes + privateBytes };
}

export class RoutedCursors {
  private readonly positions: IndexCursorStore<Position>;

  constructor(private readonly options: RoutingIndexOptions) {
    this.positions = new IndexCursorStore<Position>({
      maxCursors: options.maxCursors,
      maxCursorBytes: options.maxCursorBytes,
      onDelete: (position) => position.watch.release(position.id),
    });
  }

  private readonly remove = (id: string) => {
    this.positions.delete(id);
  };

  withdrawReader(
    { publication, handle }: RoutedIndexPlan,
    identity: CallerIdentity,
  ) {
    const key = readerKey(identity, this.options, {
      publication,
      id: indexId(handle),
      planDigest: handle.planDigest,
    });
    for (const [id] of this.positions.forReader(key)) this.positions.delete(id);
  }

  capture(cut: Cut, signal: AbortSignal): RetentionWatch {
    const limits = cut.entry.limits;
    const lifetime = limits.snapshotLifetimeMs || limits.maxTimeoutMs;
    const watch = new RetentionWatch(
      this.remove,
      Math.min(Date.now() + lifetime, cut.request.expiresAt),
    );
    watch.observe(this.options, cut, signal);
    return watch;
  }

  resume(cut: Cut): Position | undefined {
    if (!cut.query.cursor) return;
    const position = this.positions.get(cut.query.cursor);
    if (!position || position.binding !== cut.binding)
      throw new IndexQueryError("INDEX_CURSOR_STALE");
    if (position.generation !== cut.generation) this.invalidate(cut);
    return position;
  }

  complete(cut: Cut) {
    if (cut.query.cursor) this.positions.consume(cut.query.cursor);
  }

  invalidate(cut: Cut): never {
    const position = cut.query.cursor
      ? this.positions.get(cut.query.cursor)
      : undefined;
    if (position?.binding === cut.binding) position.watch.invalidate();
    throw new IndexQueryError("INDEX_CURSOR_STALE");
  }

  withdraw(call: RouteCall): void {
    const cursor = call.read?.options.cursor;
    if (!call.read || typeof cursor !== "string") return;
    const position = this.positions.get(cursor);
    if (!position?.snapshot) return;
    const { handle } = call.plan;
    if (handle.kind !== call.kind || handle.formatVersion !== call.version)
      return;
    try {
      const query = normalizeIndexQuery(
        handle,
        call.read.options,
        position.limits,
      );
      if (cursorBinding(call, query, this.options) === position.binding)
        position.watch.invalidate();
    } catch {
      return;
    }
  }

  save(
    cut: Cut,
    hit: IndexHit,
    proofs: readonly string[],
    reads: readonly RoutedRead[],
    result: RoutedResult,
    watch: RetentionWatch,
    pinned?: PinnedCut,
  ): string {
    watch.requireCoverage();
    const reader = readerKey(cut.request, this.options, cut.request);
    const cursor = crypto.randomUUID();
    const limits = cut.entry.limits;
    const last = indexHitPosition(hit);
    const value = {
      id: cursor,
      binding: cut.binding,
      generation: cut.generation,
      last,
      proofs,
      limits,
      expires: watch.expires,
      scoring: result.scoring,
    };
    const snapshot = cut.query.snapshot
      ? (pinned ?? pin(cut, reads, result, watch))
      : undefined;
    if (!snapshot && cut.request.id.length === 3)
      watch.keepAnchor(cut, reads, last.documentId);
    const bytes =
      indexRetentionBytes(value) +
      indexHitRetentionBytes(last) +
      (snapshot ? 0 : watch.bytes());
    // A full quota can rotate the consumed position. Attach the successor
    // first so the final reference to a shared snapshot never drops to zero.
    watch.retain(cursor);
    try {
      this.positions.set(
        cursor,
        { ...value, watch, snapshot },
        {
          reader,
          limits,
          bytes,
          internalBytes: snapshot ? bytes : bytes + watch.privateBytes(),
          replace: cut.query.cursor,
          ...(snapshot && {
            pin: {
              identity: snapshot,
              bytes: snapshot.bytes,
              internalBytes: snapshot.internalBytes,
            },
          }),
        },
      );
    } catch (error) {
      watch.release(cursor);
      throw error;
    }
    return cursor;
  }
}
