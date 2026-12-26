import { subcommands } from "cmd-ts";
import { generateAgentCmd } from "./generate-agent.js";
import { generateAppCmd } from "./generate-app.js";
import { generateConnectRoutesCmd } from "./generate-connect-routes.js";
import { generateDesktopShellCmd } from "./generate-desktop-shell.js";
import { generateDocumentModelCmd } from "./generate-document-model.js";
import { generateEditorCmd } from "./generate-editor.js";
import { generateHostsCmd } from "./generate-hosts.js";
import { generateMigrationFileCmd } from "./generate-migration-file.js";
import { generatePieceActionCmd } from "./generate-piece-action.js";
import { generatePieceTriggerCmd } from "./generate-piece-trigger.js";
import { generatePieceCmd } from "./generate-piece.js";
import { generateProcessorCmd } from "./generate-processor.js";
import { generateSubgraphCmd } from "./generate-subgraph.js";

/** Exported for tests. */
export const generateCmds = {
  "document-model": generateDocumentModelCmd,
  editor: generateEditorCmd,
  app: generateAppCmd,
  processor: generateProcessorCmd,
  subgraph: generateSubgraphCmd,
  piece: generatePieceCmd,
  "piece-action": generatePieceActionCmd,
  "piece-trigger": generatePieceTriggerCmd,
  "migration-file": generateMigrationFileCmd,
  "connect-routes": generateConnectRoutesCmd,
  "desktop-shell": generateDesktopShellCmd,
  hosts: generateHostsCmd,
  agent: generateAgentCmd,
} as const;

export const generate = subcommands({
  name: "generate",
  description: `The generate command scaffolds Powerhouse modules. With --dir or --all it updates the barrels, the manifest and the files codegen owns for modules that exist. It keeps the code you write, with one exception: when the \`editor.tsx\` of an editor or app has no function named \`Editor\`, it writes the scaffold again over that editor or app.`,
  cmds: generateCmds,
});
