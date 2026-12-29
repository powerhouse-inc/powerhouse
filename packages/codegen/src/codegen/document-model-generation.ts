import { kebabCase, pascalCase } from "change-case";
import {
  pathWithin,
  realPathThroughExistingParent,
} from "@powerhousedao/shared/clis/real-paths";
import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { firstBy, isTruthy, prop, uniqueBy } from "remeda";
import type { Project } from "ts-morph";
import { getEditorDirNames, getEditorMetadata, projectPath } from "utils";
import {
  findLegacyDocumentModels,
  type ReadLegacyDocumentModel,
} from "../utils/legacy-document-models.js";
import { buildTsMorphProject } from "../utils/ts-morph-project.js";
import {
  registerDocumentEditor,
  scaffoldDocumentEditor,
} from "../file-builders/scaffold/editor.js";
import {
  assertDocumentModelAggregatesWritable,
  writeDocumentModelAggregates,
} from "../file-builders/document-model/aggregates.js";
import {
  loadDocumentModelInventory,
  type DocumentModelInventory,
} from "../file-builders/document-model/document-model-inventory.js";
import {
  documentModelTemplateArgs,
  scaffoldDocumentModelFiles,
} from "../file-builders/scaffold/document-model.js";
import {
  createOrUpdateManifest,
  pruneManifestSection,
} from "../file-builders/manifest.js";
import { generateAllAgents } from "../file-builders/agent.js";
import { syncProjectAiToolsExport } from "../file-builders/project-index.js";
import {
  generateAllApps,
  generateAllPieces,
  generateAllProcessors,
} from "./generate.js";
import { assertVersionedDocumentModels } from "./migrate-layout-floor.js";
import { documentModelsDirOf } from "../utils/document-models-dir.js";
import { legacyInputError } from "./legacy-input.js";
import {
  legacySubgraphDirectories,
  registerAllSubgraphs,
} from "./subgraph-generation.js";
import type {
  GenerateEditorRequest,
  GeneratedDocumentModels,
  GeneratedEditors,
  ModelGeneration,
  RegisteredDocumentModel,
} from "./model-generation.js";

async function inventoryOf(
  project: Project,
  formerlySchemaFirst: ReadonlySet<string> = new Set(),
) {
  const projectDir = projectPath(project, ".");
  assertVersionedDocumentModels(projectDir);
  const inventory = await loadDocumentModelInventory(projectDir);
  assertDocumentModelAggregatesWritable(
    project,
    projectDir,
    formerlySchemaFirst,
  );
  return inventory;
}

async function finalizeModels(
  project: Project,
  inventory: DocumentModelInventory,
  formerlySchemaFirst: ReadonlySet<string> = new Set(),
) {
  await writeDocumentModelAggregates(project, inventory, formerlySchemaFirst);
  await registerInManifest(inventory);
}

async function registerInManifest(inventory: DocumentModelInventory) {
  const documentModels = declaredModels(inventory.documentModels);
  if (documentModels.length > 0) {
    await createOrUpdateManifest({ documentModels }, inventory.projectDir);
  }
}

/**
 * Throws, as `regenerateDocumentModelBarrels` would, when a
 * document-models barrel holds statements codegen did not write. Writes
 * nothing.
 */
export function assertDocumentModelBarrelsWritable(projectDir: string): void {
  assertDocumentModelAggregatesWritable(
    buildTsMorphProject(projectDir),
    projectDir,
  );
}

/**
 * Rewrites the document-models barrels and the manifest's
 * document models from the models discovery finds, as `ph generate` does, and
 * nothing else. Returns the project-relative paths it changed. Throws before
 * writing when a barrel holds statements codegen did not write; the
 * statements it wrote for the `formerlySchemaFirst` model directories, before
 * ph migrate converted them, count as its own.
 */
export async function regenerateDocumentModelBarrels(
  projectDir: string,
  formerlySchemaFirst: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const project = buildTsMorphProject(projectDir);
  const inventory = await inventoryOf(project, formerlySchemaFirst);
  await finalizeModels(project, inventory, formerlySchemaFirst);
  const changed = project
    .getSourceFiles()
    .filter((file) => !file.isSaved())
    .map((file) =>
      relative(projectDir, file.getFilePath()).split(sep).join("/"),
    );
  await project.save();
  return changed;
}

