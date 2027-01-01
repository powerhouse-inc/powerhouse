import { isRecord } from "./records.js";
import { modelIndexStore } from "./read-model.js";
import { remaining } from "./deadline.js";
import { authorityRevision } from "./authority.js";
import { combineIndexBarriers } from "./barrier.js";
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import type { ConsistencyToken } from "../shared/types.js";
import {
  canonicalIndexJson,
  indexDigest,
  indexFailure,
  IndexQueryError,
  effectiveIndexLimits,
  type IndexLimits,
  type IndexHandle,
  type IndexHit,
  type IndexHitOf,
  type IndexId,
} from "document-model";
import type { ReactorClientParts } from "../client/internal/parts.js";
import type { IReactorReadClient } from "../client/types.js";
import {
  admitted,
  IndexVisibility,
  IndexReaderIdentity,
  subjectFor,
  type ReaderContext,
} from "./access.js";
import {
  assertRetained,
  cursorBinding,
  cursorFinalizer,
  releasePosition,
  withdrawReader,
  resume,
  savePosition,
  withdrawCursor,
  withdrawSnapshot,
} from "./cursors.js";
import { captureIndexProbe } from "./probe.js";
import { catalogEntry, explain } from "./diagnostics.js";
import { checkRelease, executeIndex, type IndexResult } from "./execution.js";
import {
  captureRead,
  normalized,
  prepare,
  settle,
  withReadDeadline,
  type CapturedRead,
} from "./request.js";
import type {
  IModelIndexClient,
  IndexCatalog,
  IndexPage,
  IndexProbe,
  IndexQueryArgs,
  IndexQueryOptions,
  IndexReadAccess,
  IndexSubscription,
  IndexSubscriptionHandlers,
} from "./types.js";

const origins = new WeakMap<IReactorReadClient, ReaderContext>();
const readers = new WeakMap<IModelIndexClient, ReaderContext>();

export function indexReaderOrigin(read: IReactorReadClient): ReaderContext {
  const context = origins.get(read);
  if (!context) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  return context;
}

export function trustedIndexContext(client: IModelIndexClient): ReaderContext {
  const context = readers.get(client);
  if (!context?.access) throw new IndexQueryError("INDEX_DENIED");
  return context;
}

function catalogRevision(context: ReaderContext, reader: IndexReaderIdentity) {
  const revision = authorityRevision(context, reader.subject);
  const version = context.store.catalogVersion;
  return () => {
    if (!reader.matches(context)) throw new IndexQueryError("INDEX_DENIED");
    return (
      revision === authorityRevision(context, reader.subject) &&
      version === context.store.catalogVersion
    );
  };
}

/** Keep this check with a delegated catalog until the router releases the combined answer. */
export function captureIndexCatalogRevision(client: IModelIndexClient) {
  const context = trustedIndexContext(client);
  return catalogRevision(context, new IndexReaderIdentity(context));
}

export async function combineReadIndexBarriers(
  read: IReactorReadClient,
  tokens: readonly ConsistencyToken[],
  subject: AuthSubject,
) {
  const context = indexReaderOrigin(read);
  return combineIndexBarriers(context.store.database, tokens, subject);
}

export function getInstalledIndexes(
  read: IReactorReadClient,
): readonly IndexHandle[] {
  return (
    origins
      .get(read)
      ?.store.installed()
      .map((plan) => plan.handle) ?? []
  );
}

export function bindModelIndexes(
  read: IReactorReadClient,
  access: IndexReadAccess,
): IModelIndexClient {
  const context = indexReaderOrigin(read);
  if (
    !isRecord(access) ||
    !isRecord(access.subject) ||
    typeof access.binding !== "string" ||
    !access.binding
  )
    throw new IndexQueryError("INDEX_DENIED");
  return clientFor({ ...context, access });
}

export async function resolveIndexReference(
  client: IModelIndexClient,
  id: IndexId,
  planDigest: string,
): Promise<IndexHandle> {
  const context = readers.get(client);
  if (!context) throw new IndexQueryError("INDEX_DENIED");
  const plan = context.store.resolve(id);
  if (!(await admitted(context, subjectFor(context), plan)))
    throw new IndexQueryError("INDEX_DENIED");
  return Object.freeze({ ...plan.handle, planDigest });
}

