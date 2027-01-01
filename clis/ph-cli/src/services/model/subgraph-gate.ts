import {
  subgraphDirStyle,
  subgraphDirStyles,
} from "@powerhousedao/codegen/utils";
import { statSync } from "node:fs";
import { join } from "node:path";

export const SUBGRAPHS_ENTRY = "./subgraphs/index.ts";

export type SubgraphStyles = {
  readonly hasSubgraphClass: boolean;
  readonly schemaFirstUnits: readonly string[];
};

/** A project without `subgraphs/index.ts` serves no subgraph, so it has none. */
export function scanSubgraphs(projectRoot: string): SubgraphStyles {
  const entry = join(projectRoot, SUBGRAPHS_ENTRY);
  if (!(statSync(entry, { throwIfNoEntry: false })?.isFile() ?? false))
    return { hasSubgraphClass: false, schemaFirstUnits: [] };
  const root = join(projectRoot, "subgraphs");
  const dirs = subgraphDirStyles(root);
  return {
    hasSubgraphClass:
      dirs.some(({ style }) => style === "current") ||
      subgraphDirStyle(root, ".") === "current",
    schemaFirstUnits: dirs
      .filter(({ style }) => style === "legacy")
      .map(({ dirName }) => dirName),
  };
}

export const hasSubgraphClass = (projectRoot: string) =>
  scanSubgraphs(projectRoot).hasSubgraphClass;
