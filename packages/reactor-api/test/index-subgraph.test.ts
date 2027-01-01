import type * as Reactor from "@powerhousedao/reactor";
import type {
  IndexPage,
  IndexQueryOptions,
  IndexReadAccess,
  IModelIndexClient,
  IReactorReadClient,
  IReactorWriteClient,
} from "@powerhousedao/reactor";
import {
  IndexQueryError,
  defaultIndexLimits,
  indexId,
  ph,
  sealIndexPlan,
  SUBGRAPH_PROTOCOL,
  type IndexHandle,
  type IndexHit,
} from "document-model";
import { createHash } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createIndexReplayHost } from "../src/graphql/subgraph-class/replay.js";
import { makeHarnessLogger } from "./utils/graphql-manager-harness.js";
import { checkSubgraphClass } from "../src/graphql/subgraph-class/admission.js";
import type {
  SchemaBuilder,
  SubgraphSchemaEntry,
} from "../src/graphql/subgraph-class/schema-builder.js";
import { Subgraph } from "../src/graphql/subgraph-class/subgraph.js";
import { type SubgraphHost, startSubgraphHost } from "./utils/subgraph-host.js";

const engine = vi.hoisted(() => ({
  commit: vi.fn<(client: IModelIndexClient, cursor: string) => void>(),
  release: vi.fn<typeof Reactor.releaseIndexCursor>(),
  confirmList: vi.fn<() => Promise<void>>(),
  finishList: vi.fn<(delivered: boolean) => void>(),
  revision: 0,
  installed: [] as IndexHandle[],
  query:
    vi.fn<
      (
        access: IndexReadAccess,
        handle: IndexHandle,
        options: IndexQueryOptions<IndexHandle>,
      ) => Promise<IndexPage>
    >(),
}));

vi.mock("@powerhousedao/reactor", async (importOriginal) => ({
  ...(await importOriginal<typeof Reactor>()),
  getInstalledIndexes: () => engine.installed,
  captureIndexCatalogRevision: () => {
    const revision = engine.revision;
    return () => revision === engine.revision;
  },
  getIndexReadLimits: () => defaultIndexLimits,
  queryIndexForCheck: async (
    client: IModelIndexClient,
    handle: IndexHandle,
    options: IndexQueryOptions<IndexHandle>,
  ) => {
    const {
      nextCursor,
      next: _next,
      ...page
    } = await client.queryIndex(handle, options);
    return { ...page, hasMore: !!nextCursor };
  },
  queryIndexForDelivery: async (
    client: IModelIndexClient,
    handle: IndexHandle,
    options: IndexQueryOptions<IndexHandle>,
  ) => {
    const page = await client.queryIndex(handle, options);
    const { nextCursor } = page;
    return {
      page,
      async check() {
        const {
          nextCursor: cursor,
          next: _next,
          ...checked
        } = await client.queryIndex(handle, options);
        return { ...checked, hasMore: !!cursor };
      },
      finish(deliver: boolean) {
        if (nextCursor)
          (deliver ? engine.commit : engine.release)(client, nextCursor);
      },
    };
  },
  queryIndexForList: async (
    client: IModelIndexClient,
    handle: IndexHandle,
    options: IndexQueryOptions<IndexHandle>,
    bound: number,
  ) => {
    let current = await client.queryIndex(handle, options);
    const results = [...current.results];
    while (current.next && results.length < bound) {
      current = await current.next();
      results.push(...current.results);
    }
    const page = {
      results: results.slice(0, bound),
      partial: current.partial,
      coverage: current.coverage,
      hasMore: results.length > bound || !!current.next,
    };
    return {
      page,
      async check() {
        await engine.confirmList();
        return page;
      },
      finish: (delivered: boolean) => engine.finishList(delivered),
    };
  },
  releaseIndexCursor: engine.release,
  withdrawReaderIndexCursors: vi.fn(),
  bindModelIndexes: (_read: IReactorReadClient, access: IndexReadAccess) => ({
    queryIndex: (
      handle: IndexHandle,
      options: IndexQueryOptions<IndexHandle>,
    ) => engine.query(access, handle, options),
  }),
}));

