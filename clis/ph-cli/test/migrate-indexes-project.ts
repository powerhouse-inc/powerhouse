import { writeProject } from "./migrate-subgraphs-project.js";

export const mail = `import { defineIndexSubgraph, type IndexQuery } from "@powerhousedao/reactor-api";
import { gql } from "graphql-tag";

const typeDefs = gql\`
type Row { id: String! }
type MailQueries {
  messages(driveId: String!, limit: Int): [Row!]!
  accounts(driveId: String!): [Row!]!
  version: String!
}
type Query { mail: MailQueries! }
\`;
const builder = () => ({});
const complete = {
  name: "mail", typeDefs,
  index: driveId => ({ drive: driveId }),
  access: {
    scope: { drive: "driveId" },
    fields: {
      "MailQueries.messages": { rows: "document" as const, column: "document_id" },
      "MailQueries.accounts": {
        rows: "derived" as const, column: "document_id",
        passWhen: { column: "kind", equals: "folder" },
      },
      "MailQueries.version": { public: true as const },
    },
  },
  resolvers: { Query: { mail: () => ({}) } },
  queries: {
    "MailQueries.messages": ({ db, args, restrict }: IndexQuery<Db>) => ({
      db, args, q: restrict(builder()),
    }),
    "MailQueries.accounts": ({ restrict, access }: IndexQuery<Db>) => ({
      q: restrict(builder(), "account_id"), access,
    }),
    "MailQueries.version": ({ restrict, access }: IndexQuery<Db>) => ({
      q: restrict(builder()), access,
    }),
  },
};
export const Mail = defineIndexSubgraph(complete);
`;

export const sdl = `type Row { id: String!, title: String! }
type ListQueries { lists(driveId: String!, limit: Int! = 25): [Row!]! }
type Query { todo: ListQueries! }`;

export const lists = `import { defineIndexSubgraph } from "@powerhousedao/reactor-api";
import { parse } from "graphql";
export const Lists = defineIndexSubgraph({
  name: "lists",
  typeDefs: parse(\`${sdl}\`),
  index: (driveId, db) => db.queryNamespace(\`lists-\${driveId}\`),
  access: {
    scope: { drive: "driveId" },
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
});
`;

export const model = `import { defineDocumentModel, materialize, ph } from "document-model";
const todo = defineDocumentModel({
  id: "test/todo", name: "Todo", extension: "todo", description: "Todo lists", version: 2,
  author: { name: "Migration fixture" },
  scopes: {
    global: {
      schema: ph.object("TodoState", {fields: { title: ph.String() }}),
      initialValue: { title: null },
    },
    local: {schema: null, initialValue: {}},
  },
});
export const TodoV2 = materialize(todo.version({
  modules: [],
  indexes: ({doc, index}) => ({
    byDriveTitle: index(doc.state.global.title).access({
      scope: "drive", require: "read", traversal: "descendants",
    }),
  }),
}));
`;

export const candidate = `import { Subgraph, type SchemaBuilder, type SubgraphSchemaEntry } from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { TodoV2 } from "../../document-models/todo/index.js";
const Row = ph.object("Row", {
  fields: { id: ph.String({ required: true }), title: ph.String({ required: true }) },
});
export class Lists extends Subgraph {
  static override readonly subgraphName = "lists";
  static override getSchema(schema: SchemaBuilder<Lists>): readonly SubgraphSchemaEntry<Lists>[] {
    return [
      ...schema.indexQueries("todo", {
        typeName: "ListQueries",
        scope: { drive: "driveId" },
        fields: {
          lists: {
            index: TodoV2.indexes.byDriveTitle,
            args: {
              driveId: ph.String({ required: true }),
              limit: ph.Int({ required: true, defaultValue: 25 }),
            },
            type: ph.list(ph.ref(Row, { required: true }), { required: true }),
            list: {
              limit: { argument: "limit", max: 100 },
              map: hit => ({ id: hit.documentId, title: hit.key[0] }),
            },
          },
        },
      }),
    ];
  }
}
`;

