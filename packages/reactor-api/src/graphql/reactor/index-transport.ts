import {
  getIndexReadLimits,
  queryIndexForCheck,
  queryIndexForDelivery,
  resolveIndexReference,
  subscribeIndexForCheck,
  subscribeIndexForDelivery,
  type ConsistencyToken,
  type IModelIndexClient,
  type IndexCapabilities,
  type IndexPage,
  type IndexProbe,
  type IndexQueryOptions,
} from "@powerhousedao/reactor";
import {
  decodeIndexCatalog,
  decodeIndexExplanation,
  decodeIndexPage,
  IndexQueryError,
  indexDigest,
  normalizeIndexQuery,
  type IndexError,
  type IndexHandle,
  type IndexId,
  type IndexTransportRequest,
} from "document-model";
import { isDeepStrictEqual } from "node:util";
import { graphIndexError } from "../indexes/errors.js";
import {
  checkDelivery,
  retryIndexRead,
  scopedIndexLimits,
} from "../indexes/read-control.js";
import {
  indexRequest,
  typedIndexClient,
  type IndexRequest,
} from "../indexes/request.js";
import type { Context } from "../types.js";
import type {
  MutationCombineIndexBarriersArgs,
  QueryExplainIndexArgs,
  QueryInspectIndexesArgs,
  QueryQueryIndexArgs,
  ReactorIndexId,
  ReactorIndexPage,
  ReactorIndexProbe,
  ReactorIndexRequest,
  ReactorIndexUpdate,
} from "./gen/graphql.js";

function tokenFor(indexBarrier: string): ConsistencyToken {
  return { version: 1, createdAtUtcIso: "", coordinates: [], indexBarrier };
}

export async function combineIndexBarriers(
  _: unknown,
  { formatVersion, references }: MutationCombineIndexBarriersArgs,
  ctx: Context,
) {
  try {
    const scope = indexRequest(ctx);
    if (formatVersion !== 1)
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    if (!references.length || references.some((value) => !value.trim()))
      invalid();
    if (
      Buffer.byteLength(JSON.stringify(references)) > scope.limits.maxQueryBytes
    ) {
      throw new IndexQueryError("INDEX_LIMIT");
    }
    const indexBarrier = await scope.combineBarriers(references.map(tokenFor));
    return { indexBarrier };
  } catch (error) {
    throw graphIndexError(error);
  }
}

function invalid(): never {
  throw new IndexQueryError("INDEX_INVALID_QUERY");
}

function publicId(id: ReactorIndexId): IndexId {
  if (
    id.packageName &&
    id.documentType === undefined &&
    id.version === undefined
  ) {
    return [id.packageName, id.name];
  }
  if (id.documentType && id.version != null && id.packageName === undefined) {
    return [id.documentType, id.version, id.name];
  }
  throw new IndexQueryError("INDEX_DENIED");
}

function probeOf(
  probe: ReactorIndexProbe | null | undefined,
): IndexProbe | undefined {
  if (probe === undefined) return;
  if (
    !probe?.documentId.trim() ||
    probe.arm === null ||
    (probe.arm !== undefined && probe.arm < 0)
  )
    invalid();
  return {
    documentId: probe.documentId,
    ...(probe.arm !== undefined && { arm: probe.arm }),
  };
}

function scopedCapabilities<T extends IndexCapabilities>(
  value: T,
  scope: IndexRequest,
): T {
  const limits = scopedIndexLimits(value.limits, scope);
  return {
    ...value,
    defaults: {
      ...value.defaults,
      limit: limits.defaultPageSize,
      ...(scope.route === "workflow" && {
        consistency: "complete",
        failOnProjectionError: true,
      }),
    },
    modes: {
      ...value.modes,
      ...(scope.route === "workflow" && {
        consistency: value.modes.consistency.filter(
          (mode) => mode === "complete",
        ),
      }),
      ...((scope.route === "workflow" || scope.route === "tool") && {
        subscribe: false,
      }),
    },
    limits,
  };
}

