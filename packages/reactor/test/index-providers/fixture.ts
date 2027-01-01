import { PGlite } from "@electric-sql/pglite";
import {
  bindPackageIndex,
  canonicalIndexJson,
  defineIndex,
  indexDigest,
  indexId,
  normalizeIndexQuery,
  projectIndexSource,
  type IndexContribution,
  type NormalizedIndexQuery,
} from "document-model";
import { Kysely, type Transaction } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import type { Database } from "../../src/core/types.js";
import { installIndexBarriers } from "../../src/indexes/barrier.js";
import type { InstalledIndex } from "../../src/indexes/catalog.js";
import {
  IndexProviderHost,
  IndexProviderInventory,
  KyselyIndexProviderAdapter,
  indexProviderBinding,
  type IndexProviderIndexApproval,
  type IndexProviderInventoryDatabase,
  type IndexProviderOperator,
  type IndexProviderOptions,
  type IndexProviderPermission,
  type IndexProviderReplicaDatabase,
  type IndexProviderRequestApproval,
} from "../../src/indexes/providers/index.js";
import { runMigrations } from "../../src/storage/migrations/migrator.js";
import { Assignment } from "../indexes/fixture.js";

export const handle = bindPackageIndex(
  "@test/search",
  defineIndex({
    name: "searchAssignments",
    kind: "text",
    sources: { task: Assignment },
    query: ({ db }) =>
      db.selectFrom("task").select(["task.label", "task.notes"]),
    fields: ["label"],
    analyzer: "english-v1",
  }),
);

export const tenant = "synthetic";
export const operator: IndexProviderOperator = {
  reference: "tenant-operator",
  session: "direct",
};
const common = {
  tenant,
  plan: indexId(handle),
  planDigest: handle.planDigest,
  destination: "regional",
  endpoint: "private-service-address",
  location: "eu",
  approver: operator,
  policyRevision: "p1",
};
export const indexing: IndexProviderIndexApproval = {
  ...common,
  operation: "index",
  id: "index-1",
  purpose: "Task ranking",
  fields: ["label"],
  sources: handle.dependencies,
  containers: ["approved"],
  allowUncontained: false,
  deletion: "fenced",
  retentionMs: 86400000,
};
export const requests: IndexProviderRequestApproval = {
  ...common,
  operation: "request",
  id: "request-1",
  indexing: indexing.id,
  purpose: "Search task titles",
  inputFields: ["text", "mode"],
  name: "task-query-v1",
  retention: "none",
  logging: false,
  secondaryUse: false,
};
export const channel = {
  endpoint: common.endpoint,
  location: common.location,
  authenticated: true,
  confidential: true,
  maxResources: 1024,
  maxBytes: 65536,
  retentionMs: 3600000,
  restoreHorizonMs: 86400000,
};

export const allowed: IndexProviderPermission = {
  allowed: true,
  complete: true,
  revision: "1",
  memberships: [{ container: "approved", allowed: true }],
};
export const excluded: IndexProviderPermission = {
  ...allowed,
  memberships: [
    ...allowed.memberships,
    { container: "excluded", allowed: true },
  ],
};

function db<T>() {
  return new Kysely<T>({ dialect: new PGliteDialect(new PGlite()) });
}

export class ProviderDatabases {
  readonly reactor = db<Database>();
  readonly inventory = db<IndexProviderInventoryDatabase>();
  readonly replica = db<IndexProviderReplicaDatabase>();
  private count = 0;

  async fixture(
    configure?: (options: IndexProviderOptions) => IndexProviderOptions,
  ) {
    const context = await this.environment(configure);
    await context.provision();
    return context;
  }

  async environment(
    configure?: (options: IndexProviderOptions) => IndexProviderOptions,
    reactor = this.reactor,
    schema = `test_provider_${++this.count}`,
  ) {
    const migration = await runMigrations(reactor, schema);
    if (!migration.success)
      throw migration.error ?? new Error("Provider migration failed");
    await this.inventory.schema.createSchema(schema).execute();
    await this.replica.schema.createSchema(schema).execute();
    const fixture = new Fixture(
      reactor.withSchema(schema),
      this.inventory.withSchema(schema),
      this.replica.withSchema(schema),
      configure,
    );
    await fixture.inventory.provision();
    await fixture.adapter.provision();
    return fixture;
  }

  async close() {
    await Promise.all([
      this.reactor.destroy(),
      this.inventory.destroy(),
      this.replica.destroy(),
    ]);
  }
}