function unknownEditorDocumentType(
  documentType: string,
  inventory: DocumentModelInventory,
  existingEditorDir: string | undefined,
): Error {
  const declared = [
    ...new Set(inventory.documentModels.map(prop("documentType"))),
  ];
  const moduleFile = `editors/${existingEditorDir}/module.ts`;
  return new Error(
    [
      existingEditorDir === undefined
        ? `No document model in this package declares document type ${documentType}.`
        : `${moduleFile} edits document type ${documentType}, which no document model in this package declares.`,
      `Document models with a definition declare: ${declared.length === 0 ? "none" : declared.join(", ")}.`,
      existingEditorDir === undefined
        ? "Pass --document-type with a document type a model declares."
        : `If the model's document type changed, set documentTypes in ${moduleFile} to the new type, then generate the editor again.`,
    ].join("\n"),
  );
}

const shownDirectory = ({ directory }: ReadLegacyDocumentModel) =>
  directory.slice(2);

/** Throws, before any write, when `legacy` holds a model. */
function refuseLegacyDocumentModels(
  legacy: readonly ReadLegacyDocumentModel[],
) {
  if (legacy.length > 0) throw legacyInputError(legacy.map(shownDirectory));
}

/**
 * Throws, before any write, when a legacy and a current model declare one
 * document type. Hosts would load only one of them, and an editor of the
 * legacy model would be rewritten for the current one.
 */
function assertSeparateDocumentTypes(
  legacy: readonly ReadLegacyDocumentModel[],
  inventory: DocumentModelInventory,
) {
  const conflicts = legacy.flatMap((model) =>
    inventory.documentModels
      .filter(({ documentType }) => model.documentTypes.includes(documentType))
      .map(
        ({ documentType, source }) =>
          `- ${shownDirectory(model)} and ${source.specifier.slice(2)} both declare document type ${documentType}.`,
      ),
  );
  if (conflicts.length === 0) return;
  throw new Error(
    [
      "Two document models declare the same document type, so nothing was generated:",
      ...new Set(conflicts),
      "Remove one of the two, or change its document type, then run this command again.",
    ].join("\n"),
  );
}

const legacyModelsOf = (project: Project) => {
  const projectDir = projectPath(project, ".");
  assertVersionedDocumentModels(projectDir);
  return findLegacyDocumentModels(projectDir);
};

const declaredModels = (
  documentModels: DocumentModelInventory["documentModels"],
): RegisteredDocumentModel[] =>
  uniqueBy(
    documentModels.map(({ documentType, name }) => ({
      id: documentType,
      name,
    })),
    prop("id"),
  );

/** Tells whether an entry module exports a model, also when it is a symlink. */
function modelEntryTest({ projectDir, modelEntries }: DocumentModelInventory) {
  const entryPath = (specifier: `./${string}`) =>
    realPathThroughExistingParent(join(projectDir, specifier));
  const entries = new Set(modelEntries.map(entryPath));
  return (entry: `./${string}`) => entries.has(entryPath(entry));
}

/** The model directories registration cannot read, which may still hold a model. */
function unreadableModelDirs(
  inventory: DocumentModelInventory,
  legacy: readonly ReadLegacyDocumentModel[],
): string[] {
  const exportsModel = modelEntryTest(inventory);
  const sourceFiles = [...inventory.sourceFiles.keys()].map(
    realPathThroughExistingParent,
  );
  const readLegacy = new Set(
    legacy
      .filter(({ models }) => models.length > 0)
      .map(({ directory }) => join(inventory.projectDir, directory)),
  );
  return inventory.directories
    .filter((directory) => {
      switch (directory.kind) {
        case "stored":
        case "generated":
          return !readLegacy.has(directory.path);
        // A model when its entry exports one. Otherwise it may hide one.
        case "module":
          return !exportsModel(directory.entry);
        // Helpers, once a `defineDocumentModel` model imports from them.
        case "none": {
          const root = realPathThroughExistingParent(directory.path);
          return !sourceFiles.some((file) => pathWithin(root, file));
        }
        case "invalid":
          return true;
      }
    })
    .map(prop("name"));
}

/**
 * Rewrites the barrels and the manifest's document models. The source of
 * `legacy` models stays as it is; the barrels keep exporting them.
 */
