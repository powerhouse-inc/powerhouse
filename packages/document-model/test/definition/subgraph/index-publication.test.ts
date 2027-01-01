import {
  compileSubgraph,
  createSubgraphEntryBuilders,
  projectSubgraphGraphQL,
} from "@powerhousedao/shared/definition/subgraph/index";
import { ph } from "@powerhousedao/shared/definition/dsl/field";
import {
  sealIndexPlan,
  type IndexHandle,
} from "@powerhousedao/shared/definition/compiler/indexes/contract";
import {
  buildASTSchema,
  type DocumentNode,
  printSchema,
  validateSchema,
} from "graphql";
import { describe, expect, expectTypeOf, it } from "vitest";

const schema = createSubgraphEntryBuilders();
const risk = sealIndexPlan({
  formatVersion: 1,
  name: "byRiskLevel",
  documentType: "test/invoice",
  version: 1,
  source: "model",
  scope: "global",
  kind: "ordered",
  mode: "document",
  key: [
    {
      type: "test/invoice@1/RiskLevel",
      codec: "enum-v1",
      nullable: false,
      enumValues: ["HIGHER", "LOW"],
      nulls: "skip",
      direction: "asc",
    },
  ],
  include: {},
  dependencies: [],
});
const todo: IndexHandle<{
  documentId: string;
  branch: string;
  key: readonly [string];
}> = sealIndexPlan({
  formatVersion: 1,
  name: "byTitle",
  documentType: "test/todo",
  version: 2,
  source: "model",
  scope: "global",
  kind: "ordered",
  mode: "document",
  access: { scope: "drive", require: "read", traversal: "descendants" },
  key: [
    {
      type: "String",
      codec: "text-v1",
      nullable: false,
      nulls: "skip",
      direction: "asc",
    },
  ],
  include: {},
  dependencies: [],
});

const row = ph.object("Row", {
  fields: {
    id: ph.String({ required: true }),
    title: ph.String({ required: true }),
  },
});
const rows = ph.list(ph.ref(row, { required: true }), { required: true });
const driveId = ph.String({ required: true });

