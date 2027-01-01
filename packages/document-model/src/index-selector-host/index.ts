import {
  canonicalIndexJson,
  createIndexSelectorExecutor,
  ModelIndexError,
  validateIndexSelectorProgram,
  type IndexSelectorExecutor,
  type IndexSelectorLimits,
  type IndexSelectorProgram,
} from "@powerhousedao/shared/definition";
import { SelectorPool, SelectorWorkerUnavailable } from "./pool.js";
import { verifySelectorHost } from "./probe.js";
import type { createSelectorWorker } from "./transport.js";

export { SelectorWorkerUnavailable };
export { launchBrowserSelector } from "./transport.js";
export type IndexSelectorWorkerFactory = typeof createSelectorWorker;

export interface IndexSelectorHostOptions extends IndexSelectorLimits {
  readonly timeoutMs?: number;
  readonly concurrency?: number;
}

function key(id: readonly unknown[], revision: number): string {
  return canonicalIndexJson([id, revision]);
}

export class IndexSelectorHost {
  private readonly limits: IndexSelectorLimits;
  private readonly pool: SelectorPool | undefined;
  private readonly approved = new Map<string, string>();
  private running = false;
  private closed = false;
  private checking?: Promise<void>;

  constructor(
    options: IndexSelectorHostOptions | false = {},
    spawn?: IndexSelectorWorkerFactory,
  ) {
    const {
      timeoutMs = 2_000,
      concurrency = 1,
      instructions,
      bytes,
      programBytes,
      inputBytes,
      outputBytes,
    } = options || {};
    this.limits = Object.freeze({
      instructions,
      bytes,
      programBytes,
      inputBytes,
      outputBytes,
    });
    if (options !== false)
      this.pool = new SelectorPool(concurrency, timeoutMs, spawn);
  }

  get available(): boolean {
    return this.running && !this.closed && this.pool?.available === true;
  }

  async start(
    programs: readonly IndexSelectorProgram[],
    signal?: AbortSignal,
  ): Promise<void> {
    signal?.throwIfAborted();
    if (!this.pool || this.closed) return;
    const captured = programs.map((program) =>
      validateIndexSelectorProgram(
        program,
        undefined,
        this.limits.programBytes,
      ),
    );
    createIndexSelectorExecutor(captured, this.limits);
    this.approved.clear();
    for (const program of captured)
      this.approved.set(
        key(program.id, program.revision),
        program.artifactDigest,
      );
    await this.ensureAvailable(signal);
  }

  get needsProbe() {
    return (
      !this.running &&
      !this.closed &&
      this.approved.size > 0 &&
      this.pool?.available === true
    );
  }

  async ensureAvailable(signal?: AbortSignal): Promise<void> {
    if (!this.pool || !this.needsProbe) return;
    this.checking ??= this.probe(this.pool, signal).finally(() => {
      this.checking = undefined;
    });
    await this.checking;
  }

  private async probe(pool: SelectorPool, signal?: AbortSignal) {
    try {
      this.running = await verifySelectorHost(pool, signal);
    } catch (error) {
      if (error instanceof SelectorWorkerUnavailable) return;
      throw error;
    }
    if (!this.running) await this.shutdown();
  }

  bind(
    programs: readonly IndexSelectorProgram[],
  ): IndexSelectorExecutor | undefined {
    const pool = this.pool;
    if (!pool || !this.available || !programs.length) return;
    const revisions = new Map<string, IndexSelectorProgram>();
    for (const candidate of programs) {
      const program = validateIndexSelectorProgram(
        candidate,
        undefined,
        this.limits.programBytes,
      );
      const id = key(program.id, program.revision);
      if (this.approved.get(id) !== program.artifactDigest) {
        throw new ModelIndexError(
          "REVISION",
          "The program is outside the installed selector package.",
        );
      }
      revisions.set(id, program);
    }
    return async ({ handle, selector, input, signal }) => {
      signal?.throwIfAborted();
      if (!this.available) throw new SelectorWorkerUnavailable();
      const id = key(selector.id, selector.revision);
      const program = revisions.get(id);
      if (
        !program ||
        this.approved.get(id) !== program.artifactDigest ||
        program.programDigest !== selector.programDigest
      ) {
        throw new ModelIndexError(
          "REVISION",
          "No matching selector program is installed.",
        );
      }
      let encoded: string;
      try {
        encoded = canonicalIndexJson(input);
      } catch {
        throw new ModelIndexError(
          "INPUT",
          "Expected a portable selector input.",
        );
      }
      const max = this.limits.inputBytes ?? 1024 * 1024;
      if (
        encoded.length > max ||
        new TextEncoder().encode(encoded).length > max
      ) {
        throw new ModelIndexError(
          "LIMIT",
          "Selector input exceeds the transfer budget.",
        );
      }
      return pool.run(
        { handle, selector, program, encoded, limits: this.limits },
        signal,
      );
    };
  }

  async shutdown(): Promise<void> {
    this.closed = true;
    this.running = false;
    this.approved.clear();
    await this.pool?.close();
  }
}
