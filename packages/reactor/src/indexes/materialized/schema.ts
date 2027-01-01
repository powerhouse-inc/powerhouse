import type { Generated, Selectable } from "kysely";

export type CandidateFeed = "operations" | "external" | "drive-folder";
export interface CandidateIdentity {
  readonly id: string;
  readonly alias: string;
  readonly generation: string;
  readonly branch: string;
  readonly documentId: string;
  readonly revision: string;
  readonly queuedAt: Date;
  readonly kind?: CandidateFeed | "model";
}
interface CandidateInput {
  id: Generated<string>;
  generation: string;
  alias: string;
  documentId: string;
  branch: string;
  source: string | null;
  kind: CandidateFeed | "model";
  pending: Generated<boolean>;
  revision: Generated<string>;
  queuedAt: Generated<Date>;
  turn: Generated<string>;
  receipt: string | null;
}
interface CandidateRoute {
  generation: string;
  alias: string;
  kind: CandidateFeed;
  scanAfter: string | null;
}
export type CandidateRow = Selectable<CandidateInput>;

interface CandidateProbe {
  id: string;
  generation: string;
  branch: string;
  binding: string;
  lookup: string;
  targetAlias: string;
  targetId: string | null;
  revision: Generated<string>;
  changedAt: Generated<Date>;
  purging: Generated<boolean>;
}

interface CandidateMember {
  probe: string;
  input: string;
  position: number;
  binding: string;
  member: string;
  revision: string;
}

interface CandidateWatch extends CandidateMember {
  observed: string;
  positive: boolean;
}

interface CandidateInvalidation {
  probe: string;
  generation: string;
  revision: string;
  queuedAt: Date;
  afterInput: Generated<string>;
  afterPosition: Generated<number>;
}

interface CandidateFence {
  generation: string;
  branch: string;
  input: string;
  revision: string;
}

export interface CandidateDatabase {
  IndexCandidateInput: CandidateInput;
  IndexCandidateRoute: CandidateRoute;
  IndexCandidateDrive: { id: number; schemaName: string | null };
  IndexCandidateProbe: CandidateProbe;
  IndexCandidateWatch: CandidateWatch;
  IndexCandidateTarget: CandidateMember;
  IndexCandidateInvalidation: CandidateInvalidation;
  IndexCandidateFence: CandidateFence;
}
