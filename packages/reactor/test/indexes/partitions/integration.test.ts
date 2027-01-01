import { defineIndex } from "document-model";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import { authSubjectFromSigner } from "../../../src/decision/auth-subject.js";
import { bindModelIndexes } from "../../../src/indexes/client.js";
import { openIndexPartition } from "../../../src/indexes/partition.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import {
  handle,
  operator,
  ProviderDatabases,
  requests,
  tenant,
} from "../../index-providers/fixture.js";
import { TestP256Signer } from "../../utils/p256-signer.js";
import { Assignment } from "../fixture.js";

const labels = defineIndex({
  name: "labels",
  sources: { assignment: Assignment },
  query: ({ db }) => db.selectFrom("assignment").select("assignment.label"),
  key: ["label"],
});

async function setup(builder: ReactorBuilder) {
  const signer = (await TestP256Signer.create()).asISigner();
  const host = await new ReactorClientBuilder()
    .withSigner(signer)
    .withReactorBuilder(builder.withDocumentModelSources([Assignment]))
    .buildModule();
  const hidden = new Set<string>();
  const decisions = new Set<string>();
  const reader = bindModelIndexes(host.read, {
    subject: authSubjectFromSigner(signer),
    binding: "partition",
    admit: () => true,
    audience: () => false,
    authorize(id) {
      decisions.add(id);
      return !hidden.has(id);
    },
  });
  const store = modelIndexStore(host.documentView)!;
  async function update(id: string, label: string) {
    const write = await host.write.execute(id, "main", [
      Assignment.actions.updateTask({ label, priority: 1 }),
    ]);
    return write.readable;
  }
  async function insert(label: string) {
    const write = await host.write.create(Assignment.utils.createDocument());
    return update((await write.readable).documentId, label);
  }
  return { host, store, reader, hidden, decisions, update, insert };
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("revalidates the full owned partition across barriers and pending-to-published transitions", async ({
  onTestFinished,
}) => {
  const builder = new ReactorBuilder().withModelIndexes({
    packageName: "@test/partition",
    indexes: { labels },
  });
  const { host, store, reader, decisions, hidden, update, insert } =
    await setup(builder);
  onTestFinished(() => host.reactorModule!.shutdown());
  const first = await insert("A");
  const second = await insert("B");
  const replica = await insert("replica");
  await store.flush();
  const owned = new Set([first.documentId, second.documentId]);
  const owns = (id: string) => owned.has(id);
  const partition = await openIndexPartition(reader, labels, {
    limit: 1,
    consistency: "complete",
  });
  const signal = new AbortController().signal;
  const stable = await partition.read([], owns);
  expect(stable.inputs.map((input) => input.documentId).sort()).toEqual(
    [...owned].sort(),
  );
  expect(decisions.has(replica.documentId)).toBe(false);
  expect(await stable.revalidate("live", [first.token], signal)).toBe(true);
  const required = await partition.read([first.token], owns);
  expect(
    required.inputs.find((i) => i.documentId === first.documentId)?.required,
  ).toBe(true);
  expect(await required.revalidate("live", [], signal)).toBe(true);
  const input = await store.database
    .selectFrom("IndexInput")
    .select(["id", "documentId"])
    .where("generation", "=", partition.generation)
    .where("documentId", "in", [...owned])
    .orderBy("id")
    .executeTakeFirstOrThrow();
  await store.database
    .updateTable("IndexInput")
    .set({ outcome: "pending" })
    .where("id", "=", input.id)
    .execute();
  const overlay = await partition.read([], owns);
  expect(overlay.inputs.at(-1)?.documentId).toBe(input.documentId);
  await store.flush();
  expect((await partition.read([], owns)).inputs[0].documentId).toBe(
    input.documentId,
  );
  expect(await overlay.revalidate("live", [], signal)).toBe(true);
  await update(replica.documentId, "unowned edit");
  expect(await stable.revalidate("live", [], signal)).toBe(true);
  hidden.add(second.documentId);
  expect(await stable.revalidate("live", [], signal)).toBe(false);
  hidden.clear();
  const changed = await update(second.documentId, "changed");
  expect(await stable.revalidate("live", [changed.token], signal)).toBe(false);
  const pinned = await (
    await openIndexPartition(reader, labels, { limit: 1, snapshot: true })
  ).read([], owns);
  expect(await pinned.revalidate("snapshot", [changed.token], signal)).toBe(
    true,
  );
  owned.delete(second.documentId);
  expect(await pinned.revalidate("snapshot", [], signal)).toBe(false);
}, 30000);

it("rechecks a later hidden write proof on pages, explanations and owner snapshots", async ({
  onTestFinished,
}) => {
  const { host, reader, hidden, update, insert } = await setup(
    new ReactorBuilder().withModelIndexes({
      packageName: "@test/pinned",
      indexes: { labels },
    }),
  );
  onTestFinished(() => host.reactorModule!.shutdown());
  await insert("A");
  const second = await insert("B");
  await insert("C");
  const other = await insert("outside");
  hidden.add(other.documentId);
  const options = { snapshot: true, limit: 1 };
  const page = await reader.queryIndex(labels, options);
  const partition = await openIndexPartition(reader, labels, options);
  const pinned = await partition.read([], () => true);
  const signal = new AbortController().signal;
  const edit = await update(other.documentId, "AA");
  const resume = {
    ...options,
    cursor: page.nextCursor,
    consistencyToken: edit.token,
  };
  const next = await reader.queryIndex(labels, resume);
  expect(next.results.map((row) => row.key)).toEqual([["B"]]);
  await expect(reader.explainIndex(labels, resume)).resolves.toBeDefined();
  await expect(
    pinned.revalidate("snapshot", [edit.token], signal),
  ).resolves.toBe(true);
  const header = await (
    await host.write.setPreferredEditor(other.documentId, "summary")
  ).readable;
  expect(
    (
      await reader.queryIndex(labels, {
        ...resume,
        consistencyToken: header.token,
      })
    ).results,
  ).toEqual(next.results);
  await expect(
    pinned.revalidate("snapshot", [header.token, edit.token], signal),
  ).resolves.toBe(true);
  const visible = await update(second.documentId, "BB");
  await expect(
    reader.queryIndex(labels, { ...resume, consistencyToken: visible.token }),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  await expect(
    pinned.revalidate("snapshot", [visible.token], signal),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  expect((await page.next!()).results.map((row) => row.key)).toEqual([["B"]]);
  hidden.clear();
  await expect(next.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
}, 30000);

it("reclassifies a write to a previously unmatched row when access changes during release", async ({
  onTestFinished,
}) => {
  let hidden: string | undefined;
  let revision = 1;
  let grantOnCheck = false;
  const { host, reader, store, insert, update } = await setup(
    new ReactorBuilder().withIndexPolicy({
      tenant: "cuts",
      revision: "1",
      authorizationRevision: () => revision,
      canRead: (_subject, id) => {
        if (id !== hidden) return true;
        if (grantOnCheck) {
          hidden = undefined;
          revision++;
        }
        return false;
      },
    }),
  );
  onTestFinished(() => host.reactorModule!.shutdown());
  await insert("A");
  await insert("B");
  await insert("C");
  hidden = (await insert("Z")).documentId;
  await store.flush();
  const { byLabel } = Assignment.indexes;
  const options = { limit: 1, snapshot: true, range: { lt: "D" } };
  const first = await reader.queryIndex(byLabel, options);
  const { token } = await update(hidden, "AA");
  const resume = () =>
    reader.queryIndex(byLabel, {
      ...options,
      cursor: first.nextCursor,
      consistencyToken: token,
    });
  const second = await resume();
  expect(second.results.map((row) => row.key)).toEqual([["B"]]);
  grantOnCheck = true;
  await expect(second.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  expect(revision).toBe(2);
  await expect(resume()).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
}, 30000);

const databases = new ProviderDatabases();

it("charges only positive permissions to a reader and still rechecks denied documents", async ({
  onTestFinished,
}) => {
  const { host, store, reader, hidden, insert } = await setup(
    new ReactorBuilder().withModelIndexes({
      packageName: "@test/partition",
      indexes: { labels },
    }),
  );
  onTestFinished(() => host.reactorModule!.shutdown());
  const first = await insert("A");
  const second = await insert("B");
  await store.flush();
  const partition = await openIndexPartition(reader, labels, {
    limit: 1,
    snapshot: true,
  });
  const read = () => partition.read([], () => true);
  const original = await read();
  const denied = await insert("denied");
  hidden.add(denied.documentId);
  await store.flush();
  const pinned = await read();
  expect(pinned.inputs).toEqual(original.inputs);
  expect(pinned.retainedDocuments).toEqual([]);
  expect(pinned.retainedBytes).toBe(original.retainedBytes);
  expect(pinned.internalBytes).toBeGreaterThan(original.internalBytes!);
  const signal = new AbortController().signal;
  expect(await pinned.revalidate("snapshot", [], signal)).toBe(true);
  const filtered = await openIndexPartition(
    reader,
    Assignment.indexes.byLabel,
    { snapshot: true, eq: ["A"] },
  );
  await store.database
    .updateTable("IndexInput")
    .set({ outcome: "pending" })
    .where("generation", "=", filtered.generation)
    .execute();
  const overlay = await filtered.read([], () => true);
  expect(overlay.inputs.map((input) => input.documentId)).toEqual([
    first.documentId,
  ]);
  expect(overlay.retainedDocuments).toEqual([second.documentId]);
  await store.flush();
  hidden.delete(denied.documentId);
  expect(await pinned.revalidate("snapshot", [], signal)).toBe(false);
});
afterAll(() => databases.close());

it("sends only permitted owned inputs before paging, rechecks permission, and rejects partial provider results", async ({
  onTestFinished,
}) => {
  const provider = await databases.environment();
  onTestFinished(() => provider.host.shutdown());
  const { host, store, reader, hidden, insert } = await setup(
    new ReactorBuilder()
      .withModelIndexes({
        packageName: "@test/search",
        indexes: { searchAssignments: handle },
      })
      .withIndexPolicy({ tenant, revision: "1", providers: provider.options }),
  );
  onTestFinished(() => host.reactorModule!.shutdown());
  const first = await insert("notes");
  const second = await insert("notes notes");
  const denied = await insert("hidden notes");
  const unowned = await insert("unowned notes");
  hidden.add(denied.documentId);
  await store.flush();
  const providers = store.providers!;
  expect(await providers.dispatch()).toBe(true);
  const search = vi.spyOn(provider.adapter, "search");
  const options = {
    search: {
      text: "notes",
      mode: "terms" as const,
      externalProcessing: requests.name,
    },
    consistency: "complete" as const,
    failOnProjectionError: true,
    limit: 1,
  };
  const owns = (id: string) => id !== unowned.documentId;
  const partition = await openIndexPartition(reader, handle, options);
  const result = await partition.read([], owns);
  expect(result.inputs.map((i) => i.documentId).sort()).toEqual(
    [first.documentId, second.documentId].sort(),
  );
  expect(search.mock.calls[0][0].resources).toHaveLength(2);
  const signal = new AbortController().signal;
  expect(await result.revalidate("live", [first.token], signal)).toBe(true);
  expect(search).toHaveBeenCalledTimes(1);
  hidden.add(first.documentId);
  expect(await result.revalidate("live", [], signal)).toBe(false);
  hidden.clear();
  const evaluate = vi.spyOn(providers, "evaluate");
  const partial = Object.assign([], { partial: true as const });
  evaluate.mockResolvedValueOnce(partial);
  await expect(reader.queryIndex(handle, options)).rejects.toMatchObject({
    code: "INDEX_INCOMPLETE",
  });
  evaluate.mockResolvedValueOnce(partial);
  await expect(partition.read([], owns)).rejects.toMatchObject({
    code: "INDEX_INCOMPLETE",
  });
  await providers.withdraw(operator, requests.id);
  await expect(result.revalidate("live", [], signal)).rejects.toMatchObject({
    code: "INDEX_INVALID_QUERY",
  });
}, 30000);
