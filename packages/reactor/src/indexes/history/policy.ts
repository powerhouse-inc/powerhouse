import { isRecord } from "../records.js";
import {
  historySourceFields,
  indexDigest,
  IndexQueryError,
  isHistoryBinding,
  normalizeIndexScalar,
  validatePackageIndex,
  type ExternalFactBinding,
  type HistoryBinding,
  type IndexHandle,
} from "document-model";
import type {
  ExternalFactAdapter,
  HistoricalDisclosureEvidence,
  HistoricalDisclosureRequest,
  HistorySource,
  IndexHistoryApproval,
  IndexHistoryPolicy,
  RetrospectiveGrant,
} from "./types.js";

export function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}
export function limit(): never {
  throw new IndexQueryError("INDEX_LIMIT");
}
function unsupported(): never {
  throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
}
export function named(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !!value &&
    value === value.trim() &&
    !value.includes("\0")
  );
}
export function integer(value: unknown, min = 0): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= min
  );
}

export function readFields(encoded: string): Record<string, unknown> {
  const value: unknown = JSON.parse(encoded);
  if (!isRecord(value)) unavailable();
  return value;
}

export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function instant(value: unknown): string {
  const normalized = normalizeIndexScalar(
    { type: "DateTime", codec: "datetime-v1", nullable: false },
    value,
  );
  if (typeof normalized !== "string") return unavailable();
  return normalized.slice(0, -1);
}

function consistentDates(grant: RetrospectiveGrant) {
  try {
    return instant(grant.from) < instant(grant.until);
  } catch {
    return false;
  }
}

function fieldSet(
  names: readonly string[],
  allowed: readonly string[],
): boolean {
  return (
    isList(names) &&
    new Set(names).size === names.length &&
    names.length === allowed.length &&
    names.every((name) => allowed.includes(name))
  );
}

function approvalCovers(
  binding: HistoryBinding,
  approval: IndexHistoryApproval,
): boolean {
  const mode = binding.kind === "external" ? "external" : binding.history;
  if (
    !named(approval.revision) ||
    approval.mode !== mode ||
    approval.purpose !== binding.purpose ||
    approval.audience !== binding.audience
  )
    return false;
  const fields = historySourceFields(binding);
  if (!fieldSet(approval.fields, Object.keys(fields))) return false;
  const grant = approval.retrospective;
  if (grant === undefined) return true;
  if (
    !isRecord(grant) ||
    binding.kind !== "operations" ||
    !named(grant.revision) ||
    grant.history !== mode ||
    grant.audience !== binding.audience ||
    !fieldSet(grant.fields, approval.fields) ||
    !consistentDates(grant)
  )
    return false;
  if (grant.events !== undefined) {
    return (
      !Object.hasOwn(grant, "occurrences") &&
      isList(grant.events) &&
      grant.events.length > 0 &&
      grant.events.every((event) => Object.hasOwn(binding.events, event))
    );
  }
  return (
    binding.history === "recorded" &&
    isList(grant.occurrences) &&
    grant.occurrences.length > 0 &&
    grant.occurrences.every(named)
  );
}

export function adapterFor(
  policy: IndexHistoryPolicy,
  binding: ExternalFactBinding,
): ExternalFactAdapter {
  const adapters = (policy.adapters ?? []).filter(
    (adapter) =>
      adapter.name === binding.adapter &&
      adapter.version === binding.adapterVersion,
  );
  const adapter = adapters[0];
  if (
    adapters.length !== 1 ||
    !named(adapter.revision) ||
    typeof adapter.read !== "function" ||
    typeof adapter.verify !== "function" ||
    typeof adapter.authorize !== "function" ||
    typeof adapter.erase !== "function"
  )
    unsupported();
  return adapter;
}

export function historySources(
  handle: IndexHandle,
  policy: IndexHistoryPolicy | undefined,
): HistorySource[] {
  const dependencies = handle.dependencies.filter(
    (dep) => dep.kind === "operations" || dep.kind === "external",
  );
  if (!dependencies.length) return [];
  if (
    !policy ||
    !named(policy.revision) ||
    !named(policy.origin) ||
    typeof policy.resolveCut !== "function" ||
    !isList(policy.approvals) ||
    Object.values(policy.limits ?? {}).some((value) => !integer(value, 1))
  )
    unsupported();
  validatePackageIndex(handle);
  return dependencies.map((dep) => {
    const { alias } = dep;
    const [binding] = handle.sources[alias];
    const columns = handle.columns[alias];
    if (!isHistoryBinding(binding) || binding.kind !== dep.kind) unsupported();
    const approvals = policy.approvals.filter(
      (item) => item.planDigest === handle.planDigest && item.source === alias,
    );
    if (approvals.length !== 1 || !approvalCovers(binding, approvals[0]))
      unsupported();
    if (binding.kind === "external") {
      adapterFor(policy, binding);
    } else if (
      typeof policy.authorize !== "function" ||
      (binding.history === "recorded" &&
        (binding.origin !== policy.origin ||
          policy.approvals.some(
            (item) =>
              item.mode === "effective" && item.audience === binding.audience,
          )))
    )
      unsupported();
    return { alias, binding, columns, approval: approvals[0] };
  });
}

export function historySignature(
  sources: readonly HistorySource[],
  policy: IndexHistoryPolicy | undefined,
): string | null {
  if (!sources.length || !policy) return null;
  const bindings = sources.map(({ approval, binding }) => [
    approval,
    binding.kind === "external" ? adapterFor(policy, binding).revision : null,
  ]);
  return indexDigest([
    policy.revision,
    policy.origin,
    bindings,
    policy.limits ?? {},
  ]);
}

export function indexHistoryBinding(
  handle: IndexHandle,
  policy: IndexHistoryPolicy | undefined,
): string | null {
  return historySignature(historySources(handle, policy), policy);
}

export function assertHistoryBindings(
  handle: IndexHandle,
  policy: IndexHistoryPolicy | undefined,
): void {
  historySources(handle, policy);
}

function retrospective(
  request: HistoricalDisclosureRequest,
  evidence: HistoricalDisclosureEvidence,
) {
  const grant = request.approval.retrospective;
  if (!grant) return false;
  const covered =
    grant.events?.includes(request.eventType) ??
    grant.occurrences?.includes(request.position.occurrence);
  if (!covered) return false;
  if (!named(evidence.eventInstant)) unavailable();
  const at = instant(evidence.eventInstant);
  return instant(grant.from) <= at && at < instant(grant.until);
}

export async function discloseEvent(
  policy: IndexHistoryPolicy,
  request: HistoricalDisclosureRequest,
): Promise<boolean> {
  const evidence = await policy.authorize?.(request);
  if (
    !evidence ||
    evidence.reference !== request.reference ||
    evidence.policyCut !== request.policyCut
  )
    unavailable();
  if (evidence.current === "deny" || evidence.content === "deny") return false;
  if (evidence.entitlement === "deny" && !retrospective(request, evidence))
    return false;
  if (request.binding.membership === "atEvent") {
    const membership = evidence.membership;
    if (
      !membership ||
      membership.ordering !== "coordinated" ||
      !named(membership.revision) ||
      membership.eventCut !== evidence.eventCut ||
      !named(evidence.eventCut)
    )
      unavailable();
    if (membership.path === "deny") return false;
    if (membership.path !== "allow") unavailable();
  }
  if (
    !named(evidence.eventCut) ||
    evidence.current !== "allow" ||
    evidence.content !== "allow" ||
    (evidence.entitlement !== "allow" && evidence.entitlement !== "deny")
  )
    unavailable();
  return true;
}
