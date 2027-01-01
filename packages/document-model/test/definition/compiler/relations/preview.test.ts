import { describe, expect, it } from "vitest";
import {
  bindModelIndexProgram,
  defineDocumentModel,
  defineIndex,
  from,
  materialize,
  ph,
  sealIndexSelectorProgram,
} from "@powerhousedao/shared/definition";
import {
  explainIndex,
  previewIndex,
  type PackageIndexFixture,
} from "document-model/tooling";
import {
  Customer,
  Invoice,
  customer,
  doc,
  invoice,
  revenue,
} from "./fixtures.js";

const todoItem = ph.object("Entry", {
  fields: {
    id: ph.String({ required: true }),
    title: ph.String({ required: true }),
    completed: ph.Boolean({ required: true }),
  },
});
const context = defineDocumentModel({
  id: "test/preview",
  name: "Preview",
  version: 2,
  extension: "test",
  author: { name: "Powerhouse" },
  description: "",
  scopes: {
    global: {
      schema: ph.object("PreviewState", {
        fields: {
          title: ph.String(),
          todos: ph.list(ph.ref(todoItem, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { title: null, todos: [] },
    },
  },
});
const Todo = materialize(
  context.version({
    modules: [],
    indexes: ({ doc, index }) => ({
      byTitle: index(doc.state.global.title),
      byCompletion: index.each(doc.state.global.todos, (item) => ({
        id: item.id,
        key: [item.completed, item.title],
      })),
      byName: index.compute({
        inputs: { name: doc.header.name },
        key: [ph.String({ required: true })],
        revision: 1,
        select: () => {
          throw new Error("A selector callback must never run in preview");
        },
      }),
    }),
  }),
);
const item = (id: string) => ({ id, completed: false, title: "Ship" });
const drive = { driveId: "d", branch: "main", parentFolder: null } as const;
const customerGrant = { id: "c", branch: "main", scopes: ["global"] } as const;
const invoiceGrant = { id: "i", branch: "main", scopes: ["global"] } as const;
const base: PackageIndexFixture = {
  sources: { invoice: [invoice("i", 100)], customer: [customer("c", "Acme")] },
  membership: [
    { ...drive, id: "i", kind: "file" },
    { ...drive, id: "c", kind: "file" },
  ],
  grants: {
    subject: "reader",
    drives: ["d"],
    documents: [customerGrant, invoiceGrant],
  },
};
const countries = defineIndex({
  name: "byCountry",
  sources: { invoice: Invoice, customer: Customer },
  access: { scope: "drive", require: "read", traversal: "descendants" },
  query: ({ db }) =>
    db
      .selectFrom("invoice")
      .innerJoin("customer", "customer.$id", "invoice.customerId")
      .select(["customer.country", "invoice.status"]),
  key: ["country", "status"],
});

describe("offline index tools", () => {
  it("shows all entries, optional skips, related duplicate IDs, and no partial output", async () => {
    const fixture = doc(
      "d1",
      {
        todos: [
          item("b"),
          item("a"),
          { id: "c", completed: true, title: "Archive" },
        ],
      },
      2,
    );
    const result = await previewIndex(Todo.indexes.byCompletion, fixture);
    expect(result).toEqual({
      kind: "powerhouse.index-preview",
      formatVersion: 1,
      status: "ok",
      skipped: [],
      diagnostics: [],
      entries: ["a", "b", "c"].map((id) => ({
        documentId: "d1",
        branch: "main",
        itemId: id,
        key: id === "c" ? [true, "Archive"] : [false, "Ship"],
      })),
    });
    const duplicate = await previewIndex(
      Todo.indexes.byCompletion,
      doc("d", { todos: [item("first"), item("same"), item("same")] }, 2),
    );
    expect(duplicate.status).toBe("invalid");
    expect(duplicate.diagnostics[0].code).toBe("PH-DM-INDEX-IDENTITY");
    expect(duplicate.diagnostics[0].related?.[0].path).toContain(1);
    expect(duplicate).not.toHaveProperty("entries");
    for (const [fields, reason] of [
      [{ title: null }, "null-key"],
      [{}, "missing-key"],
    ] as const) {
      expect(
        await previewIndex(Todo.indexes.byTitle, doc("d", fields, 2)),
      ).toMatchObject({
        status: "ok",
        entries: [],
        skipped: [{ path: ["state", "global", "title"], reason }],
      });
    }
    expect(
      await previewIndex(Todo.indexes.byTitle, doc("d", { title: "" }, 2)),
    ).toMatchObject({
      status: "ok",
      entries: [{ key: [""] }],
    });
    expect(
      await previewIndex(Todo.indexes.byTitle, doc("d", { title: "" }, 1)),
    ).toMatchObject({
      status: "ok",
      entries: [],
      skipped: [{ reason: "outside-version" }],
    });
  });

  it("requires verified selector artifacts and never executes a declaration callback", async () => {
    const input = doc("name", {}, 2);
    const handle = Todo.indexes.byName;
    expect(await previewIndex(handle, input)).toMatchObject({
      status: "unsupported",
      diagnostics: [{ code: "PH-DM-INDEX-CAPABILITY" }],
    });
    const program = sealIndexSelectorProgram({
      id: ["test/preview", 2, "byName", "select"],
      revision: 1,
      toolchain: "fixture",
      body: ["array", [["get", ["slot", 0], ["literal", "name"]]]],
    });
    expect(
      await previewIndex(handle, input, undefined, { programs: [program] }),
    ).toMatchObject({
      status: "ok",
      entries: [{ key: ["name"] }],
    });
    const explanation = await explainIndex(
      bindModelIndexProgram(handle, program.programDigest),
    );
    expect(explanation.status).toBe("ok");
    if (explanation.status !== "ok") return;
    expect(explanation.trace.selectors).toEqual([
      {
        alias: "doc",
        id: program.id,
        revision: 1,
        runtime: 1,
        decoder: 1,
        programDigest: program.programDigest,
        inputs: { name: ["header", "name"] },
      },
    ]);
    expect(explanation.trace.fields).toContainEqual(
      expect.objectContaining({
        target: ["select", "inputs", "name"],
        path: ["header", "name"],
        codec: "text-v1",
      }),
    );
    const exceeded = await previewIndex(handle, input, undefined, {
      programs: [program],
      selectorLimits: { outputBytes: 4 },
    });
    expect(exceeded).toMatchObject({
      status: "invalid",
      diagnostics: [{ code: "PH-DM-INDEX-LIMIT" }],
    });
    expect(exceeded).not.toHaveProperty("entries");
    const controller = new AbortController();
    const pending = previewIndex(handle, input, undefined, {
      programs: [program],
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toBe(controller.signal.reason);
  }, 30000);

  it("retains fixture locations for upstream skips and grants header fields separately", async () => {
    const plan = defineIndex({
      name: "titles",
      sources: {
        x: from(Todo.indexes.byTitle, (hit) => ({ title: hit.key[0] })),
      },
      query: ({ db }) => db.selectFrom("x").select("x.title"),
      key: ["title"],
    });
    const fixture: PackageIndexFixture = {
      sources: { x: [doc("a", { title: null }, 2)] },
      membership: [],
      grants: {
        subject: "reader",
        drives: [],
        documents: [{ id: "a", branch: "main", scopes: ["global"] }],
      },
    };
    expect(await previewIndex(plan, fixture)).toMatchObject({
      status: "ok",
      entries: [],
      skipped: [
        {
          path: ["sources", "x", 0, "state", "global", "title"],
          reason: "null-key",
        },
      ],
    });
    const metadata = defineIndex({
      name: "metadata",
      sources: { x: from(Todo, ({ doc }) => ({ name: doc.header.name })) },
      query: ({ db }) => db.selectFrom("x").select("x.name"),
      key: ["name"],
    });
    expect(await previewIndex(metadata, fixture)).toMatchObject({
      status: "ok",
      entries: [],
      skipped: [{ reason: "filtered-source" }],
    });
    expect(
      await previewIndex(metadata, {
        ...fixture,
        grants: {
          ...fixture.grants,
          documents: [{ id: "a", branch: "main", scopes: ["header"] }],
        },
      }),
    ).toMatchObject({ status: "ok", entries: [{ key: ["a"] }] });
  });

  it("checks declared aliases, synthetic grants and container admission distinctly", async () => {
    const query = { driveId: "d", eq: ["DE", "OPEN"] } as const;
    expect(await previewIndex(countries, base, query)).toMatchObject({
      status: "ok",
      entries: [{ documentId: "i", branch: "main", key: ["DE", "OPEN"] }],
    });
    expect(
      await previewIndex(
        countries,
        { ...base, grants: { ...base.grants, documents: [invoiceGrant] } },
        query,
      ),
    ).toMatchObject({
      status: "ok",
      entries: [],
      skipped: [{ reason: "filtered-source" }],
    });
    expect(
      await previewIndex(
        countries,
        { ...base, grants: { ...base.grants, drives: [] } },
        query,
      ),
    ).toMatchObject({
      status: "invalid",
      error: { code: "INDEX_DENIED", retryable: false },
    });
    for (const broken of [
      {
        ...base,
        grants: {
          ...base.grants,
          documents: [invoiceGrant, { ...customerGrant, scope: "local" }],
        },
      },
      { ...base, sources: { invoice: base.sources.invoice } },
      { ...base, sources: { ...base.sources, unbound: [] } },
      {
        ...base,
        membership: [
          { ...drive, id: "i", kind: "file", parentFolder: "unresolved" },
        ],
      },
      { ...base, grants: { subject: "reader", drives: ["d"] } },
    ]) {
      const report = await previewIndex(
        countries,
        broken as PackageIndexFixture,
        query,
      );
      expect(report).toMatchObject({
        status: "invalid",
        diagnostics: [{ code: "PH-DM-INDEX-INPUT" }],
      });
      expect(report).not.toHaveProperty("entries");
    }
  });

  it("checks every alias and membership path before reducing the visible subset", async () => {
    const documents = [...base.sources.invoice, invoice("j", 40)];
    const fixture: PackageIndexFixture = {
      ...base,
      sources: { ...base.sources, invoice: documents },
      grants: {
        ...base.grants,
        documents: [...base.grants.documents, { ...invoiceGrant, id: "j" }],
      },
      membership: [
        ...base.membership,
        { ...drive, id: "folder", kind: "folder" },
        { ...drive, id: "sub", kind: "folder", parentFolder: "folder" },
        { ...drive, id: "folder", kind: "folder", parentFolder: "sub" },
        { ...drive, id: "j", kind: "file", parentFolder: "sub" },
        { ...drive, id: "j", kind: "file", parentFolder: "folder" },
      ],
    };
    const totals = await previewIndex(revenue, fixture, { driveId: "d" });
    expect(totals).toMatchObject({
      status: "ok",
      entries: [
        {
          key: ["c", "USD", "Acme"],
          value: { totalMinor: "140", invoices: "2" },
        },
      ],
    });
    const filtered = await previewIndex(
      revenue,
      {
        ...fixture,
        grants: {
          ...fixture.grants,
          documents: [
            ...fixture.grants.documents.slice(0, 2),
            {
              ...invoiceGrant,
              id: "j",
              paths: [["state", "global", "status"]],
            },
          ],
        },
      },
      { driveId: "d" },
    );
    expect(filtered).toMatchObject({
      status: "ok",
      entries: [{ value: { totalMinor: "100" } }],
    });
    const accounts = defineIndex({
      name: "accounts",
      sources: {
        account: Customer,
        folder: from({ kind: "drive-folder", version: 1 }),
      },
      access: { scope: "drive", require: "read", traversal: "descendants" },
      query: ({ db }) =>
        db
          .selectFrom("account")
          .select("account.$id as id")
          .unionAll(db.selectFrom("folder").select("folder.nodeId as id")),
      key: ["id"],
    });
    const folders = await previewIndex(
      accounts,
      {
        sources: { account: base.sources.customer, folder: [] },
        membership: fixture.membership.filter(
          (edge) => edge.kind === "folder" || edge.id === "c",
        ),
        grants: { ...base.grants, documents: [customerGrant] },
      },
      { driveId: "d" },
    );
    expect(folders).toMatchObject({
      status: "ok",
      entries: [
        { arm: 0, key: ["c"] },
        { arm: 1, key: ["folder"] },
        { arm: 1, key: ["sub"] },
      ],
    });
  });

  it("reports normalized semantics without exposing opaque proofs, cursors or selector inputs", async () => {
    const result = await explainIndex(Todo.indexes.byCompletion, {
      prefix: [false],
      limit: 25,
      cursor: "secret-cursor",
    });
    expect(result).toMatchObject({
      kind: "powerhouse.index-explanation",
      formatVersion: 1,
      status: "ok",
      normalized: {
        prefix: [false],
        branch: "main",
        limit: 25,
        consistency: "eventual",
        failOnProjectionError: false,
      },
      host: { limits: "unresolved", strategy: "unresolved" },
    });
    expect(JSON.stringify(result)).not.toContain("secret-cursor");
    const report = await explainIndex(revenue, { driveId: "d" });
    if (report.status !== "ok") throw new Error("Expected an explanation");
    expect(report.normalized.consistency).toBe("complete");
    expect(report.steps.map((step) => step.operation)).toEqual([
      "admit",
      "authorize",
      "barrier",
      "predicates",
      "from",
      "innerJoin",
      "where",
      "reduce",
      "project",
      "bounds",
      "order",
      "page",
    ]);
    const controller = new AbortController();
    controller.abort();
    await expect(
      previewIndex(
        countries,
        base,
        { driveId: "d" },
        { signal: controller.signal },
      ),
    ).rejects.toThrow();
    await expect(
      explainIndex(countries, { driveId: "d", signal: controller.signal }),
    ).rejects.toThrow();
    expect(report.order.tieBreakers).toEqual([]);
  });
});
