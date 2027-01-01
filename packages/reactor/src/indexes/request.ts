import { groupDocumentType } from "@powerhousedao/shared/document-model";
import { requireEmbeddings } from "./embeddings.js";
import { dataRecord } from "./records.js";
import { limitDuration, withDeadline } from "./deadline.js";
import type { Witness } from "./execution.js";
import { advancedAfterCut, type IndexReadCut } from "./cuts.js";
import {
  captureIndexOptions,
  IndexQueryError,
  normalizeIndexQuery,
  type IndexHandle,
  type NormalizedIndexQuery,
} from "document-model";
import type { ConsistencyToken } from "../shared/types.js";
import {
  admitted,
  IndexVisibility,
  subjectFor,
  type ReaderContext,
} from "./access.js";
import { resolveIndexBarrier, type IndexBarrierOccurrence } from "./barrier.js";
import type { InstalledIndex } from "./catalog.js";

export interface CapturedRead {
  readonly options: Readonly<Record<string, unknown>>;
  readonly signal?: AbortSignal;
  readonly token?: ConsistencyToken;
}

export function captureIndexProof(value: unknown): ConsistencyToken {
  const token = dataRecord(value);
  const proof = Object.hasOwn(token, "indexBarrier")
    ? token.indexBarrier
    : undefined;
  if (
    !Object.hasOwn(token, "version") ||
    token.version !== 1 ||
    proof === undefined
  ) {
    return { version: 1, createdAtUtcIso: "", coordinates: [] };
  }
  return {
    version: 1,
    createdAtUtcIso: "",
    coordinates: [],
    indexBarrier: typeof proof === "string" ? proof : "",
  };
}

function capture(value: unknown): CapturedRead {
  const { signal, consistencyToken, ...options } = dataRecord(value);
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new TypeError();
  const token =
    consistencyToken === undefined
      ? undefined
      : captureIndexProof(consistencyToken);
  return { signal, token, options: captureIndexOptions(options) };
}

export function captureRead(value: unknown = {}): CapturedRead | undefined {
  try {
    return capture(value);
  } catch {
    return undefined;
  }
}

export function normalized(
  plan: InstalledIndex,
  read?: CapturedRead,
): NormalizedIndexQuery {
  if (!read) throw new IndexQueryError("INDEX_INVALID_QUERY");
  return normalizeIndexQuery(plan.handle, read.options, plan.limits);
}

export { withDeadline };

export function withReadDeadline<T>(
  context: ReaderContext,
  read: Pick<CapturedRead, "signal" | "options"> | undefined,
  run: (signal: AbortSignal) => Promise<T>,
) {
  const session = context.store.sessionSignal;
  if (!session) return withDeadline(read, run);
  if (session.aborted)
    return Promise.reject(new IndexQueryError("INDEX_DENIED"));
  const signal = read?.signal
    ? AbortSignal.any([session, read.signal])
    : session;
  return withDeadline({ options: read?.options ?? {}, signal }, run).catch(
    (error: unknown) => {
      if (session.aborted) throw new IndexQueryError("INDEX_DENIED");
      throw error;
    },
  );
}

export async function prepare(
  context: ReaderContext,
  handle: IndexHandle,
  read: CapturedRead | undefined,
  signal: AbortSignal,
) {
  const plan = context.store.identify(handle);
  if (plan.limits) limitDuration(signal, plan.limits.maxTimeoutMs);
  const digest = handle.planDigest;
  const subject = subjectFor(context);
  if (!(await admitted(context, subject, plan)))
    throw new IndexQueryError("INDEX_DENIED");
  signal.throwIfAborted();
  const query = normalized(plan, read);
  if (context.store.policy.local) {
    await context.store.checkSession();
    context.store.requireReady(plan);
  }
  const visibility = new IndexVisibility(context, subject, plan, query, signal);
  await visibility.authorizeContainers();
  if (plan.handle.planDigest !== digest)
    throw new IndexQueryError("INDEX_PLAN_MISMATCH");
  if (plan.blocked === "ACTIVATING")
    throw new IndexQueryError("INDEX_BUILDING");
  if (plan.blocked)
    throw new IndexQueryError(
      plan.blocked === "SELECTOR"
        ? "INDEX_CAPABILITY_MISSING"
        : "INDEX_UNAVAILABLE",
    );
  if (
    query.search?.externalProcessing !== undefined &&
    !context.store.providers
  )
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  await context.store.providers?.admit(plan, query);
  requireEmbeddings(visibility);
  return visibility;
}

