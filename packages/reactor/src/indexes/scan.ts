import {
  compareIndexHits,
  IndexQueryError,
  matchesIndexQuery,
  type IndexDependency,
  type IndexHandle,
  type IndexHit,
  type NormalizedIndexQuery,
} from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import { limitStatement, remaining } from "./deadline.js";
import type { IndexVisibility } from "./access.js";
import { captureIndexCut, IndexReadSuperseded } from "./cuts.js";
import { rowKey, seekBounds } from "./keys.js";
import { evaluateInput, requiredScopes } from "./projection.js";
import { sourceVersion } from "./provenance.js";
import type { IndexProbeTarget } from "./probe.js";
import type { IndexInput } from "./schema.js";

export interface Candidate {
  readonly documentId: string;
  readonly dependency: IndexDependency;
  readonly entry?: string;
  readonly sortKey?: Uint8Array;
  readonly failure?: string;
  readonly unknown?: boolean;
}

interface Projection {
  input: IndexInput;
  pending?: IndexDependency;
  refused?: boolean;
  snapshots: Parameters<typeof evaluateInput>[2];
}
export interface IndexProbeEvidence {
  readonly target: IndexProbeTarget;
  readonly observed?: Pick<
    IndexInput,
    "id" | "revision" | "outcome" | "failure"
  >;
}

interface Scan {
  readonly probe?: IndexProbeTarget;
  readonly visibility: IndexVisibility;
  readonly generation: string;
  readonly after?: IndexHit;
  readonly owns: (documentId: string, dependency: IndexDependency) => boolean;
}

function dependency(
  handle: IndexHandle,
  input: Pick<IndexInput, "alias" | "version" | "documentType">,
) {
  return handle.dependencies.find(
    (dep) =>
      dep.alias === input.alias &&
      dep.version === input.version &&
      dep.documentType === input.documentType,
  );
}

