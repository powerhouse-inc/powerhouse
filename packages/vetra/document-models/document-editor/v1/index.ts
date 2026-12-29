/**
 * Version 1 of the Document Editor model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { documentEditorModel } from "./definition.js";
import { documentEditorBaseOperations } from "./modules/base-operations.js";

export const documentEditorV1 = documentEditorModel.version({
  modules: [documentEditorBaseOperations],
});
