import {
  generateAllApps,
  generateAllDocumentModels,
  generateAllEditors,
  generateAllPieces,
  generateAllProcessors,
  generateAllSubgraphs,
  regenerateDocumentModelBarrels,
} from "@powerhousedao/codegen";
import { $ } from "bun";
import { existsSync, type PathLike } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Project } from "ts-morph";
import { LEGACY_FIXTURES } from "./constants.js";

/** Writes the legacy `ledger` model and `foo` subgraph into a project and registers them. */
export async function writeLegacyModules(projectDir: string) {
  const model = JSON.parse(
    await readFile(join(LEGACY_FIXTURES, "legacy-models/ledger.json"), "utf8"),
  ) as Record<string, string>;
  const subgraph = await Promise.all(
    ["index.ts", "lib.ts", "resolvers.ts", "schema.ts"].map(
      async (file) =>
        [
          `subgraphs/foo/${file}`,
          await readFile(
            join(LEGACY_FIXTURES, "legacy-subgraph", `${file}.txt`),
            "utf8",
          ),
        ] as const,
    ),
  );
  for (const [path, text] of [...Object.entries(model), ...subgraph]) {
    await mkdirRecursive(dirname(join(projectDir, path)));
    await writeFile(join(projectDir, path), text);
  }
  await regenerateDocumentModelBarrels(projectDir);
  await writeFile(
    join(projectDir, "subgraphs/index.ts"),
    'export * as FooSubgraph from "./foo/index.js";\n',
  );
}

export async function cpForce(source: string | URL, destination: string | URL) {
  // git writes its objects read-only, so a copy over a copy replaces .git whole.
  const toPath = (p: string | URL) =>
    typeof p === "string" ? p : fileURLToPath(p);
  if (existsSync(join(toPath(source), ".git"))) {
    await rmForce(join(toPath(destination), ".git"));
  }
  await cp(source, destination, {
    recursive: true,
    force: true,
  });
}

export async function rmForce(path: PathLike) {
  // Tests chdir into the projects they generate, and Windows can't remove the cwd
  const target = path instanceof URL ? fileURLToPath(path) : path.toString();
  const fromTarget = relative(target, process.cwd());
  if (!fromTarget.startsWith("..") && !isAbsolute(fromTarget)) {
    process.chdir(dirname(target));
  }
  await rm(path, {
    recursive: true,
    force: true,
  });
}

export async function mkdirRecursive(path: PathLike) {
  await mkdir(path, { recursive: true });
}

export async function runTsc(cwd = process.cwd()) {
  await $`bun run --cwd ${cwd} tsc --noEmit`;
}

export async function runEslint(cwd = process.cwd()) {
  await $`bun run --cwd ${cwd} eslint . --fix --quiet`;
}

/** Commits everything in `dir` to its own repo, as a project is before `ph migrate`. */
export async function commitProject(dir: string) {
  const git = [
    "-C",
    dir,
    "-c",
    "user.name=codegen-tests",
    "-c",
    "user.email=codegen-tests@powerhouse.invalid",
    "-c",
    "commit.gpgsign=false",
  ];
  await $`git ${git} init --quiet`;
  await $`git ${git} add --all`;
  await $`git ${git} commit --quiet --no-verify --allow-empty --message fixture`;
}

/** Runs what `ph generate <kind> --all` runs, for every kind. */
export async function updateEveryKind(project: Project) {
  await generateAllDocumentModels(project);
  await generateAllEditors(project);
  await generateAllApps(project);
  await generateAllSubgraphs(project);
  await generateAllProcessors(project);
  await generateAllPieces(project);
}
