import type { IAnalyticsStore } from "@powerhousedao/analytics-engine-core";
import {
  getInstalledIndexes,
  ReactorBuilder,
  ReactorClientBuilder,
  type IRelationalDb,
  type ISyncManager,
} from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { signFor, testSigner } from "@powerhousedao/shared/testing";
import { toTransportAction } from "@powerhousedao/shared/document-model";
import {
  bindPackageIndex,
  defineDocumentModel,
  defineIndex,
  indexId,
  indexTransportRequest,
  materialize,
  ph,
} from "document-model";
import { print } from "graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "graphql-ws";
import { WebSocket, WebSocketServer } from "ws";
import { ExpressHttpAdapter } from "../../src/graphql/gateway/adapter-http-express.js";
import { createAuthFetchMiddleware } from "../../src/graphql/gateway/auth-middleware.js";
import { createGatewayAdapter } from "../../src/graphql/gateway/factory.js";
import { GraphQLManager } from "../../src/graphql/graphql-manager.js";
import { createReactorGraphQLClient } from "../../src/graphql/reactor/factory.js";
import {
  QueryIndexDocument,
  SubscribeIndexDocument,
} from "../../src/graphql/reactor/gen/graphql.js";
import { ReactorSubgraph } from "../../src/graphql/reactor/subgraph.js";
import { Subgraph } from "../../src/graphql/subgraph-class/subgraph.js";
import type {
  SchemaBuilder,
  SubgraphSchemaEntry,
} from "../../src/graphql/subgraph-class/schema-builder.js";
import type { AuthService } from "../../src/services/auth.service.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
} from "../../src/services/authorization.service.js";
import { makeHarnessLogger } from "../utils/graphql-manager-harness.js";

const item = ph.object("TransportInvoiceLine", {
  fields: {
    id: ph.String({ required: true }),
    quantity: ph.Int({ required: true }),
  },
});
const bill = defineDocumentModel({
  name: "TransportInvoice",
  id: "test/transport-invoice",
  description: "",
  extension: "invoice",
  author: { name: "Test" },
  version: 1,
  scopes: {
    global: {
      schema: ph.object("TransportInvoiceState", {
        fields: {
          amount: ph.Int({ required: true }),
          label: ph.String({ required: true }),
          items: ph.list(ph.ref(item, { required: true }), { required: true }),
        },
      }),
      initialValue: {
        amount: 0,
        label: "open",
        items: [
          { id: "duplicate", quantity: 0 },
          { id: "duplicate", quantity: 1 },
        ],
      },
    },
  },
});
const billing = bill.module("billing", {
  operations: ({ global }) => ({
    charge: global({
      input: { amount: ph.Int({ required: true }) },
      reduce(state, input) {
        state.amount = input.amount;
      },
    }),
  }),
});
const invoice = materialize(
  bill.version({
    modules: [billing],
    indexes: ({ doc, index }) => ({
      byLabel: index(doc.state.global.label).include({
        amount: doc.state.global.amount,
      }),
      byAmount: index(doc.state.global.amount),
      byItem: index.each(doc.state.global.items, (line) => ({
        id: line.id,
        key: [line.quantity],
      })),
    }),
  }),
);
const { byLabel, byAmount, byItem } = invoice.indexes;
const packageName = "@test/key-index";
const find = defineIndex({
  name: "find",
  sources: { bill: invoice },
  parameters: { keys: { list: ph.String({ required: true }), maxItems: 2 } },
  query: ({ db, params }) =>
    db
      .selectFrom("bill")
      .where("bill.label", "in", params.keys)
      .select("bill.label"),
  key: ["label"],
});

class KeyIndex extends Subgraph {
  static override readonly subgraphName = "key-index";
  static override getSchema(
    schema: SchemaBuilder<KeyIndex>,
  ): readonly SubgraphSchemaEntry<KeyIndex>[] {
    const row = ph.object("KeyIndexRow", {
      fields: { key: ph.String({ required: true }) },
    });
    return schema.indexQueries("keyIndex", {
      typeName: "KeyQueries",
      fields: {
        find: {
          index: bindPackageIndex(packageName, find),
          args: {
            keys: ph.list(ph.String({ required: true }), { required: true }),
          },
          arguments: { "params.keys": "keys" },
          type: ph.list(ph.ref(row, { required: true }), { required: true }),
          list: {
            limit: { all: true, max: 100 },
            map: (hit) => ({ key: hit.key[0] }),
          },
        },
      },
    });
  }
}

const complete = {
  consistency: "complete",
  failOnProjectionError: true,
} as const;
const request = indexTransportRequest(byLabel, complete).request;
const operation = print(QueryIndexDocument);

