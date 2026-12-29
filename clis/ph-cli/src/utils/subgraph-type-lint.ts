import {
  loadDocumentModelInDir,
  readProjectDefinitions,
  subgraphDirStyle,
} from "@powerhousedao/codegen/utils";
import {
  findPackageSubgraphConflicts,
  type PackageSubgraph,
  type PackageSubgraphConflicts,
  type RefusedDocumentModel,
} from "@powerhousedao/reactor-api/subgraph-types";
import { kebabCase } from "change-case";
import { type DocumentNode, Kind, parse } from "graphql";
import { type Dirent, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Templates with substitutions are skipped: their SDL is only known at runtime.
const GQL_TEMPLATE = /\bgql\s*`([^`]*)`/g;
const SUBGRAPH_NAME = /\bname\s*=\s*["'`]([^"'`]+)["'`]/;
const STATIC_SUBGRAPH_NAME =
  /\bstatic\s+(?:override\s+)?(?:readonly\s+)?subgraphName(?:\s*:\s*string)?\s*=\s*["'`]([^"'`$]+)["'`]/;
const SUBGRAPH_EXPORT = /from\s+["']\.\/([^/"']+)\/index\.js["']/g;

function directories(path: string): Dirent[] {
  try {
    return readdirSync(path, { withFileTypes: true }).filter((entry) =>
      entry.isDirectory(),
    );
  } catch {
    return [];
  }
}

function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return undefined;
  }
}

function readSchema(path: string): DocumentNode | undefined {
  const source = read(path);
  if (source === undefined) return undefined;
  const blocks = Array.from(source.matchAll(GQL_TEMPLATE), ([, sdl]) => sdl);
  if (blocks.length === 0 || blocks.some((sdl) => sdl.includes("${"))) {
    return undefined;
  }
  try {
    return parse(blocks.join("\n"));
  } catch {
    // Invalid SDL fails where the subgraph loads, and is reported there.
    return undefined;
  }
}

/** Subgraph directories in the order `subgraphs/index.ts` registers them. */
function subgraphDirs(subgraphsDir: string): string[] {
  const exported = Array.from(
    (read(join(subgraphsDir, "index.ts")) ?? "").matchAll(SUBGRAPH_EXPORT),
    ([, dir]) => dir,
  );
  const position = (dir: string) => {
    const index = exported.indexOf(dir);
    return index === -1 ? exported.length : index;
  };
  return directories(subgraphsDir)
    .map((entry) => entry.name)
    .sort((a, b) => position(a) - position(b));
}

function describeRefusal({
  name,
  reason,
  subgraphOnly,
}: RefusedDocumentModel): string {
  const detail = reason.split("\n")[0].replace(/\.$/, "");
  return subgraphOnly
    ? `The subgraph of document model "${name}" is refused by the server: ${detail}.`
    : `Document model "${name}" is refused by the server: ${detail}.`;
}

function describe(name: string, conflict: PackageSubgraphConflicts): string {
  if (conflict.nameHeldBy === "package") {
    return `Subgraph "${name}" is defined more than once, so the server serves only the last. Rename the others.`;
  }
  if (conflict.nameHeldBy) {
    return `Subgraph "${name}" has the name of a ${conflict.nameHeldBy} subgraph, so the server refuses it. Rename the subgraph.`;
  }
  const claims = conflict.claims
    .map(({ claim, owner }) => `${claim} (owned by "${owner}")`)
    .join(", ");
  return `Subgraph "${name}" defines ${claims}, so the supergraph leaves it out. Rename them in its schema.ts.`;
}

async function loadModels(projectDir: string) {
  const models = directories(join(projectDir, "document-models"))
    .map((entry) => {
      try {
        return loadDocumentModelInDir(entry);
      } catch {
        console.warn(
          `⚠ document-models/${entry.name}/${entry.name}.json is not valid JSON, so the subgraph name check skips it.`,
        );
        return undefined;
      }
    })
    .filter((model) => model !== undefined);
  const storedIds = new Set(models.map((model) => model.id));
  try {
    await readProjectDefinitions(
      projectDir,
      ({ artifacts }) => {
        for (const { documentType, documentModel } of artifacts) {
          if (!storedIds.has(documentType)) models.push(documentModel.global);
        }
      },
      { allowMissingConfig: true },
    );
  } catch {
    // A project whose definitions don't load is checked against its stored models.
  }
  return models;
}

/** Why Switchboard would refuse a new subgraph scaffolded as `name`, if it
 * would; an existing one is left to {@link lintSubgraphTypes}. */
export async function findSubgraphNameConflict(
  projectDir: string,
  name: string,
): Promise<string | undefined> {
  const subgraphName = kebabCase(name);
  if (existsSync(join(projectDir, "subgraphs", subgraphName, "index.ts"))) {
    return undefined;
  }
  const models = await loadModels(projectDir);
  const { conflicts } = await findPackageSubgraphConflicts(
    [
      {
        name: subgraphName,
        typeDefs: { kind: Kind.DOCUMENT, definitions: [] },
      },
    ],
    models,
  );
  const holder = conflicts.get(subgraphName)?.nameHeldBy;
  if (!holder || holder === "package") return undefined;
  const model =
    holder === "document model"
      ? models.find(({ name }) => kebabCase(name) === subgraphName)
      : undefined;
  const owner = model
    ? `the document model "${model.name}"`
    : `a built-in ${holder === "core" ? "subgraph" : holder}`;
  return `Subgraph name "${subgraphName}" is already used by ${owner}, so Switchboard would refuse to serve this subgraph. Choose another name, such as "${subgraphName}-api".`;
}

/** Why Switchboard would stop serving one of the project's subgraphs once a
 * document model is scaffolded as `name`, if it would. */
export function findModelNameConflict(
  projectDir: string,
  name: string,
): string | undefined {
  const modelSubgraph = kebabCase(name);
  const subgraphsDir = join(projectDir, "subgraphs");
  const dir = subgraphDirs(subgraphsDir).find(
    (dir) =>
      existsSync(join(subgraphsDir, dir, "index.ts")) &&
      subgraphNameIn(subgraphsDir, dir) === modelSubgraph,
  );
  if (dir === undefined) return undefined;
  return `Document model "${name}" needs the subgraph name "${modelSubgraph}", which subgraphs/${dir} already uses, so Switchboard would serve the model and stop serving that subgraph. Rename the subgraph or choose another model name.`;
}

function staticSubgraphName(dir: string): string | undefined {
  const files = [
    "index.ts",
    ...readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && file !== "index.ts")
      .sort(),
  ];
  for (const file of files) {
    const name = STATIC_SUBGRAPH_NAME.exec(read(join(dir, file)) ?? "")?.[1];
    if (name !== undefined) return name;
  }
  return undefined;
}

function subgraphNameIn(subgraphsDir: string, dir: string): string | undefined {
  const path = join(subgraphsDir, dir);
  if (subgraphDirStyle(subgraphsDir, dir) === "current") {
    return staticSubgraphName(path);
  }
  return SUBGRAPH_NAME.exec(read(join(path, "index.ts")) ?? "")?.[1] ?? dir;
}

/** A warning per model or subgraph the server would refuse or leave out. */
export async function lintSubgraphTypes(projectDir: string): Promise<string[]> {
  const models = await loadModels(projectDir);
  const subgraphsDir = join(projectDir, "subgraphs");
  const subgraphs: PackageSubgraph[] = [];
  for (const dir of subgraphDirs(subgraphsDir)) {
    const name = subgraphNameIn(subgraphsDir, dir);
    if (name === undefined) continue;
    if (subgraphDirStyle(subgraphsDir, dir) === "current") {
      // Its schema is `ph` descriptors, which `ph model check` reads; this
      // lint checks only its name, in index.ts or a module of its directory.
      subgraphs.push({
        name,
        typeDefs: { kind: Kind.DOCUMENT, definitions: [] },
      });
      continue;
    }
    const typeDefs = readSchema(join(subgraphsDir, dir, "schema.ts"));
    if (typeDefs) subgraphs.push({ name, typeDefs });
  }
  if (subgraphs.length === 0 && models.length === 0) return [];

  const { conflicts, refusedModels } = await findPackageSubgraphConflicts(
    subgraphs,
    models,
  );
  return [
    ...refusedModels.map(describeRefusal),
    ...Array.from(conflicts, ([name, conflict]) => describe(name, conflict)),
  ];
}