function ownedDependency(
  scan: Scan,
  row: Pick<IndexInput, "alias" | "version" | "documentType" | "documentId">,
) {
  const handle = scan.visibility.plan.handle;
  const source = dependency(handle, row);
  if (source) return scan.owns(row.documentId, source) ? source : undefined;
  const possible = handle.dependencies.filter((dep) => dep.alias === row.alias);
  if (
    !possible.length ||
    possible.some((dep) => scan.owns(row.documentId, dep))
  )
    throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export function matches(
  handle: IndexHandle,
  hit: IndexHit,
  q: NormalizedIndexQuery,
  after?: IndexHit,
) {
  return (
    matchesIndexQuery(handle, hit, q) &&
    (!after ||
      compareIndexHits(handle, hit, after) * (q.direction === "asc" ? 1 : -1) >
        0)
  );
}

function published(db: Kysely<Database>, { generation, visibility }: Scan) {
  return db
    .selectFrom("IndexEntry as e")
    .innerJoin("IndexInput as s", "s.id", "e.input")
    .select([
      "s.documentId",
      "s.alias",
      "s.documentType",
      "s.version",
      "e.entry",
    ])
    .where("e.generation", "=", generation)
    .where("e.branch", "=", visibility.query.branch)
    .where("s.outcome", "=", "published");
}

async function* ordered(
  db: Kysely<Database>,
  scan: Scan,
  previous?: Uint8Array,
) {
  const { visibility, after } = scan;
  const {
    query,
    signal,
    plan: { handle },
  } = visibility;
  const windows = seekBounds(handle, query);
  if (!windows.length) return;
  const prefix = sql<Uint8Array>`substring("e"."sortKey" from 1 for 1024)`;
  const select = published(db, scan)
    .select("e.sortKey")
    .where((eb) =>
      eb.or(
        windows.map(({ start, end }) =>
          eb.and([
            ...(start
              ? [
                  eb(prefix, ">=", start.slice(0, 1024)),
                  eb("e.sortKey", ">=", start),
                ]
              : []),
            ...(end
              ? [
                  eb(prefix, "<=", end.slice(0, 1024)),
                  eb("e.sortKey", "<", end),
                ]
              : []),
          ]),
        ),
      ),
    )
    .orderBy(prefix, query.direction)
    .orderBy("e.sortKey", query.direction);
  let seek = previous ?? (after ? rowKey(handle, after) : undefined);
  const asc = query.direction === "asc";
  const size = Math.min(128, Math.max(16, query.limit + 1));
  for (;;) {
    remaining(signal);
    const next = seek
      ? select
          .where(prefix, asc ? ">=" : "<=", seek.slice(0, 1024))
          .where("e.sortKey", asc ? ">" : "<", seek)
      : select;
    const batch = await next.limit(size).execute();
    if (!batch.length) return;
    seek = batch[batch.length - 1].sortKey;
    const candidates: Candidate[] = [];
    for (const row of batch) {
      const source = ownedDependency(scan, row);
      if (!source) continue;
      candidates.push({
        documentId: row.documentId,
        dependency: source,
        entry: row.entry,
        sortKey: row.sortKey,
      });
    }
    yield { candidates, seek, exhausted: batch.length < size };
    if (batch.length < size) return;
  }
}

async function packageInputs(trx: Transaction<Database>, scan: Scan) {
  const {
    visibility: { signal },
  } = scan;
  const result: Candidate[] = [];
  const select = published(trx, scan)
    .select(["e.input", "e.position"])
    .orderBy("e.input")
    .orderBy("e.position");
  let cursor: { input: string; position: number } | undefined;
  for (;;) {
    remaining(signal);
    const next = cursor
      ? select.where(
          sql<boolean>`(e.input,e.position) > (${cursor.input},${cursor.position})`,
        )
      : select;
    const rows = await next.limit(256).execute();
    for (const row of rows) {
      const source = ownedDependency(scan, row);
      if (!source) continue;
      result.push({
        documentId: row.documentId,
        dependency: source,
        entry: row.entry,
      });
    }
    if (rows.length < 256) return result;
    cursor = rows[rows.length - 1];
  }
}

interface PendingCheck {
  readonly documentId: string;
  readonly dependency: IndexDependency;
  readonly key: string;
}

async function unsettled(
  trx: Transaction<Database>,
  scan: Scan,
  decisions: ReadonlyMap<string, boolean>,
) {
  const {
    generation,
    visibility: {
      plan: { handle },
      query,
      signal,
    },
  } = scan;
  let observed: IndexProbeEvidence["observed"];
  const projections: Projection[] = [];
  const checks: PendingCheck[] = [];
  const select = trx
    .selectFrom("IndexInput as i")
    .leftJoin("DocumentSnapshot as d", (join) =>
      join
        .onRef("i.documentId", "=", "d.documentId")
        .onRef("i.branch", "=", "d.branch")
        .on("d.scope", "=", "document")
        .on("i.outcome", "=", "pending"),
    )
    .selectAll("i")
    .select([
      "d.documentType as producer",
      sql<unknown>`d.content->'version'`.as("producerVersion"),
    ])
    .where("i.generation", "=", generation)
    .where("i.branch", "=", query.branch)
    .where("i.outcome", "in", ["pending", "unknown", "failed"])
    .orderBy("i.id");
  const targeted = scan.probe
    ? select
        .where("i.documentId", "=", scan.probe.documentId)
        .where("i.alias", "=", scan.probe.alias)
    : select;
  const scopes = [
    ...new Set([
      "header",
      "document",
      ...handle.dependencies.flatMap(requiredScopes),
    ]),
  ];
  let cursor = "";
  for (;;) {
    remaining(signal);
    const batch = await targeted.where("i.id", ">", cursor).limit(64).execute();
    const page: Projection[] = [];
    for (const { producer, producerVersion, ...input } of batch) {
      const { alias, revision, documentId } = input;
      if (scan.probe)
        observed = {
          id: input.id,
          revision,
          outcome: input.outcome,
          failure: input.failure,
        };
      const pending =
        input.outcome === "pending" && producer
          ? dependency(handle, {
              alias,
              documentType: producer,
              version: sourceVersion({ version: producerVersion }),
            })
          : undefined;
      if (scan.probe && input.outcome === "pending" && !pending) continue;
      const possible = pending
        ? [pending]
        : handle.dependencies.filter((dep) => dep.alias === alias);
      if (!possible.some((dep) => scan.owns(documentId, dep))) continue;
      let refused = false;
      if (pending) {
        const key = JSON.stringify([
          input.id,
          revision,
          documentId,
          alias,
          pending.documentType,
          pending.version,
        ]);
        const allowed = decisions.get(key);
        if (allowed === undefined)
          checks.push({ documentId, dependency: pending, key });
        refused = allowed === false;
      }
      page.push({ input, pending, refused, snapshots: [] });
    }
    if (!checks.length) {
      const ids = page
        .filter((row) => row.input.outcome === "pending" && !row.refused)
        .map((row) => row.input.documentId);
      const snapshots = ids.length
        ? await trx
            .selectFrom("DocumentSnapshot")
            .select([
              "documentId",
              "documentType",
              "scope",
              "content",
              "metadata",
              "branch",
              "isDeleted",
            ])
            .where("documentId", "in", ids)
            .where("branch", "=", query.branch)
            .where("scope", "in", scopes)
            .execute()
        : [];
      for (const item of page) {
        if (item.input.outcome === "pending" && !item.refused)
          item.snapshots = snapshots.filter(
            (row) => row.documentId === item.input.documentId,
          );
        projections.push(item);
      }
    }
    if (batch.length < 64) return { checks, projections, observed };
    cursor = batch[batch.length - 1].id;
  }
}

async function recordPermissions(
  visibility: IndexVisibility,
  checks: readonly PendingCheck[],
  decisions: Map<string, boolean>,
) {
  for (let i = 0; i < checks.length; i += 64) {
    const page = checks.slice(i, i + 64);
    await visibility.prefetch(page);
    for (const row of page) {
      decisions.set(
        row.key,
        await visibility.permits(row.documentId, row.dependency, "known"),
      );
    }
  }
}

async function overlay(
  scan: Scan,
  projections: readonly Projection[],
  found: Candidate[],
) {
  const { signal, plan } = scan.visibility;
  for (const { input, snapshots, pending, refused } of projections) {
    remaining(signal);
    const { documentId } = input;
    if (
      pending &&
      (refused ||
        !(await scan.visibility.permits(documentId, pending, "known")))
    ) {
      found.push({ documentId, dependency: pending });
      continue;
    }
    const receipt =
      input.outcome === "pending"
        ? await evaluateInput(plan, input, snapshots, signal)
        : {
            outcome: input.outcome,
            cause: input.failure,
            dependency: dependency(plan.handle, input),
          };
    if (receipt.outcome === "empty") continue;
    if (scan.probe) {
      // A probe names one source. Never attribute an unresolved failure to
      // another version or copy every projected entry into the explanation.
      if (receipt.dependency)
        found.push({
          documentId,
          dependency: receipt.dependency,
          ...(receipt.outcome === "failed" &&
            receipt.cause && { failure: receipt.cause }),
        });
      continue;
    }
    if (
      receipt.outcome === "published" &&
      receipt.dependency &&
      "entries" in receipt
    ) {
      for (const entry of receipt.entries ?? [])
        found.push({
          documentId,
          dependency: receipt.dependency,
          entry: entry.entry,
          sortKey: entry.sortKey,
        });
      continue;
    }
    const applicable = receipt.dependency
      ? [receipt.dependency]
      : plan.handle.dependencies.filter((d) => d.alias === input.alias);
    for (const source of applicable) {
      found.push({
        documentId,
        dependency: source,
        ...(receipt.outcome === "unknown"
          ? { unknown: true }
          : { failure: receipt.cause ?? "PH-DM-INDEX-INPUT" }),
      });
    }
  }
}

// Authorization may call into the same single-connection store. Keep it and
// selector execution outside the snapshot. Only the final transaction supplies
// returned data. Earlier seeks discover exclusions, rechecked at release.
export async function readCandidates(scan: Scan, livePage: boolean) {
  const { generation, visibility } = scan;
  const { context, plan, query, signal } = visibility;
  const db = context.store.database;
  const denied = new Map<string, Candidate>();
  const decisions = new Map<string, boolean>();
  const target = livePage && !query.snapshot ? query.limit + 1 : Infinity;
  const model = plan.handle.source === "model";
  const countVisible = async (candidates: readonly Candidate[]) => {
    await visibility.prefetch(candidates);
    let count = 0;
    for (const c of candidates) {
      if (await visibility.permits(c.documentId, c.dependency, "known"))
        count++;
      else
        denied.set(c.documentId, {
          documentId: c.documentId,
          dependency: c.dependency,
        });
    }
    return count;
  };
  for (;;) {
    remaining(signal);
    const { cut, found, sparse, resume } = await db
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (trx) => {
        await limitStatement(trx, signal);
        const cut = query.snapshot
          ? await captureIndexCut(trx, plan.limits?.snapshotLifetimeMs)
          : undefined;
        const active = await trx
          .selectFrom("IndexCatalog")
          .select("generation")
          .where("generation", "=", generation)
          .where("status", "=", "active")
          .where("binding", "=", plan.binding)
          .executeTakeFirst();
        if (!active)
          throw query.cursor
            ? new IndexQueryError("INDEX_CURSOR_STALE")
            : new IndexReadSuperseded();
        const sparse = await unsettled(trx, scan, decisions);
        const found: Candidate[] = [];
        if (scan.probe || sparse.checks.length)
          return { cut, found, sparse, resume: undefined };
        if (!model)
          return {
            cut,
            found: await packageInputs(trx, scan),
            sparse,
            resume: undefined,
          };
        let resume: Uint8Array | undefined;
        for await (const batch of ordered(trx, scan)) {
          for (const c of batch.candidates)
            if (!denied.has(c.documentId)) found.push(c);
          if (found.length >= target) {
            if (!batch.exhausted) resume = batch.seek;
            break;
          }
        }
        return { cut, found, sparse, resume };
      });
    if (sparse.checks.length) {
      await recordPermissions(visibility, sparse.checks, decisions);
      continue;
    }
    if (resume) {
      let visible = await countVisible(found);
      if (visible < target) {
        for await (const batch of ordered(db, scan, resume)) {
          visible += await countVisible(batch.candidates);
          if (visible >= target) break;
        }
        continue;
      }
    }
    await overlay(scan, sparse.projections, found);
    for (const candidate of denied.values()) found.push(candidate);
    const probe = scan.probe
      ? { target: scan.probe, observed: sparse.observed }
      : undefined;
    return { cut, found, probe };
  }
}