async function start(
  adapter: "stitching" | "apollo" | "mercurius",
  cursorLimit?: number,
) {
  const signer = await testSigner();
  const writer = { ...signer.user!, appKey: signer.app!.key };
  const otherSigner = await testSigner(writer.address, { app: "second" });
  const other = { ...writer, appKey: otherSigner.app!.key };
  const builder = new ReactorBuilder()
    .withDocumentModelSources([driveDocumentModelModule, invoice])
    .withModelIndexes({ packageName, indexes: { find } });
  if (cursorLimit)
    builder.withIndexPolicy({
      tenant: "default",
      revision: "one",
      limits: {
        maxCursors: cursorLimit,
        maxPinnedSnapshots: cursorLimit,
        maxPageSize: 1,
        maxQueryBytes: 64,
      },
    });
  const reactor = await new ReactorClientBuilder()
    .withSigner(signer)
    .withReactorBuilder(builder)
    .buildModule();
  const { client } = reactor;
  const ids: string[] = [];
  const proofs: string[] = [];
  for (const amount of cursorLimit ? [10, 11, 12, 13, 14] : [10, 11]) {
    const doc = await (
      await client.write.create(invoice.utils.createDocument())
    ).document();
    ids.push(doc.header.id);
    const { token } = await (
      await client.write.execute(doc.header.id, "main", [
        invoice.actions.charge({ amount }),
      ])
    ).readable;
    proofs.push(token.indexBarrier!);
  }
  const receipt = await (
    await client.write.execute(ids[0], "main", [
      invoice.actions.charge({ amount: 12 }),
    ])
  ).readable;
  const httpAdapter = new ExpressHttpAdapter();
  const server = await httpAdapter.listen(0, undefined, "127.0.0.1");
  const port = (server.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}/graphql`;
  const wsServer = new WebSocketServer({ server });
  const logger = makeHarnessLogger();
  const allowed = new Set(ids);
  const credential: {
    valid: boolean;
    admitted: boolean;
    beforeRelease?: () => void | Promise<void>;
  } = { valid: true, admitted: true };
  const auth = {
    onCredentialInvalidated: () => () => undefined,
    isCredentialValid: async () => {
      await credential.beforeRelease?.();
      return credential.valid;
    },
    authenticateWebSocketConnection: (params: Record<string, unknown>) =>
      Promise.resolve(
        params.authorization === "Bearer writer" ? writer : other,
      ),
    authenticateRequest: (http: Request) =>
      Promise.resolve({
        user:
          http.headers.get("authorization") === "Bearer writer"
            ? writer
            : other,
        admins: [],
        auth_enabled: true,
      }),
  } as unknown as AuthService;
  const manager = new GraphQLManager({
    path: "/",
    port,
    httpServer: server,
    wsServer,
    httpAdapter,
    logger,
    gatewayAdapter: await createGatewayAdapter(adapter, logger),
    readClient: reactor.read,
    writeClient: reactor.write,
    authService: auth,
    relationalDb: {} as IRelationalDb,
    analyticsStore: {} as IAnalyticsStore,
    syncManager: {} as ISyncManager,
    featureFlags: { enableDocumentModelSubgraphs: false },
    authorizationService: createAuthorizationService({
      admins: [],
      policy: AuthorizationPolicy.OPEN,
      defaultProtection: false,
    }),
    indexes: {
      routes: [
        { kind: "graphql", fields: [["key-index", "KeyQueries.find"]] },
        { kind: "typed", plans: [indexId(byLabel), indexId(byItem)] },
        { kind: "workflow", plans: [indexId(byAmount), indexId(byItem)] },
      ],
      limits: { pageSize: 2 },
      admit: (user) => credential.admitted && user?.appKey === writer.appKey,
      authorize: (_user, id) => allowed.has(id),
    },
  });
  async function close() {
    try {
      await manager.shutdown();
    } finally {
      if (server.listening)
        await new Promise<void>((resolve) => server.close(() => resolve()));
      await reactor.reactorModule?.shutdown();
    }
  }
  try {
    expect(getInstalledIndexes(reactor.read)).toHaveLength(4);
    await manager.init(
      [ReactorSubgraph, KeyIndex],
      createAuthFetchMiddleware(auth),
    );
  } catch (error) {
    await close();
    throw error;
  }
  function sdk(path = "", key = "writer") {
    return createReactorGraphQLClient(url + path, fetch, {
      authorization: "Bearer " + key,
    });
  }
  async function post(
    variables: unknown,
    query = operation,
    key = "writer",
    path = "/r",
  ) {
    return fetch(url + path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
  }
  function watch() {
    const closed = Promise.withResolvers<number>();
    const socket = createClient({
      on: {
        closed: (event) => closed.resolve((event as { code: number }).code),
      },
      url: `ws://127.0.0.1:${port}/graphql/subscriptions`,
      webSocketImpl: WebSocket,
      connectionParams: { authorization: "Bearer writer" },
      retryAttempts: 0,
    });
    const updates = socket.iterate({
      query: print(SubscribeIndexDocument),
      variables: { request },
    });
    return { updates, closed: closed.promise, close: () => socket.dispose() };
  }
  async function change(amount: number) {
    await (
      await client.write.execute(ids[0], "main", [
        invoice.actions.charge({ amount }),
      ])
    ).readable;
  }
  return {
    url,
    writer,
    other,
    otherSigner,
    read: reactor.read,
    ids,
    proofs,
    allowed,
    credential,
    receipt,
    manager,
    shutdownReactor: () => reactor.reactorModule!.shutdown(),
    sdk,
    post,
    watch,
    change,
    close,
  };
}

