import type { IndexDependency } from "document-model";
import type { ColumnType, Generated, Selectable } from "kysely";

export type GenerationState = "building" | "active" | "retired" | "suspended";
export type IndexOutcome =
  | "pending"
  | "published"
  | "empty"
  | "failed"
  | "unknown";

interface IndexCatalogTable {
  tenant: Generated<string>;
  incarnation: Generated<string>;
  replaces: string | null;
  predecessorAfter: string | null;
  feedsAfter: string | null;
  inspectAfter: string | null;
  creationAfter: number | null;
  creationThrough: number | null;
  sourceAfter: string | null;
  inputAfter: string | null;
  inspectAt: Generated<Date>;
  generation: string;
  identity: string;
  digest: string;
  binding: string;
  plan: string;
  status: GenerationState;
  scanAfter: string | null;
  retirementAt: Date | null;
  createdAt: Generated<Date>;
}
interface IndexComparisonTable {
  generation: string;
  alias: string;
  documentId: string;
  branch: string;
  revision: Generated<string>;
  queuedAt: Generated<Date>;
  status: Generated<"pending" | "waiting" | "different">;
  attempts: Generated<number>;
}
export type IndexComparison = Selectable<IndexComparisonTable>;
interface IndexRouteTable {
  generation: string;
  alias: string;
  documentType: string;
  version: number;
  paths: unknown;
}
interface IndexInputTable {
  id: Generated<string>;
  generation: string;
  alias: string;
  documentId: string;
  branch: string;
  documentType: string | null;
  version: number | null;
  revision: Generated<string>;
  queuedAt: Generated<Date>;
  turn: Generated<string>;
  deferrals: Generated<number>;
  outcome: Generated<IndexOutcome>;
  failure: string | null;
  workRef: Generated<string>;
  changeNumber: Generated<string>;
  lastCapture: string | null;
}
interface IndexEntryTable {
  input: string;
  position: number;
  generation: string;
  branch: string;
  sortKey: Uint8Array;
  entry: string;
}
interface IndexActionTable {
  operationId: string;
  actor: string;
  binding: string;
  action: "retry" | "rebuild";
  request: string;
  payload: string;
  generation: string;
  retryCut: string | null;
  retryThrough: string | null;
  retryAfter: Generated<string>;
  outcome: "accepted" | "running" | "completed" | "failed";
  createdAt: Generated<Date>;
}
interface IndexActionItemTable {
  operationId: string;
  input: string;
  revision: string;
  outcome: "pending" | "completed" | "failed";
}
interface IndexAuditTable {
  correlation: string;
  tenant: string;
  actor: string;
  action: string;
  revision: string;
  outcome: "allowed" | "denied" | "failed";
  occurredAt: Generated<Date>;
  expiresAt: Date;
}
export type IndexActionRow = Selectable<IndexActionTable>;
import type { CandidateDatabase } from "./materialized/schema.js";
export interface IndexDatabase extends CandidateDatabase {
  IndexAdvance: {
    id: Generated<string>;
    documentId: string;
    branch: string;
    scope: string;
    before: number | null;
    through: number;
    writer: Generated<string>;
    observedAt: Date | null;
    affectsAccess: Generated<boolean>;
    groupChange: Generated<boolean>;
    finalTuple: string | null;
  };
  IndexAction: IndexActionTable;
  IndexActionItem: IndexActionItemTable;
  IndexRetryTicket: {
    ticket: Generated<string>;
    generation: string;
    input: string | null;
    entered: Generated<string>;
    departed: string | null;
  };
  IndexAudit: IndexAuditTable;
  IndexExportStore: {
    tenant: string;
    providers: Generated<boolean>;
    recovery: Generated<boolean>;
  };
  IndexErasureReceipt: {
    tenant: string;
    documentId: string;
    requestId: string;
    providers: boolean;
    recovery: boolean;
    confirmedAt: Date | null;
    completedAt: Date | null;
  };
  IndexErasureIntent: {
    tenant: string;
    documentId: string;
    requestId: string;
    queuedAt: Generated<Date>;
    attemptedAt: Date | null;
    preparedAt: Date | null;
  };
  IndexRetentionHost: { host: string; tenant: string; expiresAt: Date };
  IndexRetentionHold: {
    host: string;
    kind: "purge" | "storage";
    subject: string;
    expiresAt: Date;
  };
  IndexErasure: {
    retentionStarted: Generated<boolean>;
    documentId: string;
    requestId: string;
    queuedAt: Generated<Date>;
    attemptedAt: Date | null;
  };
  IndexErasureProbe: { documentId: string; probe: string };
  IndexCatalog: IndexCatalogTable;
  IndexComparison: IndexComparisonTable;
  IndexWriterProtocol: {
    singleton: Generated<boolean>;
    minimum: number;
    enabled: Generated<boolean>;
  };
  IndexRestrictionSet: { tenant: string; revision: string; rules: string };
  IndexDeployment: {
    policyRevision: Generated<string>;
    dependencies: ColumnType<
      readonly IndexDependency[],
      string | undefined,
      string
    >;
    journalRequired: Generated<boolean>;
    binding: string;
    tenant: string;
    incarnation: string;
    deployed: boolean;
    revision: Generated<string>;
    authority: Generated<string>;
    idleSince: Date | null;
  };
  IndexWithdrawal: {
    authority: string;
    tenant: string;
    policyRevision: string;
    bindings: string[];
    generations: string[];
    retentionStarted: Generated<boolean>;
    journalRequired: boolean;
    attemptedAt: Date | null;
    recordedAt: Date | null;
    completedAt: Date | null;
  };
  IndexHostLease: { binding: string; host: string; expiresAt: Date };
  IndexRoute: IndexRouteTable;
  IndexInput: IndexInputTable;
  IndexEntry: IndexEntryTable;
}
export type IndexInput = Selectable<IndexInputTable>;
export type IndexGeneration = Selectable<IndexCatalogTable>;
