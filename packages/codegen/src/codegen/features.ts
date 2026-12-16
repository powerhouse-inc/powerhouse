import {
  AGENT_FACTORY_SUFFIX,
  AGENTS_DIR,
  ANALYTICS_ENGINE_CORE_PACKAGE,
  buildPnpmLink,
  CLI_ENTRY,
  FEATURE_DEPENDENCIES,
  REACTOR_API_PACKAGE,
  RELATIONAL_DB_PROCESSOR_CLASS,
} from "@powerhousedao/shared/clis";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { dirname, isAbsolute, join, relative, resolve } from "path";
import { type PackageJson, readPackage } from "read-pkg";
import { writePackage } from "write-package";
import { subgraphDirStyles } from "../utils/subgraph-style.js";
import { sortByKey } from "./utils.js";

export type Feature = keyof typeof FEATURE_DEPENDENCIES;

function hasProcessorWith(processorsDir: string, marker: string): boolean {
  const entries = readdirSync(processorsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = join(processorsDir, entry.name);
    // processor.ts is the current shape; index.ts is the pre-migrate fallback.
    for (const filename of ["processor.ts", "index.ts"]) {
      try {
        const contents = readFileSync(join(dir, filename), "utf-8");
        if (contents.includes(marker)) return true;
      } catch {
        // file missing — try next candidate
      }
    }
  }
  return false;
}

// A subgraph is a subgraphs/<name>/ whose index.ts or resolvers.ts imports
// reactor-api; the aggregate subgraphs/index.ts beside them is not one.
function hasSubgraph(subgraphsDir: string): boolean {
  const entries = readdirSync(subgraphsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    for (const filename of ["index.ts", "resolvers.ts"]) {
      try {
        const contents = readFileSync(
          join(subgraphsDir, entry.name, filename),
          "utf-8",
        );
        if (contents.includes(REACTOR_API_PACKAGE)) return true;
      } catch {
        // file missing — try next candidate
      }
    }
  }
  return hasCodeFirstSubgraph(subgraphsDir);
}

const hasCodeFirstSubgraph = (subgraphsDir: string) =>
  subgraphDirStyles(subgraphsDir).some(({ style }) => style === "code-first");

// The rule planPieces applies, so detection and the build agree: a piece is a
// pieces/<name>/index.ts, and a bare pieces/index.ts beside none is not one.
function hasPiece(piecesDir: string): boolean {
  for (const entry of readdirSync(piecesDir)) {
    const index = join(piecesDir, entry, "index.ts");
    if (statSync(index, { throwIfNoEntry: false })?.isFile()) return true;
  }
  return false;
}

export function detectFeatures(projectDir: string): Feature[] {
  const features: Feature[] = [];
  const processorsDir = join(projectDir, "processors");
  const processorsStat = statSync(processorsDir, { throwIfNoEntry: false });
  if (processorsStat?.isDirectory()) {
    if (hasProcessorWith(processorsDir, ANALYTICS_ENGINE_CORE_PACKAGE)) {
      features.push("analyticsProcessor");
    }
    if (hasProcessorWith(processorsDir, RELATIONAL_DB_PROCESSOR_CLASS)) {
      features.push("relationalDbProcessor");
    }
  }
  const subgraphsDir = join(projectDir, "subgraphs");
  const subgraphsStat = statSync(subgraphsDir, { throwIfNoEntry: false });
  if (subgraphsStat?.isDirectory() && hasSubgraph(subgraphsDir)) {
    features.push("subgraph");
  }
  const piecesDir = join(projectDir, "pieces");
  const piecesStat = statSync(piecesDir, { throwIfNoEntry: false });
  if (piecesStat?.isDirectory() && hasPiece(piecesDir)) {
    features.push("piece");
  }
  // The test `ph build`'s Cli pass makes, so detection and the build agree.
  if (existsSync(join(projectDir, CLI_ENTRY))) {
    features.push("cli");
  }
  // An agent factory (`ph generate agent` writes agents/<name>.agent.ts)
  // imports the Mastra framework; the assembly file agents/agent.ts is not one.
  const agentsDir = join(projectDir, AGENTS_DIR);
  const agentsStat = statSync(agentsDir, { throwIfNoEntry: false });
  if (
    agentsStat?.isDirectory() &&
    readdirSync(agentsDir).some((name) => name.endsWith(AGENT_FACTORY_SUFFIX))
  ) {
    features.push("agent");
  }
  return features;
}

const LINK = "link:";

function packageName(dir: string): string | undefined {
  try {
    const manifest = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf-8"),
    ) as { name?: string };
    return manifest.name;
  } catch {
    return undefined;
  }
}

// `ph use-local` pins every Powerhouse package to a `link:` into one monorepo.
// Finds that monorepo from the `document-model` link and returns the link for
// another package in it, absolute or relative to the project as that one is;
// undefined for a package the monorepo doesn't have.
function monorepoLinker(
  projectDir: string,
  documentModelLink: string,
): ((pkg: string) => string | undefined) | undefined {
  const target = documentModelLink.slice(LINK.length);
  const linked = resolve(projectDir, target);
  const workspaceDir = (pkg: string, root: string) => {
    const dir = resolve(buildPnpmLink(pkg, root).slice(LINK.length));
    return packageName(dir) === pkg ? dir : undefined;
  };
  // Workspace packages sit at most three levels down (packages/analytics-engine/*).
  let root = linked;
  for (let depth = 0; depth < 3; depth++) {
    root = dirname(root);
    if (workspaceDir("document-model", root) !== linked) continue;
    const monorepo = root;
    return (pkg) => {
      const dir = workspaceDir(pkg, monorepo);
      if (dir === undefined) return undefined;
      return LINK + (isAbsolute(target) ? dir : relative(projectDir, dir));
    };
  }
  return undefined;
}

