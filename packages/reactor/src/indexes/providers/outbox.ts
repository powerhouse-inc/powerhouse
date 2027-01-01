import {
  canonicalIndexJson,
  indexDigest,
  indexId,
  validatePackageIndex,
  type IndexDependency,
  type IndexHandle,
} from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../../storage/kysely/document-purges.js";
import type { IndexInput } from "../schema.js";
import {
  approvedFor,
  decodeEntries,
  projectedValues,
  unavailable,
  validateApproval,
} from "./contract.js";
import { sourceReference, type RegisteredCopy } from "./inventory.js";
import type { IndexRule, ProviderPolicy } from "./policy.js";
import type { IndexProviderOrigin, ProviderResource } from "./schema.js";
import type { IndexProviderSource } from "./types.js";

interface Projection {
  readonly handle: IndexHandle;
  readonly binding: string;
}

export interface ProjectedEntry {
  readonly entry: string;
}

export function registration(row: ProviderResource): RegisteredCopy {
  const { destination, approval, incarnation, resource, revision, checksum } =
    row;
  return {
    destination,
    approval,
    incarnation,
    resource,
    revision,
    checksum,
    source: sourceReference(row, row.documentId),
  };
}

interface ServingReceipt {
  readonly replica: string;
  readonly snapshot: string;
}

export function receipt(row: ProviderResource, proof: ServingReceipt) {
  const {
    resource,
    revision,
    checksum,
    tenant,
    store,
    incarnation,
    providerIncarnation,
    destination,
    generation,
    binding,
    approval,
    partition,
    inputRevision,
    evidence,
  } = row;
  const bindingDigest = indexDigest([
    resource,
    revision,
    checksum,
    tenant,
    store,
    incarnation,
    providerIncarnation,
    destination,
    generation,
    binding,
    approval,
    partition,
    inputRevision,
    evidence,
    proof.replica,
    proof.snapshot,
  ]);
  return canonicalIndexJson([proof.replica, proof.snapshot, bindingDigest]);
}

export function verifiedReceipt(row: ProviderResource, replica: string) {
  if (!row.receipt) return false;
  try {
    const record: unknown = JSON.parse(row.receipt);
    if (
      !Array.isArray(record) ||
      record[0] !== replica ||
      typeof record[1] !== "string" ||
      !record[1]
    )
      return false;
    return row.receipt === receipt(row, { replica, snapshot: record[1] });
  } catch {
    return false;
  }
}

export function withdraw(db: Kysely<Database>) {
  return db
    .updateTable("IndexProviderOutbox")
    .set({
      status: "deleting",
      revision: sql<number>`revision+1`,
      checksum: null,
      receipt: null,
      evidence: "",
      queuedAt: sql<Date>`clock_timestamp()`,
    })
    .where("status", "!=", "deleting");
}

function dependencyFor(
  rule: IndexRule,
  source: Pick<IndexInput, "alias" | "documentType" | "version">,
) {
  return rule.grant.sources.find(
    (dep) =>
      dep.alias === source.alias &&
      dep.documentType === source.documentType &&
      dep.version === source.version,
  );
}

function data(
  rule: IndexRule,
  entries: readonly ProjectedEntry[],
  source: IndexInput,
) {
  const rows = decodeEntries(entries, source.documentId, source.branch);
  return projectedValues([...rule.grant.fields].sort(), rows);
}

export class ProviderOutbox {
  readonly incarnations = new Map<string, string>();
  private readonly fenced = new Set<string>();

  constructor(
    private readonly db: Kysely<Database>,
    readonly origin: IndexProviderOrigin,
    readonly policy: ProviderPolicy,
    private readonly invalidate: (documentId?: string) => void,
    private readonly installed: (
      identity: string,
      binding: string,
    ) => boolean = () => true,
  ) {}