const risky = sealIndexPlan({
  formatVersion: 1,
  source: "model",
  kind: "ordered",
  mode: "document",
  scope: "global",
  documentType: "test/invoice",
  version: 1,
  name: "byRiskLevel",
  key: [
    {
      type: "RiskLevel",
      codec: "enum-v1",
      nullable: false,
      enumValues: ["HIGHER", "LOW"],
      direction: "asc",
      nulls: "skip",
    },
  ],
  include: {},
  dependencies: [
    {
      alias: "invoice",
      documentType: "test/invoice",
      version: 1,
      paths: [["state", "global", "level"]],
    },
  ],
});
const titles: IndexHandle<{
  documentId: string;
  branch: string;
  key: readonly [string];
}> = sealIndexPlan({
  formatVersion: 1,
  source: "model",
  kind: "ordered",
  mode: "document",
  scope: "global",
  documentType: "test/todo",
  version: 2,
  name: "byDriveTitle",
  access: { scope: "drive", require: "read", traversal: "descendants" },
  key: [
    {
      type: "String",
      codec: "text-v1",
      nullable: false,
      direction: "asc",
      nulls: "skip",
    },
  ],
  include: {},
  dependencies: [
    {
      alias: "todo",
      documentType: "test/todo",
      version: 2,
      paths: [["state", "global", "title"]],
    },
  ],
});
const completion = sealIndexPlan({
  formatVersion: 1,
  source: "model",
  kind: "ordered",
  mode: "document",
  scope: "global",
  documentType: "test/todo",
  version: 2,
  name: "byCompletion",
  key: [
    {
      type: "Boolean",
      codec: "boolean-v1",
      nullable: false,
      direction: "asc",
      nulls: "skip",
    },
    {
      type: "String",
      codec: "text-v1",
      nullable: true,
      direction: "asc",
      nulls: "last",
    },
  ],
  include: {},
  dependencies: [],
});

const row = ph.object("Row", {
  fields: {
    id: ph.String({ required: true }),
    title: ph.String({ required: true }),
  },
});
const rows = ph.list(ph.ref(row, { required: true }), { required: true });
const driveId = ph.String({ required: true });

const heartbeat = vi.fn(() => "up");
const details = vi.fn(() => "details");
class Risk extends Subgraph {
  static override readonly subgraphName = "risk";
  static override getSchema(
    schema: SchemaBuilder<Risk>,
  ): readonly SubgraphSchemaEntry<Risk>[] {
    return [
      schema.query("heartbeat", {
        type: ph.String({ required: true }),
        resolve: heartbeat,
      }),
      ...schema.indexQueries("risk", {
        typeName: "RiskQueries",
        fields: {
          risky: { index: risky, keyNames: ["level"], audience: "finance" },
          completion: { index: completion },
          omitted: { index: risky },
          version: { public: true, constant: "1" },
        },
      }),
      ...schema.indexQueries("restricted", {
        typeName: "PrivateQueries",
        fields: { privateRisk: { index: risky, audience: "finance" } },
      }),
    ];
  }
}

class Lists extends Subgraph {
  static override readonly subgraphName = "lists";
  static override getSchema(
    schema: SchemaBuilder<Lists>,
  ): readonly SubgraphSchemaEntry<Lists>[] {
    return [
      schema.field(row, "details", { type: ph.String(), resolve: details }),
      ...schema.indexQueries("todo", {
        typeName: "ListQueries",
        scope: { drive: "driveId" },
        fields: {
          lists: {
            index: titles,
            type: rows,
            args: {
              driveId,
              limit: ph.Int({ required: true, defaultValue: 25 }),
            },
            list: {
              limit: { argument: "limit", max: 100 },
              map: (hit) => ({ id: hit.documentId, title: hit.key[0] }),
            },
          },
          accounts: {
            index: titles,
            type: rows,
            args: { driveId },
            list: {
              limit: { all: true, max: 2 },
              map: (hit) => ({ id: hit.documentId, title: hit.key[0] }),
            },
          },
          messages: {
            index: titles,
            type: rows,
            args: { driveId, limit: ph.Int() },
            list: {
              limit: { argument: "limit", max: 5, omitted: 1, null: "all" },
              map: (hit) => ({ id: hit.documentId, title: hit.key[0] }),
            },
          },
        },
      }),
    ];
  }
}

