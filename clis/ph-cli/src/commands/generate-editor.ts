import { debugArgs } from "@powerhousedao/shared/clis/args";
import { command, flag, option, optional, string } from "cmd-ts";
import { ModuleDir } from "../utils/fs-args.js";

export const generateEditorCmd = command({
  name: "editor",
  description: "Generate a document editor",
  args: {
    name: option({
      type: optional(string),
      long: "name",
      short: "n",
      description: "The name of the document editor to generate",
    }),
    documentType: option({
      type: optional(string),
      long: "document-type",
      short: "t",
      description: "The document type for the new editor",
    }),
    dir: option({
      type: optional(ModuleDir),
      long: "dir",
      description:
        "Name of the directory of an existing editor whose exports and codegen files to update (my-editor or editors/my-editor)",
    }),
    all: flag({
      long: "all",
      short: "a",
      description:
        "Update the exports and codegen files of all existing editors in the current project",
    }),
    ...debugArgs,
  },
  handler: async (args) => {
    const { startGenerateEditor } =
      await import("../services/generate-editor.js");
    await startGenerateEditor(args, process.cwd());
    process.exit(0);
  },
});
