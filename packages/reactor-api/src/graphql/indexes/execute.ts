import {
  getIndexReadLimits,
  queryIndexForCheck,
  queryIndexForDelivery,
  queryIndexForList,
  type IModelIndexClient,
  type IndexPage,
  type IndexQueryOptions,
} from "@powerhousedao/reactor";
import type {
  SubgraphIndexBindingDefinition,
  SubgraphIndexLimit,
} from "@powerhousedao/shared/document-model";
import {
  IndexQueryError,
  indexFailure,
  normalizeIndexQuery,
  validateIndexHit,
  decodeIndexRanking,
  type IndexHandle,
  type IndexHit,
  type SubgraphIndexBinding,
} from "document-model";
import { isDeepStrictEqual } from "node:util";
import type { IndexRequest } from "./request.js";
import {
  checkDelivery,
  isLiveIndexChange,
  retryIndexRead,
  scopedIndexLimits,
  withinDeadline,
} from "./read-control.js";

type DataField = Extract<SubgraphIndexBindingDefinition, { role: "data" }>;
type Input = Readonly<Record<string, unknown>>;

function invalid(): never {
  throw new IndexQueryError("INDEX_INVALID_QUERY");
}

function fields(value: unknown): Input {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Input;
}

function tuple(input: unknown, names: readonly string[]) {
  const values = fields(input);
  const size = Object.keys(values).length;
  if (size > names.length) invalid();
  return names
    .slice(0, size)
    .map((key) => (Object.hasOwn(values, key) ? values[key] : invalid()));
}

function searchOptions(handle: IndexHandle, value: unknown) {
  const search = fields(value);
  if (handle.kind !== "hybrid") return search;
  const inputs = fields(search.channels);
  const keys = Object.keys(inputs);
  const channels = keys.map((_, i) =>
    Object.hasOwn(inputs, "c" + i) ? inputs["c" + i] : invalid(),
  );
  return { ...search, channels };
}

function listCount(limit: SubgraphIndexLimit, args: Input): number | "all" {
  if ("all" in limit) return "all";
  const value = Object.hasOwn(args, limit.argument)
    ? args[limit.argument]
    : limit.omitted;
  const count = value === null ? limit.null : value;
  if (count === "all") return count;
  if (
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > limit.max
  )
    invalid();
  return count;
}

function optionsFor(
  handle: IndexHandle,
  { scope, list, keyNames, arguments: argumentMap }: DataField,
  args: Input,
  request: IndexRequest,
  client: IModelIndexClient,
) {
  const { signalFor, route } = request;
  const limits = scopedIndexLimits(getIndexReadLimits(client, handle), request);
  const options: Record<string, unknown> = Object.create(null) as Record<
    string,
    unknown
  >;
  let count: number | "all" | undefined;
  let proof: string | undefined;
  for (const [slot, name] of Object.entries(scope)) {
    if (Object.hasOwn(args, name)) options[slot] = args[name];
  }
  if (list) {
    const params: Record<string, unknown> = Object.create(null) as Record<
      string,
      unknown
    >;
    for (const [slot, name] of Object.entries(argumentMap)) {
      if (!Object.hasOwn(args, name)) continue;
      if (slot === "branch") options.branch = args[name];
      else params[slot.slice(7)] = args[name];
    }
    if (Object.keys(params).length) options.params = params;
    count = listCount(list.limit, args);
    Object.assign(options, {
      consistency: "complete",
      failOnProjectionError: true,
      snapshot: true,
      limit: Math.min(
        limits.maxPageSize,
        count === "all" ? list.limit.max : count,
      ),
    });
  } else {
    if (handle.kind !== "ordered")
      options.search = searchOptions(handle, args.search);
    if (
      handle.dependencies.some(
        (dep) => dep.kind === "operations" || dep.kind === "external",
      )
    )
      options.cut = fields(args.cut);
    for (const name of [
      "params",
      "branch",
      "limit",
      "snapshot",
      "failOnProjectionError",
      "timeoutMs",
    ]) {
      if (Object.hasOwn(args, name)) options[name] = args[name];
    }
    if (args.cursor != null) options.cursor = args.cursor;
    for (const option of ["direction", "consistency"]) {
      if (Object.hasOwn(args, option)) {
        const value = args[option];
        options[option] =
          typeof value === "string" ? value.toLowerCase() : invalid();
      }
    }
    for (const key of ["eq", "prefix"]) {
      if (Object.hasOwn(args, key)) options[key] = tuple(args[key], keyNames);
    }
    if (Object.hasOwn(args, "range")) {
      const range = fields(args.range);
      const [name] = Object.keys(range);
      const position = Array.isArray(options.prefix)
        ? options.prefix.length
        : 0;
      if (
        !name ||
        Object.keys(range).length !== 1 ||
        name !== keyNames[position]
      )
        invalid();
      options.range = fields(range[name]);
    }
    if (Object.hasOwn(args, "consistencyToken")) {
      if (typeof args.consistencyToken !== "string" || !args.consistencyToken)
        invalid();
      proof = args.consistencyToken;
    }
  }
  if (route === "workflow") {
    if (
      (options.consistency !== undefined &&
        options.consistency !== "complete") ||
      (options.failOnProjectionError !== undefined &&
        options.failOnProjectionError !== true)
    )
      invalid();
    options.consistency = "complete";
    options.failOnProjectionError = true;
  }
  const normalized = normalizeIndexQuery(handle, options, limits);
  const deadline = signalFor(normalized.timeoutMs);
  const query: IndexQueryOptions<IndexHandle> = {
    ...options,
    timeoutMs: normalized.timeoutMs,
    limit: normalized.limit,
    signal: deadline,
    ...(proof && {
      consistencyToken: {
        version: 1,
        createdAtUtcIso: "",
        coordinates: [],
        indexBarrier: proof,
      },
    }),
  };
  return { query, normalized, count, deadline };
}

