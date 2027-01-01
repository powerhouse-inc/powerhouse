import { PGlite } from "@electric-sql/pglite";
import {
  defineDocumentModel,
  defineIndex,
  evaluatePackageIndex,
  from,
  indexDigest,
  materialize,
  ph,
  type IndexHandle,
  type IndexScalar,
} from "document-model";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterAll, expect, it } from "vitest";
import {
  KyselyIndexProviderAdapter,
  type IndexProviderReplicaDatabase,
  type IndexProviderValues,
} from "../../../src/indexes/providers/index.js";

const db = new Kysely<IndexProviderReplicaDatabase>({
  dialect: new PGliteDialect(new PGlite()),
});
afterAll(() => db.destroy());

const field = ph.String({ required: true });
const item = ph.object("Paragraph", { fields: { id: field, caption: field } });
const model = defineDocumentModel({
  name: "Page",
  id: "provider/page",
  version: 1,
  extension: "page",
  description: "",
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("PageState", {
        fields: {
          title: field,
          x: ph.Float({ required: true }),
          y: ph.Float({ required: true }),
          items: ph.list(ph.ref(item, { required: true }), { required: true }),
        },
      }),
      initialValue: { title: "", x: 0, y: 0, items: [] },
    },
  },
});
const Page = materialize(
  model.version({
    modules: [],
    indexes: ({ doc, index }) => ({
      byCaption: index.each(doc.state.global.items, (entry) => ({
        id: entry.id,
        key: [entry.caption],
      })),
    }),
  }),
);

const text = defineIndex({
  name: "captions",
  kind: "text",
  sources: {
    page: from(Page.indexes.byCaption, (hit) => ({ caption: hit.key[0] })),
  },
  query: ({ db }) => db.selectFrom("page").select("page.caption"),
  fields: ["caption"],
  analyzer: "english-v1",
});
const spatial = defineIndex({
  name: "locations",
  kind: "spatial",
  sources: { page: Page },
  query: ({ db }) => db.selectFrom("page").select(["page.x", "page.y"]),
  fields: ["x", "y"],
  system: "WGS84",
  units: "meters",
});
const vector = defineIndex({
  name: "embeddings",
  kind: "vector",
  sources: { page: Page },
  query: ({ db }) => db.selectFrom("page").select(["page.x", "page.y"]),
  fields: ["x", "y"],
  normalization: "l2",
  dimensions: 2,
  model: "test",
  metric: "cosine",
  revision: "1",
});
const hybrid = defineIndex({
  name: "combined",
  kind: "hybrid",
  sources: { page: Page },
  query: ({ db }) =>
    db.selectFrom("page").select(["page.title", "page.x", "page.y"]),
  channels: [
    {
      kind: "text",
      fields: ["title"],
      analyzer: "english-v1",
      budget: 3,
      weight: 1,
    },
    {
      kind: "vector",
      fields: ["x", "y"],
      metric: "dot",
      normalization: "none",
      model: "test",
      revision: "1",
      dimensions: 2,
      budget: 3,
      weight: 2,
    },
  ],
  fusion: "rrf-v1",
  constant: 60,
});

const signal = new AbortController().signal;
let sequence = 0;
async function replica(handle: IndexHandle) {
  const schema = `replica_${++sequence}`;
  await db.schema.createSchema(schema).execute();
  const storage = db.withSchema(schema);
  const adapter = new KyselyIndexProviderAdapter(storage, handle, {
    endpoint: "local",
    location: "test",
    authenticated: true,
    confidential: true,
    retentionMs: 60000,
    restoreHorizonMs: 86400000,
    maxBytes: 4096,
    maxResources: 128,
  });
  await adapter.provision();
  const { incarnation, replica } = await adapter.inspect([], signal);
  await adapter.activate(incarnation, replica, signal);
  const put = (
    resource: string,
    revision: number,
    values: IndexProviderValues,
  ) =>
    adapter.apply(
      { action: "replace", resource, revision, values, incarnation },
      signal,
    );
  const search = async (
    resources: string[],
    inputs: Record<string, unknown>,
  ) => {
    const snapshot = await adapter.inspect(resources, signal);
    return adapter.search(
      {
        incarnation,
        replica,
        request: crypto.randomUUID(),
        inputs,
        resources: snapshot.records,
        snapshot: snapshot.snapshot,
      },
      signal,
    );
  };
  return { storage, adapter, incarnation, put, search };
}

it("refuses raw source identifiers under aliased ranking fields", async () => {
  const aliased = defineIndex({
    name: "byIdentifier",
    kind: "text",
    sources: {
      page: from(Page.indexes.byCaption, (hit) => ({ title: hit.documentId })),
    },
    query: ({ db }) => db.selectFrom("page").select("page.title"),
    fields: ["title"],
    analyzer: "english-v1",
  });
  await expect(replica(aliased).then(() => undefined)).rejects.toMatchObject({
    code: "INDEX_CAPABILITY_MISSING",
  });
});

