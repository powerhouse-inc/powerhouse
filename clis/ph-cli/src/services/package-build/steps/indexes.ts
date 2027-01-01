import {
  MODEL_PACKAGE_ENTRIES,
  hasCodegenBanner,
} from "@powerhousedao/shared/clis/definition-sources";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import {
  pathWithin,
  realPathThroughExistingParent,
} from "@powerhousedao/shared/clis/real-paths";
import { managedIndexTargetProblems } from "../../release/consumer.js";
import { INDEX_MANIFEST_FILE } from "../../release/indexes.js";
import { checkInChild } from "./definitions.js";
import type { StandardBuildStep } from "./context.js";
import { BuildRefusal } from "../pipeline/steps.js";
import { z } from "zod";

const timeout = 5 * 60_000;

function refusal(message: string) {
  return new BuildRefusal(`PH-DM-INDEX-EXPORT: ${message}`);
}

export const indexBarrelsStep: StandardBuildStep = {
  id: "index-barrels",
  run: async ({ projectRoot, outDir, session, findings }) => {
    const { hasManagedIndexSources, resolveDefinitionSelection } =
      await import("document-model/tooling");
    const selection = resolveDefinitionSelection({
      configFile: join(projectRoot, "powerhouse.config.json"),
      allowMissingConfig: true,
    });
    if (
      selection.status === "failed" ||
      (!existsSync(resolve(projectRoot, outDir, INDEX_MANIFEST_FILE)) &&
        !(await hasManagedIndexSources(selection)))
    )
      return;
    findings.managedIndexes = true;
    const roots = MODEL_PACKAGE_ENTRIES.map(([entry]) =>
      join(projectRoot, entry),
    );
    const paths = [
      "document-models/index.ts",
      "document-models/document-models.ts",
      "document-models/upgrade-manifests.ts",
      "powerhouse.manifest.json",
    ].map((path) => join(projectRoot, path));
    for (const path of [...paths, ...roots])
      if (pathWithin(projectRoot, realPathThroughExistingParent(path)) === null)
        throw refusal(
          "The generated model entry must stay inside the package.",
        );
    for (const root of roots) {
      if (existsSync(root) && hasCodegenBanner(readFileSync(root, "utf8")))
        paths.push(root);
    }
    if (!session.protectGenerated(paths))
      throw refusal(
        "An indexed package requires a stageable output directory to verify its generated declarations and runtime targets.",
      );
    const reply = await checkInChild(projectRoot, "barrels", session, timeout);
    if (!reply.ok) throw refusal(reply.message);
  },
};

function checkPackageTargets(
  projectRoot: string,
  outDir: string,
  publications: boolean,
) {
  const pkg = z
    .object({ exports: z.record(z.string(), z.unknown()).optional() })
    .parse(JSON.parse(readFileSync(join(projectRoot, "package.json"), "utf8")));
  const issues = managedIndexTargetProblems(
    pkg,
    projectRoot,
    outDir,
    publications,
  );
  if (issues.length) throw refusal(issues.join("\n"));
}

export const indexManifestStep: StandardBuildStep = {
  id: "index-manifest",
  run: async ({
    projectRoot,
    outDir,
    args,
    session,
    findings,
    checkDefinitions,
  }) => {
    if (!args.release && !checkDefinitions && !findings.managedIndexes) return;
    const stage = session.stage();
    const path = join(stage, INDEX_MANIFEST_FILE);
    const manifest = findings.indexManifest;
    if (!manifest) {
      if (findings.managedIndexes && existsSync(path)) rmSync(path);
      return;
    }
    const { indexManifestDigest, verifyIndexDeclarations, parseIndexManifest } =
      await import("document-model/tooling");
    parseIndexManifest(manifest);
    if (args.release)
      checkPackageTargets(
        projectRoot,
        outDir,
        manifest.publications.length > 0,
      );
    const file = join(stage, "types", "document-models", "index.d.ts");
    if (!existsSync(file)) {
      const output = relative(projectRoot, resolve(projectRoot, outDir))
        .split(sep)
        .join("/");
      const types = `./${output}/types`;
      const entry = `${types}/document-models/index.d.ts`;
      throw refusal(
        `The build did not emit ${entry}. In tsconfig.json, include document-models/index.ts and set compilerOptions.rootDir to ".", declaration to true and declarationDir to "${types}". Set the types export for ./document-models in package.json to "${entry}" and rebuild.`,
      );
    }
    const problems = await verifyIndexDeclarations(file, manifest);
    if (problems.length)
      throw refusal(
        `The staged document model declarations disagree with the checked plans.\n${problems.join("\n")}`,
      );
    rmSync(path, { force: true });
    writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n", {
      flag: "wx",
    });
    const expectedDigest = indexManifestDigest(manifest);
    for (const target of ["node", "browser"] as const) {
      const result = await checkInChild(projectRoot, target, session, timeout, {
        stage,
        expectedDigest,
      });
      if (!result.ok)
        throw refusal(
          `The ${target} index collection could not be read. ${result.message}`,
        );
      if (result.result.length)
        throw refusal(
          `The ${target} index collection failed verification.\n${result.result.join("\n")}`,
        );
    }
    console.log("✔ Verified index declarations and browser and Node exports");
  },
};