function checkPage(page: IndexPage, limit: number) {
  if (
    !Array.isArray(page.results) ||
    page.results.length > limit ||
    typeof page.partial !== "boolean" ||
    !["eventual", "complete"].includes(page.coverage) ||
    (page.nextCursor !== undefined &&
      (typeof page.nextCursor !== "string" || !page.nextCursor)) ||
    (page.next !== undefined && typeof page.next !== "function") ||
    !!page.next !== !!page.nextCursor ||
    (!page.results.length && page.next)
  ) {
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  }
}

type ListDelivery = Awaited<ReturnType<typeof queryIndexForList>>;

async function listHits(
  list: ListDelivery,
  checking: boolean,
  bound: number,
  exhaustive: boolean,
) {
  const page = checking ? await list.check() : list.page;
  checkPage(page, bound);
  if (
    typeof page.hasMore !== "boolean" ||
    (page.hasMore && page.results.length !== bound)
  )
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  if (page.partial || page.coverage !== "complete")
    throw new IndexQueryError("INDEX_INCOMPLETE");
  if (page.hasMore && exhaustive) throw new IndexQueryError("INDEX_LIMIT");
  return page.results;
}

function mappedRows(binding: SubgraphIndexBinding, hits: readonly IndexHit[]) {
  const { definition, row } = binding;
  try {
    if (!row || definition.role !== "data" || !definition.list)
      throw new TypeError();
    const mapping = Object.entries(definition.list.projection);
    return hits.map((hit) => {
      const result = Object.fromEntries(
        mapping.map(([name, path]) => {
          switch (path[0]) {
            case "key":
              return [name, hit.key[path[1]]];
            case "value":
              return [name, hit.value?.[path[1]]];
            default:
              return [name, hit[path[0]]];
          }
        }),
      );
      const parsed = row.validator.safeParse(result);
      if (!parsed.success || !isDeepStrictEqual(parsed.data, result))
        throw new TypeError();
      return parsed.data;
    });
  } catch {
    throw new IndexQueryError("INDEX_EVALUATION_FAILED");
  }
}

function outputHit(field: DataField, hit: IndexHit) {
  const key = Object.fromEntries(
    field.keyNames.map((name, i) => [name, hit.key[i]]),
  );
  const type = hit.arm === undefined ? undefined : field.armTypes?.[hit.arm];
  if (field.armTypes && !type) throw new TypeError();
  return {
    ...(type && { __typename: type }),
    key,
    value: hit.value,
    documentId: hit.documentId,
    branch: hit.branch,
    itemId: hit.itemId,
    arm: hit.arm,
    score: hit.score,
    distance: hit.distance,
  };
}