export function attachIndexClient(
  read: IReactorReadClient,
  parts: ReactorClientParts,
) {
  const store = modelIndexStore(parts.documentView);
  if (!store) return;
  const context = { parts, store };
  const client = Object.assign(read, clientFor(context));
  origins.set(read, context);
  readers.set(client, context);
  return client;
}

function reference(context: ReaderContext, handle: IndexHandle): IndexHandle {
  if (!isRecord(handle)) throw new IndexQueryError("INDEX_DENIED");
  const ref = { ...handle };
  // Resolve a shorthand once, before the first await. Identical plans can have different owners.
  if (ref.source === "package" && ref.packageName === undefined)
    return {
      ...ref,
      packageName: context.store.identify(ref).handle.packageName,
    };
  return ref;
}

type PageDelivery = {
  finish?: ReturnType<typeof cursorFinalizer>;
  proposedSnapshot?: string;
  listBound?: number;
};

interface PageRequest {
  context: ReaderContext;
  handle: IndexHandle;
  read?: CapturedRead;
  retain: boolean;
  deferred: boolean;
  delivery: PageDelivery;
}

interface PageCut {
  visibility: IndexVisibility;
  result: IndexResult;
  generation: string;
  reader: string;
  binding: string;
  proofs: readonly ConsistencyToken[];
  cursor?: ReturnType<typeof resume>;
  holdFirst: boolean;
}

async function openPosition(
  visibility: IndexVisibility,
  read: CapturedRead | undefined,
  binding: string,
  generation: string,
  proposedSnapshot?: string,
) {
  const { context, subject, plan, query, signal } = visibility;
  const { store } = context;
  const cursor = proposedSnapshot
    ? resume(store, proposedSnapshot, binding, generation, "proposed")
    : query.cursor
      ? resume(store, query.cursor, binding, generation)
      : undefined;
  const proofs = [...(cursor?.proofs ?? [])];
  if (
    read?.token &&
    !proofs.some((token) => token.indexBarrier === read.token?.indexBarrier)
  )
    proofs.push(read.token);
  const { required, excluded } = await settle(
    visibility,
    proofs,
    cursor?.snapshot?.cut,
  );
  if (proofs.length) {
    visibility = new IndexVisibility(context, subject, plan, query, signal);
    await visibility.requireAdmission();
    await visibility.authorizeContainers();
  }
  return { visibility, cursor, proofs, required, excluded };
}

async function verifySnapshot(
  visibility: IndexVisibility,
  snapshot: IndexResult,
  excluded: IndexResult["witnesses"],
) {
  if (!(await checkRelease(visibility, snapshot, excluded))) {
    withdrawSnapshot(visibility.context.store, snapshot);
    throw new IndexQueryError("INDEX_CURSOR_STALE");
  }
}

async function readAuthorizedPage(request: PageRequest, signal: AbortSignal) {
  const { context, handle, read } = request;
  let owner: string | undefined;
  for (;;) {
    signal.throwIfAborted();
    let visibility = await prepare(context, handle, read, signal);
    const { subject, plan, query } = visibility;
    const { store } = context;
    const { generation } = await store.serving(plan, signal);
    const reader = new IndexReaderIdentity(context, subject).key(plan);
    const binding = cursorBinding(reader, query);
    if (owner !== undefined && owner !== binding)
      throw new IndexQueryError("INDEX_DENIED");
    owner = binding;
    const position = await openPosition(
      visibility,
      read,
      binding,
      generation,
      request.delivery.proposedSnapshot,
    );
    visibility = position.visibility;
    const { cursor, proofs, required } = position;
    const revision = store.retention.revision;
    // A held response must join peer withdrawal even if there is no continuation.
    const holdFirst =
      request.retain && request.deferred && !cursor && query.snapshot;
    const result =
      cursor?.snapshot ??
      (await executeIndex(
        visibility,
        generation,
        cursor?.last,
        required,
        holdFirst,
      ));
    if (!result) continue;
    if (cursor?.snapshot)
      await verifySnapshot(visibility, cursor.snapshot, position.excluded);
    signal.throwIfAborted();
    if (reader !== new IndexReaderIdentity(context).key(plan))
      throw new IndexQueryError("INDEX_DENIED");
    if (cursor?.snapshot) assertRetained(cursor.snapshot);
    if (cursor && result.scoring !== cursor.scoring)
      throw new IndexQueryError("INDEX_CURSOR_STALE");
    store.retention.requireOpen();
    if (revision !== store.retention.revision) continue;
    return pageAtCut(
      request,
      {
        visibility,
        result,
        generation,
        reader,
        binding,
        proofs,
        cursor,
        holdFirst,
      },
      signal,
    );
  }
}

