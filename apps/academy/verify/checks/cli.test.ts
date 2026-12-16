import { describe, expect, it } from "vitest";
import { readPage, type Docs } from "../pages.ts";
import { checkCli, phInvocation, shellCommands, type Cli } from "./cli.ts";

const docsOf = (body: string): Docs => {
  const page = readPage(
    "01-get-started/01-page.md",
    `---\ntitle: Page\ndescription: A page.\n---\n\n# Page\n\n${body}`,
  );
  return { root: "", pages: [page], files: [page.path], references: [] };
};

/** `severity line: message` for each finding of a page with `body`. */
const findings = (body: string, cli?: Cli) =>
  checkCli(docsOf(body), cli).findings.map(
    ({ severity, line, message }) => `${severity} ${line}: ${message}`,
  );

const fence = (lines: string) => "```bash\n" + lines + "\n```\n";

describe("shellCommands", () => {
  it("joins continuations, drops comments and prompts, and splits on operators", () => {
    const text = [
      "# set up",
      "$ ph generate editor \\",
      '  --name "Todo List" # the editor',
      "ph build && ph publish --tag dev | tee log; echo done",
    ].join("\n");
    expect(shellCommands(text, 10)).toEqual([
      { line: 11, words: ["ph", "generate", "editor", "--name", "Todo List"] },
      { line: 13, words: ["ph", "build"] },
      { line: 13, words: ["ph", "publish", "--tag", "dev"] },
      { line: 13, words: ["tee", "log"] },
      { line: 13, words: ["echo", "done"] },
    ]);
  });

  it("keeps the & of a redirection in its word", () => {
    expect(shellCommands("ph vetra 2>&1 | tee vetra.log", 1)).toEqual([
      { line: 1, words: ["ph", "vetra", "2>&1"] },
      { line: 1, words: ["tee", "vetra.log"] },
    ]);
    expect(shellCommands("ph vetra &>/dev/null & echo started", 1)).toEqual([
      { line: 1, words: ["ph", "vetra", "&>/dev/null"] },
      { line: 1, words: ["echo", "started"] },
    ]);
  });

  it("ends a command at a subshell's parentheses", () => {
    expect(shellCommands("(cd app && ph init)", 1)).toEqual([
      { line: 1, words: ["cd", "app"] },
      { line: 1, words: ["ph", "init"] },
    ]);
  });

  it("reads only the prompt lines of a console session", () => {
    expect(shellCommands("$ ph --version\nph 6.3.0", 1, true)).toEqual([
      { line: 1, words: ["ph", "--version"] },
    ]);
  });

  it("skips heredoc bodies up to their delimiter", () => {
    const text = [
      "cat <<'EOF' > notes.txt",
      "ph frobnicate",
      "EOF",
      "cat <<-END",
      "\tph frobnicate",
      "\tEND",
      "ph init my-app",
      "cat << DONE | tee log",
      "ph frobnicate",
      "DONE",
      "grep ph <<< 'ph frobnicate'",
    ].join("\n");
    expect(shellCommands(text, 1)).toEqual([
      { line: 1, words: ["cat", ">", "notes.txt"] },
      { line: 4, words: ["cat"] },
      { line: 7, words: ["ph", "init", "my-app"] },
      { line: 8, words: ["cat"] },
      { line: 8, words: ["tee", "log"] },
      { line: 11, words: ["grep", "ph", "<<<", "ph frobnicate"] },
    ]);
  });

  it("reads a shift as no heredoc, and skips nothing when a delimiter never comes", () => {
    expect(
      shellCommands("echo $((1<<2))\nph init a\ncat <<EOF\nph build", 1),
    ).toEqual([
      { line: 1, words: ["echo", "$"] },
      { line: 1, words: ["1<<2"] },
      { line: 2, words: ["ph", "init", "a"] },
      { line: 3, words: ["cat"] },
      { line: 4, words: ["ph", "build"] },
    ]);
  });

  it("reads backslash escapes outside quotes and inside double quotes", () => {
    expect(
      shellCommands(String.raw`ph init "a \"b\" c" 'd\e' f\ g`, 1)[0].words,
    ).toEqual(["ph", "init", 'a "b" c', String.raw`d\e`, "f g"]);
  });

  it("keeps a # inside a word or quotes", () => {
    expect(shellCommands("ph install a#b 'c # d'", 1)[0].words).toEqual([
      "ph",
      "install",
      "a#b",
      "c # d",
    ]);
  });
});

