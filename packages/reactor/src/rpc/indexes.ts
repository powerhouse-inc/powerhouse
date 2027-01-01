import { withDeadline } from "../indexes/deadline.js";
import {
  canonicalIndexJson,
  captureIndexOptions,
  decodeIndexCatalog,
  decodeIndexExplanation,
  decodeIndexPage,
  indexFailure,
  IndexQueryError,
  type IndexHandle,
  type IndexHitOf,
} from "document-model";
import {
  supportsModelIndexes,
  type IModelIndexClient,
  type IndexPage,
  type IndexProbe,
  type IndexQueryArgs,
  type IndexQueryOptions,
  type IndexSubscription,
  type IndexSubscriptionHandlers,
} from "../indexes/types.js";
import type { MessageRouter } from "./message-router.js";
import type { SubscriptionStore } from "./subscription.js";
import type { IRpcTransport } from "./transport.js";

type Call = (method: string, args: unknown[]) => Promise<unknown>;
type Options = IndexQueryOptions<IndexHandle>;
type Reference = Pick<
  IndexHandle,
  | "name"
  | "source"
  | "planDigest"
  | "kind"
  | "formatVersion"
  | "documentType"
  | "version"
  | "packageName"
>;

function reference(handle: IndexHandle): Reference {
  const {
    source,
    name,
    planDigest,
    kind,
    formatVersion,
    documentType,
    version,
    packageName,
  } = handle;
  return {
    source,
    name,
    planDigest,
    kind,
    formatVersion,
    documentType,
    version,
    packageName,
  };
}

