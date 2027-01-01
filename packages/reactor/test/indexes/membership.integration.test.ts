import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { defineIndex } from "document-model";
import { afterEach, expect, it } from "vitest";
import type {
  DriveNodeRecord,
  IDriveNodeSource,
} from "../../src/client/drive-nodes.js";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../src/core/reactor-client-builder.js";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import { openIndexPartition } from "../../src/indexes/partition.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { invalidatePositions } from "../../src/indexes/cursors.js";
import { bindModelIndexes } from "../../src/indexes/client.js";
import { PgDatabase } from "../purge/e2e/harness.js";
import { TestP256Signer } from "../utils/p256-signer.js";
import { Assignment, build } from "./fixture.js";

let host: InProcessReactorClientModule | undefined;
let database: PgDatabase | undefined;

afterEach(async () => {
  await host?.reactorModule?.shutdown();
  await database?.destroy({ requireDisconnected: true });
  host = undefined;
  database = undefined;
});

const byDrive = defineIndex({
  name: "byDrive",
  access: { scope: "drive", require: "read", traversal: "descendants" },
  sources: { task: Assignment },
  query: ({ db }) => db.selectFrom("task").select("task.label"),
  key: ["label"],
});

async function fixture(nodes?: IDriveNodeSource) {
  const blocked = new Set<string>();
  const builder = new ReactorBuilder()
    .withDocumentModelSources([Assignment, driveDocumentModelModule])
    .withModelIndexes({ packageName: "membership", indexes: { byDrive } })
    .withIndexPolicy({
      tenant: "tenant",
      revision: "one",
      canReadFolder: (_subject, _drive, _branch, id) => !blocked.has(id),
    });
  const client = new ReactorClientBuilder()
    .withSigner((await TestP256Signer.create()).asISigner())
    .withReactorBuilder(builder);
  if (nodes) client.withDriveNodeSource(nodes);
  const owner = await client.buildModule();
  host = owner;
  const { drives } = owner.write;
  const driveId = (
    await (
      await drives.create({ global: { name: "Tests" } })
    ).readable
  ).documentId;
  const folder = await drives.addFolder(driveId, "First");
  await folder.readable;
  const add = async () =>
    (
      await drives.addFile(
        driveId,
        Assignment.utils.createDocument(),
        folder.nodeId,
      )
    ).readable;
  const first = await add();
  const read = (folderId?: string) =>
    owner.read.queryIndex!(byDrive, {
      driveId,
      folderId,
      consistency: "complete",
    });
  return { owner, blocked, driveId, folderId: folder.nodeId, first, add, read };
}

it("requires the entire allowed path and grants file access independently of folder access", async () => {
  const { owner, blocked, driveId, folderId, first, read } = await fixture();
  await expect(read(folderId)).resolves.toMatchObject({
    results: [{ documentId: first.documentId }],
  });
  const reader = bindModelIndexes(owner.read, {
    subject: {},
    binding: "denied",
    admit: () => true,
    audience: () => false,
    authorize: (id) => id !== first.documentId,
  });
  await expect(
    reader.queryIndex(byDrive, { driveId, folderId }),
  ).resolves.toMatchObject({ results: [] });
  blocked.add(folderId);
  await expect(read()).resolves.toMatchObject({ results: [] });
  await expect(read(folderId)).rejects.toMatchObject({ code: "INDEX_DENIED" });
  await expect(read(first.documentId)).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
});

it("accepts a newer write outside the requested folder only while its source remains excluded", async () => {
  const { owner, driveId, folderId, add } = await fixture();
  await add();
  const sibling = await owner.write.drives.addFolder(driveId, "Second");
  await sibling.readable;
  const outside = await (
    await owner.write.drives.addFile(
      driveId,
      Assignment.utils.createDocument(),
      sibling.nodeId,
    )
  ).readable;
  const options = { driveId, folderId, limit: 1, snapshot: true };
  const page = await owner.read.queryIndex(byDrive, options);
  const { token } = await (
    await owner.write.execute(outside.documentId, "main", [
      Assignment.actions.updateTask({ label: "edited", priority: 1 }),
    ])
  ).readable;
  const resume = () =>
    owner.read.queryIndex(byDrive, {
      ...options,
      cursor: page.nextCursor,
      consistencyToken: token,
    });
  expect((await resume()).results).toEqual((await page.next!()).results);
  await (
    await owner.write.drives.moveNode(driveId, outside.documentId, folderId)
  ).readable;
  await expect(resume()).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
}, 30000);

