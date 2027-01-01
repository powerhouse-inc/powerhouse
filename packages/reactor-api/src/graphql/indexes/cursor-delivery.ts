import { IndexQueryError } from "document-model";

import { retryIndexRead } from "./read-control.js";

type Finalize = ((delivered: boolean) => void) & {
  status?(): "ready" | "settled" | "restart" | "stale";
};

type Pending = {
  readonly cursor?: string;
  readonly list?: "result" | "error";
  readonly recheck?: () => Promise<unknown>;
};

function removeReturnedCursors(data: unknown, expected: Set<string>) {
  const values = [data];
  const seen = new WeakSet<object>();
  while (expected.size && values.length) {
    const value = values.pop();
    if (typeof value === "string") expected.delete(value);
    else if (value && typeof value === "object" && !seen.has(value)) {
      seen.add(value);
      for (const item of Object.values(value)) values.push(item);
    }
  }
}

/**
 * Only the outer response may commit a continuation. A nested resolver can
 * succeed even when field selection or null propagation omits its cursor.
 */
export class CursorDelivery {
  private readonly pending = new Map<Finalize, Pending>();
  private readonly children = new Set<CursorDelivery>();
  private settled = false;

  constructor(
    private readonly signal: AbortSignal,
    private readonly parent?: CursorDelivery,
  ) {
    if (parent?.settled) this.settled = true;
    else parent?.children.add(this);
  }

  track(cursor?: string, finish?: Finalize, recheck?: Pending["recheck"]) {
    if (finish) this.add(finish, { cursor, recheck });
  }

  // A list's private snapshot also proves an error, such as exceeding
  // the maximum number of rows. Keep it for the outer release check.
  holdList(finish: Finalize) {
    this.add(finish, { list: "result" });
  }

  private add(finish: Finalize, pending: Pending) {
    if (this.settled || this.signal.aborted) return finish(false);
    if (!this.pending.size)
      this.signal.addEventListener("abort", this.discard, { once: true });
    this.pending.set(finish, pending);
  }

  /** A stale sibling can interrupt the release pass before the others run.
   * Rechecking invalidates only affected pins, leaving valid predecessors usable.
   */
  async recheckSnapshots() {
    for (const [finish, { recheck }] of this.pending) {
      if (this.signal.aborted) break;
      if (!recheck || finish.status?.() !== "ready") continue;
      // Discard the page. Only its own reader can retire a stale snapshot.
      await recheck().catch(() => undefined);
    }
  }

  finish(data?: unknown) {
    // Non-null propagation can end the response before a sibling finishes.
    if (this.settled) return;
    this.settled = true;
    this.parent?.children.delete(this);
    for (const child of this.children) child.finish();
    if (!this.pending.size) return;
    this.signal.removeEventListener("abort", this.discard);
    const omitted = new Set<string>();
    for (const { cursor } of this.pending.values())
      if (cursor) omitted.add(cursor);
    const success = data != null && !this.signal.aborted;
    const checkedNull = data === null && !this.signal.aborted;
    if (success || checkedNull) {
      try {
        if (success) removeReturnedCursors(data, omitted);
        if (!this.parent) {
          // A sibling can outlive an earlier reservation. Check all selected
          // positions before rotating even one of the previous cursors.
          let restart = false;
          for (const [finalize, { cursor, list }] of this.pending) {
            if ((!list && checkedNull) || (cursor && omitted.has(cursor)))
              continue;
            const status = finalize.status?.();
            if (status === "stale" || status === "settled")
              throw new IndexQueryError("INDEX_CURSOR_STALE");
            if (status === "restart") restart = true;
          }
          if (restart) retryIndexRead();
        }
      } catch (error) {
        this.finalize(false, omitted);
        throw error;
      }
    }
    this.finalize(success, omitted, checkedNull);
  }

  private finalize(
    success: boolean,
    omitted: ReadonlySet<string>,
    checkedNull = false,
  ) {
    let failed = false;
    for (const [finalize, pending] of this.pending) {
      const { cursor, list } = pending;
      const deliver =
        success && !this.signal.aborted && (!cursor || !omitted.has(cursor));
      try {
        if (this.parent && list && checkedNull)
          this.parent.add(finalize, { list: "error" });
        else if (this.parent && deliver) this.parent.add(finalize, pending);
        else finalize(deliver && list !== "error");
      } catch {
        failed = true;
      }
    }
    this.pending.clear();
    if (failed && success) throw new IndexQueryError("INDEX_UNAVAILABLE");
  }

  private readonly discard = () => this.finish();
}
