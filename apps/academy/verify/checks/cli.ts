import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Check } from "../check.ts";
import {
  allPages,
  REPO_DIR,
  type Docs,
  type Finding,
  type Page,
  type Severity,
} from "../pages.ts";

/** A command, flag or import a page names, and what it resolved to. */
export type Claim = {
  page: string;
  line: number;
  kind: "command" | "flag" | "import";
  text: string;
  /** What it resolved to, such as `ph-cli generate editor`. Undefined when it didn't. */
  resolution?: string;
  /** Why it didn't resolve, or why it wasn't checked. */
  note?: string;
};

type Option = { name: string; short?: string; value?: string };

type Command = {
  path: string;
  aliases: string[];
  subcommands?: string[];
  defaultSubcommand?: string;
  arguments: { usage: string; variadic: boolean }[];
  options: Option[];
  flags: Option[];
  forwardsUnknownFlags: boolean;
};

type RunnerArgs = {
  options: string[];
  flags: string[];
  memberOptions?: Record<string, string>;
  retired?: Record<string, string>;
  /** Arguments only some verbs read, and those verbs. */
  onlyFor?: Record<string, string[]>;
};

type CommandList = {
  cli: string;
  commands: Command[];
  runners?: Record<string, RunnerArgs>;
  hosts?: Record<string, string[]>;
};

export type Cli = { lists: CommandList[] };

const listFile = (cli: string) => join(REPO_DIR, "clis", cli, "COMMANDS.json");

let cachedCli: Cli | undefined;

/** ph-cli's and ph-cmd's `COMMANDS.json`. */
export function repoCli(): Cli {
  cachedCli ??= {
    lists: ["ph-cli", "ph-cmd"].map(
      (cli) => JSON.parse(readFileSync(listFile(cli), "utf-8")) as CommandList,
    ),
  };
  return cachedCli;
}

const SHELL = new Set(["bash", "sh", "shell", "zsh", "console"]);
const BINS: Record<string, string[] | undefined> = {
  ph: ["ph-cli", "ph-cmd"],
  "ph-cli": ["ph-cli"],
  "ph-cmd": ["ph-cmd"],
};
/**
 * The commands that run the next word as a command, with their options that
 * take a value.
 */
const PREFIXES: Record<string, string[] | undefined> = {
  npx: ["-p", "--package", "-c", "--call", "-w", "--workspace"],
  bunx: ["-p", "--package"],
  pnpx: ["--package"],
  pnpm: ["-C", "--dir", "-F", "--filter", "--package", "--workspace-dir"],
  yarn: ["--cwd"],
  npm: ["-p", "--package", "-c", "--call", "-w", "--workspace", "--prefix"],
  bun: ["--cwd"],
  env: ["-u", "--unset", "-C", "--chdir"],
  "cross-env": [],
  "cross-env-shell": [],
  sudo: ["-u", "--user", "-g", "--group"],
  time: [],
  nohup: [],
};
const PACKAGE_MANAGERS = new Set(["pnpm", "yarn", "npm", "bun"]);
/** A package manager's subcommands that run a binary. */
const RUN_SUBCOMMANDS = new Set(["exec", "dlx", "run", "x"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
/** `ph --help` and `ph --version` work without a command. */
const TOP_LEVEL = new Set(["--help", "-h", "--version", "-v"]);

export const isPlaceholder = (token: string) =>
  /^(<[^>]*>|\[[^\]]*\]|\.\.\.|…)$/.test(token) || /<[^>]+>/.test(token);

/** A shell command and the 1-based page line it starts on. */
export type ShellCommand = { line: number; words: string[] };

/**
 * Splits shell text into simple commands: joins `\` continuations, drops
 * comments, prompts and heredoc bodies, and splits on `&&`, `||`, `|`, `;`,
 * `(` and `)`. With `prompted`, as in a console session, a command starts
 * only on a line with a `$` prompt; the other lines are output.
 */
export function shellCommands(
  text: string,
  firstLine: number,
  prompted = false,
): ShellCommand[] {
  const commands: ShellCommand[] = [];
  const lines = text.split("\n");
  let words: string[] = [];
  let word: string | undefined;
  let start = firstLine;
  /** The delimiters of the heredocs whose bodies follow this line. */
  const heredocs: string[] = [];
  let heredocNext = false;
  const endWord = () => {
    if (word === undefined) return;
    const heredoc = /^<<(?!<)-?(.*)$/.exec(word);
    if (heredocNext) heredocs.push(word);
    else if (!heredoc) words.push(word);
    else if (heredoc[1]) heredocs.push(heredoc[1]);
    heredocNext = !!heredoc && !heredoc[1];
    word = undefined;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push({ line: start, words });
    words = [];
  };
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index];
    if (words.length === 0 && word === undefined) {
      start = firstLine + index;
      if (prompted && !/^\s*\$\s/.test(line)) continue;
      line = line.replace(/^\s*[$>]\s+/, "");
    }
    let quote: string | undefined;
    let continued = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (quote) {
        if (char === quote) quote = undefined;
        else if (
          quote === '"' &&
          char === "\\" &&
          /["\\$`]/.test(line[i + 1])
        ) {
          word = (word ?? "") + line[++i];
        } else word = (word ?? "") + char;
        continue;
      }
      if (char === "'" || char === '"') {
        quote = char;
        word ??= "";
      } else if (char === "\\" && i === line.trimEnd().length - 1) {
        continued = true;
        break;
      } else if (char === "\\") {
        word = (word ?? "") + (line[++i] ?? "");
      } else if (char === "#" && word === undefined) {
        break;
      } else if (/\s/.test(char)) {
        endWord();
      } else if (char === "&" && (word?.endsWith(">") || line[i + 1] === ">")) {
        word = (word ?? "") + char;
      } else if (char === "(" || char === ")") {
        endCommand();
        start = firstLine + index;
      } else if (char === "&" || char === "|" || char === ";") {
        endCommand();
        start = firstLine + index;
        if (line[i + 1] === char) i++;
      } else {
        word = (word ?? "") + char;
      }
    }
    if (continued) {
      endWord();
      continue;
    }
    endCommand();
    // A heredoc whose delimiter never comes was a misread: skip nothing.
    let end = index;
    while (heredocs.length > 0 && end + 1 < lines.length) {
      end++;
      if (lines[end].trim() === heredocs[0]) heredocs.shift();
    }
    if (heredocs.length === 0) index = end;
    heredocs.length = 0;
  }
  endCommand();
  return commands;
}