export class Fixture {
  readonly inventory: IndexProviderInventory;
  readonly adapter: KyselyIndexProviderAdapter;
  readonly scope = new Map<string, IndexProviderPermission>();
  readonly options: IndexProviderOptions;
  readonly plan: InstalledIndex;
  readonly generation = crypto.randomUUID();
  readonly deniedActions = new Set<string>();
  current = true;
  host: IndexProviderHost;
  constructor(
    readonly db: Kysely<Database>,
    readonly ledger: Kysely<IndexProviderInventoryDatabase>,
    readonly remote: Kysely<IndexProviderReplicaDatabase>,
    configure: (options: IndexProviderOptions) => IndexProviderOptions = (
      options,
    ) => options,
  ) {
    this.inventory = new IndexProviderInventory(
      ledger,
      "independent",
      () => this.current,
    );
    this.adapter = new KyselyIndexProviderAdapter(remote, handle, channel);
    this.options = configure({
      destinations: [
        {
          id: "regional",
          displayName: "Regional search",
          adapter: this.adapter,
        },
      ],
      approvals: [indexing, requests],
      inventory: this.inventory,
      auditRetentionMs: 60000,
      authorize: (op) =>
        op.tenant === tenant &&
        op.actor.reference === operator.reference &&
        op.planDigest === handle.planDigest &&
        !this.deniedActions.has(op.action),
      sourcePolicy: (input) => this.scope.get(input.documentId) ?? allowed,
    });
    const id = indexId(handle);
    this.plan = {
      id,
      identity: canonicalIndexJson(id),
      projection: {},
      handle,
      binding: indexDigest([
        handle.planDigest,
        indexProviderBinding(this.options, handle),
      ]),
    };
    this.host = new IndexProviderHost(db, tenant, this.options);
  }

  async provision() {
    await installIndexBarriers(this.db, { tenant });
    await this.db
      .insertInto("IndexCatalog")
      .values({
        generation: this.generation,
        identity: this.plan.identity,
        binding: this.plan.binding,
        digest: handle.planDigest,
        plan: canonicalIndexJson(handle),
        status: "active",
        scanAfter: "",
      })
      .execute();
    await this.host.start();
  }

  async restart(options = this.options) {
    await this.host.shutdown();
    this.host = new IndexProviderHost(this.db, tenant, options);
    await this.host.start();
  }

  async write(
    id: string,
    label: string | null,
    revision: string = crypto.randomUUID(),
  ) {
    return this.db
      .transaction()
      .execute((trx) => this.project(trx, id, label, revision));
  }

  async project(
    trx: Transaction<Database>,
    id: string,
    label: string | null,
    revision: string = crypto.randomUUID(),
    generation = this.generation,
  ) {
    const branch = "main";
    const alias = "task";
    const documentType = "test/assignment";
    const contents =
      label === null
        ? []
        : await projectIndexSource(handle, alias, {
            header: { id, documentType, branch },
            state: {
              document: { version: 1 },
              global: { label, notes: "private memo", priority: 3 },
            },
          });
    const outcome = contents.length ? "published" : "empty";
    const input = await trx
      .insertInto("IndexInput")
      .values({
        generation,
        alias,
        documentId: id,
        branch,
        revision,
        documentType,
        version: 1,
        outcome,
      })
      .onConflict((c) =>
        c
          .columns(["generation", "alias", "documentId", "branch"])
          .doUpdateSet({ revision, outcome }),
      )
      .returningAll()
      .executeTakeFirstOrThrow();
    await trx.deleteFrom("IndexEntry").where("input", "=", input.id).execute();
    const entries = contents.map((row, position) => ({
      input: input.id,
      generation,
      branch,
      position,
      sortKey: new Uint8Array(),
      entry: canonicalIndexJson(row),
    }));
    if (entries.length)
      await trx.insertInto("IndexEntry").values(entries).execute();
    await this.host.enqueue(trx, this.plan, input, entries);
    return input;
  }

  async tombstone(documentId: string, requestId: string) {
    await this.db
      .insertInto("document_purges")
      .values({
        documentId,
        ordinal: 1,
        requestId,
        purgedAtUtc: new Date(),
        removedRows: "{}",
      })
      .execute();
  }

  outbox() {
    return this.db
      .selectFrom("IndexProviderOutbox")
      .selectAll()
      .orderBy("documentId")
      .execute();
  }

  remoteRows() {
    return this.remote
      .selectFrom("ProviderObject")
      .selectAll()
      .orderBy("resource")
      .execute();
  }

  requestGuard?: Parameters<IndexProviderHost["evaluate"]>[5];

  async read(
    query: NormalizedIndexQuery,
    ids?: readonly string[],
    signal = new AbortController().signal,
    generation = this.generation,
  ) {
    const entries = await this.db
      .selectFrom("IndexEntry")
      .select("entry")
      .where("generation", "=", generation)
      .orderBy("input")
      .orderBy("position")
      .execute();
    const task: IndexContribution[] = entries.map((row) =>
      JSON.parse(row.entry),
    );
    const visible = ids
      ? task.filter((row) => ids.includes(row.documentId))
      : task;
    return this.host.evaluate(
      this.plan,
      generation,
      { task: visible },
      query,
      signal,
      this.requestGuard,
    );
  }
}

export function lookup(text: string, choice?: string) {
  return normalizeIndexQuery(handle, {
    search: {
      mode: "terms",
      text,
      ...(choice !== undefined && { externalProcessing: choice }),
    },
  });
}
