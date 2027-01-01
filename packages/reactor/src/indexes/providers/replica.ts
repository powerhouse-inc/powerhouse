import {
  canonicalIndexJson,
  evaluatePackageIndex,
  indexDigest,
  IndexQueryError,
  type IndexContribution,
  type IndexHandle,
  type IndexScalar,
} from "document-model";
import type { Kysely, Transaction } from "kysely";
import {
  checkSignal,
  providerLayout,
  providerStatistics,
  unavailable,
  verifySnapshot,
} from "./contract.js";
import type {
  IndexProviderAdapter,
  IndexProviderCapabilities,
  IndexProviderMatch,
  IndexProviderMutation,
  IndexProviderProof,
  IndexProviderResponse,
  IndexProviderSearch,
  IndexProviderSnapshot,
  IndexProviderValues,
} from "./types.js";

interface Replica {
  endpoint: string;
  location: string;
  planDigest: string;
  incarnation: string;
  replica: string;
  serving: boolean;
}

interface StoredResource {
  resource: string;
  revision: number;
  payload: string | null;
  expiresAt: Date | null;
}

export interface IndexProviderReplicaDatabase {
  ProviderReplica: Replica;
  ProviderObject: StoredResource;
}

export interface IndexProviderReplicaOptions {
  readonly endpoint: string;
  readonly location: string;
  readonly authenticated: boolean;
  readonly confidential: boolean;
  readonly retentionMs: number;
  readonly restoreHorizonMs: number;
  readonly maxResources: number;
  readonly maxBytes: number;
}

type ReplicaTransaction = Transaction<IndexProviderReplicaDatabase>;

function size(value: unknown) {
  return new TextEncoder().encode(canonicalIndexJson(value)).length;
}

function scalar(value: unknown): value is IndexScalar {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value)) ||
    value === null
  );
}

function validValues(
  values: unknown,
  width: number,
): values is IndexProviderValues {
  return (
    Array.isArray(values) &&
    values.length > 0 &&
    values.every(
      (row: unknown) =>
        Array.isArray(row) && row.length === width && row.every(scalar),
    )
  );
}

function decode(payload: string, width: number): IndexProviderValues {
  const values: unknown = JSON.parse(payload);
  if (!validValues(values, width)) unavailable();
  return values;
}

export class KyselyIndexProviderAdapter implements IndexProviderAdapter {
  readonly capabilities: IndexProviderCapabilities;
  private readonly layout: ReturnType<typeof providerLayout>;

  constructor(
    private readonly database: Kysely<IndexProviderReplicaDatabase>,
    handle: IndexHandle,
    options: IndexProviderReplicaOptions,
  ) {
    this.layout = providerLayout(handle);
    this.capabilities = Object.freeze({
      ...options,
      planDigest: handle.planDigest,
      semantics: "exact-visible-v1",
      deletion: "fenced",
      quarantinedRestore: true,
      requestOnly: true,
    });
  }

  async provision() {
    const { endpoint, location, planDigest } = this.capabilities;
    await this.database.transaction().execute(async (trx) => {
      await trx.schema
        .createTable("ProviderReplica")
        .addColumn("endpoint", "text", (c) => c.primaryKey())
        .addColumn("location", "text", (c) => c.notNull())
        .addColumn("planDigest", "text", (c) => c.notNull())
        .addColumn("incarnation", "text", (c) => c.notNull())
        .addColumn("replica", "text", (c) => c.notNull())
        .addColumn("serving", "boolean", (c) => c.notNull())
        .execute();
      await trx.schema
        .createTable("ProviderObject")
        .addColumn("resource", "text", (c) => c.primaryKey())
        .addColumn("revision", "integer", (c) => c.notNull())
        .addColumn("payload", "text")
        .addColumn("expiresAt", "timestamptz")
        .execute();
      await trx.schema
        .createIndex("provider_object_expiry")
        .on("ProviderObject")
        .column("expiresAt")
        .execute();
      await trx
        .insertInto("ProviderReplica")
        .values({
          endpoint,
          location,
          planDigest,
          incarnation: crypto.randomUUID(),
          replica: crypto.randomUUID(),
          serving: false,
        })
        .execute();
    });
  }

  async quarantine() {
    const { endpoint } = this.capabilities;
    return this.database
      .updateTable("ProviderReplica")
      .set({
        incarnation: crypto.randomUUID(),
        replica: crypto.randomUUID(),
        serving: false,
      })
      .where("endpoint", "=", endpoint)
      .returning(["incarnation", "replica"])
      .executeTakeFirstOrThrow();
  }

  async activate(incarnation: string, replica: string, signal: AbortSignal) {
    checkSignal(signal);
    const result = await this.database
      .updateTable("ProviderReplica")
      .set({ serving: true })
      .where("endpoint", "=", this.capabilities.endpoint)
      .where("incarnation", "=", incarnation)
      .where("replica", "=", replica)
      .executeTakeFirst();
    if (result.numUpdatedRows !== 1n) unavailable();
  }