async function bindRequest(
  ctx: Context,
  client: IModelIndexClient,
  request: ReactorIndexRequest,
  lifetime: "read" | "subscription" = "read",
) {
  const scope = indexRequest(ctx);
  const id = publicId(request.id);
  const handle = await resolveIndexReference(client, id, request.planDigest);
  if (handle.scope !== "global") throw new IndexQueryError("INDEX_DENIED");
  if (request.formatVersion !== 1)
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  if (request.kind !== handle.kind) invalid();
  const source: unknown = request.options;
  if (!source || typeof source !== "object" || Array.isArray(source)) invalid();
  const workflow = scope.route === "workflow";
  if (
    workflow &&
    (("consistency" in source && source.consistency !== "complete") ||
      ("failOnProjectionError" in source &&
        source.failOnProjectionError !== true))
  )
    invalid();
  const input = workflow
    ? { ...source, consistency: "complete", failOnProjectionError: true }
    : source;
  const limits = scopedIndexLimits(getIndexReadLimits(client, handle), scope);
  const query = normalizeIndexQuery(handle, input, limits);
  const { consistencyToken } = request;
  if (consistencyToken !== undefined && !consistencyToken?.trim()) invalid();
  const options = { ...input, limit: query.limit, timeoutMs: query.timeoutMs };
  const wire: IndexTransportRequest = {
    formatVersion: 1,
    id:
      id.length === 3
        ? { documentType: id[0], version: id[1], name: id[2] }
        : { packageName: id[0], name: id[1] },
    kind: handle.kind,
    planDigest: request.planDigest,
    options,
    ...(consistencyToken && { consistencyToken }),
  };
  const args: IndexQueryOptions<IndexHandle> = {
    ...options,
    signal:
      lifetime === "subscription"
        ? scope.signal
        : scope.signalFor(query.timeoutMs),
    ...(consistencyToken && {
      consistencyToken: tokenFor(consistencyToken),
    }),
  };
  return { scope, handle, args, wire };
}

type Binding = Awaited<ReturnType<typeof bindRequest>>;

function toPage({ handle, wire }: Binding, page: IndexPage): ReactorIndexPage {
  if ((typeof page.next === "function") !== (page.nextCursor !== undefined)) {
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  }
  const result = decodeIndexPage(handle, wire, {
    ...page,
    nextCursor: page.nextCursor ?? null,
  });
  return { ...result, nextCursor: result.nextCursor ?? null };
}

async function readAndCheck<T>(
  scope: IndexRequest,
  read: () => Promise<T>,
  deadline?: AbortSignal,
): Promise<T> {
  const result = await read();
  scope.beforeRelease(async () => {
    if (!isDeepStrictEqual(result, await read())) retryIndexRead();
  }, deadline);
  return result;
}

async function asCaller<T>(
  ctx: Context | undefined,
  read: (client: IModelIndexClient) => Promise<T>,
): Promise<T> {
  try {
    if (!ctx) throw new IndexQueryError("INDEX_DENIED");
    return await read(typedIndexClient(ctx));
  } catch (error) {
    throw graphIndexError(error);
  }
}

export const indexQueries = {
  inspectIndexes: (
    _: unknown,
    { formatVersion }: QueryInspectIndexesArgs,
    ctx: Context,
  ) =>
    asCaller(ctx, async (client) => {
      if (formatVersion !== 1)
        throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      const scope = indexRequest(ctx);
      return readAndCheck(scope, async () => {
        const catalog = decodeIndexCatalog(await client.inspectIndexes());
        return {
          ...catalog,
          entries: catalog.entries.map((entry) =>
            scopedCapabilities(entry, scope),
          ),
        };
      });
    }),

  queryIndex: (_: unknown, { request }: QueryQueryIndexArgs, ctx: Context) =>
    asCaller(ctx, async (client) => {
      const binding = await bindRequest(ctx, client, request);
      const { scope, handle, args } = binding;
      const {
        page: result,
        finish,
        check,
      } = await queryIndexForDelivery(client, handle, args);
      scope.cursors.track(
        result.nextCursor,
        finish,
        args.cursor && args.snapshot ? check : undefined,
      );
      const page = toPage(binding, result);
      scope.beforeRelease(async () => {
        if (
          isDeepStrictEqual(
            visiblePage(page),
            checkPage(binding, await checkDelivery(check, args)),
          )
        )
          return;
        if (args.cursor && args.snapshot)
          throw new IndexQueryError("INDEX_CURSOR_STALE");
        retryIndexRead();
      }, args.signal);
      return page;
    }),

  explainIndex: (
    _: unknown,
    { request, probe }: QueryExplainIndexArgs,
    ctx: Context,
  ) =>
    asCaller(ctx, async (client) => {
      const { scope, handle, args } = await bindRequest(ctx, client, request);
      const checkedProbe = probeOf(probe);
      return readAndCheck(
        scope,
        async () =>
          scopedCapabilities(
            decodeIndexExplanation(
              await client.explainIndex(handle, args, checkedProbe),
              !!checkedProbe,
            ),
            scope,
          ),
        args.signal,
      );
    }),
};

