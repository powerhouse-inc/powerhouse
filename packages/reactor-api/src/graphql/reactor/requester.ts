import type { DocumentNode } from "graphql";
import { getOperationAST, Kind, OperationTypeNode, print } from "graphql";
import { IndexQueryError, indexTransportError } from "document-model";
import type { Requester } from "./gen/graphql.js";

export type FetchLike = (
  input: URL | string,
  init: RequestInit,
) => Promise<Response>;

interface GraphQLResponse<T = unknown> {
  data?: T;
  errors?: Array<{
    message: string;
    path?: readonly (string | number)[];
    extensions?: Record<string, unknown>;
  }>;
}

export function createFetchRequester(
  url: string,
  fetchImpl: FetchLike,
  baseHeaders: Record<string, string> = {},
): Requester<Pick<RequestInit, "signal">> {
  return async <R, V>(
    document: DocumentNode,
    variables?: V,
    options?: Pick<RequestInit, "signal">,
  ) => {
    const operation = getOperationAST(document);
    const mutation = operation?.operation === OperationTypeNode.MUTATION;
    const managed = operation?.selectionSet.selections.some(
      (field) =>
        field.kind === Kind.FIELD &&
        [
          "queryIndex",
          "inspectIndexes",
          "explainIndex",
          "subscribeIndex",
          "combineIndexBarriers",
        ].includes(field.name.value),
    );
    const privateResult =
      managed || operation?.name?.value.endsWith("WithBarrier");
    const signal = options?.signal;
    let res: Response;
    try {
      res = await fetchImpl(url, {
        method: "POST",
        ...(signal && { signal }),
        ...(privateResult && { cache: "no-store" }),
        headers: {
          "content-type": "application/json",
          ...baseHeaders,
        },
        body: JSON.stringify({ query: print(document), variables }),
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (!managed) throw error;
      throw new IndexQueryError("INDEX_UNAVAILABLE", mutation);
    }

    let json: GraphQLResponse<R> | undefined;
    try {
      json = (await res.json()) as GraphQLResponse<R>;
    } catch {
      signal?.throwIfAborted();
    }
    signal?.throwIfAborted();
    if (Array.isArray(json?.errors) && json.errors.length) {
      const failure = indexTransportError(json.errors, mutation);
      if (failure) throw failure;
      if (
        !managed &&
        json.errors.every(
          (entry: unknown) =>
            !!entry &&
            typeof entry === "object" &&
            "message" in entry &&
            typeof entry.message === "string",
        )
      ) {
        const errors = json.errors.map(({ message }) => ({ message }));
        throw Object.assign(new Error(JSON.stringify(errors)), { errors });
      }
    }
    if (
      managed &&
      (!res.ok || json?.data == null || json.errors !== undefined)
    ) {
      throw new IndexQueryError(
        res.status === 401 || res.status === 403
          ? "INDEX_DENIED"
          : "INDEX_UNAVAILABLE",
        mutation,
      );
    }
    if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`);
    if (json?.data == null || json.errors !== undefined)
      throw new Error("Malformed GraphQL response");
    return json.data;
  };
}
