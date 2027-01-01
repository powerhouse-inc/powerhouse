import { beforeAll, expect, it, vi } from "vitest";
import * as original from "../../../index.js";
import { authSubjectFromSigner } from "../../../src/decision/auth-subject.js";
import { createMockLogger } from "../../factories.js";
import { Assignment, build } from "../fixture.js";

// pnpm can instantiate Reactor once per GraphQL peer, even in the same process.
let peer: typeof original;
let host: Awaited<ReturnType<typeof build>>;
const { byLabel } = Assignment.indexes;

beforeAll(async () => {
  host = await build();
  return async () => host.reactorModule?.shutdown();
}, 30_000);

beforeAll(async () => {
  vi.resetModules();
  peer = await import("../../../index.js");
  expect(peer.ReactorBuilder).not.toBe(original.ReactorBuilder);
}, 30_000);

function access(binding: string) {
  return {
    binding,
    subject: {},
    authorize: () => true,
    admit: () => true,
    audience: () => false,
  };
}

it("publishes the original reader across installations and rejects a proxy", () => {
  const { read } = host;
  const plans = original.getInstalledIndexes(read);
  expect(plans.length).toBeGreaterThan(0);
  expect(peer.getInstalledIndexes(read)).toEqual(plans);
  const copy = new Proxy(read, {});
  expect(peer.getInstalledIndexes(copy)).toEqual([]);
  expect(() => peer.bindModelIndexes(copy, access("copy"))).toThrow();
  const reader = peer.bindModelIndexes(read, access("session"));
  expect(original.captureIndexCatalogRevision(reader)()).toBe(true);
  expect(() => peer.captureIndexCatalogRevision({ ...reader })).toThrow();
  expect(() => original.captureIndexCatalogRevision(read)).toThrow();
});

