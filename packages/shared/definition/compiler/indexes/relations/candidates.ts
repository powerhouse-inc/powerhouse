import { canonicalDigest } from "../../../kernel/primitives.js";
import type { IndexHandle } from "../contract.js";
import { isList, reject } from "./checks.js";
import type {
  Contribution,
  PackagePlan,
  Probe,
  QueryPlan,
  SourceRows,
} from "./plan.js";

type FrameRow = Contribution & {
  readonly derived?: { readonly grain?: string };
};
export type Frame = Readonly<Record<string, FrameRow | null>>;
type Candidates = (frame: Frame) => readonly Contribution[];
type Exchange = {
  readonly left: string;
  readonly right: string;
  readonly probes: readonly Probe[];
  readonly direct?: Probe;
};
type Link = {
  readonly key: string;
  readonly left: Set<string>;
};
type Side = "left" | "right";

export interface IndexCandidateKey {
  readonly binding: string;
  readonly lookup: string;
  readonly targetAlias: string;
  readonly targetId?: string;
}

export interface IndexCandidateObservation extends IndexCandidateKey {
  readonly side: Side;
  readonly member: string;
}

export interface IndexCandidateLink {
  readonly binding: string;
  readonly lookup: string;
  readonly side: Side;
  readonly member: string;
  readonly positive?: boolean;
}

export function hasIndexCandidates(handle: IndexHandle): handle is PackagePlan {
  return (
    handle.source === "package" &&
    "execution" in handle &&
    handle.execution === "materialized"
  );
}

interface Route {
  readonly exchange: Exchange;
  readonly side: Side;
  readonly binding: string;
}

const routes = new WeakMap<PackagePlan, Map<string, Route[]>>();

function candidateRoutes(plan: PackagePlan): Map<string, Route[]> {
  const known = routes.get(plan);
  if (known) return known;
  const byAlias = new Map<string, Route[]>();
  const seen = new Set<string>();
  visitProbes(plan, (alias, probes) => {
    for (const exchange of exchanges(alias, probes)) {
      const signature = exchangeId(exchange);
      if (seen.has(signature)) continue;
      seen.add(signature);
      const binding = canonicalDigest(signature);
      for (const side of ["left", "right"] as const) {
        const name = exchange[side];
        const group = byAlias.get(name) ?? [];
        group.push({ exchange, side, binding });
        byAlias.set(name, group);
      }
    }
  });
  routes.set(plan, byAlias);
  return byAlias;
}

export function indexCandidateTargets(
  handle: IndexHandle,
  alias: string,
  documentId: string,
  branch: string,
): readonly IndexCandidateKey[] {
  if (!hasIndexCandidates(handle)) return [];
  const keys: IndexCandidateKey[] = [];
  for (const { binding, exchange, side } of candidateRoutes(handle).get(
    alias,
  ) ?? []) {
    if (side === "right" && exchange.direct) {
      keys.push({
        binding,
        lookup: canonicalDigest(JSON.stringify([branch, documentId])),
        targetAlias: alias,
        targetId: documentId,
      });
    }
  }
  return keys;
}

export function indexCandidateObservations(
  handle: IndexHandle,
  alias: string,
  row: Contribution,
): readonly IndexCandidateObservation[] {
  if (!hasIndexCandidates(handle)) return [];
  const observations: IndexCandidateObservation[] = [];
  const group = candidateRoutes(handle).get(alias);
  if (!group) return [];
  const member = canonicalDigest(identity(handle, alias, row));
  for (const { exchange, side, binding } of group) {
    const { direct } = exchange;
    const value = key(exchange, side, row);
    if (value === undefined) continue;
    const targetId = direct
      ? side === "left"
        ? column(row, direct.outer.name)
        : row.documentId
      : undefined;
    observations.push({
      binding,
      member,
      side,
      lookup: canonicalDigest(value),
      targetAlias: exchange.right,
      ...(typeof targetId === "string" ? { targetId } : {}),
    });
  }
  return observations;
}

type Evidence = ReadonlyMap<string, IndexCandidateLink>;

