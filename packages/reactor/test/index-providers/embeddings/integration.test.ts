import { bindPackageIndex, defineIndex, indexId } from "document-model";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { bindModelIndexes } from "../../../src/indexes/client.js";
import type { IndexEmbeddingProvider } from "../../../src/indexes/embeddings.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { KyselyIndexProviderAdapter } from "../../../src/indexes/providers/index.js";
import { Assignment, build } from "../../indexes/fixture.js";
import {
  ProviderDatabases,
  channel,
  indexing,
  requests,
  tenant,
} from "../fixture.js";

const packageName = "@test/search";
const signature = {
  model: "priority",
  revision: "v1",
  dimensions: 1,
  metric: "dot",
  normalization: "none",
  fields: ["priority"],
} as const;
const similar = bindPackageIndex(
  packageName,
  defineIndex({
    name: "similar",
    kind: "vector",
    ...signature,
    sources: { task: Assignment },
    query: ({ db }) =>
      db.selectFrom("task").select(["task.priority", "task.label"]),
  }),
);
const combined = bindPackageIndex(
  packageName,
  defineIndex({
    name: "combined",
    kind: "hybrid",
    sources: { task: Assignment },
    query: ({ db }) =>
      db.selectFrom("task").select(["task.priority", "task.label"]),
    fusion: "rrf-v1",
    constant: 10,
    channels: [
      {
        kind: "text",
        fields: ["label"],
        analyzer: "english-v1",
        budget: 10,
        weight: 1,
      },
      { kind: "vector", ...signature, budget: 10, weight: 2 },
    ],
  }),
);

function setup(embeddings: readonly IndexEmbeddingProvider[] = []) {
  return new ReactorBuilder()
    .withModelIndexes({ packageName, indexes: { similar, combined } })
    .withIndexPolicy({ tenant, revision: "1", embeddings });
}

function encoder(
  handle: typeof similar | typeof combined,
  embed: IndexEmbeddingProvider["embed"],
) {
  return {
    plan: indexId(handle),
    planDigest: handle.planDigest,
    model: signature.model,
    revision: signature.revision,
    dimensions: 1,
    embed,
  };
}
async function fixture(builder: ReactorBuilder) {
  const module = await build(builder);
  const store = modelIndexStore(module.documentView)!;
  await store.flush();
  const hidden = new Set<string>();
  const reader = bindModelIndexes(module.read, {
    subject: {},
    binding: "viewer",
    admit: () => true,
    audience: () => false,
    authorize: (id) => !hidden.has(id),
  });
  async function update(documentId: string, priority: number) {
    await (
      await module.write.execute(documentId, "main", [
        Assignment.actions.updateTask({ label: "release", priority }),
      ])
    ).readable;
  }
  async function create(priority: number) {
    const { documentId } = await (
      await module.write.create(Assignment.utils.createDocument())
    ).readable;
    await update(documentId, priority);
    return documentId;
  }
  return {
    module,
    reader,
    store,
    hidden,
    create,
    update,
    close: () => module.reactorModule!.shutdown(),
  };
}

const cases = new ProviderDatabases();
afterAll(() => cases.close());

