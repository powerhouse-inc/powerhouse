import {
  assertVersionedDocumentModels,
  loadDocumentModel,
  modelGeneration,
} from "@powerhousedao/codegen";
import {
  buildTsMorphProject,
  documentModelsDirOf,
} from "@powerhousedao/codegen/utils";
import {
  extractDocumentModelDocuments,
  getDocument,
  saveSpec,
} from "@powerhousedao/vetra/codegen";
import { handleMutuallyExclusiveOptions } from "@powerhousedao/shared/clis";
import type { DocumentModelDocument } from "@powerhousedao/shared/document-model";
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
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
  const { document, dir, all, extract, name, id, extension, force, debug } =
    args;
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
        "--document": document,
        "--dir": dir,
        "--all": all || undefined,
        "--extract": extract || undefined,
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
  if (extract) {
    const docs = extractDocumentModelDocuments(project);
    for (const doc of docs) {
      const path = await saveSpec(doc, projectDir);
      console.log(`Wrote ${path}`);
    }
    return;
  }
  if (all) {
    const { documentModels, unreadableDirs, declaredDocumentModels } =
      await modelGeneration.generateAllDocumentModels(project);
    await project.save();
    if (
      documentModels.length === 0 &&
      unreadableDirs.length === 0 &&
      declaredDocumentModels.length === 0
    ) {
      console.log(`No document models found in ${modelsDirOf(projectDir)}/.`);
    }
    for (const { name } of documentModels) {
      console.log(`Regenerated document model "${name}"`);
    }
    for (const { name } of declaredDocumentModels) {
      console.log(`Updated the exports of document model "${name}"`);
    }
    for (const dirName of unreadableDirs) {
      console.warn(
        `Skipped ${modelsDirOf(projectDir)}/${dirName}: it has no readable ${dirName}.json, and no index.ts in it exports a document model with a definition. Kept the manifest's document models.`,
      );
    }
    await warnSubgraphTypeConflicts(projectDir);
    return;
  } else if (document) {
    if (document.endsWith(".phd")) {
      const doc = (await getDocument(document)) as DocumentModelDocument;
      await modelGeneration.generateDocumentModel(doc.state.global, project);
    } else {
      const state = await loadDocumentModel(document);
      await modelGeneration.generateDocumentModel(state, project);
    }
  } else if (dir) {
    const modelsDir = modelsDirOf(projectDir);
    const dirName = resolveModuleDirName(
      projectDir,
      modelsDir,
      dir,
      "my-document-model",
    );
    const specPath = join(projectDir, modelsDir, dirName, `${dirName}.json`);
    if (!existsSync(specPath)) {
      assertVersionedDocumentModels(projectDir);
      throw new Error(`${modelsDir}/${dirName} has no ${dirName}.json.`);
    }
    const state = await loadDocumentModel(specPath);
    await modelGeneration.generateDocumentModel(state, project);
    await project.save();
    console.log(
      `Regenerated document model "${state.name}" in ${modelsDir}/${dirName}`,
    );
    await warnSubgraphTypeConflicts(projectDir);
    return;
  } else {
    console.log(
      "Please specify one of `name`, `document`, `dir`, `all`, or `extract`.",
    );
    return;
  }
  await project.save();
  await warnSubgraphTypeConflicts(projectDir);
}
