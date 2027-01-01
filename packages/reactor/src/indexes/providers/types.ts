import type { IndexDependency, IndexId, IndexScalar } from "document-model";
import type { IndexProviderInventory } from "./inventory.js";
import type { IndexProviderOrigin } from "./schema.js";

export interface IndexProviderOperator {
  readonly reference: string;
  readonly session: "direct" | "host";
}

export type IndexProviderAction =
  | "approveIndexing"
  | "approveRequests"
  | "withdraw"
  | "retry"
  | "status";

export interface IndexProviderOperation {
  readonly actor: IndexProviderOperator;
  readonly action: IndexProviderAction;
  readonly tenant: string;
  readonly plan: IndexId;
  readonly planDigest: string;
  readonly destination: string;
  readonly policyRevision: string;
  readonly approval: IndexProviderApproval;
}

interface Approval {
  readonly id: string;
  readonly tenant: string;
  readonly plan: IndexId;
  readonly planDigest: string;
  readonly destination: string;
  readonly endpoint: string;
  readonly location: string;
  readonly purpose: string;
  readonly policyRevision: string;
  readonly approver: IndexProviderOperator;
}

export interface IndexProviderIndexApproval extends Approval {
  readonly operation: "index";
  readonly sources: readonly IndexDependency[];
  readonly fields: readonly string[];
  readonly containers: readonly string[];
  readonly allowUncontained: boolean;
  readonly retentionMs: number;
  readonly deletion: "fenced";
}

export interface IndexProviderRequestApproval extends Approval {
  readonly operation: "request";
  readonly indexing: string;
  readonly name: string;
  readonly inputFields: readonly string[];
  readonly retention: "none";
  readonly logging: false;
  readonly secondaryUse: false;
}

export type IndexProviderApproval =
  | IndexProviderIndexApproval
  | IndexProviderRequestApproval;

export interface IndexProviderDisclosure {
  readonly name: string;
  readonly destination: string;
  readonly purpose: string;
  readonly inputFields: readonly string[];
}

export interface IndexProviderSource extends IndexProviderOrigin {
  readonly approval: IndexProviderIndexApproval;
  readonly generation: string;
  readonly documentId: string;
  readonly branch: string;
  readonly dependency: IndexDependency;
  readonly stage: "enqueue" | "dispatch" | "publish" | "query" | "reconcile";
}

export interface IndexProviderPermission {
  readonly revision: string;
  readonly allowed: boolean;
  readonly complete: boolean;
  readonly memberships: readonly {
    readonly container: string;
    readonly allowed: boolean;
  }[];
}

export interface IndexProviderOptions {
  readonly destinations: readonly IndexProviderDestination[];
  readonly approvals: readonly IndexProviderApproval[];
  readonly inventory: IndexProviderInventory;
  readonly auditRetentionMs: number;
  readonly timeoutMs?: number;
  authorize(operation: IndexProviderOperation): boolean;
  sourcePolicy(source: IndexProviderSource): IndexProviderPermission;
}

export interface IndexProviderDestination {
  readonly id: string;
  readonly displayName: string;
  readonly adapter: IndexProviderAdapter;
}

export interface IndexProviderCapabilities {
  readonly endpoint: string;
  readonly location: string;
  readonly planDigest: string;
  readonly authenticated: boolean;
  readonly confidential: boolean;
  readonly semantics: "exact-visible-v1";
  readonly deletion: "fenced";
  readonly quarantinedRestore: boolean;
  readonly restoreHorizonMs: number;
  readonly retentionMs: number;
  readonly requestOnly: boolean;
  readonly maxResources: number;
  readonly maxBytes: number;
}

export type IndexProviderValues = readonly (readonly IndexScalar[])[];

export interface IndexProviderReference {
  readonly resource: string;
  readonly revision: number;
}

export type IndexProviderMutation = IndexProviderReference & {
  readonly incarnation: string;
} & (
    | { readonly action: "replace"; readonly values: IndexProviderValues }
    | { readonly action: "delete" }
  );

export interface IndexProviderProof extends IndexProviderReference {
  readonly checksum: string | null;
}

export interface IndexProviderAcknowledgement extends IndexProviderProof {
  readonly incarnation: string;
  readonly durable: boolean;
  readonly replayFenced: boolean;
}

export interface IndexProviderSnapshot {
  readonly incarnation: string;
  readonly replica: string;
  readonly snapshot: string;
  readonly records: readonly IndexProviderProof[];
  readonly statistics: string;
}

export interface IndexProviderSearch {
  readonly request: string;
  readonly incarnation: string;
  readonly replica: string;
  readonly snapshot: string;
  readonly resources: readonly IndexProviderProof[];
  readonly inputs: Readonly<Record<string, unknown>>;
}

export interface IndexProviderMatch extends IndexProviderReference {
  readonly position: number;
  readonly score?: number;
  readonly distance?: number;
}

export interface IndexProviderResponse extends IndexProviderSnapshot {
  readonly request: string;
  readonly matches: readonly IndexProviderMatch[];
}

export interface IndexProviderAdapter {
  readonly capabilities: IndexProviderCapabilities;
  activate?(
    incarnation: string,
    replica: string,
    signal: AbortSignal,
  ): Promise<void>;
  inspect(
    resources: readonly string[],
    signal: AbortSignal,
  ): Promise<IndexProviderSnapshot>;
  apply(
    mutation: IndexProviderMutation,
    signal: AbortSignal,
  ): Promise<IndexProviderAcknowledgement>;
  search(
    query: IndexProviderSearch,
    signal: AbortSignal,
  ): Promise<IndexProviderResponse>;
}