function openStreams(
  host: Awaited<ReturnType<typeof start>>,
  signal: AbortSignal,
) {
  return ["", "/r"].map(async (path) => {
    const response = await fetch(host.url + path + "/stream", {
      method: "POST",
      headers: {
        authorization: "Bearer writer",
        "content-type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify({
        query: print(SubscribeIndexDocument),
        variables: { request },
      }),
      signal,
    });
    expect(response.status).toBe(200);
    const reader = response
      .body!.pipeThrough(new TextDecoderStream())
      .getReader();
    let events = "";
    while (!events.includes('"invalidated":false')) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error(events);
      events += chunk.value;
    }
    return async () => {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) return events;
        events += chunk.value;
      }
    };
  });
}

it.each(["stitching", "apollo", "mercurius"] as const)(
  "completes live index streams when the reactor stops first on %s",
  async (adapter) => {
    const host = await start(adapter);
    const client = new AbortController();
    const socket = host.watch();
    let guard: ReturnType<typeof setTimeout> | undefined;
    try {
      const [readers, initial] = await Promise.all([
        Promise.all(openStreams(host, client.signal)),
        socket.updates.next(),
      ]);
      expect(initial.value).toMatchObject({
        data: { subscribeIndex: { invalidated: false } },
      });
      guard = setTimeout(() => client.abort(), 4000);
      const [events, next] = await Promise.all([
        Promise.all(readers.map((finish) => finish())),
        socket.updates.next(),
        host.shutdownReactor(),
      ]);
      for (const stream of events) {
        expect(stream).not.toContain('"errors"');
        expect(stream).toContain("event: complete");
      }
      expect(next.done).toBe(true);
    } finally {
      clearTimeout(guard);
      client.abort();
      await socket.close();
      await host.close();
    }
  },
);

it.each(["stitching", "apollo", "mercurius"] as const)(
  "ends live index subscriptions on %s without stopping the caller's reactor",
  async (adapter) => {
    const host = await start(adapter);
    const client = new AbortController();
    const socket = host.watch();
    const streams = openStreams(host, client.signal);
    let guard: ReturnType<typeof setTimeout> | undefined;
    const release = Promise.withResolvers<void>();
    try {
      const [readers, initial] = await Promise.all([
        Promise.all(streams),
        socket.updates.next(),
      ]);
      expect(initial.value).toMatchObject({
        data: { subscribeIndex: { invalidated: false } },
      });
      // An ordinary read at its permission check must still finish.
      const reading = Promise.withResolvers<void>();
      host.credential.beforeRelease = () => {
        delete host.credential.beforeRelease;
        reading.resolve();
        return release.promise;
      };
      const read = host.post({ request });
      await reading.promise;
      // The server must initiate completion, even for subscriptions that
      // would otherwise wait indefinitely for an index change.
      guard = setTimeout(() => client.abort(), 4000);
      const stop = host.manager.shutdown();
      release.resolve();
      const [events, code, response] = await Promise.all([
        Promise.all(readers.map((finish) => finish())),
        socket.closed,
        read,
        stop,
      ]);
      expect(await response.json()).toMatchObject({
        data: { queryIndex: { coverage: "complete" } },
      });
      expect(code).toBe(1001);
      for (const stream of events) expect(stream).toContain("event: complete");
      const retained = await host.read.queryIndex(byLabel, complete);
      expect(retained.results.map((row) => row.documentId).sort()).toEqual(
        [...host.ids].sort(),
      );
    } finally {
      clearTimeout(guard);
      release.resolve();
      client.abort();
      await socket.close();
      await host.close();
    }
  },
);

it.each(["stitching", "apollo"] as const)(
  "delivers an invalidation while the initial socket page fills the cursor quota on %s",
  async (adapter) => {
    const host = await start(adapter, 1);
    const socket = host.watch();
    try {
      const initial = (await socket.updates.next()).value as {
        data: {
          subscribeIndex: { page: { results: { documentId: string }[] } };
        };
      };
      expect(initial).toMatchObject({
        data: {
          subscribeIndex: {
            invalidated: false,
            page: {
              nextCursor: expect.any(String),
              results: [expect.any(Object)],
            },
          },
        },
      });
      await expect(host.sdk().QueryIndex({ request })).rejects.toMatchObject({
        code: "INDEX_LIMIT",
      });
      const next = socket.updates.next();
      host.allowed.delete(
        initial.data.subscribeIndex.page.results[0].documentId,
      );
      await host.change(34);
      expect((await next).value).toEqual({
        data: { subscribeIndex: { page: null, invalidated: true } },
      });
      expect((await socket.updates.next()).done).toBe(true);
    } finally {
      await socket.close();
      await host.close();
    }
  },
  60_000,
);

