import type { RouteUser } from "@powerhousedao/shared/processors";
import { getOperationAST, OperationTypeNode, parse } from "graphql";
import { isHostSessionUser } from "../services/host-session-scope.js";
import { setAuthContext } from "./gateway/auth-middleware.js";
import type { FetchHandler } from "./gateway/types.js";
import { checkedIssue, type QueryIssue } from "./indexes/errors.js";
import {
  setInternalIndexRoute,
  type InternalIndexRoute,
} from "./indexes/request.js";
import type { Context } from "./types.js";

export type HostedQuery = {
  query: string;
  variables?: Record<string, unknown>;
  user?: Context["user"];
  /** Trusted dispatch only. An HTTP request cannot supply this. */
  indexRoute?: InternalIndexRoute;
  indexMaxPageSize?: number;
  signal?: AbortSignal;
};

export type HostedResult = {
  data?: Record<string, unknown> | null;
  errors?: QueryIssue[];
};

function hasAppKey(user: Context["user"]): user is RouteUser {
  return typeof user?.appKey === "string";
}

export async function executeHostedQuery(
  name: string,
  url: URL,
  handler: FetchHandler,
  request: HostedQuery,
  admins: string[],
  authEnabled: boolean,
): Promise<HostedResult> {
  const operation = getOperationAST(parse(request.query), undefined);
  if (operation?.operation !== OperationTypeNode.QUERY) {
    throw new Error(
      `executeSubgraph runs queries only; ${operation?.operation ?? "no operation"} refused`,
    );
  }
  // The subgraph's own handler at its real mount path, as
  // `executeSubgraphQuery` addresses it; the principal is recorded on the
  // request as the auth middleware would have recorded a bearer's.
  const http = new Request(url, {
    method: "POST",
    signal: request.signal,
    headers: {
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      query: request.query,
      variables: request.variables ?? {},
    }),
  });
  if (hasAppKey(request.user)) {
    setAuthContext(http, {
      user: request.user,
      // A host session's user administers nothing, as at the door.
      admins: isHostSessionUser(request.user) ? [] : admins,
      auth_enabled: authEnabled,
    });
  }
  setInternalIndexRoute(http, request);
  const response = await handler(http);
  const body = (await response.json().catch(() => undefined)) as
    | {
        data?: Record<string, unknown> | null;
        errors?: QueryIssue[];
      }
    | undefined;
  if (!body || (!response.ok && !body.errors?.length)) {
    throw new Error(
      `Subgraph "${name}" query failed: ${response.status}${
        body ? ` ${JSON.stringify(body)}` : ""
      }`,
    );
  }
  return {
    ...(Object.hasOwn(body, "data") && { data: body.data }),
    ...(body.errors?.length ? { errors: body.errors.map(checkedIssue) } : {}),
  };
}
