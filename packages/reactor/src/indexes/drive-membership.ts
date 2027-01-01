import {
  positionalOperations,
  type PHDocument,
} from "@powerhousedao/shared/document-model";
import { IndexQueryError, type IndexDependency } from "document-model";
import { sql, type Kysely, type RawBuilder } from "kysely";
import type { IDriveNodeSource } from "../client/drive-nodes.js";
import type { Database } from "../core/types.js";
import { delay } from "../shared/utils.js";
import { SKIPPED_DOCUMENT_MARKER } from "../read-models/types.js";
import { indexSchema } from "../storage/migrations/index-schema.js";

const legacy = "powerhouse/document-drive";
const managed = "powerhouse/reactor-drive";
const processor = "reactor-drive-node-processor";
const edgeType = "drive/child";
export const traversalLimit = 100_000;

export interface NodeRef {
  id: string;
  kind: "file" | "folder";
  parentFolder?: string | null;
}

function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

function identifier(id: unknown): id is string {
  return typeof id === "string" && id.length > 0;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function nodeRef(value: unknown): value is NodeRef {
  return (
    record(value) &&
    identifier(value.id) &&
    (value.kind === "file" || value.kind === "folder") &&
    (value.parentFolder == null || identifier(value.parentFolder))
  );
}

function nodes(value: unknown): NodeRef[] {
  if (!Array.isArray(value)) unavailable();
  if (value.length > traversalLimit) throw new IndexQueryError("INDEX_LIMIT");
  if (!value.every(nodeRef)) unavailable();
  const kinds = new Map<string, string>();
  for (const node of value) {
    const prior = kinds.get(node.id);
    if (prior && prior !== node.kind) unavailable();
    kinds.set(node.id, node.kind);
  }
  return value;
}

function identity(node: NodeRef) {
  return JSON.stringify([node.id, node.kind, node.parentFolder ?? null]);
}

function sameMembers(expected: readonly NodeRef[], actual: readonly NodeRef[]) {
  const seen = new Set(expected.map(identity));
  for (const member of actual) if (!seen.delete(identity(member))) return false;
  return seen.size === 0;
}

export function driveDependency(
  documentType: string,
  version: number,
): IndexDependency {
  if (documentType !== legacy && documentType !== managed)
    throw new IndexQueryError("INDEX_DENIED");
  return {
    alias: "$drive",
    kind: "drive-folder",
    documentType,
    version,
    paths:
      documentType === legacy
        ? [["state", "global", "nodes"]]
        : [
            ["state", "document", "folders", "folderId"],
            ["state", "document", "folders", "parentFolderId"],
            ["state", "document", "relationships", edgeType, "targetId"],
            [
              "state",
              "document",
              "relationships",
              edgeType,
              "metadata",
              "kind",
            ],
            [
              "state",
              "document",
              "relationships",
              edgeType,
              "metadata",
              "parentFolderId",
            ],
          ],
  };
}

interface Structure {
  index: number;
  skip: number;
  type: string;
  input: unknown;
  accepted: boolean;
}

function folder(value: unknown): string | null {
  if (value == null) return null;
  return identifier(value) ? value : unavailable();
}

function fromOperations(drive: string, operations: Structure[]) {
  const current = new Map<string, NodeRef>();
  const files = new Map<string, unknown>();
  for (const row of positionalOperations(operations)) {
    if (!row.accepted || row.type === "NOOP") continue;
    const { type, input } = row;
    if (!record(input)) unavailable();
    if (
      type === "ADD_RELATIONSHIP" ||
      type === "UPDATE_RELATIONSHIP" ||
      type === "REMOVE_RELATIONSHIP"
    ) {
      if (input.relationshipType !== edgeType) continue;
      if (!identifier(input.targetId) || input.sourceId !== drive)
        unavailable();
      if (type === "REMOVE_RELATIONSHIP") files.delete(input.targetId);
      else if (type === "ADD_RELATIONSHIP" || files.has(input.targetId))
        files.set(input.targetId, input.metadata);
    } else if (
      type === "ADD_FOLDER" ||
      type === "REMOVE_FOLDER" ||
      type === "UPDATE_FOLDER"
    ) {
      if (!identifier(input.folderId)) unavailable();
      if (type === "REMOVE_FOLDER") current.delete(input.folderId);
      else if (type === "ADD_FOLDER")
        current.set(input.folderId, {
          id: input.folderId,
          kind: "folder",
          parentFolder: folder(input.parentFolderId),
        });
      else if ("parentFolderId" in input) {
        const existing = current.get(input.folderId);
        if (existing?.kind === "folder")
          existing.parentFolder = folder(input.parentFolderId);
      }
    } else unavailable();
  }
  // An update replaces the metadata of an existing edge. A later repair or
  // removal supersedes malformed metadata, just as in DocumentRelationship.
  for (const [id, metadata] of files) {
    if (current.has(id) || !record(metadata) || metadata.kind !== "file")
      unavailable();
    current.set(id, {
      id,
      kind: "file",
      parentFolder: folder(metadata.parentFolderId),
    });
  }
  return current;
}

function structure(database: Kysely<Database>, drive: string, owner: string) {
  const schema = indexSchema(database);
  const view = sql.id(owner, "ViewState");
  const tree = sql.id(owner, "DriveNode");
  const operations = sql`
    select o.index,o.skip,o.action->>'type' as type,o.action->'input' as input,
      o.error is null and o."deniedReason" is null as accepted,
      o.id::text || '/' || o.xmin::text as revision
    from ${schema}."Operation" o
    where o."documentId"=${drive} and o.branch='main' and o.scope='document'
      and (o.skip>0 or o.action->>'type' in ('ADD_FOLDER','UPDATE_FOLDER','REMOVE_FOLDER','RETRACT')
        or (o.action->>'type' in ('ADD_RELATIONSHIP','REMOVE_RELATIONSHIP','UPDATE_RELATIONSHIP')
          and o.action->'input'->>'relationshipType'='drive/child'))
    limit ${traversalLimit + 1}`;
  const revision = sql<string>`jsonb_build_array(
    (select r.xmin::text from ${schema}."IndexCandidateDrive" r where id=1 and "schemaName"=${owner}),
    exists(select from ${view} where "readModelId"=${processor} and "lastOrdinal">=0),
    exists(select from ${view} where "readModelId"=${processor + SKIPPED_DOCUMENT_MARKER + drive}),
    array(select revision from (${operations}) as ops order by index),
    array(select jsonb_build_array(n.id,n.kind,n."parentFolder") from ${tree} n where "driveId"=${drive} order by n.id),
    array(select jsonb_build_array(e."targetId",e.metadata->'kind',e.metadata->'parentFolderId') from ${schema}."DocumentRelationship" e
      where e."sourceId"=${drive} and e."relationshipType"='drive/child' order by e."targetId")
  )::text`;
  const read = sql<{
    snapshot: string;
    positions: Structure[] | null;
    members: unknown;
    files: unknown;
  }>`
    select ${revision} as snapshot,
      (select jsonb_agg(ops) from (${operations}) as ops) as positions,
      (select jsonb_agg(jsonb_build_object('id',n.id,'kind',n.kind,'parentFolder',n."parentFolder"))
        from ${tree} n where n."driveId"=${drive}) as members,
      (select jsonb_agg(jsonb_build_object('id',e."targetId",'kind',e.metadata->'kind',
          'parentFolder',e.metadata->'parentFolderId'))
        from ${schema}."DocumentRelationship" e
        where e."sourceId"=${drive} and e."relationshipType"='drive/child') as files
    from ${view} v join ${schema}."IndexCandidateDrive" r on r.id=1 and r."schemaName"=${owner}
    where v."readModelId"=${processor} and v."lastOrdinal">=0
      and not exists(select from ${view} where "readModelId"=${processor + SKIPPED_DOCUMENT_MARKER + drive})`;
  return { read, revision };
}

export interface VerifiedDrive {
  members: readonly NodeRef[];
  changed?: RawBuilder<boolean>;
}

async function managedMembers(
  database: Kysely<Database>,
  drive: string,
): Promise<Required<VerifiedDrive> | undefined> {
  const registration = await database
    .selectFrom("IndexCandidateDrive")
    .select("schemaName")
    .where("id", "=", 1)
    .executeTakeFirst();
  if (!registration?.schemaName)
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  const { read, revision } = structure(
    database,
    drive,
    registration.schemaName,
  );
  const { rows } = await read.execute(database);
  const data = rows.at(0);
  if (!data) unavailable();
  const positions = data.positions ?? [];
  if (positions.length > traversalLimit)
    throw new IndexQueryError("INDEX_LIMIT");
  const current = fromOperations(drive, positions);
  const members = nodes(data.members ?? []);
  const linked = nodes(data.files ?? []);
  const files = [...current.values()].filter((item) => item.kind === "file");
  const removedFiles = new Set<string>();
  if (files.length) {
    const ids = files.map((file) => file.id);
    const removed = await database
      .selectFrom("document_purges")
      .select("documentId")
      .where(sql<boolean>`"documentId" = any(${ids}::text[])`)
      .unionAll(
        database
          .selectFrom("DocumentSnapshot")
          .select("documentId")
          .where("branch", "=", "main")
          .where("scope", "=", "header")
          .where("isDeleted", "=", true)
          .where(sql<boolean>`"documentId" = any(${ids}::text[])`),
      )
      .execute();
    for (const row of removed) {
      current.delete(row.documentId);
      removedFiles.add(row.documentId);
    }
  }
  if (
    !sameMembers([...current.values()], members) ||
    !sameMembers(
      members.filter((node) => node.kind === "file"),
      linked.filter((node) => !removedFiles.has(node.id)),
    )
  )
    return undefined;
  return { members, changed: sql<boolean>`${revision} <> ${data.snapshot}` };
}

export async function driveMembers(
  database: Kysely<Database>,
  document: PHDocument,
  source: IDriveNodeSource | undefined,
  signal: AbortSignal,
): Promise<VerifiedDrive> {
  const { id, branch, documentType } = document.header;
  if (source) {
    const descriptor: unknown = source.indexSource;
    if (
      !record(descriptor) ||
      descriptor.kind !== "drive-folder" ||
      descriptor.version !== 1 ||
      descriptor.branch !== branch
    )
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  }
  const agrees = async (members: readonly NodeRef[]) => {
    if (!source) return true;
    const supplied = await source.listAll(id, signal);
    signal.throwIfAborted();
    if (supplied.some((row) => row.driveId !== id)) unavailable();
    return sameMembers(members, nodes(supplied));
  };
  if (documentType === legacy) {
    const global: unknown =
      "global" in document.state ? document.state.global : undefined;
    if (!record(global)) unavailable();
    const members = nodes(global.nodes);
    if (!(await agrees(members))) unavailable();
    return { members };
  }
  if (!source || branch !== "main")
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");

  // The operation, relationship and node views commit independently. A live
  // read can run between commits even when triggered by an unrelated drive.
  for (const pause of [0, 8, 32, 128]) {
    if (pause) await delay(pause);
    signal.throwIfAborted();
    const verified = await managedMembers(database, id);
    if (!verified) continue;
    if (await agrees(verified.members)) return verified;
    const { rows } = await sql<{
      changed: boolean;
    }>`select ${verified.changed} as changed`.execute(database);
    if (!rows[0]?.changed) unavailable();
  }
  return unavailable();
}