/** The binary and its arguments, when a shell command runs `ph`, `ph-cli` or `ph-cmd`. */
export function phInvocation(
  words: string[],
): { bin: string; args: string[] } | undefined {
  let i = 0;
  const skipOptions = (prefix: string) => {
    while (words[i]?.startsWith("-") && words[i] !== "--") {
      const takesValue =
        !words[i].includes("=") && PREFIXES[prefix]?.includes(words[i]);
      i += takesValue ? 2 : 1;
    }
    if (words[i] === "--") i++;
  };
  for (;;) {
    while (ASSIGNMENT.test(words[i] ?? "")) i++;
    const prefix = words[i];
    if (!prefix || !Object.hasOwn(PREFIXES, prefix)) break;
    i++;
    skipOptions(prefix);
    if (PACKAGE_MANAGERS.has(prefix) && RUN_SUBCOMMANDS.has(words[i])) {
      i++;
      skipOptions(prefix);
    }
  }
  const bin = words[i]
    ?.replace(/^@powerhousedao\//, "")
    .replace(/@[^@/]*$/, "");
  if (!bin || !BINS[bin]) return undefined;
  const args = words.slice(words[i + 1] === "--" ? i + 2 : i + 1);
  return { bin, args: withoutRedirections(args) };
}

/** Drops redirections such as `> out.log`, `2>&1` and `&>/dev/null`. */
function withoutRedirections(args: string[]): string[] {
  const kept: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const redirection = isPlaceholder(args[i])
      ? undefined
      : /^\d*(?:&>>?|>>?|<)(.*)$/.exec(args[i]);
    if (!redirection) kept.push(args[i]);
    else if (redirection[1] === "") i++;
  }
  return kept;
}

type Result = { findings: Finding[]; claims: Claim[] };

type Context = {
  page: string;
  line: number;
  text: string;
  out: Result;
};

function add(
  ctx: Context,
  severity: Severity,
  message: string,
  claim?: Omit<Claim, "page" | "line">,
) {
  ctx.out.findings.push({ page: ctx.page, line: ctx.line, message, severity });
  if (claim) ctx.out.claims.push({ page: ctx.page, line: ctx.line, ...claim });
}

function claim(ctx: Context, claim: Omit<Claim, "page" | "line">) {
  ctx.out.claims.push({ page: ctx.page, line: ctx.line, ...claim });
}

