import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  completesSignedDeletes,
  type IReactorClient,
} from "../../src/client/types.js";
import { deleteDocumentAction } from "../../src/actions/index.js";
import { TestP256Signer } from "../utils/p256-signer.js";
import { authSubjectFromSigner } from "../../src/decision/auth-subject.js";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import { resolveIndexBarrier } from "../../src/indexes/barrier.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import {
  supportsModelIndexes,
  type IModelIndexClient,
} from "../../src/indexes/types.js";
import { createReactorClientProxy } from "../../src/rpc/client-proxy.js";
import { ReactorHostServer } from "../../src/rpc/host-server.js";
import { remoteIndexClient } from "../../src/rpc/indexes.js";
import { MessageRouter } from "../../src/rpc/message-router.js";
import { createPortTransport } from "../../src/rpc/transport.js";
import type { RpcRequest } from "../../src/rpc/protocol.js";
import { Assignment, build } from "../indexes/fixture.js";
import { direct } from "../indexes/materialized/fixture.js";

let reactor: InProcessReactorClientModule;
let channel: MessageChannel;
let host: ReactorHostServer;
let router: MessageRouter;
let admitted: boolean;
let client: IReactorClient & IModelIndexClient;
let requests: RpcRequest[];
const { byLabel } = Assignment.indexes;

beforeEach(async () => {
  admitted = true;
  reactor = await build(
    new ReactorBuilder()
      .withModelIndexes({
        packageName: "rpc-tasks",
        indexes: { byTarget: direct },
      })
      .withIndexPolicy({
        tenant: "default",
        revision: "1",
        allow: () => admitted,
      }),
  );
  channel = new MessageChannel();
  requests = [];
  channel.port1.addEventListener("message", (event) => {
    if (event.data.k === "req") requests.push(event.data);
  });
  host = new ReactorHostServer(
    reactor.client,
    createPortTransport(channel.port1),
  );
  host.start();
  router = new MessageRouter();
  router.attach(createPortTransport(channel.port2));
  const proxy = createReactorClientProxy(router);
  if (!supportsModelIndexes(proxy)) throw new Error("Missing proxy capability");
  client = proxy;
});

afterEach(async () => {
  host.stop();
  channel.port1.close();
  channel.port2.close();
  await reactor.reactorModule!.shutdown();
});

async function add(label: string, parent?: string) {
  const created = await client.write.create(
    Assignment.utils.createDocument(),
    parent,
  );
  const receipt = await created.readable;
  await (
    await client.write.execute(receipt.documentId, "main", [
      Assignment.actions.updateTask({ label, priority: 1 }),
    ])
  ).readable;
  await modelIndexStore(reactor.documentView)!.flush();
  return created;
}

