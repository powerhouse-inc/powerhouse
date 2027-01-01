import type { Transaction } from "kysely";
import type { Database } from "../../core/types.js";

import type { LocalIndexLease } from "../local.js";

export interface IndexRecoveryDatabase {
  IndexLocalPartition: {
    singleton: boolean;
    owner: string;
    retired: boolean;
    epoch: string | number;
  };
  IndexRecoveryWrite: {
    tenant: string;
    writer: string;
    jobId: string;
    reference: string;
  };
  IndexRecovery: {
    tenant: string;
    store: string;
    incarnation: string;
    writer: string;
    epoch: number | string;
    through: number | string;
    state: "recovering" | "active" | "closed";
    challenge: string | null;
  };
}

export interface IndexRecoveryInventory {
  readonly acceptedWrites: string;
  readonly snapshots: string;
  readonly erasures: string;
  readonly permissions: string;
  readonly placement: string;
}

export interface IndexRecoveryEvidence {
  readonly inventory: IndexRecoveryInventory;
  readonly decisions: Readonly<
    Record<
      | "acceptedWrites"
      | "erasures"
      | "permissions"
      | "placement"
      | "providers"
      | "writerCapabilities",
      { readonly through: number; readonly proof: string }
    >
  >;
}

interface Identity {
  readonly tenant: string;
  readonly store: string;
  readonly writer: string;
  readonly incarnation: string;
}

export interface IndexRecoveryCommit extends Identity {
  readonly reference: string;
  readonly jobId: string;
  readonly ordinals: readonly number[];
  readonly digest: string;
}

export interface IndexRecoveryRequest extends Identity {
  readonly previous?: {
    readonly writer: string;
    readonly incarnation: string;
    readonly epoch: number;
    readonly through: number;
    readonly challenge?: string;
  };
}

export interface IndexRecoveryContext extends Identity {
  readonly signal: AbortSignal;
  readonly rotated: boolean;
  readonly through: number;
  restore(
    affectedDocumentIds: readonly string[],
    apply: (transaction: Transaction<Database>) => Promise<void>,
  ): Promise<void>;
}

type ErasureStep = (
  documentId: string,
  requestId: string,
  signal: AbortSignal,
) => Promise<void>;

export interface IndexRecoveryLease extends Identity {
  readonly epoch: number;
  readonly drainedThrough: number;
  readonly latestDecision: number;
  readonly evidence: IndexRecoveryEvidence;
  readonly challenge?: string;
  readonly signal: AbortSignal;
  isCurrent(): boolean;
  recover(context: IndexRecoveryContext): Promise<IndexRecoveryEvidence>;
  authorize(through: number): Promise<boolean>;
  confirmWrite(
    commit: IndexRecoveryCommit,
    signal: AbortSignal,
  ): Promise<{
    readonly reference: string;
    readonly through: number;
    readonly proof: string;
  }>;
  readonly prepareErasure: ErasureStep;
  /** Records a permanent source tombstone. Copy removal and peer acknowledgments are tracked separately. */
  readonly confirmErasure: ErasureStep;
  release(challenge?: string): Promise<void>;
}

export interface IndexRecoveryAuthority {
  acquire(request: IndexRecoveryRequest): Promise<IndexRecoveryLease>;
}

export type IndexRecoveryPolicy =
  | { readonly mode: "nonrestorable"; readonly reset?: boolean }
  | {
      readonly mode: "protected";
      readonly storeId: string;
      readonly authority: IndexRecoveryAuthority;
    };

export interface IndexAdmission extends Identity {
  readonly local?: LocalIndexLease;
  isCurrent(): boolean;
  readonly prepareErasure?: ErasureStep;
  readonly confirmErasure?: ErasureStep;
  readonly confirmWrite?: (
    commit: IndexRecoveryCommit,
    signal: AbortSignal,
  ) => Promise<number>;
  quarantine(): void;
  close(clean?: boolean): Promise<void>;
}