describe("indexQueries", () => {
  it("emits typed tuples and one control enum shared by all fields", () => {
    const build = (key = "level") =>
      compileSubgraph({
        name: "risk",
        entries: [
          schema.query("ping", { type: ph.Boolean(), resolve: () => true }),
          ...schema.indexQueries("risk", {
            typeName: "RiskQueries",
            fields: {
              risky: { index: risk, keyNames: [key] },
              other: { index: risk, audience: "finance" },
              version: { public: true, constant: "1" },
            },
          }),
        ],
      });
    const { definition, diagnostics, bindings } = build();
    expect(diagnostics).toEqual([]);
    if (!definition) throw new Error("Expected a definition");
    expect(definition.formatVersion).toBe(2);
    expect(definition.entries[0].access).toEqual({ kind: "manual" });
    expect(definition.entries[1].access).toEqual({
      kind: "index",
      role: "container",
      binding: "Query.risk",
    });
    expect(definition.indexBindings?.["RiskQueries.risky"]).toMatchObject({
      plan: ["test/invoice", 1, "byRiskLevel"],
      planDigest: risk.planDigest,
      keyNames: ["level"],
    });
    expect(bindings.get("RiskQueries.risky")?.kind).toBe("index");
    expect(build().definition?.publicationSignature).toBe(
      definition.publicationSignature,
    );
    expect(build("risk").definition?.publicationSignature).not.toBe(
      definition.publicationSignature,
    );
    const executable = buildASTSchema(
      projectSubgraphGraphQL(definition) as unknown as DocumentNode,
    );
    expect(validateSchema(executable)).toEqual([]);
    const sdl = printSchema(executable);
    expect(sdl).toContain("enum RiskQueries_risky_Enum_RiskLevel");
    expect(sdl).toContain("level: RiskQueries_risky_Enum_RiskLevel!");
    expect(sdl).toContain("range: RiskQueries_risky_Range");
    expect(sdl).toContain("results: [RiskQueries_risky_Hit!]!");
    expect(sdl.match(/enum IndexCoverage/g)).toHaveLength(1);
  });

  it("infers hits and rows for a checked list and preserves argument defaults", () => {
    const entries = schema.indexQueries("todo", {
      typeName: "ListQueries",
      scope: { drive: "driveId" },
      fields: {
        lists: {
          index: todo,
          args: {
            driveId,
            limit: ph.Int({ required: true, defaultValue: 25 }),
          },
          type: rows,
          list: {
            limit: { argument: "limit", max: 100 },
            map: (hit) => {
              expectTypeOf(hit.documentId).toEqualTypeOf<string>();
              expectTypeOf(hit.key).toEqualTypeOf<readonly [string]>();
              return { id: hit.documentId, title: hit.key[0] };
            },
          },
        },
        version: { public: true, constant: "1" },
      },
    });
    const { definition, diagnostics } = compileSubgraph({
      name: "lists",
      entries,
    });
    expect(diagnostics).toEqual([]);
    expect(definition?.indexBindings?.["ListQueries.lists"]).toMatchObject({
      scope: { driveId: "driveId" },
      list: { limit: { argument: "limit", max: 100 } },
    });
    const sdl = printSchema(
      buildASTSchema(
        projectSubgraphGraphQL(definition!) as unknown as DocumentNode,
      ),
    );
    expect(sdl).toContain("lists(driveId: String!, limit: Int! = 25): [Row!]!");
  });

  it.each([
    { index: risk, scope: { drive: "driveId" } },
    { index: risk, scope: null },
    { index: todo, scope: { drive: "driveId", sources: null } },
    { index: todo },
    { index: risk, keyNames: [] },
    { index: risk, keyNames: ["__forbidden"] },
    { index: { ...risk, name: "edited" } },
    { index: risk, public: true, constant: "leak" },
    {
      index: todo,
      scope: { drive: "driveId" },
      args: { driveId, limit: ph.Int() },
      type: rows,
      list: { limit: { argument: "limit", max: 100 }, map: () => ({}) },
    },
    {
      index: todo,
      scope: { drive: "driveId" },
      args: { driveId, unused: ph.Int() },
      type: rows,
      list: { limit: { all: true, max: 100 }, map: () => ({}) },
    },
  ])("rejects an invalid publication %o", (field) => {
    const entries = schema.indexQueries("risk", {
      typeName: "RiskQueries",
      fields: { risky: field },
    } as never);
    const result = compileSubgraph({ name: "risk", entries });
    expect(result.definition).toBeUndefined();
    expect(result.diagnostics.map((d) => d.code)).toContain(
      "PH-DM-INDEX-PUBLICATION",
    );
  });
});

it("rejects statically incompatible list projections", () => {
  const entries = schema.indexQueries("todo", {
    typeName: "ListQueries",
    scope: { drive: "driveId" },
    fields: {
      lists: {
        index: todo,
        args: { driveId },
        type: rows,
        list: {
          limit: { all: true, max: 5 },
          // @ts-expect-error title is a string on the published row.
          map: (hit) => ({ id: hit.documentId, title: 42 }),
        },
      },
    },
  });
  expect(compileSubgraph({ name: "todo", entries }).definition).toBeUndefined();
});

it("cannot discard a managed entry while retaining its siblings", () => {
  const entries = schema.indexQueries("risk", {
    typeName: "RiskQueries",
    fields: { first: { index: risk }, second: { index: risk } },
  });
  const result = compileSubgraph({
    name: "risk",
    entries: entries.slice(0, 2),
  });
  expect(result.definition).toBeUndefined();
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: "PH-DM-INDEX-PUBLICATION" }),
  );
});