it("serves the catalog, query pages and explanations with only reference, digest and opaque proof", async () => {
  if (!supportsModelIndexes(client.read))
    throw new Error("Missing read proxy capability");
  const first = await add("A");
  await add("B");
  const { token } = await first.written;
  const proof = {
    ...token,
    coordinates: [
      {
        documentId: "private",
        branch: "main",
        scope: "global",
        operationIndex: 999,
      },
    ],
  };
  const catalog = await client.inspectIndexes();
  expect(catalog.entries.map((entry) => entry.id.at(-1))).toContain("byLabel");
  expect(catalog.entries.map((entry) => entry.id.at(-1))).not.toContain(
    "confidential",
  );
  const page = await client.read.queryIndex(byLabel, {
    consistencyToken: proof,
    limit: 1,
    consistency: "complete",
  });
  expect(page.results.map((item) => item.key)).toEqual([["A"]]);
  expect(page.nextCursor).toBeTruthy();
  expect(
    (
      await client.read.queryIndex(byLabel, {
        cursor: undefined,
        limit: undefined,
      })
    ).results,
  ).toHaveLength(2);
  expect((await page.next!()).results.map((item) => item.key)).toEqual([["B"]]);
  expect(
    (await client.queryIndex(direct)).results.map((item) => item.key),
  ).toEqual([["A"], ["B"]]);
  expect(
    await client.explainIndex(byLabel, {}, { documentId: first.documentId }),
  ).toMatchObject({ binding: "matched", failure: null });
  const query = requests.find((message) => message.method === "index.query")!;
  expect(JSON.stringify(query)).toContain(token.indexBarrier!);
  expect(JSON.stringify(query)).not.toContain("private");
  expect(query.args[0]).toMatchObject({
    name: "byLabel",
    planDigest: byLabel.planDigest,
  });
  expect(query.args[0]).not.toHaveProperty("expressions");
  expect(query.args[0]).not.toHaveProperty("dependencies");
  await expect(
    client.queryIndex({ ...byLabel, planDigest: "stale" }),
  ).rejects.toMatchObject({
    code: "INDEX_PLAN_MISMATCH",
    repair: "reloadPackage",
    retryable: false,
  });
  await expect(
    client.queryIndex(Assignment.indexes.confidential),
  ).rejects.toMatchObject({ code: "INDEX_DENIED" });
  const { indexBarrier: _, ...legacy } = token;
  await expect(
    client.queryIndex(byLabel, { consistencyToken: legacy }),
  ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
  await expect(
    client.queryIndex(byLabel, {
      consistencyToken: { ...token, indexBarrier: "other" },
    }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  await expect(
    client.queryIndex(byLabel, { signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
}, 30000);

it("refuses malformed page, catalog, and explanation frames before handing data to a tab", async () => {
  const hit = {
    key: ["A"],
    documentId: "doc",
    branch: "main",
    value: { priority: 1 },
  };
  const complete = { results: [hit], partial: false, coverage: "complete" };
  for (const result of [
    complete,
    { ...complete, nextCursor: null, partial: undefined },
    { ...complete, nextCursor: null, coverage: "eventual" },
    { ...complete, nextCursor: null, results: [{ ...hit, key: [null] }] },
    {
      ...complete,
      nextCursor: null,
      results: [{ ...hit, value: { priority: "not an Int" } }],
    },
    { ...complete, nextCursor: null, results: [{ ...hit, arm: 1 }] },
  ]) {
    const invalid = remoteIndexClient(new MessageRouter(), () =>
      Promise.resolve(result),
    );
    await expect(
      invalid.queryIndex(byLabel, { consistency: "complete" }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  }
  const invalid = remoteIndexClient(new MessageRouter(), () =>
    Promise.resolve({}),
  );
  await expect(invalid.inspectIndexes()).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(invalid.explainIndex(byLabel, {})).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
}, 30000);

it("returns the caller-bound proof for a single signed delete without leaking it through the host's job methods", async () => {
  const { write, read } = client;
  if (!completesSignedDeletes(write))
    throw new Error("Expected signed deletion support.");
  const { documentId } = await add("delete signed");
  const action = deleteDocumentAction(documentId);
  const key = await TestP256Signer.create();
  const user = { address: "0xcaller", networkId: "eip155", chainId: 1 };
  const signature = await key.v2Tuple(
    action,
    { documentId, branch: "main" },
    user,
  );
  const deleted = await write.deleteSigned({
    action: {
      ...action,
      context: {
        signer: {
          user,
          app: { name: "test", key: key.did },
          signatures: [signature],
        },
      },
    },
  });
  const { token } = await deleted.written;
  expect(token.indexBarrier).toBeTruthy();
  expect((await deleted.readable).token).toEqual(token);
  const db = reactor.reactorModule!.database;
  const evidence = await resolveIndexBarrier(db, token, {
    address: user.address,
    key: key.did,
  });
  expect(evidence.some((entry) => entry.documentId === documentId)).toBe(true);
  expect(
    (await read.getJobStatus(deleted.jobId)).consistencyToken,
  ).not.toHaveProperty("indexBarrier");
  expect(
    (await read.waitForJob(deleted.jobId)).consistencyToken,
  ).not.toHaveProperty("indexBarrier");
});

it("combines batch receipts in either stage with the same coverage as the stored writes", async () => {
  const a = await add("one");
  const b = await add("two");
  const batch = await client.write.executeBatch({
    jobs: [a, b].map(({ documentId }, i) => ({
      key: String(i),
      documentId,
      scope: "global",
      branch: "main",
      actions: [
        Assignment.actions.updateTask({ label: "batch-" + i, priority: i + 1 }),
      ],
      dependsOn: i ? ["0"] : [],
    })),
  });
  const db = reactor.reactorModule!.database;
  const caller = authSubjectFromSigner(reactor.signer);
  for (const stage of ["written", "readable"] as const) {
    const receipts = await batch[stage];
    expect(Object.keys(receipts)).toEqual(["0", "1"]);
    const tokens = Object.values(receipts).map((receipt) => receipt.token);
    for (const token of tokens) expect(token.indexBarrier).toBeTruthy();
    const proof = await client.write.combineWriteTokens!(tokens);
    const obligations = await resolveIndexBarrier(db, proof, caller);
    expect(
      obligations.map((obligation) => obligation.documentId).sort(),
    ).toEqual([a.documentId, b.documentId].sort());
    const page = await client.queryIndex(byLabel, { consistencyToken: proof });
    expect(page.results.map((hit) => hit.key)).toEqual([
      ["batch-0"],
      ["batch-1"],
    ]);
  }
}, 30000);

it("returns the host's full composite proof and no-op proof across both stages", async () => {
  const parent = await add("parent");
  const created = await add("child", parent.documentId);
  const first = await created.written;
  const final = await created.readable;
  expect(first.token.indexBarrier).toBe(final.token.indexBarrier);
  const owner = authSubjectFromSigner(reactor.signer);
  const db = reactor.reactorModule!.database;
  const occurrences = await resolveIndexBarrier(db, first.token, owner);
  const parentReceipt = await parent.readable;
  const parentWithHiddenCoordinates = {
    ...parentReceipt.token,
    coordinates: [
      {
        documentId: "private",
        scope: "global",
        branch: "main",
        operationIndex: 8,
      },
    ],
  };
  const combined = await client.write.combineWriteTokens!([
    parentWithHiddenCoordinates,
    first.token,
  ]);
  const merged = await resolveIndexBarrier(db, combined, owner);
  expect(merged).toHaveLength(
    occurrences.length +
      (await resolveIndexBarrier(db, parentReceipt.token, owner)).length,
  );
  expect(combined.coordinates.some((row) => row.documentId === "private")).toBe(
    true,
  );
  const request = requests.find((entry) => entry.method === "writeBarrier")!;
  expect(request.args[0]).toEqual([
    parentReceipt.token.indexBarrier,
    first.token.indexBarrier,
  ]);
  expect(JSON.stringify(request)).not.toContain("private");
  await expect(
    client.write.combineWriteTokens!([
      first.token,
      { ...first.token, indexBarrier: "other" },
    ]),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  expect(
    occurrences.some(
      (row) => row.relationship?.targetId === created.documentId,
    ),
  ).toBe(true);
  expect(occurrences.some((row) => row.documentId === created.documentId)).toBe(
    true,
  );
  const noop = await client.write.upgradeDocument(created.documentId, 1);
  expect(noop.jobId).toBe("");
  await expect(
    resolveIndexBarrier(db, (await noop.readable).token, owner),
  ).resolves.toEqual([]);
  const requestsForReceipts = requests.filter(
    (message) => message.method === "writeReceipt",
  );
  expect(requestsForReceipts.length).toBeGreaterThanOrEqual(3);
  expect(
    requestsForReceipts.every(
      (message) =>
        typeof message.args[0] === "string" &&
        message.args[0] !== created.documentId,
    ),
  ).toBe(true);
}, 30000);

it("ends registrations on lost admission and disconnect without disclosing a document", async () => {
  const handle = await add("A");
  const invalidate = vi.fn();
  const error = vi.fn();
  await client.subscribeIndex(byLabel, {}, { invalidate, error });
  admitted = false;
  await (
    await client.write.execute(handle.documentId, "main", [
      Assignment.actions.updateTask({ label: "new", priority: 1 }),
    ])
  ).readable;
  await modelIndexStore(reactor.documentView)!.flush();
  await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
  expect(error.mock.calls[0][0]).toMatchObject({ code: "INDEX_DENIED" });
  expect(JSON.stringify(error.mock.calls)).not.toContain(handle.documentId);
  admitted = true;
  const next = await client.subscribeIndex(byLabel, {}, { invalidate, error });
  const pending = client.queryIndex(byLabel);
  router.detach();
  await expect(pending).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(2));
  expect(error.mock.calls[1][0]).toMatchObject({ code: "INDEX_UNAVAILABLE" });
  expect(invalidate).not.toHaveBeenCalled();
  next.unsubscribe();
  next.unsubscribe();
}, 30000);

it("drops managed work on heartbeat loss and reuses the port only for new reads", async () => {
  await add("A");
  const invalidate = vi.fn();
  const error = vi.fn();
  const subscription = await client.subscribeIndex(
    byLabel,
    {},
    { invalidate, error },
  );
  const pending = client.queryIndex(byLabel);
  router.setReachable(false);
  await expect(pending).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  await expect(client.inspectIndexes()).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(
    client.subscribeIndex(byLabel, {}, { invalidate, error }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  expect(error).toHaveBeenCalledOnce();
  expect(error.mock.calls[0][0]).toMatchObject({ code: "INDEX_UNAVAILABLE" });
  router.setReachable(true);
  const fresh = await client.queryIndex(byLabel);
  expect(fresh.results).toEqual(subscription.page.results);
  subscription.unsubscribe();
  router.detach();
  expect(error).toHaveBeenCalledOnce();
  expect(invalidate).not.toHaveBeenCalled();
}, 30000);

it("delivers a single visible invalidation and releases subscriptions on unsubscribe or abort", async () => {
  const handle = await add("A");
  const invalidate = vi.fn();
  const error = vi.fn();
  const subscription = await client.subscribeIndex(
    byLabel,
    {},
    { invalidate, error },
  );
  expect(subscription.page.results[0].key).toEqual(["A"]);
  const stop = vi.fn();
  const other = await client.subscribeIndex(
    byLabel,
    {},
    { invalidate: stop, error },
  );
  other.unsubscribe();
  other.unsubscribe();
  const controller = new AbortController();
  await client.subscribeIndex(
    byLabel,
    { signal: controller.signal },
    { invalidate: stop, error },
  );
  controller.abort();
  const change = async (label: string) => {
    await (
      await client.write.execute(handle.documentId, "main", [
        Assignment.actions.updateTask({ label, priority: 1 }),
      ])
    ).readable;
    await modelIndexStore(reactor.documentView)!.flush();
  };
  await change("B");
  await vi.waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
  await change("C");
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  subscription.unsubscribe();
}, 30000);
