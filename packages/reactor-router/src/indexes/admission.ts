import {
  bindModelIndexes,
  captureIndexCatalogRevision,
  openIndexPartition,
  type IndexCatalogEntry,
  type IndexReadAccess,
} from "@powerhousedao/reactor";
import {
  canonicalIndexJson,
  indexReadSignature,
  indexFailure,
  decodeIndexCatalog,
  defaultIndexLimits,
  effectiveIndexLimits,
  indexDigest,
  indexId,
  IndexQueryError,
  isIndexError,
  verifyIndexDigest,
  type IndexHandle,
  type IndexId,
} from "document-model";
import type { RouterBackend } from "../backend.js";
import {
  checkBudget,
  immutable,
  snapshot,
  together,
  type ReadBudget,
} from "./request.js";
import type {
  IndexDelegation,
  IndexRouteBinding,
  RoutedIndexCaller,
  RoutedIndexPlan,
  RoutedIndexReader,
  RoutingIndexOptions,
} from "./types.js";

function denied(): never {
  throw new IndexQueryError("INDEX_DENIED");
}

function sameId(left: IndexId, right: IndexId): boolean {
  return (
    left.length === right.length && left.every((item, i) => item === right[i])
  );
}

function signature(handle: IndexHandle): string {
  return canonicalIndexJson([
    indexReadSignature(handle),
    !!handle.requiresComplete,
    !!handle.requiresStrict,
  ]);
}

function validName(value: string): boolean {
  return typeof value === "string" && !!value.trim();
}

function decision(value: boolean): boolean {
  if (typeof value !== "boolean")
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  return value;
}

function validatePlans(
  options: RoutingIndexOptions,
): readonly RoutedIndexPlan[] {
  if (
    ![options.tenant, options.host, options.route].every(validName) ||
    typeof options.caller !== "function" ||
    typeof options.placement.capture !== "function" ||
    [options.maxCursors, options.maxCursorBytes].some(
      (cap) => cap !== undefined && (!Number.isSafeInteger(cap) || cap < 1),
    )
  ) {
    throw new TypeError("Invalid routed index host.");
  }
  const signatures = new Map<string, string>();
  const digests = new Set<string>();
  const plans = immutable(snapshot(options.plans));
  for (const { handle, publication, owners } of plans) {
    if (
      !validName(publication) ||
      handle.scope !== "global" ||
      !Object.is(handle.formatVersion, 1) ||
      !verifyIndexDigest(handle) ||
      !owners.length ||
      new Set(owners).size !== owners.length ||
      !owners.every(validName)
    )
      throw new TypeError("Invalid routed index plan.");
    const id = canonicalIndexJson(indexId(handle));
    const key = canonicalIndexJson([id, handle.planDigest]);
    if (
      digests.has(key) ||
      (signatures.has(id) && signatures.get(id) !== signature(handle))
    ) {
      throw new TypeError("Conflicting routed index plans.");
    }
    digests.add(key);
    signatures.set(id, signature(handle));
    for (const name of owners) {
      if (
        Object.hasOwn(options.owners, name) &&
        options.owners[name].tenant !== options.tenant
      ) {
        throw new TypeError("The index owner belongs to another tenant.");
      }
    }
  }
  return plans;
}

export type CallerIdentity = Pick<
  RoutedIndexCaller,
  "subject" | "binding" | "tenant" | "expiresAt"
>;

export function callerIdentity(caller: RoutedIndexCaller): CallerIdentity {
  return {
    binding: caller.binding,
    tenant: caller.tenant,
    expiresAt: caller.expiresAt,
    subject: subjectOf(caller),
  };
}

function subjectOf(access: IndexReadAccess) {
  const { address, key } = access.subject;
  if (
    (address !== undefined && !validName(address)) ||
    (key !== undefined && !validName(key))
  )
    denied();
  return Object.freeze({
    ...(address !== undefined && { address }),
    ...(key !== undefined && { key }),
  });
}

async function admitted(
  access: IndexReadAccess,
  plan: RoutedIndexPlan,
): Promise<boolean> {
  const { handle } = plan;
  if (!decision(await access.admit(handle, indexId(handle)))) return false;
  const audiences = new Set(
    handle.dependencies.flatMap((source) => source.audiences ?? []),
  );
  if (handle.access?.audience) audiences.add(handle.access.audience);
  for (const name of audiences) {
    if (!decision(await access.audience(name))) return false;
  }
  return true;
}

async function intersects(
  left: () => boolean | Promise<boolean>,
  right: () => boolean | Promise<boolean>,
): Promise<boolean> {
  try {
    if (!decision(await left())) return false;
  } catch (error) {
    if (isIndexError(error) && error.code === "INDEX_DENIED") throw error;
    if (!decision(await right())) return false;
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  }
  return decision(await right());
}

