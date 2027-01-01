import type {
  IndexHandle,
  IndexId,
} from "@powerhousedao/shared/definition/internal";
import {
  canonicalDigest,
  canonicalJson,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import { compareIds } from "./contract.js";
import {
  changeActions,
  changeKinds,
  type IndexAbsence,
  type IndexChange,
  type IndexManifest,
  type IndexManifestPlan,
  type IndexPublication,
} from "./types.js";

type Cause = IndexChange["causes"][number];
type Action = IndexChange["actions"][number];
type Change = IndexChange["change"];
type Effects = {
  readonly changes: Set<Change>;
  readonly actions: Set<Action>;
  readonly causes: Set<Cause>;
};

function effects(): Effects {
  return { changes: new Set(), actions: new Set(), causes: new Set() };
}

function mark(
  result: Effects,
  change: Change,
  cause: Cause,
  ...actions: Action[]
) {
  result.changes.add(change);
  result.causes.add(cause);
  for (const action of actions) result.actions.add(action);
}

function summarize(result: Effects) {
  return {
    change:
      changeKinds.find((change) => result.changes.has(change)) ?? "unchanged",
    causes: [...result.causes].sort(compareCodeUnits),
    actions: changeActions.filter((action) => result.actions.has(action)),
  };
}

function differs(a: unknown, b: unknown) {
  return a === undefined || b === undefined
    ? a !== b
    : canonicalJson(a) !== canonicalJson(b);
}

function dependentsOf(manifests: readonly IndexManifest[]) {
  const out = new Map<string, Map<string, IndexId>>();
  for (const manifest of manifests)
    for (const { id, plan } of manifest.plans) {
      for (const dep of plan.dependencies)
        if (dep.index) {
          const key = canonicalJson([
            dep.documentType,
            dep.version,
            dep.index.name,
          ]);
          let targets = out.get(key);
          if (!targets) out.set(key, (targets = new Map<string, IndexId>()));
          targets.set(canonicalJson(id), id);
        }
    }
  return (id: IndexId) => {
    const next = [canonicalJson(id)];
    const found = new Map<string, IndexId>();
    for (const current of next)
      for (const [key, target] of out.get(current) ?? []) {
        if (found.has(key)) continue;
        found.set(key, target);
        next.push(key);
      }
    return [...found.values()].sort(compareIds);
  };
}

function accessPolicy(plan: IndexHandle) {
  return [
    plan.scope,
    plan.access ?? null,
    plan.dependencies.map((d) => d.audiences ?? []),
  ];
}

function storage(plan: IndexManifestPlan["plan"]) {
  return plan.source === "package" ? plan.execution : "model";
}

function derivation(plan: IndexManifestPlan["plan"]) {
  const {
    planDigest: _,
    access: _policy,
    scope: _scope,
    dependencies: _dependencies,
    limits: _limits,
    ...base
  } = plan;
  if (base.source === "model") {
    const { selector: _selector, ...rest } = base;
    return rest;
  }
  const { execution: _execution, ...rest } = base;
  return rest;
}

function changedArmOrder(
  a: IndexManifestPlan["plan"],
  b: IndexManifestPlan["plan"],
) {
  if (
    a.source !== "package" ||
    b.source !== "package" ||
    a.query.kind === "select" ||
    b.query.kind === "select"
  )
    return false;
  const old = a.query.arms.map((arm) => canonicalJson(arm));
  const now = b.query.arms.map((arm) => canonicalJson(arm));
  return (
    differs(old, now) &&
    !differs(old.sort(compareCodeUnits), now.sort(compareCodeUnits))
  );
}

function lostVersion(before: IndexManifestPlan, after: IndexManifestPlan) {
  return before.coverage.some((old) =>
    old.coveredVersions.some(
      (version) =>
        !after.coverage.some(
          (source) =>
            source.documentType === old.documentType &&
            source.coveredVersions.includes(version),
        ),
    ),
  );
}

function policiesFor(plan: IndexHandle, manifest: IndexManifest) {
  return manifest.restrictions.filter((r) =>
    plan.dependencies.some(
      (d) => d.documentType === r.documentType && d.version === r.version,
    ),
  );
}

function planImpact(
  before: IndexManifestPlan,
  after: IndexManifestPlan,
  previous: IndexManifest,
  next: IndexManifest,
) {
  const result = effects();
  const a = before.plan;
  const b = after.plan;
  if (
    differs(accessPolicy(a), accessPolicy(b)) ||
    differs(policiesFor(a, previous), policiesFor(b, next))
  )
    mark(result, "rebind", "policy", "rebind");
  if (differs(a.limits, b.limits)) {
    mark(result, "rebind", "policy", "rebind");
    const caps = ["items", "rows", "bytes", "keyBytes"];
    if (storage(a) === "materialized" || storage(b) === "materialized")
      caps.push("maxRows", "maxGroups", "maxCombinations");
    if (caps.some((key) => a.limits?.[key] !== b.limits?.[key]))
      mark(result, "rebuild", "storage", "rebuild");
  }
  if (storage(a) !== storage(b)) mark(result, "rebuild", "storage", "rebuild");
  if (differs(before.coverage, after.coverage)) {
    if (lostVersion(before, after))
      mark(result, "breaking", "coverage", "rebuild", "migrateConsumers");
    else mark(result, "rebind", "coverage", "rebind");
  }
  if (differs(before.signature, after.signature) || changedArmOrder(a, b))
    mark(result, "breaking", "signature", "migrateConsumers");
  if (
    differs(
      [a.key, a.include, a.itemId ?? null, a.parameters ?? {}],
      [b.key, b.include, b.itemId ?? null, b.parameters ?? {}],
    )
  )
    mark(result, "rebuild", "codec", "rebuild");
  if (differs(before.operators, after.operators))
    mark(result, "rebuild", "operator", "rebuild");
  if (
    a.source === "model" &&
    b.source === "model" &&
    differs(a.selector, b.selector)
  )
    mark(result, "rebuild", "selector", "rebuild");
  const deps = (plan: IndexHandle) =>
    plan.dependencies.map(({ audiences: _, ...dep }) => dep);
  if (differs(deps(a), deps(b)))
    mark(result, "rebuild", "dependency", "rebuild");
  if (differs(previous.sourceEvidence.packages, next.sourceEvidence.packages))
    mark(result, "rebind", "dependency", "rebind");
  if (differs(derivation(a), derivation(b)))
    mark(result, "rebuild", "source", "rebuild");
  if (!result.changes.size && a.planDigest !== b.planDigest)
    mark(result, "rebuild", "source", "rebuild");
  return result;
}

function publicContract(binding: IndexPublication["binding"]) {
  const {
    container,
    result,
    keyNames,
    arguments: args,
    scope,
    armTypes,
    list,
  } = binding;
  return {
    container,
    result,
    keyNames,
    args,
    scope,
    ...(armTypes && { armTypes }),
    ...(list && {
      limit: list.limit,
      output: Object.keys(list.projection).sort(compareCodeUnits),
    }),
  };
}

function publicationImpact(before: IndexPublication, after: IndexPublication) {
  const result = effects();
  const a = before.binding;
  const b = after.binding;
  if (!differs(before, after)) return result;
  mark(result, "rebind", "publication", "rebind");
  if (differs(a.audience, b.audience))
    mark(result, "rebind", "policy", "rebind");
  if (differs(publicContract(a), publicContract(b)))
    mark(result, "breaking", "signature", "migrateConsumers");
  return result;
}

function existence(
  verified: boolean,
  before: boolean,
  after: boolean,
  publication: boolean,
) {
  const result = effects();
  const cause = publication ? "publication" : "inventory";
  if (!verified) mark(result, "unverified", cause, "verifyBaseline");
  else if (!after)
    mark(
      result,
      "removed",
      cause,
      "migrateConsumers",
      "drain",
      ...(publication ? [] : ["retire" as const]),
    );
  else if (!before)
    mark(result, "added", cause, publication ? "rebind" : "backfill");
  return result;
}

function unionByKey<T>(
  before: readonly T[],
  after: readonly T[],
  key: (item: T) => string,
) {
  const old = new Map(before.map((p) => [key(p), p]));
  const now = new Map(after.map((p) => [key(p), p]));
  return [...new Set([...old.keys(), ...now.keys()])].map((k) => ({
    before: old.get(k),
    after: now.get(k),
  }));
}

export function compareIndexManifests(
  baseline: IndexManifest | IndexAbsence | undefined,
  candidate: IndexManifest,
): IndexChange[] {
  const previous =
    baseline?.kind === "powerhouse.index-manifest" ? baseline : undefined;
  const dependents = dependentsOf(
    previous ? [previous, candidate] : [candidate],
  );
  const verified = baseline !== undefined;
  const changes: IndexChange[] = [];
  const plans = unionByKey(previous?.plans ?? [], candidate.plans, (entry) =>
    canonicalJson(entry.id),
  );
  for (const { before, after } of plans) {
    const id = (after ?? before)!.id;
    const impact =
      before && after && previous
        ? planImpact(before, after, previous, candidate)
        : existence(verified, !!before, !!after, false);
    changes.push({
      id,
      dependents: dependents(id),
      ...(verified && { beforeDigest: before?.plan.planDigest ?? null }),
      afterDigest: after?.plan.planDigest ?? null,
      ...summarize(impact),
    });
  }
  const fields = unionByKey(
    previous?.publications ?? [],
    candidate.publications,
    (p) => canonicalJson([p.subgraph, p.coordinate]),
  );
  for (const { before, after } of fields) {
    const { target: id, coordinate, subgraph } = (after ?? before)!;
    const impact =
      before && after
        ? publicationImpact(before, after)
        : existence(verified, !!before, !!after, true);
    changes.push({
      id,
      publication: [subgraph, coordinate],
      dependents: dependents(id),
      ...(verified && {
        beforeDigest: before ? canonicalDigest(before.binding) : null,
      }),
      afterDigest: after ? canonicalDigest(after.binding) : null,
      ...summarize(impact),
    });
  }
  return changes.sort(compareChanges);
}

export function compareChanges(a: IndexChange, b: IndexChange) {
  return (
    compareIds(a.id, b.id) ||
    compareCodeUnits(a.publication?.[0] ?? "", b.publication?.[0] ?? "") ||
    compareCodeUnits(a.publication?.[1] ?? "", b.publication?.[1] ?? "")
  );
}
