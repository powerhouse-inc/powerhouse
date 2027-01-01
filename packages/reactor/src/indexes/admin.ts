import {
  canonicalIndexJson,
  indexDigest,
  indexFailure,
  IndexQueryError,
  type IndexHandle,
} from "document-model";
import { auditAdmin } from "./admin-audit.js";
import { flushIndexStorage } from "./durability.js";
import type { IDocumentView } from "../storage/interfaces.js";
import {
  operationStatus,
  scheduleAction,
  type AdminScope,
} from "./admin-actions.js";
import { indexStatus, withoutRetry } from "./admin-status.js";
import type {
  IndexAction,
  IndexAdmin,
  IndexAdminPermission,
  IndexOperator,
  IndexOperatorSource,
  IndexRebuildRequest,
  IndexRetryRequest,
  IndexStatus,
} from "./admin-types.js";
import { modelIndexStore, type ModelIndexReadModel } from "./read-model.js";

function invalid(): never {
  throw new IndexQueryError("INDEX_INVALID_QUERY");
}
function denied(): never {
  throw new IndexQueryError("INDEX_DENIED");
}

function text(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !!value.trim() &&
    value.length <= 512 &&
    !value.includes("\0")
  );
}

function requestSnapshot(value: unknown): Readonly<Record<string, unknown>> {
  try {
    const parsed: unknown = JSON.parse(canonicalIndexJson(value));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      return parsed as Record<string, unknown>;
  } catch {
    return invalid();
  }
  return invalid();
}

function parseAction(
  request: Readonly<Record<string, unknown>>,
  action: "retry" | "rebuild",
): IndexRetryRequest | IndexRebuildRequest {
  const { generation, requestId, workRef, all } = request;
  if (!text(generation) || !text(requestId)) return invalid();
  if (action === "rebuild")
    return Object.keys(request).length === 2
      ? { generation, requestId }
      : invalid();
  if (Object.keys(request).length !== 3) return invalid();
  if (all === true) return { generation, requestId, all };
  if (text(workRef)) return { generation, requestId, workRef };
  return invalid();
}

class OperatorService implements IndexAdmin {
  constructor(
    private readonly store: ModelIndexReadModel,
    private readonly operator: IndexOperatorSource,
  ) {}

  private async authorize(
    handle: IndexHandle,
    permission: IndexAdminPermission,
    expected?: string,
    identify?: (actor: string) => void,
  ): Promise<AdminScope> {
    const { store } = this;
    const operator: IndexOperator | undefined = await this.operator();
    if (
      !operator ||
      operator.listedAdmin !== true ||
      operator.hostSession !== false ||
      !Object.is(operator.kind, "operator") ||
      operator.tenant !== store.policy.tenant ||
      !text(operator.actor)
    )
      return denied();
    const actor = indexDigest([operator.tenant, operator.actor]);
    identify?.(actor);
    if (expected !== undefined && expected !== actor) return denied();
    const plan = store.identify(handle);
    if (
      (await operator.permits(permission, plan.id, plan.handle.planDigest)) !==
      true
    )
      return denied();
    if (handle.planDigest !== plan.handle.planDigest)
      throw new IndexQueryError("INDEX_PLAN_MISMATCH");
    return { store, plan, actor };
  }

  private async run<T extends IndexAction | IndexStatus>(
    handle: IndexHandle,
    permission: IndexAdminPermission,
    job: (scope: AdminScope) => Promise<T>,
  ) {
    let actor = "unavailable";
    let applied = false;
    try {
      const ref = { ...handle };
      const scope = await this.authorize(ref, permission, undefined, (id) => {
        actor = id;
      });
      const result = await job(scope);
      applied = permission !== "status";
      if (permission === "status")
        await auditAdmin(
          this.store.database,
          this.store.policy,
          actor,
          permission,
          "allowed",
        );
      await flushIndexStorage(this.store.database);
      const needsRetry =
        result.kind === "powerhouse.index-status" &&
        result.generations.some((g) =>
          g.failures.some((f) => f.workRef !== undefined),
        );
      const includeRetry =
        needsRetry &&
        (await this.authorize(ref, "retry", actor).then(
          (retry) => retry.plan.binding === scope.plan.binding,
          () => false,
        ));
      const current = await this.authorize(ref, permission, actor);
      if (current.plan.binding !== scope.plan.binding) denied();
      if (needsRetry && !includeRetry) {
        return { ...result, generations: result.generations.map(withoutRetry) };
      }
      return result;
    } catch (error) {
      const failure = indexFailure(error);
      await auditAdmin(
        this.store.database,
        this.store.policy,
        actor,
        permission,
        failure.code === "INDEX_DENIED" ? "denied" : "failed",
      )
        .then(() => flushIndexStorage(this.store.database))
        .catch(() => undefined);
      if (applied) throw new IndexQueryError(failure.code, true);
      throw failure;
    }
  }

  status(
    handle: IndexHandle,
    options?: { readonly cursor?: string },
  ): Promise<IndexStatus>;
  status(
    handle: IndexHandle,
    options: { readonly operationId: string },
  ): Promise<IndexAction>;
  async status(
    handle: IndexHandle,
    options: unknown = {},
  ): Promise<IndexAction | IndexStatus> {
    const request = requestSnapshot(options);
    return this.run<IndexAction | IndexStatus>(handle, "status", (scope) => {
      if (!Object.keys(request).length) return indexStatus(scope);
      if (Object.keys(request).length !== 1) return invalid();
      if (text(request.operationId))
        return operationStatus(scope, request.operationId);
      if (text(request.cursor)) return indexStatus(scope, request.cursor);
      return invalid();
    });
  }

  async retry(handle: IndexHandle, input: IndexRetryRequest) {
    const request = requestSnapshot(input);
    return this.run(
      handle,
      request.all === true ? "retryAll" : "retry",
      (scope) => scheduleAction(scope, "retry", parseAction(request, "retry")),
    );
  }

  async rebuild(handle: IndexHandle, input: IndexRebuildRequest) {
    const request = requestSnapshot(input);
    return this.run(handle, "rebuild", (scope) =>
      scheduleAction(scope, "rebuild", parseAction(request, "rebuild")),
    );
  }
}

export function createIndexAdmin(
  view: IDocumentView,
  operator: IndexOperatorSource,
): IndexAdmin {
  const store = modelIndexStore(view);
  if (!store) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  return new OperatorService(store, operator);
}
