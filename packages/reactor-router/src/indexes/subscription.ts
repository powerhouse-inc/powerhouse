import type {
  IndexPage,
  IndexSubscription,
  IndexSubscriptionHandlers,
} from "@powerhousedao/reactor";
import {
  indexDigest,
  indexFailure,
  IndexQueryError,
  type IndexHit,
} from "document-model";
import { unrefTimer } from "./request.js";
import type { Cut, RouteCall } from "./cut.js";
import type { RoutingIndexOptions } from "./types.js";

function digest(page: IndexPage): string {
  return indexDigest([
    page.coverage,
    page.partial,
    page.results,
    Boolean(page.nextCursor),
    page.ranking ?? null,
  ]);
}

export async function subscribe(
  options: RoutingIndexOptions,
  call: RouteCall,
  handlers: IndexSubscriptionHandlers | null,
  page: (
    call: RouteCall,
    observe?: (cut: Cut) => void,
    retain?: boolean,
  ) => Promise<IndexPage>,
): Promise<IndexSubscription<IndexHit>> {
  if (
    !handlers ||
    typeof handlers.invalidate !== "function" ||
    typeof handlers.error !== "function"
  ) {
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  }
  const callbacks = handlers;
  const controller = new AbortController();
  const external = call.read?.signal;
  const signal = external
    ? AbortSignal.any([controller.signal, external])
    : controller.signal;
  const live = { ...call, read: call.read && { ...call.read, signal } };
  const disposers: (() => void)[] = [];
  const state = { closed: false, pending: false, lost: false };
  let running = false;
  let baseline: string | undefined;
  let delivery: ReturnType<typeof setTimeout> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;

  function unsubscribe() {
    if (state.closed) return;
    state.closed = true;
    baseline = undefined;
    clearTimeout(delivery);
    clearTimeout(expiry);
    controller.abort();
    external?.removeEventListener("abort", unsubscribe);
    for (const dispose of disposers.splice(0)) dispose();
  }

  function notify() {
    if (state.closed) return;
    state.pending = true;
    if (baseline && !running && !delivery)
      delivery = setTimeout(() => void check(), 0);
  }

  function expire(at: number) {
    const remaining = at - Date.now();
    if (remaining <= 0) return notify();
    expiry = setTimeout(() => expire(at), Math.min(remaining, 2_147_483_647));
    unrefTimer(expiry);
  }

  function observe(cut: Cut) {
    if (state.closed || disposers.length) return;
    if (!options.watch) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    disposers.push(
      options.watch((change) => {
        state.lost ||=
          change?.kind === "unavailable" || change?.kind === "reset";
        notify();
      }),
    );
    if (options.placement.watch)
      disposers.push(options.placement.watch(notify));
    for (const { partition } of cut.partitions)
      disposers.push(partition.watch(notify));
    expire(cut.request.expiresAt);
  }

  function stopped() {
    if (state.lost) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return state.closed;
  }
  function schedulePending() {
    if (state.pending) notify();
  }
  async function changed() {
    try {
      const current = await page(live, undefined, false);
      return digest(current) !== baseline;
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
    }
  }

  async function check() {
    delivery = undefined;
    if (controller.signal.aborted) return;
    running = true;
    state.pending = false;
    try {
      if (stopped() || !(await changed()) || stopped()) return;
      if (!(await changed()) || stopped()) return;
      unsubscribe();
      callbacks.invalidate();
    } catch (error) {
      if (state.closed) return;
      unsubscribe();
      callbacks.error(indexFailure(error));
    } finally {
      running = false;
      schedulePending();
    }
  }

  try {
    external?.addEventListener("abort", unsubscribe, { once: true });
    const initial = await page(call, observe);
    if (state.lost) throw new IndexQueryError("INDEX_UNAVAILABLE");
    if (state.closed) throw new IndexQueryError("INDEX_TIMEOUT");
    baseline = digest(initial);
    schedulePending();
    return { page: initial, unsubscribe };
  } catch (error) {
    unsubscribe();
    throw error;
  }
}
