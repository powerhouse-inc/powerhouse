import { stripVTControlCharacters } from "node:util";
import type { HelpTopic } from "../types.js";
import { makeCliDocsFromHelp } from "./generate-cli-docs.js";

/** A cmd-ts `command` or `subcommands` value. */
export type CmdTsCommand = {
  description?: string;
  aliases?: string[];
  helpTopics?: () => HelpTopic[];
  printHelp(context: { hotPath?: string[] }): string;
};

type ParseResult =
  | { _tag: "ok" }
  | { _tag: "error"; error: { errors: { message: string }[] } };

/**
 * The parts of cmd-ts the walk uses. Pass the CLI's own `cmd-ts` import: the
 * help formatter is state of the module instance that built the commands.
 */
export type CmdTs = {
  parse(command: never, argv: string[]): Promise<ParseResult>;
  setDefaultHelpFormatter(formatter: {
    formatCommand(): string;
    formatSubcommands(data: {
      commands: {
        name: string;
        description?: string;
        aliases?: string[];
        helpTopics: HelpTopic[];
      }[];
    }): string;
  }): void;
  resetHelpFormatter(): void;
};

export type CliArgument = {
  name: string;
  usage: string;
  description: string;
  required: boolean;
  /** `[...name]`: takes any number of values. */
  variadic: boolean;
  defaults: string[];
};

export type CliOption = {
  /** `--port` */
  name: string;
  /** `-p` */
  short?: string;
  /** The value placeholder of an option, such as `<number>`. Flags have none. */
  value?: string;
  description: string;
  /** `default: 3000`, `env: PH_PORT`, `optional`. */
  defaults: string[];
};

export type CliCommand = {
  /** The words after the binary: `generate editor`. */
  path: string;
  aliases: string[];
  description: string;
  /** A group's subcommand names. */
  subcommands?: string[];
  /** The subcommand a group runs when none is named. */
  defaultSubcommand?: string;
  arguments: CliArgument[];
  /** Options take a value. */
  options: CliOption[];
  flags: CliOption[];
  /** Passes flags it doesn't know on, such as `ph publish` to npm. */
  forwardsUnknownFlags: boolean;
};

export type CliCommandList = {
  cli: string;
  /** The command users type. */
  bin: string;
  commands: CliCommand[];
} & Record<string, unknown>;

type Leaf = {
  path: string;
  aliases: string[];
  description: string;
  helpTopics: HelpTopic[];
};

const PROBE = "--zz-unknown-flag-probe";

/** Help text depends on the environment only through an env default's value. */
function cleanTopic(topic: HelpTopic): HelpTopic {
  return {
    ...topic,
    usage: stripVTControlCharacters(topic.usage),
    description: stripVTControlCharacters(topic.description),
    defaults: topic.defaults.map((value) =>
      stripVTControlCharacters(value).replace(/^(env: [^=]+)=.*$/s, "$1"),
    ),
  };
}

function subcommandsOf(group: CmdTsCommand, cmdTs: CmdTs) {
  let children: Leaf[] = [];
  cmdTs.setDefaultHelpFormatter({
    formatCommand: () => "",
    formatSubcommands: (data) => {
      children = data.commands.map((child) => ({
        path: child.name,
        aliases: child.aliases ?? [],
        description: child.description ?? "",
        helpTopics: child.helpTopics,
      }));
      return "";
    },
  });
  try {
    group.printHelp({ hotPath: [] });
  } finally {
    cmdTs.resetHelpFormatter();
  }
  return children;
}

const OPTION =
  /^--(?<name>[^\s,]+)(?: <(?<value>[^>]+)>)?(?:, -(?<short>[^\s=]+)(?:=?<[^>]+>)?)?(?: <(?<after>[^>]+)>)?$/;

function option(topic: HelpTopic): CliOption {
  const match = OPTION.exec(topic.usage);
  if (!match?.groups) throw new Error(`Unexpected usage: ${topic.usage}`);
  const groups: Partial<Record<string, string>> = match.groups;
  const { name, short } = groups;
  const placeholder = groups.value ?? groups.after;
  return {
    name: `--${name}`,
    ...(short && { short: `-${short}` }),
    ...(placeholder && { value: `<${placeholder}>` }),
    description: topic.description,
    defaults: topic.defaults,
  };
}