type Update = { subscribeIndex: ReactorIndexUpdate } | { failure: unknown };

export function resolveIndexUpdate(event: Update) {
  if ("failure" in event) throw graphIndexError(event.failure);
  return event.subscribeIndex;
}

function visiblePage(page: ReactorIndexPage) {
  return { ...page, nextCursor: !!page.nextCursor };
}

function checkPage(
  binding: Binding,
  { hasMore, ...page }: Awaited<ReturnType<typeof queryIndexForCheck>>,
) {
  if (hasMore && !page.results.length)
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  return { ...toPage(binding, page), nextCursor: hasMore };
}

export function subscribeIndex(
  _: unknown,
  { request }: QueryQueryIndexArgs,
  ctx: Context,
) {
  return asCaller(
    ctx,
    async (client): Promise<AsyncIterableIterator<Update>> => {
      const binding = await bindRequest(ctx, client, request, "subscription");
      const { scope, handle, args } = binding;
      if (args.snapshot) invalid();
      let change = Promise.withResolvers<IndexError | undefined>();
      let unsubscribe: (() => void) | undefined;
      let initial: ReactorIndexPage | undefined;
      let digest: string | undefined;
      let shutdown: AbortSignal | undefined;
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        initial = undefined;
        digest = undefined;
        scope.cursors.finish();
        change.resolve(undefined);
        scope.signal.removeEventListener("abort", stop);
        shutdown?.removeEventListener("abort", stop);
        unsubscribe?.();
        unsubscribe = undefined;
      };
      const handlers = () => {
        const pending = change;
        return {
          invalidate: () => pending.resolve(undefined),
          error: (error: IndexError) => pending.resolve(error),
        };
      };
      // A request can close during either the initial or replacement read.
      const attach = (close: () => void) => {
        if (stopped) {
          close();
          return false;
        }
        unsubscribe = close;
        return true;
      };
      try {
        scope.signal.throwIfAborted();
        scope.signal.addEventListener("abort", stop, { once: true });
        const subscription = await subscribeIndexForDelivery(
          client,
          handle,
          args,
          handlers(),
        );
        scope.cursors.track(subscription.page.nextCursor, subscription.finish);
        if (attach(subscription.unsubscribe)) {
          // An owned Reactor stops before the API shutdown hook. Complete
          // the stream before the final reader notification rechecks access.
          shutdown = subscription.shutdownSignal;
          if (shutdown.aborted) stop();
          else {
            shutdown.addEventListener("abort", stop, { once: true });
            initial = toPage(binding, subscription.page);
            digest = indexDigest(visiblePage(initial));
          }
        }
      } catch (error) {
        stop();
        throw error;
      }

      const waitForChange = async () => {
        while (!stopped) {
          const failure = await change.promise;
          if (!unsubscribe) return;
          unsubscribe();
          unsubscribe = undefined;
          await scope.release();
          if (digest === undefined) return;
          if (failure)
            throw new IndexQueryError(
              failure.code,
              failure.repair === "checkOutcome",
            );
          change = Promise.withResolvers<IndexError | undefined>();
          // Re-arm before comparing, without allocating a second continuation
          // while the initial page can still occupy the entire reader quota.
          const current = await subscribeIndexForCheck(
            client,
            handle,
            args,
            handlers(),
          );
          if (!attach(current.unsubscribe)) return;
          if (indexDigest(checkPage(binding, current.page)) !== digest) return;
        }
      };

      const iterator: AsyncIterableIterator<Update> = {
        [Symbol.asyncIterator]() {
          return this;
        },
        async next() {
          if (stopped) return { done: true, value: undefined };
          try {
            const page = initial;
            initial = undefined;
            if (page) {
              await scope.release();
              if (digest === undefined) return { done: true, value: undefined };
              const latest = await queryIndexForCheck(client, handle, args);
              if (indexDigest(checkPage(binding, latest)) !== digest)
                throw new IndexQueryError("INDEX_UNAVAILABLE");
            } else await waitForChange();
            if (digest === undefined) return { done: true, value: undefined };
            if (!page) stop();
            return {
              done: false,
              value: {
                subscribeIndex: { page: page ?? null, invalidated: !page },
              },
            };
          } catch (error) {
            if (digest === undefined) return { done: true, value: undefined };
            stop();
            return { done: false, value: { failure: error } };
          }
        },
        return() {
          stop();
          return Promise.resolve({ done: true as const, value: undefined });
        },
      };
      return iterator;
    },
  );
}
