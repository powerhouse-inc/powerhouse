import type { Generated, Selectable } from "kysely";

export interface IndexProviderOrigin {
  readonly tenant: string;
  readonly store: string;
  readonly incarnation: string;
}

interface OutboxTable extends IndexProviderOrigin {
  resource: string;
  destination: string;
  providerIncarnation: string;
  generation: string;
  binding: string;
  approval: string;
  partition: string;
  input: string;
  documentId: string;
  alias: string;
  inputRevision: string;
  evidence: string;
  revision: number;
  checksum: string | null;
  status: "pending" | "applied" | "deleting";
  receipt: string | null;
  queuedAt: Generated<Date>;
}

export interface IndexProviderDatabase {
  IndexProviderOutbox: OutboxTable;
  IndexExtensionScan: {
    generation: string;
    previous: string;
    kind: ExtensionKind;
    scanAfter: string | null;
  };
  IndexExtensionChange: {
    generation: string;
    kind: ExtensionKind;
    alias: string;
    branch: string;
    documentId: string;
    slot: string;
    revision: Generated<string>;
    queuedAt: Generated<Date>;
  };
}

export type ExtensionKind = "provider" | "stream" | "facts";
export type ExtensionChange = Selectable<
  IndexProviderDatabase["IndexExtensionChange"]
>;
export type ProviderResource = Selectable<OutboxTable>;
