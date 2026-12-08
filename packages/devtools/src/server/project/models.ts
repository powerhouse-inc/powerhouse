import type {
  ProjectDiagnostic,
  ProjectDocumentModelSummary,
  ProjectDocumentModelVersion,
  ProjectOperation,
} from "../../project-types.js";
import type {
  DefinitionDiagnostic,
  DefinitionSource,
  DocumentModelGlobalState,
  DocumentSpecification,
  OperationSpecification,
} from "@powerhousedao/shared/document-model";
import {
  checkProjectDefinitions,
  documentModelChecks,
  type LegacyDocumentModelLayout,
  type NormalizedDocumentModelArtifact,
} from "document-model/tooling";
import { posix } from "node:path";
import {
  readLegacyDocumentModels,
  readProjectDefinitions,
} from "@powerhousedao/codegen/utils";
import { byKey } from "./project-fs.js";

export type ProjectModel = {
  summary: ProjectDocumentModelSummary;
  specifications: ProjectDocumentModelVersion[];
  /** The error diagnostics about this model, in the report's order. */
  errors: ProjectDiagnostic[];
};

export type ProjectModels = {
  /** POSIX, relative to the project. */
  documentModelsDir: string;
  /** Sorted by document type. */
  models: ProjectModel[];
  /** Every diagnostic that is not an error of one listed model. */
  diagnostics: ProjectDiagnostic[];
  /** Absolute paths of the modules the model entry modules and the project's scalars evaluated. */
  importedFiles: string[];
  /** A source did not import, so the files it would have evaluated are unknown. */
  importFailed: boolean;
};

/** The module the loader imports the project's scalars from. */
const PROJECT_SCALARS = "./scalars/index.ts";

