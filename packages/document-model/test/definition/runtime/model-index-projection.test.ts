import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineDocumentModel,
  materialize,
  ph,
  projectModelIndex,
  validateModelIndex,
  type IndexHitOf,
  type IndexKeyOf,
} from "@powerhousedao/shared/definition";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const text = ph.String({ required: true });
const item = ph.object("TodoItem", {
  fields: {
    id: text,
    completed: ph.Boolean({ required: true }),
    title: text,
    note: ph.String(),
  },
});
const list = ph.list(ph.ref(item, { required: true }), { required: true });
const orders = ph.object("Order", { fields: { id: text, lines: list } });
const todo = defineDocumentModel({
  id: "test/todo",
  name: "Todo",
  extension: "todo",
  description: "",
  version: 2,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("TodoState", {
        fields: {
          title: ph.String(),
          todos: list,
          tags: ph.list(ph.String()),
          orders: ph.list(ph.ref(orders)),
          rank: ph.Int({ required: true }),
        },
      }),
      initialValue: {
        title: null,
        todos: [],
        tags: null,
        orders: null,
        rank: 0,
      },
    },
  },
});
const Todo = materialize(
  todo.version({
    modules: [],
    indexes: ({ doc, index, eb }) => {
      const { global } = doc.state;
      return {
        byTitle: index(global.title),
        byCompletion: index.each(global.todos, (t) => ({
          id: t.id,
          key: [t.completed, t.title],
        })),
        byText: index.each(global.todos, (t) => ({ key: [t.title] })),
        open: index.each(global.todos, (t) => ({
          id: t.id,
          key: [t.title],
          where: eb(t.completed, "=", false),
          include: { note: t.note, heading: global.title },
        })),
        nullable: index([global.title, global.rank]).order([
          { nulls: "first" },
          "desc",
        ]),
        tags: index.each(global.tags),
        byLine: index.each(global.orders, (order) =>
          index.each(order.lines, (line) => ({
            id: [order.id, line.id],
            key: [global.title, line.title],
            include: { done: line.completed },
          })),
        ),
        comparison: index.pairs(
          global.todos,
          global.orders,
          { maxPairs: 4 },
          (t, order) => ({ id: [t.id, order.id], key: [t.title, order.id] }),
        ),
        byVersion: index(doc.state.document.version),
      };
    },
  }),
);
const plans = Todo.indexes;
const todos = [
  { id: "b", completed: false, title: "Ship" },
  { id: "a", completed: false, title: "Ship", note: "" },
  { id: "c", completed: true, title: "Archive" },
];
const header = { id: "d1", branch: "main" };
const fixture = (global: unknown) => ({
  header,
  state: { document: { version: 2 }, global },
});
const root = { documentId: "d1", branch: "main" };