// Idempotently adds the peer + dev deps required by `features` to the
// project's package.json. Reuses the existing `document-model` pin as the
// version anchor for new workspace peers so generated entries stay in sync
// with whatever migrate last wrote; in a `ph use-local` project the dev pin
// links into the same monorepo instead. Returns the packages it added or moved.
export async function syncFeatureDependencies(
  features: readonly Feature[],
  projectDir: string,
  log: (message: string) => void = console.log,
): Promise<string[]> {
  if (features.length === 0) return [];

  const packageJson = await readPackage({ cwd: projectDir, normalize: false });

  const documentModelPeer = packageJson.peerDependencies?.["document-model"];
  const documentModelDev = packageJson.devDependencies?.["document-model"];
  const pinVersion = documentModelPeer ?? documentModelDev;
  if (!pinVersion) {
    throw new Error(
      "Cannot sync feature dependencies: project is missing `document-model` in peer/devDependencies. Run `ph migrate` first.",
    );
  }
  const documentModelLink = [
    documentModelDev,
    packageJson.dependencies?.["document-model"],
    packageJson.optionalDependencies?.["document-model"],
  ].find((spec) => spec?.startsWith(LINK));
  const link =
    documentModelLink === undefined
      ? undefined
      : monorepoLinker(projectDir, documentModelLink);
  // A package found in the linked monorepo gets the pins `ph use-local` writes:
  // a link, and a peer that is never one. Any other keeps the version anchor.
  const linkedPeer =
    documentModelPeer && !documentModelPeer.startsWith(LINK)
      ? documentModelPeer
      : "*";
  const pins = (pkg: string) => {
    const dev = link?.(pkg);
    return dev
      ? { peer: linkedPeer, dev }
      : { peer: pinVersion, dev: pinVersion };
  };

  const peerDependencies = {
    ...(packageJson.peerDependencies ?? {}),
  } as Record<string, string>;
  const devDependencies = {
    ...(packageJson.devDependencies ?? {}),
  } as Record<string, string>;
  const dependencies = {
    ...(packageJson.dependencies ?? {}),
  } as Record<string, string>;

  // A feature's packages are peers or dev pins, never runtime dependencies:
  // the host provides them, so one in `dependencies` moves to the dev pin.
  const moved: string[] = [];
  for (const feature of features) {
    const spec = FEATURE_DEPENDENCIES[feature];
    for (const pkg of [
      ...spec.peerVersioned,
      ...Object.keys(spec.peerExternal),
      ...spec.devVersioned,
    ]) {
      if (dependencies[pkg] === undefined) continue;
      delete dependencies[pkg];
      moved.push(pkg);
    }
  }

  const added: string[] = [];
  for (const feature of features) {
    const spec = FEATURE_DEPENDENCIES[feature];
    for (const pkg of spec.peerVersioned) {
      const pin = pins(pkg);
      if (peerDependencies[pkg] === undefined) {
        peerDependencies[pkg] = pin.peer;
        added.push(pkg);
      }
      if (devDependencies[pkg] === undefined) {
        devDependencies[pkg] = pin.dev;
      }
    }
    const peerExternal = spec.peerExternal as Record<
      string,
      { peer: string; dev: string }
    >;
    for (const [pkg, versionSpec] of Object.entries(peerExternal)) {
      if (peerDependencies[pkg] === undefined) {
        peerDependencies[pkg] = versionSpec.peer;
        added.push(pkg);
      }
      if (devDependencies[pkg] === undefined) {
        devDependencies[pkg] = versionSpec.dev;
      }
    }
    // Dev-only, so nothing is written to peerDependencies: a feature that
    // inlines its package must not ask a consumer to supply it.
    for (const pkg of spec.devVersioned) {
      if (devDependencies[pkg] === undefined) {
        devDependencies[pkg] = pins(pkg).dev;
        added.push(pkg);
      }
    }
  }

  if (added.length === 0 && moved.length === 0) return [];

  // Spread, not a fixed key: a dev-only feature adds no peers, and an empty
  // peerDependencies block in a project that had none says nothing.
  const { dependencies: _dependencies, ...rest } = packageJson;
  const updated = {
    ...rest,
    ...(Object.keys(dependencies).length > 0 ? { dependencies } : {}),
    ...(Object.keys(peerDependencies).length > 0
      ? { peerDependencies: sortByKey(peerDependencies) }
      : {}),
    devDependencies: sortByKey(devDependencies),
  } as PackageJson;
  await writePackage(projectDir, updated);
  // Returned too: the lockfile records the move only after an install.
  const changed = [...new Set([...added, ...moved])];
  if (moved.length > 0) {
    log(`Moved from dependencies to devDependencies: ${moved.join(", ")}`);
  }
  if (added.length === 0) return changed;
  const specs = added.map((pkg) => {
    const ranges = [
      peerDependencies[pkg] && `peer ${peerDependencies[pkg]}`,
      devDependencies[pkg] && `dev ${devDependencies[pkg]}`,
    ].filter(Boolean);
    return `${pkg} (${ranges.join(", ")})`;
  });
  log(`Added to package.json: ${specs.join(", ")}`);
  return changed;
}
