import {
  canonicalIndexJson,
  indexDigest,
  type IndexContribution,
  type PackageIndexPlan,
} from "document-model";
import { sql, type Kysely } from "kysely";
import type { Database } from "../../core/types.js";
import type { CandidateRow } from "./schema.js";

type Values = Readonly<Record<string, unknown>>;
interface Projection {
  readonly outcome: "failed" | "published" | "empty" | "unknown";
  readonly entries?: readonly { entry: string }[];
}

const failed: Projection = { outcome: "failed" };
const empty: Projection = { outcome: "empty" };
const unknownSource: Projection = { outcome: "unknown" };

function record(value: unknown): value is Values {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fields(encoded: string): Values | undefined {
  try {
    const value: unknown = JSON.parse(encoded);
    return record(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function entry(input: CandidateRow, columns: Values, itemId?: string) {
  const contribution: IndexContribution = {
    documentId: input.documentId,
    branch: input.branch,
    columns,
    ...(itemId !== undefined && { itemId }),
  };
  return { entry: canonicalIndexJson(contribution) };
}

function projectedEntry(
  plan: PackageIndexPlan,
  input: CandidateRow,
  values: Values,
  itemId: string,
) {
  const selected = plan.columns[input.alias].map(
    (name): readonly [string, unknown] => [
      name,
      name === "$id"
        ? input.documentId
        : name === "$itemId"
          ? itemId
          : (values[name] ?? null),
    ],
  );
  return entry(input, Object.fromEntries(selected), itemId);
}

function output(entries: { entry: string }[]): Projection {
  return entries.length ? { outcome: "published", entries } : empty;
}

async function events(
  db: Kysely<Database>,
  plan: PackageIndexPlan,
  input: CandidateRow,
  cap: number,
): Promise<Projection> {
  const { alias, generation, documentId, branch } = input;
  const source = plan.sources[alias][0];
  if (source.kind !== "operations") return unknownSource;
  const { scope } = source;
  const rows = await db
    .selectFrom("IndexHistoryStream as s")
    .innerJoin("IndexHistoryEvent as e", "s.id", "e.stream")
    .select([
      "e.logicalId",
      "e.disposition",
      "e.occurrence",
      "e.projected",
      "e.position",
    ])
    .where("s.generation", "=", generation)
    .where("s.alias", "=", alias)
    .where("s.branch", "=", branch)
    .where("s.documentId", "=", documentId)
    .where("s.scope", "=", scope)
    .orderBy("e.position")
    .limit(cap + 1)
    .execute();
  if (rows.length > cap) return failed;
  const copies = new Map<string, number>();
  const entries: { entry: string }[] = [];
  for (const [position, event] of rows.entries()) {
    if (event.position !== position) return unknownSource;
    const copy = copies.get(event.logicalId) ?? 0;
    if (event.disposition === "applied") copies.set(event.logicalId, copy + 1);
    if (event.projected === null) continue;
    const columns = fields(event.projected);
    if (!columns) return failed;
    const itemId =
      source.history === "recorded"
        ? event.occurrence
        : indexDigest([documentId, branch, scope, event.logicalId, copy]);
    entries.push(projectedEntry(plan, input, columns, itemId));
  }
  return output(entries);
}

async function facts(
  db: Kysely<Database>,
  plan: PackageIndexPlan,
  input: CandidateRow,
  cap: number,
): Promise<Projection> {
  const { alias, generation, documentId, branch } = input;
  const source = plan.sources[alias][0];
  if (source.kind !== "external") return unknownSource;
  const rows = await db
    .selectFrom("IndexFactCursor as c")
    .innerJoin("IndexFact as f", "c.id", "f.cursor")
    .select(["f.fields", "f.factId"])
    .where("c.generation", "=", generation)
    .where("c.alias", "=", alias)
    .where("c.branch", "=", branch)
    .where("f.documentId", "=", documentId)
    .where("f.fields", "is not", null)
    .orderBy("f.factId")
    .limit(cap + 1)
    .execute();
  if (rows.length > cap) return failed;
  const entries: { entry: string }[] = [];
  for (const row of rows) {
    const columns = row.fields && fields(row.fields);
    if (!columns) return failed;
    const itemId = indexDigest([
      source.adapter,
      source.adapterVersion,
      documentId,
      branch,
      row.factId,
    ]);
    entries.push(projectedEntry(plan, input, columns, itemId));
  }
  return output(entries);
}

async function folders(
  db: Kysely<Database>,
  input: CandidateRow,
  cap: number,
): Promise<Projection> {
  const { branch, documentId } = input;
  const snapshots = await db
    .selectFrom("DocumentSnapshot")
    .select(["scope", "content", "isDeleted", "documentType"])
    .where("documentId", "=", documentId)
    .where("branch", "=", branch)
    .where("scope", "in", ["header", "document", "global"])
    .execute();
  if (!snapshots.length || snapshots.some((s) => s.isDeleted)) return empty;
  const header = snapshots.find((s) => s.scope === "header");
  if (!header) return unknownSource;
  const processor =
    branch === "main"
      ? await db
          .selectFrom("IndexCandidateDrive")
          .select("schemaName")
          .where("id", "=", 1)
          .executeTakeFirst()
      : undefined;
  if (processor?.schemaName) {
    const table = sql.id(processor.schemaName, "DriveNode");
    const { rows } = await sql<{
      id: string;
    }>`select id from ${table} where "driveId"=${documentId}
      and kind='folder' order by id limit ${cap + 1}`.execute(db);
    if (rows.length > cap) return failed;
    return output(rows.map((row) => entry(input, { nodeId: row.id })));
  }
  if (header.documentType !== "powerhouse/document-drive") return unknownSource;
  const state: unknown = snapshots.find((s) => s.scope === "global")?.content;
  if (!record(state) || !Array.isArray(state.nodes)) return unknownSource;
  const ids = new Set<string>();
  for (const node of state.nodes as readonly unknown[]) {
    if (!record(node) || typeof node.id !== "string" || !node.id) return failed;
    if (node.kind === "folder") ids.add(node.id);
    else if (node.kind !== "file") return failed;
    if (ids.size > cap) return failed;
  }
  return output([...ids].sort().map((nodeId) => entry(input, { nodeId })));
}

export async function projectFeed(
  db: Kysely<Database>,
  plan: PackageIndexPlan,
  input: CandidateRow,
  cap: number,
  maxBytes: number,
): Promise<Projection> {
  const result =
    input.kind === "operations"
      ? await events(db, plan, input, cap)
      : input.kind === "external"
        ? await facts(db, plan, input, cap)
        : input.kind === "drive-folder"
          ? await folders(db, input, cap)
          : unknownSource;
  let bytes = 0;
  const encoder = new TextEncoder();
  for (const row of result.entries ?? []) {
    bytes += encoder.encode(row.entry).length;
    if (bytes > maxBytes) return failed;
  }
  return result;
}