it("records pure hit projections with the same identity after a mapper parameter rename", () => {
  const build = (
    map: (hit: { documentId: string; key: readonly [string] }) => {
      id: string;
      title: string;
    },
  ) => {
    const entries = schema.indexQueries("todo", {
      typeName: "ListQueries",
      scope: { drive: "driveId" },
      fields: {
        lists: {
          index: todo,
          type: rows,
          args: { driveId },
          list: { limit: { all: true, max: 50 }, map },
        },
      },
    });
    return compileSubgraph({ name: "lists", entries });
  };
  const result = build((hit) => ({ id: hit.documentId, title: hit.key[0] }));
  const signature = result.definition?.publicationSignature;
  expect(signature).toBeDefined();
  expect(result.definition?.indexBindings?.["ListQueries.lists"]).toMatchObject(
    {
      list: { projection: { id: ["documentId"], title: ["key", 0] } },
    },
  );
  expect(
    build((other) => ({ id: other.documentId, title: other.key[0] })).definition
      ?.publicationSignature,
  ).toBe(signature);
  expect(
    build((other) => ({ id: other.key[0], title: other.documentId })).definition
      ?.publicationSignature,
  ).not.toBe(signature);
  for (const mapping of [
    (hit: { documentId: string }) => ({
      id: hit.documentId,
      title: "external",
    }),
    (hit: { documentId: string }) => ({
      id: hit.documentId,
      title: hit.documentId,
      extra: hit.documentId,
    }),
    (hit: { documentId: string }) => ({
      id: hit.documentId,
      title: hit.documentId.toUpperCase(),
    }),
  ]) {
    expect(build(mapping).diagnostics).toContainEqual(
      expect.objectContaining({ code: "PH-DM-INDEX-PUBLICATION" }),
    );
  }
});

it("uses distinct hit types for union arms and never exposes a folder document ID", () => {
  const mix = sealIndexPlan({
    formatVersion: 1,
    source: "package",
    kind: "ordered",
    mode: "union",
    scope: "global",
    name: "mixed",
    key: [
      {
        name: "id",
        type: "String",
        codec: "text-v1",
        nullable: false,
        direction: "asc",
        nulls: "skip",
      },
    ],
    include: {},
    dependencies: [],
    arms: [
      { mode: "row" },
      { mode: "group" },
      { mode: "folder" },
      { mode: "folder" },
    ],
  });
  const { definition, diagnostics } = compileSubgraph({
    name: "mail",
    entries: schema.indexQueries("mail", {
      typeName: "MailQueries",
      fields: { mixed: { index: mix } },
    }),
  });
  expect(diagnostics).toEqual([]);
  const executable = buildASTSchema(
    projectSubgraphGraphQL(definition!) as unknown as DocumentNode,
  );
  expect(validateSchema(executable)).toEqual([]);
  const sdl = printSchema(executable);
  expect(sdl).toContain(
    "union MailQueries_mixed_Hit = MailQueries_mixed_Hit_0 | MailQueries_mixed_Hit_1 | MailQueries_mixed_Hit_2",
  );
  expect(sdl).toContain(
    "type MailQueries_mixed_Hit_2 {\n  branch: String!\n  arm: Int!",
  );
  expect(sdl).toContain("type MailQueries_mixed_Hit_1 {\n  arm: Int!");
  expect(definition?.indexBindings?.["MailQueries.mixed"]).toMatchObject({
    armTypes: [
      "MailQueries_mixed_Hit_0",
      "MailQueries_mixed_Hit_1",
      "MailQueries_mixed_Hit_2",
      "MailQueries_mixed_Hit_2",
    ],
  });
});

it("omits empty tuples from aggregate results and validates list parameter defaults", () => {
  const aggregate = sealIndexPlan({
    formatVersion: 1,
    source: "package",
    kind: "ordered",
    mode: "group",
    scope: "global",
    name: "totals",
    key: [],
    include: {
      count: { type: "integerString", codec: "bigint-v1", nullable: false },
    },
    parameters: {
      statuses: {
        type: "String",
        codec: "text-v1",
        nullable: false,
        required: false,
        maxItems: 5,
        default: ["open"],
      },
    },
    dependencies: [],
  });
  const { definition, diagnostics } = compileSubgraph({
    name: "billing",
    entries: schema.indexQueries("billing", {
      typeName: "BillingQueries",
      fields: { totals: { index: aggregate } },
    }),
  });
  expect(diagnostics).toEqual([]);
  const executable = buildASTSchema(
    projectSubgraphGraphQL(definition!) as unknown as DocumentNode,
  );
  expect(validateSchema(executable)).toEqual([]);
  const sdl = printSchema(executable);
  expect(sdl).toContain('statuses: [String!] = ["open"]');
  expect(sdl).not.toContain("documentId");
  expect(sdl).not.toContain("eq:");
  expect(sdl).not.toContain("_Key");
});
