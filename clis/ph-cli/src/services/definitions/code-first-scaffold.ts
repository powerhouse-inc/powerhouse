import type { ModelGeneration } from "@powerhousedao/codegen";
import { capitalCase, kebabCase } from "change-case";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readPackage } from "read-pkg";
import type { Project } from "ts-morph";
import { findModelNameConflict } from "../../utils/subgraph-type-lint.js";

export type CodeFirstScaffoldOptions = {
  readonly name: string;
  readonly id?: string;
  readonly extension?: string;
  /** Create the model even if a subgraph of the project loses its name to it. */
  readonly force?: boolean;
};

const DOCUMENT_TYPE_ID = /^[A-Za-z0-9][\w.-]*(?:\/[A-Za-z0-9][\w.-]*)*$/;
const FILE_EXTENSION = /^\.?[\w-]+$/;

export async function scaffoldCodeFirstDocumentModel(
  generation: ModelGeneration,
  options: CodeFirstScaffoldOptions,
  projectDir: string,
  project: Project,
) {
  const modelName = options.name.trim();
  if (modelName === "") {
    throw new Error("--name needs a document model name.");
  }
  const id = flagValue("--id", options.id);
  if (id !== undefined && !DOCUMENT_TYPE_ID.test(id)) {
    throw new Error(
      `--id "${id}" is not a document type id. Use letters, digits, ".", "_" and "-", in segments joined by "/" that start with a letter or digit, such as acme/todo-list.`,
    );
  }
  const extension = flagValue("--extension", options.extension);
  if (extension !== undefined && !FILE_EXTENSION.test(extension)) {
    throw new Error(
      `--extension "${extension}" is not a file extension. Use letters, digits, "_" and "-", with an optional leading dot, such as tdl or .tdl.`,
    );
  }
  const namespace = await packageNamespace(projectDir);
  const documentType = id ?? `${namespace}/${kebabCase(modelName)}`;
  const editorName = `${capitalCase(modelName)} Editor`;
  const editorDirName = kebabCase(editorName);
  if (existsSync(join(projectDir, "editors", editorDirName))) {
    throw new Error(
      `editors/${editorDirName} already exists. Choose another --name, or move that editor first.`,
    );
  }
  const conflict = findModelNameConflict(projectDir, modelName);
  if (conflict && !options.force) {
    throw new Error(`${conflict} To create it anyway, pass --force.`);
  }

  const result = await generation.scaffoldDocumentModel(
    {
      name: modelName,
      documentType,
      extension,
      author: { name: namespace, website: null },
    },
    project,
  );
  for (const path of result.written) {
    console.log(`Wrote ${path}`);
  }
  console.log(
    `Created document model "${result.displayName}" with document type ${result.documentType} and extension ${result.extension}`,
  );

  await generation.generateEditor(
    {
      editorName,
      documentTypes: [documentType],
      editorId: editorDirName,
      editorDirName,
    },
    project,
  );
  await project.save();
  console.log(`Generated editor "${editorName}" in editors/${editorDirName}`);
}

function flagValue(flag: string, value: string | undefined) {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === "") throw new Error(`${flag} needs a value.`);
  return trimmed;
}

async function packageNamespace(projectDir: string) {
  const { name } = await readPackage({ cwd: projectDir, normalize: false });
  if (!name) {
    throw new Error(
      "--name uses the package name as the author and the default document type namespace. Add a name to package.json.",
    );
  }
  return name.replace(/^@/, "").replaceAll("/", "-");
}
