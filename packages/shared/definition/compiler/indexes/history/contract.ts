import type { IndexField } from "../contract.js";

export type HistoryScope = "global" | "local";
export type HistoryMode = "effective" | "recorded";
export type HistoryMembership = "current" | "atEvent";
export type HistoryDisposition =
  | "applied"
  | "superseded"
  | "retracted"
  | "correction"
  | "denied"
  | "failed";

export interface HistoryBucket {
  readonly calendar: "iso8601";
  /** IANA name. Non-UTC plans pin the rule version during compilation. */
  readonly timeZone: string;
  readonly interval: "hour" | "day" | "month" | "year";
  readonly bounds: "[)";
  readonly late: "replay";
}

export type HistoryEventTime = "timestampUtcMs" | { readonly input: string };

interface HistorySource {
  readonly documentType: string;
  readonly version: number;
  readonly purpose: string;
  readonly audience: string;
}

export type HistoryFields = Readonly<Record<string, IndexField>>;

export type OperationsBinding = HistorySource & {
  readonly kind: "operations";
  readonly scope: HistoryScope;
  readonly events: Readonly<Record<string, HistoryFields>>;
  readonly time: HistoryEventTime;
  readonly bucket?: HistoryBucket & { readonly timeZoneDatabase?: string };
  readonly membership: HistoryMembership;
  readonly correction: "replay";
} & (
    | { readonly history: "effective"; readonly origin?: never }
    | { readonly history: "recorded"; readonly origin: string }
  );

export interface ExternalFactBinding extends HistorySource {
  readonly kind: "external";
  readonly adapter: string;
  readonly adapterVersion: number;
  readonly scope: "global";
  readonly fields: HistoryFields;
}

export type HistoryBinding = OperationsBinding | ExternalFactBinding;

export interface HistoryStreamCut {
  readonly source: string;
  readonly documentId: string;
  readonly branch: string;
  readonly scope: HistoryScope;
  readonly through: number;
  readonly evidence: string;
}

export type HistoryCut =
  | { readonly kind: "streams"; readonly streams: readonly HistoryStreamCut[] }
  | { readonly kind: "snapshot"; readonly snapshot: string };
