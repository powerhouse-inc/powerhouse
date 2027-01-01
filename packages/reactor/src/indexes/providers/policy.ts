import {
  indexDigest,
  IndexQueryError,
  type IndexDependency,
  type NormalizedIndexQuery,
} from "document-model";
import type { Kysely } from "kysely";
import type { Database } from "../../core/types.js";
import type { InstalledIndex } from "../catalog.js";
import { flushIndexStorage } from "../durability.js";
import {
  approvedFor,
  destinationKey,
  exact,
  requireCapability,
  requestFields,
  unavailable,
  validateApproval,
} from "./contract.js";
import type { IndexProviderOrigin } from "./schema.js";
import type {
  IndexProviderAction,
  IndexProviderApproval,
  IndexProviderDestination,
  IndexProviderDisclosure,
  IndexProviderIndexApproval,
  IndexProviderOperator,
  IndexProviderOptions,
  IndexProviderRequestApproval,
  IndexProviderSource,
} from "./types.js";

export interface Rule<A extends IndexProviderApproval = IndexProviderApproval> {
  readonly grant: A;
  readonly approval: string;
  readonly destination: string;
  readonly target: IndexProviderDestination;
}
export type IndexRule = Rule<IndexProviderIndexApproval>;
export interface RequestRule extends Rule<IndexProviderRequestApproval> {
  readonly index: IndexRule;
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const part of Object.values(value)) freeze(part);
    Object.freeze(value);
  }
  return value;
}

function valid(value: string) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    value === value.trim() &&
    !value.includes("\0")
  );
}

