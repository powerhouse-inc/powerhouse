import { kebabCase } from "change-case";
import { pruneManifestSection, registerSubgraph } from "file-builders";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { filter, isDefined, map, pipe, prop, unique } from "remeda";
import type { Project } from "ts-morph";
import {
  getOrCreateDirectory,
  getSubgraphDirNames,
  getSubgraphMetadata,
  projectPath,
  type SubgraphDirContent,
} from "utils";
import { scaffoldSubgraph } from "../file-builders/scaffold/subgraph.js";
import { LEGACY_MIGRATION_COMMAND, legacyInputError } from "./legacy-input.js";

const readSubgraphs = (project: Project) =>
  getSubgraphDirNames(project).map((dirName) => ({
    dirName,
    ...getSubgraphMetadata(project, dirName),
  }));

/** Whether the directory itself declares the `BaseSubgraph` class. A value it
 * only re-exports from elsewhere may be anything, so it is not counted. */
const isLegacySubgraph = ({ content }: { content: SubgraphDirContent }) =>
  content.kind === "legacy-class" && content.outside === undefined;

/** The project-relative directories of the legacy subgraphs. */
export function legacySubgraphDirectories(project: Project): string[] {
  return readSubgraphs(project)
    .filter(isLegacySubgraph)
    .map(({ dirName }) => `subgraphs/${dirName}`);
}

/**
 * Scaffolds `subgraphs/<kebab-case name>` as a `Subgraph` class. A `Subgraph`
 * class of that name that exists already, also in a renamed directory, is
 * only registered. A legacy subgraph of that name is refused.
 */
export async function generateSubgraph(subgraphName: string, project: Project) {
  const dirName = kebabCase(subgraphName);
  const subgraphs = readSubgraphs(project);
  const existing = subgraphs.find((other) => other.dirName === dirName);
  const named =
    existing ?? subgraphs.find(({ subgraphName: name }) => name === dirName);
  if (named === undefined) {
    // Only the legacy scaffold wrote these two files.
    const leftover = ["lib.ts", "resolvers.ts"].find((file) =>
      existsSync(projectPath(project, join("subgraphs", dirName, file))),
    );
    if (leftover !== undefined) {
      throw new Error(
        `subgraphs/${dirName} holds ${leftover} of a legacy subgraph but no index.ts, so nothing was generated. Restore index.ts and run \`${LEGACY_MIGRATION_COMMAND}\`, or delete the directory to start over.`,
      );
    }
    await scaffoldSubgraph(subgraphName, project);
    return;
  }
  if (isLegacySubgraph(named)) {
    throw legacyInputError([`subgraphs/${named.dirName}`]);
  }
  if (named.style === "legacy") {
    throw new Error(
      `subgraphs/${named.dirName}/index.ts exists but declares no class that extends Subgraph, so nothing was generated. Choose another name, or move the directory.`,
    );
  }
  if (named.subgraphName === undefined) {
    throw new Error(
      `subgraphs/${named.dirName} declares a class that extends Subgraph but none with a string literal \`static subgraphName\`, so nothing was generated.`,
    );
  }
  await registerNamedSubgraph(project, named.subgraphName);
}

async function registerNamedSubgraph(project: Project, subgraphName: string) {
  await registerSubgraph({
    project,
    subgraphsDir: projectPath(project, "subgraphs"),
    subgraph: { name: subgraphName, id: kebabCase(subgraphName) },
  });
}

/** Registers the existing `subgraphs/<dirName>`. Its `subgraphName` is
 * `undefined` when its index.ts names no subgraph; then nothing was written. */
export async function generateSubgraphDir(dirName: string, project: Project) {
  const metadata = getSubgraphMetadata(project, dirName);
  if (isLegacySubgraph(metadata)) {
    throw legacyInputError([`subgraphs/${dirName}`]);
  }
  if (metadata.subgraphName !== undefined) {
    await registerNamedSubgraph(project, metadata.subgraphName);
  }
  return metadata;
}

/** Registers every subgraph of the project, and refuses legacy ones. */
export async function generateAllSubgraphs(project: Project) {
  const legacy = legacySubgraphDirectories(project);
  if (legacy.length > 0) throw legacyInputError(legacy);
  return await registerAllSubgraphs(project);
}

/**
 * Rewrites `subgraphs/index.ts` and the manifest from the project's
 * `subgraphs` directory, legacy subgraphs included; no subgraph's source
 * changes. Returns the subgraphs it registered, and the directories whose
 * `index.ts` it could not read.
 */
export async function registerAllSubgraphs(project: Project) {
  const { directory: subgraphsDir } = getOrCreateDirectory(
    project,
    "subgraphs",
  );
  const subgraphs = readSubgraphs(project);
  const unreadableDirs = subgraphs
    .filter(({ subgraphName }) => subgraphName === undefined)
    .map(prop("dirName"));
  const subgraphNames = pipe(
    subgraphs,
    map(prop("subgraphName")),
    filter(isDefined),
    unique(),
  );
  for (const subgraphName of subgraphNames) {
    await registerNamedSubgraph(project, subgraphName);
  }

  // An unreadable index.ts may be a subgraph's, so its manifest entry stays.
  if (unreadableDirs.length === 0) {
    await pruneManifestSection(
      subgraphsDir.getParentOrThrow().getPath(),
      "subgraphs",
      subgraphNames.map((name) => kebabCase(name)),
    );
  }
  return { subgraphNames, unreadableDirs };
}