const highRisk = `query HighRisk($after: String) {
  risk {
    risky(eq: { level: HIGHER }, consistency: COMPLETE,
          failOnProjectionError: true, limit: 25, cursor: $after) {
      results { documentId branch key { level } }
      coverage partial nextCursor
    }
  }
}`;
const lists = `query Lists($drive: String!, $first: Int) {
  todo { lists(driveId: $drive, limit: $first) { id title } }
}`;
const caller = {
  address: "finance",
  appKey: "key",
  chainId: 1,
  networkId: "eip155",
};
const riskHit = { documentId: "invoice", branch: "main", key: ["HIGHER"] };
const titleHits = ["a", "b"].map((documentId) => ({
  documentId,
  branch: "main",
  key: ["Title"],
}));
const issue = (code: string) => ({
  extensions: expect.objectContaining({ code, retryable: false }),
});
const denied = { errors: [issue("INDEX_DENIED")] };
const riskResult = {
  data: {
    risk: {
      risky: {
        results: [
          { documentId: "invoice", branch: "main", key: { level: "HIGHER" } },
        ],
        coverage: "COMPLETE",
        partial: false,
        nextCursor: null,
      },
    },
  },
};
const complete = (results: readonly IndexHit[]): IndexPage => ({
  results,
  coverage: "complete",
  partial: false,
});
function withPages(results: readonly IndexHit[]): IndexPage {
  return {
    ...complete(results.slice(0, 1)),
    ...(results.length > 1 && {
      nextCursor: "after-" + results.length,
      next: () => Promise.resolve(withPages(results.slice(1))),
    }),
  };
}