function observedLinks(
  observations: readonly IndexCandidateLink[],
): Map<string, Evidence> {
  const result = new Map<string, Map<string, IndexCandidateLink>>();
  for (const link of observations) {
    const byMember =
      result.get(link.binding) ?? new Map<string, IndexCandidateLink>();
    byMember.set(link.side + link.member, link);
    result.set(link.binding, byMember);
  }
  return result;
}

export function column(row: FrameRow | null, name: string): unknown {
  if (!row) return null;
  if (row.derived) return row.columns[name];
  if (name === "$id") return row.documentId;
  if (name === "$itemId") return row.itemId;
  return row.columns[name];
}

function exchanges(alias: string, probes: readonly Probe[]): Exchange[] {
  const byAlias = new Map<string, Probe[]>();
  for (const probe of probes) {
    const same = byAlias.get(probe.outer.alias);
    if (same) same.push(probe);
    else byAlias.set(probe.outer.alias, [probe]);
  }
  return [...byAlias].map(([left, probes]) => ({
    left,
    right: alias,
    probes,
    direct: probes.find((probe) => probe.column === "$id"),
  }));
}

function exchangeId(exchange: Exchange): string {
  return JSON.stringify([
    exchange.left,
    exchange.right,
    exchange.probes.map((p) => [p.outer.name, p.column]),
  ]);
}

function key(
  exchange: Exchange,
  side: Side,
  row: Contribution,
  exact = false,
): string | undefined {
  if (exchange.direct && !exact) {
    const target =
      side === "right"
        ? row.documentId
        : column(row, exchange.direct.outer.name);
    return target == null ? undefined : JSON.stringify([row.branch, target]);
  }
  const terms = exchange.probes.map((probe) =>
    column(row, side === "left" ? probe.outer.name : probe.column),
  );
  return terms.some((value) => value == null)
    ? undefined
    : JSON.stringify([row.branch, ...terms]);
}

function identity(plan: PackagePlan, alias: string, row: Contribution): string {
  const binding = plan.sources[alias][0];
  if (
    binding.kind === "index" &&
    binding.handle.mode === "set" &&
    typeof row.setKey !== "string"
  )
    reject("INDEX_UNAVAILABLE");
  return JSON.stringify([
    alias,
    row.documentId,
    row.branch,
    row.itemId,
    row.setKey,
    binding.kind === "drive-folder" ? row.columns.nodeId : null,
  ]);
}

class PositivePairs {
  private readonly left = new Map<string, Link>();
  private readonly right = new Map<string, Link>();

  constructor(
    private readonly plan: PackagePlan,
    readonly exchange: Exchange,
    sources: SourceRows,
    evidence?: Evidence,
  ) {
    if (!this.connect(sources, evidence)) {
      this.left.clear();
      this.right.clear();
    }
  }

  private connect(sources: SourceRows, evidence?: Evidence): boolean {
    const links = new Map<string, Link>();
    const missing = new Set<Link>();
    for (const side of ["left", "right"] as const) {
      const alias = this.exchange[side];
      if (!isList(sources[alias])) reject("INDEX_UNAVAILABLE");
      for (const row of sources[alias]) {
        const value = key(this.exchange, side, row);
        if (value === undefined) continue;
        const id = identity(this.plan, alias, row);
        const record = evidence?.get(side + canonicalDigest(id));
        if (evidence && !record) return false;
        const group = record?.lookup ?? value;
        let link = links.get(group);
        if (!link) {
          if (record && canonicalDigest(value) !== record.lookup) return false;
          link = {
            key: value,
            left: new Set<string>(),
          };
          links.set(group, link);
        }
        if (link.key !== value) return false;
        if (record?.positive === false) missing.add(link);
        if (side === "right" && missing.has(link)) return false;
        if (side === "left") link.left.add(id);
        const previous = this[side].get(id);
        if (previous && previous !== link) reject("INDEX_UNAVAILABLE");
        this[side].set(id, link);
      }
    }
    return true;
  }

  dependents(row: Contribution): readonly string[] {
    return [
      ...(this.right.get(identity(this.plan, this.exchange.right, row))?.left ??
        []),
    ];
  }

