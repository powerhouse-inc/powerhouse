import {
  canonicalIndexJson,
  compareIndexHits,
  evaluatePackageIndex,
  indexDigest,
  IndexQueryError,
  type IndexContribution,
  type IndexHit,
  type NormalizedIndexQuery,
} from "document-model";
import type { InstalledIndex } from "../catalog.js";
import {
  checkSignal,
  projectedValues,
  sameSnapshot,
  unavailable,
  validateApproval,
  verifySnapshot,
} from "./contract.js";
import type { ProviderDelivery, ServingProvider } from "./delivery.js";
import { registration, verifiedReceipt } from "./outbox.js";
import type { RequestRule } from "./policy.js";
import type { ProviderResource } from "./schema.js";
import type { IndexProviderMatch, IndexProviderProof } from "./types.js";

type VisibleRows = Readonly<Record<string, readonly IndexContribution[]>>;
export type RankedHits = ReturnType<typeof evaluatePackageIndex>;

interface Candidate {
  readonly row: ProviderResource;
  readonly parts: readonly IndexContribution[];
}

function localQuery(query: NormalizedIndexQuery) {
  if (!query.search || !Object.hasOwn(query.search, "externalProcessing"))
    return query;
  const { externalProcessing: _, ...search } = query.search;
  return { ...query, search };
}

function identity(hit: IndexHit | IndexContribution) {
  return canonicalIndexJson([hit.documentId, hit.branch, hit.itemId ?? null]);
}

function combine(
  plan: InstalledIndex,
  local: RankedHits,
  candidates: readonly Candidate[],
  matches: readonly IndexProviderMatch[],
): RankedHits {
  const byResource = new Map(candidates.map((c) => [c.row.resource, c]));
  const served = new Set(candidates.map((c) => c.row.documentId));
  const expected = new Map<string, IndexHit>();
  const hits: IndexHit[] = [];
  for (const hit of local) {
    if (!hit.documentId || !served.has(hit.documentId)) {
      hits.push(hit);
      continue;
    }
    const key = identity(hit);
    if (expected.has(key)) unavailable();
    expected.set(key, hit);
  }
  for (const match of matches) {
    const candidate = byResource.get(match.resource);
    if (
      !candidate ||
      match.revision !== candidate.row.revision ||
      !Number.isSafeInteger(match.position) ||
      match.position < 0 ||
      match.position >= candidate.parts.length
    )
      unavailable();
    const key = identity(candidate.parts[match.position]);
    const hit = expected.get(key);
    if (!hit || match.score !== hit.score || match.distance !== hit.distance)
      unavailable();
    expected.delete(key);
    hits.push(hit);
  }
  if (expected.size || hits.length !== local.length) unavailable();
  hits.sort((a, b) => compareIndexHits(plan.handle, a, b));
  return Object.assign(hits, {
    ...(local.ranking && { ranking: local.ranking }),
    ...(local.partial && { partial: true as const }),
  });
}

export interface ProviderRequestGuard {
  /** Recheck source witnesses, including container membership. */
  confirm(): Promise<boolean>;
  /** No asynchronous work between the last check and handing data to the adapter. */
  current(): boolean;
}

export class ProviderServing {
  constructor(
    private readonly delivery: ProviderDelivery,
    private readonly repair: () => void,
  ) {}

  async evaluate(
    plan: InstalledIndex,
    generation: string,
    rows: VisibleRows,
    query: NormalizedIndexQuery,
    signal: AbortSignal,
    guard?: ProviderRequestGuard,
  ): Promise<RankedHits> {
    const { origin, policy } = this.delivery.outbox;
    const choice = await policy.request(origin, plan, query);
    checkSignal(signal);
    const local = evaluatePackageIndex(
      plan.handle,
      rows,
      localQuery(query),
      undefined,
      plan.limits,
    );
    if (!choice) return local;
    const { rule, inputs } = choice;
    const provider = this.delivery.serving.get(rule.destination);
    if (!provider) return local;
    const { alias } = validateApproval(rule.index.grant, plan.handle);
    const permitted = rows[alias];
    const caps = provider.channel.target.adapter.capabilities;
    if (!permitted.length || permitted.length > caps.maxResources) return local;
    try {
      return await this.external(
        provider,
        rule,
        plan,
        generation,
        query.branch,
        inputs,
        permitted,
        local,
        signal,
        guard,
      );
    } catch {
      if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
      if (this.delivery.serving.get(rule.destination) === provider) {
        this.delivery.serving.delete(rule.destination);
        this.repair();
      }
      await policy.request(origin, plan, query);
      return local;
    }
  }

