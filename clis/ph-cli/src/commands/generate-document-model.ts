import { debugArgs } from "@powerhousedao/shared/clis/args";
import { command, flag, option, optional, string } from "cmd-ts";
import { File, ModuleDir } from "../utils/fs-args.js";
export const generateDocumentModelCmd = command({
  name: "document-model",
  aliases: ["doc"],
  description: "Generate a document model",
  args: {
    document: option({
      type: optional(File),
      long: "document",
      short: "d",
      description:
        "Path to a document model spec (.phd or .json) to generate a legacy document model from",
    }),
    dir: option({
      type: optional(ModuleDir),
      long: "dir",
      description:
        "Name of the directory of an existing document model to re-generate (my-document-model or document-models/my-document-model)",
    }),
    all: flag({
      long: "all",
      short: "a",
      description:
        "Re-generate all existing document models in the current project",
    }),
    extract: flag({
      long: "extract",
      short: "x",
      description:
        "Write a powerhouse/document-model spec for each existing document model into specs/document-models/",
    }),
    name: option({
      type: optional(string),
      long: "name",
      short: "n",
      description: "Create a document model with this name, with its editor",
    }),
    id: option({
      type: optional(string),
      long: "id",
      description:
        "With --name: the document type id, such as acme/todo-list. Defaults to the package name and the kebab-case model name, as in my-package/todo-list",
    }),
    extension: option({
      type: optional(string),
      long: "extension",
      description:
        "With --name: the file extension of the model's documents, such as tdl; a leading dot is optional. Defaults to the kebab-case model name, as in .todo-list",
    }),
    force: flag({
      long: "force",
      short: "f",
      description:
        "With --name: create the document model even if a subgraph of the project already uses its name",
    }),
    ...debugArgs,
  },
  handler: async (args) => {
    const { startGenerateDocumentModel } =
      await import("../services/generate-document-model.js");
    await startGenerateDocumentModel(args, process.cwd());
    process.exit(0);
  },
});