describe("approved vector text", () => {
  const search = { text: "prefer higher" };
  it("requires a model-specific capability before reading even an empty set", async ({
    onTestFinished,
  }) => {
    const embed = vi.fn(() => [1]);
    const f = await fixture(
      setup([
        encoder(combined, embed),
        { ...encoder(similar, embed), plan: ["@other/search", similar.name] },
      ]),
    );
    onTestFinished(f.close);
    await expect(
      f.reader.queryIndex(similar, { search }),
    ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
    await expect(
      f.reader.queryIndex(similar, { search: { vector: [1] } }),
    ).resolves.toMatchObject({ results: [] });
    await expect(
      f.reader.queryIndex(similar, { search: { ...search, revision: "v2" } }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    const hybrid = {
      search: { channels: [{ text: "release", mode: "terms" }, search] },
    } as const;
    await expect(
      f.reader.explainIndex(combined, hybrid),
    ).resolves.toMatchObject({ modes: { textEmbeddings: [1] } });
    const denied = bindModelIndexes(f.module.read, {
      subject: {},
      binding: "other",
      admit: () => false,
      audience: () => false,
      authorize: () => true,
    });
    await expect(denied.queryIndex(combined, hybrid)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(embed).not.toHaveBeenCalled();
    const id = await f.create(3);
    expect((await f.reader.queryIndex(combined, hybrid)).results).toMatchObject(
      [{ documentId: id }],
    );
    expect(embed).toHaveBeenCalledExactlyOnceWith(
      "prefer higher",
      expect.any(AbortSignal),
    );
  });

  async function livePolicy() {
    let notify: (() => Promise<void>) | undefined;
    let enabled = true;
    type WithdrawalPhase = "admit" | "encode" | "release";
    let removing: WithdrawalPhase | undefined;
    const withdraw = async () => {
      removing = undefined;
      enabled = false;
      await notify?.();
    };
    const embed = vi.fn(async () => {
      if (removing === "encode") await withdraw();
      if (removing === "release") removing = "admit";
      return [1];
    });
    const providers = [encoder(similar, embed)];
    const f = await fixture(
      setup().withIndexPolicy({
        tenant,
        revision: "1",
        get embeddings() {
          return enabled ? providers : [];
        },
        async allow(_subject, plan) {
          if (removing === "admit" && plan.name === similar.name)
            await withdraw();
          return true;
        },
        onChange(listener) {
          notify = listener;
          return () => {
            notify = undefined;
          };
        },
      }),
    );
    return {
      ...f,
      embed,
      removeAt(phase: WithdrawalPhase) {
        removing = phase;
      },
      async restore() {
        enabled = true;
        await notify?.();
      },
    };
  }

  it("keeps inspection and explanation current when a live policy removes the encoder", async ({
    onTestFinished,
  }) => {
    const f = await livePolicy();
    onTestFinished(f.close);
    const channels = async () =>
      (await f.reader.inspectIndexes()).entries.find(
        (e) => e.id[1] === similar.name,
      )?.modes.textEmbeddings;
    expect(await channels()).toEqual([0]);
    f.removeAt("admit");
    expect(await channels()).toBeUndefined();
    await f.restore();
    f.removeAt("admit");
    const info = await f.reader.explainIndex(similar, {
      search: { vector: [1] },
    });
    expect(info.modes.textEmbeddings).toBeUndefined();
    expect(f.embed).not.toHaveBeenCalled();
  });

  it.for(["admit", "encode", "release"] as const)(
    "withdraws text search during %s while preserving vector reads and storage",
    async (phase, { onTestFinished }) => {
      const f = await livePolicy();
      onTestFinished(f.close);
      const id = await f.create(3);
      const generation = async () =>
        (await f.store.serving(f.store.identify(similar))).generation;
      const before = await generation();
      f.removeAt(phase);
      await expect(
        f.reader.queryIndex(similar, { search }),
      ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
      await expect(
        f.reader.queryIndex(similar, { search }),
      ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
      expect(f.embed).toHaveBeenCalledTimes(phase === "admit" ? 0 : 1);
      expect(
        (await f.reader.queryIndex(similar, { search: { vector: [1] } }))
          .results,
      ).toMatchObject([{ documentId: id }]);
      await f.restore();
      expect(
        (await f.reader.queryIndex(similar, { search })).results,
      ).toMatchObject([{ documentId: id }]);
      expect(await generation()).toBe(before);
    },
  );

  it("pins visible ranking inputs and the actual embedding across cursors", async ({
    onTestFinished,
  }) => {
    let direction = 1;
    const embed = vi.fn(() => Float32Array.of(direction));
    const f = await fixture(setup([encoder(similar, embed)]));
    onTestFinished(f.close);
    const a = await f.create(3);
    const b = await f.create(2);
    const hidden = await f.create(9);
    f.hidden.add(hidden);
    const options = { search, limit: 1 };
    const read = () => f.reader.queryIndex(similar, options);
    const page = await read();
    expect(page.results).toMatchObject([{ documentId: a, score: 3 }]);
    await f.update(hidden, 8);
    await expect(page.next!()).resolves.toMatchObject({
      results: [{ documentId: b, score: 2 }],
    });
    const moved = await read();
    const pinned = await f.reader.queryIndex(similar, {
      ...options,
      snapshot: true,
    });
    await f.update(b, 4);
    await expect(moved.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const drift = await read();
    direction = -1;
    await expect(drift.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    const calls = embed.mock.calls.length;
    await expect(pinned.next!()).resolves.toMatchObject({
      results: [{ documentId: b, score: 2 }],
    });
    expect(embed).toHaveBeenCalledTimes(calls);
  });

  it("rejects malformed embeddings, masks callback failures and cancels on deadline", async ({
    onTestFinished,
  }) => {
    const embed = vi
      .fn<IndexEmbeddingProvider["embed"]>()
      .mockImplementation(() => {
        throw new Error("private text");
      });
    const f = await fixture(setup([encoder(similar, embed)]));
    onTestFinished(f.close);
    for (const bad of [[0], [], [1, 2], [Infinity], [NaN]]) {
      embed.mockReturnValueOnce(bad);
      await expect(
        f.reader.queryIndex(similar, { search }),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    }
    await expect(
      f.reader.queryIndex(similar, { search }),
    ).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
      message: expect.not.stringContaining("private text"),
    });
    const started = Promise.withResolvers<AbortSignal>();
    const controller = new AbortController();
    embed.mockImplementationOnce((_text, signal) => {
      started.resolve(signal);
      return new Promise((resolve) =>
        signal.addEventListener("abort", () => resolve([1]), { once: true }),
      );
    });
    const pending = f.reader.queryIndex(similar, {
      search,
      signal: controller.signal,
    });
    const signal = await started.promise;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    expect(signal.aborted).toBe(true);
  });

  it("sends only the derived vector to an explicitly named ranking destination", async ({
    onTestFinished,
  }) => {
    const env = await cases.environment();
    onTestFinished(() => env.host.shutdown());
    await cases.replica.schema.createSchema("embeddings").execute();
    const adapter = new KyselyIndexProviderAdapter(
      cases.replica.withSchema("embeddings"),
      similar,
      channel,
    );
    await adapter.provision();
    const outbound = vi.spyOn(adapter, "search");
    const embed = vi.fn(() => [1]);
    const grant = { planDigest: similar.planDigest, plan: indexId(similar) };
    const f = await fixture(
      setup().withIndexPolicy({
        tenant,
        revision: "1",
        embeddings: [encoder(similar, embed)],
        providers: {
          ...env.options,
          destinations: [{ ...env.options.destinations[0], adapter }],
          approvals: [
            {
              ...indexing,
              ...grant,
              fields: ["priority"],
              sources: similar.dependencies,
            },
            { ...requests, ...grant, inputFields: ["vector"] },
          ],
          authorize: (op) =>
            op.tenant === tenant && op.planDigest === similar.planDigest,
        },
      }),
    );
    onTestFinished(f.close);
    const id = await f.create(4);
    await f.store.flush();
    expect(await f.store.providers!.dispatch()).toBe(true);
    const entry = (await f.reader.inspectIndexes()).entries.find(
      (e) => e.id[1] === similar.name,
    );
    expect(entry).toMatchObject({
      signature: {
        search: {
          kind: "vector",
          dimensions: 1,
          model: "priority",
          revision: "v1",
        },
      },
      modes: { textEmbeddings: [0] },
      disclosures: [{ inputFields: ["vector"] }],
    });
    await expect(
      f.reader.queryIndex(similar, {
        search: { ...search, externalProcessing: "unknown" },
      }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    expect(embed).not.toHaveBeenCalled();
    const local = await f.reader.queryIndex(similar, { search });
    expect(local.results).toMatchObject([{ documentId: id }]);
    expect(outbound).not.toHaveBeenCalled();
    const remote = await f.reader.queryIndex(similar, {
      search: { ...search, externalProcessing: requests.name },
    });
    expect(remote.results).toEqual(local.results);
    expect(outbound.mock.calls[0][0].inputs).toEqual({ vector: [1] });
    expect(JSON.stringify(outbound.mock.calls[0][0])).not.toContain(
      search.text,
    );
  });
});