it.each([true, false])(
  "frees all stale snapshots and preserves valid siblings (second pinned = %s)",
  async (pinned) => {
    const host = await start("stitching", 2);
    const query = `query Walk($one: ReactorIndexRequest!, $two: ReactorIndexRequest!) {
    a: queryIndex(request: $one) { results nextCursor }
    b: queryIndex(request: $two) { results nextCursor }
  }`;
    const wire = (cursor?: string, snapshot = true) => ({
      ...request,
      options: { ...complete, snapshot, ...(cursor && { cursor }) },
    });
    const read = async (first?: string, second?: string) => {
      const response = await host.post(
        { one: wire(first), two: wire(second, pinned) },
        query,
      );
      return (await response.json()) as {
        data: { a: { nextCursor: string }; b: { nextCursor: string } };
      };
    };
    const pair = {
      data: {
        a: { nextCursor: expect.any(String) },
        b: { nextCursor: expect.any(String) },
      },
    };
    try {
      const first = await read();
      expect(first).toMatchObject(pair);
      const { a, b } = first.data;
      expect(a.nextCursor).not.toBe(b.nextCursor);
      host.credential.beforeRelease = () => {
        delete host.credential.beforeRelease;
        host.allowed.delete(host.ids.toSorted().at(-1)!);
      };
      const failed = await read(a.nextCursor, b.nextCursor);
      expect(failed).toMatchObject({
        data: null,
        errors: expect.arrayContaining([
          expect.objectContaining({
            extensions: expect.objectContaining({ code: "INDEX_CURSOR_STALE" }),
          }),
        ]),
      });
      if (pinned) {
        // Both predecessors are invalid and neither proposal was delivered.
        expect(await read()).toMatchObject(pair);
      } else {
        const remaining = host.ids
          .toSorted()
          .filter((id) => host.allowed.has(id));
        const live = await host
          .sdk("/r")
          .QueryIndex({ request: wire(b.nextCursor, false) });
        expect(live.queryIndex.results).toMatchObject([
          { documentId: remaining[1] },
        ]);
      }
    } finally {
      await host.close();
    }
  },
  60_000,
);

it.each(["stitching", "apollo"] as const)(
  "rotates a consumed position only after delivering its replacement on %s",
  async (adapter) => {
    const host = await start(adapter, 1);
    try {
      const ids = host.ids.toSorted();
      for (const snapshot of [true, false]) {
        const wire = (cursor?: string) => ({
          ...request,
          options: { ...complete, snapshot, ...(cursor && { cursor }) },
        });
        const sdk = host.sdk("/r");
        const first = (await sdk.QueryIndex({ request: wire() })).queryIndex;
        expect(first.results).toMatchObject([{ documentId: ids[0] }]);
        const old = first.nextCursor!;
        const variables = { request: wire(old) };
        const omitted = await host.post(
          variables,
          operation.replace("nextCursor", ""),
          "writer",
          "",
        );
        expect(await omitted.json()).toMatchObject({
          data: { queryIndex: { results: [{ documentId: ids[1] }] } },
        });
        host.credential.beforeRelease = () => {
          delete host.credential.beforeRelease;
          host.credential.valid = false;
        };
        await expect(sdk.QueryIndex(variables)).rejects.toMatchObject({
          code: "INDEX_DENIED",
        });
        host.credential.valid = true;
        let cursor = old;
        for (let i = 1; i < ids.length; i++) {
          const current = { request: wire(cursor) };
          const entered = Promise.withResolvers<void>();
          const release = Promise.withResolvers<void>();
          host.credential.beforeRelease = () => {
            delete host.credential.beforeRelease;
            entered.resolve();
            return release.promise;
          };
          const replacing = host.sdk(i % 2 ? "" : "/r").QueryIndex(current);
          try {
            await Promise.race([entered.promise, replacing]);
            if (i < ids.length - 1) {
              await expect(sdk.QueryIndex(current)).rejects.toMatchObject({
                code: "INDEX_LIMIT",
              });
            }
          } finally {
            release.resolve();
          }
          const page = (await replacing).queryIndex;
          expect(page.results).toMatchObject([{ documentId: ids[i] }]);
          if (i === ids.length - 1) {
            expect(page.nextCursor).toBeNull();
            break;
          }
          expect(page.nextCursor).toEqual(expect.any(String));
          await expect(sdk.QueryIndex(current)).rejects.toMatchObject({
            code: "INDEX_CURSOR_STALE",
          });
          cursor = page.nextCursor!;
        }
        host.credential.admitted = false;
        await expect(
          sdk.QueryIndex({ request: wire(cursor) }),
        ).rejects.toMatchObject({
          code: "INDEX_DENIED",
        });
        host.credential.admitted = true;
      }
    } finally {
      await host.close();
    }
  },
  60_000,
);