const withoutDotSlash = (specifier: string) => specifier.replace(/^\.\//, "");

function projectDiagnostic(
  diagnostic: DefinitionDiagnostic,
): ProjectDiagnostic {
  return {
    kind: "document-model",
    severity: diagnostic.severity,
    code: diagnostic.code,
    message: diagnostic.message,
    ...(diagnostic.source !== undefined && {
      file: withoutDotSlash(diagnostic.source.specifier),
    }),
    repair: diagnostic.repair,
  };
}

function operation(specification: OperationSpecification): ProjectOperation {
  return {
    id: specification.id,
    name: specification.name ?? "",
    scope: specification.scope === "local" ? "local" : "global",
    description: specification.description ?? "",
    schema: specification.schema ?? "",
    errors: specification.errors.map((error) => ({
      name: error.name ?? "",
      code: error.code ?? "",
      description: error.description ?? "",
    })),
    examples: specification.examples.map(({ value }) => value),
  };
}

function version(
  specification: DocumentSpecification,
): ProjectDocumentModelVersion {
  const { global, local } = specification.state;
  return {
    version: specification.version,
    changeLog: specification.changeLog,
    state: {
      global: { schema: global.schema, initialValue: global.initialValue },
      local:
        local.schema.trim() === ""
          ? null
          : { schema: local.schema, initialValue: local.initialValue },
    },
    modules: specification.modules.map((module) => ({
      id: module.id,
      name: module.name,
      description: module.description ?? "",
      operations: module.operations.map(operation),
    })),
  };
}

/**
 * One model in full. `specifications` are the versions the
 * model serves, ascending.
 */
function projectModel(model: {
  specifier: string;
  /** POSIX, relative to the project. */
  folder: string;
  /** Absent for a current model. The wire type repeats these layouts. */
  legacy?: LegacyDocumentModelLayout;
  global: DocumentModelGlobalState;
  specifications: DocumentSpecification[];
  errors: readonly DefinitionDiagnostic[];
}): ProjectModel {
  const source = withoutDotSlash(model.specifier);
  const { folder, legacy } = model;
  const specifications = model.specifications.map(version);
  const latest = specifications.at(-1);
  return {
    summary: {
      documentType: model.global.id,
      name: model.global.name,
      extension: model.global.extension,
      description: model.global.description,
      author: model.global.author.name,
      authorWebsite: model.global.author.website || null,
      ...(legacy === undefined
        ? { authoring: "current" as const }
        : { authoring: "legacy" as const, legacyLayout: legacy }),
      source,
      folder,
      versions: [
        ...new Set(
          specifications.map((specification) => specification.version),
        ),
      ],
      modules: latest?.modules.length ?? 0,
      operations:
        latest?.modules.reduce(
          (count, module) => count + module.operations.length,
          0,
        ) ?? 0,
    },
    specifications,
    errors: model.errors.map(projectDiagnostic),
  };
}

/**
 * One folder's claim to a document type: what loaded from it, or, when
 * nothing did, the stored model read from its legacy files.
 */
type Candidate = Parameters<typeof projectModel>[0] & {
  documentType: string;
  sources: ReadonlySet<string>;
  /** The hand-written modules whose diagnostics only this model claims. */
  owns?: ReadonlySet<string>;
};

const folderOf = (specifier: string) =>
  posix.dirname(withoutDotSlash(specifier));

/** One export of one module, to tell modules of the same entry apart. */
const exportKey = (source: DefinitionSource | undefined) =>
  source === undefined
    ? ""
    : [source.specifier, ...(source.exportPath ?? [])].join("\0");

/**
 * Reads the project's document models with the loader and the checks
 * `ph model check` uses. A legacy document model is listed in each layout:
 * a stored model whose definition does not load is listed from its file,
 * with the errors that kept it from loading; one without `<name>.json` from
 * its generated code; and a hand-written one from its module, with the
 * error that says it has no definition.
 * When two folders declare one document type, the folder that loaded wins,
 * then the first by name, and a diagnostic names both. A project whose
 * configuration cannot be read has no known list of models, so that throws.
 * Aborting `signal` stops the loader, which otherwise waits for as long as a
 * model's entry module takes to evaluate.
 */
export async function readProjectModels(
  root: string,
  signal?: AbortSignal,
): Promise<ProjectModels> {
  return await readProjectDefinitions(
    root,
    async (project, modules) => {
      const unconfigured = project.diagnostics.find(
        ({ phase, severity }) =>
          phase === "configuration" && severity === "error",
      );
      if (unconfigured !== undefined) {
        throw new Error(`${unconfigured.message} ${unconfigured.repair}`);
      }
      const report = await checkProjectDefinitions(project, {
        checks: documentModelChecks,
      });

      const storedSpecifications = new Set(
        project.legacyDocumentModels.flatMap((model) =>
          model.layout === "stored" ? [model.specification] : [],
        ),
      );
      // Artifacts are sorted by document type, then version.
      const loaded = [
        ...Map.groupBy(
          project.artifacts,
          ({ documentType, source }) =>
            `${documentType}\0${folderOf(source.specifier)}`,
        ).values(),
      ].map((artifacts): Candidate => {
        const latest = artifacts.at(-1)!;
        return {
          documentType: latest.documentType,
          folder: folderOf(latest.source.specifier),
          ...(storedSpecifications.has(latest.source.specifier) && {
            legacy: "stored" as const,
          }),
          sources: new Set(artifacts.map(({ source }) => source.specifier)),
          specifier: latest.source.specifier,
          global: latest.documentModel.global,
          specifications: artifacts.flatMap((artifact) => {
            const served = servedSpecification(artifact);
            return served === undefined ? [] : [served];
          }),
          errors: [],
        };
      });
      const loadedSources = new Set(
        project.artifacts.map(({ source }) => source.specifier),
      );
      const legacy = readLegacyDocumentModels(project);
      const unloaded = legacy.flatMap((model) =>
        model.models.flatMap(({ source, global }): Candidate[] => {
          if (
            model.layout === "stored" &&
            loadedSources.has(source.specifier)
          ) {
            return [];
          }
          return [
            {
              documentType: global.id,
              folder: withoutDotSlash(model.directory),
              legacy: model.layout,
              sources: new Set([source.specifier]),
              ...(model.layout === "hand-written" && {
                owns: new Set([exportKey(source)]),
              }),
              specifier: source.specifier,
              global,
              specifications: global.specifications.toSorted(
                (left, right) => left.version - right.version,
              ),
              errors: [],
            },
          ];
        }),
      );
      const handWritten = new Set(
        unloaded.flatMap(({ owns }) => [...(owns ?? [])]),
      );

      const duplicates: ProjectDiagnostic[] = [];
      const claimed = new Set<DefinitionDiagnostic>();
      // A listed model's notice says what its missing <name>.json means.
      const listedGenerated = new Set<string>(
        legacy.flatMap(({ layout, directory, models }) =>
          layout === "generated" && models.length > 0 ? [directory] : [],
        ),
      );
      for (const diagnostic of report.diagnostics) {
        if (
          diagnostic.code === "PH-PKG-STORED-SPEC-MISSING" &&
          listedGenerated.has(diagnostic.source?.specifier ?? "")
        ) {
          claimed.add(diagnostic);
        }
      }
      const models = [
        ...Map.groupBy(
          [
            ...loaded.sort(byKey(({ folder }) => folder)),
            ...unloaded.sort(byKey(({ folder }) => folder)),
          ],
          ({ documentType }) => documentType,
        ),
      ].map(([documentType, [winner, ...others]]) => {
        for (const other of others) {
          duplicates.push({
            kind: "document-model",
            severity: "error",
            message: `${winner.folder} and ${other.folder} both declare the document type ${documentType}. Only ${winner.folder} is read.`,
            file: withoutDotSlash(other.specifier),
            repair: `Give the model in ${other.folder} its own document type, or remove the folder.`,
          });
        }
        const elsewhere = new Set(
          others.flatMap(({ sources }) => [...sources]),
        );
        const errors = report.diagnostics.filter(
          ({ severity, definition, source }) => {
            if (severity !== "error") return false;
            const key = exportKey(source);
            if (handWritten.has(key)) return winner.owns?.has(key) === true;
            const from = source?.specifier ?? "";
            if (winner.sources.has(from)) return true;
            return (
              !elsewhere.has(from) &&
              definition?.kind === "document-model" &&
              definition.key === documentType
            );
          },
        );
        for (const error of errors) claimed.add(error);
        return projectModel({ ...winner, errors });
      });

      return {
        documentModelsDir: withoutDotSlash(
          project.sourceSet.documentModelsDir ?? "./document-models",
        ),
        models: models.sort(byKey(({ summary }) => summary.documentType)),
        diagnostics: [
          ...report.diagnostics
            .filter((diagnostic) => !claimed.has(diagnostic))
            .map(projectDiagnostic),
          ...duplicates,
        ],
        importedFiles: [
          ...new Set(
            [
              ...project.sourceSet.sources.map(({ specifier }) => specifier),
              PROJECT_SCALARS,
            ].flatMap((specifier) => modules.importedFiles(specifier)),
          ),
        ],
        importFailed: report.diagnostics.some(
          ({ phase, severity }) => phase === "import" && severity === "error",
        ),
      };
    },
    { allowMissingConfig: true, ...(signal !== undefined && { signal }) },
  );
}

/** The specification an artifact serves. Each artifact of a family carries the whole history. */
function servedSpecification(artifact: NormalizedDocumentModelArtifact) {
  const { specifications } = artifact.documentModel.global;
  return (
    specifications.find(({ version }) => version === artifact.version) ??
    specifications.at(-1)
  );
}