describe("phInvocation", () => {
  it("finds the binary behind env assignments and package-manager prefixes", () => {
    expect(phInvocation(["PORT=1", "pnpm", "exec", "ph-cli", "mcp"])).toEqual({
      bin: "ph-cli",
      args: ["mcp"],
    });
    expect(phInvocation(["npx", "ph-cmd", "init"])?.bin).toBe("ph-cmd");
    expect(phInvocation(["pnpm", "install"])).toBeUndefined();
  });

  it("finds the binary behind exec, filters, directories and wrapper commands", () => {
    const bin = (line: string) => phInvocation(line.split(" "));
    for (const line of [
      "pnpm exec ph init",
      "pnpm --filter app exec ph init",
      "pnpm -F app exec -- ph init",
      "pnpm -C app ph init",
      "pnpm --dir=app ph init",
      "npm exec --workspace app -- ph init",
      "yarn --cwd app ph init",
      "bun x ph init",
      "npx -p @powerhousedao/ph-cmd ph init",
      "npx --package=@powerhousedao/ph-cmd ph init",
      "env PH_X=1 ph init",
      "env -u HOME ph init",
      "cross-env X=1 ph init",
      "sudo -u me ph init",
      "time ph init",
      "lower_case=1 ph init",
      "sudo env X=1 pnpm exec ph init",
    ]) {
      expect(bin(line), line).toEqual({ bin: "ph", args: ["init"] });
    }
    expect(bin("pnpm -w exec ph init")).toEqual({ bin: "ph", args: ["init"] });
    expect(bin("npm -w ph run build")).toBeUndefined();
    expect(bin("env")).toBeUndefined();
  });

  it("skips a runner's flags and the -- before the arguments", () => {
    expect(phInvocation(["yarn", "exec", "ph-cli", "--", "init"])).toEqual({
      bin: "ph-cli",
      args: ["init"],
    });
    expect(phInvocation(["npx", "-y", "ph-cmd", "init"])?.bin).toBe("ph-cmd");
    expect(
      phInvocation(["npx", "--yes", "@powerhousedao/ph-cmd", "init"])?.bin,
    ).toBe("ph-cmd");
  });

  it("drops a version from the binary and redirections from the arguments", () => {
    expect(phInvocation(["npx", "ph-cmd@latest", "init", "my-app"])).toEqual({
      bin: "ph-cmd",
      args: ["init", "my-app"],
    });
    expect(
      phInvocation(["pnpm", "dlx", "@powerhousedao/ph-cli@6.3.0-dev.18", "mcp"])
        ?.bin,
    ).toBe("ph-cli");
    expect(
      phInvocation(["ph", "init", "<name>", ">", "init.log", "2>&1"])?.args,
    ).toEqual(["init", "<name>"]);
    expect(
      phInvocation(["ph", "vetra", "&>/dev/null", "<", "in.txt"])?.args,
    ).toEqual(["vetra"]);
  });
});