describe("atomic model projection", () => {
  it("keeps equal item keys separate and correlates predicates, keys and payloads", async () => {
    const doc = fixture({ title: "Release", todos });
    const expected = [
      { ...root, itemId: "a", key: [false, "Ship"] },
      { ...root, itemId: "b", key: [false, "Ship"] },
      { ...root, itemId: "c", key: [true, "Archive"] },
    ];
    await expect(projectModelIndex(plans.byCompletion, doc)).resolves.toEqual({
      entries: expected,
      skipped: [],
    });
    await expect(
      projectModelIndex(
        structuredClone(plans.byCompletion),
        fixture({ todos: [...todos].reverse() }),
      ),
    ).resolves.toEqual({ entries: expected, skipped: [] });
    await expect(projectModelIndex(plans.open, doc)).resolves.toEqual({
      entries: [
        {
          ...root,
          itemId: "a",
          key: ["Ship"],
          value: { note: "", heading: "Release" },
        },
        {
          ...root,
          itemId: "b",
          key: ["Ship"],
          value: { note: null, heading: "Release" },
        },
      ],
      skipped: [{ path: ["state", "global", "todos", 2], reason: "predicate" }],
    });
    await expect(projectModelIndex(plans.byText, doc)).resolves.toEqual({
      entries: [
        { ...root, key: ["Archive"] },
        { ...root, key: ["Ship"] },
      ],
      skipped: [
        { path: ["state", "global", "todos", 1], reason: "duplicate-set-key" },
      ],
    });
    expectTypeOf<IndexKeyOf<typeof plans.byCompletion>>().toEqualTypeOf<
      readonly [boolean, string]
    >();
    expectTypeOf<IndexKeyOf<typeof plans.nullable>>().toEqualTypeOf<
      readonly [string | null, number]
    >();
  });
  it("checks identities before filters and allows correction without changing the plan", async () => {
    const malformed = fixture({
      todos: [...todos, { ...todos[0], completed: true }],
    });
    await expect(
      projectModelIndex(plans.open, malformed),
    ).rejects.toMatchObject({
      code: "PH-DM-INDEX-IDENTITY",
      path: ["state", "global", "todos", 3, "id"],
      relatedPaths: [["state", "global", "todos", 0, "id"]],
    });
    malformed.state.global = { todos };
    expect(
      (await projectModelIndex(plans.open, malformed)).entries,
    ).toHaveLength(2);
    for (const id of [null, "", 1, undefined]) {
      await expect(
        projectModelIndex(
          plans.byCompletion,
          fixture({ todos: [{ ...todos[0], id }] }),
        ),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-IDENTITY" });
    }
  });
  it("keeps optional absence, null and falsy values distinct", async () => {
    for (const [global, reason] of [
      [{}, "missing-key"],
      [{ title: null }, "null-key"],
    ] as const) {
      await expect(
        projectModelIndex(plans.byTitle, fixture(global)),
      ).resolves.toEqual({
        entries: [],
        skipped: [{ path: ["state", "global", "title"], reason }],
      });
      expect(
        (
          await projectModelIndex(
            plans.nullable,
            fixture({ ...global, rank: 0 }),
          )
        ).entries,
      ).toEqual([{ ...root, key: [null, 0] }]);
    }
    expect(
      (await projectModelIndex(plans.byTitle, fixture({ title: "" }))).entries,
    ).toEqual([{ ...root, key: [""] }]);
    expect(
      (await projectModelIndex(plans.byVersion, fixture({}))).entries,
    ).toEqual([{ ...root, key: [2] }]);
    await expect(
      projectModelIndex(plans.tags, fixture({})),
    ).resolves.toMatchObject({
      entries: [],
      skipped: [{ reason: "empty-list" }],
    });
    await expect(
      projectModelIndex(plans.tags, fixture({ tags: ["", null, "", "yes"] })),
    ).resolves.toMatchObject({
      entries: [{ key: [""] }, { key: ["yes"] }],
      skipped: [{ reason: "null-item" }, { reason: "duplicate-set-key" }],
    });
  });
  it("validates selected fields, including rejected rows, while leaving unrelated siblings unread", async () => {
    await expect(
      projectModelIndex(
        plans.open,
        fixture({ todos: [{ id: "z", completed: true }] }),
      ),
    ).rejects.toMatchObject({
      code: "PH-DM-INDEX-INPUT",
      path: ["state", "global", "todos", 0, "title"],
    });
    const source = {
      title: "visible",
      get todos() {
        throw new Error("should not execute");
      },
    };
    expect(
      (await projectModelIndex(plans.byTitle, fixture(source))).entries[0].key,
    ).toEqual(["visible"]);
    await expect(
      projectModelIndex(plans.byCompletion, fixture(source)),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-INPUT" });
    for (const invalid of [
      fixture({ title: undefined }),
      fixture({ title: 1 }),
      fixture(null),
      { header, state: {} },
      {
        header: { ...header, documentType: "other" },
        state: { document: { version: 2 }, global: {} },
      },
    ]) {
      await expect(
        projectModelIndex(plans.byTitle, invalid as never),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-INPUT" });
    }
  });
  it("refuses fanout and oversized results without publishing a prefix", async () => {
    for (const limits of [
      { items: 2 },
      { rows: 2 },
      { bytes: 20 },
      { keyBytes: 2 },
    ]) {
      await expect(
        projectModelIndex(plans.byCompletion, fixture({ todos }), { limits }),
      ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
    }
    await expect(
      projectModelIndex(plans.tags, fixture({ tags: ["x", "x", "x"] }), {
        limits: { items: 2 },
      }),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
    await expect(
      projectModelIndex(plans.byTitle, fixture({ title: "x".repeat(65_536) })),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
  });
  it("binds each item to its own parent and validates parent IDs even for empty lists", async () => {
    const orders = [
      { id: "o2", lines: [todos[0]] },
      { id: "o1", lines: [todos[2]] },
    ];
    const doc = fixture({ title: "Release", orders, todos });
    expect(() => validateModelIndex(plans.byLine, Todo)).not.toThrow();
    expectTypeOf<IndexHitOf<typeof plans.byLine>["itemId"]>().toEqualTypeOf<
      readonly [string, string]
    >();
    expect((await projectModelIndex(plans.byLine, doc)).entries).toEqual([
      {
        ...root,
        itemId: ["o1", "c"],
        key: ["Release", "Archive"],
        value: { done: true },
      },
      {
        ...root,
        itemId: ["o2", "b"],
        key: ["Release", "Ship"],
        value: { done: false },
      },
    ]);
    await expect(
      projectModelIndex(
        plans.byLine,
        fixture({
          orders: [
            { id: "o", lines: [] },
            { id: "o", lines: [] },
          ],
        }),
      ),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-IDENTITY" });
    await expect(
      projectModelIndex(plans.comparison, doc),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-LIMIT" });
    const pairs = await projectModelIndex(
      plans.comparison,
      fixture({ todos: todos.slice(0, 2), orders }),
    );
    expect(pairs.entries.map((hit) => hit.itemId)).toEqual([
      ["a", "o1"],
      ["b", "o1"],
      ["a", "o2"],
      ["b", "o2"],
    ]);
    expect(
      diagnosticsOf(() =>
        todo.version({
          modules: [],
          indexes: ({ doc, index }) => ({
            bad: index.each(doc.state.global.todos, (a) =>
              index.each(doc.state.global.orders, (b) => ({
                key: [a.title],
                id: [a.id, b.id],
              })),
            ),
          }),
        }),
      )[0].code,
    ).toBe("PH-DM-INDEX-REFERENCE");
  });
});

it("requires an exhaustive union match and resolves explicit path segments", async () => {
  const Owner = ph.union("Owner", {
    members: [
      ph.object("Person", { fields: { name: text, first: text } }),
      ph.object("Team", { fields: { name: text, group: text } }),
    ],
  });
  const model = defineDocumentModel({
    name: "Assignment",
    id: "test/assignment",
    description: "",
    extension: "",
    version: 1,
    author: { name: "Test" },
    scopes: {
      global: {
        schema: ph.object("AssignmentState", {
          fields: { owner: ph.ref(Owner) },
        }),
        initialValue: { owner: null },
      },
    },
  });
  const result = materialize(
    model.version({
      modules: [],
      indexes: ({ doc, index }) => ({
        common: index(index.path(doc.state.global.owner, "name")),
        full: index.match(doc.state.global.owner, {
          Person: (p) => [p.first],
          Team: (t) => [t.group],
        }),
        people: index.match(doc.state.global.owner, {
          Person: (p) => [p.first],
          Team: () => null,
        }),
      }),
    }),
  );
  const doc = {
    header,
    state: {
      document: { version: 1 },
      global: { owner: { __typename: "Team", name: "Finance", group: "EU" } },
    },
  };
  expect(
    (await projectModelIndex(result.indexes.common, doc)).entries[0].key,
  ).toEqual(["Finance"]);
  expect(
    (await projectModelIndex(result.indexes.full, doc)).entries[0].key,
  ).toEqual(["EU"]);
  expect((await projectModelIndex(result.indexes.people, doc)).entries).toEqual(
    [],
  );
  expect(
    diagnosticsOf(() =>
      model.version({
        modules: [],
        indexes: ({ doc, index }) => ({
          bad: index.match(doc.state.global.owner, { Team: (t) => [t.group] }),
        }),
      }),
    )[0].code,
  ).toBe("PH-DM-INDEX-PATH");
});
