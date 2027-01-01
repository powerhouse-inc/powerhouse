import { IndexQueryError } from "document-model";
import { destinationKey, unavailable, verifySnapshot } from "./contract.js";
import type {
  IndexProviderDestination,
  IndexProviderMutation,
  IndexProviderProof,
  IndexProviderSearch,
} from "./types.js";

export class ProviderChannel {
  readonly destination: string;
  constructor(
    readonly target: IndexProviderDestination,
    private readonly timeoutMs: number,
  ) {
    this.destination = destinationKey(target);
  }

  async inspect(resources: readonly string[], signal: AbortSignal) {
    return this.exchange(signal, (abort) =>
      this.target.adapter.inspect([...resources], abort),
    );
  }

  async activate(incarnation: string, replica: string, signal: AbortSignal) {
    const { adapter } = this.target;
    if (adapter.activate)
      await this.exchange(signal, (abort) =>
        adapter.activate!(incarnation, replica, abort),
      );
  }

  async apply(
    mutation: IndexProviderMutation,
    expected: IndexProviderProof,
    signal: AbortSignal,
  ) {
    const ack = await this.exchange(signal, (abort) =>
      this.target.adapter.apply(structuredClone(mutation), abort),
    );
    if (
      ack.incarnation !== mutation.incarnation ||
      ack.resource !== expected.resource ||
      ack.revision !== expected.revision ||
      ack.checksum !== expected.checksum ||
      ack.durable !== true ||
      (mutation.action === "delete" && ack.replayFenced !== true)
    )
      unavailable();
    const snapshot = await this.inspect([expected.resource], signal);
    verifySnapshot(snapshot, mutation.incarnation, [expected]);
    return snapshot;
  }

  async search(query: IndexProviderSearch, signal: AbortSignal) {
    return this.exchange(signal, (abort) =>
      this.target.adapter.search(structuredClone(query), abort),
    );
  }

  private async exchange<T>(
    signal: AbortSignal,
    run: (abort: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const { capabilities } = this.target.adapter;
    if (
      this.destination !== destinationKey(this.target) ||
      !capabilities.authenticated ||
      !capabilities.confidential ||
      !capabilities.quarantinedRestore ||
      !Object.is(capabilities.deletion, "fenced")
    )
      unavailable();
    if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, this.timeoutMs);
    signal.addEventListener("abort", abort, { once: true });
    const canceled = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        "abort",
        () => reject(new IndexQueryError("INDEX_UNAVAILABLE")),
        { once: true },
      );
    });
    try {
      const result = await Promise.race([run(controller.signal), canceled]);
      if (
        controller.signal.aborted ||
        this.destination !== destinationKey(this.target)
      )
        unavailable();
      return structuredClone(result);
    } catch {
      throw new IndexQueryError(
        Object.is(signal.aborted, true) ? "INDEX_TIMEOUT" : "INDEX_UNAVAILABLE",
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
}