it("invalidates a pinned page on a move and gives a required folder refusal priority", async () => {
  const { owner, driveId, folderId, blocked, add } = await fixture();
  const second = await add();
  const page = () =>
    owner.read.queryIndex!(byDrive, {
      driveId,
      folderId,
      limit: 1,
      consistency: "complete",
      snapshot: true,
    });
  const before = await page();
  const moved = await (
    await owner.write.drives.moveNode(driveId, second.documentId, undefined)
  ).readable;
  await expect(before.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  const after = await owner.read.queryIndex!(byDrive, {
    driveId,
    folderId,
    consistency: "complete",
    consistencyToken: moved.token,
  });
  expect(after.results).toHaveLength(1);
  await add();
  const restricted = await page();
  blocked.add(folderId);
  await expect(restricted.next!()).rejects.toMatchObject({
    code: "INDEX_DENIED",
  });
});

it("does not treat an eventually consistent node feed as proof of a satisfied move or creation barrier", async () => {
  const feed: DriveNodeRecord[] = [];
  const source: IDriveNodeSource = {
    indexSource: { kind: "drive-folder", version: 1, branch: "main" },
    listAll: () => Promise.resolve(feed),
    getNode: () => Promise.resolve(undefined),
    listChildren: () => {
      throw new Error("not used");
    },
    getDescendants: () => {
      throw new Error("not used");
    },
  };
  const { owner, driveId, folderId, first, add, read } = await fixture(source);
  const file = (id: string): DriveNodeRecord => ({
    kind: "file",
    id,
    driveId,
    parentFolder: folderId,
    name: "Test",
  });
  feed.push(
    {
      kind: "folder",
      id: folderId,
      driveId,
      parentFolder: null,
      name: "First",
    },
    file(first.documentId),
  );
  await expect(read(folderId)).resolves.toMatchObject({
    results: [{ documentId: first.documentId }],
  });
  const second = await add();
  const strict = () =>
    owner.read.queryIndex!(byDrive, {
      driveId,
      consistency: "complete",
      consistencyToken: second.token,
    });
  await expect(strict()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  await expect(
    owner.read.queryIndex!(byDrive, { driveId }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  feed.push(file(second.documentId));
  const result = await strict();
  expect(result.results.map((row) => row.documentId).sort()).toEqual(
    [first.documentId, second.documentId].sort(),
  );
  const move = await (
    await owner.write.drives.moveNode(driveId, second.documentId, undefined)
  ).readable;
  const moved = () =>
    owner.read.queryIndex!(byDrive, {
      driveId,
      folderId,
      consistencyToken: move.token,
    });
  await expect(moved()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  feed[2].parentFolder = null;
  await expect(moved()).resolves.toMatchObject({
    results: [{ documentId: first.documentId }],
  });
});

it("scopes inheritance to the requested document, includes every path and follows a removal with the projection behind", async () => {
  const owner = await build();
  host = owner;
  const { write } = owner;
  const create = async () =>
    (await (await write.create(Assignment.utils.createDocument())).readable)
      .documentId;
  const parent = await create();
  const other = await create();
  const top = await create();
  const child = await create();
  await (
    await write.addRelationship(top, parent, "child")
  ).readable;
  await (
    await write.addRelationship(parent, child, "child")
  ).readable;
  await (
    await write.addRelationship(other, child, "child")
  ).readable;
  const decisions: string[][] = [];
  let expired: (() => Promise<readonly string[]>) | undefined;
  const client = bindModelIndexes(owner.read, {
    subject: {},
    binding: "inheritance",
    admit: () => true,
    audience: () => false,
    authorize: async (id, _branch, _source, ancestors) => {
      if (id !== child) return false;
      expired = ancestors;
      const ids = await ancestors();
      decisions.push([...ids].sort());
      return !ids.includes(top);
    },
  });
  const read = () =>
    client.queryIndex(Assignment.indexes.byLabel, { consistency: "complete" });
  await expect(read()).resolves.toMatchObject({ results: [] });
  expect(decisions.at(-1)).toEqual([parent, other, top].sort());
  expect(() => expired!()).toThrow(
    expect.objectContaining({ code: "INDEX_DENIED" }),
  );
  await owner
    .reactorModule!.database.deleteFrom("DocumentRelationship")
    .where("sourceId", "=", parent)
    .execute();
  await expect(read()).resolves.toMatchObject({ results: [] });
  await (
    await write.removeRelationship(parent, child, "child")
  ).readable;
  await expect(read()).resolves.toMatchObject({
    results: [{ documentId: child }],
  });
  expect(decisions.at(-1)).toEqual([other]);
  const storage = owner.reactorModule!.database;
  await storage
    .deleteFrom("Operation")
    .where("documentId", "=", other)
    .where("scope", "=", "document")
    .where("index", "=", 2)
    .execute();
  await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
});

it.each(["PGlite", "Postgres"])(
  "rechecks an inherited grant removed after the release callback read its graph on %s",
  async (backend) => {
    const builder = new ReactorBuilder();
    if (backend === "Postgres") {
      database = await PgDatabase.create(
        "index_membership_" + crypto.randomUUID().replaceAll("-", ""),
      );
      builder.withKysely(database.base);
    }
    const owner = await build(builder);
    host = owner;
    const { write } = owner;
    const parent = await (
      await write.create(Assignment.utils.createDocument())
    ).readable;
    const child = await (
      await write.create(Assignment.utils.createDocument(), parent.documentId)
    ).readable;
    let reads = 0;
    const client = bindModelIndexes(owner.read, {
      subject: {},
      binding: "grant",
      admit: () => true,
      audience: () => false,
      authorize: async (id, _branch, _dep, ancestors) => {
        if (id !== child.documentId) return false;
        const grant = (await ancestors()).includes(parent.documentId);
        if (++reads === 2)
          await (
            await write.removeRelationship(
              parent.documentId,
              child.documentId,
              "child",
            )
          ).readable;
        return grant;
      },
    });
    await expect(
      client.queryIndex(Assignment.indexes.byLabel, {
        consistency: "complete",
      }),
    ).resolves.toMatchObject({ results: [] });
    expect(reads).toBeGreaterThan(2);
  },
);

it("includes parents past the original page boundary and terminates a cycle", async () => {
  const owner = await build();
  host = owner;
  const { write } = owner;
  const create = async () =>
    (await (await write.create(Assignment.utils.createDocument())).readable)
      .documentId;
  const child = await create();
  const ids: string[] = [];
  for (let batch = 0; batch < 11; batch++) {
    const parents = await Promise.all(Array.from({ length: 10 }, create));
    await Promise.all(
      parents.map(
        async (id) =>
          (await write.addRelationship(id, child, "child")).readable,
      ),
    );
    ids.push(...parents);
  }
  await (
    await write.addRelationship(child, ids[0], "child")
  ).readable;
  let inherited: readonly string[] = [];
  const client = bindModelIndexes(owner.read, {
    subject: {},
    binding: "many",
    admit: () => true,
    audience: () => false,
    authorize: async (id, _branch, _dep, ancestors) => {
      if (id !== child) return false;
      inherited = await ancestors();
      return inherited.includes(ids.at(-1)!);
    },
  });
  await expect(
    client.queryIndex(Assignment.indexes.byLabel, { consistency: "complete" }),
  ).resolves.toMatchObject({ results: [{ documentId: child }] });
  expect([...inherited].sort()).toEqual(ids.sort());
}, 60_000);

it("does not inherit through a failed or rewound edge and refuses an unsupported document retraction", async () => {
  const owner = await build();
  host = owner;
  const { write } = owner;
  const create = async () =>
    (await (await write.create(Assignment.utils.createDocument())).readable)
      .documentId;
  const parent = await create();
  const child = await create();
  await (
    await write.addRelationship(parent, child, "child")
  ).readable;
  await (
    await write.removeRelationship(parent, child, "child")
  ).readable;
  const client = bindModelIndexes(owner.read, {
    subject: {},
    binding: "controls",
    admit: () => true,
    audience: () => false,
    authorize: async (id, _branch, _source, ancestors) =>
      id === child && (await ancestors()).includes(parent),
  });
  const read = async () =>
    (await client.queryIndex(Assignment.indexes.byLabel)).results.map(
      (row) => row.documentId,
    );
  const operation = (index: number) =>
    owner
      .reactorModule!.database.updateTable("Operation")
      .where("documentId", "=", parent)
      .where("scope", "=", "document")
      .where("index", "=", index);
  expect(await read()).toEqual([]);
  await operation(3).set({ error: "failed" }).executeTakeFirstOrThrow();
  expect(await read()).toEqual([child]);
  await operation(2).set({ deniedReason: "denied" }).executeTakeFirstOrThrow();
  expect(await read()).toEqual([]);
  await operation(2).set({ deniedReason: null }).executeTakeFirstOrThrow();
  await operation(3)
    .set({
      error: null,
      action: { type: "NOOP", id: "rewind", input: {} },
      skip: 1,
    })
    .executeTakeFirstOrThrow();
  expect(await read()).toEqual([]);
  await operation(3)
    .set({
      skip: 0,
      action: { type: "RETRACT", id: "refused", input: { target: "unknown" } },
    })
    .executeTakeFirstOrThrow();
  await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
});

it.each([true, false])(
  "retains the authorizing drive for local and partition continuations (pinned %s)",
  async (snapshot) => {
    const { owner, driveId, folderId, add } = await fixture();
    await add();
    const options = {
      driveId,
      folderId,
      limit: 1,
      consistency: "complete",
      snapshot,
    } as const;
    const page = await owner.read.queryIndex(byDrive, options);
    const reader = bindModelIndexes(owner.read, {
      binding: "drive",
      subject: {},
      admit: () => true,
      audience: () => false,
      authorize: () => true,
    });
    const partition = await openIndexPartition(reader, byDrive, options);
    const read = await partition.read([], () => true);
    expect(read.inputs).toHaveLength(2);
    expect.soft(read.retainedDocuments).toContain(driveId);
    invalidatePositions(modelIndexStore(owner.documentView)!, driveId);
    await expect(page.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
  },
);

it("retains inherited grants privately and invalidates a changed path even if a second path still grants access", async () => {
  const owner = await build();
  host = owner;
  const create = async () =>
    (
      await (
        await owner.write.create(Assignment.utils.createDocument())
      ).readable
    ).documentId;
  const root = await create(),
    alternate = await create(),
    first = await create(),
    second = await create(),
    hiddenRoot = await create(),
    denied = await create();
  const link = async (parent: string, child: string) =>
    (await owner.write.addRelationship(parent, child, "child")).readable;
  await link(root, first);
  await link(alternate, first);
  await link(alternate, second);
  await link(hiddenRoot, denied);
  const client = bindModelIndexes(owner.read, {
    binding: "inherited",
    subject: {},
    admit: () => true,
    audience: () => false,
    async authorize(id, _branch, _source, ancestors) {
      const parents = await ancestors();
      return (id === first || id === second) && parents.includes(alternate);
    },
  });
  const options = { snapshot: true, limit: 1 };
  const label = Assignment.indexes.byLabel;
  const partition = await openIndexPartition(client, label, options);
  const view = await partition.read([], () => true);
  expect(view.inputs).toHaveLength(2);
  expect
    .soft(new Set(view.retainedAuthority))
    .toEqual(new Set([root, alternate]));
  const store = modelIndexStore(owner.documentView)!;
  const page = await client.queryIndex(label, options);
  invalidatePositions(store, hiddenRoot);
  expect((await page.next!()).results).toHaveLength(1);
  const live = await client.queryIndex(label, {
    limit: 1,
    consistency: "complete",
  });
  invalidatePositions(store, root);
  await expect
    .soft(page.next!())
    .rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  await expect
    .soft(live.next!())
    .rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  const other = await client.queryIndex(label, options);
  await (
    await owner.write.removeRelationship(root, first, "child")
  ).readable;
  await expect
    .soft(other.next!())
    .rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  expect(
    await view.revalidate("snapshot", [], new AbortController().signal),
  ).toBe(false);
  expect(
    (await client.queryIndex(label, { consistency: "complete" })).results,
  ).toHaveLength(2);
}, 30000);
