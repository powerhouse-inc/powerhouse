import type { IndexHandle, IndexId } from "document-model";

export type IndexAdminPermission = "status" | "retry" | "retryAll" | "rebuild";
export interface IndexOperator {
  readonly tenant: string;
  readonly actor: string;
  readonly kind: "operator";
  readonly listedAdmin: boolean;
  readonly hostSession: boolean;
  permits(
    permission: IndexAdminPermission,
    id: IndexId,
    planDigest: string,
  ): boolean | Promise<boolean>;
}
export type IndexOperatorSource = () =>
  | IndexOperator
  | undefined
  | Promise<IndexOperator | undefined>;
export type IndexRepairAction =
  | "none"
  | "wait"
  | "retryWork"
  | "rebuildView"
  | "correctInput"
  | "reviewPlan"
  | "restoreDependency"
  | "rebuild";
export interface IndexFailureStatus {
  readonly code: string;
  readonly nextAction: IndexRepairAction;
  readonly workRef?: string;
  readonly ageMs?: number;
}
export interface IndexGenerationStatus {
  readonly generation: string;
  readonly phase: "building" | "active" | "suspended" | "retired";
  readonly serving: boolean;
  readonly coverage: "scanning" | "complete" | "partial" | "unavailable";
  readonly scanPosition: string | null;
  readonly pending: number;
  readonly oldestPendingMs: number | null;
  readonly lastSuccess: string | null;
  readonly failures: readonly IndexFailureStatus[];
  readonly blockedBy: readonly IndexFailureStatus[];
  readonly nextAction: IndexRepairAction;
  readonly obligations: {
    readonly comparison: number;
    readonly transfer: number;
    readonly restore: number;
    readonly purge: number;
  };
}
export interface IndexStatus {
  readonly kind: "powerhouse.index-status";
  readonly formatVersion: 1;
  readonly planDigest: string;
  /** A plan can be refused before it has a generation to inspect. */
  readonly blockedBy?: readonly IndexFailureStatus[];
  readonly generations: readonly IndexGenerationStatus[];
  readonly storageWithdrawal?: "recording" | "draining" | "completed";
  readonly nextCursor?: string;
}
export interface IndexAction {
  readonly kind: "powerhouse.index-action";
  readonly formatVersion: 1;
  readonly action: "retry" | "rebuild";
  readonly operationId: string;
  readonly generation: string;
  readonly status: "accepted" | "running" | "completed" | "failed";
}
export interface IndexRebuildRequest {
  readonly generation: string;
  readonly requestId: string;
}
export type IndexRetryRequest = IndexRebuildRequest &
  (
    | { readonly workRef: string; readonly all?: never }
    | { readonly all: true; readonly workRef?: never }
  );
export interface IndexAdmin {
  status(
    handle: IndexHandle,
    options?: { readonly cursor?: string },
  ): Promise<IndexStatus>;
  status(
    handle: IndexHandle,
    options: { readonly operationId: string },
  ): Promise<IndexAction>;
  retry(handle: IndexHandle, request: IndexRetryRequest): Promise<IndexAction>;
  rebuild(
    handle: IndexHandle,
    request: IndexRebuildRequest,
  ): Promise<IndexAction>;
}