async function registerDocumentModels(
  project: Project,
  inventory: DocumentModelInventory,
  legacy: readonly ReadLegacyDocumentModel[],
): Promise<GeneratedDocumentModels> {
  assertSeparateDocumentTypes(legacy, inventory);
  const { projectDir } = inventory;
  const documentModels = declaredModels(inventory.documentModels);
  const registered = [
    ...legacy.flatMap(({ models }) =>
      models.map(({ global: { id, name } }) => ({ id, name })),
    ),
    ...documentModels,
  ];
  const unreadableDirs = unreadableModelDirs(inventory, legacy);
  // First, because it throws on a name two models export.
  await writeDocumentModelAggregates(project, inventory);
  // An unreadable directory may hold a document model, so its manifest entry stays.
  if (unreadableDirs.length === 0) {
    await pruneManifestSection(
      projectDir,
      "documentModels",
      registered.map(prop("id")),
    );
  }
  if (registered.length > 0) {
    await createOrUpdateManifest({ documentModels: registered }, projectDir);
  }
  return { documentModels, unreadableDirs };
}

/**
 * The legacy models that `documentTypes` name. One whose specification cannot
 * be read may declare any type that no current model declares.
 */
const legacyModelsWith = (
  legacy: readonly ReadLegacyDocumentModel[],
  inventory: DocumentModelInventory,
  documentTypes: readonly string[],
) => {
  const declared = new Set(inventory.documentModels.map(prop("documentType")));
  return legacy.filter((model) =>
    documentTypes.some(
      (id) =>
        model.documentTypes.includes(id) ||
        (model.models.length === 0 && !declared.has(id)),
    ),
  );
};

async function writeEditor(
  request: GenerateEditorRequest,
  project: Project,
  inventory: DocumentModelInventory,
) {
  const { editorName, documentTypes, editorId, editorDirName } = request;
  if (documentTypes.length > 1) {
    throw new Error("Multiple document types are not supported yet");
  }
  const [documentType] = documentTypes;
  const model = firstBy(
    inventory.documentModels.filter(
      (declared) => declared.documentType === documentType,
    ),
    [prop("version"), "desc"],
  );
  if (model !== undefined) {
    await scaffoldDocumentEditor({
      project,
      model,
      editorName,
      editorId: editorId || kebabCase(editorName),
      editorDir: editorDirName || kebabCase(editorName),
    });
    return;
  }
  throw unknownEditorDocumentType(
    documentType,
    inventory,
    editorDirName !== undefined &&
      existsSync(projectPath(project, `editors/${editorDirName}/module.ts`))
      ? editorDirName
      : undefined,
  );
}

function readEditors(project: Project): GeneratedEditors {
  const read = getEditorDirNames(project).map((dirName) => ({
    dirName,
    metadata: getEditorMetadata(project, dirName),
  }));
  return {
    editors: read
      .map(prop("metadata"))
      .filter(isTruthy)
      .filter(
        ({ documentTypes }) =>
          !documentTypes.includes("powerhouse/document-drive"),
      ),
    unreadableDirs: read
      .filter(({ metadata }) => metadata === undefined)
      .map(prop("dirName")),
  };
}

async function writeEditors(
  project: Project,
  inventory: DocumentModelInventory,
  legacy: readonly ReadLegacyDocumentModel[],
): Promise<GeneratedEditors> {
  const found = readEditors(project);
  // One of them may be the editor of a model that cannot be read, so none is rewritten.
  const mayBeLegacy = legacy.some(({ models }) => models.length === 0);
  for (const { name, id, dirName, documentTypes } of found.editors) {
    if (
      mayBeLegacy ||
      legacyModelsWith(legacy, inventory, documentTypes).length > 0
    ) {
      await registerDocumentEditor({
        project,
        editorName: name,
        editorId: id,
        documentTypes,
      });
      continue;
    }
    await writeEditor(
      { editorName: name, editorId: id, editorDirName: dirName, documentTypes },
      project,
      inventory,
    );
  }
  if (found.unreadableDirs.length === 0) {
    await pruneManifestSection(
      projectPath(project, "."),
      "editors",
      found.editors.map(prop("id")),
    );
  }
  return found;
}

/**
 * Refreshes the barrels, the manifest and codegen's own files for every
 * module of the project, as `ph migrate` does after it updates the project.
 * Legacy models, their editors and legacy subgraphs stay registered, and
 * their source stays as it is.
 */
export async function registerProjectModules(project: Project) {
  const legacy = legacyModelsOf(project);
  const inventory = await inventoryOf(project);
  await registerDocumentModels(project, inventory, legacy);
  await writeEditors(project, inventory, legacy);
  await generateAllApps(project);
  await registerAllSubgraphs(project);
  await generateAllProcessors(project);
  await generateAllPieces(project);
  await generateAllAgents(project);
  syncProjectAiToolsExport(project);
}