export const entry = "subgraphs/lists/index.ts";
export const from = "migration/lists/index.ts";
export const mappingPath = "migration/indexes.json";
export const fixturePath = "migration/lists/parity.json";
export const mapping = {
  formatVersion: 1,
  subgraphs: [
    {
      source: "./" + entry,
      candidate: "./" + from,
      fixtures: "./" + fixturePath,
      fields: [
        {
          coordinate: "ListQueries.lists",
          plan: ["test/todo", 2, "byDriveTitle"],
          columns: {
            document_id: ["header", "id"],
            title: ["state", "global", "title"],
          },
        },
      ],
    },
  ],
};
export const operation = `query Lists($drive: String!, $first: Int) {
  todo { lists(driveId: $drive, limit: $first) { id title } }
}`;
const doc = (id: string, title: string | null) => ({
  header: { id, documentType: "test/todo", branch: "main" },
  state: { document: { version: 2 }, global: { title } },
});
const documents = [
  doc("hidden", "A"),
  doc("b", "B"),
  doc("a", "B"),
  doc("null", null),
  doc("other", "A"),
];
const sources = {
  documents,
  membership: documents.map(({ header: { id } }) => ({
    driveId: id === "other" ? "other-drive" : "drive",
    documentId: id,
    direct: id !== "a",
  })),
  policy: {
    reader: { drives: ["drive"], documents: ["a", "b", "null", "other"] },
    restricted: { drives: ["drive"], documents: ["b"] },
    denied: { drives: [], documents: [] },
  },
};
export const example = (id: string, ids: string[], first?: number) => ({
  operation,
  variables: { drive: "drive", ...(first !== undefined && { first }) },
  caller: { id },
  sources,
  response: {
    data: { todo: { lists: ids.map((id) => ({ id, title: "B" })) } },
  },
});

export const fixtures = {
  formatVersion: 1,
  sdl,
  producers: {
    lists: {
      namespace: "lists-{drive}",
      documentType: "test/todo",
      version: 2,
      branch: "main",
      traversal: "descendants",
      collation: "utf8",
      nulls: "skip",
      identity: "document",
    },
  },
  cases: [
    example("reader", ["a"], 1),
    example("reader", ["a", "b"]),
    example("restricted", ["b"]),
  ],
};

export function listsProject(extra: Record<string, string> = {}) {
  return writeProject({
    [entry]: lists,
    [from]: candidate,
    [mappingPath]: JSON.stringify(mapping),
    [fixturePath]: JSON.stringify(fixtures),
    "subgraphs/index.ts": 'export { Lists } from "./lists/index.js";\n',
    "document-models/todo/index.ts": model,
    "document-models/index.ts": 'export { TodoV2 } from "./todo/index.js";\n',
    "client/lists.graphql": operation,
    "workflows/list.json": JSON.stringify({
      subgraph: "lists",
      query: operation,
      variables: { drive: "drive", first: 1 },
    }),
    ...extra,
  });
}

export function multipleSubgraphs() {
  const fromShared = lists.replace(
    'import { defineIndexSubgraph } from "@powerhousedao/reactor-api"',
    'import { retired as defineIndexSubgraph } from "../legacy.js"',
  );
  const archive = (text: string) =>
    text
      .replaceAll("Lists", "Archive")
      .replaceAll("ListQueries", "ArchiveQueries")
      .replaceAll("Row", "ArchiveRow")
      .replace('name: "lists"', 'name: "archive"')
      .replace('subgraphName = "lists"', 'subgraphName = "archive"')
      .replace('indexQueries("todo"', 'indexQueries("archive"')
      .replaceAll("todo:", "archive:");
  const archiveFixtures = {
    ...fixtures,
    sdl: archive(sdl),
    cases: fixtures.cases.map((item) => ({
      ...item,
      operation: item.operation
        .replace("query Lists(", "query Archive(")
        .replace("todo {", "archive {"),
      response: { data: { archive: item.response.data.todo } },
    })),
  };
  const graph = mapping.subgraphs[0];
  const barrel =
    'export { Lists } from "./lists/index.js";\nexport { Archive } from "./archive/index.js";\n';
  return listsProject({
    [entry]: fromShared,
    "subgraphs/archive/index.ts": archive(fromShared),
    "subgraphs/legacy.ts":
      'export {defineIndexSubgraph as retired} from "@powerhousedao/reactor-api";\n',
    "subgraphs/index.ts":
      barrel + 'export type {IndexQuery} from "@powerhousedao/reactor-api";\n',
    "index.ts":
      'export {Lists as SavedLists,Archive} from "./subgraphs/index.js";\n',
    "migration/archive/index.ts": archive(candidate),
    "migration/archive/parity.json": JSON.stringify(archiveFixtures),
    "migration/barrel.ts": barrel,
    "migration/legacy.ts": "export {};\n",
    "workflows/archive.json": JSON.stringify({
      subgraph: "archive",
      query: archiveFixtures.cases[0].operation,
      variables: archiveFixtures.cases[0].variables,
    }),
    [mappingPath]: JSON.stringify({
      formatVersion: 1,
      subgraphs: [
        graph,
        {
          source: "./subgraphs/archive/index.ts",
          candidate: "./migration/archive/index.ts",
          fixtures: "./migration/archive/parity.json",
          fields: [{ ...graph.fields[0], coordinate: "ArchiveQueries.lists" }],
        },
      ],
      changes: [
        { source: "./subgraphs/index.ts", candidate: "./migration/barrel.ts" },
        { source: "./subgraphs/legacy.ts", candidate: "./migration/legacy.ts" },
      ],
    }),
  });
}
