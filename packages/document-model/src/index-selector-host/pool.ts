import { ModelIndexError } from "@powerhousedao/shared/definition";
import { isSelectorReply, type SelectorRequest } from "./protocol.js";
import { createSelectorWorker, type SelectorWorker } from "./transport.js";

interface Task {
  readonly request: SelectorRequest;
  readonly signal?: AbortSignal;
  readonly abort: () => void;
  readonly timeout: number;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
}

interface Slot {
  worker: SelectorWorker;
  active?: Task;
  timer?: ReturnType<typeof setTimeout>;
  ready: boolean;
  closing?: Promise<void>;
}

export class SelectorWorkerUnavailable extends ModelIndexError {
  constructor() {
    super("CAPABILITY", "The isolated selector runtime is unavailable.");
  }
}

function invalidReply() {
  return new ModelIndexError("CAPABILITY", "Invalid selector worker reply.");
}

export class SelectorPool {
  private readonly slots = new Set<Slot>();
  private readonly pending = new Set<Task>();
  private closed = false;

  get available(): boolean {
    return !this.closed;
  }

  constructor(
    private readonly concurrency: number,
    private readonly timeout: number,
    private readonly spawn = createSelectorWorker,
  ) {
    if (
      !Number.isSafeInteger(concurrency) ||
      concurrency < 1 ||
      concurrency > 8 ||
      !Number.isSafeInteger(timeout) ||
      timeout < 1 ||
      timeout > 60_000
    ) {
      throw new ModelIndexError(
        "LIMIT",
        "Invalid selector worker count or time budget.",
      );
    }
  }

  async run(
    request: SelectorRequest,
    signal?: AbortSignal,
    timeout = this.timeout,
  ): Promise<unknown> {
    if (this.closed) throw new SelectorWorkerUnavailable();
    signal?.throwIfAborted();
    if (this.pending.size >= 128) {
      throw new SelectorWorkerUnavailable();
    }
    return new Promise<unknown>((resolve, reject) => {
      const task: Task = {
        request,
        timeout,
        signal,
        resolve,
        reject,
        abort: () => {
          if (this.pending.delete(task)) {
            task.reject(signal?.reason);
          } else {
            for (const slot of this.slots) {
              if (slot.active === task) this.retire(slot, signal?.reason);
            }
          }
        },
      };
      signal?.addEventListener("abort", task.abort, { once: true });
      this.pending.add(task);
      this.dispatch();
    });
  }

  private dispatch() {
    if (this.closed) return;
    for (const task of this.pending) {
      let slot = Array.from(this.slots).find(
        (worker) => !worker.active && !worker.closing,
      );
      if (!slot && this.slots.size >= this.concurrency) return;
      this.pending.delete(task);
      if (!slot) {
        try {
          slot = this.open();
        } catch {
          task.signal?.removeEventListener("abort", task.abort);
          task.reject(new SelectorWorkerUnavailable());
          continue;
        }
      }
      slot.active = task;
      if (slot.ready) this.send(slot, task);
    }
  }

  private open() {
    const launch: { slot?: Slot } = {};
    const worker = this.spawn(
      (reply) =>
        queueMicrotask(() => {
          if (launch.slot) this.receive(launch.slot, reply);
        }),
      () =>
        queueMicrotask(() => {
          if (launch.slot)
            this.retire(launch.slot, new SelectorWorkerUnavailable());
        }),
    );
    const opened: Slot = { worker, ready: false };
    launch.slot = opened;
    this.slots.add(opened);
    opened.timer = setTimeout(
      () => this.retire(opened, new SelectorWorkerUnavailable()),
      10_000,
    );
    return opened;
  }

  private send(slot: Slot, task: Task) {
    slot.timer = setTimeout(() => {
      this.retire(
        slot,
        slot.worker.reconnecting?.()
          ? new SelectorWorkerUnavailable()
          : new ModelIndexError(
              "LIMIT",
              "The selector exceeded its execution deadline.",
            ),
      );
    }, task.timeout);
    try {
      slot.worker.send(task.request);
    } catch {
      this.retire(slot, new SelectorWorkerUnavailable());
    }
  }

  private receive(slot: Slot, reply: unknown) {
    if (slot.closing) return;
    const task = slot.active;
    if (!task || !isSelectorReply(reply)) {
      this.retire(slot, invalidReply());
      return;
    }
    clearTimeout(slot.timer);
    if ("ready" in reply && !slot.ready) {
      slot.ready = true;
      this.send(slot, task);
      return;
    }
    if (!slot.ready || !("ok" in reply)) {
      this.retire(slot, invalidReply());
      return;
    }
    slot.active = undefined;
    task.signal?.removeEventListener("abort", task.abort);
    if (reply.ok) task.resolve(reply.value);
    else
      task.reject(
        new ModelIndexError(
          reply.issue,
          "The isolated selector rejected its input or result.",
        ),
      );
    this.dispatch();
  }

  private retire(slot: Slot, error: unknown): void {
    if (slot.closing) return;
    clearTimeout(slot.timer);
    const task = slot.active;
    if (task) {
      slot.active = undefined;
      task.signal?.removeEventListener("abort", task.abort);
      task.reject(error);
    }
    slot.closing = Promise.resolve()
      .then(() => slot.worker.close())
      .catch(() => {
        this.stop();
      })
      .finally(() => {
        this.slots.delete(slot);
        this.dispatch();
      });
  }

  private stop(): void {
    this.closed = true;
    for (const task of this.pending) {
      task.signal?.removeEventListener("abort", task.abort);
      task.reject(new SelectorWorkerUnavailable());
    }
    this.pending.clear();
    for (const slot of this.slots)
      this.retire(slot, new SelectorWorkerUnavailable());
  }

  async close(): Promise<void> {
    this.stop();
    await Promise.all(
      Array.from(this.slots, (slot) => slot.closing ?? Promise.resolve()),
    );
  }
}
