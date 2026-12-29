import { modelGeneration } from "@powerhousedao/codegen";
import {
  buildTsMorphProject,
  documentModelsDirOf,
} from "@powerhousedao/codegen/utils";
import { handleMutuallyExclusiveOptions } from "@powerhousedao/shared/clis";
import { relative } from "node:path";
import type { GenerateDocumentModelArgs } from "../types.js";
import { resolveModuleDirName } from "../utils/module-dir.js";
import { warnSubgraphTypeConflicts } from "../utils/warn-subgraph-type-conflicts.js";
import {
  scaffoldDocumentModel,
  type ScaffoldOptions,
} from "./definitions/scaffold.js";

/** The flags of every scaffold option but the name: a new option fails to compile until the check below lists its flag. */
type ScaffoldOnlyFlag = `--${Exclude<keyof ScaffoldOptions, "name">}`;

/** The configured documentModelsDir, package-relative, for messages and paths. */
function modelsDirOf(projectDir: string) {
  return relative(projectDir, documentModelsDirOf(projectDir).path).replaceAll(
    "\\",
    "/",
  );
}

export async function startGenerateDocumentModel(
  args: GenerateDocumentModelArgs,
  projectDir: string,
) {
  const { dir, all, name, id, extension, force, debug } = args;
  if (debug) {
    console.log({ args });
  }
  if (name === undefined) {
    const scaffoldOnly: Record<ScaffoldOnlyFlag, string | true | undefined> = {
      "--id": id,
      "--extension": extension,
      "--force": force || undefined,
    };
    const given = Object.entries(scaffoldOnly)
      .filter(([, value]) => value !== undefined)
      .map(([flag]) => flag);
    if (given.length > 0) {
      throw new Error(
        `${new Intl.ListFormat("en").format(given)} can only be used with --name, when creating a new document model.`,
      );
    }
  }
  const project = buildTsMorphProject(projectDir);
  if (name !== undefined) {
    handleMutuallyExclusiveOptions(
      {
        "--name": name,
        "--dir": dir,
        "--all": all || undefined,
      },
      "generation mode",
    );
    await scaffoldDocumentModel(
      modelGeneration,
      { name, id, extension, force },
      projectDir,
      project,
    );
    await warnSubgraphTypeConflicts(projectDir);
    return;
  }
  if (all) {
    const { documentModels, unreadableDirs } =
      await modelGeneration.generateAllDocumentModels(project);
    await project.save();
    if (documentModels.length === 0 && unreadableDirs.length === 0) {
      console.log(`No document models found in ${modelsDirOf(projectDir)}/.`);
    }
    for (const { name } of documentModels) {
      console.log(`Updated the exports of document model "${name}"`);
    }
    for (const dirName of unreadableDirs) {
      console.warn(
        `Skipped ${modelsDirOf(projectDir)}/${dirName}: it has no index.ts that exports a document model. Kept the manifest's document models.`,
      );
    }
    await warnSubgraphTypeConflicts(projectDir);
    return;
  }
  if (dir) {
    const modelsDir = modelsDirOf(projectDir);
    const dirName = resolveModuleDirName(
      projectDir,
      modelsDir,
      dir,
      "my-document-model",
    );
    await modelGeneration.registerDocumentModel(dirName, project);
    await project.save();
    console.log(`Updated the exports of ${modelsDir}/${dirName}`);
    await warnSubgraphTypeConflicts(projectDir);
    return;
  }
  console.log("Please specify one of `name`, `dir`, or `all`.");
}
