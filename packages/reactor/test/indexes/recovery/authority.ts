import { indexDigest } from "document-model";
import type { Kysely } from "kysely";
import type { Database } from "../../../src/core/types.js";
import {
  measureIndexRecovery,
  type IndexRecoveryAuthority,
  type IndexRecoveryCommit,
  type IndexRecoveryContext,
  type IndexRecoveryEvidence,
  type IndexRecoveryLease,
  type IndexRecoveryPolicy,
  type IndexRecoveryRequest,
} from "../../../src/indexes/recovery/index.js";

export function evidence(
  inventory: IndexRecoveryEvidence["inventory"],
  through: number,
): IndexRecoveryEvidence {
  const signed = (kind: string) => ({
    through,
    proof: indexDigest([kind, through, inventory]),
  });
  return {
    inventory,
    decisions: {
      acceptedWrites: signed("accepted"),
      erasures: signed("erasures"),
      placement: signed("placement"),
      permissions: signed("permissions"),
      providers: signed("providers"),
      writerCapabilities: signed("writers"),
    },
  };
}

export class Journal implements IndexRecoveryAuthority {
  readonly storeId = crypto.randomUUID();
  readonly policy: IndexRecoveryPolicy = {
    mode: "protected",
    storeId: this.storeId,
    authority: this,
  };
  readonly erasures: string[] = [];
  readonly commits: IndexRecoveryCommit[] = [];
  record?: (commit: IndexRecoveryCommit, signal: AbortSignal) => Promise<void>;
  latestDecision = 0;
  proof?: IndexRecoveryEvidence;
  controller?: AbortController;
  challenge?: string;
  epoch = 0;
  allowDrain = true;
  allowAdmission = true;
  resume = true;
  restore?: (context: IndexRecoveryContext) => Promise<void>;
  prepare?: (id: string, requestId: string) => Promise<void>;
  confirm?: (id: string, requestId: string) => Promise<void>;
  private active?: string;

  async approve(db: Kysely<Database>, through: number) {
    this.latestDecision = Math.max(this.latestDecision, through);
    this.proof = evidence(await measureIndexRecovery(db), this.latestDecision);
  }

  acquire(request: IndexRecoveryRequest): Promise<IndexRecoveryLease> {
    if (!this.proof || this.active || request.store !== this.storeId)
      throw new Error("Authority unavailable");
    const proof = this.proof;
    const epoch = ++this.epoch;
    const continuity =
      this.resume &&
      this.challenge &&
      request.previous?.challenge === this.challenge;
    const lease = new AbortController();
    const id = request.writer;
    this.active = id;
    this.controller = lease;
    const challenge = this.challenge;
    this.challenge = undefined;
    return Promise.resolve<IndexRecoveryLease>({
      tenant: request.tenant,
      store: request.store,
      writer: id,
      incarnation: continuity
        ? request.previous!.incarnation
        : request.incarnation,
      ...(continuity ? { challenge } : {}),
      signal: lease.signal,
      latestDecision: this.latestDecision,
      epoch,
      drainedThrough: this.allowDrain ? epoch - 1 : epoch - 2,
      evidence: proof,
      isCurrent: () => this.active === id && !lease.signal.aborted,
      recover: async (context) => {
        await this.restore?.(context);
        return proof;
      },
      authorize: (through) =>
        Promise.resolve(
          this.allowAdmission &&
            this.active === id &&
            through === this.latestDecision,
        ),
      confirmWrite: async (commit, signal) => {
        this.commits.push(commit);
        await this.record?.(commit, signal);
        return {
          reference: commit.reference,
          through: ++this.latestDecision,
          proof: indexDigest(commit),
        };
      },
      prepareErasure: async (doc, requestId) => {
        this.erasures.push("prepare " + doc + " " + requestId);
        await this.prepare?.(doc, requestId);
      },
      confirmErasure: async (doc, requestId) => {
        this.erasures.push("confirm " + doc + " " + requestId);
        await this.confirm?.(doc, requestId);
      },
      release: (next) => {
        if (this.active === id) {
          this.active = undefined;
          this.challenge = next;
        }
        return Promise.resolve();
      },
    });
  }
}
