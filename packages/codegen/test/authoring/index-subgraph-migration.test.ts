import { describe, expect, it } from "vitest";
import {
  inspectLegacyIndexSources,
  type LegacyIndexExport,
} from "../../src/codegen/subgraph-migration/index-inventory.js";

const file = "subgraphs/lists/index.ts";
const sdl = `type Row { id: String!, title: String! }
type ListQueries { lists(driveId: String!, limit: Int! = 25): [Row!]! }
type Query { todo: ListQueries! }`;

const lists = `import { defineIndexSubgraph as build } from "@powerhousedao/reactor-api";
import { parse } from "graphql";
const typeDefs = parse(\`${sdl}\`);
const definition = {
  name: "lists",
  typeDefs,
  index: (driveId, db) => db.queryNamespace(\`lists-\${driveId}\`),
  access: {
    scope: {drive: "driveId"},
    fields: { "ListQueries.lists": { rows: "document", column: "document_id" } },
  },
  resolvers: { Query: { todo: () => ({}) } },
  queries: {
    "ListQueries.lists": ({ args, db, restrict }) => {
      if (args.limit < 1 || args.limit > 100) throw new Error("Invalid limit");
      return restrict(db.selectFrom("lists"))
        .select(["document_id as id", "title"])
        .orderBy("title").orderBy("document_id").limit(args.limit).execute();
    },
  },
} as const;
export const Lists = build(definition);
`;

const inspect = (text: string) =>
  inspectLegacyIndexSources(new Map([[file, text]]))[0];