/** The commands a path names, by name or alias, in each list, with their CLI. */
function lookup(lists: CommandList[], words: string[]) {
  return lists.flatMap((list) => {
    const named = (path: string, word: string) => {
      const command = list.commands.find((c) => c.path === path);
      return (
        path.split(" ").at(-1) === word || !!command?.aliases.includes(word)
      );
    };
    const command = list.commands.find((command) => {
      const parts = command.path.split(" ");
      return (
        parts.length === words.length &&
        parts.every((_, index) =>
          named(parts.slice(0, index + 1).join(" "), words[index]),
        )
      );
    });
    return command ? [{ cli: list.cli, command }] : [];
  });
}

const optionNamed = (options: Option[], name: string) =>
  options.find((option) => option.name === name || option.short === name);

/** Resolves `ph <args>`: its command, then each flag. */
export function resolveInvocation(
  cli: Cli,
  bin: string,
  args: string[],
  ctx: Context,
) {
  const lists = cli.lists.filter((list) => BINS[bin]?.includes(list.cli));
  const first = args[0];
  if (first === undefined) return;
  if (isPlaceholder(first)) {
    claim(ctx, {
      kind: "command",
      text: ctx.text,
      note: "placeholder command, not checked",
    });
    return;
  }
  if (first.startsWith("-")) {
    if (TOP_LEVEL.has(first)) {
      claim(ctx, { kind: "flag", text: first, resolution: `${bin} ${first}` });
    } else {
      add(ctx, "error", `\`${bin} ${first}\`: ${bin} has no option ${first}`, {
        kind: "flag",
        text: first,
        note: "unknown",
      });
    }
    return;
  }

  let [found] = lookup(lists, [first]);
  let rest = args.slice(1);
  if (!found) {
    const hosts = lists.find((list) => list.hosts)?.hosts ?? {};
    if (first in hosts) {
      claim(ctx, {
        kind: "command",
        text: `${bin} ${first}`,
        resolution: `ph-cli run ${first} (a host ph init scaffolds)`,
      });
      checkRun(cli, ["run"], [first, ...rest], ctx);
      return;
    }
    add(ctx, "error", `\`${bin} ${first}\`: no such command`, {
      kind: "command",
      text: `${bin} ${first}`,
      note: "unknown",
    });
    return;
  }

  let path = [first];
  if (found.command.subcommands) {
    const next = rest[0];
    const isSubcommand =
      next !== undefined &&
      !next.startsWith("-") &&
      lookup(lists, [first, next]).length > 0;
    if (isSubcommand) {
      path = [first, next];
      rest = rest.slice(1);
    } else if (next !== undefined && isPlaceholder(next)) {
      claim(ctx, {
        kind: "command",
        text: `${bin} ${first} ${next}`,
        resolution: `${found.cli} ${found.command.path} <subcommand>`,
      });
      const children = found.command.subcommands.flatMap((name) => {
        const child = lookup(lists, [first, name]);
        if (child.length === 0) unlisted(ctx, found, name);
        return child;
      });
      checkFlags(children, rest.slice(1), ctx, `${bin} ${first} ${next}`);
      return;
    } else if (found.command.defaultSubcommand) {
      path = [first, found.command.defaultSubcommand];
    } else if (next === undefined || next.startsWith("-")) {
      if (next === undefined || next === "--help" || next === "-h") {
        claim(ctx, {
          kind: "command",
          text: `${bin} ${first}`,
          resolution: `${found.cli} ${found.command.path}`,
        });
        return;
      }
      add(
        ctx,
        "error",
        `\`${bin} ${first} ${next}\`: name one of its subcommands (${found.command.subcommands.join(", ")}) before flags`,
        { kind: "flag", text: next, note: "unknown" },
      );
      return;
    } else {
      add(
        ctx,
        "error",
        `\`${bin} ${first} ${next}\`: no such subcommand; ${first} has ${found.command.subcommands.join(", ")}`,
        { kind: "command", text: `${bin} ${first} ${next}`, note: "unknown" },
      );
      return;
    }
    const [sub] = lookup(lists, path);
    if (!sub) {
      unlisted(ctx, found, path[1]);
      return;
    }
    found = sub;
  }

  const shown = `${bin} ${path.join(" ")}`;
  claim(ctx, {
    kind: "command",
    text: shown,
    resolution: lookup(lists, path)
      .map(({ cli, command }) => `${cli} ${command.path}`)
      .join(", "),
  });
  if (found.command.path === "run") {
    checkRun(cli, path, rest, ctx);
    return;
  }
  checkFlags(lookup(lists, path), rest, ctx, shown);
}

