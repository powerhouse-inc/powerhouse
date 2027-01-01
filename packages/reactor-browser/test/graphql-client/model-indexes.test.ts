import {
  defaultIndexLimits,
  IndexQueryError,
  isIndexError,
  type IndexHandle,
} from "document-model";
import { describe, expect, it, vi } from "vitest";
import { GraphQLReactorClient } from "../../src/graphql-client/graphql-reactor-client.js";

import {
  complete,
  handle,
  hit,
  key,
  options,
  text,
  token,
} from "./model-index-fixture.js";

const capabilities = {
  defaults: {
    branch: "main",
    consistency: "eventual",
    limit: 25,
    failOnProjectionError: false,
  },
  limits: defaultIndexLimits,
  modes: {
    kinds: ["ordered"],
    consistency: ["eventual", "complete"],
    snapshot: true,
    subscribe: true,
    isolatedSelectors: false,
  },
};
const catalog = {
  formatVersion: 1,
  kind: "powerhouse.index-catalog",
  entries: [
    {
      ...capabilities,
      id: ["test/invoice", 2, "byRisk"],
      signature: {
        mode: "item",
        kind: "ordered",
        key: [key],
        itemId: [text, text],
        include: { name: text },
      },
      externalProcessing: [],
    },
  ],
};

type Call = {
  operationName: string;
  query: string;
  variables: Record<string, unknown>;
  headers: Headers;
  signal?: AbortSignal | null;
};
type ResponseBody = { data?: unknown; errors?: unknown; status?: number };

function browser(answer: (call: Call) => ResponseBody | Promise<ResponseBody>) {
  const calls: Call[] = [];
  const client = new GraphQLReactorClient({
    url: "https://switchboard.example/graphql",
    realtime: false,
    tokenProvider: () => Promise.resolve("run-token"),
    fetch: async (_url, init) => {
      if (typeof init?.body !== "string")
        throw new Error("Expected a GraphQL request");
      const call: Call = {
        ...(JSON.parse(init.body) as Pick<
          Call,
          "operationName" | "query" | "variables"
        >),
        signal: init.signal,
        headers: new Headers(init.headers),
      };
      calls.push(call);
      const { status = 200, ...body } = await answer(call);
      return Response.json(body, { status });
    },
  });
  return { client, calls };
}