function request(options: Options | null = {}) {
  if (
    options === null ||
    typeof options !== "object" ||
    Array.isArray(options) ||
    (Object.getPrototypeOf(options) !== null &&
      Object.getPrototypeOf(options) !== Object.prototype) ||
    Object.getOwnPropertySymbols(options).length ||
    Object.values(Object.getOwnPropertyDescriptors(options)).some(
      (member) => !("value" in member) || !member.enumerable,
    )
  ) {
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  }
  const { signal, consistencyToken, ...query } = options;
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  if (signal?.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
  try {
    const wire: Options = captureIndexOptions(query);
    if (consistencyToken === undefined) return { wire, signal };
    canonicalIndexJson(consistencyToken);
    const value = consistencyToken;
    const token = {
      version: value.version,
      coordinates: [],
      createdAtUtcIso: "",
      ...(value.indexBarrier !== undefined && {
        indexBarrier: value.indexBarrier,
      }),
    };
    return { wire: { ...wire, consistencyToken: token }, signal };
  } catch {
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  }
}

function validHandlers(handlers: IndexSubscriptionHandlers | null | undefined) {
  return (
    typeof handlers?.invalidate === "function" &&
    typeof handlers.error === "function"
  );
}

type Watch = {
  changed(error?: IndexQueryError): void;
  disconnect(): void;
};

function register(
  router: MessageRouter,
  watchers: Map<string, Watch>,
  handlers: IndexSubscriptionHandlers,
  signal?: AbortSignal,
) {
  const id = "index-" + router.nextId();
  let active = false;
  let closed = false;
  let pending = false;
  let failure: IndexQueryError | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function release() {
    if (!watchers.delete(id)) return;
    try {
      router.post({ k: "unsub", id });
    } catch {
      // A lost port must not prevent other registrations from draining.
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", close);
    release();
  }
  function deliver() {
    if (closed) return;
    close();
    if (failure) handlers.error(failure.toJSON());
    else handlers.invalidate();
  }
  function changed(error?: IndexQueryError) {
    failure ??= error;
    if (pending) return;
    pending = true;
    if (active) queueMicrotask(deliver);
  }
  watchers.set(id, {
    changed,
    disconnect() {
      release();
      changed(new IndexQueryError("INDEX_UNAVAILABLE"));
    },
  });
  signal?.addEventListener("abort", close, { once: true });
  return {
    id,
    close,
    activate() {
      if (closed) throw new IndexQueryError("INDEX_TIMEOUT");
      if (failure) throw failure;
      active = true;
      // A synchronous transport can signal before the caller owns the baseline.
      if (pending) timer = setTimeout(deliver, 0);
    },
  };
}

export function remoteIndexClient(
  router: MessageRouter,
  call: Call,
): IModelIndexClient {
  const watchers = new Map<string, Watch>();
  router.onDisconnect(() => {
    for (const watcher of [...watchers.values()]) watcher.disconnect();
  });
  router.on("index-event", (event) => {
    watchers
      .get(event.id)
      ?.changed(event.error ? indexFailure(event.error) : undefined);
  });
  async function page<H extends IndexHandle>(
    handle: H,
    ref: Reference,
    wire: Options,
    signal?: AbortSignal,
    watch?: string,
  ): Promise<IndexPage<IndexHitOf<H>>> {
    const value = await withDeadline(
      { options: { timeoutMs: wire.timeoutMs }, signal },
      async (deadline) => {
        const result = await call(watch ? "index.subscribe" : "index.query", [
          ref,
          wire,
          deadline,
          watch,
        ]);
        const { consistencyToken: _, ...options } = wire;
        return decodeIndexPage(handle, { options }, result);
      },
    );
    const cursor = value.nextCursor;
    return cursor
      ? { ...value, next: () => page(handle, ref, { ...wire, cursor }, signal) }
      : value;
  }
  return {
    async queryIndex<H extends IndexHandle>(
      handle: H,
      ...args: IndexQueryArgs<NoInfer<H>>
    ) {
      const { wire, signal } = request(args[0]);
      return page(handle, reference(handle), wire, signal);
    },
    async inspectIndexes() {
      return withDeadline(undefined, async (deadline) =>
        decodeIndexCatalog(await call("index.inspect", [deadline])),
      );
    },
    async explainIndex<H extends IndexHandle>(
      handle: H,
      options: IndexQueryOptions<NoInfer<H>>,
      probe?: IndexProbe,
    ) {
      const { wire, signal } = request(options);
      return withDeadline(
        { options: { timeoutMs: wire.timeoutMs }, signal },
        async (deadline) =>
          decodeIndexExplanation(
            await call("index.explain", [
              reference(handle),
              wire,
              deadline,
              probe,
            ]),
            probe !== undefined,
          ),
      );
    },
    async subscribeIndex<H extends IndexHandle>(
      handle: H,
      options: IndexQueryOptions<NoInfer<H>>,
      handlers: IndexSubscriptionHandlers,
    ): Promise<IndexSubscription<IndexHitOf<H>>> {
      if (!router.connected) throw new IndexQueryError("INDEX_UNAVAILABLE");
      if (!validHandlers(handlers))
        throw new IndexQueryError("INDEX_INVALID_QUERY");
      const { wire, signal } = request(options);
      const watcher = register(router, watchers, handlers, signal);
      try {
        const initial = await page(
          handle,
          reference(handle),
          wire,
          signal,
          watcher.id,
        );
        watcher.activate();
        return { page: initial, unsubscribe: watcher.close };
      } catch (error) {
        watcher.close();
        throw error;
      }
    },
  };
}

function publicPage({ next: _, ...page }: IndexPage) {
  return { ...page, nextCursor: page.nextCursor ?? null };
}

export async function serveIndex(
  read: unknown,
  transport: IRpcTransport,
  subscriptions: SubscriptionStore,
  method: string,
  args: readonly unknown[],
) {
  if (!supportsModelIndexes(read))
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  if (method === "index.inspect") return read.inspectIndexes();
  const [handle, query, signal, last] = args as readonly [
    IndexHandle,
    Options,
    AbortSignal | undefined,
    unknown,
  ];
  const options = signal ? { ...query, signal } : query;
  if (method === "index.query")
    return publicPage(await read.queryIndex(handle, options));
  if (method === "index.explain")
    return read.explainIndex(handle, options, last as IndexProbe | undefined);
  if (
    method !== "index.subscribe" ||
    typeof last !== "string" ||
    !last.startsWith("index-") ||
    subscriptions.get(last)
  ) {
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  }
  const id = last;
  let closed = false;
  let release: (() => void) | undefined;
  subscriptions.set(id, () => {
    closed = true;
    release?.();
  });
  try {
    const subscription = await read.subscribeIndex(handle, options, {
      invalidate() {
        if (closed) return;
        subscriptions.end(id);
        transport.post({ k: "index-event", id });
      },
      error(error) {
        if (closed) return;
        subscriptions.end(id);
        transport.post({
          k: "index-event",
          id,
          error: indexFailure(error).toJSON(),
        });
      },
    });
    release = () => subscription.unsubscribe();
    if (!subscriptions.get(id)) release();
    return publicPage(subscription.page);
  } catch (error) {
    subscriptions.end(id);
    throw error;
  }
}