function accessRevision(access: IndexReadAccess): string | number | null {
  if (!access.authorizationRevision) return null;
  return stamp(access.authorizationRevision());
}

function stamp(revision: unknown): string | number {
  if (typeof revision === "string" && revision.trim()) return revision;
  if (
    typeof revision === "number" &&
    Number.isSafeInteger(revision) &&
    revision >= 0
  )
    return revision;
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export class OwnerGrant {
  readonly access: IndexReadAccess;
  readonly revision: () => string;
  private delegate: IndexReadAccess;
  private observe: IndexReadAccess["observeRelease"];
  private pending: Promise<void> = Promise.resolve();

  constructor(
    caller: () => RoutedIndexCaller,
    private readonly owner: IndexReadAccess,
    delegation: IndexDelegation,
  ) {
    function checkBinding(access: Partial<IndexReadAccess>) {
      if (
        !access.subject ||
        access.binding !== delegation.binding ||
        access.subject.address !== delegation.subject.address ||
        access.subject.key !== delegation.subject.key
      ) {
        throw new IndexQueryError("INDEX_UNAVAILABLE");
      }
    }
    checkBinding(owner);
    this.delegate = owner;
    this.revision = () => {
      checkBinding(this.delegate);
      return canonicalIndexJson([
        accessRevision(caller()),
        accessRevision(this.delegate),
      ]);
    };
    this.access = Object.freeze<IndexReadAccess>({
      authorizationRevision: this.revision,
      observeRelease: (confirm, current) => this.observe?.(confirm, current),
      subject: delegation.subject,
      binding: delegation.binding,
      admit: (handle, id) =>
        sameId(id, delegation.id) &&
        handle.scope === "global" &&
        intersects(
          () => caller().admit(handle, id),
          () => this.delegate.admit(handle, id),
        ),
      audience: (name) =>
        intersects(
          () => caller().audience(name),
          () => this.delegate.audience(name),
        ),
      authorize: (id, branch, source, ancestors) =>
        intersects(
          () => caller().authorize(id, branch, source, ancestors),
          () => this.delegate.authorize(id, branch, source, ancestors),
        ),
    });
  }

  revalidate(
    renewed: OwnerGrant,
    check: () => Promise<boolean>,
    retain?: IndexReadAccess["observeRelease"],
  ): Promise<boolean> {
    const result = this.pending.then(async () => {
      this.delegate = renewed.owner;
      // A retained proof must run with the same renewed delegation, even if
      // another continuation used this grant between the two checks.
      if (retain)
        this.observe = (confirm, current) =>
          retain(
            (signal) => this.revalidate(renewed, () => confirm(signal)),
            current &&
              (() => {
                const active = this.delegate;
                this.delegate = renewed.owner;
                try {
                  return current();
                } finally {
                  this.delegate = active;
                }
              }),
          );
      try {
        return await check();
      } finally {
        this.observe = undefined;
        this.delegate = this.owner;
      }
    });
    this.pending = result.then(
      () => {},
      () => {},
    );
    return result;
  }
}

export type Admission = {
  readonly current: () => boolean;
  readonly binding: IndexRouteBinding;
  readonly entry: IndexCatalogEntry;
  readonly compatible: boolean;
  readonly entries: readonly IndexCatalogEntry[];
};

function combineCapabilities(
  plan: RoutedIndexPlan,
  entries: readonly IndexCatalogEntry[],
  options: RoutingIndexOptions,
): IndexCatalogEntry {
  const { handle } = plan;
  const complete = Boolean(
    handle.requiresComplete ||
    handle.requiresStrict ||
    handle.mode === "group" ||
    handle.kind !== "ordered",
  );
  const ceilings = { ...defaultIndexLimits };
  for (const key of Object.keys(ceilings) as (keyof typeof ceilings)[]) {
    for (const entry of entries)
      ceilings[key] = Math.min(ceilings[key], entry.limits[key]);
  }
  ceilings.maxCursors = Math.min(
    ceilings.maxCursors,
    options.maxCursors ?? Infinity,
  );
  ceilings.maxCursorBytes = Math.min(
    ceilings.maxCursorBytes,
    options.maxCursorBytes ?? Infinity,
  );
  ceilings.maxPinnedSnapshots = Math.min(
    ceilings.maxPinnedSnapshots,
    ceilings.maxCursors,
  );
  const limits = effectiveIndexLimits(handle, ceilings);
  const consistency = (["eventual", "complete"] as const).filter(
    (mode) =>
      (!complete || mode === "complete") &&
      entries.every((entry) => entry.modes.consistency.includes(mode)),
  );
  const textEmbeddings = (entries[0]?.modes.textEmbeddings ?? []).filter((i) =>
    entries.every((entry) => entry.modes.textEmbeddings?.includes(i)),
  );
  const supported = entries.every((entry) =>
    entry.modes.kinds.includes(handle.kind),
  );
  return {
    id: indexId(handle),
    signature: indexReadSignature(handle),
    defaults: {
      branch: "main",
      limit: limits.defaultPageSize,
      consistency: complete ? "complete" : "eventual",
      failOnProjectionError: complete,
    },
    modes: {
      consistency,
      snapshot:
        limits.snapshotLifetimeMs > 0 &&
        consistency.includes("complete") &&
        entries.every((entry) => entry.modes.snapshot),
      subscribe:
        !!options.watch && entries.every((entry) => entry.modes.subscribe),
      kinds: supported ? [handle.kind] : [],
      ...(textEmbeddings.length && { textEmbeddings }),
      isolatedSelectors: entries.every(
        (entry) => entry.modes.isolatedSelectors,
      ),
    },
    limits,
    externalProcessing: [],
  };
}

export class IndexRoutes {
  readonly plans: readonly RoutedIndexPlan[];
  private readonly backends: ReadonlyMap<string, RouterBackend>;
  private readonly policies = new Map<string, string>();

  constructor(
    backends: readonly RouterBackend[],
    readonly options: RoutingIndexOptions,
    private readonly revoke: (
      plan: RoutedIndexPlan,
      identity: CallerIdentity,
    ) => void,
  ) {
    this.plans = validatePlans(options);
    this.backends = new Map(backends.map((backend) => [backend.name, backend]));
  }

  async checkCaller(plan: RoutedIndexPlan, identity: CallerIdentity) {
    const caller = this.caller(identity);
    if (!(await admitted(caller, plan))) {
      this.revoke(plan, identity);
      denied();
    }
    return this.caller(identity);
  }

  caller(expected?: CallerIdentity): RoutedIndexCaller {
    try {
      const caller = this.options.caller();
      if (
        !caller?.subject ||
        !validName(caller.binding) ||
        caller.tenant !== this.options.tenant ||
        !Number.isSafeInteger(caller.expiresAt) ||
        caller.expiresAt <= Date.now() ||
        (expected !== undefined &&
          (caller.binding !== expected.binding ||
            caller.expiresAt !== expected.expiresAt ||
            caller.subject.key !== expected.subject.key ||
            caller.subject.address !== expected.subject.address))
      )
        denied();
      return caller;
    } catch (error) {
      throw indexFailure(error);
    }
  }

  resolve(handle: IndexHandle): RoutedIndexPlan {
    try {
      const unbound =
        handle.source === "package" && handle.packageName === undefined;
      const id = unbound ? undefined : indexId(handle);
      const matches = this.plans.filter((plan) =>
        id
          ? sameId(id, indexId(plan.handle))
          : plan.handle.source === "package" &&
            plan.handle.name === handle.name,
      );
      if (
        new Set(matches.map((plan) => canonicalIndexJson(indexId(plan.handle))))
          .size !== 1
      )
        denied();
      return (
        matches.find((plan) => plan.handle.planDigest === handle.planDigest) ??
        matches[0]
      );
    } catch {
      return denied();
    }
  }

  async reader(
    plan: RoutedIndexPlan,
    delegation: IndexDelegation,
    identity: CallerIdentity,
    budget: ReadBudget,
  ): Promise<{
    reader: RoutedIndexReader;
    grant: OwnerGrant;
    current: () => boolean;
  }> {
    checkBudget(budget);
    const { owner } = delegation;
    const backend = this.backends.get(owner);
    if (!backend || backend.health() === "down")
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    if (!Object.hasOwn(this.options.owners, owner))
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    const authority = this.options.owners[owner];
    if (authority.tenant !== delegation.tenant) denied();
    const request = immutable(delegation);
    const transferRevision = () =>
      authority.authorizationRevision
        ? stamp(authority.authorizationRevision(request))
        : null;
    const transfer = transferRevision();
    const granted = await authority.authorizeTransfer(request, budget.signal);
    if (granted === false) denied();
    checkBudget(budget);
    this.caller(identity);
    const grant = new OwnerGrant(() => this.caller(identity), granted, request);
    const revision = grant.revision();
    let reader: RoutedIndexReader;
    if (authority.bind) {
      if (!(await admitted(grant.access, plan))) denied();
      reader = await authority.bind(request, grant.access, budget.signal);
    } else {
      if (!backend.api.read)
        throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      const bound = bindModelIndexes(backend.api.read, grant.access);
      reader = {
        catalogCurrent: captureIndexCatalogRevision(bound),
        inspectIndexes: () => bound.inspectIndexes(),
        open: (handle, options) => openIndexPartition(bound, handle, options),
      };
    }
    return {
      reader,
      grant,
      current: () =>
        this.options.owners[owner] === authority &&
        authority.tenant === request.tenant &&
        backend.health() !== "down" &&
        transfer === transferRevision() &&
        revision === grant.revision() &&
        (!reader.catalogCurrent || decision(reader.catalogCurrent())),
    };
  }

  async admit(
    plan: RoutedIndexPlan,
    identity: CallerIdentity,
    operation: IndexRouteBinding["operation"],
    budget: ReadBudget,
  ): Promise<Admission> {
    budget.constrain(identity.expiresAt);
    const revision = accessRevision(this.caller(identity));
    const caller = await this.checkCaller(plan, identity);
    const { host, route, tenant } = this.options;
    const { publication, owners, handle } = plan;
    const binding: IndexRouteBinding = immutable({
      formatVersion: 1,
      host,
      route,
      tenant,
      publication,
      owners,
      id: indexId(handle),
      planDigest: handle.planDigest,
      kind: handle.kind,
      sources: handle.dependencies,
      subject: subjectOf(caller),
      binding: caller.binding,
      expiresAt: caller.expiresAt,
      deadline: Math.min(budget.deadline, caller.expiresAt),
      operation,
    });
    const checks = await together(
      owners.map(async (owner) => {
        const { reader, current } = await this.reader(
          plan,
          { ...binding, owner },
          identity,
          budget,
        );
        const catalog = decodeIndexCatalog(await reader.inspectIndexes());
        const found = catalog.entries.filter((entry) =>
          sameId(entry.id, binding.id),
        );
        if (!found.length) denied();
        if (found.length !== 1) throw new IndexQueryError("INDEX_UNAVAILABLE");
        return { entry: found[0], current };
      }),
    );
    const entries = checks.map(({ entry }) => entry);
    const entry = combineCapabilities(plan, entries, this.options);
    const compatible = entries.every(
      (item) =>
        canonicalIndexJson(item.signature) ===
        canonicalIndexJson(entry.signature),
    );
    return {
      binding,
      entry,
      entries,
      compatible,
      current: () =>
        revision === accessRevision(this.caller(identity)) &&
        checks.every((check) => check.current()),
    };
  }

  async withProviders(
    { binding, entry, entries, compatible }: Admission,
    budget: ReadBudget,
  ): Promise<IndexCatalogEntry> {
    if (!compatible || entry.signature.kind === "ordered") return entry;
    const disclosures = await this.disclosures(binding, entries, budget);
    return disclosures.length
      ? {
          ...entry,
          externalProcessing: disclosures.map((rule) => rule.name),
          disclosures,
        }
      : entry;
  }

  private async disclosures(
    binding: IndexRouteBinding,
    entries: readonly IndexCatalogEntry[],
    budget: ReadBudget,
  ) {
    const approved = [];
    for (const rule of entries[0].disclosures ?? []) {
      if (
        !entries.every(
          (entry) =>
            entry.externalProcessing.includes(rule.name) &&
            entry.disclosures?.filter((item) => item.name === rule.name)
              .length === 1 &&
            entry.disclosures.some(
              (item) => canonicalIndexJson(item) === canonicalIndexJson(rule),
            ),
        )
      )
        continue;
      const proofs = await together(
        binding.owners.map(async (owner) => {
          const authority = this.options.owners[owner];
          return authority.providerApproval?.(
            immutable({ ...binding, owner }),
            immutable(rule),
            budget.signal,
          );
        }),
      );
      const proof = proofs[0];
      if (
        !proof ||
        typeof proof !== "string" ||
        !proofs.every((value) => value === proof)
      )
        continue;
      const id = canonicalIndexJson([
        binding.id,
        binding.planDigest,
        rule.name,
      ]);
      const signature = indexDigest([rule, proof]);
      if (this.policies.has(id) && this.policies.get(id) !== signature)
        continue;
      this.policies.set(id, signature);
      approved.push(rule);
    }
    return approved;
  }

  async catalog(identity: CallerIdentity, budget: ReadBudget) {
    const revision = accessRevision(this.caller(identity));
    const guards: Array<() => boolean> = [];
    const catalog = new Map<string, IndexCatalogEntry>();
    for (const plan of this.plans) {
      try {
        const admission = await this.admit(plan, identity, "inspect", budget);
        if (!admission.compatible)
          throw new IndexQueryError("INDEX_UNAVAILABLE");
        const entry = await this.withProviders(admission, budget);
        guards.push(admission.current);
        catalog.set(canonicalIndexJson(entry.id), entry);
      } catch (error) {
        if (!isIndexError(error) || error.code !== "INDEX_DENIED") throw error;
      }
    }
    return {
      entries: [...catalog]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, entry]) => entry),
      current: () =>
        revision === accessRevision(this.caller(identity)) &&
        guards.every((current) => current()),
    };
  }
}
