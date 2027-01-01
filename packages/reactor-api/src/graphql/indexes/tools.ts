import type {
  IndexToolRead,
  IndexToolRequest,
} from "@powerhousedao/reactor-mcp";
import {
  IndexQueryError,
  indexTransportError,
  type IndexTransportRequest,
} from "document-model";
import { print } from "graphql";
import type { User } from "../../services/auth.service.js";
import type { IndexHost } from "./request.js";
import type { GraphQLManager } from "../graphql-manager.js";
import {
  ExplainIndexDocument,
  InspectIndexesDocument,
  QueryIndexDocument,
} from "../reactor/gen/graphql.js";

const operations = {
  inspectIndexes: print(InspectIndexesDocument),
  explainIndex: print(ExplainIndexDocument),
  queryIndex: print(QueryIndexDocument),
};

type ToolHost = Pick<IndexHost, "toolBinding">;
function checkedRequest(
  input: IndexToolRequest,
  host: ToolHost,
): IndexTransportRequest {
  if ("planDigest" in input) return input;
  const { reference, ...rest } = input;
  const { id } = rest;
  const binding = host.toolBinding(
    "documentType" in id
      ? [id.documentType, id.version, id.name]
      : [id.packageName, id.name],
  );
  // A UUID cannot match a plan digest. Preserve the normal ordering of
  // admission, argument, container and stale-plan checks on a mismatch.
  return {
    ...rest,
    planDigest:
      binding?.reference === reference ? binding.planDigest : reference,
  };
}

export function indexToolsFor(
  manager: Pick<GraphQLManager, "executeSubgraph">,
  user: User | undefined,
  host: ToolHost,
): IndexToolRead {
  const read: IndexToolRead = async (call, signal) => {
    const variables =
      call.method === "inspectIndexes"
        ? { formatVersion: 1 }
        : {
            request: checkedRequest(call.request, host),
            ...(call.method === "explainIndex" &&
              call.probe && { probe: call.probe }),
          };
    const result = await manager.executeSubgraph("r", {
      query: operations[call.method],
      variables,
      user,
      indexRoute: "tool",
      signal,
    });
    if (result.errors?.length)
      throw (
        indexTransportError(result.errors) ??
        new IndexQueryError("INDEX_UNAVAILABLE")
      );
    return result.data?.[call.method];
  };
  const reference: NonNullable<IndexToolRead["reference"]> = (id) =>
    host.toolBinding(id)?.reference;
  return Object.assign(read, { reference });
}