/** `COMMANDS.json` names a subcommand that it doesn't list. */
function unlisted(
  ctx: Context,
  parent: { cli: string; command: Command },
  name: string,
) {
  add(
    ctx,
    "error",
    `\`${ctx.text}\`: ${parent.cli}'s COMMANDS.json names ${name} as a subcommand of ${parent.command.path} but has no \`${parent.command.path} ${name}\`: regenerate it`,
    {
      kind: "command",
      text: `${parent.command.path} ${name}`,
      note: "missing from COMMANDS.json",
    },
  );
}

/**
 * Checks the flags and the number of positionals in `args` against any of
 * `commands`; the positionals are left to the commands' own parsers.
 */
function checkFlags(
  candidates: { cli: string; command: Command }[],
  args: string[],
  ctx: Context,
  shown: string,
) {
  if (candidates.length === 0) return;
  const commands = candidates.map(({ command }) => command);
  const resolution = (name: string, kind: "options" | "flags") =>
    candidates
      .filter(({ command }) => optionNamed(command[kind], name))
      .map(({ cli, command }) => `${cli} ${command.path} ${name}`)
      .join(", ");
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === "--") break;
    // A lone `-` stands for stdin.
    if (token === "-") continue;
    if (!token.startsWith("-")) {
      positionals.push(token);
      continue;
    }
    const name = token.split("=")[0];
    if (isPlaceholder(name)) continue;
    const option = commands.find((command) =>
      optionNamed(command.options, name),
    );
    const flag = commands.find((command) => optionNamed(command.flags, name));
    if (option) {
      claim(ctx, {
        kind: "flag",
        text: name,
        resolution: resolution(name, "options"),
      });
      const value = token.includes("=")
        ? token.slice(token.indexOf("=") + 1)
        : args[i + 1];
      if (value === "") {
        add(
          ctx,
          "error",
          `\`${shown} ${name} ""\`: the parser never binds an empty value, so ${name} keeps its default. Show the setting that clears it instead.`,
        );
      }
      if (!token.includes("=")) i++;
    } else if (flag) {
      claim(ctx, {
        kind: "flag",
        text: name,
        resolution: resolution(name, "flags"),
      });
    } else if (commands.some((command) => command.forwardsUnknownFlags)) {
      claim(ctx, {
        kind: "flag",
        text: name,
        note: `${shown} passes it on`,
      });
    } else {
      add(ctx, "error", `\`${shown}\` has no option ${name}`, {
        kind: "flag",
        text: name,
        note: "unknown",
      });
      if (!token.includes("=") && args[i + 1] && !args[i + 1].startsWith("-")) {
        i++;
      }
    }
  }
  const max = Math.max(
    ...commands.map((command) =>
      command.arguments.some((arg) => arg.variadic)
        ? Infinity
        : command.arguments.length,
    ),
  );
  if (positionals.length > max) {
    add(
      ctx,
      "error",
      `\`${shown}\` takes ${max === 0 ? "no arguments" : `at most ${max} argument${max === 1 ? "" : "s"}`}, and the page passes ${positionals.map((p) => `\`${p}\``).join(", ")}`,
    );
  }
}

/** `ph run <host> [verb] ...`: run's own flags, then the host's runners'. */
function checkRun(cli: Cli, path: string[], args: string[], ctx: Context) {
  const ph = cli.lists.find((list) => list.cli === "ph-cli");
  const run = ph?.commands.find((command) => command.path === "run");
  if (!ph || !run) return;
  const own = [...run.options, ...run.flags];
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === "--" || token === "-") continue;
    const name = token.split("=")[0];
    if (!token.startsWith("-")) {
      if (positionals.length < 2) positionals.push(token);
      continue;
    }
    if (isPlaceholder(name)) continue;
    const mine = optionNamed(own, name);
    if (mine) {
      claim(ctx, {
        kind: "flag",
        text: name,
        resolution: `ph-cli run ${name}`,
      });
      if (optionNamed(run.options, name) && !token.includes("=")) i++;
      continue;
    }
    const [host, verb] = positionals;
    const takesValue = runnerFlag(ph, host, verb, name, ctx);
    if (takesValue && !token.includes("=")) i++;
  }
}

/** Checks a flag `ph run <host> [verb]` passes to the host's runners. Returns whether it takes a value. */
function runnerFlag(
  ph: CommandList,
  host: string | undefined,
  typedVerb: string | undefined,
  name: string,
  ctx: Context,
): boolean {
  const runners = ph.runners ?? {};
  const anyHost = host === undefined || isPlaceholder(host);
  const members = anyHost ? Object.keys(runners) : ph.hosts?.[host];
  if (!members?.length) {
    add(
      ctx,
      "warning",
      `\`ph run ${host}\`: ${name} goes to the host's runner, and ${host} has no runner schema to check it against`,
      { kind: "flag", text: name, note: `no runner schema for ${host}` },
    );
    return false;
  }
  const schemas = members.map((member) => ({
    member,
    args: runners[member],
  }));
  const named = schemas.filter(
    ({ args }) => args.memberOptions?.[name] !== undefined,
  );
  const where = anyHost ? "any runner" : `hosts/${host}`;
  if (named.length === 1 || (anyHost && named.length > 0)) {
    claim(ctx, {
      kind: "flag",
      text: name,
      resolution: `runner ${named[0].member} ${named[0].args.memberOptions?.[name]}`,
    });
    return true;
  }
  const accepting = schemas.filter(
    ({ args }) => args.options.includes(name) || args.flags.includes(name),
  );
  const aliases = schemas.flatMap(({ args }) =>
    Object.entries(args.memberOptions ?? {})
      .filter(([, option]) => option === name)
      .map(([alias]) => alias),
  );
  if (members.length > 1 && aliases.length > 0 && !anyHost) {
    add(
      ctx,
      "error",
      `\`ph run ${host}\`: ${name} doesn't say which member it is for; use ${aliases.join(" or ")}`,
      { kind: "flag", text: name, note: "ambiguous in a compound host" },
    );
    return true;
  }
  // Unknown for a placeholder, and for a compound without a verb: its
  // members run their own defaultVerb, which COMMANDS.json does not record.
  const verb =
    typedVerb !== undefined
      ? isPlaceholder(typedVerb)
        ? undefined
        : typedVerb
      : members.length === 1 && !anyHost
        ? "run"
        : undefined;
  const reading = accepting.filter(
    ({ args }) =>
      verb === undefined ||
      !Object.hasOwn(args.onlyFor ?? {}, name) ||
      (args.onlyFor?.[name] ?? []).includes(verb),
  );
  if (accepting.length > 0 && reading.length === 0) {
    const verbs = [
      ...new Set(accepting.flatMap(({ args }) => args.onlyFor?.[name] ?? [])),
    ];
    add(
      ctx,
      "error",
      `\`ph run ${[host, typedVerb].filter(Boolean).join(" ")}\`: ${name} is read only with ${verbs.join(" or ") || "no verb"}`,
      { kind: "flag", text: name, note: "another verb's argument" },
    );
    return accepting.some(({ args }) => args.options.includes(name));
  }
  if (accepting.length > 0) {
    claim(ctx, {
      kind: "flag",
      text: name,
      resolution: reading
        .map(({ member }) => `runner ${member} ${name}`)
        .join(", "),
    });
    return accepting.some(({ args }) => args.options.includes(name));
  }
  const retired = schemas.find(({ args }) => args.retired?.[name]);
  if (retired) {
    add(
      ctx,
      "error",
      `\`ph run ${host}\`: ${name} is retired and has no effect: ${retired.args.retired?.[name]}`,
      { kind: "flag", text: name, note: "retired" },
    );
    return false;
  }
  add(ctx, "error", `\`ph run ${host}\`: ${where} accepts no ${name}`, {
    kind: "flag",
    text: name,
    note: "unknown",
  });
  return false;
}

