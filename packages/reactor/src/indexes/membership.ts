import { positionalOperations } from "@powerhousedao/shared/document-model";
import {
  indexDigest,
  IndexQueryError,
  type IndexDependency,
} from "document-model";
import { sql, type Kysely, type RawBuilder } from "kysely";
import type { Database } from "../core/types.js";
import { indexSchema } from "../storage/migrations/index-schema.js";
import type { IndexReadAccess } from "./types.js";
import { traversalLimit } from "./drive-membership.js";

function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

interface ParentRow {
  target: string;
  source: string;
  index: number;
  skip: number;
  kind: string | null;
  version: string;
}

function parentRows(database: Kysely<Database>, targets: readonly string[]) {
  const schema = indexSchema(database);
  return sql<ParentRow>`
    with edges as (
      select t.target, o."documentId" as source, o.index, o.skip,
        case when o.error is not null or o."deniedReason" is not null then null
             when o.action->'input'->>'sourceId' = o."documentId" then o.action->>'type'
             else 'invalid' end as kind,
        o.id::text || '/' || o.xmin::text as version
      from unnest(${targets}::text[]) t(target)
      join ${schema}."Operation" o on md5(o.action->'input'->>'targetId') = md5(t.target)
        and o.action->'input'->>'targetId'=t.target
      where o.scope='document' and o.branch='main'
        and o.action->>'type' in ('ADD_RELATIONSHIP','REMOVE_RELATIONSHIP')
        and o.action->'input'->>'relationshipType'='child'
    )
    select * from edges
    union all
    select e.target,e.source,o.index,o.skip,
      case when o.action->>'type'='RETRACT' and o.error is null and o."deniedReason" is null
        then 'invalid' end,
      o.id::text || '/' || o.xmin::text
    from (select distinct target,source from edges) e
    join ${schema}."Operation" o on o."documentId"=e.source and o.branch='main' and o.scope='document'
    where (o.skip>0 or o.action->>'type'='RETRACT')
      and not exists(select from edges a where a.source=e.source and a.target=e.target and a.index=o.index)
    union all
    select p."targetId",p."sourceId",-1,0,'invalid',p.id
    from ${schema}."DocumentRelationship" p
    where p."relationshipType"='child' and p."targetId"=any(${targets}::text[])
      and not exists(select from edges a where a.source=p."sourceId" and a.target=p."targetId")
    limit ${traversalLimit + 1}
  `;
}

export class MembershipEvidence {
  private readonly drives = new Map<string, RawBuilder<boolean>>();
  private edges = 0;
  private readonly consulted = new Map<IndexDependency, Set<string>>();
  private readonly grants = new Set<string>();
  private readonly parents = new Map<string, string[]>();
  private readonly versions = new Map<string, string[]>();

  constructor(
    private readonly database: Kysely<Database>,
    private readonly branch: string,
    private readonly signal: AbortSignal,
  ) {}

  async authorize(
    access: IndexReadAccess,
    id: string,
    dependency: IndexDependency,
  ) {
    let active = true;
    let result: Promise<readonly string[]> | undefined;
    try {
      const permitted = await access.authorize(
        id,
        this.branch,
        dependency,
        () => {
          if (!active) throw new IndexQueryError("INDEX_DENIED");
          return (result ??= this.ancestors(id));
        },
      );
      if (permitted === true && result) {
        await result;
        const ids = this.consulted.get(dependency) ?? new Set<string>();
        ids.add(id);
        this.consulted.set(dependency, ids);
      }
      return permitted;
    } finally {
      active = false;
    }
  }

  grant(id: string, dependency: IndexDependency) {
    if (this.consulted.get(dependency)?.has(id)) this.grants.add(id);
  }

  inheritance() {
    if (!this.grants.size) return;
    const documents = new Set<string>();
    const targets = new Set(this.grants);
    const edges: [string, string[]][] = [];
    for (const id of targets) {
      const parents = this.parents.get(id);
      if (!parents) unavailable();
      for (const source of parents) {
        documents.add(source);
        targets.add(source);
      }
      edges.push([id, [...parents].sort()]);
    }
    edges.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return { documents, digest: indexDigest(edges) };
  }

  trackDrive(drive: string, changed: RawBuilder<boolean>) {
    if (!this.drives.has(drive)) this.drives.set(drive, changed);
  }

  changes() {
    const conditions = [this.parentsChanged(), ...this.drives.values()];
    return sql<boolean>`(${sql.join(conditions, sql` or `)})`;
  }

  private parentsChanged() {
    if (!this.versions.size) return sql<boolean>`false`;
    const entries = [...this.versions].map(([target, revisions]) => ({
      target,
      revisions,
    }));
    const rows = parentRows(this.database, [...this.versions.keys()]);
    return sql<boolean>`exists(
      with observed as (
        select target, revisions from jsonb_to_recordset(${JSON.stringify(entries)}::jsonb)
          as old(target text, revisions text[])
      ), current as (
        select target, array_agg(version order by version collate "C") as revisions
        from (${rows}) as evidence group by target
      )
      select from observed left join current using (target)
      where observed.revisions<>coalesce(current.revisions,array[]::text[])
    )`;
  }

  private async ancestors(id: string): Promise<readonly string[]> {
    if (this.branch !== "main")
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    const seen = new Set([id]);
    let pending = [id];
    while (pending.length) {
      this.signal.throwIfAborted();
      const needed = pending.filter((target) => !this.parents.has(target));
      if (needed.length) await this.load(needed);
      const next: string[] = [];
      for (const target of pending) {
        for (const source of this.parents.get(target) ?? []) {
          if (seen.has(source)) continue;
          if (seen.size >= traversalLimit)
            throw new IndexQueryError("INDEX_LIMIT");
          seen.add(source);
          next.push(source);
        }
      }
      pending = next;
    }
    seen.delete(id);
    return Object.freeze([...seen]);
  }

  private async load(targets: string[]) {
    const { rows } = await parentRows(this.database, targets).execute(
      this.database,
    );
    if (rows.length > traversalLimit) throw new IndexQueryError("INDEX_LIMIT");
    if (rows.some((row) => !row.source || row.kind === "invalid"))
      unavailable();
    const streams = new Map<string, ParentRow[]>();
    const needed = targets.filter((target) => !this.parents.has(target));
    if (this.parents.size + needed.length > traversalLimit)
      throw new IndexQueryError("INDEX_LIMIT");
    const incoming = new Set(needed);
    for (const target of needed) {
      this.parents.set(target, []);
      this.versions.set(target, []);
    }
    for (const row of rows) {
      if (!incoming.has(row.target)) continue;
      if (++this.edges > traversalLimit)
        throw new IndexQueryError("INDEX_LIMIT");
      this.versions.get(row.target)!.push(row.version);
      const key = JSON.stringify([row.target, row.source]);
      const stream = streams.get(key) ?? [];
      stream.push(row);
      streams.set(key, stream);
    }
    for (const target of needed) this.versions.get(target)!.sort();
    for (const stream of streams.values()) {
      const latest = positionalOperations(stream).findLast(
        (row) => row.kind !== null,
      );
      if (latest?.kind === "ADD_RELATIONSHIP")
        this.parents.get(latest.target)!.push(latest.source);
    }
  }
}