it("keeps delivery, caller checks and pagination on the original store", async () => {
  for (let i = 0; i < 3; i++)
    await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
  const reader = original.bindModelIndexes(host.read, access("alice"));
  const query = { consistency: "complete", limit: 1, snapshot: true } as const;
  const proposal = await peer.queryIndexForDelivery(reader, byLabel, query);
  expect(proposal.page.results).toHaveLength(1);
  const cursor = proposal.page.nextCursor!;
  expect(cursor).toBeTruthy();
  proposal.finish!(true);
  const next = await original.queryIndexForCheck(reader, byLabel, {
    ...query,
    cursor,
  });
  expect(next.results).toHaveLength(1);
  expect(next.results).not.toEqual(proposal.page.results);
  await expect(
    peer.queryIndexForCheck(
      peer.bindModelIndexes(host.read, access("bob")),
      byLabel,
      { ...query, cursor },
    ),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  peer.releaseIndexCursor(reader, cursor);
  await expect(
    reader.queryIndex(byLabel, { ...query, cursor }),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
}, 30_000);

it("keeps writer proofs bound to the same principal and database across installs", async () => {
  const { token } = await (
    await host.write.create(Assignment.utils.createDocument())
  ).readable;
  const subject = authSubjectFromSigner(host.signer);
  const database = host.reactorModule!.database;
  expect(token.indexBarrier).toBeTruthy();
  expect(peer.filterIndexBarrier(token, subject)).toEqual(token);
  expect(peer.filterIndexBarrier(token, {})).not.toHaveProperty("indexBarrier");
  await expect(
    peer.resolveIndexBarrier(database, token, subject),
  ).resolves.toEqual(
    await original.resolveIndexBarrier(database, token, subject),
  );
  const combined = await peer.combineReadIndexBarriers(
    host.read,
    [token],
    subject,
  );
  expect(combined).toBeTruthy();
  await peer.revokeIndexBarrier(database, token.indexBarrier!);
  expect(original.filterIndexBarrier(token, subject)).not.toHaveProperty(
    "indexBarrier",
  );
}, 30_000);

it("resolves merged receipts and caller jobs only for their signer", async () => {
  const owner = authSubjectFromSigner(host.signer);
  const first = await host.write.create(Assignment.utils.createDocument());
  const { token } = await first.readable;
  const { token: second } = await (
    await host.write.create(Assignment.utils.createDocument())
  ).readable;
  const db = host.reactorModule!.database;
  const merged = await peer.mergeWriteConsistencyTokens([token, second]);
  expect(await original.resolveIndexBarrier(db, merged, owner)).toEqual(
    expect.arrayContaining([
      ...(await peer.resolveIndexBarrier(db, token, owner)),
      ...(await peer.resolveIndexBarrier(db, second, owner)),
    ]),
  );
  await expect(peer.resolveIndexBarrier(db, merged, {})).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  const reader = original.bindModelIndexes(host.read, {
    ...access("writer"),
    subject: owner,
  });
  const other = peer.bindModelIndexes(host.read, access("elsewhere"));
  expect(
    (await peer.readIndexCallerJob(reader, first.jobId)).consistencyToken
      .indexBarrier,
  ).toBe(token.indexBarrier);
  expect(
    (await original.readIndexCallerJob(other, first.jobId)).consistencyToken,
  ).not.toHaveProperty("indexBarrier");
}, 30_000);

it("keeps a directly constructed client on the view's owner for reads and writes", async () => {
  const direct = new peer.ReactorClient(
    createMockLogger(),
    host.reactor,
    host.signer,
    host.subscriptionManager,
    host.jobAwaiter,
    host.documentIndexer,
    host.documentView,
  );
  expect(peer.getInstalledIndexes(direct)).toEqual(
    original.getInstalledIndexes(host.read),
  );
  expect(original.getInstalledIndexes(direct.read)).toEqual(
    peer.getInstalledIndexes(host.read),
  );
  const { token } = await (
    await direct.write.create(Assignment.utils.createDocument())
  ).readable;
  const combined = await direct.write.combineWriteTokens([token]);
  expect(combined.indexBarrier).toBeTruthy();
  const query = {
    consistencyToken: combined,
    consistency: "complete",
  } as const;
  const page = await direct.read.queryIndex(byLabel, query);
  expect(page.results.length).toBeGreaterThan(0);
  expect((await direct.queryIndex(byLabel, query)).results).toEqual(
    page.results,
  );
}, 30_000);

it("uses the operator on the original view on every administrator call", async () => {
  let allowed = true;
  const admin = peer.createIndexAdmin(host.documentView, () => ({
    actor: "ops",
    kind: "operator",
    tenant: "default",
    listedAdmin: true,
    hostSession: false,
    permits: () => allowed,
  }));
  await expect(admin.status(byLabel)).resolves.toMatchObject({
    generations: expect.any(Array),
  });
  allowed = false;
  await expect(admin.status(byLabel)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
});

it("builds both halves of the client with the module that created the view", async () => {
  const mixed = await new peer.ReactorClientBuilder()
    .withSigner(host.signer)
    .withReactorBuilder(
      new original.ReactorBuilder().withDocumentModelSources([Assignment]),
    )
    .buildModule();
  try {
    const { token } = await (
      await mixed.write.create(Assignment.utils.createDocument())
    ).readable;
    expect(token.indexBarrier).toBeTruthy();
    const page = await mixed.read.queryIndex(byLabel, {
      consistencyToken: token,
      consistency: "complete",
    });
    expect(page.results).toHaveLength(1);
    expect(peer.getInstalledIndexes(mixed.read)).toEqual(
      original.getInstalledIndexes(host.read),
    );
  } finally {
    await mixed.reactorModule?.shutdown();
  }
}, 30_000);

it("shares one retirement attempt for the same local database across owners", async () => {
  const local = await build(
    new original.ReactorBuilder().withIndexPolicy({
      tenant: "test",
      revision: "1",
      local: {
        user: "alice",
        device: "laptop",
        incarnation: "install-1",
        session: "session-1",
        signal: new AbortController().signal,
        ready: () => true,
        isCurrent: () => true,
      },
    }),
  );
  const module = local.reactorModule!;
  const record = vi.fn(async () => {});
  const erase = vi.fn(async () => {});
  try {
    await peer.retireLocalIndexStore(module, { record, erase });
    await original.retireLocalIndexStore(module, { record, erase });
    expect(record).toHaveBeenCalledOnce();
    expect(erase).toHaveBeenCalledOnce();
  } finally {
    await module.shutdown();
  }
}, 30_000);