describe.each(["apollo", "stitching", "mercurius"] as const)(
  "index publication on %s",
  (gateway) => {
    let host: SubgraphHost;
    let finance: boolean;
    beforeAll(async () => {
      engine.installed = [risky, titles, completion];
      host = await startSubgraphHost({
        gateway,
        indexes: {
          routes: [
            {
              kind: "graphql",
              fields: [
                ["risk", "RiskQueries.risky"],
                ["risk", "RiskQueries.completion"],
                ["risk", "RiskQueries.version"],
                ["risk", "PrivateQueries.privateRisk"],
                ["lists", "ListQueries.lists"],
                ["lists", "ListQueries.messages"],
                ["lists", "ListQueries.accounts"],
              ],
            },
          ],
          audiences: { finance: { policy: "approved", version: 1 } },
          resolvePolicy: ({ policy }) =>
            policy === "approved"
              ? (user) => finance && user?.address === "finance"
              : undefined,
        },
      });
      await host.applyPackage("@test/reports", [Risk, Lists]);
      host.manager.validateIndexRoutes();
    });
    beforeEach(() => {
      finance = true;
      engine.commit.mockClear();
      engine.release.mockClear();
      engine.confirmList.mockReset().mockResolvedValue();
      engine.finishList.mockClear();
      engine.query.mockReset().mockImplementation(async (access, handle) => {
        if (!(await access.admit(handle, indexId(handle))))
          throw new IndexQueryError("INDEX_DENIED");
        if (handle.name === titles.name) return withPages(titleHits);
        if (handle.name === completion.name)
          return { ...complete([]), coverage: "eventual" };
        return complete([riskHit]);
      });
    });
    afterAll(async () => {
      await host.close();
    });

    it("runs the same HighRisk operation at the gateway, subgraph and workflow", async () => {
      for (const path of ["/graphql", "/graphql/risk"]) {
        expect(
          await host.post(path, highRisk, { after: null }, "finance"),
        ).toEqual(riskResult);
      }
      expect(
        await host.manager.executeSubgraph("risk", {
          query: highRisk,
          user: caller,
        }),
      ).toEqual(riskResult);
      const [access, , query] = engine.query.mock.calls.at(-1)!;
      expect(access.subject).toEqual({ address: "finance", key: "key" });
      expect(query).toMatchObject({
        eq: ["HIGHER"],
        limit: 25,
        consistency: "complete",
        failOnProjectionError: true,
      });
      expect(query).not.toHaveProperty("cursor");
      expect(query.signal).toBeInstanceOf(AbortSignal);
    });

    it("commits only selected continuations at the final delivery boundary", async () => {
      engine.query.mockResolvedValue(withPages([riskHit, riskHit]));
      const omitted = highRisk.replace("nextCursor", "");
      const aliased = highRisk.replace("nextCursor", "after:nextCursor");
      expect(await host.post("/graphql", omitted, {}, "finance")).toMatchObject(
        {
          data: { risk: { risky: { results: [{ documentId: "invoice" }] } } },
        },
      );
      expect(engine.commit).not.toHaveBeenCalled();
      expect(engine.release).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        "after-2",
      );
      expect(await host.post("/graphql", aliased, {}, "finance")).toMatchObject(
        { data: { risk: { risky: { after: "after-2" } } } },
      );
      expect(engine.commit).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        "after-2",
      );
      expect(engine.release).toHaveBeenCalledTimes(1);
    });

    it("prunes absent fields, empty containers, enum domains and federation access", async () => {
      const query = `{
      risk { version }
      visible: __type(name:"RiskQueries"){fields{name}}
      private: __type(name:"PrivateQueries"){name}
      riskLevel: __type(name:"RiskQueries_risky_Enum_RiskLevel"){name}
    }`;
      for (const path of ["/graphql", "/graphql/risk"]) {
        expect(await host.post(path, query)).toEqual({
          data: {
            risk: { version: "1" },
            visible: { fields: [{ name: "completion" }, { name: "version" }] },
            private: null,
            riskLevel: null,
          },
        });
        for (const source of [
          "{ risk { risky(eq:{level:NOT_A_LEVEL}) { partial } } }",
          "{ risk { alias:risky @skip(if:true) {partial} } }",
          "query { risk { ...Unknown } } fragment Unknown on RiskQueries { risky {partial} }",
          "{ risk { imaginary } }",
          "{ risk { omitted {partial} } }",
          "{ restricted { __typename } }",
          "{ wrong { __typename } }",
          "{ _service { sdl } }",
        ]) {
          const response = await host.post(path, source);
          expect(response).toMatchObject(denied);
          expect(response.errors).toHaveLength(1);
          expect(response.errors?.[0]).not.toHaveProperty("path");
          expect(response).not.toHaveProperty("data");
        }
      }
      expect(engine.query).not.toHaveBeenCalled();
    });

    it("checks managed literals and variables before execution and preserves response paths after", async () => {
      for (const query of [
        "{risk{risky(eq:{level:UNKNOWN}){partial}}}",
        "{risk{risky(limit:0.5){partial}}}",
        "query($n:Int!){risk{risky(limit:$n){partial}}}",
      ]) {
        const response = await host.manager.executeSubgraph("risk", {
          query,
          user: caller,
          variables: { n: "bad" },
        });
        expect(response).toMatchObject({
          errors: [issue("INDEX_INVALID_QUERY")],
        });
        expect(response).not.toHaveProperty("data");
        expect(response.errors?.[0]).not.toHaveProperty("path");
        expect(JSON.stringify(response)).not.toContain("UNKNOWN");
      }
      for (const args of [
        'prefix:{k1:"bad"}',
        'range:{k1:{gt:"bad"}}',
        "eq:{k0:true}",
        "direction:null",
        "prefix:null",
        "limit:0",
        "timeoutMs:0",
      ]) {
        const response = await host.manager.executeSubgraph("risk", {
          query: "{ alias:risk{ task:completion(" + args + "){partial} } }",
        });
        expect(response).toMatchObject({
          data: null,
          errors: [
            { ...issue("INDEX_INVALID_QUERY"), path: ["alias", "task"] },
          ],
        });
      }
      expect(engine.query).not.toHaveBeenCalled();
    });

    it("resolves tuple order by field presence and forwards the opaque write proof", async () => {
      const result = await host.post(
        "/graphql/risk",
        `{
      risk { completion(eq:{k1:null,k0:false}, consistencyToken:"proof",direction:DESC){partial} }
    }`,
      );
      expect(result).toEqual({
        data: { risk: { completion: { partial: false } } },
      });
      expect(engine.query.mock.calls[0]?.[2]).toMatchObject({
        eq: [false, null],
        direction: "desc",
        consistencyToken: { indexBarrier: "proof" },
      });
    });

    it("reads the visible prefix across snapshot pages and enforces the list defaults", async () => {
      const result = await host.post("/graphql", lists, { drive: "d" });
      expect(result).toEqual({
        data: {
          todo: {
            lists: [
              { id: "a", title: "Title" },
              { id: "b", title: "Title" },
            ],
          },
        },
      });
      expect(engine.query.mock.calls[0]?.[2]).toMatchObject({
        driveId: "d",
        limit: 25,
        consistency: "complete",
        snapshot: true,
        failOnProjectionError: true,
      });
      expect(
        await host.post("/graphql/lists", lists, { drive: "d", first: 1 }),
      ).toEqual({ data: { todo: { lists: [{ id: "a", title: "Title" }] } } });
      expect(
        await host.post(
          "/graphql/lists",
          `{todo{
      first:messages(driveId:"d"){id}
      all:messages(driveId:"d",limit:null){id}
    }}`,
        ),
      ).toEqual({
        data: {
          todo: { first: [{ id: "a" }], all: [{ id: "a" }, { id: "b" }] },
        },
      });
      for (const first of [null, 0, 101]) {
        expect(
          await host.post("/graphql/lists", lists, { drive: "d", first }),
        ).toMatchObject({ errors: [issue("INDEX_INVALID_QUERY")] });
      }
    });

    it("hands off a held list once and restarts a withdrawn cut without leaking rows", async () => {
      engine.query
        .mockResolvedValueOnce(withPages(titleHits))
        .mockResolvedValue(complete([]));
      const response = await host.post("/graphql/lists", lists, { drive: "d" });
      expect(response).toEqual({
        data: {
          todo: {
            lists: [
              { id: "a", title: "Title" },
              { id: "b", title: "Title" },
            ],
          },
        },
      });
      expect(engine.query).toHaveBeenCalledTimes(1);
      expect(engine.confirmList).toHaveBeenCalled();
      expect(engine.finishList).toHaveBeenCalledExactlyOnceWith(true);
      engine.finishList.mockClear();
      engine.query.mockResolvedValueOnce(withPages(titleHits));
      engine.confirmList.mockRejectedValueOnce(
        new IndexQueryError("INDEX_CURSOR_STALE"),
      );
      expect(await host.post("/graphql/lists", lists, { drive: "d" })).toEqual({
        data: { todo: { lists: [] } },
      });
      expect(engine.finishList.mock.calls).toEqual([[false], [true]]);
    });

    it("retains a nested list until the gateway rechecks its limit error", async () => {
      engine.query.mockResolvedValue(withPages([...titleHits, ...titleHits]));
      engine.confirmList.mockImplementation(() =>
        engine.finishList.mock.calls.length
          ? Promise.reject(new IndexQueryError("INDEX_CURSOR_STALE"))
          : Promise.resolve(),
      );
      const query = '{todo{accounts(driveId:"d"){id title}}}';
      expect(await host.post("/graphql", query)).toMatchObject({
        data: null,
        errors: [{ ...issue("INDEX_LIMIT"), path: ["todo", "accounts"] }],
      });
      expect(engine.finishList).toHaveBeenCalledExactlyOnceWith(false);
    });

    it.each(["/graphql", "/graphql/lists"])(
      "restarts a withdrawn cut before releasing a limit error at %s",
      async (path) => {
        engine.query
          .mockResolvedValueOnce(withPages([...titleHits, ...titleHits]))
          .mockResolvedValue(complete([]));
        engine.confirmList.mockRejectedValueOnce(
          new IndexQueryError("INDEX_CURSOR_STALE"),
        );
        const query = '{todo{accounts(driveId:"d"){id title}}}';
        expect(await host.post(path, query)).toEqual({
          data: { todo: { accounts: [] } },
        });
        expect(engine.finishList.mock.calls).toEqual([[false], [true]]);
      },
    );

    it("never releases a partial, oversized or malformed list", async () => {
      const query = '{todo{accounts(driveId:"d"){id title}}}';
      for (const [page, code] of [
        [{ ...complete([]), partial: true }, "INDEX_INCOMPLETE"],
        [withPages([...titleHits, ...titleHits]), "INDEX_LIMIT"],
        [
          complete([{ documentId: "x", branch: "main", key: [5] }]),
          "INDEX_EVALUATION_FAILED",
        ],
      ] as const) {
        engine.query.mockResolvedValue(page);
        expect(await host.post("/graphql/lists", query)).toMatchObject({
          data: null,
          errors: [{ ...issue(code), path: ["todo", "accounts"] }],
        });
      }
    });

    it("returns only public index error details at both endpoints and in process", async () => {
      engine.query.mockRejectedValue(
        Object.assign(new Error("private row"), {
          code: "INDEX_OVERFLOW",
          debug: "private",
        }),
      );
      for (const response of [
        await host.post("/graphql", highRisk, {}, "finance"),
        await host.manager.executeSubgraph("risk", {
          query: highRisk,
          user: caller,
        }),
      ]) {
        expect(response).toMatchObject({
          data: null,
          errors: [{ ...issue("INDEX_OVERFLOW"), path: ["risk", "risky"] }],
        });
        expect(JSON.stringify(response)).not.toContain("private");
        expect(JSON.stringify(response)).not.toContain("stacktrace");
      }
    });

    it("preserves validation errors unrelated to managed arguments", async () => {
      const result = await host.manager.executeSubgraph("risk", {
        query: "{risk{risky}}",
        user: caller,
      });
      expect(result.errors?.[0]?.message).toContain("must have a selection");
      expect(result.errors?.[0]?.extensions?.code).not.toBe(
        "INDEX_INVALID_QUERY",
      );
      expect(engine.query).not.toHaveBeenCalled();
    });

    it("refuses an invalid hit identity before GraphQL can serialize it", async () => {
      engine.query.mockResolvedValue(
        complete([{ ...riskHit, branch: "other" }]),
      );
      const result = await host.manager.executeSubgraph("risk", {
        query: highRisk,
        user: caller,
      });
      expect(result).toMatchObject({
        data: null,
        errors: [
          { ...issue("INDEX_EVALUATION_FAILED"), path: ["risk", "risky"] },
        ],
      });
    });

    it("withholds an error when the failing row stops being readable", async () => {
      engine.query
        .mockRejectedValueOnce(new IndexQueryError("INDEX_OVERFLOW"))
        .mockResolvedValue(complete([]));
      const result = await host.manager.executeSubgraph("risk", {
        query: highRisk,
        user: caller,
      });
      expect(result).toMatchObject({
        data: { risk: { risky: { results: [] } } },
      });
      expect(result.errors).toBeUndefined();
    });

    it("rejects an obsolete answer even when rechecking returns the same page", async () => {
      engine.query
        .mockResolvedValueOnce(complete([riskHit]))
        .mockImplementationOnce(() => {
          engine.revision++;
          return Promise.resolve(complete([riskHit]));
        })
        .mockResolvedValue(complete([]));
      const result = await host.manager.executeSubgraph("risk", {
        query: highRisk,
        user: caller,
      });
      expect(result).toMatchObject({
        data: { risk: { risky: { results: [] } } },
      });
    });

    it("restarts an undelivered first snapshot but never mixes continuation cuts", async () => {
      const pinned = highRisk.replace("limit: 25", "snapshot: true, limit: 25");
      for (const path of ["/graphql/risk", "/graphql"]) {
        const readThenChange = () =>
          engine.query
            .mockResolvedValueOnce(
              withPages([riskHit, { ...riskHit, documentId: "second" }]),
            )
            .mockRejectedValueOnce(new IndexQueryError("INDEX_CURSOR_STALE"))
            .mockResolvedValue(complete([]));
        readThenChange();
        expect(await host.post(path, pinned, {}, "finance")).toMatchObject({
          data: { risk: { risky: { results: [], nextCursor: null } } },
        });
        readThenChange();
        expect(
          await host.post(path, pinned, { after: "previous" }, "finance"),
        ).toMatchObject({
          errors: [{ extensions: { code: "INDEX_CURSOR_STALE" } }],
        });
      }
      expect(engine.release).toHaveBeenCalledTimes(4);
      expect(engine.commit).not.toHaveBeenCalled();
    });

    it("recomputes one pure query and keeps its original deadline", async () => {
      engine.query
        .mockResolvedValueOnce(complete([riskHit]))
        .mockResolvedValue(complete([]));
      const result = await host.manager.executeSubgraph("risk", {
        query: highRisk,
        user: caller,
      });
      expect(result).toMatchObject({
        data: { risk: { risky: { results: [] } } },
      });
      expect(engine.query.mock.calls[0]?.[2].signal).toBe(
        engine.query.mock.calls[2]?.[2].signal,
      );
      engine.query.mockImplementation(() =>
        Promise.resolve(
          complete(engine.query.mock.calls.length % 2 ? [riskHit] : []),
        ),
      );
      expect(
        await host.manager.executeSubgraph("risk", {
          query: highRisk,
          user: caller,
        }),
      ).toMatchObject({
        data: null,
        errors: [
          {
            message:
              "The read was canceled or reached its time or retry limit.",
            extensions: {
              code: "INDEX_TIMEOUT",
              repair: "retryRead",
              retryable: true,
            },
          },
        ],
      });
    });

    it("uses complete, strict workflow reads and refuses explicit weaker page options", async () => {
      const workflow = (args: string) =>
        host.manager.executeSubgraph("risk", {
          query: "{risk{risky(" + args + "){coverage partial}}}",
          user: caller,
          indexRoute: "workflow",
        });
      expect(await workflow("limit:5")).toEqual({
        data: { risk: { risky: { coverage: "COMPLETE", partial: false } } },
      });
      expect(engine.query.mock.calls[0]?.[2]).toMatchObject({
        consistency: "complete",
        failOnProjectionError: true,
      });
      for (const args of [
        "consistency:EVENTUAL",
        "failOnProjectionError:false",
      ]) {
        expect(await workflow(args)).toMatchObject({
          errors: [issue("INDEX_INVALID_QUERY")],
        });
      }
    });

    it("never replays an unrelated resolver in a mixed operation", async () => {
      heartbeat.mockClear();
      engine.query
        .mockResolvedValueOnce(complete([riskHit]))
        .mockResolvedValue(complete([]));
      const result = await host.manager.executeSubgraph("risk", {
        query: highRisk.replace("risk {", "heartbeat risk {"),
        user: caller,
      });
      expect(result).toMatchObject({
        data: null,
        errors: [issue("INDEX_UNAVAILABLE")],
      });
      expect(heartbeat).toHaveBeenCalledTimes(1);
    });

    it("does not replay ordinary nested fields on a managed row", async () => {
      details.mockClear();
      engine.confirmList.mockRejectedValueOnce(
        new IndexQueryError("INDEX_CURSOR_STALE"),
      );
      engine.query
        .mockResolvedValueOnce(complete(titleHits.slice(0, 1)))
        .mockResolvedValue(complete([]));
      const result = await host.manager.executeSubgraph("lists", {
        query:
          '{ todo { lists(driveId: "d") { ...Detail } } } fragment Detail on Row { note: details }',
        user: caller,
      });
      expect(result).toMatchObject({
        data: null,
        errors: [issue("INDEX_UNAVAILABLE")],
      });
      expect(details).toHaveBeenCalledTimes(1);
    });

    it("cancels a pending managed read with its caller's signal", async () => {
      const callerSignal = new AbortController();
      engine.query.mockImplementation((_access, _handle, options) => {
        callerSignal.abort();
        expect(options.signal?.aborted).toBe(true);
        return Promise.resolve(complete([riskHit]));
      });
      const result = await host.manager.executeSubgraph("risk", {
        query: highRisk,
        user: caller,
        signal: callerSignal.signal,
      });
      expect(result).toMatchObject({
        data: null,
        errors: [
          { extensions: expect.objectContaining({ code: "INDEX_TIMEOUT" }) },
        ],
      });
    });

    it.each(["/graphql", "/graphql/risk"])(
      "rechecks hash-only persisted operations at %s",
      async (path) => {
        const extensions = {
          persistedQuery: {
            version: 1,
            sha256Hash: createHash("sha256").update(highRisk).digest("hex"),
          },
        };
        const send = async (query?: string) =>
          fetch(host.origin + path, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: "Bearer finance",
            },
            body: JSON.stringify({ query, extensions }),
          });
        const sendGet = () =>
          fetch(
            host.origin +
              path +
              "?" +
              new URLSearchParams({
                extensions: JSON.stringify(extensions),
              }).toString(),
            {
              headers: {
                "content-type": "application/json",
                authorization: "Bearer finance",
              },
            },
          );
        const response = await send(highRisk);
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(await response.json()).toEqual(riskResult);
        expect(await (await send()).json()).toEqual(riskResult);
        expect(await (await sendGet()).json()).toEqual(riskResult);
        finance = false;
        expect(await (await send()).json()).toMatchObject(denied);
        expect(await (await sendGet()).json()).toMatchObject(denied);
      },
    );

    it.each([1, 2])(
      "discards a payload when access changes during read %i",
      async (iteration) => {
        engine.query.mockImplementation(() => {
          if (engine.query.mock.calls.length === iteration) finance = false;
          return Promise.resolve(complete([riskHit]));
        });
        const response = await host.manager.executeSubgraph("risk", {
          query: highRisk,
          user: caller,
        });
        expect(response).toMatchObject({ ...denied, data: null });
        expect(response.errors?.[0]).not.toHaveProperty("path");
      },
    );
  },
);