  async enqueue(
    trx: Transaction<Database>,
    plan: Projection,
    input: IndexInput,
    entries: readonly ProjectedEntry[],
    approval?: string,
  ) {
    const rules = [...this.policy.indexes.values()].filter(
      (rule) =>
        (!approval || approval === rule.approval) &&
        approvedFor(rule.grant, plan.handle),
    );
    if (
      !rules.length ||
      !this.installed(canonicalIndexJson(indexId(plan.handle)), plan.binding)
    )
      return;
    const { tenant } = this.origin;
    const source = await trx
      .selectFrom("IndexInput")
      .selectAll()
      .where("id", "=", input.id)
      .where("revision", "=", input.revision)
      .where("generation", "=", input.generation)
      .executeTakeFirst();
    if (!source) return;
    const previous = await trx
      .selectFrom("IndexProviderOutbox")
      .selectAll()
      .where("tenant", "=", tenant)
      .where("input", "=", source.id)
      .where("status", "!=", "deleting")
      .orderBy("resource")
      .forUpdate()
      .execute();
    for (const rule of rules) {
      const prior = previous.find((row) => row.approval === rule.approval);
      const dependency = dependencyFor(rule, source);
      const evidence =
        !this.fenced.has(sourceReference(this.origin, source.documentId)) &&
        source.outcome === "published" &&
        entries.length &&
        dependency
          ? this.evidence(rule, source, dependency, "enqueue")
          : undefined;
      const reusable =
        prior &&
        prior.evidence === evidence &&
        prior.binding === plan.binding &&
        prior.store === this.origin.store &&
        prior.incarnation === this.origin.incarnation &&
        prior.destination === rule.destination &&
        Date.now() - prior.queuedAt.getTime() <
          rule.target.adapter.capabilities.retentionMs;
      if (prior && !reusable)
        await withdraw(trx).where("resource", "=", prior.resource).execute();
      if (!evidence) continue;
      validateApproval(rule.grant, plan.handle);
      const values = data(rule, entries, source);
      const bytes = new TextEncoder().encode(canonicalIndexJson(values)).length;
      if (
        bytes > rule.target.adapter.capabilities.maxBytes ||
        values.length > rule.target.adapter.capabilities.maxResources
      ) {
        if (prior && reusable)
          await withdraw(trx).where("resource", "=", prior.resource).execute();
        continue;
      }
      const checksum = indexDigest(values);
      if (reusable && prior.inputRevision === source.revision) {
        if (prior.checksum !== checksum) unavailable();
        continue;
      }
      const { generation, documentId, branch, alias } = source;
      const next = {
        ...this.origin,
        destination: rule.destination,
        providerIncarnation: this.incarnations.get(rule.destination) ?? "",
        generation,
        binding: plan.binding,
        approval: rule.approval,
        partition: branch,
        input: source.id,
        inputRevision: source.revision,
        documentId,
        alias,
        evidence,
        checksum,
        receipt: null,
        status: "pending" as const,
        queuedAt: sql<Date>`clock_timestamp()`,
      };
      if (reusable) {
        await trx
          .updateTable("IndexProviderOutbox")
          .set({ ...next, revision: prior.revision + 1 })
          .where("resource", "=", prior.resource)
          .execute();
      } else {
        await trx
          .insertInto("IndexProviderOutbox")
          .values({ ...next, resource: crypto.randomUUID(), revision: 1 })
          .execute();
      }
    }
  }

  authorized(
    row: ProviderResource & {
      sourceType: string | null;
      sourceVersion: number | null;
    },
  ) {
    const rule = this.ruleFor(row);
    if (!rule || !row.sourceType || row.sourceVersion === null) return false;
    const dependency = dependencyFor(rule, {
      alias: row.alias,
      documentType: row.sourceType,
      version: row.sourceVersion,
    });
    return (
      !!dependency &&
      this.policy.evidence(
        this.origin,
        rule,
        row.generation,
        row.documentId,
        row.partition,
        dependency,
        "reconcile",
      ) === row.evidence
    );
  }

  async current(row: ProviderResource, stage: IndexProviderSource["stage"]) {
    const rule = this.ruleFor(row);
    if (!rule) return;
    const source = await this.db
      .selectFrom("IndexInput as s")
      .innerJoin("IndexCatalog as c", "c.generation", "s.generation")
      .leftJoin("document_purges as p", "p.documentId", "s.documentId")
      .where("c.generation", "=", row.generation)
      .where("c.binding", "=", row.binding)
      .where("c.digest", "=", rule.grant.planDigest)
      .where("c.identity", "=", canonicalIndexJson(rule.grant.plan))
      .where(
        "c.status",
        "in",
        stage === "query" ? ["active"] : ["building", "active"],
      )
      .where("p.documentId", "is", null)
      .where("s.id", "=", row.input)
      .where("s.revision", "=", row.inputRevision)
      .where("s.outcome", "=", "published")
      .where("s.documentId", "=", row.documentId)
      .where("s.branch", "=", row.partition)
      .where("s.alias", "=", row.alias)
      .selectAll("s")
      .executeTakeFirst();
    if (!source) return;
    const dependency = dependencyFor(rule, source);
    if (
      !dependency ||
      this.evidence(rule, source, dependency, stage) !== row.evidence
    )
      return;
    const entries = await this.db
      .selectFrom("IndexEntry")
      .select("entry")
      .where("generation", "=", row.generation)
      .where("input", "=", row.input)
      .orderBy("position")
      .execute();
    if (!entries.length) return;
    const values = data(rule, entries, source);
    if (indexDigest(values) !== row.checksum) return;
    const active = await this.db
      .selectFrom("IndexProviderOutbox as o")
      .innerJoin("IndexBarrierOrigin as b", "b.tenant", "o.tenant")
      .innerJoin("IndexInput as i", "i.id", "o.input")
      .innerJoin("IndexCatalog as c", "c.generation", "o.generation")
      .where("o.resource", "=", row.resource)
      .where("o.revision", "=", row.revision)
      .where("i.revision", "=", row.inputRevision)
      .where("i.outcome", "=", "published")
      .where(
        "c.status",
        "in",
        stage === "query" ? ["active"] : ["building", "active"],
      )
      .$if(stage === "query", (q) =>
        q
          .where("o.status", "=", "applied")
          .where("o.receipt", "=", row.receipt),
      )
      .where("o.status", "!=", "deleting")
      .where("b.incarnation", "=", this.origin.incarnation)
      .where("b.store", "=", this.origin.store)
      .select("resource")
      .executeTakeFirst();
    const permitted = () =>
      !this.fenced.has(sourceReference(this.origin, row.documentId)) &&
      this.installed(canonicalIndexJson(rule.grant.plan), row.binding) &&
      this.evidence(rule, source, dependency, stage) === row.evidence;
    if (active && permitted()) return { values, permitted };
  }