  private async external(
    provider: ServingProvider,
    rule: RequestRule,
    plan: InstalledIndex,
    generation: string,
    branch: string,
    inputs: Readonly<Record<string, unknown>>,
    visible: readonly IndexContribution[],
    local: RankedHits,
    signal: AbortSignal,
    guard?: ProviderRequestGuard,
  ) {
    const { origin, policy } = this.delivery.outbox;
    const { channel, incarnation, replica } = provider;
    const fields = [...rule.index.grant.fields].sort();
    const groups = new Map<string, IndexContribution[]>();
    for (const row of visible) {
      const parts = groups.get(row.documentId) ?? [];
      parts.push(row);
      groups.set(row.documentId, parts);
    }
    const rows = await this.delivery.outbox.visible(
      rule.index,
      plan,
      generation,
      branch,
      [...groups.keys()],
    );
    const candidates: Candidate[] = [];
    for (const row of rows) {
      checkSignal(signal);
      const parts = groups.get(row.documentId);
      if (
        !parts ||
        row.providerIncarnation !== incarnation ||
        !verifiedReceipt(row, replica) ||
        row.checksum !== indexDigest(projectedValues(fields, parts))
      )
        continue;
      if (!(await this.delivery.outbox.current(row, "query"))) {
        await this.delivery.outbox.retire(row);
        this.repair();
        continue;
      }
      candidates.push({ row, parts });
    }
    if (
      !candidates.length ||
      (plan.handle.kind === "hybrid" && candidates.length !== groups.size)
    )
      return local;
    const resources: IndexProviderProof[] = candidates.map(({ row }) => ({
      resource: row.resource,
      revision: row.revision,
      checksum: row.checksum,
    }));
    const references = resources.map((row) => row.resource);
    if (guard && (!(await guard.confirm()) || !guard.current())) return local;
    const first = await channel.inspect(references, signal);
    verifySnapshot(first, incarnation, resources);
    if (first.replica !== replica) unavailable();
    const request = crypto.randomUUID();
    const message = {
      request,
      incarnation,
      replica,
      snapshot: first.snapshot,
      resources,
      inputs,
    };
    if (
      new TextEncoder().encode(canonicalIndexJson(message)).length >
      channel.target.adapter.capabilities.maxBytes
    )
      return local;
    // Replica inspection and source authorization can each overlap withdrawal.
    if (guard && !(await guard.confirm())) return local;
    await this.requireLive(provider, rule, candidates);
    if (guard && !guard.current()) return local;
    const response = await channel.search(message, signal);
    verifySnapshot(response, incarnation, resources);
    if (
      !sameSnapshot(first, response) ||
      response.request !== request ||
      response.matches.length > visible.length
    )
      unavailable();
    const result = combine(plan, local, candidates, response.matches);
    if (guard && !guard.current()) return local;
    const latest = await channel.inspect(references, signal);
    verifySnapshot(latest, incarnation, resources);
    if (!sameSnapshot(latest, response)) unavailable();
    await this.requireLive(provider, rule, candidates);
    if (
      !policy.allowed(rule) ||
      !policy.allowed(rule.index) ||
      origin.incarnation !== rows[0].incarnation
    )
      unavailable();
    checkSignal(signal);
    return result;
  }

  private async requireLive(
    provider: ServingProvider,
    rule: RequestRule,
    candidates: readonly Candidate[],
  ) {
    const { origin, policy } = this.delivery.outbox;
    const records = candidates.map(({ row }) => registration(row));
    if (
      !(await policy.live(origin, rule)) ||
      !(await policy.options.inventory.covers(origin, records))
    )
      unavailable();
    const checks = [];
    for (const { row } of candidates) {
      const current = await this.delivery.outbox.current(row, "query");
      if (!current) unavailable();
      checks.push(current.permitted);
    }
    if (
      this.delivery.serving.get(rule.destination) !== provider ||
      !policy.allowed(rule) ||
      !checks.every((permitted) => permitted())
    )
      unavailable();
  }
}