it.each(["stitching", "apollo"] as const)(
  "uses a single retained position across list pages and release checks on %s",
  async (adapter) => {
    const host = await start(adapter, 1);
    try {
      const list = '{keyIndex{find(keys:["open"]){key}}}';
      for (const path of ["/key-index", "", "/key-index"]) {
        const result = await (await host.post({}, list, "writer", path)).json();
        expect(result).toEqual({
          data: { keyIndex: { find: host.ids.map(() => ({ key: "open" })) } },
        });
      }
      for (const id of host.ids.slice(2)) host.allowed.delete(id);
      const wire = {
        ...request,
        options: { ...complete, snapshot: true },
      };
      const oversized = {
        ...wire,
        options: { ...wire.options, eq: ["x".repeat(80)] },
      };
      await expect(
        host.sdk().QueryIndex({ request: oversized }),
      ).rejects.toMatchObject({ code: "INDEX_LIMIT" });
      for (const path of ["/r", ""]) {
        const answer = await (
          await host.post(
            { request: wire },
            operation.replace("nextCursor", ""),
            "writer",
            path,
          )
        ).json();
        expect(answer).toMatchObject({
          data: { queryIndex: { partial: false, coverage: "complete" } },
        });
      }
      host.credential.beforeRelease = () => {
        delete host.credential.beforeRelease;
        host.credential.valid = false;
      };
      const blocked = await (await host.post({ request: wire })).json();
      expect(blocked).toMatchObject({
        data: null,
        errors: [{ extensions: { code: "INDEX_DENIED" } }],
      });
      host.credential.valid = true;
      const answer = (await (
        await host.post(
          { request: wire },
          operation.replace("nextCursor", "after: nextCursor"),
          "writer",
          "",
        )
      ).json()) as { data: { queryIndex: { after: string } } };
      expect(answer).toMatchObject({
        data: { queryIndex: { after: expect.any(String) } },
      });
      const sdk = host.sdk("/r");
      await expect(sdk.QueryIndex({ request: wire })).rejects.toMatchObject({
        code: "INDEX_LIMIT",
      });
      const cursor = answer.data.queryIndex.after;
      const final = await sdk.QueryIndex({
        request: { ...wire, options: { ...wire.options, cursor } },
      });
      expect(final.queryIndex.results).toHaveLength(1);
      expect(final.queryIndex.nextCursor).toBeNull();
      const continuation = {
        request: { ...wire, options: { ...wire.options, cursor } },
      };
      host.credential.admitted = false;
      await expect(sdk.QueryIndex(continuation)).rejects.toMatchObject({
        code: "INDEX_DENIED",
      });
      host.credential.admitted = true;
      await expect(sdk.QueryIndex(continuation)).rejects.toMatchObject({
        code: "INDEX_CURSOR_STALE",
      });
      expect(
        (await sdk.QueryIndex({ request: wire })).queryIndex.nextCursor,
      ).toEqual(expect.any(String));
    } finally {
      await host.close();
    }
  },
  60_000,
);