describe("the CLI check", () => {
  it("accepts commands, subcommands, aliases, options and their values", () => {
    expect(
      findings(
        fence(
          [
            'ph generate processor --name "Todo Index" --type relationalDb --document-types acme/todo-list',
            "ph connect config --renown-url https://renown.id",
            "ph publish",
            "ph unpublish @acme/pkg@1.0.0 --yes",
            "ph run switchboard --port=4001",
            "ph install --local @acme/invoicing --allow-build esbuild",
            "npx ph-cmd init my-app --pnpm",
            "pnpm exec ph-cli mcp --start-timeout 300",
            "ph --version",
            "ph init my-app > init.log 2>&1",
            "ph vetra 2>&1 | tee vetra.log",
          ].join("\n"),
        ),
      ),
    ).toEqual([]);
  });

  it("names an unknown command, subcommand or flag at its line", () => {
    expect(
      findings(
        fence(
          [
            "ph generate editor --nme Todo",
            "ph frobnicate",
            "ph-cmd generate editor",
            "ph init my-app extra",
            "ph model --json",
            "npx ph-cmd@latest init my-app --nope",
          ].join("\n"),
        ),
      ),
    ).toEqual([
      "error 9: `ph generate editor` has no option --nme",
      "error 10: `ph frobnicate`: no such command",
      "error 11: `ph-cmd generate`: no such command",
      "error 12: `ph init` takes at most 1 argument, and the page passes `my-app`, `extra`",
      "error 13: `ph model --json`: name one of its subcommands (check, inspect) before flags",
      "error 14: `ph-cmd init` has no option --nope",
    ]);
  });

  it("names a command's subcommands and why a runner flag is retired", () => {
    const command = {
      aliases: [],
      arguments: [],
      options: [],
      flags: [],
      forwardsUnknownFlags: false,
    };
    const cli: Cli = {
      lists: [
        {
          cli: "ph-cli",
          commands: [
            { ...command, path: "generate", subcommands: ["editor", "app"] },
            { ...command, path: "generate editor" },
            { ...command, path: "generate app" },
            { ...command, path: "run" },
          ],
          runners: {
            switchboard: {
              options: [],
              flags: [],
              retired: { "--watch": "it is no longer needed." },
            },
          },
          hosts: { switchboard: ["switchboard"] },
        },
      ],
    };
    expect(
      findings(fence("ph generate edtor\nph run switchboard --watch"), cli),
    ).toEqual([
      "error 9: `ph generate edtor`: no such subcommand; generate has editor, app",
      "error 10: `ph run switchboard`: --watch is retired and has no effect: it is no longer needed.",
    ]);
  });

  it("checks a runner flag only some verbs read against the verb", () => {
    const builds = {
      options: [],
      flags: ["--x"],
      onlyFor: { "--x": ["build"] },
    };
    const cli: Cli = {
      lists: [
        {
          cli: "ph-cli",
          commands: [
            {
              path: "run",
              aliases: [],
              arguments: [],
              options: [],
              flags: [],
              forwardsUnknownFlags: false,
            },
          ],
          runners: { connect: builds, switchboard: builds },
          hosts: {
            connect: ["connect"],
            vetra: ["switchboard", "connect"],
          },
        },
      ],
    };
    expect(
      findings(
        fence(
          [
            "ph run connect build --x",
            "ph run vetra --x",
            "ph run connect <verb> --x",
            "ph run connect dev --x",
            "ph run connect --x",
            "ph run vetra dev --x",
          ].join("\n"),
        ),
        cli,
      ),
    ).toEqual([
      "error 12: `ph run connect dev`: --x is read only with build",
      "error 13: `ph run connect`: --x is read only with build",
      "error 14: `ph run vetra dev`: --x is read only with build",
    ]);
  });

  it("checks inline code that runs ph", () => {
    expect(
      findings("Run `ph build --relase`, not `ph build` or `phase`."),
    ).toEqual(["error 8: `ph build` has no option --relase"]);
    expect(findings("Run `npm exec ph nope` or `PH_X=1 ph nope`.")).toEqual([
      "error 8: `ph nope`: no such command",
      "error 8: `ph nope`: no such command",
    ]);
  });

  it("reads console output as output and runner flags as the runner's", () => {
    expect(
      findings(
        [
          "```console",
          "$ ph --version",
          "ph 6.3.0",
          "```",
          "",
          fence(
            [
              "yarn exec ph-cli -- <command>",
              "npx -y ph-cmd nope",
              "(cd app && ph frobnicate)",
            ].join("\n"),
          ),
        ].join("\n"),
      ),
    ).toEqual([
      "error 15: `ph-cmd nope`: no such command",
      "error 16: `ph frobnicate`: no such command",
    ]);
  });

  it("names an option given an empty value, which sets nothing", () => {
    expect(
      findings(
        fence(
          'ph connect config --home-background ""\nph connect config --sentry-dsn=\nph connect config --sentry-dsn ""  --sentry-env dev\nph connect config --sentry-env dev',
        ),
      ),
    ).toEqual([
      'error 9: `ph connect config --home-background ""`: the parser never binds an empty value, so --home-background keeps its default. Show the setting that clears it instead.',
      'error 10: `ph connect config --sentry-dsn ""`: the parser never binds an empty value, so --sentry-dsn keeps its default. Show the setting that clears it instead.',
      'error 11: `ph connect config --sentry-dsn ""`: the parser never binds an empty value, so --sentry-dsn keeps its default. Show the setting that clears it instead.',
    ]);
  });

  it("passes flags on for commands that forward them", () => {
    expect(findings(fence("ph publish --tag dev --otp 123456"))).toEqual([]);
  });

  it("asks for connect's subcommand when a flag follows it", () => {
    expect(findings(fence("ph connect --port 3000"))).toEqual([
      "error 9: `ph connect --port`: name one of its subcommands (config) before flags",
    ]);
    expect(findings(fence("ph connect config --outDir build"))).toEqual([
      "error 9: `ph connect config` has no option --outDir",
    ]);
  });

  it("reads a lone - as stdin, not as an argument or a flag", () => {
    expect(
      findings(fence("ph generate document-model -\nph run connect -")),
    ).toEqual([]);
  });

  it("names a subcommand COMMANDS.json lists but doesn't have, without throwing", () => {
    const command = {
      aliases: [],
      arguments: [],
      options: [],
      flags: [],
      forwardsUnknownFlags: false,
    };
    const cli: Cli = {
      lists: [
        {
          cli: "ph-cli",
          commands: [
            {
              ...command,
              path: "connect",
              subcommands: ["studio"],
              defaultSubcommand: "studio",
            },
          ],
        },
      ],
    };
    const missing =
      "ph-cli's COMMANDS.json names studio as a subcommand of connect but has no `connect studio`: regenerate it";
    expect(findings(fence("ph connect --port 1"), cli)).toEqual([
      `error 9: \`ph connect --port 1\`: ${missing}`,
    ]);
    expect(findings(fence("ph connect <verb> --port 1"), cli)).toEqual([
      `error 9: \`ph connect <verb> --port 1\`: ${missing}`,
    ]);
  });

  it("leaves placeholders alone and checks flags against every candidate", () => {
    expect(
      findings(
        fence(
          [
            "ph <command> --help",
            "ph generate <kind> --name <name>",
            "ph connect config --<field> <value>",
            "ph run <host> --explain drives",
            "ph host check <host>",
          ].join("\n"),
        ),
      ),
    ).toEqual([]);
    expect(findings(fence("ph generate <kind> --colour red"))).toEqual([
      "error 9: `ph generate <kind>` has no option --colour",
    ]);
  });

  it("checks ph run flags against the host's runners", () => {
    expect(
      findings(
        fence(
          [
            "ph run connect --port 3001 --open",
            "ph run dev --switchboard-port 4001 --connect-port 3001",
            "ph run switchboard --port 4001",
            "ph run dev --stop",
            "ph desktop dev",
          ].join("\n"),
        ),
      ),
    ).toEqual([]);
    expect(
      findings(
        fence(
          [
            "ph run dev --port 4001",
            "ph run connect --db-path ./db",
            "ph run lab --port 1",
            "ph vetra-x",
          ].join("\n"),
        ),
      ),
    ).toEqual([
      "error 9: `ph run dev`: --port doesn't say which member it is for; use --switchboard-port or --connect-port",
      "error 10: `ph run connect`: hosts/connect accepts no --db-path",
      "warning 11: `ph run lab`: --port goes to the host's runner, and lab has no runner schema to check it against",
      "error 12: `ph vetra-x`: no such command",
    ]);
  });

  it("records each command and flag with its resolution", () => {
    const { claims } = checkCli(
      docsOf(fence("ph run dev --connect-port 3001")),
    );
    expect(claims).toEqual([
      expect.objectContaining({
        kind: "command",
        text: "ph run",
        resolution: "ph-cli run",
        line: 9,
      }),
      expect.objectContaining({
        kind: "flag",
        text: "--connect-port",
        resolution: "runner connect --port",
      }),
    ]);
  });
});
