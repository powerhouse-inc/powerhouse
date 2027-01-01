import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import { bindModelIndexes } from "../../src/indexes/client.js";
import { bindIndexFlusher } from "../../src/indexes/durability.js";
import { openIndexPartition } from "../../src/indexes/partition.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import {
  advanceProviderRetirement,
  IndexProviderHost,
  KyselyIndexProviderAdapter,
  indexProviderBinding,
} from "../../src/indexes/providers/index.js";
import { Assignment, build } from "../indexes/fixture.js";
import { signedPurgeMarker } from "../purge/helpers.js";
import { TestP256Signer } from "../utils/p256-signer.js";
import {
  channel,
  excluded,
  handle,
  indexing,
  lookup,
  operator,
  ProviderDatabases,
  requests,
  tenant,
  type Fixture,
} from "./fixture.js";

const databases = new ProviderDatabases();
let f: Fixture;
afterEach(async () => {
  await f.host.shutdown();
  vi.restoreAllMocks();
});
afterAll(() => databases.close());

describe("provider approvals and serving", () => {
  it("declines unsupported policy and transport guarantees before inspecting data", async () => {
    f = await databases.environment();
    const denied = expect.objectContaining({
      code: "INDEX_CAPABILITY_MISSING",
    });
    for (const missing of [
      { authenticated: false },
      { confidential: false },
      { requestOnly: false },
      { quarantinedRestore: false },
      { retentionMs: indexing.retentionMs + 1 },
      { restoreHorizonMs: 0 },
      { maxResources: 0 },
      { maxBytes: 0 },
    ]) {
      const adapter = Object.create(f.adapter, {
        capabilities: { value: { ...f.adapter.capabilities, ...missing } },
      }) as KyselyIndexProviderAdapter;
      expect(
        () =>
          new IndexProviderHost(f.db, tenant, {
            ...f.options,
            destinations: [{ ...f.options.destinations[0], adapter }],
          }),
      ).toThrow(denied);
    }
    for (const grant of [
      { ...indexing, fields: ["notes", "label"] },
      { ...indexing, sources: [] },
      { ...requests, inputFields: ["text", "unapproved"] },
    ]) {
      expect(() =>
        indexProviderBinding({ ...f.options, approvals: [grant] }, handle),
      ).toThrow(denied);
    }
    const apply = vi.spyOn(f.adapter, "apply");
    f.deniedActions.add("approveIndexing");
    await expect(f.provision()).rejects.toMatchObject({ code: "INDEX_DENIED" });
    expect(apply).not.toHaveBeenCalled();
  });

  it("requires a new opt-in when the destination changes and retires the old resource independently", async () => {
    f = await databases.fixture();
    await f.write("id", "typed notes");
    expect(await f.host.dispatch()).toBe(true);
    const [original] = await f.outbox();
    await databases.replica.schema.createSchema("replacement").execute();
    const endpoint = "new-service";
    const destination = "replacement";
    const adapter = new KyselyIndexProviderAdapter(
      databases.replica.withSchema("replacement"),
      handle,
      { ...channel, endpoint },
    );
    await adapter.provision();
    const updated = { endpoint, destination, policyRevision: "p2" };
    const nextIndex = { ...indexing, ...updated, id: "index-2" };
    const nextRequest = {
      ...requests,
      ...updated,
      id: "request-2",
      indexing: nextIndex.id,
    };
    const destinations = [
      ...f.options.destinations,
      { id: destination, displayName: "New search", adapter },
    ];
    const search = vi.spyOn(adapter, "search");
    await expect(
      f.restart({
        ...f.options,
        destinations,
        approvals: [nextIndex, nextRequest],
      }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    const name = "task-query-v2";
    await f.restart({
      ...f.options,
      destinations,
      approvals: [nextIndex, { ...nextRequest, name }],
    });
    expect(await f.host.choices(f.plan)).toEqual([name]);
    await expect(f.read(lookup("typed", requests.name))).rejects.toMatchObject({
      code: "INDEX_INVALID_QUERY",
    });
    expect(search).not.toHaveBeenCalled();
    expect(await f.read(lookup("typed", name))).toMatchObject([
      { documentId: "id" },
    ]);
    expect(search).toHaveBeenCalledOnce();
    expect((await f.outbox())[0].resource).not.toEqual(original.resource);
    expect(await f.remoteRows()).toMatchObject([
      { resource: original.resource, payload: null },
    ]);
  });

  it("publishes typed caller-bound queries, current permissions, disclosures and continuation choices through Reactor", async ({
    onTestFinished,
  }) => {
    f = await databases.environment();
    const module = await build(
      new ReactorBuilder()
        .withModelIndexes({
          packageName: "@test/search",
          indexes: { searchAssignments: handle },
        })
        .withIndexPolicy({ tenant, revision: "1", providers: f.options }),
    );
    onTestFinished(() => module.reactorModule!.shutdown());
    const store = modelIndexStore(module.documentView)!;
    const search = vi.spyOn(f.adapter, "search");
    const ids = [];
    for (const label of ["notes notes", "notes", "hidden notes notes notes"]) {
      const { documentId } = await (
        await module.write.create(Assignment.utils.createDocument())
      ).readable;
      await (
        await module.write.execute(documentId, "main", [
          Assignment.actions.updateTask({ label, priority: 1 }),
        ])
      ).readable;
      ids.push(documentId);
    }
    await store.flush();
    expect(await store.providers!.dispatch()).toBe(true);
    const hidden = new Set([ids[2]]);
    const reader = bindModelIndexes(module.read, {
      subject: {},
      binding: "reader",
      admit: () => true,
      audience: () => false,
      authorize: (id) => !hidden.has(id),
    });
    const catalog = await reader.inspectIndexes();
    expect(catalog.entries.find((e) => e.id[1] === handle.name)).toMatchObject({
      externalProcessing: [requests.name],
      disclosures: [{ name: requests.name, destination: "Regional search" }],
    });
    const local = await reader.queryIndex(handle, {
      search: { text: "notes", mode: "terms" },
    });
    expect(local.results.map((row) => row.documentId)).toEqual(ids.slice(0, 2));
    expect(search).not.toHaveBeenCalled();
    const external = {
      text: "notes",
      mode: "terms" as const,
      externalProcessing: requests.name,
    };
    const first = await reader.queryIndex(handle, {
      search: external,
      limit: 1,
      snapshot: true,
    });
    expect(first.results[0]).toEqual(local.results[0]);
    expect(search.mock.calls[0][0].resources).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    await expect(
      reader.queryIndex(handle, {
        search: { text: "notes", mode: "terms" },
        limit: 1,
        snapshot: true,
        cursor: first.nextCursor,
      }),
    ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
    hidden.add(ids[1]);
    await expect(first.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    await store.providers!.withdraw(operator, requests.id);
    await expect(
      reader.queryIndex(handle, { search: external }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    expect(
      (
        await reader.queryIndex(handle, {
          search: { text: "notes", mode: "terms" },
        })
      ).results,
    ).toHaveLength(1);
  });
  it.for(["admission", "document", "transfer"] as const)(
    "withholds request inputs after %s changes while inspecting the replica",
    async (change, { onTestFinished }) => {
      f = await databases.environment();
      const module = await build(
        new ReactorBuilder()
          .withModelIndexes({
            packageName: "@test/search",
            indexes: { searchAssignments: handle },
          })
          .withIndexPolicy({ tenant, revision: "1", providers: f.options }),
      );
      onTestFinished(() => module.reactorModule!.shutdown());
      const store = modelIndexStore(module.documentView)!;
      const { documentId } = await (
        await module.write.create(Assignment.utils.createDocument())
      ).readable;
      await (
        await module.write.execute(documentId, "main", [
          Assignment.actions.updateTask({ label: "notes", priority: 1 }),
        ])
      ).readable;
      await store.flush();
      await store.providers!.dispatch();
      let approved = true;
      const reader = bindModelIndexes(module.read, {
        subject: {},
        binding: "reader",
        admit: () => change !== "admission" || approved,
        audience: () => false,
        authorize: () => change !== "document" || approved,
      });
      const query = {
        search: {
          text: "notes",
          mode: "terms" as const,
          externalProcessing: requests.name,
        },
      };
      const search = vi.spyOn(f.adapter, "search");
      const inspect = f.adapter.inspect.bind(f.adapter);
      vi.spyOn(f.adapter, "inspect").mockImplementationOnce(
        async (resources, signal) => {
          const result = await inspect(resources, signal);
          approved = false;
          return result;
        },
      );
      if (change === "transfer") {
        const owner = await openIndexPartition(reader, handle, query);
        await owner.read(
          [],
          () => true,
          "read",
          undefined,
          () => approved,
        );
      } else if (change === "admission") {
        await expect(reader.queryIndex(handle, query)).rejects.toMatchObject({
          code: "INDEX_DENIED",
        });
      } else {
        expect((await reader.queryIndex(handle, query)).results).toEqual([]);
      }
      expect(approved).toBe(false);
      expect(search).not.toHaveBeenCalled();
      approved = true;
      await reader.queryIndex(handle, query);
      expect(search).toHaveBeenCalledOnce();
    },
  );

  it("keeps search inputs in the host unless a separately approved versioned choice is used", async () => {
    f = await databases.fixture((options) => ({
      ...options,
      approvals: [indexing],
    }));
    const search = vi.spyOn(f.adapter, "search");
    expect(await f.host.choices(f.plan)).toEqual([]);
    await expect(f.read(lookup("notes", requests.name))).rejects.toMatchObject({
      code: "INDEX_INVALID_QUERY",
    });
    await f.write("private-id", "release notes");
    expect(await f.host.dispatch()).toBe(true);
    expect(await f.read(lookup("notes"))).toMatchObject([
      { documentId: "private-id", score: 1 },
    ]);
    expect(search).not.toHaveBeenCalled();
    await f.restart({ ...f.options, approvals: [indexing, requests] });
    const disclosures = await f.host.disclosures(f.plan);
    expect(disclosures).toEqual([
      {
        name: "task-query-v1",
        destination: "Regional search",
        purpose: "Search task titles",
        inputFields: ["text", "mode"],
      },
    ]);
    expect(JSON.stringify(disclosures)).not.toMatch(
      /private-|tenant-operator|task\.label|policyRevision/,
    );
    await expect(
      f.read(lookup("notes", "not-advertised-v1")),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    expect(search).not.toHaveBeenCalled();
    const result = await f.read(lookup("notes", requests.name));
    expect(result).toMatchObject([{ documentId: "private-id", score: 1 }]);
    expect(search).toHaveBeenCalledOnce();
    expect(search.mock.calls[0][0].inputs).toEqual({
      mode: "terms",
      text: "notes",
    });
    expect(JSON.stringify(search.mock.calls[0][0])).not.toMatch(
      /private-|tenant|approved|branch|externalProcessing/,
    );
  });

  it("commits whole-set delivery with the projection, accepts only identical retries and orders dependency-only edits", async () => {
    f = await databases.fixture();
    const apply = vi.spyOn(f.adapter, "apply");
    await expect(
      f.db.transaction().execute(async (trx) => {
        await f.project(trx, "d1", "rollback");
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await f.outbox()).toEqual([]);
    expect(await f.remoteRows()).toEqual([]);
    const input = await f.write("d1", "Release");
    const [pending] = await f.outbox();
    expect(pending).toMatchObject({
      status: "pending",
      revision: 1,
      partition: "main",
    });
    expect(JSON.stringify(pending)).not.toContain("Release");
    await f.write("d1", "Release", input.revision);
    await expect(
      f.write("d1", "conflict", input.revision),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(await f.host.dispatch()).toBe(true);
    const first = apply.mock.calls[0][0];
    expect(first).toEqual({
      action: "replace",
      resource: pending.resource,
      revision: 1,
      incarnation: pending.providerIncarnation,
      values: [["Release"]],
    });
    expect((await f.remoteRows())[0].payload).toBe('[["Release"]]');
    expect((await f.outbox())[0]).toMatchObject({
      status: "applied",
      revision: 1,
      receipt: expect.any(String),
    });
    await f.write("d1", "Release");
    await f.host.dispatch();
    expect(apply.mock.calls[1][0]).toEqual({ ...first, revision: 2 });
    await f.write("d1", null);
    expect(await f.host.dispatch()).toBe(true);
    expect(await f.outbox()).toEqual([]);
    expect(await f.remoteRows()).toEqual([
      { resource: first.resource, revision: 3, payload: null, expiresAt: null },
    ]);
    await expect(
      f.adapter.apply(first, new AbortController().signal),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect((await f.remoteRows())[0].payload).toBeNull();
  });

  it("keeps an unchanged replica serving if delivery refreshes during caller confirmation", async () => {
    f = await databases.fixture();
    await f.write("eligible-document", "notes");
    expect(await f.host.dispatch()).toBe(true);
    const search = vi.spyOn(f.adapter, "search");
    const confirm = vi.fn(() => f.host.dispatch());
    f.requestGuard = { confirm, current: () => true };
    const approved = await f.read(lookup("notes", requests.name));
    expect(approved).toHaveLength(1);
    expect(confirm).toHaveBeenCalled();
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("does not let a stale request evict a newly activated replica", async () => {
    f = await databases.fixture();
    await f.write("eligible-document", "notes");
    expect(await f.host.dispatch()).toBe(true);
    const search = vi.spyOn(f.adapter, "search");
    f.requestGuard = {
      confirm: async () => {
        await f.adapter.quarantine();
        return f.host.reconcile();
      },
      current: () => true,
    };
    const query = lookup("notes", requests.name);
    const local = await f.read(query);
    expect(local).toHaveLength(1);
    expect(search).not.toHaveBeenCalled();
    f.requestGuard = undefined;
    expect(await f.read(query)).toEqual(local);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("combines only visible approved candidates with exact local results for all excluded memberships", async () => {
    f = await databases.fixture();
    f.scope.set("excluded-document", excluded);
    await f.write("eligible-document", "notes");
    await f.write("excluded-document", "notes notes");
    await f.write("hidden-document", "notes notes notes");
    const search = vi.spyOn(f.adapter, "search");
    expect(await f.host.dispatch()).toBe(true);
    const live = await f.outbox();
    expect(live.map((row) => row.documentId)).toEqual([
      "eligible-document",
      "hidden-document",
    ]);
    const ids = ["eligible-document", "excluded-document"];
    const expected = await f.read(lookup("notes"), ids);
    expect(expected.map((row) => row.score)).toEqual([2, 1]);
    expect(await f.read(lookup("notes", requests.name), ids)).toEqual(expected);
    expect(search.mock.calls[0][0].resources).toEqual([
      {
        resource: live[0].resource,
        revision: 1,
        checksum: live[0].checksum,
      },
    ]);
    expect(JSON.stringify(search.mock.calls[0][0])).not.toContain(
      live[1].resource,
    );
    expect(await f.read(lookup("absent", requests.name), ids)).toEqual([]);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("persists provider approvals, withdrawals and denied attempts before returning", async () => {
    f = await databases.environment();
    const audits = () =>
      f.db
        .selectFrom("IndexAudit")
        .select(["action", "outcome"])
        .orderBy("action")
        .execute();
    let durable: Awaited<ReturnType<typeof audits>> = [];
    let interrupted = false;
    bindIndexFlusher(f.db, {
      async flush() {
        if (interrupted) throw new Error("sync interrupted");
        durable = await audits();
      },
    });
    await f.provision();
    expect(durable).toEqual([
      { action: "provider.approveIndexing", outcome: "allowed" },
      { action: "provider.approveRequests", outcome: "allowed" },
    ]);
    await f.host.withdraw(operator, requests.id);
    expect(durable).toContainEqual({
      action: "provider.withdraw",
      outcome: "allowed",
    });
    f.deniedActions.add("retry");
    await expect(f.host.retry(operator, indexing.id)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(durable).toContainEqual({
      action: "provider.retry",
      outcome: "denied",
    });
    interrupted = true;
    await expect(f.host.withdraw(operator, indexing.id)).rejects.toThrow(
      "sync interrupted",
    );
    interrupted = false;
    expect(await f.host.status(operator, indexing.id)).toMatchObject({
      active: true,
    });
  });

  it("gates every administrative action by tenant, actor and session, and keeps values out of audits", async () => {
    f = await databases.fixture();
    await f.write("private-document", "classified input");
    const indirect = { ...operator, session: "host" as const };
    await expect(f.host.status(indirect, indexing.id)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    await expect(
      f.host.withdraw({ ...operator, reference: "reader" }, indexing.id),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    f.deniedActions.add("retry");
    await expect(f.host.retry(operator, indexing.id)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(await f.host.status(operator, indexing.id)).toMatchObject({
      active: true,
      pending: 1,
      applied: 0,
    });
    const audits = await f.db.selectFrom("IndexAudit").selectAll().execute();
    expect(audits.filter((row) => row.outcome === "denied")).toHaveLength(3);
    expect(
      audits.every(
        (row) =>
          row.tenant === tenant &&
          row.revision === "p1" &&
          row.expiresAt > row.occurredAt,
      ),
    ).toBe(true);
    expect(JSON.stringify(audits)).not.toMatch(
      /private-document|classified input|endpoint|requestId/,
    );
    expect(() =>
      indexProviderBinding(f.options, { ...handle, scope: "local" }),
    ).toThrow(expect.objectContaining({ code: "INDEX_CAPABILITY_MISSING" }));
    expect(() => new IndexProviderHost(f.db, "another", f.options)).toThrow(
      expect.objectContaining({ code: "INDEX_CAPABILITY_MISSING" }),
    );
  });

  it("cancels provider queries without serving a partial answer or leaking the abort reason", async () => {
    f = await databases.fixture();
    await f.write("id", "notes");
    await f.host.dispatch();
    const entered = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    const search = vi
      .spyOn(f.adapter, "search")
      .mockImplementationOnce(async (_, signal) => {
        signal.addEventListener("abort", () => stopped.resolve(), {
          once: true,
        });
        entered.resolve();
        await stopped.promise;
        throw new Error("private error");
      });
    const controller = new AbortController();
    const query = lookup("notes", requests.name);
    const result = f.read(query, undefined, controller.signal);
    await entered.promise;
    controller.abort("private abort reason");
    await expect(result).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    await stopped.promise;
    await expect(
      f.read(query, undefined, controller.signal),
    ).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    expect(search).toHaveBeenCalledOnce();
  });

  it("rechecks a caller's opt-in after the response and preserves separately approved index copies", async () => {
    f = await databases.fixture();
    await f.write("d", "release notes");
    await f.host.dispatch();
    const original = f.adapter.search.bind(f.adapter);
    const search = vi
      .spyOn(f.adapter, "search")
      .mockImplementationOnce(async (query, signal) => {
        const reply = await original(query, signal);
        await f.host.withdraw(operator, requests.id);
        return reply;
      });
    await expect(f.read(lookup("notes", requests.name))).rejects.toMatchObject({
      code: "INDEX_INVALID_QUERY",
    });
    expect(await f.host.choices(f.plan)).toEqual([]);
    expect(await f.host.status(operator, requests.id)).toMatchObject({
      active: false,
      withdrawalComplete: true,
    });
    expect(await f.host.status(operator, indexing.id)).toMatchObject({
      active: true,
      applied: 1,
    });
    expect(await f.read(lookup("notes"))).toMatchObject([{ documentId: "d" }]);
    expect(search).toHaveBeenCalledOnce();
    expect((await f.remoteRows())[0].payload).toBe('[["release notes"]]');
  });

  it("fences a pending provider response and local fallback when a purge starts during search", async () => {
    f = await databases.fixture();
    await f.write("affected", "notes");
    await f.write("unrelated", "other notes");
    await f.host.dispatch();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const original = f.adapter.search.bind(f.adapter);
    vi.spyOn(f.adapter, "search").mockImplementationOnce(
      async (query, signal) => {
        const reply = await original(query, signal);
        entered.resolve();
        await release.promise;
        return reply;
      },
    );
    const pending = f.read(lookup("notes", requests.name));
    await entered.promise;
    await f.host.preparePurge("affected", "started");
    release.resolve();
    await expect(pending).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(
      await f.read(lookup("notes", requests.name), ["unrelated"]),
    ).toMatchObject([{ documentId: "unrelated" }]);
    await expect(f.read(lookup("notes"), ["affected"])).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });
});

describe("delivery and withdrawal", () => {
  it("reports withdrawal only after proving remote deletion, even when the host queue was rolled back", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    await f.host.dispatch();
    const [backup] = await f.remoteRows();
    const state = () => f.host.status(operator, indexing.id);
    expect(await state()).toMatchObject({
      active: true,
      withdrawalComplete: false,
    });
    const offline = vi
      .spyOn(f.adapter, "inspect")
      .mockRejectedValue(new Error("offline"));
    await f.host.withdraw(operator, indexing.id);
    expect(await f.host.dispatch()).toBe(false);
    await f.db.deleteFrom("IndexProviderOutbox").execute();
    expect(await state()).toMatchObject({
      active: false,
      deleting: 0,
      withdrawalComplete: false,
    });
    offline.mockRestore();
    expect(await f.host.reconcile()).toBe(true);
    expect(await state()).toMatchObject({
      active: false,
      withdrawalComplete: true,
    });
    await f.remote.deleteFrom("ProviderObject").execute();
    await f.remote.insertInto("ProviderObject").values(backup).execute();
    await f.adapter.quarantine();
    expect(await state()).toMatchObject({ withdrawalComplete: false });
    expect(await f.host.reconcile()).toBe(true);
    expect(await state()).toMatchObject({ withdrawalComplete: true });
    expect(await f.remoteRows()).toMatchObject([{ payload: null }]);
  });

  it("revokes local serving receipts and queues withdrawals before contacting an offline provider", async () => {
    f = await databases.fixture();
    await f.write("d", "new notes");
    expect(await f.host.dispatch()).toBe(true);
    const inspect = vi
      .spyOn(f.adapter, "inspect")
      .mockRejectedValue(new Error("offline"));
    f.scope.set("d", excluded);
    expect(await f.host.dispatch()).toBe(false);
    expect(await f.outbox()).toMatchObject([
      { status: "deleting", receipt: null, checksum: null, revision: 2 },
    ]);
    expect(await f.host.status(operator, indexing.id)).toMatchObject({
      deleting: 1,
      applied: 0,
    });
    inspect.mockRestore();
    expect(await f.host.reconcile()).toBe(true);
    expect(await f.outbox()).toEqual([]);
    expect(await f.remoteRows()).toMatchObject([{ payload: null }]);
  });

  it("keeps an operator retry within the authorized approval even at a shared destination", async () => {
    const separate = { ...indexing, id: "separate", purpose: "Other ranking" };
    f = await databases.fixture((options) => ({
      ...options,
      approvals: [indexing, separate, requests],
    }));
    await f.write("a", "notes");
    const apply = vi.spyOn(f.adapter, "apply");
    expect(await f.host.retry(operator, indexing.id)).toBe(true);
    expect(apply).toHaveBeenCalledOnce();
    expect(await f.host.status(operator, separate.id)).toMatchObject({
      pending: 1,
      applied: 0,
    });
    expect(await f.host.status(operator, indexing.id)).toMatchObject({
      pending: 0,
      applied: 1,
    });
    expect(await f.host.dispatch()).toBe(true);
    expect(await f.host.status(operator, separate.id)).toMatchObject({
      pending: 0,
      applied: 1,
    });
  });

  it("checks the currently installed host policy before replay and when sending a registered projection", async () => {
    f = await databases.fixture();
    await f.write("stale", "old policy");
    await f.host.shutdown();
    let enabled = false;
    const apply = vi.spyOn(f.adapter, "apply");
    f.host = new IndexProviderHost(
      f.db,
      tenant,
      f.options,
      (identity, binding) =>
        enabled && identity === f.plan.identity && binding === f.plan.binding,
    );
    await f.host.start();
    expect(
      apply.mock.calls.some(([mutation]) => mutation.action === "replace"),
    ).toBe(false);
    expect(await f.outbox()).toEqual([]);
    enabled = true;
    expect(await f.host.reconcile()).toBe(true);
    expect((await f.remoteRows()).filter((row) => row.payload)).toHaveLength(1);
    enabled = false;
    expect(await f.host.reconcile()).toBe(true);
    expect((await f.remoteRows()).filter((row) => row.payload)).toEqual([]);
  });

  it("retries an applied replacement with a lost acknowledgement after restart without duplicating a resource", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    const original = f.adapter.apply.bind(f.adapter);
    const apply = vi
      .spyOn(f.adapter, "apply")
      .mockImplementationOnce(async (mutation, signal) => {
        await original(mutation, signal);
        throw new Error("private channel failure");
      });
    expect(await f.host.dispatch()).toBe(false);
    expect(await f.outbox()).toMatchObject([
      { revision: 1, status: "pending", receipt: null },
    ]);
    expect(await f.remoteRows()).toHaveLength(1);
    const search = vi.spyOn(f.adapter, "search");
    expect(await f.read(lookup("notes", requests.name))).toMatchObject([
      { documentId: "d" },
    ]);
    expect(search).not.toHaveBeenCalled();
    await f.restart();
    expect(await f.outbox()).toMatchObject([
      { revision: 1, status: "applied" },
    ]);
    expect(apply.mock.calls[0][0]).toEqual(apply.mock.calls[1][0]);
    expect(await f.remoteRows()).toHaveLength(1);
    expect(await f.read(lookup("notes", requests.name))).toMatchObject([
      { documentId: "d" },
    ]);
    expect(search).toHaveBeenCalledOnce();
    expect(
      JSON.stringify(await f.db.selectFrom("IndexAudit").selectAll().execute()),
    ).not.toContain("private channel");
  });

  it("does not accept a durable ingestion acknowledgement without serving evidence, including below a later receipt", async () => {
    f = await databases.fixture();
    await f.write("first", "alpha");
    await f.write("second", "beta");
    const [first, second] = await f.outbox();
    const original = f.adapter.apply.bind(f.adapter);
    const apply = vi
      .spyOn(f.adapter, "apply")
      .mockImplementation(async (mutation, signal) => {
        const result = await original(mutation, signal);
        if (mutation.resource === first.resource)
          await f.remote
            .deleteFrom("ProviderObject")
            .where("resource", "=", first.resource)
            .execute();
        return result;
      });
    expect(await f.host.dispatch()).toBe(false);
    expect(await f.outbox()).toMatchObject([
      { status: "pending", receipt: null },
      { status: "applied", resource: second.resource },
    ]);
    expect(await f.read(lookup("alpha", requests.name))).toMatchObject([
      { documentId: "first" },
    ]);
    apply.mockRestore();
    expect(await f.host.reconcile()).toBe(true);
    expect((await f.outbox()).every((row) => row.status === "applied")).toBe(
      true,
    );
    const search = vi.spyOn(f.adapter, "search");
    await f.remote
      .deleteFrom("ProviderObject")
      .where("resource", "=", first.resource)
      .execute();
    expect(await f.read(lookup("alpha", requests.name))).toMatchObject([
      { documentId: "first" },
    ]);
    expect(search).not.toHaveBeenCalled();
    expect(await f.host.reconcile()).toBe(true);
    expect(await f.remoteRows()).toHaveLength(2);
  });

  it("rechecks every membership during dispatch and rejects a replacement arriving after deletion", async () => {
    f = await databases.fixture();
    await f.write("moved", "notes");
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const original = f.adapter.apply.bind(f.adapter);
    const apply = vi
      .spyOn(f.adapter, "apply")
      .mockImplementationOnce(async (command, signal) => {
        entered.resolve();
        await release.promise;
        return original(command, signal);
      });
    const invalidated = vi.fn();
    f.host.onInvalidate(invalidated);
    const dispatch = f.host.dispatch();
    await entered.promise;
    f.scope.set("moved", excluded);
    release.resolve();
    await dispatch;
    expect(invalidated).toHaveBeenCalledWith("moved");
    expect(await f.outbox()).toEqual([]);
    const old = apply.mock.calls[0][0];
    expect(apply.mock.calls[1][0]).toEqual({
      action: "delete",
      resource: old.resource,
      revision: 2,
      incarnation: old.incarnation,
    });
    await expect(
      original(old, new AbortController().signal),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(await f.remoteRows()).toMatchObject([{ payload: null }]);
    expect(await f.read(lookup("notes", requests.name))).toMatchObject([
      { documentId: "moved" },
    ]);
    f.scope.delete("moved");
    await f.host.reconcile();
    expect((await f.outbox())[0].resource).not.toBe(old.resource);
  });

  it("fences an in-flight transfer at withdrawal, persists revocation, and refuses reuse of its request choice", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const original = f.adapter.apply.bind(f.adapter);
    vi.spyOn(f.adapter, "apply").mockImplementationOnce(
      async (command, signal) => {
        entered.resolve();
        await release.promise;
        return original(command, signal);
      },
    );
    const dispatch = f.host.dispatch();
    await entered.promise;
    await f.host.withdraw(operator, indexing.id);
    expect(await f.host.choices(f.plan)).toEqual([]);
    expect(await f.outbox()).toMatchObject([
      { status: "deleting", checksum: null, receipt: null },
    ]);
    release.resolve();
    await dispatch;
    expect(await f.remoteRows()).toMatchObject([{ payload: null }]);
    await f.restart();
    expect(await f.host.choices(f.plan)).toEqual([]);
    await f.write("d", "notes again");
    expect(await f.outbox()).toEqual([]);
    const replacement = {
      ...requests,
      id: "request-2",
      purpose: "Unrelated new purpose",
      policyRevision: "p2",
    };
    await expect(
      f.restart({ ...f.options, approvals: [indexing, replacement] }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
  });

  it("persists cleanup when a generation retires and replays deletion before retained work", async () => {
    f = await databases.fixture();
    await f.write("d", "tasks");
    await f.host.dispatch();
    await f.db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", f.generation)
      .execute();
    expect(await f.outbox()).toMatchObject([{ status: "applied" }]);
    expect(await advanceProviderRetirement(f.db, f.generation)).toBe(false);
    expect(await f.outbox()).toMatchObject([
      { status: "deleting", revision: 2, checksum: null },
    ]);
    await f.restart();
    expect(await f.outbox()).toEqual([]);
    expect(await f.remoteRows()).toMatchObject([{ payload: null }]);
  });

  it("aborts an in-flight delivery, leaves durable retry work, and rechecks authority on retry", async () => {
    f = await databases.fixture();
    await f.write("d", "pending");
    const entered = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    const apply = vi
      .spyOn(f.adapter, "apply")
      .mockImplementationOnce(async (_, signal) => {
        entered.resolve();
        signal.addEventListener("abort", () => stopped.resolve(), {
          once: true,
        });
        await stopped.promise;
        throw new Error("aborted");
      });
    const controller = new AbortController();
    const dispatch = f.host.dispatch(controller.signal);
    await entered.promise;
    const joined = new AbortController();
    const waiting = f.host.dispatch(joined.signal);
    joined.abort("caller-specific abort");
    await expect(waiting).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    controller.abort("host-specific reason");
    await expect(dispatch).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    await stopped.promise;
    expect(await f.outbox()).toMatchObject([{ status: "pending" }]);
    f.scope.set("d", excluded);
    expect(await f.host.dispatch()).toBe(true);
    expect(apply.mock.calls.map(([command]) => command.action)).toEqual([
      "replace",
      "delete",
    ]);
    expect(await f.remoteRows()).toMatchObject([{ payload: null }]);
  });
});

describe("provider recovery and erasure", () => {
  it("admits a peer erasure before reserving it and leaves the database usable while the journal acknowledges", async ({
    onTestFinished,
  }) => {
    f = await databases.environment();
    const module = await build(
      new ReactorBuilder()
        .withModelIndexes({
          packageName: "@test/search",
          indexes: { searchAssignments: handle },
        })
        .withIndexPolicy({ tenant, revision: "1", providers: f.options }),
    );
    const host = module.reactorModule!;
    onTestFinished(() => host.shutdown());
    const { documentId } = await (
      await module.write.create(Assignment.utils.createDocument())
    ).readable;
    const marker = await signedPurgeMarker(
      (await TestP256Signer.create()).asISigner(),
      documentId,
      {
        documentType: Assignment.documentModel.global.id,
        requestId: "received",
      },
    );
    const probe = () =>
      host.database
        .selectFrom("document_purges")
        .select("requestId")
        .where("documentId", "=", documentId)
        .executeTakeFirst();
    const intent = () =>
      host.database
        .selectFrom("IndexErasureIntent")
        .select("preparedAt")
        .where("documentId", "=", documentId)
        .executeTakeFirst();
    let resume = () => {};
    const wait = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const record = f.options.inventory.preparePurge.bind(f.options.inventory);
    const prepare = vi
      .spyOn(f.options.inventory, "preparePurge")
      .mockImplementation(async (...args) => {
        await wait;
        await record(...args);
      });
    const loading = host.reactor.load(documentId, "main", [marker], undefined, {
      sourceRemote: "peer",
    });
    try {
      await vi.waitFor(() => expect(prepare).toHaveBeenCalled(), {
        timeout: 5000,
      });
      expect(await probe()).toBeUndefined();
      expect(await intent()).toEqual({ preparedAt: null });
      await expect(
        module.read.queryIndex(Assignment.indexes.byLabel, {
          consistency: "complete",
          timeoutMs: 2500,
        }),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    } finally {
      resume();
      await loading;
    }
    await vi.waitFor(
      async () => expect(await probe()).toEqual({ requestId: "received" }),
      { timeout: 5000 },
    );
    expect(await intent()).toBeUndefined();
    expect(
      (await module.read.queryIndex(Assignment.indexes.byLabel)).results,
    ).toEqual([]);
  }, 20000);

  it("holds Reactor purge completion for every document until the provider fences all remote copies", async ({
    onTestFinished,
  }) => {
    f = await databases.environment();
    const module = await build(
      new ReactorBuilder()
        .withModelIndexes({
          packageName: "@test/search",
          indexes: { searchAssignments: handle },
        })
        .withIndexPolicy({ tenant, revision: "1", providers: f.options }),
    );
    onTestFinished(() => module.reactorModule!.shutdown());
    const store = modelIndexStore(module.documentView)!;
    const service = module.reactorModule!.documentPurgeService;
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const { documentId } = await (
        await module.write.create(Assignment.utils.createDocument())
      ).readable;
      ids.push(documentId);
    }
    await store.flush();
    expect(await store.providers!.dispatch()).toBe(true);
    expect((await f.remoteRows()).filter((row) => row.payload)).toHaveLength(2);
    const original = f.adapter.apply.bind(f.adapter);
    let offline = true;
    vi.spyOn(f.adapter, "apply").mockImplementation(
      async (mutation, signal) => {
        if (mutation.action === "delete" && offline)
          throw new Error("destination offline");
        return original(mutation, signal);
      },
    );
    for (const id of ids)
      await (
        await module.write.deleteDocument(id)
      ).readable;
    const outstanding: string[] = [];
    const record = f.options.inventory.preparePurge.bind(f.options.inventory);
    vi.spyOn(f.options.inventory, "preparePurge").mockImplementation(
      async (origin, id, requestId) => {
        const tombstone = await store.database
          .selectFrom("document_purges")
          .select("requestId")
          .where("documentId", "=", id)
          .executeTakeFirst();
        if (!tombstone) outstanding.push(id);
        return record(origin, id, requestId);
      },
    );
    await service.enqueuePurge(ids, "shared-request");
    await vi.waitFor(
      async () => {
        const markers = await store.database
          .selectFrom("document_purges")
          .select("documentId")
          .where("requestId", "=", "shared-request")
          .execute();
        expect(markers).toHaveLength(2);
      },
      { timeout: 10000 },
    );
    for (const id of ids) expect(await service.erasureComplete(id)).toBe(false);
    expect(new Set(outstanding)).toEqual(new Set(ids));
    expect((await f.remoteRows()).filter((row) => row.payload)).toHaveLength(2);
    offline = false;
    expect(await store.providers!.reconcile()).toBe(true);
    for (const id of ids) expect(await service.erasureComplete(id)).toBe(true);
    const checkpoint = await f.ledger
      .selectFrom("ProviderRecoveryRoot")
      .select("position")
      .executeTakeFirstOrThrow();
    for (const id of ids) expect(await service.erasureComplete(id)).toBe(true);
    expect(
      await f.ledger
        .selectFrom("ProviderRecoveryRoot")
        .select("position")
        .executeTakeFirstOrThrow(),
    ).toEqual(checkpoint);
    expect((await f.remoteRows()).map((row) => row.payload)).toEqual([
      null,
      null,
    ]);
    expect(
      await store.database.selectFrom("IndexErasure").selectAll().execute(),
    ).toEqual([]);
  });

  it("requires remote erasure and replays tombstones before rebuilding a separately restored provider", async () => {
    f = await databases.fixture();
    await f.write("purged", "old notes");
    await f.host.dispatch();
    const backup = await f.remoteRows();
    const original = f.adapter.apply.bind(f.adapter);
    let refuseDelete = true;
    const apply = vi
      .spyOn(f.adapter, "apply")
      .mockImplementation(async (mutation, signal) => {
        if (mutation.action === "delete" && refuseDelete)
          throw new Error("destination offline");
        return original(mutation, signal);
      });
    await f.host.preparePurge("purged", "purge-marker");
    await expect(
      f.host.confirmPurge("purged", "purge-marker"),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    await f.tombstone("purged", "purge-marker");
    await f.host.confirmPurge("purged", "purge-marker");
    expect(await f.host.dispatch()).toBe(false);
    expect(await f.host.erasureComplete("purged")).toBe(false);
    expect(await f.outbox()).toMatchObject([
      { status: "deleting", receipt: null, checksum: null },
    ]);
    refuseDelete = false;
    await f.write("alive", "new notes");
    expect(await f.host.reconcile()).toBe(true);
    expect(await f.host.erasureComplete("purged")).toBe(true);
    const previous = (await f.outbox())[0];
    apply.mockClear();
    await f.remote.deleteFrom("ProviderObject").execute();
    await f.remote.insertInto("ProviderObject").values(backup).execute();
    const epoch = await f.adapter.quarantine();
    expect(await f.host.erasureComplete("purged")).toBe(false);
    expect(await f.read(lookup("notes", requests.name))).toMatchObject([
      { documentId: "alive" },
    ]);
    expect(await f.host.reconcile()).toBe(true);
    const sequence = apply.mock.calls.map(([mutation]) => mutation.action);
    expect(sequence.indexOf("delete")).toBeGreaterThanOrEqual(0);
    expect(sequence.indexOf("replace")).toBeGreaterThan(
      sequence.indexOf("delete"),
    );
    expect(await f.host.erasureComplete("purged")).toBe(true);
    const [current] = await f.outbox();
    expect(current.providerIncarnation).toBe(epoch.incarnation);
    expect(current.receipt).not.toBe(previous.receipt);
    const restored = await f.remoteRows();
    expect(restored.filter((row) => row.payload)).toEqual([
      expect.objectContaining({ payload: '[["new notes"]]' }),
    ]);
    expect(
      restored.find((row) => row.resource === backup[0].resource),
    ).toMatchObject({ payload: null, revision: 2 });
    expect(
      JSON.stringify(
        await f.ledger.selectFrom("ProviderRecoveryCopy").selectAll().execute(),
      ),
    ).not.toMatch(/purged|old notes|new notes/);
  });

  it("finds orphan exports after restoring the host and refuses stale acknowledgements from the old incarnation", async () => {
    f = await databases.fixture();
    await f.write("x", "before");
    await f.host.dispatch();
    const [old] = await f.outbox();
    await f.host.shutdown();
    await f.db.deleteFrom("IndexProviderOutbox").execute();
    await f.db.deleteFrom("IndexInput").execute();
    await f.db
      .updateTable("IndexBarrierOrigin")
      .set({ incarnation: crypto.randomUUID() })
      .where("tenant", "=", tenant)
      .execute();
    await f.restart();
    expect(await f.remoteRows()).toMatchObject([
      { resource: old.resource, payload: null },
    ]);
    await f.write("y", "after", old.inputRevision);
    const apply = f.adapter.apply.bind(f.adapter);
    vi.spyOn(f.adapter, "apply").mockImplementationOnce(
      async (command, signal) => ({
        ...(await apply(command, signal)),
        incarnation: "superseded",
      }),
    );
    expect(await f.host.dispatch()).toBe(false);
    const [next] = await f.outbox();
    expect(next.resource).not.toBe(old.resource);
    expect(next.incarnation).not.toBe(old.incarnation);
    expect(next.receipt).toBeNull();
    expect(await f.host.reconcile()).toBe(true);
    expect(await f.read(lookup("after", requests.name))).toMatchObject([
      { documentId: "y" },
    ]);
    await f.host.shutdown();
    await f.db
      .updateTable("IndexBarrierOrigin")
      .set({ incarnation: old.incarnation })
      .where("tenant", "=", tenant)
      .execute();
    await expect(f.restart()).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });

  it("quarantines unresolved purge intents across restart, even before the first export", async () => {
    f = await databases.fixture();
    await f.write("awaiting", "pending");
    const apply = vi.spyOn(f.adapter, "apply");
    await f.host.preparePurge("awaiting", "purge-pending");
    await f.restart();
    await expect(
      f.read(lookup("pending", requests.name)),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    await f.host.reconcile();
    expect(
      apply.mock.calls.every(([mutation]) => mutation.action === "delete"),
    ).toBe(true);
    expect(
      new Set(apply.mock.calls.map(([mutation]) => mutation.resource)).size,
    ).toBeLessThanOrEqual(1);
    expect(await f.host.erasureComplete("awaiting")).toBe(false);
    await f.tombstone("awaiting", "purge-pending");
    await f.host.confirmPurge("awaiting", "purge-pending");
    await f.host.reconcile();
    expect(await f.host.erasureComplete("awaiting")).toBe(true);
    await f.db
      .updateTable("document_purges")
      .set({ requestId: "different-marker" })
      .where("documentId", "=", "awaiting")
      .execute();
    expect(await f.host.erasureComplete("awaiting")).toBe(false);
  });

  it("rejects unverified recovery inventory and a rollback below its known position", async () => {
    f = await databases.fixture();
    await f.write("x", "test");
    const apply = vi.spyOn(f.adapter, "apply");
    f.current = false;
    await expect(f.host.dispatch()).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await expect(f.host.choices(f.plan)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(apply).not.toHaveBeenCalled();
    f.current = true;
    expect(await f.host.reconcile()).toBe(true);
    await f.ledger
      .updateTable("ProviderRecoveryRoot")
      .set({ position: 0 })
      .execute();
    await expect(f.host.reconcile()).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await expect(f.restart()).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });

  it("falls back on mismatched query IDs, replica proofs, omitted hits and unproved empty results", async () => {
    f = await databases.fixture();
    await f.write("x", "notes");
    await f.host.dispatch();
    const original = f.adapter.search.bind(f.adapter);
    const search = vi.spyOn(f.adapter, "search");
    for (const invalid of [
      { request: "wrong" },
      { replica: "unknown" },
      { statistics: "wrong" },
      { records: [] },
      { matches: [] },
      { matches: [{ resource: "wrong", revision: 1, position: 0, score: 10 }] },
    ]) {
      search.mockImplementationOnce(async (query, signal) => ({
        ...(await original(query, signal)),
        ...invalid,
      }));
      expect(await f.read(lookup("notes", requests.name))).toMatchObject([
        { documentId: "x", score: 1 },
      ]);
      await f.host.reconcile();
    }
    search.mockImplementationOnce(async (query, signal) => ({
      ...(await original(query, signal)),
      records: [],
    }));
    expect(await f.read(lookup("absent", requests.name))).toEqual([]);
    expect(search).toHaveBeenCalledTimes(7);
  });
});
