import {
  cliCommandFiles,
  listCliCommands,
} from "@powerhousedao/codegen/file-builders";
import * as cmdTs from "cmd-ts";
import { readFileSync, writeFileSync } from "node:fs";
import { ph, phCmdCommands } from "../src/commands/ph.js";

const packageDir = new URL("..", import.meta.url);

/** ph-cmd's `COMMANDS.json` and `COMMANDS.md`, from its registered commands. */
export async function commandFiles() {
  const { version } = JSON.parse(
    readFileSync(new URL("package.json", packageDir), "utf-8"),
  ) as { version: string };
  return cliCommandFiles({
    cli: "ph-cmd",
    bin: "ph",
    commands: await listCliCommands(phCmdCommands, cmdTs),
    docsTitle: `PH-CMD CLI Commands (${version})`,
    docsIntroduction:
      "This document provides detailed information about the available commands in the PH-CMD CLI. The CLI is published as `ph-cmd` and is invoked with the `ph` command.",
    cliDescription: ph.description ?? "",
  });
}

if (import.meta.main) {
  for (const [name, text] of Object.entries(await commandFiles())) {
    writeFileSync(new URL(name, packageDir), text);
  }
}
