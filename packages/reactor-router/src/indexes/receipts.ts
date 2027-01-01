import {
  BatchJobFailedError,
  JobFailedError,
  type BatchWriteHandle,
  type ConsistencyToken,
  type JobInfo,
  type WriteHandle,
  type WriteReceipt,
} from "@powerhousedao/reactor";
import { indexFailure, IndexQueryError } from "document-model";
import { jobIdsOfHandle } from "../routing-handles.js";
import { contextKey, currentWriter } from "./barriers.js";
import { unrefTimer, withinBudget } from "./request.js";
import type { IndexBarrierWriter, RoutingIndexOptions } from "./types.js";

async function mapValues<In, Out>(
  values: Readonly<Record<string, In>>,
  map: (item: In) => Promise<Out>,
) {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(values).map(
        async ([key, value]) => [key, await map(value)] as const,
      ),
    ),
  );
}

function withheld(token: ConsistencyToken): ConsistencyToken {
  return {
    version: 1,
    createdAtUtcIso: token.createdAtUtcIso,
    coordinates: [],
  };
}

export class RoutedReceipts {
  private readonly sessions = new Map<string, ReceiptSession>();

  constructor(private readonly options: RoutingIndexOptions) {}

  capture(): ReceiptSession {
    try {
      const writer = currentWriter(this.options);
      const key = contextKey(writer);
      const previous = this.sessions.get(key);
      if (previous) return previous;
      const session = new ReceiptSession(this.options, writer);
      this.sessions.set(key, session);
      const expire = () => {
        const remaining = writer.expiresAt - Date.now();
        if (remaining <= 0) {
          session.clear();
          this.sessions.delete(key);
          return;
        }
        const timer = setTimeout(expire, Math.min(remaining, 2147483647));
        unrefTimer(timer);
      };
      expire();
      return session;
    } catch {
      return new ReceiptSession(this.options);
    }
  }
}

class ReceiptSession {
  private readonly jobs = new Set<string>();
  private readonly references = new Map<string, Promise<string | undefined>>();

  constructor(
    private readonly options: RoutingIndexOptions,
    private readonly writer?: IndexBarrierWriter,
  ) {}

  clear() {
    this.jobs.clear();
    this.references.clear();
  }

  private active() {
    try {
      return (
        this.writer !== undefined &&
        contextKey(this.writer) === contextKey(currentWriter(this.options))
      );
    } catch {
      return false;
    }
  }

  private async bind(
    token: ConsistencyToken,
    owner: string,
    jobId: string,
  ): Promise<ConsistencyToken> {
    if (token.indexBarrier === undefined) return token;
    const {
      writer,
      options: { barriers },
    } = this;
    if (
      !writer ||
      !this.active() ||
      (jobId && !this.jobs.has(JSON.stringify([owner, jobId])))
    )
      return withheld(token);
    if (!barriers?.issue) {
      const { indexBarrier: _unbound, ...positions } = token;
      return positions;
    }
    const key = JSON.stringify([owner, token.indexBarrier]);
    let issued = this.references.get(key);
    if (!issued) {
      issued = withinBudget(undefined, (budget) =>
        barriers.issue!(owner, token.indexBarrier!, writer, budget.signal),
      );
      this.references.set(key, issued);
    }
    try {
      const proof = await issued;
      return proof && this.active()
        ? { ...token, indexBarrier: proof }
        : withheld(token);
    } catch (error) {
      this.references.delete(key);
      throw new IndexQueryError(indexFailure(error).code, true);
    }
  }

  async job(job: JobInfo, owner: string, submitted = false): Promise<JobInfo> {
    if (submitted && this.writer && job.id)
      this.jobs.add(JSON.stringify([owner, job.id]));
    if (job.consistencyToken.indexBarrier === undefined) return job;
    return {
      ...job,
      consistencyToken: await this.bind(job.consistencyToken, owner, job.id),
    };
  }

  async submitted<T extends { jobs: Record<string, JobInfo> }>(
    result: T,
    owner: string,
  ): Promise<T> {
    return {
      ...result,
      jobs: await mapValues(result.jobs, (job) => this.job(job, owner, true)),
    };
  }

  private async stage(
    wait: Promise<WriteReceipt>,
    owner: string,
  ): Promise<WriteReceipt> {
    try {
      const receipt = await wait;
      const token = await this.bind(receipt.token, owner, receipt.job.id);
      return {
        ...receipt,
        token,
        job: { ...receipt.job, consistencyToken: token },
      };
    } catch (error) {
      if (error instanceof JobFailedError)
        throw new JobFailedError(await this.job(error.job, owner));
      throw error;
    }
  }

  handle(
    handle: WriteHandle,
    owner: string,
  ): WriteHandle & { jobIds: readonly string[]; nodeId?: string } {
    const ids = jobIdsOfHandle(handle);
    if (this.writer)
      for (const id of ids) this.jobs.add(JSON.stringify([owner, id]));
    const stage = (name: "written" | "readable") =>
      this.stage(handle[name], owner);
    return {
      documentId: handle.documentId,
      branch: handle.branch,
      jobId: handle.jobId,
      jobIds: ids,
      ...("nodeId" in handle &&
        typeof handle.nodeId === "string" && { nodeId: handle.nodeId }),
      document: handle.document.bind(handle),
      get written() {
        return stage("written");
      },
      get readable() {
        return stage("readable");
      },
    };
  }

  async batch(
    batch: BatchWriteHandle,
    owner: string,
  ): Promise<BatchWriteHandle> {
    const handles = Object.fromEntries(
      Object.entries(batch.handles).map(([key, handle]) => [
        key,
        this.handle(handle, owner),
      ]),
    );
    const jobs = await mapValues(batch.jobs, (job) =>
      this.job(job, owner, true),
    );
    const stage = async (name: "written" | "readable") => {
      try {
        const receipts = await batch[name];
        return await mapValues(receipts, (receipt) =>
          this.stage(Promise.resolve(receipt), owner),
        );
      } catch (error) {
        if (error instanceof BatchJobFailedError)
          throw new BatchJobFailedError(
            error.key,
            await mapValues(error.jobs, (job) => this.job(job, owner)),
          );
        throw error;
      }
    };
    return {
      handles,
      jobs,
      get written() {
        return stage("written");
      },
      get readable() {
        return stage("readable");
      },
    };
  }
}
