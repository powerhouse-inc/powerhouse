import type {
  IModelIndexClient,
  IndexPage,
  IndexQueryArgs,
  IndexQueryOptions,
  IndexSubscription,
  IndexSubscriptionHandlers,
} from "@powerhousedao/reactor";
import {
  decodeIndexCatalog,
  decodeIndexExplanation,
  decodeIndexPage,
  indexTransportError,
  indexTransportRequest,
  IndexQueryError,
  isIndexError,
  type IndexHandle,
  type IndexHitOf,
  type IndexTransportRequest,
} from "document-model";
import { print } from "graphql";
import { createClient } from "graphql-ws/client";
import {
  SubscribeIndexDocument,
  type SubscribeIndexSubscription,
} from "../graphql/gen/schema.js";
import type { ReactorGraphQLClient } from "../graphql/types.js";
import type { BearerTokenProvider } from "./auth.js";
import {
  makeAuthConnectionParams,
  isAuthRefusalClose,
} from "./subscriptions.js";
import { isDeadlineError } from "./transport.js";

export function indexResponseError(error: unknown, mutation = false) {
  if (!error || typeof error !== "object" || !("response" in error)) return;
  const response = error.response;
  if (response && typeof response === "object" && "errors" in response) {
    return indexTransportError(response.errors, mutation);
  }
}

function transportFailure(error: unknown): IndexQueryError {
  if (isIndexError(error)) {
    const uncertain = error.repair === "checkOutcome";
    const failure = new IndexQueryError(error.code, uncertain);
    const details =
      "errors" in error
        ? indexTransportError(error.errors, uncertain)
        : undefined;
    return details
      ? Object.assign(failure, {
          errors: details.errors,
          ...(details.path && { path: details.path }),
        })
      : failure;
  }
  const mapped = indexResponseError(error) ?? indexTransportError(error);
  if (mapped) return mapped;
  const status = (error as { response?: { status?: number } } | null)?.response
    ?.status;
  if (status === 401 || status === 403 || isAuthRefusalClose(error)) {
    return new IndexQueryError("INDEX_DENIED");
  }
  return new IndexQueryError(
    isDeadlineError(error) ? "INDEX_TIMEOUT" : "INDEX_UNAVAILABLE",
  );
}

