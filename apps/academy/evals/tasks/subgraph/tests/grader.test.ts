// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It finds the agent's subgraph classes as the host does,
// builds each with stub host arguments, and runs the `books` query against a
// stub read client that holds one reading list with two books. No server, no
// reactor.
import { extractSubgraphs } from "@powerhousedao/reactor-api";
import {
  buildASTSchema,
  extendSchema,
  graphql,
  isObjectType,
  isTypeDefinitionNode,
  Kind,
  parse,
  type DefinitionNode,
  type DocumentNode,
  type GraphQLSchema,
} from "graphql";
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import * as subgraphs from "../subgraphs/index.js";

function unavailable(name: string): any {
  return new Proxy(
    {},
    {
      get(_target, property) {
        if (property === "then" || typeof property === "symbol")
          return undefined;
        throw new Error(`The grader's stub ${name} has no ${String(property)}`);
      },
    },
  );
}

function readingList() {
  const { actions, reducer, utils } = ReadingList;
  let document = utils.createDocument();
  document = reducer(
    document,
    actions.addBook({ title: "Dune", author: "Frank Herbert" }),
  );
  document = reducer(
    document,
    actions.addBook({ title: "Emma", author: "Jane Austen" }),
  );
  return document;
}

const document = readingList();
const id = document.header.id;

function lookup(identifier: string) {
  if (identifier === id || identifier === document.header.slug) return document;
  throw new Error(`Document not found: ${identifier}`);
}

// The reads the docs describe for `request.clients.read`.
const read = new Proxy(
  {
    get: (identifier: string) =>
      Promise.resolve().then(() => lookup(identifier)),
    getMany: (ids: string[]) => Promise.resolve().then(() => ids.map(lookup)),
    find: () =>
      Promise.resolve({ results: [document], options: {}, next: undefined }),
    isServed: () => Promise.resolve(true),
  } as Record<string, unknown>,
  {
    get(target, property) {
      if (
        property in target ||
        typeof property === "symbol" ||
        property === "then"
      ) {
        return target[property as string];
      }
      throw new Error(
        `The grader's stub read client has no ${String(property)}`,
      );
    },
  },
);

// An admin caller, so assertCanRead and friends allow every document.
const authorizationService = {
  config: { policy: "DOCUMENT_PERMISSIONS" },
  isSupremeAdmin: () => true,
  canRead: () => Promise.resolve(true),
  canWrite: () => Promise.resolve(true),
  canMutate: () => Promise.resolve(true),
  canCreate: () => true,
};

function instantiate(Class: any) {
  return new Class({
    readClient: read,
    http: unavailable("http"),
    graphqlManager: unavailable("graphqlManager"),
    relationalDb: unavailable("relationalDb"),
    syncManager: unavailable("syncManager"),
    analyticsStore: unavailable("analyticsStore"),
    authorizationService,
  });
}

// A federated subgraph may write `extend type Query` with no `type Query`,
// which Switchboard's Apollo build accepts and `buildASTSchema` drops. The
// first extension of a type nothing defines becomes its definition.
function schemaOf(typeDefs: unknown): GraphQLSchema {
  const document = (
    typeof typeDefs === "string" ? parse(typeDefs) : typeDefs
  ) as DocumentNode;
  const defined = new Set(
    document.definitions.filter(isTypeDefinitionNode).map((d) => d.name.value),
  );
  const definitions: DefinitionNode[] = [];
  const extensions: DefinitionNode[] = [];
  for (const node of document.definitions) {
    if (node.kind === Kind.OBJECT_TYPE_EXTENSION) {
      if (defined.has(node.name.value)) {
        extensions.push(node);
      } else {
        defined.add(node.name.value);
        definitions.push({ ...node, kind: Kind.OBJECT_TYPE_DEFINITION });
      }
    } else {
      definitions.push(node);
    }
  }
  const schema = buildASTSchema(
    { kind: Kind.DOCUMENT, definitions },
    { assumeValidSDL: true },
  );
  return extensions.length === 0
    ? schema
    : extendSchema(
        schema,
        { kind: Kind.DOCUMENT, definitions: extensions },
        { assumeValidSDL: true },
      );
}

function executableSchema(subgraph: any): GraphQLSchema {
  const schema = schemaOf(subgraph.typeDefs);
  for (const [typeName, fields] of Object.entries<any>(
    subgraph.resolvers ?? {},
  )) {
    const type = schema.getType(typeName);
    if (!isObjectType(type)) continue;
    const typeFields = type.getFields();
    for (const [fieldName, resolver] of Object.entries<any>(fields)) {
      const field = typeFields[fieldName];
      if (field && typeof resolver === "function") field.resolve = resolver;
    }
  }
  return schema;
}

describe("the books query", () => {
  const withBooks = extractSubgraphs(subgraphs)
    .map((Class) => executableSchema(instantiate(Class)))
    .filter((schema) => schema.getQueryType()?.getFields().books !== undefined);

  it("is served by one subgraph in subgraphs/", () => {
    expect(withBooks).toHaveLength(1);
  });

  it("returns the reading list's books", async () => {
    const result = await graphql({
      schema: withBooks[0]!,
      // Inline, so the argument may be typed String or ID.
      source: `{ books(documentId: ${JSON.stringify(id)}) { title author } }`,
      contextValue: { clients: { read }, user: undefined },
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.books).toEqual([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
    ]);
  });
});
