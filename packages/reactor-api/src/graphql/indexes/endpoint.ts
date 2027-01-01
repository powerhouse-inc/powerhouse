import { IndexQueryError, isIndexErrorCode } from "document-model";
import {
  execute,
  getOperationAST,
  GraphQLError,
  OperationTypeNode,
  parse,
  visit,
  type DocumentNode,
  type GraphQLSchema,
} from "graphql";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { FetchHandler } from "../gateway/types.js";
import { operationBody } from "../gateway/operation-body.js";
import type { IndexHost, IndexPublication, IndexRequest } from "./request.js";
import {
  discovery,
  introspectionOnly,
  checkPendingRead,
  type MountedSubgraph,
  schemaFor,
  subscriptionSchema,
  validateRequest,
} from "./discovery.js";
import { checkedIssue, graphIndexError, type QueryIssue } from "./errors.js";
import { requestScope, scopeOf } from "./context.js";
import {
  indexDeadline,
  requireTime,
  withinDeadline,
  isLiveIndexChange,
} from "./read-control.js";

export { subscriptionSchema };

type Endpoint = {
  readonly schema?: GraphQLSchema;
  readonly publications: readonly IndexPublication[];
  /** Mounted routes while a new publication awaits composition. */
  readonly composing?: () => readonly MountedSubgraph[];
  readonly current: (selected?: ReadonlySet<string>) => boolean;
};

type Body = {
  readonly query?: string;
  readonly variables?: Record<string, unknown>;
  readonly operationName?: string;
  readonly extensions?: {
    persistedQuery?: { version?: number; sha256Hash?: string };
  };
};

const protectedHeaders = { "cache-control": "private, no-store" };
function failure(error: unknown, executed: boolean, write = false) {
  const problem = graphIndexError(error);
  const issue = write
    ? graphIndexError(
        new IndexQueryError(
          isIndexErrorCode(problem.extensions.code)
            ? problem.extensions.code
            : "INDEX_UNAVAILABLE",
          true,
        ),
      )
    : problem;
  return Response.json(
    { ...(executed && { data: null }), errors: [issue] },
    {
      status: executed ? 200 : 400,
      headers: protectedHeaders,
    },
  );
}

function persistedMiss() {
  return Response.json(
    {
      errors: [
        {
          message: "PersistedQueryNotFound",
          extensions: { code: "PERSISTED_QUERY_NOT_FOUND" },
        },
      ],
    },
    {
      headers: protectedHeaders,
    },
  );
}

async function bodyOf(request: Request): Promise<Body | undefined> {
  if (request.method === "GET") {
    const params = new URL(request.url).searchParams;
    if (!params.has("query") && !params.has("extensions")) return;
    return {
      query: params.get("query") ?? undefined,
      variables: JSON.parse(
        params.get("variables") ?? "{}",
      ) as Body["variables"],
      operationName: params.get("operationName") ?? undefined,
      extensions: JSON.parse(
        params.get("extensions") ?? "{}",
      ) as Body["extensions"],
    };
  }
  if (request.method !== "POST") return;
  return (await operationBody(request)) as Body;
}

export function usesTypedIndexes(document: DocumentNode): boolean {
  let typed = false;
  visit(document, {
    Field(node) {
      if (
        [
          "queryIndex",
          "inspectIndexes",
          "explainIndex",
          "subscribeIndex",
          "combineIndexBarriers",
          "createDocumentWithBarrier",
          "deleteDocumentWithBarrier",
          "indexBarrier",
        ].includes(node.name.value)
      )
        typed = true;
    },
  });
  return typed;
}

export async function releaseIndexDelivery(
  context: unknown,
  result: {
    readonly data?: unknown;
    readonly errors?: readonly GraphQLError[];
  },
) {
  const scope =
    context && typeof context === "object" ? scopeOf(context) : undefined;
  if (
    result.data === null &&
    result.errors?.length &&
    result.errors.every((error) => error.extensions.code === "INDEX_DENIED")
  ) {
    scope?.cursors.finish();
    return;
  }
  try {
    if (!scope) throw new IndexQueryError("INDEX_DENIED");
    await scope.release();
    requireTime(scope.signal);
    scope.cursors.finish(result.data);
  } catch (error) {
    scope?.cursors.finish();
    return { data: null, errors: [graphIndexError(error)] };
  }
}

type Result = {
  data?: Record<string, unknown> | null;
  errors?: QueryIssue[];
};

async function protectedResult(
  response: Response,
  scope: IndexRequest,
  intro?: { schema: GraphQLSchema; document: DocumentNode; body: Body },
) {
  if (!response.headers.get("content-type")?.includes("json")) {
    return failure(new IndexQueryError("INDEX_UNAVAILABLE"), true);
  }
  const result = (await response.json()) as Result;
  if (intro && result.data) {
    const selection = await execute({
      schema: intro.schema,
      document: introspectionOnly(intro.schema, intro.document),
      variableValues: intro.body.variables,
      operationName: intro.body.operationName,
    });
    if (!selection.data || selection.errors?.length)
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    Object.assign(result.data, selection.data);
  }
  if (result.errors) {
    result.errors = result.errors.map((issue) =>
      isIndexErrorCode(issue.extensions?.code) ? checkedIssue(issue) : issue,
    );
  }
  await scope.release();
  const headers = new Headers(response.headers);
  headers.set("cache-control", protectedHeaders["cache-control"]);
  headers.delete("content-length");
  const protectedResponse = Response.json(result, {
    status: response.status,
    headers,
  });
  requireTime(scope.signal);
  scope.cursors.finish(result.data);
  return protectedResponse;
}

