import type { Project } from "ts-morph";
import type {
  ScaffoldedDocumentModel,
  ScaffoldDocumentModelArgs,
} from "../file-builders/scaffold/document-model.js";

export type GenerateEditorRequest = {
  readonly editorName: string;

  readonly documentTypes: string[];
  readonly editorId?: string;
  readonly editorDirName?: string;
};

export type RegisteredDocumentModel = {
  /** The document type. */
  readonly id: string;
  readonly name: string;
};

export type GeneratedDocumentModels = {
  readonly documentModels: readonly RegisteredDocumentModel[];

  readonly unreadableDirs: string[];
};

export type GeneratedEditors = {
  readonly editors: {
    name: string;
    id: string;
    dirName: string;
    documentTypes: string[];
  }[];
  readonly unreadableDirs: string[];
};

/**
 * Generation for the models a package declares with `defineDocumentModel`.
 * It scaffolds new code and keeps the barrels and the manifest current; the
 * source of an existing model is the author's. Every method checks the whole
 * package before it writes, and throws an error that names `ph migrate` when
 * its input is a legacy model or subgraph. The caller saves the project
 * afterwards.
 */
export type ModelGeneration = {
  /** Writes a new model, as `ph generate document-model --name` does. */
  readonly scaffoldDocumentModel: (
    args: ScaffoldDocumentModelArgs,
    project: Project,
  ) => Promise<ScaffoldedDocumentModel>;
  /** Refreshes the exports after `<documentModelsDir>/<dirName>` changed. */
  readonly registerDocumentModel: (
    dirName: string,
    project: Project,
  ) => Promise<void>;
  readonly generateAllDocumentModels: (
    project: Project,
  ) => Promise<GeneratedDocumentModels>;
  readonly generateEditor: (
    request: GenerateEditorRequest,
    project: Project,
  ) => Promise<void>;
  readonly generateAllEditors: (project: Project) => Promise<GeneratedEditors>;
};
