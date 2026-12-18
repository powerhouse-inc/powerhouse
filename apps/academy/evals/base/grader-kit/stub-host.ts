// Stub host for subgraphs: a read client that holds the given documents, an
// admin caller for the assertCan* methods, and the constructor arguments a
// subgraph gets from Switchboard. Anything else the subgraph reaches for
// throws, naming what it reached for. No server, no reactor.
import {
  buildASTSchema,
  extendSchema,
  isObjectType,
  isTypeDefinitionNode,
  Kind,
  parse,
  specifiedScalarTypes,
  visit,
  type DefinitionNode,
  type DocumentNode,
  type GraphQLSchema,
} from "graphql";
import type { PHDocument } from "document-model";

/** An object whose every property throws, for host parts the grader leaves out. */
export function unavailable(name: string): any {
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

/**
 * The reads the docs describe for `request.clients.read` and a processor's
 * `module.read`, over these documents. `more` adds reads a host can answer.
 */
export function stubReadClient(
  documents: PHDocument[],
  more: Record<string, unknown> = {},
) {
  const lookup = (identifier: string) => {
    const document = documents.find(
      ({ header }) => header.id === identifier || header.slug === identifier,
    );
    if (!document) throw new Error(`Document not found: ${identifier}`);
    return document;
  };
  return new Proxy(
    {
      get: (identifier: string) =>
        Promise.resolve().then(() => lookup(identifier)),
      getMany: (ids: string[]) => Promise.resolve().then(() => ids.map(lookup)),
      resolveIdOrSlug: (identifier: string) =>
        Promise.resolve().then(() => lookup(identifier).header.id),
      find: () =>
        Promise.resolve({ results: documents, options: {}, next: undefined }),
      isServed: () => Promise.resolve(true),
      ...more,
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
}

/** An admin caller, so assertCanRead and friends allow every document. */
export const adminAuthorization = {
  config: { policy: "DOCUMENT_PERMISSIONS" },
  isSupremeAdmin: () => true,
  canRead: () => Promise.resolve(true),
  canWrite: () => Promise.resolve(true),
  canMutate: () => Promise.resolve(true),
  canCreate: () => true,
};

/** Builds a subgraph class as Switchboard does, with the stub host. */
export function instantiateSubgraph(Class: any, read: unknown) {
  return new Class({
    readClient: read,
    http: unavailable("http"),
    graphqlManager: unavailable("graphqlManager"),
    relationalDb: unavailable("relationalDb"),
    syncManager: unavailable("syncManager"),
    analyticsStore: unavailable("analyticsStore"),
    authorizationService: adminAuthorization,
  });
}

// A federated subgraph may write `extend type Query` with no `type Query`,
// which Switchboard's Apollo build accepts and `buildASTSchema` drops. The
// first extension of a type nothing defines becomes its definition. Switchboard
// also puts its scalars, such as OID, before every subgraph's typeDefs, so a
// type the subgraph uses without defining it becomes a scalar.
function schemaOf(typeDefs: unknown): GraphQLSchema {
  const document = (
    typeof typeDefs === "string" ? parse(typeDefs) : typeDefs
  ) as DocumentNode;
  const defined = new Set(
    document.definitions.filter(isTypeDefinitionNode).map((d) => d.name.value),
  );
  const definitions: DefinitionNode[] = [];
  const extensions: DefinitionNode[] = [];
  const builtIn = new Set(specifiedScalarTypes.map((type) => type.name));
  const used = new Set<string>();
  visit(document, {
    NamedType: (node) => {
      used.add(node.name.value);
    },
  });
  const declared = new Set(
    document.definitions.flatMap((node) =>
      "name" in node && node.name ? [node.name.value] : [],
    ),
  );
  for (const name of used) {
    if (!builtIn.has(name) && !declared.has(name))
      definitions.push({
        kind: Kind.SCALAR_TYPE_DEFINITION,
        name: { kind: Kind.NAME, value: name },
      });
  }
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

/** The subgraph's typeDefs with its resolvers attached, ready for `graphql()`. */
export function executableSchema(subgraph: any): GraphQLSchema {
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