export function indexEndpoint(
  next: FetchHandler,
  host: IndexHost,
  endpoint: () => Endpoint,
): FetchHandler {
  const persisted = new Map<string, string>();
  return async (request) => {
    const body = await bodyOf(request).catch(() => undefined);
    const { schema, publications, composing, current } = endpoint();
    const managed = publications.length > 0 || !!composing;
    if (!body) return next(request);
    if (Array.isArray(body))
      return failure(new IndexQueryError("INDEX_INVALID_QUERY"), false);
    const apq = body.extensions?.persistedQuery;
    const hash = apq?.sha256Hash;
    if (apq && (!hash || apq.version !== 1 || !/^[a-f0-9]{64}$/.test(hash)))
      return persistedMiss();
    const source = body.query ?? (hash && persisted.get(hash));
    if (!source || typeof source !== "string") {
      if (hash) return persistedMiss();
      return next(request);
    }
    if (hash && createHash("sha256").update(source).digest("hex") !== hash)
      return persistedMiss();
    let document: DocumentNode;
    try {
      document = parse(source);
    } catch (error) {
      if (!(error instanceof GraphQLError)) throw error;
      return Response.json(
        { errors: [error] },
        { status: 400, headers: protectedHeaders },
      );
    }
    const execution = { started: false };
    const operation = getOperationAST(document, body.operationName);
    const write = operation?.operation === OperationTypeNode.MUTATION;
    try {
      if (hash && body.query && source.length <= host.limits.maxQueryBytes) {
        if (persisted.size >= 256)
          persisted.delete(persisted.keys().next().value ?? "");
        persisted.set(hash, source);
      }
      const typed = usesTypedIndexes(document);
      if (!managed && !typed) return next(request);
      const parent = requestScope(request);
      const deadline = indexDeadline(host.limits.maxTimeoutMs);
      const start = () => host.start(request, publications, deadline, parent);
      const scope = start();
      let replay = false;
      let requiresPublication = false;
      let selected: ReadonlySet<string> | undefined;
      let intro:
        | { schema: GraphQLSchema; document: DocumentNode; body: Body }
        | undefined;
      const admission = await withinDeadline(scope.signal, () =>
        discovery(publications, scope),
      );
      if (
        managed ||
        (typed && schema?.getQueryType()?.getFields().queryIndex)
      ) {
        if (!schema) throw new IndexQueryError("INDEX_UNAVAILABLE");
        const view = managed ? schemaFor(schema, admission.hidden) : schema;
        const {
          errors,
          introspection,
          selectsIndexes,
          pure,
          selected: coordinates,
          unresolved,
        } = validateRequest(
          view,
          document,
          body.operationName,
          body.variables ?? {},
          admission,
          host.maxFields,
          managed,
        );
        if (unresolved) {
          if (!composing || operation?.operation !== OperationTypeNode.QUERY)
            throw new IndexQueryError("INDEX_DENIED");
          await checkPendingRead(scope, document, unresolved, composing);
          throw new IndexQueryError("INDEX_BUILDING");
        }
        // Introspection and validation failures can describe the whole schema.
        // A checked read depends only on the managed coordinates it selects.
        if (!introspection && !errors?.length && (coordinates?.size || typed))
          selected = coordinates;
        requiresPublication = !!(
          selectsIndexes ||
          introspection ||
          errors?.length ||
          typed
        );
        if (requiresPublication && !current(selected))
          throw new IndexQueryError("INDEX_BUILDING");
        replay = !!pure && operation?.operation === OperationTypeNode.QUERY;
        if (errors?.length)
          return Response.json(
            { errors },
            { status: 400, headers: protectedHeaders },
          );
        if (
          managed &&
          introspection &&
          operation?.operation === OperationTypeNode.QUERY
        )
          intro = { schema: view, document, body };
      }
      const check = async (attempt: IndexRequest) => {
        if (!requiresPublication || !managed) return;
        if (!current(selected)) throw new IndexQueryError("INDEX_BUILDING");
        const fresh = await discovery(publications, attempt);
        if (!current(selected)) throw new IndexQueryError("INDEX_BUILDING");
        const allowed = selected
          ? [...selected].every(
              (path) => fresh.admitted.has(path) && !fresh.hidden.has(path),
            )
          : isDeepStrictEqual(admission, fresh);
        if (!allowed) throw new IndexQueryError("INDEX_DENIED");
      };
      const run = async (attempt: IndexRequest) => {
        try {
          if (requiresPublication) attempt.beforeRelease(() => check(attempt));
          execution.started = true;
          const response = await next(request);
          if (requiresPublication && managed)
            attempt.beforeRelease(() => check(attempt));
          const result = await protectedResult(response, attempt, intro);
          parent?.beforeRelease(attempt.release);
          return result;
        } finally {
          attempt.cursors.finish();
        }
      };
      try {
        return await run(scope);
      } catch (error) {
        if (!replay || !isLiveIndexChange(error)) throw error;
        const retry = start();
        await retry.release();
        await withinDeadline(retry.signal, () => check(retry));
        try {
          return await run(retry);
        } catch (change) {
          if (isLiveIndexChange(change))
            throw new IndexQueryError("INDEX_TIMEOUT");
          throw change;
        }
      }
    } catch (error) {
      return failure(error, execution.started, execution.started && write);
    }
  };
}
