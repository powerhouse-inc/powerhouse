import { IndexQueryError } from "document-model";
import {
  defaultIndexBarrierLifetimeMs,
  indexBarrierExpiry,
} from "../indexes/barrier.js";
import { supportsModelIndexes } from "../indexes/types.js";
import { serveIndex } from "./indexes.js";
import type {
  DocumentChangeEvent,
  IReactorClient,
  WriteHandle,
} from "../client/types.js";
import type { SearchFilter, ViewFilter } from "../shared/types.js";
import { hostResponder, type IHostResponder } from "./host-reply.js";
import { dehydratePage } from "./paging.js";
import { SubscriptionStore } from "./subscription.js";
import { writeResultToWire } from "./write-handles.js";
import type {
  ClientMessage,
  RpcNextPage,
  RpcRequest,
  RpcSubscribe,
} from "./protocol.js";
import type { IRpcTransport } from "./transport.js";

type AnyMethod = (...args: unknown[]) => unknown;
type NextPage = () => Promise<unknown>;

// Bound the page-continuation cache; an evicted token falls back to the "expired cursor" error.
const MAX_PENDING_PAGES = 1000;

export class ReactorHostServer {
  private readonly client: IReactorClient;
  private readonly transport: IRpcTransport;
  private readonly reply: IHostResponder;
  private readonly aborters = new Map<string, AbortController>();
  private readonly subscriptions = new SubscriptionStore();
  private readonly pages = new Map<string, NextPage>();
  private readonly writes = new Map<
    string,
    {
      handle: WriteHandle;
      stages: Set<"written" | "readable">;
      expiresAt: number;
    }
  >();
  private nextReceiptSweep = 0;
  private pageCounter = 0;
  private detach: () => void = () => {};

  constructor(client: IReactorClient, transport: IRpcTransport) {
    this.client = client;
    this.transport = transport;
    this.reply = hostResponder(transport);
  }

  start(): void {
    this.detach = this.transport.onMessage((message) => {
      void this.handleMessage(message as ClientMessage);
    });
  }

  stop(): void {
    this.detach();
    this.subscriptions.drain();
    for (const controller of this.aborters.values()) controller.abort();
    this.aborters.clear();
    this.pages.clear();
    this.writes.clear();
  }

  async handleMessage(message: ClientMessage): Promise<void> {
    try {
      switch (message.k) {
        case "req":
          await this.handleRequest(message);
          return;
        case "page":
          await this.handlePage(message);
          return;
        case "abort":
          this.aborters.get(message.targetId)?.abort();
          return;
        case "sub":
          this.handleSubscribe(message);
          return;
        case "unsub":
          this.subscriptions.end(message.id);
          return;
      }
    } catch (error) {
      this.reply.errForKind(message, error);
    }
  }

  private async handleRequest(message: RpcRequest): Promise<void> {
    let args = message.args;
    let controller: AbortController | undefined;
    if (message.abortAt !== undefined) {
      controller = new AbortController();
      this.aborters.set(message.id, controller);
      args = message.args.slice();
      args[message.abortAt] = controller.signal;
    }
    try {
      if (message.method.startsWith("index.")) {
        const result = await serveIndex(
          this.client.read,
          this.transport,
          this.subscriptions,
          message.method,
          args,
        );
        this.reply.ok(message.id, result);
        return;
      }
      if (message.method === "writeReceipt") {
        const [reference, stage] = args;
        if (typeof reference !== "string")
          throw new IndexQueryError("INDEX_UNAVAILABLE", true);
        const write = this.writes.get(reference);
        if (
          !write ||
          write.expiresAt <= Date.now() ||
          (stage !== "written" && stage !== "readable")
        )
          throw new IndexQueryError("INDEX_UNAVAILABLE", true);
        const receipt = await write.handle[stage];
        controller?.signal.throwIfAborted();
        if (receipt.token.indexBarrier) {
          write.expiresAt =
            indexBarrierExpiry(receipt.token.indexBarrier) ?? write.expiresAt;
        }
        write.stages.delete(stage);
        if (!write.stages.size) this.writes.delete(reference);
        this.reply.ok(message.id, receipt);
        return;
      }
      if (message.method === "writeBarrier") {
        const [references] = args;
        if (!this.client.write.combineWriteTokens)
          throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
        if (
          !Array.isArray(references) ||
          !references.length ||
          !references.every(
            (entry): entry is string => typeof entry === "string" && !!entry,
          )
        )
          throw new IndexQueryError("INDEX_UNAVAILABLE");
        const token = await this.client.write.combineWriteTokens(
          references.map((indexBarrier) => ({
            version: 1,
            coordinates: [],
            createdAtUtcIso: "",
            indexBarrier,
          })),
          controller?.signal,
        );
        if (!token.indexBarrier) throw new IndexQueryError("INDEX_UNAVAILABLE");
        this.reply.ok(message.id, token.indexBarrier);
        return;
      }
      const method = this.resolveMethod(message.method);
      const value = await method(...args);
      const result = message.method.startsWith("write.")
        ? writeResultToWire(
            value,
            supportsModelIndexes(this.client.read)
              ? (handle) => this.registerWrite(handle)
              : undefined,
          )
        : value;
      this.reply.ok(message.id, this.prepareResult(result));
    } catch (error) {
      this.reply.err(message.id, error);
    } finally {
      if (controller) {
        this.aborters.delete(message.id);
      }
    }
  }