  async find(resource: string) {
    return this.db
      .selectFrom("IndexProviderOutbox")
      .selectAll()
      .where("tenant", "=", this.origin.tenant)
      .where("resource", "=", resource)
      .executeTakeFirst();
  }

  async building(row: ProviderResource) {
    return !!(await this.db
      .selectFrom("IndexCatalog")
      .select("generation")
      .where("generation", "=", row.generation)
      .where("binding", "=", row.binding)
      .where("status", "=", "building")
      .where("replaces", "is not", null)
      .executeTakeFirst());
  }

  async *rows(
    destination?: string,
    approval?: string,
    status?: ProviderResource["status"],
  ) {
    let after = "";
    for (;;) {
      const rows = await this.db
        .selectFrom("IndexProviderOutbox as o")
        .leftJoin("IndexInput as i", (join) =>
          join
            .onRef("i.id", "=", "o.input")
            .onRef("i.generation", "=", "o.generation")
            .onRef("i.revision", "=", "o.inputRevision")
            .onRef("i.documentId", "=", "o.documentId")
            .onRef("i.branch", "=", "o.partition")
            .onRef("i.alias", "=", "o.alias")
            .on("i.outcome", "=", "published"),
        )
        .selectAll("o")
        .select(["i.documentType as sourceType", "i.version as sourceVersion"])
        .where("o.tenant", "=", this.origin.tenant)
        .$if(destination !== undefined, (q) =>
          q.where("destination", "=", destination!),
        )
        .$if(status !== undefined, (q) => q.where("status", "=", status!))
        .$if(approval !== undefined, (q) => q.where("approval", "=", approval!))
        .where("resource", ">", after)
        .orderBy("resource")
        .limit(128)
        .execute();
      yield* rows;
      if (rows.length < 128) return;
      after = rows[rows.length - 1].resource;
    }
  }

  async visible(
    rule: IndexRule,
    plan: Projection,
    generation: string,
    branch: string,
    ids: readonly string[],
  ) {
    if (!ids.length) return [];
    return this.db
      .selectFrom("IndexProviderOutbox")
      .selectAll()
      .where("tenant", "=", this.origin.tenant)
      .where("incarnation", "=", this.origin.incarnation)
      .where("store", "=", this.origin.store)
      .where("binding", "=", plan.binding)
      .where("generation", "=", generation)
      .where("partition", "=", branch)
      .where("approval", "=", rule.approval)
      .where("status", "=", "applied")
      .where("documentId", "in", ids)
      .orderBy("resource")
      .execute();
  }

  async withdrawApproval(approval: string) {
    await withdraw(this.db)
      .where("tenant", "=", this.origin.tenant)
      .where("approval", "=", approval)
      .execute();
    this.invalidate();
  }

  async withdrawDocument(documentId: string) {
    this.fenced.add(sourceReference(this.origin, documentId));
    await withdraw(this.db)
      .where("tenant", "=", this.origin.tenant)
      .where("documentId", "=", documentId)
      .execute();
    this.invalidate(documentId);
  }

  async retire(row: ProviderResource) {
    if (row.status === "deleting") return row;
    const update = await withdraw(this.db)
      .where("resource", "=", row.resource)
      .where("revision", "=", row.revision)
      .returningAll()
      .executeTakeFirst();
    if (update) this.invalidate(row.documentId);
    return update;
  }

  async remove(row: ProviderResource) {
    await this.db
      .deleteFrom("IndexProviderOutbox")
      .where("resource", "=", row.resource)
      .where("status", "=", "deleting")
      .where("revision", "=", row.revision)
      .execute();
  }