  authorize(sources: SourceRows): Candidates | undefined {
    const outer = new WeakMap<Contribution, Link | string>();
    const visible = new Map<Link | string, Contribution[]>();
    const residual = this.exchange.direct && this.exchange.probes.length > 1;
    for (const side of ["left", "right"] as const) {
      const alias = this.exchange[side];
      for (const row of sources[alias]) {
        const value = key(this.exchange, side, row);
        if (value === undefined) continue;
        const link = this[side].get(identity(this.plan, alias, row));
        if (!link || link.key !== value) return;
        const bucket = residual ? key(this.exchange, side, row, true) : link;
        if (bucket === undefined) continue;
        if (side === "left") outer.set(row, bucket);
        else if (link.left.size) {
          const matches = visible.get(bucket);
          if (matches) matches.push(row);
          else visible.set(bucket, [row]);
        }
      }
    }
    return (frame) => {
      const row = frame[this.exchange.left];
      const link = row && outer.get(row);
      return link ? (visible.get(link) ?? []) : [];
    };
  }
}

function visitProbes(
  plan: PackagePlan,
  visit: (alias: string, probes: readonly Probe[]) => void,
  query: QueryPlan = plan.query,
): void {
  if (query.kind !== "select") {
    for (const arm of query.arms) visitProbes(plan, visit, arm);
    return;
  }
  function visitStored(alias: string, probes: readonly Probe[]): void {
    if (
      probes.length &&
      Object.hasOwn(plan.sources, alias) &&
      probes.every(({ outer }) => Object.hasOwn(plan.sources, outer.alias))
    )
      visit(alias, probes);
  }
  visitStored(query.from, query.probes);
  for (const join of query.joins) visitStored(join.alias, join.probes);
  if (query.derived) visitProbes(plan, visit, query.derived);
  for (const child of query.exists) visitProbes(plan, visit, child);
}

function intersect(links: readonly Candidates[]): Candidates {
  if (links.length === 1) return links[0];
  const cache = new WeakMap<readonly Contribution[], Set<Contribution>>();
  return (frame) => {
    const [first, ...others] = links.map((choose) => choose(frame));
    if (!first.length || others.some((bucket) => !bucket.length)) return [];
    const membership = others.map((bucket) => {
      const known = cache.get(bucket);
      if (known) return known;
      const set = new Set(bucket);
      cache.set(bucket, set);
      return set;
    });
    return first.filter((row) => membership.every((set) => set.has(row)));
  };
}

export class IndexCandidateProjection {
  private readonly pairs = new Map<string, PositivePairs>();
  private readonly planDigest: string;

  constructor(
    plan: IndexHandle,
    sources: SourceRows,
    observations?: readonly IndexCandidateLink[],
  ) {
    if (!hasIndexCandidates(plan)) reject("INDEX_CAPABILITY_MISSING");
    const links = observations && observedLinks(observations);
    this.planDigest = plan.planDigest;
    visitProbes(plan, (alias, probes) => {
      for (const exchange of exchanges(alias, probes)) {
        const signature = exchangeId(exchange);
        if (!this.pairs.has(signature)) {
          const evidence = links?.get(canonicalDigest(signature));
          if (links && !evidence) continue;
          this.pairs.set(
            signature,
            new PositivePairs(plan, exchange, sources, evidence),
          );
        }
      }
    });
  }

  dependents(alias: string, row: Contribution): readonly string[] {
    const result = new Set<string>();
    for (const pair of this.pairs.values()) {
      if (pair.exchange.right === alias)
        for (const key of pair.dependents(row)) result.add(key);
    }
    return [...result];
  }

  authorize(
    plan: PackagePlan,
    sources: SourceRows,
  ): ReadonlyMap<readonly Probe[], Candidates> {
    if (
      plan.execution !== "materialized" ||
      plan.planDigest !== this.planDigest
    )
      reject("INDEX_UNAVAILABLE");
    const visible = new Map<PositivePairs, Candidates>();
    const match = new Map<readonly Probe[], Candidates>();
    visitProbes(plan, (alias, probes) => {
      const links: Candidates[] = [];
      for (const exchange of exchanges(alias, probes)) {
        const pair = this.pairs.get(exchangeId(exchange));
        if (!pair) return;
        const choose = visible.get(pair) ?? pair.authorize(sources);
        if (!choose) return;
        visible.set(pair, choose);
        links.push(choose);
      }
      match.set(probes, intersect(links));
    });
    return match;
  }
}
