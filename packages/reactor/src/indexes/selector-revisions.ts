import {
  canonicalIndexJson,
  checkIndexSelectorRevision,
  indexDigest,
  ModelIndexError,
  validateIndexSelectorProgram,
  type IndexSelectorProgram,
  type IndexSelectorRevision,
} from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../core/types.js";
import { flushIndexStorage } from "./durability.js";

export async function acceptIndexSelectorRevisions(
  database: Kysely<Database>,
  tenant: string,
  programs: readonly IndexSelectorProgram[],
  isolateConflicts = false,
): Promise<ReadonlyMap<string, ModelIndexError>> {
  const conflicts = new Map<string, ModelIndexError>();
  if (!programs.length) return conflicts;
  const candidates = programs
    .map((value) => validateIndexSelectorProgram(value))
    .sort((left, right) => left.revision - right.revision);
  const ids = new Map<string, IndexSelectorProgram["id"]>(
    candidates.map((program) => [indexDigest(program.id), program.id]),
  );
  await database.transaction().execute(async (trx) => {
    // An ID has no row to lock on its first installation. Serialize the catalog's
    // approval with other installers, independently of generation retirement.
    await sql`select pg_advisory_xact_lock(hashtext('IndexSelectorRevision'),hashtext(${tenant}))`.execute(
      trx,
    );
    const accepted = new Map<string, IndexSelectorRevision[]>();
    const keys = [...ids.keys()];
    for (let offset = 0; offset < keys.length; offset += 500) {
      const rows = await trx
        .selectFrom("IndexSelectorRevision")
        .selectAll()
        .where("tenant", "=", tenant)
        .where("selectorId", "in", keys.slice(offset, offset + 500))
        .execute();
      for (const {
        selectorId,
        identity,
        revision,
        programDigest,
        targetDigest,
        toolchainDigest,
        artifactDigest,
      } of rows) {
        const id = ids.get(selectorId);
        if (!id || identity !== canonicalIndexJson(id))
          throw new ModelIndexError(
            "REVISION",
            "Stored selector identity does not match its approved revision.",
          );
        const history = accepted.get(selectorId) ?? [];
        history.push({
          id,
          revision: Number(revision),
          programDigest,
          targetDigest,
          toolchainDigest,
          artifactDigest,
        });
        accepted.set(selectorId, history);
      }
    }
    const changes: Database["IndexSelectorRevision"][] = [];
    for (const program of candidates) {
      const {
        id,
        revision,
        programDigest,
        targetDigest,
        toolchainDigest,
        artifactDigest,
      } = program;
      const selectorId = indexDigest(id);
      const history = accepted.get(selectorId) ?? [];
      try {
        checkIndexSelectorRevision(program, history);
      } catch (error) {
        if (
          !isolateConflicts ||
          !(error instanceof ModelIndexError) ||
          error.issue !== "REVISION"
        )
          throw error;
        conflicts.set(artifactDigest, error);
        continue;
      }
      if (history.some((old) => old.artifactDigest === artifactDigest))
        continue;
      changes.push({
        tenant,
        selectorId,
        identity: canonicalIndexJson(id),
        revision: String(revision),
        programDigest,
        targetDigest,
        toolchainDigest,
        artifactDigest,
      });
      history.push(program);
      accepted.set(selectorId, history);
    }
    for (let offset = 0; offset < changes.length; offset += 500) {
      await trx
        .insertInto("IndexSelectorRevision")
        .values(changes.slice(offset, offset + 500))
        .execute();
    }
  });
  await flushIndexStorage(database);
  return conflicts;
}
