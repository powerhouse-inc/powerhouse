import {
  canonicalIndexJson,
  IndexQueryError,
  permitsIndexDependency,
  validateIndexRestrictions,
  type IndexDependency,
  type IndexRestriction,
} from "document-model";
import type { Transaction } from "kysely";
import type { Database } from "../core/types.js";
import type {
  IndexHostPolicy,
  ModelIndexPackage,
  InstalledIndex,
} from "./catalog.js";
import { fenceStorage } from "./withdrawal.js";

export interface IndexRestrictionSet {
  readonly tenant: string;
  readonly revision: string;
  readonly rules: readonly IndexRestriction[];
}

function ordered<T>(entries: ReadonlyMap<string, T>) {
  return [...entries.keys()].sort().map((key) => entries.get(key)!);
}

function consolidate(rules: readonly IndexRestriction[]): IndexRestriction[] {
  validateIndexRestrictions(rules);
  const sources = new Map<
    string,
    {
      documentType: string;
      version: number;
      paths: Map<string, readonly string[]>;
    }
  >();
  for (const { documentType, version, deny } of rules) {
    const key = canonicalIndexJson([documentType, version]);
    const source = sources.get(key) ?? {
      documentType,
      version,
      paths: new Map<string, readonly string[]>(),
    };
    for (const path of deny)
      source.paths.set(canonicalIndexJson(path), [...path]);
    sources.set(key, source);
  }
  return ordered(sources).map(({ documentType, version, paths }) => ({
    documentType,
    version,
    deny: ordered(paths),
  }));
}

export function catalogRestrictions(
  { tenant, revision, restrictions }: IndexHostPolicy,
  packages: readonly ModelIndexPackage[],
  previous?: IndexRestrictionSet,
): IndexRestrictionSet {
  const retained =
    previous?.tenant === tenant && previous.revision === revision
      ? previous.rules
      : [];
  return {
    tenant,
    revision,
    rules: consolidate([
      ...retained,
      ...(restrictions ?? []),
      ...packages.flatMap((source) => source.indexRestrictions ?? []),
    ]),
  };
}

export function sourceRestrictions(
  dependencies: readonly IndexDependency[],
  rules: readonly IndexRestriction[],
) {
  return rules.filter(({ documentType, version }) =>
    dependencies.some(
      (dep) => dep.documentType === documentType && dep.version === version,
    ),
  );
}

export function forbidsIndex(
  dependencies: readonly IndexDependency[],
  rules: readonly IndexRestriction[],
) {
  return dependencies.some(
    (dependency) => !permitsIndexDependency(dependency, rules),
  );
}

export class IndexRestrictionsChanged extends Error {
  constructor(readonly accepted: IndexRestrictionSet) {
    super("Recompile the catalog with the accepted field restrictions.");
  }
}

async function readRestrictions(
  trx: Transaction<Database>,
  tenant: string,
  revision: string,
) {
  const row = await trx
    .selectFrom("IndexRestrictionSet")
    .select("rules")
    .where("tenant", "=", tenant)
    .where("revision", "=", revision)
    .executeTakeFirst();
  if (!row) return [];
  const rules: unknown = JSON.parse(row.rules);
  validateIndexRestrictions(rules);
  return rules;
}

// Lease renewals may replay a previously compiled plan without proposing a catalog.
export async function prohibitedLeases(
  trx: Transaction<Database>,
  plans: Iterable<InstalledIndex>,
) {
  const known = new Map<string, readonly IndexRestriction[]>();
  const denied = new Set<string>();
  for (const plan of plans) {
    const tenant = plan.deployment?.tenant;
    const revision = plan.policyRevision;
    if (tenant === undefined || !revision)
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    const key = canonicalIndexJson([tenant, revision]);
    let rules = known.get(key);
    if (!rules) {
      rules = await readRestrictions(trx, tenant, revision);
      known.set(key, rules);
    }
    if (forbidsIndex(plan.handle.dependencies, rules)) denied.add(plan.binding);
  }
  return denied;
}

// Registration and restriction changes share the route lock. A peer that checked
// the old policy before acquiring it must compile again before it obtains a lease.
export async function acceptRestrictions(
  trx: Transaction<Database>,
  proposal: IndexRestrictionSet,
  journalRequired: boolean,
) {
  const { tenant, revision, rules } = proposal;
  const prior = await readRestrictions(trx, tenant, revision);
  const serialized = canonicalIndexJson(rules);
  if (canonicalIndexJson(prior) === serialized) return [];
  const merged = consolidate([...prior, ...rules]);
  if (canonicalIndexJson(merged) !== serialized)
    throw new IndexRestrictionsChanged({ tenant, revision, rules: prior });
  await trx
    .insertInto("IndexRestrictionSet")
    .values({ tenant, revision, rules: serialized })
    .onConflict((c) =>
      c.columns(["tenant", "revision"]).doUpdateSet({ rules: serialized }),
    )
    .execute();

  // Include deployments that belong only to peers or to a now-unloaded package.
  const withdrawals = [];
  const deployments = await trx
    .selectFrom("IndexDeployment")
    .select(["authority", "binding", "incarnation", "dependencies"])
    .where("tenant", "=", tenant)
    .where("policyRevision", "=", revision)
    .orderBy("binding")
    .execute();
  for (const { authority, binding, incarnation, dependencies } of deployments) {
    if (!forbidsIndex(dependencies, rules)) continue;
    withdrawals.push(
      await fenceStorage(
        trx,
        {
          authority,
          binding,
          policyRevision: revision,
          deployment: { tenant, incarnation },
        },
        journalRequired,
      ),
    );
  }
  return withdrawals;
}