/** The `ph` commands a page names, with the line of each. */
export function pageInvocations(page: Page) {
  const found: { line: number; text: string; bin: string; args: string[] }[] =
    [];
  // Inline code names a command only with arguments: `ph` alone is the tool.
  const collect = (commands: ShellCommand[], inline = false) => {
    for (const { line, words } of commands) {
      const invocation = phInvocation(words);
      if (invocation && (!inline || invocation.args.length > 0))
        found.push({ line, text: words.join(" "), ...invocation });
    }
  };
  for (const fence of page.fences) {
    if (SHELL.has(fence.lang)) {
      collect(
        shellCommands(fence.value, fence.line + 1, fence.lang === "console"),
      );
    }
  }
  for (const code of page.inlineCode) {
    collect(shellCommands(code.value, code.line), true);
  }
  return found;
}

/** Every `ph` command and flag in the pages, resolved against both CLIs. */
export function checkCli(docs: Docs, cli: Cli = repoCli()): Result {
  const out: Result = { findings: [], claims: [] };
  for (const page of allPages(docs)) {
    for (const { line, text, bin, args } of pageInvocations(page)) {
      resolveInvocation(cli, bin, args, { page: page.path, line, text, out });
    }
  }
  return out;
}

export const cliCommands: Check = {
  name: "ph commands and flags exist",
  category: "names",
  run: (docs) => checkCli(docs).findings,
};