function withdrawDeniedCursor(
  context: ReaderContext,
  handle: IndexHandle,
  read: CapturedRead,
  reader: IndexReaderIdentity,
) {
  try {
    const plan = context.store.identify(handle);
    const query = normalized(plan, read);
    if (query.cursor && plan.handle.planDigest === handle.planDigest) {
      const binding = cursorBinding(reader.key(plan), query);
      withdrawCursor(context.store, query.cursor, binding);
    }
  } catch {
    return;
  }
}

// A held result has already checked every input. Copy the visible prefix in
// bounded windows without repeating that full check for every internal page.
function listResults(
  hits: readonly IndexHit[],
  bound: number,
  pageSize: number,
  signal: AbortSignal,
) {
  const results: IndexHit[] = [];
  const end = Math.min(bound, hits.length);
  for (let start = 0; start < end; start += pageSize) {
    remaining(signal);
    const window = hits.slice(start, Math.min(start + pageSize, end));
    results.push(...structuredClone(window));
  }
  return results;
}

function pageAtCut(
  request: PageRequest,
  cut: PageCut,
  signal: AbortSignal,
): IndexPage {
  const { context, handle, read, retain, delivery } = request;
  const { store } = context;
  const {
    visibility,
    result,
    generation,
    reader,
    binding,
    proofs,
    cursor,
    holdFirst,
  } = cut;
  const { query, plan } = visibility;
  const { listBound } = delivery;
  const offset =
    listBound === undefined && cursor?.snapshot ? cursor.offset : 0;
  const hits =
    listBound === undefined
      ? result.hits.slice(offset, offset + query.limit)
      : listResults(result.hits, listBound, query.limit, signal);
  const hasMore = offset + hits.length < result.hits.length;
  const page: IndexPage = {
    coverage: query.consistency,
    partial: result.partial,
    results: listBound === undefined ? structuredClone(hits) : hits,
    ...(result.ranking && { ranking: structuredClone(result.ranking) }),
  };
  const checked = () => (hasMore ? { ...page, nextCursor: "more" } : page);
  if (!retain) return checked();
  const previous = query.cursor;
  const continuation = hasMore && listBound === undefined;
  if (!continuation && !holdFirst) {
    if (previous) delivery.finish = cursorFinalizer(store, undefined, previous);
    return page;
  }
  const documents = new Set(visibility.driveIds());
  if (plan.handle.source === "package" && !query.snapshot) {
    for (const id of result.historyDocuments ?? []) documents.add(id);
    for (const row of result.witnesses)
      if (row.allowed) documents.add(row.documentId);
  }
  remaining(signal);
  const nextCursor = savePosition(
    store,
    reader,
    plan.limits,
    {
      ...(documents.size > 0 && { documents }),
      ...(!query.snapshot &&
        result.inheritance && { inherited: result.inheritance.documents }),
      generation,
      binding,
      planBinding: plan.binding,
      scoring: result.scoring,
      proofs,
      ...(continuation
        ? {
            last: hits[hits.length - 1],
            offset: offset + hits.length,
            ...(query.snapshot && { snapshot: result }),
          }
        : { snapshot: result, offset: 0 as const }),
    },
    previous,
  );
  delivery.finish = cursorFinalizer(store, nextCursor, previous);
  if (holdFirst) delivery.proposedSnapshot = nextCursor;
  if (!continuation) return checked();
  const next = () =>
    readPage(context, handle, {
      ...read,
      options: { ...read?.options, cursor: nextCursor },
    });
  return { ...page, nextCursor, next };
}

function withReader<T>(
  context: ReaderContext,
  handle: IndexHandle,
  read: CapturedRead | undefined,
  run: (signal: AbortSignal, reader: IndexReaderIdentity) => Promise<T>,
) {
  return withReadDeadline(context, read, async (signal) => {
    const reader = new IndexReaderIdentity(context);
    try {
      const result = await run(signal, reader);
      if (!reader.matches(context)) throw new IndexQueryError("INDEX_DENIED");
      return result;
    } catch (error) {
      if (
        error instanceof IndexQueryError &&
        error.code === "INDEX_DENIED" &&
        read?.options.cursor
      )
        withdrawDeniedCursor(context, handle, read, reader);
      throw error;
    }
  });
}