function directEffect(
  visibility: IndexVisibility,
  occurrence: IndexBarrierOccurrence,
) {
  const { query, plan } = visibility;
  if (query.branch !== occurrence.branch) return false;
  return (
    Object.values(query.containers).includes(occurrence.documentId) ||
    !!occurrence.relationship ||
    occurrence.scope === "auth" ||
    plan.handle.dependencies.some(
      (dep) => dep.documentType === occurrence.documentType,
    )
  );
}

// An ordinary content edit can be outside the reader's entire input domain.
// Check every alias in the final permission pass, even for absent or filtered rows.
function excludeLaterWrite(
  visibility: IndexVisibility,
  occurrence: IndexBarrierOccurrence,
  excluded: Map<string, Witness[]>,
) {
  const { documentId, documentType, relationship, scope } = occurrence;
  const dependencies = visibility.plan.handle.dependencies.filter(
    (dep) => dep.documentType === documentType,
  );
  if (
    relationship ||
    occurrence.mappedFrom ||
    (scope !== "global" && scope !== "local" && scope !== "header") ||
    Object.values(visibility.query.containers).includes(documentId) ||
    !dependencies.length ||
    dependencies.some((dep) => dep.kind && dep.kind !== "document")
  )
    throw new IndexQueryError("INDEX_CURSOR_STALE");
  const key = JSON.stringify([documentId, documentType]);
  if (!excluded.has(key))
    excluded.set(
      key,
      dependencies.map((dependency) => ({
        dependency,
        documentId,
        allowed: false,
        source: "unresolved",
      })),
    );
}

export async function settle(
  visibility: IndexVisibility,
  tokens: readonly ConsistencyToken[],
  pinned?: IndexReadCut,
) {
  const { context, subject, signal } = visibility;
  const database = context.store.database;
  const required = new Set<string>();
  const excluded = new Map<string, Witness[]>();
  for (const token of tokens) {
    if (token.indexBarrier === undefined)
      throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    if (!token.indexBarrier.trim())
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    const occurrences = await resolveIndexBarrier(database, token, subject);
    for (const occurrence of occurrences) {
      const { documentId, branch, relationship, scope, ordinal } = occurrence;
      const direct = directEffect(visibility, occurrence);
      // A grant reads its group's current main stream on every branch. When
      // the group itself isn't indexed, only the release decisions can change.
      const membership =
        occurrence.documentType === groupDocumentType &&
        branch === "main" &&
        scope === "global";
      if (!direct && !membership) continue;
      if (direct) required.add(documentId);
      if (relationship) required.add(relationship.targetId);
      for (;;) {
        signal.throwIfAborted();
        const current = await database
          .selectFrom("DocumentSnapshot")
          .select(["lastOperationOrdinal", "isDeleted", "documentType"])
          .where("documentId", "=", documentId)
          .where("branch", "=", branch)
          .where("scope", "=", relationship ? "header" : scope)
          .executeTakeFirst();
        if (current && Number(current.lastOperationOrdinal) >= ordinal) {
          if (
            pinned &&
            direct &&
            (await advancedAfterCut(database, pinned, occurrence))
          ) {
            if (
              current.isDeleted ||
              current.documentType !== occurrence.documentType
            )
              throw new IndexQueryError("INDEX_CURSOR_STALE");
            excludeLaterWrite(visibility, occurrence, excluded);
          }
          break;
        }
        if (pinned) throw new IndexQueryError("INDEX_CURSOR_STALE");
        if (
          !current &&
          (await database
            .selectFrom("document_purges")
            .select("documentId")
            .where("documentId", "=", documentId)
            .executeTakeFirst())
        )
          throw new IndexQueryError("INDEX_UNAVAILABLE");
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
      }
    }
  }
  return { required, excluded: [...excluded.values()].flat() };
}