  async inspect(
    resources: readonly string[],
    signal: AbortSignal,
  ): Promise<IndexProviderSnapshot> {
    checkSignal(signal);
    await this.expire();
    return this.database
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (trx) => {
        const { snapshot } = await this.read(trx, resources);
        checkSignal(signal);
        return snapshot;
      });
  }

  async apply(mutation: IndexProviderMutation, signal: AbortSignal) {
    checkSignal(signal);
    const { resource, revision, incarnation, action } = mutation;
    if (
      !resource ||
      typeof resource !== "string" ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      (action !== "replace" && !Object.is(action, "delete"))
    )
      unavailable();
    if (
      action === "replace" &&
      mutation.values.length > this.capabilities.maxResources
    )
      throw new IndexQueryError("INDEX_LIMIT");
    const payload =
      action === "delete" ? null : canonicalIndexJson(mutation.values);
    if (payload !== null) {
      if (new TextEncoder().encode(payload).length > this.capabilities.maxBytes)
        throw new IndexQueryError("INDEX_LIMIT");
      decode(payload, this.layout.fields.length);
    }
    const checksum = action === "delete" ? null : indexDigest(mutation.values);
    await this.database.transaction().execute(async (trx) => {
      const replica = await this.replica(trx, true);
      if (replica.incarnation !== incarnation) unavailable();
      const old = await trx
        .selectFrom("ProviderObject")
        .selectAll()
        .where("resource", "=", resource)
        .executeTakeFirst();
      checkSignal(signal);
      if (old) {
        if (
          old.revision > revision ||
          (old.payload === null && payload !== null)
        )
          unavailable();
        if (old.revision === revision) {
          if (old.payload !== payload) unavailable();
          return;
        }
      }
      const expiresAt =
        payload === null
          ? null
          : new Date(Date.now() + this.capabilities.retentionMs);
      await trx
        .insertInto("ProviderObject")
        .values({ resource, revision, payload, expiresAt })
        .onConflict((c) =>
          c.column("resource").doUpdateSet({ revision, payload, expiresAt }),
        )
        .execute();
    });
    return {
      resource,
      revision,
      incarnation,
      checksum,
      durable: true,
      replayFenced: action === "delete",
    };
  }

  async search(
    query: IndexProviderSearch,
    signal: AbortSignal,
  ): Promise<IndexProviderResponse> {
    checkSignal(signal);
    if (!query.request || size(query) > this.capabilities.maxBytes)
      throw new IndexQueryError("INDEX_LIMIT");
    await this.expire();
    return this.database
      .transaction()
      .setIsolationLevel("repeatable read")
      .execute(async (trx) => {
        const { snapshot, objects, serving } = await this.read(
          trx,
          query.resources.map((r) => r.resource),
        );
        if (
          !serving ||
          query.snapshot !== snapshot.snapshot ||
          query.replica !== snapshot.replica
        )
          unavailable();
        verifySnapshot(snapshot, query.incarnation, query.resources);
        const matches = this.rank(query, objects);
        checkSignal(signal);
        return { ...snapshot, request: query.request, matches };
      });
  }

  private async expire() {
    await this.database
      .updateTable("ProviderObject")
      .set({ payload: null, expiresAt: null })
      .where("expiresAt", "<=", new Date())
      .execute();
  }

  private async replica(trx: ReplicaTransaction, lock = false) {
    const { endpoint, location, planDigest } = this.capabilities;
    const row = await trx
      .selectFrom("ProviderReplica")
      .selectAll()
      .where("endpoint", "=", endpoint)
      .where("location", "=", location)
      .where("planDigest", "=", planDigest)
      .$if(lock, (q) => q.forUpdate())
      .executeTakeFirst();
    if (!row) unavailable();
    return row;
  }

  private async read(trx: ReplicaTransaction, resources: readonly string[]) {
    if (
      resources.length > this.capabilities.maxResources ||
      new Set(resources).size !== resources.length
    )
      throw new IndexQueryError("INDEX_LIMIT");
    const { incarnation, replica, serving } = await this.replica(trx);
    const rows = resources.length
      ? await trx
          .selectFrom("ProviderObject")
          .selectAll()
          .where("resource", "in", resources)
          .orderBy("resource")
          .execute()
      : [];
    const records: IndexProviderProof[] = [];
    const objects = new Map<string, IndexProviderValues>();
    for (const { resource, revision, payload } of rows) {
      const values =
        payload === null ? null : decode(payload, this.layout.fields.length);
      if (values) objects.set(resource, values);
      records.push({
        resource,
        revision,
        checksum: values === null ? null : indexDigest(values),
      });
    }
    const statistics = providerStatistics(records);
    const snapshot = indexDigest([incarnation, replica, records, statistics]);
    return {
      serving,
      snapshot: { incarnation, replica, snapshot, records, statistics },
      objects,
    };
  }

  private rank(
    query: IndexProviderSearch,
    objects: ReadonlyMap<string, IndexProviderValues>,
  ): IndexProviderMatch[] {
    const { fields, alias, projection } = this.layout;
    const rows: IndexContribution[] = [];
    const parts: IndexProviderMatch[] = [];
    for (const { resource, revision } of query.resources) {
      const values = objects.get(resource);
      if (!values) unavailable();
      for (const [position, row] of values.entries()) {
        if (rows.length >= this.capabilities.maxResources)
          throw new IndexQueryError("INDEX_LIMIT");
        const documentId = String(parts.length).padStart(16, "0");
        parts.push({ resource, revision, position });
        rows.push({
          documentId,
          branch: "main",
          columns: Object.fromEntries(fields.map((name, i) => [name, row[i]])),
        });
      }
    }
    const hits = evaluatePackageIndex(
      projection,
      { [alias]: rows },
      { search: query.inputs },
    );
    return hits.map((hit) => {
      if (!hit.documentId) unavailable();
      return {
        ...parts[Number(hit.documentId)],
        ...(hit.score !== undefined && { score: hit.score }),
        ...(hit.distance !== undefined && { distance: hit.distance }),
      };
    });
  }
}