  private registerWrite(handle: WriteHandle): string {
    const now = Date.now();
    if (now >= this.nextReceiptSweep) {
      this.nextReceiptSweep = now + 60_000;
      for (const [reference, write] of this.writes) {
        if (write.expiresAt <= now) this.writes.delete(reference);
      }
    }
    const id = crypto.randomUUID();
    this.writes.set(id, {
      handle,
      stages: new Set(["written", "readable"]),
      expiresAt: now + defaultIndexBarrierLifetimeMs,
    });
    return id;
  }

  private async handlePage(message: RpcNextPage): Promise<void> {
    const next = this.pages.get(message.token);
    this.pages.delete(message.token);
    if (!next) {
      this.reply.err(
        message.id,
        new Error("Paged cursor already consumed or expired"),
      );
      return;
    }
    try {
      const value = await next();
      this.reply.ok(message.id, this.prepareResult(value));
    } catch (error) {
      this.reply.err(message.id, error);
    }
  }

  private handleSubscribe(message: RpcSubscribe): void {
    const unsubscribe = this.client.subscribe(
      message.search as SearchFilter,
      (change: DocumentChangeEvent) =>
        this.transport.post({ k: "event", id: message.id, change }),
      message.view as ViewFilter | undefined,
    );
    this.subscriptions.set(message.id, unsubscribe);
  }

  private prepareResult(value: unknown): unknown {
    return dehydratePage(value, (next) => {
      const token = `p${++this.pageCounter}`;
      this.pages.set(token, next);
      if (this.pages.size > MAX_PENDING_PAGES) {
        const oldest = this.pages.keys().next().value;
        if (oldest !== undefined) {
          this.pages.delete(oldest);
        }
      }
      return token;
    });
  }

  /**
   * Resolves a method path against the client. `read.*` and `write.*` name the
   * client's halves (`read.get`, `write.drives.addFile`); `drives.*` and bare
   * names are the facade's, as before.
   */
  private resolveMethod(path: string): AnyMethod {
    const half = path.startsWith("read.")
      ? "read"
      : path.startsWith("write.")
        ? "write"
        : undefined;
    if (half !== undefined) {
      return this.resolveOn(
        (this.client as unknown as Record<string, unknown>)[half],
        path.slice(half.length + 1),
        path,
      );
    }
    if (path.startsWith("drives.")) {
      const name = path.slice("drives.".length);
      const drives = this.client.drives as unknown as Record<string, AnyMethod>;
      const fn = drives[name];
      if (typeof fn !== "function") {
        throw new Error(`Unknown drive method: ${name}`);
      }
      return fn.bind(this.client.drives);
    }
    const client = this.client as unknown as Record<string, AnyMethod>;
    const fn = client[path];
    if (typeof fn !== "function") {
      throw new Error(`Unknown reactor method: ${path}`);
    }
    return fn.bind(this.client);
  }

  private resolveOn(target: unknown, rest: string, path: string): AnyMethod {
    const [first, second] = rest.split(".");
    const owner =
      second === undefined
        ? target
        : (target as Record<string, unknown> | undefined)?.[first];
    const name = second ?? first;
    const fn = (owner as Record<string, unknown> | undefined)?.[name];
    if (typeof fn !== "function" || rest.split(".").length > 2) {
      throw new Error(`Unknown reactor method: ${path}`);
    }
    return (fn as AnyMethod).bind(owner);
  }
}