function readSignal(
  request: IndexTransportRequest,
  signal?: AbortSignal,
): AbortSignal | undefined {
  const timeout = request.options.timeoutMs;
  if (typeof timeout !== "number") return signal;
  const deadline = AbortSignal.timeout(timeout);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

async function read<T>(
  run: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  const canceled = Promise.withResolvers<never>();
  const onAbort = () => canceled.reject(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const result = await (signal
      ? Promise.race([run(), canceled.promise])
      : run());
    signal?.throwIfAborted();
    return result;
  } catch (error) {
    if (signal?.aborted) {
      if (isDeadlineError(signal.reason))
        throw new IndexQueryError("INDEX_TIMEOUT");
      throw signal.reason;
    }
    throw transportFailure(error);
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

function headers(request?: IndexTransportRequest) {
  const drive = request?.options.driveId;
  return {
    "Cache-Control": "no-store",
    ...(typeof drive === "string" && { "Drive-Id": drive }),
  };
}

type LiveOptions = {
  readonly url?: string;
  readonly tokenProvider: BearerTokenProvider;
  readonly subscriptions: Set<() => void>;
};

export function graphQLModelIndexes(
  sdk: Partial<
    Pick<ReactorGraphQLClient, "QueryIndex" | "ExplainIndex" | "InspectIndexes">
  >,
  live: LiveOptions,
): IModelIndexClient {
  async function query<H extends IndexHandle>(
    handle: H,
    request: IndexTransportRequest,
    signal?: AbortSignal,
  ): Promise<IndexPage<IndexHitOf<H>>> {
    const abort = readSignal(request, signal);
    return read(async () => {
      if (!sdk.QueryIndex)
        throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      const data = await sdk.QueryIndex({ request }, headers(request), abort);
      return page(handle, request, data.queryIndex, signal);
    }, abort);
  }

  function page<H extends IndexHandle>(
    handle: H,
    request: IndexTransportRequest,
    result: unknown,
    signal?: AbortSignal,
  ): IndexPage<IndexHitOf<H>> {
    const decoded = decodeIndexPage(handle, request, result);
    const cursor = decoded.nextCursor;
    if (!cursor) return decoded;
    return {
      ...decoded,
      next: () =>
        query(
          handle,
          { ...request, options: { ...request.options, cursor } },
          signal,
        ),
    };
  }

  return {
    async queryIndex<H extends IndexHandle>(
      handle: H,
      ...[options]: IndexQueryArgs<NoInfer<H>>
    ) {
      const { request, signal } = indexTransportRequest(handle, options);
      return query(handle, request, signal);
    },
    inspectIndexes() {
      return read(async () => {
        if (!sdk.InspectIndexes)
          throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
        const data = await sdk.InspectIndexes({ formatVersion: 1 }, headers());
        const catalog = decodeIndexCatalog(data.inspectIndexes);
        if (!live.url) {
          for (const entry of catalog.entries) entry.modes.subscribe = false;
        }
        return catalog;
      });
    },
    async explainIndex(handle, options, probe) {
      const { request, signal } = indexTransportRequest(handle, options);
      const abort = readSignal(request, signal);
      return read(async () => {
        if (!sdk.ExplainIndex)
          throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
        const data = await sdk.ExplainIndex(
          { request, probe },
          headers(request),
          abort,
        );
        const result = decodeIndexExplanation(
          data.explainIndex,
          probe !== undefined,
        );
        if (!live.url) result.modes.subscribe = false;
        return result;
      }, abort);
    },
    async subscribeIndex<H extends IndexHandle>(
      handle: H,
      options: IndexQueryOptions<NoInfer<H>>,
      handlers: IndexSubscriptionHandlers,
    ): Promise<IndexSubscription<IndexHitOf<H>>> {
      const { request, signal } = indexTransportRequest(handle, options);
      if (request.options.snapshot)
        throw new IndexQueryError("INDEX_INVALID_QUERY");
      if (!live.url) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      signal?.throwIfAborted();
      const connection = createClient({
        url: live.url,
        connectionParams: makeAuthConnectionParams(
          live.tokenProvider,
          live.url,
        ),
        retryAttempts: 0,
      });
      return new Promise((resolve, reject) => {
        let established = false;
        let closed = false;
        let cancel: (() => void) | undefined;
        let delivery: ReturnType<typeof setTimeout> | undefined;
        const deadline = readSignal(request);
        const stop = () => {
          if (closed) return;
          closed = true;
          clearTimeout(delivery);
          live.subscriptions.delete(abort);
          deadline?.removeEventListener("abort", timeout);
          signal?.removeEventListener("abort", abort);
          cancel?.();
          void connection.dispose();
        };
        const deliver = (notify: () => void) => {
          if (closed || delivery !== undefined) return;
          delivery = setTimeout(() => {
            stop();
            notify();
          }, 0);
        };
        const abort = () => {
          stop();
          if (!established) {
            const reason: unknown = signal?.reason;
            reject(
              reason instanceof Error
                ? reason
                : new DOMException("Closed", "AbortError"),
            );
          }
        };
        const fail = (error: unknown) => {
          if (closed) return;
          const failure = transportFailure(error);
          if (established) deliver(() => handlers.error(failure));
          else {
            stop();
            reject(failure);
          }
        };
        const timeout = () => fail(new IndexQueryError("INDEX_TIMEOUT"));
        signal?.addEventListener("abort", abort, { once: true });
        deadline?.addEventListener("abort", timeout, { once: true });
        live.subscriptions.add(abort);
        try {
          cancel = connection.subscribe<SubscribeIndexSubscription>(
            {
              operationName: "SubscribeIndex",
              query: print(SubscribeIndexDocument),
              variables: { request },
            },
            {
              next(result) {
                if (closed) return;
                if (result.errors) return fail(result.errors);
                const update = result.data?.subscribeIndex;
                if (
                  established &&
                  update?.invalidated === true &&
                  update.page === null
                ) {
                  deliver(() => handlers.invalidate());
                } else if (
                  !established &&
                  update?.invalidated === false &&
                  update.page
                ) {
                  try {
                    const initial = page(handle, request, update.page, signal);
                    deadline?.removeEventListener("abort", timeout);
                    established = true;
                    resolve({ page: initial, unsubscribe: stop });
                  } catch (error) {
                    fail(error);
                  }
                } else fail(new IndexQueryError("INDEX_UNAVAILABLE"));
              },
              error: fail,
              complete: () => fail(new IndexQueryError("INDEX_UNAVAILABLE")),
            },
          );
          if (!live.subscriptions.has(abort)) cancel();
        } catch (error) {
          fail(error);
        }
      });
    },
  };
}
