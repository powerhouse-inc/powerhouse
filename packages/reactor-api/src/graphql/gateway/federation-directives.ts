import {
  type DirectiveNode,
  type DocumentNode,
  type ObjectValueNode,
  isTypeDefinitionNode,
  Kind,
  visit,
} from "graphql";
import type { SubgraphDefinition } from "./types.js";

/**
 * Apollo Federation directives in subgraph SDL, for the in-process merge.
 *
 * Package subgraphs may be written for Apollo Federation: a typed subgraph's
 * `schema.entity` emits `@key`, and a hand-written one may `@link` Federation 2
 * and use `@shareable`, `@external` and the rest. Those directives are never
 * declared in the SDL, so a merged schema cannot build with them. The
 * stitching supergraph and the supergraph SSE stream both strip them first,
 * and turn an `extend type X` whose X no subgraph defines into a definition.
 */

const ROOT_TYPE_NAMES = ["Query", "Mutation", "Subscription"];

const FEDERATION_DIRECTIVES = new Set([
  "authenticated",
  "composeDirective",
  "context",
  "cost",
  "extends",
  "external",
  "fromContext",
  "inaccessible",
  "interfaceObject",
  "key",
  "link",
  "listSize",
  "override",
  "policy",
  "provides",
  "requires",
  "requiresScopes",
  "shareable",
  "tag",
]);

const FEDERATION_SPEC_URL = "https://specs.apollo.dev/federation/";

type FederationNames = { names: Set<string>; prefixes: string[] };

function stringArgument(
  node: DirectiveNode | ObjectValueNode,
  name: string,
): string | undefined {
  const args = node.kind === Kind.DIRECTIVE ? node.arguments : node.fields;
  const value = args?.find((arg) => arg.name.value === name)?.value;
  return value?.kind === Kind.STRING ? value.value : undefined;
}

function withoutAt(name: string): string | undefined {
  return name.startsWith("@") ? name.slice(1) : undefined;
}

/** Includes names a federation `@link` imports under an alias or `as` prefix. */
function federationNames(typeDefs: DocumentNode): FederationNames {
  const names = new Set(FEDERATION_DIRECTIVES);
  const prefixes = ["federation__"];
  for (const def of typeDefs.definitions) {
    if (
      def.kind !== Kind.SCHEMA_DEFINITION &&
      def.kind !== Kind.SCHEMA_EXTENSION
    ) {
      continue;
    }
    for (const link of def.directives ?? []) {
      if (link.name.value !== "link") continue;
      if (!stringArgument(link, "url")?.startsWith(FEDERATION_SPEC_URL)) {
        continue;
      }
      prefixes.push(`${stringArgument(link, "as") ?? "federation"}__`);
      const imports = link.arguments?.find(
        (arg) => arg.name.value === "import",
      )?.value;
      if (imports?.kind !== Kind.LIST) continue;
      for (const item of imports.values) {
        const name =
          item.kind === Kind.STRING
            ? item.value
            : item.kind === Kind.OBJECT
              ? (stringArgument(item, "as") ?? stringArgument(item, "name"))
              : undefined;
        const directive = name === undefined ? undefined : withoutAt(name);
        if (directive !== undefined) names.add(directive);
      }
    }
  }
  return { names, prefixes };
}

function isFederationDirective(
  name: string,
  declared: Set<string>,
  federation: FederationNames,
): boolean {
  if (declared.has(name)) return false;
  return (
    federation.names.has(name) ||
    federation.prefixes.some((prefix) => name.startsWith(prefix))
  );
}

function stripFederationDirectives(typeDefs: DocumentNode): DocumentNode {
  const declared = new Set<string>();
  for (const def of typeDefs.definitions) {
    if (def.kind === Kind.DIRECTIVE_DEFINITION) declared.add(def.name.value);
  }
  const federation = federationNames(typeDefs);
  return visit(typeDefs, {
    Directive: (node) =>
      isFederationDirective(node.name.value, declared, federation)
        ? null
        : undefined,
    SchemaExtension: {
      leave: (node) =>
        !node.directives?.length && !node.operationTypes?.length
          ? null
          : undefined,
    },
  });
}

/** `extend type X @key(...)` with no X in the set must define X to build. */
function defineExtendedEntities(
  typeDefs: DocumentNode,
  defined: Set<string>,
): DocumentNode {
  return {
    ...typeDefs,
    definitions: typeDefs.definitions.map((def) =>
      def.kind === Kind.OBJECT_TYPE_EXTENSION &&
      !defined.has(def.name.value) &&
      !ROOT_TYPE_NAMES.includes(def.name.value)
        ? { ...def, kind: Kind.OBJECT_TYPE_DEFINITION }
        : def,
    ),
  };
}

/** Federation directives are undeclared in the in-process merge. */
export function withoutFederationDirectives(
  subgraphs: SubgraphDefinition[],
): SubgraphDefinition[] {
  const defined = new Set<string>();
  for (const subgraph of subgraphs) {
    for (const def of subgraph.typeDefs.definitions) {
      if (isTypeDefinitionNode(def)) defined.add(def.name.value);
    }
  }
  return subgraphs.map((subgraph) => ({
    ...subgraph,
    typeDefs: defineExtendedEntities(
      stripFederationDirectives(subgraph.typeDefs),
      defined,
    ),
  }));
}
