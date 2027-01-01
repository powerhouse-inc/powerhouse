import type { Generated } from "kysely";

interface IndexBarrierOriginTable {
  tenant: string;
  store: Generated<string>;
  incarnation: Generated<string>;
  logIncarnation: Generated<string>;
}

interface IndexBarrierTable {
  confirmed: Generated<boolean>;
  reference: string;
  tenant: string;
  principal: string;
  route: string;
  origin: string;
  kind: "job" | "unchanged" | "composite";
  jobId: string | null;
  expiresAt: Date;
  count: number;
  evidence: string;
  members: string;
}

interface IndexBarrierPositionTable {
  reference: string;
  position: number;
  ordinal: number;
  documentId: string;
  targetId: string | null;
}

export interface IndexBarrierDatabase {
  IndexBarrierOrigin: IndexBarrierOriginTable;
  IndexBarrier: IndexBarrierTable;
  IndexBarrierPosition: IndexBarrierPositionTable;
}