  async reset(row: ProviderResource, providerIncarnation: string) {
    return this.db
      .updateTable("IndexProviderOutbox")
      .set({ status: "pending", receipt: null, providerIncarnation })
      .where("resource", "=", row.resource)
      .where("revision", "=", row.revision)
      .where("status", "!=", "deleting")
      .returningAll()
      .executeTakeFirst();
  }

  async publish(
    row: ProviderResource,
    snapshot: ServingReceipt & { readonly incarnation: string },
  ) {
    await this.db
      .updateTable("IndexProviderOutbox")
      .set({ status: "applied", receipt: receipt(row, snapshot) })
      .where("resource", "=", row.resource)
      .where("revision", "=", row.revision)
      .where("status", "=", "pending")
      .where("providerIncarnation", "=", snapshot.incarnation)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("IndexCatalog")
            .select("generation")
            .where("generation", "=", row.generation)
            .where("binding", "=", row.binding)
            .where("status", "in", ["active", "building"])
            .forShare(),
        ),
      )
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("IndexInput")
            .select("id")
            .where("id", "=", row.input)
            .where("revision", "=", row.inputRevision)
            .where("outcome", "=", "published"),
        ),
      )
      .execute();
  }

  async repair(approval?: string) {
    const seen = new Set<string>();
    for (const rule of this.policy.indexes.values()) {
      const { grant } = rule;
      const planKey = canonicalIndexJson([grant.planDigest, grant.plan]);
      if (
        (approval && rule.approval !== approval) ||
        !this.policy.allowed(rule) ||
        seen.has(planKey)
      )
        continue;
      seen.add(planKey);
      const catalog = await this.db
        .selectFrom("IndexCatalog")
        .selectAll()
        .where("identity", "=", canonicalIndexJson(grant.plan))
        .where("digest", "=", grant.planDigest)
        .where("status", "in", ["active", "building"])
        .execute();
      for (const { plan, generation, binding, identity } of catalog) {
        if (!this.installed(identity, binding)) continue;
        const handle: unknown = JSON.parse(plan);
        validatePackageIndex(handle);
        if (!approvedFor(grant, handle)) unavailable();
        validateApproval(grant, handle);
        let after = "";
        for (;;) {
          const batch = await this.db
            .selectFrom("IndexInput")
            .select(["id", "documentId"])
            .where("generation", "=", generation)
            .where("outcome", "=", "published")
            .where("id", ">", after)
            .orderBy("id")
            .limit(32)
            .execute();
          if (!batch.length) break;
          const quarantined = await this.policy.options.inventory.quarantined(
            this.origin,
            batch.map((row) => row.documentId),
          );
          for (const id of quarantined)
            this.fenced.add(sourceReference(this.origin, id));
          await this.db.transaction().execute(async (trx) => {
            const ids = batch.map((row) => row.documentId);
            await acquirePurgeLocks(trx, ids, "shared");
            const purged = await findPurged(trx, ids);
            const current = await trx
              .selectFrom("IndexCatalog")
              .select("generation")
              .where("generation", "=", generation)
              .where("status", "in", ["active", "building"])
              .where("binding", "=", binding)
              .forShare()
              .executeTakeFirst();
            if (!current) return;
            const inputs = await trx
              .selectFrom("IndexInput")
              .selectAll()
              .where(
                "id",
                "in",
                batch.map((row) => row.id),
              )
              .where("outcome", "=", "published")
              .orderBy("id")
              .forUpdate()
              .execute();
            for (const input of inputs) {
              if (purged.has(input.documentId)) continue;
              const entries = await trx
                .selectFrom("IndexEntry")
                .select("entry")
                .where("input", "=", input.id)
                .orderBy("position")
                .execute();
              await this.enqueue(
                trx,
                { handle, binding },
                input,
                entries,
                approval,
              );
            }
          });
          after = batch[batch.length - 1].id;
        }
      }
    }
  }

  private ruleFor(row: ProviderResource) {
    const rule = this.policy.indexes.get(row.approval);
    if (
      !rule ||
      row.status === "deleting" ||
      row.store !== this.origin.store ||
      row.tenant !== this.origin.tenant ||
      row.incarnation !== this.origin.incarnation ||
      row.destination !== rule.destination ||
      this.fenced.has(sourceReference(this.origin, row.documentId)) ||
      !this.policy.allowed(rule) ||
      !this.installed(canonicalIndexJson(rule.grant.plan), row.binding) ||
      Date.now() - row.queuedAt.getTime() >=
        rule.target.adapter.capabilities.retentionMs
    )
      return;
    return rule;
  }

  private evidence(
    rule: IndexRule,
    source: IndexInput,
    dependency: IndexDependency,
    stage: IndexProviderSource["stage"],
  ) {
    return this.policy.evidence(
      this.origin,
      rule,
      source.generation,
      source.documentId,
      source.branch,
      dependency,
      stage,
    );
  }
}