describe.each(["stitching", "apollo"] as const)(
  "managed typed transport on %s",
  (adapter) => {
    let host: Awaited<ReturnType<typeof start>>;
    beforeAll(async () => {
      host = await start(adapter);
    }, 60_000);
    afterAll(async () => {
      await host.close();
    }, 30_000);

    it.each(["/r", ""])(
      "executes the checked request through /graphql%s, including the original write proof",
      async (path) => {
        const sdk = host.sdk(path);
        const proof = host.receipt.token.indexBarrier;
        expect(proof).toEqual(expect.any(String));
        const result = await sdk.QueryIndex({
          request: { ...request, consistencyToken: proof },
        });
        expect(result.queryIndex).toMatchObject({
          coverage: "complete",
          partial: false,
          nextCursor: null,
          results: host.ids.toSorted().map((documentId) => ({
            documentId,
            key: ["open"],
            branch: "main",
            value: { amount: documentId === host.ids[0] ? 12 : 11 },
          })),
        });
        const empty = await sdk.QueryIndex({
          request: { ...request, options: { ...complete, eq: ["absent"] } },
        });
        expect(empty.queryIndex).toMatchObject({
          results: [],
          coverage: "complete",
          partial: false,
          nextCursor: null,
        });
      },
    );

    it("exposes only admitted public capabilities, and uses the workflow allowlist for in-process calls", async () => {
      const sdk = host.sdk("/r");
      const { inspectIndexes } = await sdk.InspectIndexes({ formatVersion: 1 });
      expect(inspectIndexes).toMatchObject({
        entries: [
          { id: indexId(byItem) },
          {
            id: indexId(byLabel),
            limits: { maxPageSize: 2 },
            defaults: { limit: 2 },
          },
        ],
      });
      expect(JSON.stringify(inspectIndexes)).not.toMatch(
        /dependencies|planDigest|state.global|tenant|appKey/,
      );
      const { explainIndex } = await sdk.ExplainIndex({ request });
      expect(explainIndex).toMatchObject({
        binding: "matched",
        limits: { maxPageSize: 2 },
      });
      const execute = (wire: typeof request) =>
        host.manager.executeSubgraph("r", {
          user: host.writer,
          indexRoute: "workflow",
          indexMaxPageSize: 1,
          query: operation,
          variables: { request: wire },
        });
      expect(await execute(request)).toMatchObject({
        data: null,
        errors: [{ extensions: { code: "INDEX_DENIED" } }],
      });
      const amount = indexTransportRequest(byAmount, complete).request;
      expect(await execute(amount)).toMatchObject({
        data: {
          queryIndex: {
            results: [{ key: [11] }],
            nextCursor: expect.any(String),
          },
        },
      });
      await expect(sdk.QueryIndex({ request: amount })).rejects.toMatchObject({
        code: "INDEX_DENIED",
      });
    });

    it.each(["/r", ""])(
      "keeps strict projection failures distinct from successful empty pages through /graphql%s",
      async (path) => {
        const failed = indexTransportRequest(byItem, complete).request;
        const sdk = host.sdk(path);
        await expect(sdk.QueryIndex({ request: failed })).rejects.toMatchObject(
          {
            code: "INDEX_INCOMPLETE",
            path: ["queryIndex"],
            retryable: false,
            repair: "checkFailure",
          },
        );
        const partial = await sdk.QueryIndex({
          request: { ...failed, options: { consistency: "complete" } },
        });
        expect(partial.queryIndex).toMatchObject({
          coverage: "complete",
          partial: true,
          results: [],
          nextCursor: null,
        });
        const execution = await host.manager.executeSubgraph("r", {
          user: host.writer,
          indexRoute: "workflow",
          query: operation,
          variables: { request: failed },
        });
        expect(execution).toMatchObject({
          data: null,
          errors: [
            {
              path: ["queryIndex"],
              extensions: {
                code: "INDEX_INCOMPLETE",
                repair: "checkFailure",
                retryable: false,
              },
            },
          ],
        });
      },
    );

    it("runs the existing key lookup through a bounded list parameter and a one-hit workflow page cap", async () => {
      const lookup = (k: string[]) =>
        host.manager.executeSubgraph("key-index", {
          user: host.writer,
          indexRoute: "workflow",
          indexMaxPageSize: 1,
          query:
            "query ($k: [String!]!) { keyIndex { find(keys: $k) { key } } }",
          variables: { k },
        });
      expect(await lookup(["a"])).toEqual({ data: { keyIndex: { find: [] } } });
      expect(await lookup(["open"])).toEqual({
        data: { keyIndex: { find: [{ key: "open" }, { key: "open" }] } },
      });
      expect(await lookup(["a", "b", "c"])).toMatchObject({
        data: null,
        errors: [
          { extensions: { code: "INDEX_INVALID_QUERY", retryable: false } },
        ],
      });
    });

    it("forces complete strict reads on raw workflow queries and refuses explicit weaker options", async () => {
      const amounts = indexTransportRequest(byAmount, {}).request;
      const execute = (wire: typeof amounts) =>
        host.manager.executeSubgraph("r", {
          user: host.writer,
          indexRoute: "workflow",
          query: operation,
          variables: { request: wire },
        });
      expect(await execute(amounts)).toMatchObject({
        data: { queryIndex: { partial: false, coverage: "complete" } },
      });
      expect(
        await execute(indexTransportRequest(byItem, {}).request),
      ).toMatchObject({
        data: null,
        errors: [{ extensions: { code: "INDEX_INCOMPLETE" } }],
      });
      for (const options of [
        { consistency: "eventual" },
        { failOnProjectionError: false },
      ]) {
        expect(await execute({ ...amounts, options })).toMatchObject({
          data: null,
          errors: [
            {
              path: ["queryIndex"],
              extensions: { code: "INDEX_INVALID_QUERY" },
            },
          ],
        });
      }
    });

    it.each(["/r", ""])(
      "recomputes a changed live page before release on /graphql%s",
      async (path) => {
        const [removed, visible] = host.ids;
        host.credential.beforeRelease = () => {
          delete host.credential.beforeRelease;
          host.allowed.delete(removed);
        };
        try {
          const { queryIndex } = await host.sdk(path).QueryIndex({ request });
          expect(queryIndex.results).toEqual([
            expect.objectContaining({ documentId: visible }),
          ]);
        } finally {
          delete host.credential.beforeRelease;
          host.allowed.add(removed);
        }
      },
    );

    it.each(["QueryIndex", "ExplainIndex"] as const)(
      "counts the original field deadline through release on %s",
      async (operation) => {
        host.credential.beforeRelease = () => {
          delete host.credential.beforeRelease;
          return new Promise<void>((resolve) => setTimeout(resolve, 100));
        };
        try {
          const sdk = host.sdk("/r");
          await expect(
            sdk[operation]({
              request: { ...request, options: { ...complete, timeoutMs: 50 } },
            }),
          ).rejects.toMatchObject({
            code: "INDEX_TIMEOUT",
            retryable: true,
          });
        } finally {
          delete host.credential.beforeRelease;
        }
      },
    );

    it("filters jobs by the writer's entire subject even when the address matches", async () => {
      const jobId = host.receipt.job.id;
      const job = await host.sdk("/r").GetJobStatusWithBarrier({ jobId });
      const outsider = await host
        .sdk("/r", "other")
        .GetJobStatusWithBarrier({ jobId });
      expect(job.jobStatus?.consistencyToken.indexBarrier).toBe(
        host.receipt.token.indexBarrier,
      );
      expect(outsider.jobStatus?.consistencyToken.indexBarrier).toBeNull();
      await expect(
        host.sdk("/r", "other").QueryIndex({ request }),
      ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    });

    it.each(["/r", ""])(
      "negotiates write receipts on /graphql%s and binds both references to the same app",
      async (path) => {
        const sdk = host.sdk(path);
        const schema = await sdk.GetConsistencyTokenFields();
        expect(schema.__type?.fields).toContainEqual({ name: "indexBarrier" });
        expect(schema.mutations?.fields?.map((field) => field.name)).toEqual(
          expect.arrayContaining([
            "createDocumentWithBarrier",
            "deleteDocumentWithBarrier",
            "combineIndexBarriers",
          ]),
        );
        const variables = { formatVersion: 1, references: host.proofs };
        const { combineIndexBarriers } =
          await sdk.CombineIndexBarriers(variables);
        const proof = combineIndexBarriers.indexBarrier;
        expect(proof).toEqual(expect.any(String));
        expect(host.proofs).not.toContain(proof);
        const { queryIndex } = await sdk.QueryIndex({
          request: { ...request, consistencyToken: proof },
        });
        expect(queryIndex.results).toHaveLength(2);
        for (const forbidden of [
          () => host.sdk(path, "other").CombineIndexBarriers(variables),
          () =>
            sdk.CombineIndexBarriers({
              ...variables,
              references: [host.proofs[0], "changed"],
            }),
        ]) {
          await expect(forbidden()).rejects.toMatchObject({
            code: "INDEX_UNAVAILABLE",
            retryable: false,
            repair: "checkOutcome",
          });
        }
      },
    );

    it.each(["/r", ""])(
      "returns a signed job proof to its submitting app on /graphql%s",
      async (path) => {
        const sdk = host.sdk(path, "other");
        const documentIdOrSlug = host.ids[1];
        const charge = await signFor(
          host.otherSigner,
          invoice.actions.charge({ amount: 13 }),
          documentIdOrSlug,
        );
        const { mutateDocumentAsync } =
          await sdk.MutateDocumentAsyncWithBarrier({
            documentIdOrSlug,
            actions: [toTransportAction(charge)],
          });
        const jobId = mutateDocumentAsync.id;
        const throughHost = await host.read.waitForJob(jobId);
        expect(throughHost.consistencyToken.indexBarrier).toBeUndefined();
        const submitted = await sdk.GetJobStatusWithBarrier({ jobId });
        const original = await host
          .sdk(path)
          .GetJobStatusWithBarrier({ jobId });
        expect(submitted.jobStatus?.consistencyToken.indexBarrier).toEqual(
          expect.any(String),
        );
        expect(original.jobStatus?.consistencyToken.indexBarrier).toBeNull();
      },
    );

    it("returns caller-bound synchronous write proofs on create and delete", async () => {
      const sdk = host.sdk("/r");
      const document = invoice.utils.createDocument();
      const { createDocumentWithBarrier } = await sdk.CreateDocumentWithBarrier(
        { document },
      );
      expect(createDocumentWithBarrier.document.id).toBe(document.header.id);
      expect(createDocumentWithBarrier.indexBarrier).toEqual(
        expect.any(String),
      );
      const { deleteDocumentWithBarrier } = await sdk.DeleteDocumentWithBarrier(
        { idOrSlug: document.header.id },
      );
      expect(deleteDocumentWithBarrier.indexBarrier).toEqual(
        expect.any(String),
      );
      const { queryIndex } = await sdk.QueryIndex({
        request: {
          ...request,
          consistencyToken: deleteDocumentWithBarrier.indexBarrier,
        },
      });
      expect(queryIndex.results).toHaveLength(2);
    });

    it("rechecks permissions on continuation and does not disclose data to an unadmitted app", async () => {
      const sdk = host.sdk("/r");
      const options = { ...complete, limit: 1 };
      const page = (await sdk.QueryIndex({ request: { ...request, options } }))
        .queryIndex;
      expect(page.nextCursor).toEqual(expect.any(String));
      const next = {
        ...request,
        options: { ...options, cursor: page.nextCursor },
      };
      await expect(
        host.sdk("/r", "other").QueryIndex({ request: next }),
      ).rejects.toMatchObject({ code: "INDEX_DENIED" });
      host.allowed.clear();
      try {
        const { queryIndex } = await sdk.QueryIndex({ request: next });
        expect(queryIndex).toMatchObject({ results: [], nextCursor: null });
      } finally {
        for (const id of host.ids) host.allowed.add(id);
      }
    });

    it.each([
      [{ planDigest: "wrong" }, "INDEX_PLAN_MISMATCH"],
      [{ id: { ...request.id, packageName: "untrusted" } }, "INDEX_DENIED"],
      [{ id: { ...request.id, name: "unknown" } }, "INDEX_DENIED"],
      [{ formatVersion: 42 }, "INDEX_CAPABILITY_MISSING"],
      [{ kind: "vector" }, "INDEX_INVALID_QUERY"],
      [{ options: { ...complete, limit: 3 } }, "INDEX_INVALID_QUERY"],
      [
        { options: { ...complete, subject: { address: "fake" } } },
        "INDEX_INVALID_QUERY",
      ],
      [{ options: { ...complete, sql: "private" } }, "INDEX_INVALID_QUERY"],
      [{ options: { ...complete, signal: {} } }, "INDEX_INVALID_QUERY"],
      [
        { options: { ...complete, consistencyToken: "private" } },
        "INDEX_INVALID_QUERY",
      ],
      [{ consistencyToken: "forged" }, "INDEX_UNAVAILABLE"],
    ] as const)(
      "rejects a caller-supplied override %j",
      async (change, code) => {
        const response = await host.post({
          request: { ...request, ...change },
        });
        expect(response.headers.get("cache-control")).toContain("no-store");
        const value = await response.json();
        expect(value).toMatchObject({
          data: null,
          errors: [
            { path: ["queryIndex"], extensions: { code, retryable: false } },
          ],
        });
        expect(JSON.stringify(value)).not.toMatch(
          /private|test\/transport-invoice|stacktrace|\bSQL\b/,
        );
      },
    );

    it("returns request-level errors without paths, and marks successful results private too", async () => {
      const failed = await host.post({
        request: { ...request, formatVersion: "1" },
      });
      const body = await failed.json();
      expect(body).toMatchObject({
        errors: [
          {
            extensions: {
              code: "INDEX_INVALID_QUERY",
              repair: "inspectSignature",
              retryable: false,
            },
          },
        ],
      });
      expect(body.errors[0]).not.toHaveProperty("path");
      expect(body).not.toHaveProperty("data");
      expect(failed.headers.get("cache-control")).toContain("no-store");
      expect(
        (await host.post({ request })).headers.get("cache-control"),
      ).toContain("no-store");
    });
    it("drops a queued invalidation if the authorized result reverts before delivery", async () => {
      await host.change(31);
      const socket = host.watch();
      const reverted = Promise.withResolvers<void>();
      try {
        expect((await socket.updates.next()).value).toMatchObject({
          data: { subscribeIndex: { invalidated: false } },
        });
        host.credential.beforeRelease = async () => {
          delete host.credential.beforeRelease;
          await host.change(31);
          reverted.resolve();
        };
        const next = socket.updates.next();
        await host.change(32);
        await reverted.promise;
        expect(
          await Promise.race([
            next,
            new Promise<"listening">((resolve) =>
              setTimeout(() => resolve("listening"), 150),
            ),
          ]),
        ).toBe("listening");
        await host.change(33);
        expect((await next).value).toEqual({
          data: { subscribeIndex: { page: null, invalidated: true } },
        });
        expect((await socket.updates.next()).done).toBe(true);
      } finally {
        delete host.credential.beforeRelease;
        await socket.close();
      }
    });

    it.each([true, false])(
      "delivers one data-free invalidation or a terminal error on the socket, credential valid=%s",
      async (valid) => {
        const socket = host.watch();
        try {
          const first = await socket.updates.next();
          expect(first.value).toMatchObject({
            data: {
              subscribeIndex: {
                page: {
                  coverage: "complete",
                  partial: false,
                  results: expect.any(Array),
                },
                invalidated: false,
              },
            },
          });
          host.credential.valid = valid;
          await host.change(valid ? 21 : 22);
          const second = await socket.updates.next();
          if (valid) {
            expect(second.value).toEqual({
              data: { subscribeIndex: { page: null, invalidated: true } },
            });
          } else {
            expect(second.value).toMatchObject({
              data: null,
              errors: [
                {
                  path: ["subscribeIndex"],
                  extensions: {
                    code: "INDEX_DENIED",
                    repair: "stop",
                    retryable: false,
                  },
                },
              ],
            });
          }
          expect((await socket.updates.next()).done).toBe(true);
        } finally {
          host.credential.valid = true;
          await socket.close();
        }
      },
      15000,
    );
  },
);
