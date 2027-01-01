import { IndexQueryError } from "document-model";
import type { Context } from "../types.js";
import type { IndexRequest } from "./request.js";

const requestKey = Symbol.for("powerhouse.graphql.indexRequest.v1");
const requests = new WeakMap<Request, IndexRequest>();

export function bindIndexContext(ctx: Context, request: Request) {
  return Object.assign(ctx, { [requestKey]: requests.get(request) });
}

export function scopeOf(context: object): IndexRequest | undefined {
  return (context as { [requestKey]?: IndexRequest })[requestKey];
}

export function indexRequest(ctx: Context): IndexRequest {
  const scope = scopeOf(ctx);
  if (!scope) throw new IndexQueryError("INDEX_DENIED");
  return scope;
}

export function setRequestScope(request: Request, scope: IndexRequest) {
  requests.set(request, scope);
}

export function requestScope(request: Request) {
  return requests.get(request);
}