it("rejects retired published helpers and subclasses at every entry", () => {
  const obsolete = Symbol.for("powerhouse.subgraph.index");
  class Legacy {
    static [obsolete] = true;
  }
  class Child extends Legacy {}
  for (const cls of [Legacy, Child]) {
    expect(() => checkSubgraphClass(cls, "registration")).toThrow(
      "PH-INDEX-MIGRATION-REQUIRED",
    );
    expect(() => checkSubgraphClass(new cls(), "construction")).toThrow(
      "PH-INDEX-MIGRATION-REQUIRED",
    );
  }
});

const mailRows = ph.list(
  ph.ref(ph.object("Row", { fields: { id: ph.String({ required: true }) } }), {
    required: true,
  }),
  { required: true },
);

class Mail extends Subgraph {
  static override readonly subgraphName = "mail";
  static override getSchema(
    schema: SchemaBuilder<Mail>,
  ): readonly SubgraphSchemaEntry<Mail>[] {
    return schema.indexQueries("mail", {
      typeName: "MailQueries",
      scope: { drive: "driveId" },
      fields: {
        messages: {
          index: titles,
          type: mailRows,
          args: { driveId, limit: ph.Int() },
          list: {
            limit: { argument: "limit", max: 100, omitted: "all", null: "all" },
            map: (hit) => ({ id: hit.key[0] }),
          },
        },
        version: { public: true, constant: "1" },
      },
    });
  }
}
const messages = `query Mail($drive: String!) {
  mail { messages(driveId:$drive){id} version }
}`;
const replayOptions = {
  readClient: {} as IReactorReadClient,
  writeClient: {} as IReactorWriteClient,
  subgraphs: [Mail],
  indexes: {
    routes: [
      {
        kind: "graphql",
        fields: [
          ["mail", "MailQueries.messages"],
          ["mail", "MailQueries.version"],
        ],
      },
    ],
  },
} as const;

