import type {
  IndexQueryMethods,
  IndexQueryResult,
} from "@powerhousedao/pieces-framework";
import type { IndexPage, IndexQueryArgs } from "@powerhousedao/reactor";
import {
  decodeIndexPage,
  isIndexError,
  IndexQueryError,
  indexTransportError,
  indexTransportRequest,
  type IndexHandle,
  type IndexHitOf,
  type IndexTransportRequest,
} from "document-model";

const operation = `query WorkflowIndex($request: ReactorIndexRequest!) {
  queryIndex(request: $request) { results coverage partial nextCursor ranking }
}`;

export function workflowIndexFailure(error: unknown): IndexQueryResult {
  const issues =
    error && typeof error === "object" && "errors" in error
      ? error.errors
      : [error];
  const managed = indexTransportError(issues);
  if (managed) return { data: null, errors: managed.errors };
  const { message, code, repair, retryable } = isIndexError(error)
    ? new IndexQueryError(error.code, error.repair === "checkOutcome")
    : new IndexQueryError("INDEX_UNAVAILABLE");
  return {
    data: null,
    errors: [{ message, extensions: { code, repair, retryable } }],
  };
}

function checkedPage(result: IndexQueryResult | null | undefined) {
  if (
    result?.errors !== undefined &&
    !(Array.isArray(result.errors) && !result.errors.length)
  ) {
    throw (
      indexTransportError(result.errors) ??
      new IndexQueryError("INDEX_UNAVAILABLE")
    );
  }
  return result?.data?.queryIndex;
}

export function workflowIndexQuery(
  query: IndexQueryMethods["query"],
): IndexQueryMethods["queryIndex"] {
  async function read<H extends IndexHandle>(
    handle: H,
    request: IndexTransportRequest,
    signal?: AbortSignal,
  ): Promise<IndexPage<IndexHitOf<H>>> {
    signal?.throwIfAborted();
    let result: IndexQueryResult;
    try {
      result = await query(
        { subgraph: "r", query: operation, variables: { request } },
        signal,
      );
    } catch (error) {
      signal?.throwIfAborted();
      result = workflowIndexFailure(error);
    }
    signal?.throwIfAborted();
    const page = decodeIndexPage(handle, request, checkedPage(result));
    const cursor = page.nextCursor;
    if (!cursor) return page;
    return {
      ...page,
      next: () =>
        read(
          handle,
          { ...request, options: { ...request.options, cursor } },
          signal,
        ),
    };
  }
  return async <H extends IndexHandle>(
    handle: H,
    ...[options]: IndexQueryArgs<NoInfer<H>>
  ) => {
    const { request, signal } = indexTransportRequest(handle, options);
    const { consistency, failOnProjectionError } = request.options;
    if (
      (consistency !== undefined && consistency !== "complete") ||
      failOnProjectionError === false
    ) {
      throw new IndexQueryError("INDEX_INVALID_QUERY");
    }
    return read(
      handle,
      {
        ...request,
        options: {
          ...request.options,
          consistency: "complete",
          failOnProjectionError: true,
        },
      },
      signal,
    );
  };
}
