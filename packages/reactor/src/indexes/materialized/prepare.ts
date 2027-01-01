import {
  hasIndexCandidates,
  IndexQueryError,
  indexCandidateObservations,
  indexCandidateTargets,
  indexDigest,
  type IndexCandidateKey,
  type IndexContribution,
  type IndexHandle,
} from "document-model";
import type { Kysely } from "kysely";
import type { Database } from "../../core/types.js";
import type { IndexOutcome } from "../schema.js";
import type { CandidateIdentity } from "./schema.js";

export interface CandidateReceipt {
  readonly outcome: Exclude<IndexOutcome, "pending">;
  readonly entries?: readonly { readonly entry: string }[];
}

export interface PreparedProbe {
  readonly id: string;
  readonly branch: string;
  readonly generation: string;
  readonly binding: string;
  readonly lookup: string;
  readonly targetId: string | null;
  readonly targetAlias: string;
}

export interface PreparedMember {
  readonly input: string;
  readonly revision: string;
  readonly position: number;
  readonly binding: string;
  readonly member: string;
  readonly probe: string;
}

export interface PreparedInput {
  readonly uncertain: boolean;
  readonly probes: readonly PreparedProbe[];
  readonly targets: readonly PreparedMember[];
  readonly watches: readonly PreparedMember[];
  readonly changed: ReadonlySet<string>;
  readonly revision: string;
}

export interface PreparedCandidates {
  readonly inputs: ReadonlyMap<string, PreparedInput>;
  readonly targetIds: readonly string[];
}

function identify(
  input: CandidateIdentity,
  key: IndexCandidateKey,
): PreparedProbe {
  const { generation, branch } = input;
  const { binding, lookup, targetAlias, targetId } = key;
  return {
    id: indexDigest([generation, branch, binding, lookup]),
    generation,
    branch,
    binding,
    lookup,
    targetAlias,
    targetId: targetId?.includes("\0") ? null : (targetId ?? null),
  };
}

function isContribution(
  value: unknown,
  input: CandidateIdentity,
): value is IndexContribution {
  return (
    typeof value === "object" &&
    value !== null &&
    "documentId" in value &&
    input.documentId === value.documentId &&
    "branch" in value &&
    input.branch === value.branch &&
    "columns" in value &&
    value.columns !== null &&
    typeof value.columns === "object" &&
    !Array.isArray(value.columns)
  );
}

export async function prepareIndexCandidates(
  handle: IndexHandle,
  batch: readonly CandidateIdentity[],
  results: ReadonlyMap<string, CandidateReceipt>,
  db: Kysely<Database>,
): Promise<PreparedCandidates> {
  const inputs = new Map<string, PreparedInput>();
  if (!hasIndexCandidates(handle)) return { inputs, targetIds: [] };
  const targetIds = new Set<string>();
  for (const input of batch) {
    const result = results.get(input.id);
    if (!result) continue;
    const probes = new Map<string, PreparedProbe>();
    const watches: PreparedMember[] = [];
    const targets: PreparedMember[] = [];
    const changed = new Set<string>();
    const { documentId, alias, branch, revision } = input;
    for (const key of indexCandidateTargets(
      handle,
      alias,
      documentId,
      branch,
    )) {
      const probe = identify(input, key);
      probes.set(probe.id, probe);
      changed.add(probe.id);
    }
    for (const [position, entry] of (result.entries ?? []).entries()) {
      const row: unknown = JSON.parse(entry.entry);
      if (!isContribution(row, input))
        throw new IndexQueryError("INDEX_UNAVAILABLE");
      for (const observation of indexCandidateObservations(
        handle,
        alias,
        row,
      )) {
        const probe = identify(input, observation);
        probes.set(probe.id, probe);
        if (probe.targetId !== null) targetIds.add(probe.targetId);
        const member = {
          input: input.id,
          position,
          revision,
          probe: probe.id,
          binding: probe.binding,
          member: observation.member,
        };
        if (observation.side === "left") watches.push(member);
        else {
          targets.push(member);
          changed.add(probe.id);
        }
      }
    }
    inputs.set(input.id, {
      revision,
      targets,
      watches,
      changed,
      probes: [...probes.values()],
      uncertain: result.outcome === "failed" || result.outcome === "unknown",
    });
  }
  if (inputs.size) {
    const previous = await db
      .selectFrom("IndexCandidateWatch as w")
      .innerJoin("IndexCandidateProbe as p", "p.id", "w.probe")
      .select("p.targetId")
      .distinct()
      .where("w.input", "in", [...inputs.keys()])
      .where("p.targetId", "is not", null)
      .execute();
    for (const row of previous)
      if (row.targetId !== null) targetIds.add(row.targetId);
  }
  return { inputs, targetIds: [...targetIds] };
}