function argument(topic: HelpTopic): CliArgument {
  const variadic = topic.usage.startsWith("[...");
  return {
    name: topic.usage.replace(/^[[<](\.\.\.)?|[\]>]$/g, ""),
    usage: topic.usage,
    description: topic.description,
    required: topic.usage.startsWith("<"),
    defaults: topic.defaults,
    variadic,
  };
}

/** A command and the help topics its `COMMANDS.md` section shows. */
export type ListedCommand = CliCommand & { helpTopics: HelpTopic[] };

function command(leaf: Leaf, forwardsUnknownFlags: boolean): ListedCommand {
  const topics = leaf.helpTopics.map(cleanTopic);
  return {
    path: leaf.path,
    aliases: leaf.aliases,
    description: stripVTControlCharacters(leaf.description),
    arguments: topics
      .filter((topic) => topic.category === "arguments")
      .map(argument),
    options: topics.filter((topic) => topic.category === "options").map(option),
    flags: topics.filter((topic) => topic.category === "flags").map(option),
    forwardsUnknownFlags,
    helpTopics: topics,
  };
}

async function forwardsUnknownFlags(
  cmdTs: CmdTs,
  root: CmdTsCommand,
  argv: string[],
) {
  const result = await cmdTs.parse(root as never, [...argv, PROBE]);
  return (
    result._tag === "ok" ||
    !result.error.errors.some((error) => error.message === "Unknown arguments")
  );
}

/**
 * Walks a CLI's registered commands, one level of `subcommands` deep, without
 * running any of them.
 */
export async function listCliCommands(
  cmds: Record<string, CmdTsCommand>,
  cmdTs: CmdTs,
  defaultSubcommands: Record<string, string> = {},
): Promise<ListedCommand[]> {
  const commands: ListedCommand[] = [];
  for (const [name, cmd] of Object.entries(cmds)) {
    const leaf: Leaf = {
      path: name,
      aliases: cmd.aliases ?? [],
      description: cmd.description ?? "",
      helpTopics: cmd.helpTopics?.() ?? [],
    };
    if (cmd.helpTopics) {
      commands.push(command(leaf, await forwardsUnknownFlags(cmdTs, cmd, [])));
      continue;
    }
    const children = subcommandsOf(cmd, cmdTs);
    commands.push({
      ...command(leaf, false),
      subcommands: children.map((child) => child.path),
      ...(defaultSubcommands[name] && {
        defaultSubcommand: defaultSubcommands[name],
      }),
    });
    for (const child of children) {
      if (child.helpTopics.length === 0) {
        throw new Error(
          `${name} ${child.path} is a subcommands group inside a group: listCliCommands reads one level`,
        );
      }
      commands.push(
        command(
          { ...child, path: `${name} ${child.path}` },
          await forwardsUnknownFlags(cmdTs, cmd, [child.path]),
        ),
      );
    }
  }
  return commands;
}

/** `COMMANDS.json` and `COMMANDS.md` for a CLI's command list. */
export function cliCommandFiles(args: {
  cli: string;
  bin: string;
  commands: ListedCommand[];
  /** More top-level fields for `COMMANDS.json`. */
  extra?: Record<string, unknown>;
  docsTitle: string;
  docsIntroduction: string;
  cliDescription: string;
}) {
  const { cli, bin, commands, extra, ...docs } = args;
  const list: CliCommandList = {
    cli,
    bin,
    commands: commands.map(({ helpTopics: _, ...command }) => command),
    ...extra,
  };
  const markdown = makeCliDocsFromHelp({
    ...docs,
    entries: commands.map((command) => ({
      name: command.path,
      command: {
        description: command.description,
        helpTopics: () => command.helpTopics,
      },
    })),
  });
  return {
    "COMMANDS.json": `${JSON.stringify(list, null, 2)}\n`,
    "COMMANDS.md": markdown,
  };
}
