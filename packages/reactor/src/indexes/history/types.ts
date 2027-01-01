import type { IndexVisibility } from "../access.js";
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import type {
  ExternalFactBinding,
  HistoryBinding,
  HistoryCut,
  HistoryDisposition,
  HistoryMode,
  IndexContribution,
  IndexHandle,
  IndexScalar,
  OperationsBinding,
} from "document-model";
import type { IndexBarrierOrigin } from "../barrier-evidence.js";

type Decision<T> = T | Promise<T>;
export type HistoryVerdict = "allow" | "deny" | "unknown";

export type RetrospectiveGrant = {
  readonly revision: string;
  readonly history: HistoryMode;
  readonly audience: string;
  readonly fields: readonly string[];
  readonly from: string;
  readonly until: string;
} & (
  | { readonly events: readonly string[]; readonly occurrences?: never }
  | { readonly occurrences: readonly string[]; readonly events?: never }
);

export type IndexHistoryApproval = {
  readonly planDigest: string;
  readonly source: string;
  readonly revision: string;
  readonly purpose: string;
  readonly audience: string;
  readonly fields: readonly string[];
} & (
  | { readonly mode: HistoryMode; readonly retrospective?: RetrospectiveGrant }
  | { readonly mode: "external"; readonly retrospective?: never }
);

export interface HistorySnapshotRequest {
  readonly handle: IndexHandle;
  readonly subject: AuthSubject;
  readonly cut: HistoryCut;
  readonly branch: string;
  readonly containers: Readonly<Record<string, string>>;
  readonly origin: IndexBarrierOrigin;
  readonly settledThrough: number;
  readonly signal: AbortSignal;
}

export interface ExternalFactCut {
  readonly incarnation: string;
  readonly through: number;
  readonly receipt: string;
}

export interface IndexHistorySnapshot {
  readonly id: string;
  readonly policyCut: string;
  readonly origin: IndexBarrierOrigin;
  readonly through: number;
  readonly facts?: Readonly<Record<string, ExternalFactCut>>;
  revalidate(signal: AbortSignal): Decision<boolean>;
}

export interface HistoryEventPosition {
  readonly origin: IndexBarrierOrigin;
  readonly documentId: string;
  readonly branch: string;
  readonly scope: string;
  readonly index: number;
  readonly ordinal: number;
  readonly occurrence: string;
  readonly logicalId: string;
  readonly effectiveIndex?: number;
}

interface DisclosureRequest {
  readonly subject: AuthSubject;
  readonly approval: IndexHistoryApproval;
  readonly snapshot: string;
  readonly policyCut: string;
  readonly containers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
}

export interface HistoricalDisclosureRequest extends DisclosureRequest {
  readonly binding: OperationsBinding;
  readonly position: HistoryEventPosition;
  readonly reference: string;
  readonly eventType: string;
  readonly disposition: HistoryDisposition;
  readonly streamReceipt: string;
}

export interface HistoricalDisclosureEvidence {
  readonly reference: string;
  readonly policyCut: string;
  readonly eventCut: string;
  readonly current: HistoryVerdict;
  readonly content: HistoryVerdict;
  readonly entitlement: HistoryVerdict;
  readonly eventInstant?: string;
  readonly membership?: {
    readonly eventCut: string;
    readonly path: HistoryVerdict;
    readonly ordering: "coordinated" | "incomparable";
    readonly revision: string;
  };
}

export type ExternalFactChange = {
  readonly sequence: number;
  readonly revision: number;
  readonly documentId: string;
  readonly factId: string;
} & (
  | {
      readonly kind: "put";
      readonly fields: Readonly<Record<string, IndexScalar>>;
    }
  | { readonly kind: "delete"; readonly fields?: never }
);

export interface ExternalFactRequest {
  readonly tenant: string;
  readonly branch: string;
  readonly binding: ExternalFactBinding;
  readonly cut: ExternalFactCut;
  readonly signal: AbortSignal;
}

export interface ExternalFactBatch {
  readonly incarnation: string;
  readonly previous: string;
  readonly changes: readonly ExternalFactChange[];
}

export interface ExternalFactAccess extends DisclosureRequest {
  readonly binding: ExternalFactBinding;
  readonly cut: ExternalFactCut;
  readonly branch: string;
  readonly documentId: string;
  readonly factId: string;
  readonly revision: number;
  readonly sequence: number;
}

export interface ExternalFactErasure {
  readonly reference: string;
  readonly tenant: string;
  readonly adapter: string;
  readonly version: number;
  readonly revision: string;
  readonly incarnation: string;
  readonly documentId: string;
  readonly requestId: string;
}

export interface ExternalFactErasureReceipt {
  readonly request: ExternalFactErasure;
  readonly durable: true;
  readonly replayFenced: true;
  readonly receipt: string;
}

export interface ExternalFactEraser {
  readonly name: string;
  readonly version: number;
  readonly revision: string;
  erase(
    request: ExternalFactErasure,
    signal: AbortSignal,
  ): Promise<ExternalFactErasureReceipt>;
}

export interface ExternalFactAdapter extends ExternalFactEraser {
  read(
    request: ExternalFactRequest & {
      readonly after: number;
      readonly limit: number;
    },
  ): Promise<ExternalFactBatch>;
  authorize(request: ExternalFactAccess): Decision<HistoryVerdict>;
  verify(request: ExternalFactRequest): Decision<boolean>;
}

export interface IndexHistoryPolicy {
  readonly revision: string;
  readonly origin: string;
  readonly approvals: readonly IndexHistoryApproval[];
  readonly adapters?: readonly ExternalFactAdapter[];
  readonly retiredAdapters?: readonly ExternalFactEraser[];
  readonly limits?: {
    readonly events?: number;
    readonly bytes?: number;
    readonly facts?: number;
  };
  resolveCut(
    request: HistorySnapshotRequest,
  ): Decision<IndexHistorySnapshot | undefined>;
  authorize?(
    request: HistoricalDisclosureRequest,
  ): Decision<HistoricalDisclosureEvidence | undefined>;
}

export interface IndexHistoryRead {
  readonly rows: Record<string, IndexContribution[]>;
  revalidate(
    this: void,
    signal?: AbortSignal,
    visibility?: IndexVisibility,
  ): Promise<boolean>;
}

export interface HistorySource {
  readonly alias: string;
  readonly binding: HistoryBinding;
  readonly approval: IndexHistoryApproval;
  readonly columns: readonly string[];
}
