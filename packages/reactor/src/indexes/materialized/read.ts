import {
  effectiveIndexLimits,
  hasIndexCandidates,
  IndexCandidateProjection,
  type IndexCandidateLink,
  type IndexContribution,
  type IndexHandle,
  type IndexLimits,
} from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../../core/types.js";

function evidenceLimit(
  rows: Readonly<Record<string, readonly IndexContribution[]>>,
  maxRows: number,
) {
  const sources = Object.values(rows);
  const count = sources.reduce((total, source) => total + source.length, 0);
  if (count > maxRows) return 0;
  return Math.min(1_000_000, count * (sources.length - 1));
}

export async function readIndexCandidates(
  db: Kysely<Database>,
  handle: IndexHandle,
  generation: string,
  branch: string,
  rows: Readonly<Record<string, readonly IndexContribution[]>>,
  host?: Partial<IndexLimits>,
): Promise<IndexCandidateProjection | undefined> {
  if (!hasIndexCandidates(handle)) return;
  const limit = evidenceLimit(rows, effectiveIndexLimits(handle, host).maxRows);
  if (!limit) return;
  const links: IndexCandidateLink[] = [];
  for (const [alias, contributions] of Object.entries(rows)) {
    if (!contributions.length) continue;
    const documents = [...new Set(contributions.map((row) => row.documentId))];
    const visible = sql<boolean>`i."documentId" = any(${documents}::text[])`;
    const watches = await db
      .selectFrom("IndexCandidateInput as i")
      .leftJoin("IndexInput as origin", "origin.id", "i.source")
      .innerJoin("IndexCandidateWatch as w", "i.id", "w.input")
      .innerJoin("IndexCandidateProbe as p", "p.id", "w.probe")
      .select(["w.member", "w.binding", "p.lookup", "w.positive"])
      .where("i.generation", "=", generation)
      .where("i.branch", "=", branch)
      .where("i.alias", "=", alias)
      .where(visible)
      .where("i.pending", "=", false)
      .where(
        sql<boolean>`(i.source is null or (origin.revision=i.revision and origin.outcome='published'))`,
      )
      .where(sql<boolean>`w.revision=coalesce(i.receipt,i.revision)`)
      .whereRef("w.observed", "=", "p.revision")
      .whereRef("p.binding", "=", "w.binding")
      .where("p.generation", "=", generation)
      .where("p.branch", "=", branch)
      .where("p.purging", "=", false)
      .limit(limit - links.length + 1)
      .execute();
    if (watches.length + links.length > limit) return;
    for (const row of watches) links.push({ ...row, side: "left" });
    const targets = await db
      .selectFrom("IndexCandidateInput as i")
      .leftJoin("IndexInput as origin", "origin.id", "i.source")
      .innerJoin("IndexCandidateTarget as t", "i.id", "t.input")
      .innerJoin("IndexCandidateProbe as p", "p.id", "t.probe")
      .select(["t.member", "t.binding", "p.lookup"])
      .where("i.generation", "=", generation)
      .where("i.branch", "=", branch)
      .where("i.alias", "=", alias)
      .where(visible)
      .where("i.pending", "=", false)
      .where(
        sql<boolean>`(i.source is null or (origin.revision=i.revision and origin.outcome='published'))`,
      )
      .where(sql<boolean>`t.revision=coalesce(i.receipt,i.revision)`)
      .whereRef("p.binding", "=", "t.binding")
      .where("p.generation", "=", generation)
      .where("p.branch", "=", branch)
      .where("p.purging", "=", false)
      .limit(limit - links.length + 1)
      .execute();
    if (targets.length + links.length > limit) return;
    for (const row of targets) links.push({ ...row, side: "right" });
  }
  if (!links.length) return;
  return new IndexCandidateProjection(handle, rows, links);
}