describe("GraphQL managed index client", () => {
  it("sends only public identity, immutable inputs and the original opaque proof on every page", async () => {
    const { client, calls } = browser(() => ({
      data: {
        queryIndex: {
          ...complete,
          nextCursor: calls.length === 1 ? "opaque" : null,
        },
      },
    }));
    const mutable = {
      ...options,
      prefix: ["HIGHER"],
      consistencyToken: structuredClone(token),
    };
    const pending = client.read.queryIndex(handle, mutable);
    mutable.prefix[0] = "LOW";
    mutable.consistencyToken.indexBarrier = "other";
    const page = await pending;
    expect(page.results).toEqual([hit]);
    const last = await page.next!();
    expect(last.results).toEqual([hit]);
    expect(last).not.toHaveProperty("next");
    expect(last).not.toHaveProperty("nextCursor");
    expect(calls).toHaveLength(2);
    for (const [index, call] of calls.entries()) {
      expect(call.operationName).toBe("QueryIndex");
      expect(call.headers.get("authorization")).toBe("Bearer run-token");
      expect(call.headers.get("drive-id")).toBe("drive");
      expect(call.headers.get("cache-control")).toBe("no-store");
      expect(call.variables).toEqual({
        request: {
          formatVersion: 1,
          id: { documentType: "test/invoice", version: 2, name: "byRisk" },
          kind: "ordered",
          planDigest: "installed",
          consistencyToken: "writer-only",
          options: {
            ...options,
            prefix: ["HIGHER"],
            ...(index && { cursor: "opaque" }),
          },
        },
      });
      expect(JSON.stringify(call)).not.toMatch(
        /hidden-parent|private|dependencies|coordinates/,
      );
    }
  });

  it("requires complete strict pages for a decision, including a legitimate empty page", async () => {
    const { client } = browser(() => ({
      data: { queryIndex: { ...complete, results: [] } },
    }));
    expect(await client.queryIndex(handle, options)).toEqual({
      results: [],
      coverage: "complete",
      partial: false,
    });
    const partial = browser(() => ({
      data: { queryIndex: { ...complete, results: [], partial: true } },
    })).client;
    await expect(partial.queryIndex(handle, options)).rejects.toMatchObject({
      code: "INDEX_INCOMPLETE",
    });
    expect(
      (
        await partial.queryIndex(handle, {
          ...options,
          failOnProjectionError: false,
        })
      ).partial,
    ).toBe(true);
  });

  it("omits undefined optional fields on a first page and rejects undefined array members", async () => {
    const { client, calls } = browser(() => ({
      data: { queryIndex: complete },
    }));
    await client.queryIndex(handle, {
      ...options,
      cursor: undefined,
      limit: undefined,
    });
    expect(calls[0].variables.request).toMatchObject({
      options: { driveId: "drive", consistency: "complete" },
    });
    const { options: sent } = calls[0].variables.request as { options: object };
    expect(sent).not.toHaveProperty("cursor");
    expect(sent).not.toHaveProperty("limit");
    await expect(
      client.queryIndex(handle, { ...options, prefix: [undefined] } as never),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    expect(calls).toHaveLength(1);
  });

  it.each([
    { nextCursor: undefined },
    { nextCursor: "" },
    { nextCursor: 2 },
    { coverage: "eventual" },
    { partial: undefined },
    { partial: "false" },
    { results: [hit, hit] },
    { results: "[]" },
    { results: [{ ...hit, key: ["HIGH"] }] },
    { results: [{ ...hit, key: [] }] },
    { results: [{ ...hit, itemId: ["one"] }] },
    { results: [{ ...hit, branch: "draft" }] },
    { results: [{ ...hit, documentId: 1 }] },
    { results: [{ ...hit, value: { name: 3 } }] },
    { results: [{ ...hit, arm: 0 }] },
    { results: [{ ...hit, provenance: ["private"] }] },
    { results: [], nextCursor: "not-exhausted" },
  ])("rejects an incomplete or malformed response %j", async (broken) => {
    const { client } = browser(() => ({
      data: { queryIndex: { ...complete, ...broken } },
    }));
    await expect(client.queryIndex(handle, options)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
      retryable: false,
    });
  });

  it("checks arm identity and codecs with identical public keys", async () => {
    const union: IndexHandle = {
      ...handle,
      source: "package",
      packageName: "@billing/reports",
      mode: "union",
      arms: [{ mode: "row" }, { mode: "group" }],
      key: [],
      itemId: undefined,
      requiresComplete: true,
    };
    const valid = [
      {
        arm: 0,
        documentId: "invoice",
        branch: "main",
        key: [],
        value: { name: "A" },
      },
      { arm: 1, key: [], value: { name: "A" } },
    ];
    const query = (results: unknown[]) => {
      const { client } = browser((call) => {
        expect(call.variables.request).toMatchObject({
          id: { packageName: "@billing/reports", name: "byRisk" },
        });
        return { data: { queryIndex: { ...complete, results } } };
      });
      return client.read.queryIndex(union, { ...options, limit: 2 });
    };
    expect((await query(valid)).results).toEqual(valid);
    for (const arm of [0, 2, undefined, -1, "1", 0.5]) {
      await expect(query([{ ...valid[1], arm }])).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
    }
  });

  it("rejects invalid parameters and unsupported proofs without a weaker read", async () => {
    const { client, calls } = browser(() => ({
      data: { queryIndex: complete },
    }));
    for (const bad of [
      { eq: ["HIGH"] },
      { prefix: new Array<unknown>(1) },
      { limit: 0 },
      { timeoutMs: -1 },
      { subject: { address: "other" } },
    ]) {
      await expect(
        client.queryIndex(handle, { ...options, ...bad } as never),
      ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    }
    await expect(
      client.read.queryIndex(handle, {
        ...options,
        consistencyToken: { ...token, indexBarrier: undefined },
      }),
    ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
    await expect(
      client.queryIndex({ ...handle, scope: "local" }, options),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    await expect(
      client.read.subscribeIndex(handle, options, {
        invalidate: vi.fn(),
        error: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
    expect(calls).toHaveLength(0);
  });

  it("keeps discovery on this route, redacts operational fields, and binds failure probes", async () => {
    const { client, calls } = browser((call) =>
      call.operationName === "InspectIndexes"
        ? {
            data: {
              inspectIndexes: { ...catalog, private: "not-for-release" },
            },
          }
        : {
            data: {
              explainIndex: {
                ...capabilities,
                formatVersion: 1,
                kind: "powerhouse.index-explanation",
                binding: "matched",
                order: [key],
                steps: ["seek"],
                failure: null,
              },
            },
          },
    );
    const result = await client.inspectIndexes();
    expect(result.entries[0].id).toEqual(["test/invoice", 2, "byRisk"]);
    expect(result.entries[0].modes.subscribe).toBe(false);
    expect(result).not.toHaveProperty("private");
    const report = await client.read.explainIndex(handle, options, {
      documentId: "d1",
    });
    expect(report.failure).toBeNull();
    expect(calls[1].variables.probe).toEqual({ documentId: "d1" });
    await expect(client.explainIndex(handle, options)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });

  it("keeps declared external processing disclosures without accepting provider configuration", async () => {
    const disclosure = {
      name: "embedding",
      destination: "public text model",
      purpose: "semantic search",
      inputFields: ["title"],
    };
    const read = (fields: unknown) => {
      const entry = {
        ...catalog.entries[0],
        externalProcessing: ["embedding"],
        disclosures: [fields],
      };
      return browser(() => ({
        data: { inspectIndexes: { ...catalog, entries: [entry] } },
      })).client.inspectIndexes();
    };
    const result = await read({
      ...disclosure,
      endpoint: "private",
      token: "secret",
    });
    expect(result.entries[0]).toMatchObject({
      externalProcessing: ["embedding"],
      disclosures: [disclosure],
    });
    expect(JSON.stringify(result)).not.toMatch(/private|secret|endpoint/);
    await expect(
      read({ ...disclosure, inputFields: "title" }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  });

  it.each([200, 400])(
    "checks typed errors before data on HTTP %i and preserves order and paths",
    async (status) => {
      const failure = new IndexQueryError("INDEX_INCOMPLETE");
      const timeout = new IndexQueryError("INDEX_TIMEOUT");
      const errors = [failure, timeout].map((error, i) => ({
        message: error.message,
        ...(i === 0 && { path: ["billing", "alias", 3] }),
        extensions: {
          ...error.toJSON(),
          raw: "private",
          stacktrace: ["secret"],
        },
      }));
      const { client } = browser(() => ({
        status,
        data: { queryIndex: complete },
        errors,
      }));
      const issue = await client
        .queryIndex(handle, options)
        .catch((error: unknown) => error);
      expect(isIndexError(issue)).toBe(true);
      expect(issue).toMatchObject({
        code: "INDEX_INCOMPLETE",
        retryable: false,
        repair: "checkFailure",
        path: ["billing", "alias", 3],
        errors: [
          {
            path: ["billing", "alias", 3],
            extensions: { code: "INDEX_INCOMPLETE" },
          },
          { extensions: { code: "INDEX_TIMEOUT" } },
        ],
      });
      expect((issue as { errors: unknown[] }).errors[1]).not.toHaveProperty(
        "path",
      );
      expect(
        JSON.stringify((issue as { errors: unknown[] }).errors),
      ).not.toMatch(/private|secret/);
      await expect(
        client.request("{ billing { risky { partial } } }"),
      ).rejects.toMatchObject({ code: "INDEX_INCOMPLETE" });
    },
  );

  it("does not grant automatic retries for an unrecognized or malformed failure", async () => {
    const { client } = browser(() => ({
      errors: [
        {
          message: "private",
          extensions: {
            code: "INDEX_TIMEOUT",
            repair: "retryRead",
            retryable: "yes",
          },
        },
      ],
    }));
    await expect(client.queryIndex(handle, options)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
      retryable: false,
    });
  });

  it("keeps ordered managed failures around an unrecognized error without exposing its details", async () => {
    const failures = [
      new IndexQueryError("INDEX_TIMEOUT"),
      new IndexQueryError("INDEX_INCOMPLETE"),
    ];
    const issues = failures.map((failure, i) => ({
      message: failure.message,
      extensions: failure.toJSON(),
      path: ["lookup", i],
    }));
    const { client } = browser(() => ({
      errors: [
        issues[0],
        { message: "private", extensions: { secret: "raw" } },
        issues[1],
      ],
    }));
    const error = await client
      .queryIndex(handle, options)
      .catch((error: unknown) => error);
    expect(error).toMatchObject({
      code: "INDEX_UNAVAILABLE",
      retryable: false,
      errors: [
        { path: ["lookup", 0], extensions: { code: "INDEX_TIMEOUT" } },
        { extensions: { code: "INDEX_UNAVAILABLE" } },
        { path: ["lookup", 1], extensions: { code: "INDEX_INCOMPLETE" } },
      ],
    });
    expect(JSON.stringify((error as { errors: unknown[] }).errors)).not.toMatch(
      /private|secret|raw/,
    );
  });

  it.each([true, false])(
    "preserves all v1 positions on composite writes, merging proofs only when advertised=%s",
    async (advertised) => {
      const { client, calls } = browser((call) =>
        call.operationName === "GetConsistencyTokenFields"
          ? {
              data: {
                __type: { fields: [{ name: "indexBarrier" }] },
                mutations: {
                  fields: advertised ? [{ name: "combineIndexBarriers" }] : [],
                },
              },
            }
          : { data: { combineIndexBarriers: { indexBarrier: "merged" } } },
      );
      const coordinate = token.coordinates[0];
      const newest = { ...coordinate, operationIndex: 10 };
      const otherBranch = { ...coordinate, branch: "draft" };
      const otherDocument = { ...coordinate, documentId: "drive" };
      const tokens = [
        token,
        {
          ...token,
          indexBarrier: "second",
          coordinates: [newest, otherBranch],
        },
        {
          ...token,
          indexBarrier: "third",
          createdAtUtcIso: "2026-10-11T00:00:00.000Z",
          coordinates: [coordinate, otherDocument],
        },
      ];
      const merged = await client.write.combineWriteTokens(tokens);
      expect(merged).toEqual({
        version: 1,
        createdAtUtcIso: tokens[2].createdAtUtcIso,
        coordinates: [newest, otherBranch, otherDocument],
        ...(advertised && { indexBarrier: "merged" }),
      });
      expect(calls).toHaveLength(advertised ? 2 : 1);
      if (advertised)
        expect(calls[1].variables).toEqual({
          formatVersion: 1,
          references: ["writer-only", "second", "third"],
        });
    },
  );

  it("stops on cancellation and never resends a refused caller anonymously", async () => {
    const { client, calls } = browser(() => ({
      status: 401,
      errors: [{ message: "Unauthorized" }],
    }));
    const controller = new AbortController();
    controller.abort();
    await expect(
      client.queryIndex(handle, { ...options, signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(client.queryIndex(handle, options)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(calls).toHaveLength(1);
  });

  it("bounds a stalled transport at the requested deadline", async () => {
    const stalled = Promise.withResolvers<ResponseBody>();
    const { client, calls } = browser(() => stalled.promise);
    try {
      await expect(
        client.queryIndex(handle, { ...options, timeoutMs: 50 }),
      ).rejects.toMatchObject({
        code: "INDEX_TIMEOUT",
        retryable: true,
        repair: "retryRead",
      });
      expect(calls).toHaveLength(1);
      expect(calls[0].signal?.aborted).toBe(true);
    } finally {
      stalled.resolve({ data: { queryIndex: complete } });
    }
  });

  it("retains the outcome check on a mixed mutation, even for a retryable read error", async () => {
    const timeout = new IndexQueryError("INDEX_TIMEOUT");
    const { client, calls } = browser(() => ({
      status: 200,
      data: { submitted: true },
      errors: [
        {
          message: "private",
          path: ["submitted", "alias", 0],
          extensions: timeout.toJSON(),
        },
      ],
    }));
    await expect(
      client.request("mutation Submit { submitted { alias } }"),
    ).rejects.toMatchObject({
      code: "INDEX_TIMEOUT",
      retryable: false,
      repair: "checkOutcome",
      path: ["submitted", "alias", 0],
      errors: [
        {
          extensions: {
            code: "INDEX_TIMEOUT",
            retryable: false,
            repair: "checkOutcome",
          },
        },
      ],
    });
    expect(calls).toHaveLength(1);
  });

  it.each([true, false])(
    "negotiates nullable job proof selection, available=%s",
    async (available) => {
      const { client, calls } = browser((call) =>
        call.operationName === "GetConsistencyTokenFields"
          ? {
              data: {
                __type: {
                  fields: [
                    { name: "coordinates" },
                    ...(available ? [{ name: "indexBarrier" }] : []),
                  ],
                },
              },
            }
          : {
              data: {
                jobStatus: {
                  id: "job",
                  documentId: "invoice",
                  status: "READ_READY",
                  createdAt: token.createdAtUtcIso,
                  consistencyToken: {
                    ...token,
                    indexBarrier: available ? "writer-only" : undefined,
                  },
                  meta: { batchId: "batch", batchJobIds: ["job"] },
                },
              },
            },
      );
      const job = await client.getJobStatus("job");
      expect(job.consistencyToken.indexBarrier).toBe(
        available ? "writer-only" : undefined,
      );
      expect((await client.waitForJob("job")).consistencyToken).toEqual(
        job.consistencyToken,
      );
      expect(calls).toHaveLength(3);
      expect(calls[1].operationName).toBe(
        available ? "GetJobStatusWithBarrier" : "GetJobStatus",
      );
      expect(calls[1].query.includes("indexBarrier")).toBe(available);
    },
  );
});
