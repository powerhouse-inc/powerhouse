import {
  cliCommandFiles,
  listCliCommands,
} from "@powerhousedao/codegen/file-builders";
import * as cmdTs from "cmd-ts";
import { readFileSync, writeFileSync } from "node:fs";
import { phCliCommands } from "../src/commands/ph-cli-commands.js";
import { phCli } from "../src/commands/ph-cli.js";
import { argsSchema as connectArgs } from "../src/runners/connect.js";
import { argsSchema as switchboardArgs } from "../src/runners/switchboard.js";

const packageDir = new URL("..", import.meta.url);

/** `src/cli.ts` runs `ph connect studio` for a `ph connect` without a subcommand. */
const DEFAULT_SUBCOMMANDS = { connect: "studio" };

/**
 * What `ph run <host> [verb]` passes on to a runner: each runner's
 * `argsSchema`, and the runners of the hosts `ph init` scaffolds
 * (codegen's `boilerplate/hosts.ts`). A compound host such as `vetra` lists
 * its members' runners. An empty list: the host's runner isn't listed here.
 */
export const RUN = {
  runners: {
    connect: {
      module: "@powerhousedao/ph-cli/runners/connect",
      ...connectArgs,
    },
    switchboard: {
      module: "@powerhousedao/ph-cli/runners/switchboard",
      ...switchboardArgs,
    },
  },
  hosts: {
    connect: ["connect"],
    switchboard: ["switchboard"],
    vetra: ["switchboard", "connect"],
    cli: ["switchboard", "connect"],
    desktop: [],
    assistant: [],
  },
};

/** ph-cli's `COMMANDS.json` and `COMMANDS.md`, from its registered commands. */
export async function commandFiles() {
  const { version } = JSON.parse(
    readFileSync(new URL("package.json", packageDir), "utf-8"),
  ) as { version: string };
  return cliCommandFiles({
    cli: "ph-cli",
    bin: "ph",
    commands: await listCliCommands(phCliCommands, cmdTs, DEFAULT_SUBCOMMANDS),
    extra: RUN,
    docsTitle: `Powerhouse CLI Commands (${version})`,
    docsIntroduction:
      "This document provides detailed information about the available commands in the Powerhouse CLI.",
    cliDescription: phCli.description ?? "",
  });
}

if (import.meta.main) {
  for (const [name, text] of Object.entries(await commandFiles())) {
    writeFileSync(new URL(name, packageDir), text);
  }
}