it("replays the workflow caller, cap and abort signal through the actual Mail contract", async () => {
  engine.installed = [titles];
  engine.query.mockReset().mockResolvedValue(complete([]));
  const replay = await createIndexReplayHost({
    ...replayOptions,
    logger: makeHarnessLogger(),
  });
  try {
    const controller = new AbortController();
    const request = {
      query: messages,
      variables: { drive: "d" },
      user: { address: "operator", chainId: 1, networkId: "eip155" },
      signal: controller.signal,
      indexRoute: "workflow",
      indexMaxPageSize: 5,
    } as const;
    expect(await replay.executeSubgraph("mail", request)).toEqual({
      data: { mail: { messages: [], version: "1" } },
    });
    const [access, , args] = engine.query.mock.calls[0];
    expect(access.subject).toEqual({ address: "operator" });
    expect(access.subject).not.toHaveProperty("key");
    expect(args).toMatchObject({ limit: 5, driveId: "d" });
    engine.query.mockResolvedValue({
      ...complete(titleHits),
      nextCursor: "more",
      next: () => Promise.reject(new IndexQueryError("INDEX_INCOMPLETE")),
    });
    expect(await replay.executeSubgraph("mail", request)).toMatchObject({
      data: null,
      errors: [{ ...issue("INDEX_INCOMPLETE"), path: ["mail", "messages"] }],
    });
    controller.abort();
    expect(args.signal?.aborted).toBe(true);
  } finally {
    await replay.shutdown();
  }
});

