import {
  type DefinitionSource,
  type DocumentModelGlobalState,
  DocumentModelGlobalStateSchema,
} from "@powerhousedao/shared/document-model";
import {
  discoverDocumentModelDirectories,
  type LegacyDocumentModel,
  type LegacyDocumentModelLayout,
  type ProjectDefinitions,
} from "document-model/tooling";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";
import { storedSpecification } from "../codegen/document-model-migration/stored-specification.js";
import { documentModelsDirOf } from "./document-models-dir.js";

/** One stored model a legacy directory holds, and where it was read from. */
export type ReadLegacyModel = {
  readonly source: DefinitionSource;
  readonly global: DocumentModelGlobalState;
};

/**
 * A legacy document model directory as plain data: what the project loader
 * decided, with each stored model read. Nothing is imported or evaluated.
 */
export type ReadLegacyDocumentModel = {
  /** POSIX, package relative, e.g. `./document-models/todo`. */
  readonly directory: `./${string}`;
  readonly layout: LegacyDocumentModelLayout;
  /** Distinct and sorted. */
  readonly documentTypes: readonly string[];
  /** The stored models read, in export order. Empty when none could be read. */
  readonly models: readonly ReadLegacyModel[];
  /** Why `models` is empty. */
  readonly reason?: string;
};

function parseState(value: unknown): DocumentModelGlobalState | undefined {
  const parsed = DocumentModelGlobalStateSchema().safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function readText(root: string, specifier: string): string | undefined {
  try {
    return readFileSync(join(root, specifier), "utf8");
  } catch {
    return undefined;
  }
}

/** The `v<N>/gen/document-model.ts` files of a directory, by project-relative path. */
function generatedFiles(
  root: string,
  directory: string,
): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  let names: string[];
  try {
    names = readdirSync(join(root, directory));
  } catch {
    return files;
  }
  for (const name of names) {
    if (!/^v\d+$/.test(name)) continue;
    const path = posix.join(directory, name, "gen", "document-model.ts");
    const text = readText(root, path);
    if (text !== undefined) files.set(path, text);
  }
  return files;
}

const withoutDotSlash = (path: string) => path.replace(/^\.\//, "");

type Read = Pick<ReadLegacyDocumentModel, "models" | "reason">;

function readStored(root: string, specification: `./${string}`): Read {
  const text = readText(root, specification);
  const global = text === undefined ? undefined : parseState(parseJson(text));
  return global === undefined
    ? {
        models: [],
        reason: `${withoutDotSlash(specification)} is not a stored document model.`,
      }
    : { models: [{ source: { specifier: specification }, global }] };
}

function readGenerated(root: string, directory: `./${string}`): Read {
  const relative = withoutDotSlash(directory);
  const dirName = posix.basename(relative);
  const specification = storedSpecification(
    generatedFiles(root, relative),
    posix.dirname(relative),
    dirName,
  );
  switch (specification.kind) {
    case "missing":
      return {
        models: [],
        reason: `No v<N>/gen/document-model.ts holds the model, and ${dirName}.json does not exist.`,
      };
    case "unreadable":
      return {
        models: [],
        reason: `${specification.path} does not export a documentModel of plain data.`,
      };
    case "stored":
    case "generated": {
      const global = parseState(parseJson(specification.text));
      return global === undefined
        ? {
            models: [],
            reason: `${specification.path} is not a stored document model.`,
          }
        : {
            models: [
              { source: { specifier: `./${specification.path}` }, global },
            ],
          };
    }
  }
}

function readHandWritten(
  model: Extract<LegacyDocumentModel, { layout: "hand-written" }>,
): Read {
  const models = model.modules.flatMap(({ source, value }) => {
    const global = parseState(value.documentModel.global);
    return global === undefined ? [] : [{ source, global }];
  });
  return models.length > 0
    ? { models }
    : {
        models: [],
        reason: `${withoutDotSlash(model.entry)} exports no stored model of plain data in documentModel.global.`,
      };
}

function read(root: string, model: LegacyDocumentModel): Read {
  switch (model.layout) {
    case "stored":
      return readStored(root, model.specification);
    case "generated":
      return readGenerated(root, model.directory);
    case "hand-written":
      return readHandWritten(model);
  }
}

/**
 * The legacy document models the project loader found, each with the stored
 * models it holds: read from `<name>.json`, rebuilt from the latest
 * `v<N>/gen/document-model.ts` without importing it, or taken from a
 * hand-written module's `documentModel.global`. The result is plain data.
 */
export function readLegacyDocumentModels(
  project: Pick<ProjectDefinitions, "packageRoot" | "legacyDocumentModels">,
): readonly ReadLegacyDocumentModel[] {
  return project.legacyDocumentModels.map((model) => {
    const { models, reason } = read(project.packageRoot, model);
    return {
      directory: model.directory,
      layout: model.layout,
      documentTypes: [
        ...new Set([
          ...model.documentTypes,
          ...models.map(({ global }) => global.id),
        ]),
      ]
        .filter((id) => id !== "")
        .sort(),
      models,
      ...(reason !== undefined && { reason }),
    };
  });
}

/** Whether `path` holds files that `ph generate` used to write for a legacy model. */
const holdsGeneratedModel = (path: string) =>
  existsSync(join(path, "gen/document-model.ts")) ||
  readdirSync(path).some(
    (name) =>
      /^v\d+$/.test(name) &&
      ["module.ts", "gen/document-model.ts"].some((file) =>
        existsSync(join(path, name, file)),
      ),
  );

/**
 * The legacy document models `ph migrate --document-models` converts, found
 * from the files alone. A folder without a readable stored model or a generated
 * one, such as helpers in a `gen` folder, is not one.
 */
export function findLegacyDocumentModels(
  projectDir: string,
): readonly ReadLegacyDocumentModel[] {
  const legacyDocumentModels = discoverDocumentModelDirectories(
    projectDir,
    documentModelsDirOf(projectDir).path,
  ).directories.flatMap((entry): LegacyDocumentModel[] => {
    const directory =
      `./${relative(projectDir, entry.path).replaceAll("\\", "/")}` as const;
    switch (entry.kind) {
      case "stored":
        return [
          {
            directory,
            layout: "stored",
            specification: entry.specification,
            documentTypes: [],
          },
        ];
      case "generated":
        return [{ directory, layout: "generated", documentTypes: [] }];
      default:
        return [];
    }
  });
  return readLegacyDocumentModels({
    packageRoot: projectDir,
    legacyDocumentModels,
  }).filter(
    ({ directory, models }) =>
      models.length > 0 || holdsGeneratedModel(join(projectDir, directory)),
  );
}
