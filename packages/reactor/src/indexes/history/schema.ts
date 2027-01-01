import type { HistoryDisposition } from "document-model";
import type { Generated } from "kysely";

interface HistoryStreamTable {
  id: Generated<string>;
  generation: string;
  alias: string;
  documentId: string;
  branch: string;
  scope: string;
  origin: string;
  position: number;
  through: number;
  receipt: string;
}

interface HistoryEventTable {
  stream: string;
  position: number;
  ordinal: number;
  occurrence: string;
  logicalId: string;
  content: string;
  disposition: HistoryDisposition;
  links: string;
  projected: string | null;
}

export interface FactEvidence {
  alias: string;
  branch: string;
  origin: string;
  tenant: string;
  adapter: string;
  version: number;
  revision: string;
  incarnation: string;
  through: number;
  receipt: string;
  inventory: string;
}

interface FactCursorTable extends FactEvidence {
  id: Generated<string>;
  generation: string;
  checkpoint: Generated<string>;
}

interface FactTable {
  cursor: string;
  documentId: string;
  factId: string;
  sequence: number;
  revision: number;
  fields: string | null;
}

interface HistoryCopyTable {
  tenant: string;
  adapter: string;
  version: number;
  revision: string;
  incarnation: string;
  documentId: string;
}

interface HistoryPurgeTable extends HistoryCopyTable {
  requestId: string;
  reference: Generated<string>;
  attemptedAt: Date | null;
}

export interface IndexHistoryTables {
  IndexHistoryCleanup: { documentId: string; requestId: string };
  IndexHistoryStream: HistoryStreamTable;
  IndexHistoryEvent: HistoryEventTable;
  IndexFactCursor: FactCursorTable;
  IndexFact: FactTable;
  IndexHistoryCopy: HistoryCopyTable;
  IndexHistoryPurge: HistoryPurgeTable;
}