function duration(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

function checkDestination(destination: IndexProviderDestination) {
  const c = destination.adapter.capabilities;
  requireCapability(
    valid(destination.id) &&
      valid(destination.displayName) &&
      valid(c.endpoint) &&
      valid(c.location) &&
      valid(c.planDigest),
    "identified provider endpoint",
  );
  requireCapability(
    c.authenticated === true && c.confidential === true,
    "authenticated confidential channel",
  );
  requireCapability(
    c.quarantinedRestore === true &&
      Object.is(c.deletion, "fenced") &&
      duration(c.restoreHorizonMs),
    "bounded quarantined restore and durable deletion fences",
  );
  requireCapability(
    Object.is(c.semantics, "exact-visible-v1") &&
      duration(c.maxResources) &&
      duration(c.maxBytes) &&
      duration(c.retentionMs),
    "exact visibility-scoped search and resource budgets",
  );
}

function checkGrant(
  grant: IndexProviderApproval,
  tenant: string,
  target: IndexProviderDestination,
) {
  const { capabilities } = target.adapter;
  requireCapability(
    grant.tenant === tenant &&
      grant.endpoint === capabilities.endpoint &&
      grant.destination === target.id &&
      grant.location === capabilities.location &&
      grant.planDigest === capabilities.planDigest &&
      valid(grant.id) &&
      valid(grant.policyRevision) &&
      valid(grant.purpose) &&
      valid(grant.approver.reference),
    "tenant, plan, destination, location and purpose approval",
  );
  if (grant.operation === "index") {
    requireCapability(
      Object.is(grant.deletion, "fenced") &&
        duration(grant.retentionMs) &&
        capabilities.retentionMs <= grant.retentionMs &&
        grant.fields.length &&
        grant.fields.every(valid) &&
        grant.containers.every(valid) &&
        grant.sources.length &&
        grant.sources.every((source) =>
          source.paths.every(
            (path) => !(path[0] === "state" && path[1] === "local"),
          ),
        ),
      "non-local source and bounded retention approval",
    );
    return;
  }
  requireCapability(
    Object.is(grant.operation, "request") &&
      capabilities.requestOnly === true &&
      Object.is(grant.secondaryUse, false) &&
      Object.is(grant.logging, false) &&
      Object.is(grant.retention, "none"),
    "request processing without retention, logging or secondary use",
  );
  requireCapability(
    /^[a-z][a-z0-9.-]{0,95}-v[1-9][0-9]*$/u.test(grant.name) &&
      grant.inputFields.length &&
      new Set(grant.inputFields).size === grant.inputFields.length &&
      grant.inputFields.every((field) =>
        Object.values(requestFields).some((fields) => fields?.includes(field)),
      ),
    "versioned query choice with public input names",
  );
}

export class ProviderPolicy {
  readonly targets = new Map<string, IndexProviderDestination>();
  readonly indexes = new Map<string, IndexRule>();
  readonly requests = new Map<string, RequestRule>();
  readonly rules = new Map<string, Rule>();
  readonly timeoutMs: number;
  private active = new Set<string>();

  constructor(
    private readonly db: Kysely<Database>,
    readonly tenant: string,
    readonly options: IndexProviderOptions,
  ) {
    this.timeoutMs = options.timeoutMs ?? 5000;
    requireCapability(
      duration(options.auditRetentionMs) &&
        options.auditRetentionMs <= Number.MAX_SAFE_INTEGER - Date.now() &&
        duration(this.timeoutMs) &&
        this.timeoutMs <= 30000,
      "bounded audit and request lifetimes",
    );
    for (const target of options.destinations) {
      checkDestination(target);
      requireCapability(
        ![...this.targets.values()].some((t) => t.id === target.id),
        "unique destination identity",
      );
      this.targets.set(destinationKey(target), Object.freeze({ ...target }));
    }
    const approvals = freeze(structuredClone(options.approvals));
    for (const grant of approvals) {
      const target = [...this.targets.values()].find(
        (item) => item.id === grant.destination,
      );
      requireCapability(
        target && !this.rules.has(grant.id),
        "registered destination and unique approval revision",
      );
      checkGrant(grant, tenant, target);
      const rule = {
        grant,
        target,
        destination: destinationKey(target),
        approval: indexDigest(grant),
      };
      this.rules.set(grant.id, rule);
      if (grant.operation === "index")
        this.indexes.set(rule.approval, { ...rule, grant });
    }
    for (const rule of this.rules.values()) {
      const { grant } = rule;
      if (grant.operation !== "request") continue;
      const linked = this.rules.get(grant.indexing);
      const index = linked && this.indexes.get(linked.approval);
      requireCapability(
        index &&
          !this.requests.has(grant.name) &&
          index.destination === rule.destination &&
          exact(index.grant.plan, grant.plan) &&
          index.grant.planDigest === grant.planDigest,
        "unique request choice bound to its indexing approval",
      );
      this.requests.set(grant.name, { ...rule, grant, index });
    }
  }

  async start(origin: IndexProviderOrigin) {
    const grants = [];
    for (const rule of this.rules.values()) {
      const { grant, approval, destination } = rule;
      await this.authorize(
        grant.approver,
        grant.operation === "index" ? "approveIndexing" : "approveRequests",
        rule,
      );
      grants.push({
        id: grant.id,
        approval,
        destination,
        choice: grant.operation === "request" ? grant.name : null,
        revoked: false,
      });
    }
    this.active = await this.options.inventory.bind(origin, grants);
    await this.sweep();
  }

  async sweep() {
    await this.db
      .deleteFrom("IndexAudit")
      .where("tenant", "=", this.tenant)
      .where("expiresAt", "<=", new Date())
      .execute();
  }

  async operation(
    actor: IndexProviderOperator,
    action: IndexProviderAction,
    id: string,
  ) {
    const rule = this.rules.get(id);
    if (!rule) throw new IndexQueryError("INDEX_DENIED");
    await this.authorize(actor, action, rule);
    return rule;
  }

  requireStatus(actor: IndexProviderOperator, rule: Rule) {
    if (!this.permits(actor, "status", rule))
      throw new IndexQueryError("INDEX_DENIED");
  }

  async withdraw(origin: IndexProviderOrigin, rule: Rule) {
    this.active.delete(rule.approval);
    await this.options.inventory.withdraw(origin, rule.approval);
  }

  allowed(rule: Rule) {
    return (
      this.active.has(rule.approval) &&
      this.permits(
        rule.grant.approver,
        rule.grant.operation === "index"
          ? "approveIndexing"
          : "approveRequests",
        rule,
      )
    );
  }

  async live(origin: IndexProviderOrigin, rule: Rule) {
    return (
      this.allowed(rule) &&
      (await this.options.inventory.authorize(origin, rule.approval)) &&
      this.allowed(rule)
    );
  }

  async disclosures(
    origin: IndexProviderOrigin,
    plan: InstalledIndex,
  ): Promise<readonly IndexProviderDisclosure[]> {
    const result: IndexProviderDisclosure[] = [];
    if (plan.blocked || plan.handle.scope === "local") return result;
    for (const rule of this.requests.values()) {
      const { grant, target, index } = rule;
      if (
        !approvedFor(grant, plan.handle) ||
        !(await this.live(origin, rule)) ||
        !(await this.live(origin, index))
      )
        continue;
      validateApproval(index.grant, plan.handle);
      result.push({
        name: grant.name,
        destination: target.displayName,
        purpose: grant.purpose,
        inputFields: [...grant.inputFields],
      });
    }
    return result.sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  async request(
    origin: IndexProviderOrigin,
    plan: InstalledIndex,
    query: NormalizedIndexQuery,
    phase: "admit" | "dispatch" = "dispatch",
  ) {
    const search = query.search;
    if (!search || !Object.hasOwn(search, "externalProcessing")) return;
    const { externalProcessing: name, ...inputs } = search;
    const rule = typeof name === "string" ? this.requests.get(name) : undefined;
    if (
      !rule ||
      plan.blocked ||
      plan.handle.scope === "local" ||
      !approvedFor(rule.grant, plan.handle) ||
      Object.keys(inputs).some((key) => {
        const field =
          phase === "admit" && plan.handle.kind === "vector" && key === "text"
            ? "vector"
            : key;
        return (
          !rule.grant.inputFields.includes(field) ||
          !requestFields[plan.handle.kind]?.includes(field)
        );
      }) ||
      !(await this.live(origin, rule)) ||
      !(await this.live(origin, rule.index))
    ) {
      throw new IndexQueryError("INDEX_INVALID_QUERY");
    }
    validateApproval(rule.index.grant, plan.handle);
    if (phase === "dispatch") return { rule, inputs };
  }

  evidence(
    origin: IndexProviderOrigin,
    rule: IndexRule,
    generation: string,
    documentId: string,
    branch: string,
    dependency: IndexDependency,
    stage: IndexProviderSource["stage"],
  ) {
    if (!this.allowed(rule)) return;
    const approval = rule.grant;
    if (!approval.sources.some((source) => exact(source, dependency))) return;
    const input = {
      ...origin,
      approval,
      generation,
      documentId,
      branch,
      dependency,
      stage,
    };
    try {
      const decision = this.options.sourcePolicy(input);
      if (
        decision.complete !== true ||
        decision.allowed !== true ||
        !valid(decision.revision) ||
        (!decision.memberships.length && approval.allowUncontained !== true) ||
        !decision.memberships.every(
          (item) =>
            item.allowed === true &&
            approval.containers.includes(item.container),
        )
      )
        return;
      return indexDigest([
        decision.revision,
        decision.memberships.map((item) => item.container).sort(),
      ]);
    } catch {
      return;
    }
  }

  private permits(
    actor: IndexProviderOperator,
    action: IndexProviderAction,
    rule: Rule,
  ) {
    const { grant, target } = rule;
    try {
      if (actor.session !== "direct" || !valid(actor.reference)) return false;
      if (action === "approveIndexing" || action === "approveRequests") {
        if (destinationKey(target) !== rule.destination) return false;
        checkDestination(target);
        checkGrant(grant, this.tenant, target);
      }
      return (
        this.options.authorize({
          actor,
          action,
          tenant: this.tenant,
          plan: grant.plan,
          planDigest: grant.planDigest,
          destination: grant.destination,
          policyRevision: grant.policyRevision,
          approval: grant,
        }) === true
      );
    } catch {
      return false;
    }
  }

  private async authorize(
    actor: IndexProviderOperator,
    action: IndexProviderAction,
    rule: Rule,
  ) {
    const allowed = this.permits(actor, action, rule);
    const { policyRevision } = rule.grant;
    const reference = valid(actor.reference) ? actor.reference : "unknown";
    await this.db
      .insertInto("IndexAudit")
      .values({
        correlation: crypto.randomUUID(),
        tenant: this.tenant,
        actor: reference,
        action: `provider.${action}`,
        revision: policyRevision,
        outcome: allowed ? "allowed" : "denied",
        expiresAt: new Date(Date.now() + this.options.auditRetentionMs),
      })
      .execute();
    await flushIndexStorage(this.db);
    if (!allowed) throw new IndexQueryError("INDEX_DENIED");
    if (!this.permits(actor, action, rule)) unavailable();
  }
}