async function readPage(
  context: ReaderContext,
  handle: IndexHandle,
  read: CapturedRead | undefined,
  retain = true,
  handoff?: PageDelivery,
): Promise<IndexPage> {
  const delivery: PageDelivery = handoff ?? {};
  try {
    const request = {
      context,
      handle,
      read,
      retain,
      deferred: !!handoff,
      delivery,
    };
    const response = await withReader(context, handle, read, (signal) =>
      readAuthorizedPage(request, signal),
    );
    if (!handoff) delivery.finish?.(true);
    return response;
  } catch (error) {
    delivery.finish?.(false);
    throw error;
  }
}

function baseline(page: IndexPage) {
  return indexDigest([
    page.coverage,
    page.partial,
    page.results,
    !!page.nextCursor,
    page.ranking ?? null,
  ]);
}

async function subscribe(
  context: ReaderContext,
  handle: IndexHandle,
  read: CapturedRead | undefined,
  handlers: IndexSubscriptionHandlers,
  retain = true,
  delivery?: PageDelivery,
): Promise<IndexSubscription<IndexHit>> {
  if (
    read?.options.cursor !== undefined ||
    read?.options.snapshot === true ||
    !isRecord(handlers) ||
    typeof handlers.invalidate !== "function" ||
    typeof handlers.error !== "function"
  )
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  const reader = new IndexReaderIdentity(context);
  const handoff = delivery ?? {};
  function assertReader() {
    if (!reader.matches(context, context.store.identify(handle)))
      throw new IndexQueryError("INDEX_DENIED");
  }
  let ready = false,
    running = false,
    pending = false;
  let initial = "";
  const controller = new AbortController();
  const signal = read?.signal
    ? AbortSignal.any([controller.signal, read.signal])
    : controller.signal;
  const ongoing = { ...read, options: read?.options ?? {}, signal };
  const unwatch = context.store.watch(notify);
  function unsubscribe() {
    if (controller.signal.aborted) return;
    controller.abort();
    initial = "";
    unwatch();
    read?.signal?.removeEventListener("abort", unsubscribe);
  }
  function hasPendingCheck() {
    return pending && !controller.signal.aborted;
  }
  function notify() {
    pending = true;
    if (ready && !running && !controller.signal.aborted)
      void check().catch(unsubscribe);
  }
  async function changed() {
    assertReader();
    try {
      const latest = await readPage(context, handle, ongoing, false);
      return baseline(latest) !== initial;
    } catch (error) {
      const failure = indexFailure(error);
      if (
        [
          "INDEX_INCOMPLETE",
          "INDEX_EVALUATION_FAILED",
          "INDEX_OVERFLOW",
          "INDEX_LIMIT",
        ].includes(failure.code)
      )
        return true;
      throw failure;
    } finally {
      if (!signal.aborted) assertReader();
    }
  }
  async function confirmedChange() {
    if (!(await changed()) || signal.aborted) return false;
    return changed();
  }
  async function check() {
    running = true;
    try {
      while (hasPendingCheck()) {
        pending = false;
        if (!(await confirmedChange()) || signal.aborted) continue;
        assertReader();
        unsubscribe();
        await Promise.resolve(handlers.invalidate());
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        unsubscribe();
        await Promise.resolve(handlers.error(indexFailure(error)));
      }
    } finally {
      running = false;
    }
  }
  read?.signal?.addEventListener("abort", unsubscribe, { once: true });
  try {
    const page = await readPage(context, handle, read, retain, handoff);
    if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
    assertReader();
    initial = baseline(page);
    if (!delivery) handoff.finish?.(true);
    ready = true;
    if (hasPendingCheck()) setTimeout(notify, 0);
    return { page, unsubscribe };
  } catch (error) {
    handoff.finish?.(false);
    unsubscribe();
    throw error;
  }
}

