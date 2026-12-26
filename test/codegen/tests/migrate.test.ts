import { migrate } from "@powerhousedao/codegen";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { updatePackage } from "write-package";
import { TEST_OUTPUT, WITH_LEGACY_MODULES } from "../constants.js";
import {
  commitProject,
  cpForce,
  mkdirRecursive,
  rmForce,
  runTsc,
} from "../utils.js";
const parentOutDir = join(TEST_OUTPUT, "migrate");
await rmForce(parentOutDir);
await mkdirRecursive(parentOutDir);

/** The files of the project's legacy model and subgraph, and their barrels. */
const legacyCode = (projectDir: string) =>
  Object.fromEntries(
    ["document-models", "subgraphs"].flatMap((dir) =>
      readdirSync(join(projectDir, dir), {
        recursive: true,
        withFileTypes: true,
      })
        .filter((entry) => entry.isFile())
        .map(({ parentPath, name }) => join(parentPath, name))
        .map((path) => [path, readFileSync(path, "utf8")]),
    ),
  );

describe("migrate", () => {
  test("keeps the code of a project with legacy modules, which still compiles", async () => {
    const projectDir = join(parentOutDir, "legacy");
    await cpForce(WITH_LEGACY_MODULES, projectDir);
    const before = legacyCode(projectDir);
    // A secondary tsconfig with options TypeScript 7 removed.
    const extraTsconfig = join(projectDir, "tsconfig.node.json");
    writeFileSync(
      extraTsconfig,
      JSON.stringify({
        compilerOptions: { baseUrl: ".", moduleResolution: "node" },
      }),
    );
    // migrate stops on uncommitted agent files.
    await commitProject(projectDir);
    const version = "dev";
    await migrate(version, projectDir);
    expect(legacyCode(projectDir)).toEqual(before);
    const migrated = JSON.parse(readFileSync(extraTsconfig, "utf8")) as {
      compilerOptions: Record<string, unknown>;
    };
    expect(migrated.compilerOptions.baseUrl).toBeUndefined();
    expect(migrated.compilerOptions.moduleResolution).toBe("bundler");
    await updatePackage(projectDir, {
      exports: null,
    });
    // Remove the locally-installed document-model and @powerhousedao/shared so
    // tsc resolves them from the monorepo workspace node_modules instead. The
    // registry version lags behind the workspace — the generated code uses
    // baseLoadFromInputVersioned which is present in the workspace build.
    await rmForce(join(projectDir, "node_modules", "document-model"));
    await rmForce(join(projectDir, "node_modules", "@powerhousedao", "shared"));
    // The same for ph-cli: the tsc script runs `ph-cli generate connect-routes`,
    // which the registry version may not have yet.
    await rmForce(join(projectDir, "node_modules", "@powerhousedao", "ph-cli"));
    for (const shim of ["ph-cli", "ph-cli.cmd", "ph-cli.ps1"]) {
      await rmForce(join(projectDir, "node_modules", ".bin", shim));
    }
    await runTsc(projectDir);
  });
});