export async function readIndexField(
  binding: SubgraphIndexBinding,
  client: IModelIndexClient,
  request: IndexRequest,
  args: unknown,
) {
  const { handle, definition } = binding;
  if (!handle || definition.role !== "data")
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const { query, normalized, count, deadline } = optionsFor(
    handle,
    definition,
    fields(args),
    request,
    client,
  );
  let check = () => queryIndexForCheck(client, handle, query);
  let list: ListDelivery | undefined;
  const run = (checking = false) =>
    withinDeadline(deadline, async () => {
      let page: IndexPage & { hasMore?: boolean };
      if (definition.list && count !== undefined) {
        const bound = count === "all" ? definition.list.limit.max : count;
        if (!list) {
          list = await queryIndexForList(client, handle, query, bound);
          request.cursors.holdList(list.finish);
        }
        const held = list;
        const results = await checkDelivery(
          () => listHits(held, checking, bound, count === "all"),
          query,
        );
        page = { results, partial: false, coverage: "complete" };
      } else {
        if (checking) page = await checkDelivery(check, query);
        else {
          const proposal = await queryIndexForDelivery(client, handle, query);
          check = proposal.check;
          page = proposal.page;
          request.cursors.track(
            page.nextCursor,
            proposal.finish,
            query.cursor && query.snapshot ? proposal.check : undefined,
          );
        }
        checkPage(page, normalized.limit);
        if (page.partial && normalized.failOnProjectionError)
          throw new IndexQueryError("INDEX_INCOMPLETE");
        if (
          page.coverage !== normalized.consistency ||
          (page.hasMore && !page.results.length)
        )
          throw new IndexQueryError("INDEX_UNAVAILABLE");
      }
      const { results } = page;
      const ranking = decodeIndexRanking(handle, normalized, page.ranking);
      try {
        for (const hit of results) validateIndexHit(handle, normalized, hit);
      } catch {
        throw new IndexQueryError("INDEX_EVALUATION_FAILED");
      }
      return {
        results,
        ...(ranking && { ranking }),
        coverage: page.coverage.toUpperCase(),
        partial: page.partial,
        nextCursor: page.nextCursor ?? null,
        hasMore: page.hasMore ?? !!page.nextCursor,
      };
    });
  const result = await run().catch((error: unknown): never => {
    const { code } = indexFailure(error);
    if (code !== "INDEX_TIMEOUT" && code !== "INDEX_INVALID_QUERY") {
      request.beforeRelease(async () => {
        const latest = await run(true).then(
          () => undefined,
          (cause: unknown) => {
            if (isLiveIndexChange(cause)) throw cause;
            return indexFailure(cause).code;
          },
        );
        if (latest === code) return;
        if (latest) throw new IndexQueryError(latest);
        if (code === "INDEX_LIMIT") return;
        if (query.cursor && query.snapshot) {
          // A successful recheck confirms that the original cursor still works.
          if (code === "INDEX_UNAVAILABLE") return;
          throw new IndexQueryError("INDEX_CURSOR_STALE");
        }
        retryIndexRead();
      }, deadline);
    }
    throw error;
  });
  request.beforeRelease(async () => {
    const latest = await run(true);
    if (
      !isDeepStrictEqual(
        { ...result, nextCursor: undefined },
        { ...latest, nextCursor: undefined },
      )
    ) {
      if (query.cursor && query.snapshot)
        throw new IndexQueryError("INDEX_CURSOR_STALE");
      retryIndexRead();
    }
  }, deadline);
  if (definition.list) return mappedRows(binding, result.results);
  try {
    return {
      ...(result.ranking && { ranking: result.ranking }),
      coverage: result.coverage,
      partial: result.partial,
      nextCursor: result.nextCursor,
      results: result.results.map((hit) => outputHit(definition, hit)),
    };
  } catch {
    throw new IndexQueryError("INDEX_EVALUATION_FAILED");
  }
}
