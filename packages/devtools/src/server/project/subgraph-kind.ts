import type { SubgraphDirContent } from "@powerhousedao/codegen/utils";
import type { SubgraphAuthoring } from "../../subgraph-authoring.js";

/** How the subgraph in a directory is authored; undefined when the directory holds no subgraph. */
export function subgraphAuthoring(
  content: SubgraphDirContent,
): SubgraphAuthoring | undefined {
  switch (content.kind) {
    case "class":
      return { authoring: "current" };
    case "legacy-class":
      return { authoring: "legacy", legacyKind: "class" };
    case "index-subgraph":
      return { authoring: "legacy", legacyKind: "index-subgraph" };
    case "plain-object":
      return { authoring: "legacy", legacyKind: "plain-object" };
    case "helpers":
      return undefined;
    default:
      return content satisfies never;
  }
}