describe("legacy index inventory", () => {
  it("reads the factory inputs without evaluating project modules", () => {
    const source = inspect(lists + 'throw new Error("must not run");');
    expect(source.refusal).toBeUndefined();
    expect(source).toMatchObject({
      name: "lists",
      source: "./" + file,
      exports: ["Lists"],
      className: "Lists",
      namespace: "lists-{drive}",
      fields: [
        {
          coordinate: "ListQueries.lists",
          column: "document_id",
          drive: "driveId",
          rows: "document",
          query: {
            kind: "list",
            table: "lists",
            select: { id: "document_id", title: "title" },
            order: [
              { column: "title", direction: "asc" },
              { column: "document_id", direction: "asc" },
            ],
            limit: { argument: "limit", max: 100, error: "Invalid limit" },
          },
        },
      ],
    });
    expect(source.sdl).toContain("limit: Int! = 25");
    expect(source.fields[0].line).toBe(16);
  });

  it.each([
    ['selectFrom("lists")', "selectFrom(args.table)"],
    ['.orderBy("title")', '.orderBy(sql.raw("title"))'],
    ['.orderBy("title")', '.orderBy("title collate en")'],
    [
      '.select(["document_id as id", "title"])',
      '.innerJoin("x","x.id","lists.id").select(["id", "title"])',
    ],
    ["if (args.limit < 1", "if (args.limit < 0"],
    ['restrict(db.selectFrom("lists"))', 'db.selectFrom("lists")'],
    [
      'restrict(db.selectFrom("lists"))',
      'restrict(db.selectFrom("lists"), args.column)',
    ],
    ['.orderBy("title")', '.orderBy("other.title")'],
    ['.orderBy("title")', '.orderBy("title")?.orderBy("document_id")'],
    ["{ args, db, restrict }", "{ args, db, restrict, other = change() }"],
    [
      'return restrict(db.selectFrom("lists"))',
      'return (mutate(), restrict(db.selectFrom("lists")))',
    ],
  ])("refuses unchecked SQL or bounds in %s", (from, to) => {
    expect(inspect(lists.replace(from, to)).fields[0].query).toMatchObject({
      kind: "unknown",
      refused: true,
    });
  });

  it.each([
    ["todo: () => ({})", "todo: () => { checkUser(); return {}; }"],
    ["todo: () => ({})", "todo: () => (checkUser(), {})"],
    ["todo: () => ({})", "todo: (ctx = checkUser()) => ({})"],
    ['scope: {drive: "driveId"}', 'scope: {drive: "driveId", branch:"branch"}'],
    ['rows: "document"', 'rows:"document", public:true'],
  ])("will not discard logic from %s", (from, to) => {
    expect(inspect(lists.replace(from, to)).refusal).toBeTruthy();
  });

  it.each([
    'definition.access.scope.drive = "other";',
    'const alias = definition; delete alias.access.fields["ListQueries.lists"];',
    "Object.assign(definition.queries, newQueries);",
    "configure(definition);",
  ])("rejects a mutated or escaped configuration in %s", (mutation) => {
    const result = inspect(
      lists.replace("export const Lists", mutation + "\nexport const Lists"),
    );
    expect(result.refusal).toContain("immutable");
  });

  it("allows shared declarations to be replaced without treating an opaque definition as a declaration", () => {
    const shared = inspect(
      'export type { IndexQuery as Lookup } from "@powerhousedao/reactor-api";',
    );
    expect(shared).toMatchObject({
      declarationsOnly: true,
      exports: ["Lookup"],
    });
    const opaque = inspect(
      'import {defineIndexSubgraph as make} from "@powerhousedao/reactor-api"; export default make(configuration());',
    );
    expect(opaque.declarationsOnly).toBeUndefined();
    expect(opaque.refusal).toBeTruthy();
    expect(opaque.fields).toHaveLength(0);
  });

  it("tracks the value and type contracts of the package entry points", () => {
    const symbols = new Map<string, readonly LegacyIndexExport[]>();
    inspectLegacyIndexSources(
      new Map([
        [file, lists + "export type Response = { id: string };"],
        [
          "subgraphs/index.ts",
          'export { Lists as SavedLists, type Response } from "./lists/index.js";',
        ],
        ["index.ts", 'export * from "./subgraphs/index.js";'],
      ]),
      (path, items) => symbols.set(path, items),
    );
    expect(symbols.get("index.ts")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "SavedLists",
          value: true,
          target: { file, name: "Lists" },
        }),
        expect.objectContaining({ name: "Response", type: true, value: false }),
      ]),
    );
  });

  it("keeps an override and the original column distinct and never treats a folder marker as proof", () => {
    const source = inspect(
      lists
        .replace(
          'rows: "document"',
          'rows: "derived", passWhen: {column:"kind", equals:"folder"}',
        )
        .replace(
          'restrict(db.selectFrom("lists"))',
          'restrict(db.selectFrom("lists"), "accounts.account_id")',
        ),
    );
    expect(source.fields[0]).toMatchObject({
      rows: "derived",
      column: "accounts.account_id",
      declaredColumn: "document_id",
      passWhen: true,
    });
  });

  it("inventory includes exported types, compiled helper calls and bundled copies", () => {
    const files = new Map([
      ["subgraphs/index.ts", "export * from './lists/index.js';"],
      [file, lists],
      [
        "dist/index.js",
        "import * as api from '@powerhousedao/reactor-api'; export const Lists = api.defineIndexSubgraph({});",
      ],
      [
        "dist/index.d.ts",
        "export type { IndexAccess as Access } from '@powerhousedao/reactor-api';",
      ],
      [
        "dist/chunk.mjs",
        "export class X { static [Symbol.for('powerhouse.subgraph.index')] = true; }",
      ],
      ["test.ts", "export const description = 'defineIndexSubgraph';"],
    ]);
    expect(inspectLegacyIndexSources(files).map((s) => s.source)).toEqual([
      "./dist/chunk.mjs",
      "./dist/index.d.ts",
      "./dist/index.js",
      "./" + file,
    ]);
  });

  it("inspects each field of the original Mail fixture even when the handler only records builder calls", () => {
    const mail = inspect(`
      import {defineIndexSubgraph} from "@powerhousedao/reactor-api";
      import {parse} from "graphql";
      const typeDefs = parse(\`
        type Row { id: String! }
        type Query { mail: MailQueries! }
        type MailQueries { messages(driveId: String!, limit: Int): [Row!]!, accounts(driveId: String!): [Row!]!, version: String! }
      \`);
      const complete = {
        name: "mail", typeDefs, index: (driveId) => ({drive:driveId}),
        access: {scope:{drive:"driveId"}, fields:{
          "MailQueries.messages": {rows:"document" as const,column:"document_id"},
          "MailQueries.accounts": {rows:"derived" as const,column:"document_id",passWhen:{column:"kind",equals:"folder"}},
          "MailQueries.version": {public:true as const},
        }},
        resolvers: {Query:{mail:()=>({})}},
        queries: {
          "MailQueries.messages": ({db,args,restrict}) => ({db,args,q:restrict(builder())}),
          "MailQueries.accounts": ({restrict,access}) => ({q:restrict(builder(),"account_id"),access}),
          "MailQueries.version": ({restrict,access}) => ({q:restrict(builder()),access}),
        }
      };
      export const Mail = defineIndexSubgraph(complete);`);
    expect(mail.fields.map((field) => field.coordinate)).toEqual([
      "MailQueries.accounts",
      "MailQueries.messages",
      "MailQueries.version",
    ]);
    expect(mail.fields[0]).toMatchObject({
      passWhen: true,
      column: "account_id",
      query: { kind: "unknown", refused: false },
    });
    expect(mail.fields[2]).toMatchObject({
      rows: "public",
      query: { kind: "unknown" },
    });
  });
});