it("publishes complete item manifests and rejects conflicting, stale or post-deletion replacements", async () => {
  const { adapter, incarnation, put, search } = await replica(text);
  const parts = [["release"], ["release notes"], ["release notes notes"]];
  const first = await put("opaque", 1, parts);
  expect(first).toMatchObject({ durable: true, checksum: indexDigest(parts) });
  expect(await put("opaque", 1, parts)).toEqual(first);
  await expect(put("opaque", 1, [["other"]])).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  const inputs = { mode: "terms", text: "notes" };
  const before = await search(["opaque"], inputs);
  expect(before.matches).toEqual([
    { resource: "opaque", revision: 1, position: 2, score: 2 },
    { resource: "opaque", revision: 1, position: 1, score: 1 },
  ]);
  await put("opaque", 2, [["release"]]);
  expect((await search(["opaque"], inputs)).matches).toEqual([]);
  await expect(put("opaque", 1, parts)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  const deletion = {
    action: "delete" as const,
    resource: "opaque",
    revision: 3,
    incarnation,
  };
  expect(await adapter.apply(deletion, signal)).toMatchObject({
    durable: true,
    replayFenced: true,
    checksum: null,
  });
  await expect(put("opaque", 4, parts)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  const empty = await adapter.inspect([], signal);
  expect((await adapter.inspect(["opaque"], signal)).statistics).toBe(
    empty.statistics,
  );
});

it("binds searches to a replica and its visible snapshot, isolates hidden rows and quarantines restores", async () => {
  const { adapter, incarnation, put, search } = await replica(text);
  await put("visible", 1, [["notes"]]);
  const first = await adapter.inspect(["visible"], signal);
  const inputs = { mode: "terms", text: "notes" };
  await put("hidden", 1, [["notes notes notes"]]);
  expect(await adapter.inspect(["visible"], signal)).toEqual(first);
  expect((await search(["visible"], inputs)).matches).toEqual([
    { resource: "visible", revision: 1, position: 0, score: 1 },
  ]);
  const request = {
    request: "old",
    inputs,
    incarnation,
    replica: first.replica,
    snapshot: first.snapshot,
    resources: first.records,
  };
  await put("visible", 2, [["new"]]);
  await expect(adapter.search(request, signal)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  const restored = await adapter.quarantine();
  await expect(put("new", 1, [["notes"]])).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  const view = await adapter.inspect(["visible"], signal);
  const after = {
    ...request,
    ...restored,
    resources: view.records,
    snapshot: view.snapshot,
  };
  await expect(adapter.search(after, signal)).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await adapter.activate(restored.incarnation, restored.replica, signal);
  expect(await adapter.search(after, signal)).toMatchObject({ matches: [] });
});

it("expires retained payloads and rejects unbounded or malformed deliveries", async () => {
  const { adapter, storage, put, search } = await replica(text);
  await expect(put("bad", 1, [["x", "extra"]])).rejects.toMatchObject({
    code: "INDEX_UNAVAILABLE",
  });
  await expect(put("large", 1, [["a".repeat(5000)]])).rejects.toMatchObject({
    code: "INDEX_LIMIT",
  });
  await expect(
    put(
      "many",
      1,
      Array.from({ length: adapter.capabilities.maxResources + 1 }, () => [
        "x",
      ]),
    ),
  ).rejects.toMatchObject({ code: "INDEX_LIMIT" });
  await put("temporary", 1, [["notes"]]);
  await storage
    .updateTable("ProviderObject")
    .set({ expiresAt: new Date(0) })
    .execute();
  expect(await adapter.inspect(["temporary"], signal)).toMatchObject({
    records: [{ checksum: null }],
  });
  expect(
    await storage.selectFrom("ProviderObject").select("payload").execute(),
  ).toEqual([{ payload: null }]);
  await expect(
    search(["temporary"], { mode: "phrase", text: "notes" }),
  ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
});

interface Strategy {
  readonly handle: IndexHandle;
  readonly inputs: Record<string, unknown>;
  readonly fields: readonly string[];
}

const strategies: Strategy[] = [
  { handle: spatial, inputs: { nearest: [179, 1] }, fields: ["x", "y"] },
  { handle: vector, inputs: { vector: [1, 0] }, fields: ["x", "y"] },
  {
    handle: hybrid,
    inputs: {
      channels: [{ text: "notes", mode: "terms" }, { vector: [1, 0] }],
    },
    fields: ["title", "x", "y"],
  },
];
it.each(strategies)(
  "matches the exact authorized $handle.kind evaluator",
  async ({ handle, inputs, fields }) => {
    const { put, search } = await replica(handle);
    const data: Record<string, IndexScalar>[] = [
      { title: "notes", x: 179, y: 1 },
      { title: "notes notes", x: -179, y: -1 },
      { title: "other", x: 3, y: 2 },
    ];
    const page = data.map((columns, i) => ({
      documentId: String(i),
      branch: "main",
      columns,
    }));
    for (const { documentId, columns } of page)
      await put(documentId, 1, [fields.map((field) => columns[field])]);
    const expected = evaluatePackageIndex(handle, { page }, { search: inputs });
    const actual = await search(
      page.map((row) => row.documentId),
      inputs,
    );
    expect(actual.matches).toEqual(
      expected.map((hit) => ({
        resource: hit.documentId,
        revision: 1,
        position: 0,
        ...(hit.score !== undefined && { score: hit.score }),
        ...(hit.distance !== undefined && { distance: hit.distance }),
      })),
    );
  },
);
