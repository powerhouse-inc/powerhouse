import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineDocumentModel,
  materialize,
  ph,
  type IndexArgsOf,
  type IndexHitOf,
  type IndexKeyOf,
} from "@powerhousedao/shared/definition";
import {
  defineIndex,
  evaluatePackageIndex,
  from,
  projectIndexSource,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import {
  Customer,
  Invoice,
  Line,
  customer,
  doc,
  invoice,
  line,
  rows,
} from "./fixtures.js";

const item = ph.object("TodoItem", {
  fields: {
    id: ph.String({ required: true }),
    completed: ph.Boolean({ required: true }),
    title: ph.String({ required: true }),
  },
});
const todo = ph.object("TodoState", {
  fields: {
    todos: ph.list(ph.ref(item, { required: true }), { required: true }),
  },
});
function todoVersion<const V extends number>(version: V) {
  const context = defineDocumentModel({
    name: "Todo",
    id: "test/todo",
    version,
    extension: "todo",
    author: { name: "Powerhouse" },
    description: "",
    scopes: { global: { schema: todo, initialValue: { todos: [] } } },
  });
  return materialize(
    context.version({
      modules: [],
      indexes: ({ doc, index }) => ({
        byCompletion: index.each(doc.state.global.todos, (t) => ({
          id: t.id,
          key: [t.completed, t.title],
        })),
      }),
    }),
  );
}
const TodoV1 = todoVersion(1);
const TodoV2 = todoVersion(2);

describe("composed index contracts", () => {
  it("pins upstream index digests and preserves item identities across version arms", async () => {
    const titles = defineIndex({
      name: "todosByItemTitle",
      sources: {
        v1: from(TodoV1.indexes.byCompletion, (hit) => ({
          title: hit.key[1],
          completed: hit.key[0],
        })),
        v2: from(TodoV2.indexes.byCompletion, (hit) => ({
          title: hit.key[1],
          completed: hit.key[0],
        })),
      },
      query: ({ db }) =>
        db
          .selectFrom("v1")
          .select(["v1.title", "v1.completed"])
          .unionAll(db.selectFrom("v2").select(["v2.title", "v2.completed"])),
      key: ["title", "completed"],
    });
    expectTypeOf<IndexHitOf<typeof titles>["arm"]>().toEqualTypeOf<0 | 1>();
    expectTypeOf<IndexHitOf<typeof titles>["itemId"]>().toEqualTypeOf<string>();
    expectTypeOf<IndexKeyOf<typeof titles>>().toEqualTypeOf<
      readonly [string, boolean]
    >();
    validatePackageIndex(JSON.parse(JSON.stringify(titles)), [TodoV1, TodoV2]);
    expect(titles.dependencies[0].index?.planDigest).toBe(
      TodoV1.indexes.byCompletion.planDigest,
    );
    const todos = (ids: string[]) => ({
      todos: ids.map((id) => ({ title: "Ship", completed: false, id })),
    });
    const a = doc("d0", todos(["x"]));
    const b = doc("d1", todos(["b", "a"]), 2);
    const input = await rows(titles, { v1: [a, b], v2: [a, b] });
    const hits = evaluatePackageIndex(titles, input);
    expect(hits.map((h) => [h.arm, h.itemId, h.documentId])).toEqual([
      [0, "x", "d0"],
      [1, "a", "d1"],
      [1, "b", "d1"],
    ]);
    const upgraded = doc("d0", todos(["x"]), 2);
    const changed = await rows(titles, {
      v1: [upgraded, b],
      v2: [upgraded, b],
    });
    expect(evaluatePackageIndex(titles, changed).map((h) => h.arm)).toEqual([
      1, 1, 1,
    ]);
    await expect(
      projectIndexSource(titles, "v2", doc("d", todos(["x", "x"]), 2)),
    ).rejects.toThrow();
  });

  it("keeps selected document and item IDs separate from a derived union's grain", async () => {
    const counts = defineIndex({
      name: "counts",
      sources: {
        v1: from(TodoV1.indexes.byCompletion, (hit) => ({ title: hit.key[1] })),
        v2: from(TodoV2.indexes.byCompletion, (hit) => ({ title: hit.key[1] })),
      },
      query: ({ db }) =>
        db
          .selectFrom(
            db
              .selectFrom("v1")
              .select(["v1.$id", "v1.$itemId"])
              .unionAll(db.selectFrom("v2").select(["v2.$id", "v2.$itemId"]))
              .as("items"),
          )
          .select((eb) => [
            eb.fn.count("items.$id").distinct().as("documents"),
            eb.fn.count("items.$itemId").distinct().as("items"),
          ]),
      key: [],
      grain: {
        arms: [
          ["v1.$id", "v1.$itemId"],
          ["v2.$id", "v2.$itemId"],
        ],
      },
    });
    const todo = (id: string) => ({ id, title: "Ship", completed: false });
    const input = await rows(counts, {
      v1: [doc("d0", { todos: [todo("a"), todo("b")] })],
      v2: [doc("d1", { todos: [todo("c")] }, 2)],
    });
    expect(evaluatePackageIndex(counts, input)).toEqual([
      { key: [], value: { documents: "2", items: "3" } },
    ]);
  });

  it("maps renamed fields and pins only the requested versions in a family binding", async () => {
    const model = defineDocumentModel({
      id: "test/customer",
      name: "Customer",
      version: 2,
      extension: "test",
      author: { name: "Powerhouse" },
      description: "",
      scopes: {
        global: {
          schema: ph.object("CustomerState", {
            fields: { region: ph.String({ required: true }) },
          }),
          initialValue: { region: "" },
        },
      },
    });
    const V2 = materialize(model.version({ modules: [] }));
    const countries = defineIndex({
      name: "countries",
      sources: {
        c: from([Customer, V2], {
          1: ({ doc }) => ({ country: doc.state.global.country }),
          2: ({ doc }) => ({ country: doc.state.global.region }),
        }),
      },
      query: ({ db }) => db.selectFrom("c").select("c.country"),
      key: ["country"],
    });
    expectTypeOf<IndexKeyOf<typeof countries>>().toEqualTypeOf<
      readonly [string]
    >();
    expect(countries.dependencies.map((d) => d.version)).toEqual([1, 2]);
    const input = await rows(countries, {
      c: [
        customer("x", "Acme"),
        doc("y", { region: "ES" }, 2),
        doc("z", { region: "US" }, 3),
      ],
    });
    expect(evaluatePackageIndex(countries, input).map((h) => h.key)).toEqual([
      ["DE"],
      ["ES"],
    ]);
  });

  it("preserves empty and hidden union arms and distinct values without a representative ID", async () => {
    const directory = defineIndex({
      name: "directory",
      sources: { a: Customer, b: Customer, c: Customer },
      query: ({ db }) =>
        db
          .selectFrom("a")
          .select("a.name")
          .unionAll(db.selectFrom("b").select("b.name"))
          .unionAll(db.selectFrom("c").select("c.name")),
      key: ["name"],
    });
    expectTypeOf<IndexHitOf<typeof directory>["arm"]>().toEqualTypeOf<
      0 | 1 | 2
    >();
    expectTypeOf<
      IndexHitOf<typeof directory>["documentId"]
    >().toEqualTypeOf<string>();
    const names = defineIndex({
      name: "names",
      sources: { a: Customer, b: Customer },
      query: ({ db }) =>
        db
          .selectFrom("a")
          .select("a.name")
          .union(db.selectFrom("b").select("b.name")),
      key: ["name"],
    });
    const a = customer("z", "Acme"),
      b = customer("b", "Acme");
    const visible = await rows(directory, { a: [a], b: [], c: [b] });
    expect(evaluatePackageIndex(directory, visible).map((h) => h.arm)).toEqual([
      0, 2,
    ]);
    for (const left of [[], [a]]) {
      const input = await rows(names, { a: left, b: [b] });
      expect(evaluatePackageIndex(names, input)).toEqual([{ key: ["Acme"] }]);
    }
    expect(evaluatePackageIndex(names, { a: [], b: [] })).toEqual([]);
    expect(() => evaluatePackageIndex(names, { a: [] })).toThrow(
      expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
    );
  });

  it("deduplicates branch-aware structural rows and never manufactures a document ID", async () => {
    const accounts = defineIndex({
      name: "accounts",
      access: { scope: "drive", require: "read", traversal: "descendants" },
      sources: {
        account: Customer,
        folder: from({ kind: "drive-folder", version: 1 }),
      },
      query: ({ db }) =>
        db
          .selectFrom("account")
          .select("account.$id as id")
          .unionAll(db.selectFrom("folder").select("folder.nodeId as id")),
      key: ["id"],
    });
    const account = await projectIndexSource(
      accounts,
      "account",
      customer("f", "Name"),
    );
    const folder = {
      documentId: "drive",
      branch: "main",
      columns: { nodeId: "f" },
    };
    expect(
      evaluatePackageIndex(accounts, { account, folder: [folder, folder] }),
    ).toEqual([
      { arm: 0, key: ["f"], documentId: "f", branch: "main" },
      { arm: 1, key: ["f"], branch: "main" },
    ]);
    await expect(
      projectIndexSource(accounts, "folder", doc("f", { nodeId: "f" })),
    ).rejects.toThrow();
  });

  it("resolves nested correlated existence against visible sources only", async () => {
    const noActive = defineIndex({
      name: "withoutActiveLines",
      sources: { customer: Customer, invoice: Invoice, line: Line },
      query: ({ db }) =>
        db
          .selectFrom("customer")
          .where((eb) =>
            eb.not(
              eb.exists(
                eb
                  .selectFrom("invoice")
                  .whereRef("invoice.customerId", "=", "customer.$id")
                  .where((sub) =>
                    sub.exists(
                      sub
                        .selectFrom("line")
                        .whereRef("line.invoiceId", "=", "invoice.$id")
                        .where("line.active", "=", true),
                    ),
                  ),
              ),
            ),
          )
          .select("customer.name"),
      key: ["name"],
    });
    const input = await rows(noActive, {
      customer: [customer("c", "Acme")],
      invoice: [invoice("i", 100)],
      line: [line("a", 40, true)],
    });
    expect(noActive.requiresStrict).toBe(true);
    expect(evaluatePackageIndex(noActive, input)).toEqual([]);
    expect(evaluatePackageIndex(noActive, { ...input, line: [] })).toEqual([
      { key: ["Acme"], branch: "main", documentId: "c" },
    ]);
  });

  it("checks visible cardinality after applying the join predicate", async () => {
    const one = defineIndex({
      name: "oneLine",
      sources: { invoice: Invoice, line: Line },
      cardinality: { line: "one" },
      query: ({ db }) =>
        db
          .selectFrom("invoice")
          .innerJoin("line", (join) =>
            join
              .onRef("invoice.$id", "=", "line.invoiceId")
              .on("line.active", "=", true),
          )
          .select("line.amountMinor"),
      key: ["amountMinor"],
    });
    const input = await rows(one, {
      invoice: [invoice("i", 100)],
      line: [line("a", 10, true), line("b", 10, false), line("c", 20, true)],
    });
    expect(() => evaluatePackageIndex(one, input)).toThrow(
      expect.objectContaining({ code: "INDEX_EVALUATION_FAILED" }),
    );
    expect(
      evaluatePackageIndex(one, { ...input, line: input.line.slice(0, 2) }),
    ).toEqual([{ key: [10], documentId: "i", branch: "main" }]);
  });

  it("evaluates existence over a derived union using the authorized aggregate inputs", async () => {
    for (const execution of ["query", "materialized"] as const) {
      const activity = defineIndex({
        name: "customerActivity",
        execution,
        sources: { invoice: Invoice, credit: Invoice, customer: Customer },
        query: ({ db }) =>
          db
            .selectFrom(
              db
                .selectFrom("invoice")
                .select(["invoice.customerId", "invoice.total"])
                .unionAll(
                  db
                    .selectFrom("credit")
                    .select(["credit.customerId", "credit.total"]),
                )
                .as("movement"),
            )
            .where((eb) =>
              eb.exists(
                eb
                  .selectFrom("customer")
                  .whereRef("customer.$id", "=", "movement.customerId"),
              ),
            )
            .select((eb) => eb.fn.sum("movement.total").as("total")),
        key: [],
      });
      const input = await rows(activity, {
        invoice: [
          invoice("a", 100),
          invoice("b", 900, { customerId: "hidden" }),
        ],
        credit: [invoice("c", 40)],
        customer: [customer("c", "Acme")],
      });
      expect(evaluatePackageIndex(activity, input)).toEqual([
        { key: [], value: { total: "140" } },
      ]);
      expect(
        evaluatePackageIndex(activity, { ...input, customer: [] }),
      ).toEqual([{ key: [], value: { total: null } }]);
    }
  });

  it("distinguishes omitted, defaulted and explicitly empty lists", async () => {
    const plan = defineIndex({
      name: "byState",
      sources: { i: Invoice },
      parameters: {
        states: {
          list: ph.String({ required: true }),
          maxItems: 2,
          defaultValue: ["OPEN"],
        },
      },
      query: ({ db, params }) =>
        db
          .selectFrom("i")
          .where("i.status", "in", params.states)
          .select("i.status"),
      key: ["status"],
    });
    expectTypeOf<IndexArgsOf<typeof plan>>().toMatchTypeOf<{
      params?: { states?: readonly string[] };
    }>();
    const input = await rows(plan, {
      i: [invoice("x", 1), invoice("y", 2, { status: "CLOSED" })],
    });
    expect(evaluatePackageIndex(plan, input).map((hit) => hit.key)).toEqual([
      ["OPEN"],
    ]);
    expect(
      evaluatePackageIndex(plan, input, { params: { states: [] } }),
    ).toEqual([]);
    expect(
      evaluatePackageIndex(plan, input, { params: { states: ["CLOSED"] } }).map(
        (hit) => hit.key,
      ),
    ).toEqual([["CLOSED"]]);
  });

  it("applies an optional list descriptor to both the list and its members", async () => {
    const plan = defineIndex({
      name: "byStates",
      sources: { i: Invoice },
      parameters: { states: { list: ph.String(), maxItems: 2 } },
      query: ({ db, params }) =>
        db
          .selectFrom("i")
          .where("i.status", "in", params.states)
          .select("i.status"),
      key: ["status"],
    });
    expectTypeOf<IndexArgsOf<typeof plan>["params"]>().toEqualTypeOf<
      { states?: readonly (string | null)[] | null } | undefined
    >();
    const input = await rows(plan, { i: [invoice("x", 1)] });
    for (const states of [null, [null]]) {
      expect(evaluatePackageIndex(plan, input, { params: { states } })).toEqual(
        [],
      );
    }
    expect(
      evaluatePackageIndex(plan, input, {
        params: { states: [null, "OPEN"] },
      }).map((hit) => hit.key),
    ).toEqual([["OPEN"]]);
  });

  it("normalizes bounded list parameters and defaults", async () => {
    const statuses = defineIndex({
      name: "byStatuses",
      sources: { i: Invoice },
      parameters: {
        states: { list: ph.String({ required: true }), maxItems: 2 },
        minimum: ph.Int({ required: true, defaultValue: 2 }),
      },
      query: ({ db, params }) =>
        db
          .selectFrom("i")
          .where("i.status", "in", params.states)
          .where("i.total", ">=", params.minimum)
          .select("i.total"),
      key: ["total"],
    });
    expectTypeOf<IndexArgsOf<typeof statuses>["params"]>().toEqualTypeOf<{
      states: readonly string[];
      minimum?: number;
    }>();
    const input = await rows(statuses, {
      i: [invoice("x", 1), invoice("y", 2)],
    });
    expect(
      evaluatePackageIndex(statuses, input, {
        params: { states: ["OPEN"] },
      }).map((h) => h.key),
    ).toEqual([[2]]);
    expect(
      evaluatePackageIndex(statuses, input, { params: { states: [] } }),
    ).toEqual([]);
    expect(() =>
      evaluatePackageIndex(statuses, input, {
        params: { states: ["OPEN", "CLOSED", "OTHER"] },
      }),
    ).toThrow(expect.objectContaining({ code: "INDEX_INVALID_QUERY" }));
  });
});