it("fails registration for a stale plan, absent audience or unknown field", async () => {
  const logger = makeHarnessLogger();
  engine.installed = [];
  await expect(
    createIndexReplayHost({ ...replayOptions, logger }),
  ).rejects.toThrow("PH-DM-INDEX-BINDING");
  engine.installed = [titles, risky, completion];
  await expect(
    createIndexReplayHost({ ...replayOptions, logger, subgraphs: [Risk] }),
  ).rejects.toThrow("Unresolved policy");
  await expect(
    createIndexReplayHost({
      ...replayOptions,
      logger,
      indexes: {
        routes: [{ kind: "graphql", fields: [["mail", "MailQueries.absent"]] }],
      },
    }),
  ).rejects.toThrow("Unknown publication");
});

it("never exposes an installed field through an unapproved GraphQL route", async () => {
  engine.installed = [titles];
  const replay = await createIndexReplayHost({
    ...replayOptions,
    logger: makeHarnessLogger(),
    indexes: {
      routes: [{ kind: "typed", plans: [indexId(titles)] }],
    },
  });
  try {
    expect(
      await replay.executeSubgraph("mail", {
        query: messages,
        variables: { drive: "d" },
      }),
    ).toMatchObject(denied);
    expect(
      await replay.executeSubgraph("mail", {
        query: "{__schema{queryType{name}}}",
      }),
    ).toMatchObject(denied);
  } finally {
    await replay.shutdown();
  }
});

it("rejects downgraded or incomplete bindings on otherwise unchanged schemas", () => {
  const original = Mail[SUBGRAPH_PROTOCOL];
  expect(original.version).toBe(2);
  for (const override of [
    { version: 1 },
    { indexBindings: () => new Map() },
    { version: 2, indexBindings: undefined },
  ]) {
    class Changed extends Mail {}
    Object.defineProperty(Changed, SUBGRAPH_PROTOCOL, {
      value: { ...original, ...override },
    });
    expect(() => checkSubgraphClass(Changed, "registration")).toThrow();
  }
});