function clientFor(context: ReaderContext): IModelIndexClient {
  const client: IModelIndexClient = {
    async queryIndex<H extends IndexHandle>(
      handle: H,
      ...args: IndexQueryArgs<NoInfer<H>>
    ) {
      return readPage(
        context,
        reference(context, handle),
        captureRead(args[0]),
      ) as Promise<IndexPage<IndexHitOf<H>>>;
    },
    inspectIndexes(): Promise<IndexCatalog> {
      return withReadDeadline(context, undefined, async (signal) => {
        const reader = new IndexReaderIdentity(context);
        const { subject } = reader;
        for (;;) {
          signal.throwIfAborted();
          const currentRevision = catalogRevision(context, reader);
          const plans = context.store.installed();
          const entries = [];
          for (const plan of plans) {
            if (await admitted(context, subject, plan)) {
              const entry = await catalogEntry(
                plan,
                context.store.selectors.available,
                context.store.providers,
              );
              entries.push({ plan, entry });
            }
          }
          const visible = [];
          for (const { plan, entry } of entries)
            if (await admitted(context, subject, plan)) visible.push(entry);
          if (context.store.policy.local) await context.store.checkSession();
          const current = context.store.installed();
          if (
            currentRevision() &&
            current.length === plans.length &&
            current.every(
              (plan, i) =>
                plan.binding === plans[i].binding &&
                plan.blocked === plans[i].blocked,
            )
          ) {
            visible.sort((a, b) =>
              canonicalIndexJson(a.id) < canonicalIndexJson(b.id) ? -1 : 1,
            );
            return {
              kind: "powerhouse.index-catalog",
              formatVersion: 1,
              entries: visible,
            };
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      });
    },
    async explainIndex<H extends IndexHandle>(
      handle: H,
      options: IndexQueryOptions<NoInfer<H>>,
      probe?: IndexProbe,
    ) {
      const read = captureRead(options);
      const ref = reference(context, handle);
      const resolveProbe = captureIndexProbe(probe);
      return withReader(context, ref, read, async (signal, reader) => {
        const { subject } = reader;
        for (;;) {
          signal.throwIfAborted();
          const revision = authorityRevision(context, subject);
          const catalogVersion = context.store.catalogVersion;
          let visibility = await prepare(context, ref, read, signal);
          const { plan, query } = visibility;
          const target = resolveProbe(plan.handle);
          const store = context.store;
          const owner = cursorBinding(reader.key(plan), query);
          let position;
          if (query.cursor || read?.token) {
            const { generation } = await store.serving(plan, signal);
            position = await openPosition(visibility, read, owner, generation);
            visibility = position.visibility;
          }
          const snapshot = position?.cursor?.snapshot;
          const report = await explain(visibility, target, !!snapshot);
          // Probes recheck admission and containers when confirming the input revision.
          if (snapshot && position)
            await verifySnapshot(visibility, snapshot, position.excluded);
          else if (report && !target) await prepare(context, ref, read, signal);
          if (snapshot) assertRetained(snapshot);
          if (store.policy.local) {
            await store.checkSession();
            store.requireReady(plan);
          }
          if (query.cursor && position?.cursor)
            resume(store, query.cursor, owner, position.cursor.generation);
          if (!reader.matches(context, plan))
            throw new IndexQueryError("INDEX_DENIED");
          if (
            report &&
            revision === authorityRevision(context, subject) &&
            catalogVersion === context.store.catalogVersion
          )
            return report;
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      });
    },
    async subscribeIndex<H extends IndexHandle>(
      handle: H,
      options: IndexQueryOptions<NoInfer<H>>,
      handlers: IndexSubscriptionHandlers,
    ) {
      return subscribe(
        context,
        reference(context, handle),
        captureRead(options),
        handlers,
      ) as Promise<IndexSubscription<IndexHitOf<H>>>;
    },
  };
  readers.set(client, context);
  return Object.freeze(client);
}

/** @internal Compare an already proposed response without retaining another continuation. */
export async function queryIndexForCheck(
  client: IModelIndexClient,
  handle: IndexHandle,
  options: IndexQueryOptions<IndexHandle>,
): Promise<Omit<IndexPage, "nextCursor" | "next"> & { hasMore: boolean }> {
  const context = trustedIndexContext(client);
  const page = await readPage(
    context,
    reference(context, handle),
    captureRead(options),
    false,
  );
  return checkedPage(page);
}

export async function subscribeIndexForDelivery(
  client: IModelIndexClient,
  handle: IndexHandle,
  options: IndexQueryOptions<IndexHandle>,
  handlers: IndexSubscriptionHandlers,
) {
  const context = trustedIndexContext(client);
  const delivery: PageDelivery = {};
  const subscription = await subscribe(
    context,
    reference(context, handle),
    captureRead(options),
    handlers,
    true,
    delivery,
  );
  return {
    ...subscription,
    finish: delivery.finish,
    shutdownSignal: context.store.shutdownSignal,
  };
}

export async function subscribeIndexForCheck(
  client: IModelIndexClient,
  handle: IndexHandle,
  options: IndexQueryOptions<IndexHandle>,
  handlers: IndexSubscriptionHandlers,
) {
  const context = trustedIndexContext(client);
  const { page, unsubscribe } = await subscribe(
    context,
    reference(context, handle),
    captureRead(options),
    handlers,
    false,
  );
  return { page: checkedPage(page), unsubscribe };
}

function checkedPage(page: IndexPage) {
  return {
    results: page.results,
    coverage: page.coverage,
    partial: page.partial,
    hasMore: !!page.nextCursor,
    ...(page.ranking && { ranking: page.ranking }),
  };
}

/** @internal A list never exports a cursor. All of its windows share one held snapshot. */
export async function queryIndexForList(
  client: IModelIndexClient,
  handle: IndexHandle,
  options: IndexQueryOptions<IndexHandle>,
  bound: number,
) {
  const context = trustedIndexContext(client);
  const ref = reference(context, handle);
  const read = captureRead(options);
  if (
    !Number.isInteger(bound) ||
    bound < 1 ||
    bound > 2147483647 ||
    read?.options.snapshot !== true ||
    read.options.consistency !== "complete" ||
    read.options.failOnProjectionError !== true ||
    read.options.cursor !== undefined
  )
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  const delivery: PageDelivery = { listBound: bound };
  const page = checkedPage(await readPage(context, ref, read, true, delivery));
  const { proposedSnapshot, finish } = delivery;
  if (!proposedSnapshot || !finish) {
    finish?.(false);
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  }
  return {
    page,
    async check() {
      return checkedPage(
        await readPage(context, ref, read, false, {
          proposedSnapshot,
          listBound: bound,
        }),
      );
    },
    finish,
  };
}

/** @internal Keep a consumed cursor available for a transport's final authorization check. */
export async function queryIndexForDelivery(
  client: IModelIndexClient,
  handle: IndexHandle,
  options: IndexQueryOptions<IndexHandle>,
) {
  const context = trustedIndexContext(client);
  const delivery: PageDelivery = {};
  const ref = reference(context, handle);
  const read = captureRead(options);
  const page = await readPage(context, ref, read, true, delivery);
  // A new snapshot already owns a complete data cut. Check its first page
  // against fresh permissions without opening a second cut or cursor.
  const finish = delivery.finish;
  const check = async () => {
    // If an inner response omitted its cursor, the outer check needs a fresh read.
    const proposedSnapshot =
      finish?.status() !== "settled" ? delivery.proposedSnapshot : undefined;
    return checkedPage(
      await readPage(context, ref, read, false, { proposedSnapshot }),
    );
  };
  return { page, check, finish };
}

export function releaseIndexCursor(client: IModelIndexClient, cursor: string) {
  const context = trustedIndexContext(client);
  const { store } = context;
  releasePosition(store, cursor, (owner, binding) => {
    const plan = store.installed().find((p) => p.binding === binding);
    return !!plan && new IndexReaderIdentity(context).key(plan) === owner;
  });
}

/** @internal A publication that denies the entire plan also retires that reader's retained cuts. */
export function withdrawReaderIndexCursors(
  client: IModelIndexClient,
  handle: IndexHandle,
): void {
  const context = trustedIndexContext(client);
  const plan = context.store.identify(handle);
  if (plan.handle.planDigest === handle.planDigest)
    withdrawReader(context.store, new IndexReaderIdentity(context).key(plan));
}

/** @internal Intersect an admitted route's page budget with the installed plan, before normalizing arguments. */
export function getIndexReadLimits(
  client: IModelIndexClient,
  handle: IndexHandle,
): IndexLimits {
  const { store } = trustedIndexContext(client);
  const plan = store.identify(handle);
  return plan.limits ?? effectiveIndexLimits(plan.handle, store.policy.limits);
}