/** The project-relative directories of its legacy document models and subgraphs. */
export function legacyModuleDirectories(project: Project): string[] {
  return [
    ...legacyModelsOf(project).map(shownDirectory),
    ...legacySubgraphDirectories(project),
  ];
}

/** The generation every command uses. */
export const modelGeneration: ModelGeneration = {
  async scaffoldDocumentModel(args, project) {
    const legacy = legacyModelsOf(project);
    const inventory = await inventoryOf(project);
    assertSeparateDocumentTypes(legacy, inventory);
    const names = documentModelTemplateArgs(args);
    const directory = join(inventory.documentModelsDir, names.kebabName);
    const exportName = `${names.pascalName}V1`;
    const stored = legacy.find(({ documentTypes }) =>
      documentTypes.includes(args.documentType),
    );
    const declared = inventory.documentModels.find(
      ({ documentType }) => documentType === args.documentType,
    );
    if (stored !== undefined || declared !== undefined) {
      throw new Error(
        `Document type ${args.documentType} is already declared by ${stored === undefined ? declared?.source.specifier : shownDirectory(stored)}. Choose another name or document type.`,
      );
    }
    for (const model of legacy) {
      const shown = shownDirectory(model);
      if (
        realPathThroughExistingParent(
          join(inventory.projectDir, model.directory),
        ) === realPathThroughExistingParent(directory)
      ) {
        throw new Error(
          `${shown} already holds a legacy document model, so nothing was generated. Choose another name.`,
        );
      }
      if (
        model.models.some(({ global: { name, specifications } }) =>
          specifications.some(
            ({ version }) => `${pascalCase(name)}V${version}` === exportName,
          ),
        )
      ) {
        throw new Error(
          `${shown} already exports ${exportName} from document-models/index.ts, so nothing was generated. Choose another name.`,
        );
      }
    }
    return await scaffoldDocumentModelFiles(
      args,
      project,
      inventory.documentModelsDir,
    );
  },
  async registerDocumentModel(dirName, project) {
    const projectDir = projectPath(project, ".");
    const { path: modelsDir } = documentModelsDirOf(projectDir);
    const shown = `${relative(projectDir, modelsDir).replaceAll("\\", "/")}/${dirName}`;
    // Real paths, so another letter case names the same directory on macOS and Windows.
    const requested = realPathThroughExistingParent(join(modelsDir, dirName));
    const isRequested = (path: string) =>
      realPathThroughExistingParent(path) === requested;
    const legacy = legacyModelsOf(project);
    refuseLegacyDocumentModels(
      legacy.filter((model) => isRequested(join(projectDir, model.directory))),
    );
    const inventory = await inventoryOf(project);
    assertSeparateDocumentTypes(legacy, inventory);
    const directory = inventory.directories.find(({ path }) =>
      isRequested(path),
    );
    if (
      directory?.kind !== "module" ||
      !modelEntryTest(inventory)(directory.entry)
    ) {
      throw new Error(
        `${shown} has no index.ts that exports a document model.`,
      );
    }
    await finalizeModels(project, inventory);
  },
  async generateAllDocumentModels(project) {
    const legacy = legacyModelsOf(project);
    refuseLegacyDocumentModels(legacy);
    return await registerDocumentModels(
      project,
      await inventoryOf(project),
      legacy,
    );
  },
  async generateEditor(request, project) {
    const legacy = legacyModelsOf(project);
    const inventory = await inventoryOf(project);
    refuseLegacyDocumentModels(
      legacyModelsWith(legacy, inventory, request.documentTypes),
    );
    assertSeparateDocumentTypes(legacy, inventory);
    // First, because it throws on a name two models export.
    await writeDocumentModelAggregates(project, inventory);
    await writeEditor(request, project, inventory);
    await registerInManifest(inventory);
  },
  async generateAllEditors(project) {
    const legacy = legacyModelsOf(project);
    const inventory = await inventoryOf(project);
    refuseLegacyDocumentModels(
      legacyModelsWith(
        legacy,
        inventory,
        readEditors(project).editors.flatMap(prop("documentTypes")),
      ),
    );
    assertSeparateDocumentTypes(legacy, inventory);
    await writeDocumentModelAggregates(project, inventory);
    const result = await writeEditors(project, inventory, legacy);
    await registerInManifest(inventory);
    return result;
  },
};
