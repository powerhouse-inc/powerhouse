/** What a legacy subgraph directory holds, which decides what DevTools offers for it:
 * - `class`: a class that extends `BaseSubgraph`, which `ph migrate` converts.
 * - `index-subgraph`: a removed helper that needs package-wide migration and parity checks.
 * - `plain-object`: an object with `typeDefs` and `resolvers`, converted by hand. */
export type SubgraphLegacyKind = "class" | "index-subgraph" | "plain-object";

/** How a subgraph is authored; `legacyKind` exists only on a legacy one. */
export type SubgraphAuthoring =
  | { authoring: "current" }
  | { authoring: "legacy"; legacyKind: SubgraphLegacyKind };
