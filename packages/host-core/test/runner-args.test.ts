import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkRunnerArgv,
  isRunnerArgsSchema,
  runnerReads,
  splitCompoundArgv,
  splitRunArgv,
  type RunnerArgsSchema,
} from "../src/runner-args.js";
import { RunnerError } from "../src/runner-resolver.js";

const switchboard: RunnerArgsSchema = {
  options: ["--port", "--db-path", "--remote-drives"],
  flags: ["--strictPort", "--https"],
  memberOptions: { "--switchboard-port": "--port" },
  retired: {
    "--watch": "it is no longer needed.",
    "--disable-connect": "use `ph run switchboard dev` instead.",
  },
};

const connect: RunnerArgsSchema = {
  options: ["--port", "--host"],
  flags: ["--strictPort", "--open"],
  memberOptions: { "--connect-port": "--port" },
  retired: { "--watch": "it is no longer needed." },
};

const members = [
  {
    key: "vetra-switchboard",
    runner: "sb-runner",
    schema: switchboard,
    verb: "run",
  },
  {
    key: "vetra-studio",
    runner: "connect-runner",
    schema: connect,
    verb: "run",
  },
];

/** A runner whose build alone reads a switch. */
const builds = (schema: RunnerArgsSchema): RunnerArgsSchema => ({
  ...schema,
  flags: [...schema.flags, "--ignore-type-errors"],
  onlyFor: { "--ignore-type-errors": ["build"] },
});

const buildingMembers = (verb: string) =>
  members.map((m) => ({ ...m, schema: builds(m.schema), verb }));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("splitRunArgv", () => {
  it("reads the host and the verb, and nothing else, from a bare run", () => {
    expect(splitRunArgv(["vetra"])).toEqual({
      host: "vetra",
      own: [],
      argv: [],
    });
    expect(splitRunArgv(["vetra", "dev"])).toEqual({
      host: "vetra",
      verb: "dev",
      own: [],
      argv: [],
    });
  });

  it("hands what follows the host and the verb to the runner", () => {
    expect(
      splitRunArgv(["switchboard", "dev", "--port", "4001", "--strictPort"]),
    ).toEqual({
      host: "switchboard",
      verb: "dev",
      own: [],
      argv: ["--port", "4001", "--strictPort"],
    });
  });

  it("does not read a runner argument's value as the verb", () => {
    expect(splitRunArgv(["switchboard", "--port", "4001"])).toEqual({
      host: "switchboard",
      own: [],
      argv: ["--port", "4001"],
    });
  });

  it("keeps `ph run`'s own arguments, wherever they are", () => {
    expect(
      splitRunArgv(["--debug", "vetra", "--port=1", "--explain", "drives"]),
    ).toEqual({
      host: "vetra",
      own: ["--debug", "--explain", "drives"],
      argv: ["--port=1"],
    });
    expect(splitRunArgv(["vetra", "--explain=outputs", "-h"]).own).toEqual([
      "--explain=outputs",
      "-h",
    ]);
    expect(splitRunArgv(["vetra", "--stop"])).toEqual({
      host: "vetra",
      own: ["--stop"],
      argv: [],
    });
  });

  it("hands over everything after a literal `--`", () => {
    expect(splitRunArgv(["vetra", "run", "--", "--debug", "x"])).toEqual({
      host: "vetra",
      verb: "run",
      own: [],
      argv: ["--debug", "x"],
    });
  });
});

describe("isRunnerArgsSchema", () => {
  it("takes the declared shape only", () => {
    expect(isRunnerArgsSchema(switchboard)).toBe(true);
    expect(isRunnerArgsSchema({ options: [], flags: [] })).toBe(true);
    expect(isRunnerArgsSchema(undefined)).toBe(false);
    expect(isRunnerArgsSchema({ options: ["--port"] })).toBe(false);
    expect(isRunnerArgsSchema({ options: [1], flags: [] })).toBe(false);
    expect(
      isRunnerArgsSchema({ options: [], flags: [], passthrough: true }),
    ).toBe(true);
    expect(
      isRunnerArgsSchema({ options: [], flags: [], passthrough: "yes" }),
    ).toBe(false);
  });
});

describe("checkRunnerArgv", () => {
  const target = { host: "switchboard", runner: "sb-runner", verb: "run" };

  it("returns the accepted arguments as typed", () => {
    expect(
      checkRunnerArgv(["--port", "4001", "--db-path=./x", "--strictPort"], {
        ...target,
        schema: switchboard,
      }),
    ).toEqual(["--port", "4001", "--db-path=./x", "--strictPort"]);
  });

  it("takes no arguments as none, schema or not", () => {
    expect(checkRunnerArgv([], { ...target, schema: undefined })).toEqual([]);
  });

  it("refuses an unknown argument, naming the host, the runner and what it accepts", () => {
    const check = () =>
      checkRunnerArgv(["--port", "4001", "--interactive"], {
        ...target,
        schema: switchboard,
      });
    expect(check).toThrow(RunnerError);
    expect(check).toThrow(
      /hosts\/switchboard: its runner sb-runner does not accept --interactive\./,
    );
    expect(check).toThrow(
      /It accepts: --port, --db-path, --remote-drives, --strictPort, --https\./,
    );
  });

  it("refuses any argument for a runner without a schema", () => {
    expect(() =>
      checkRunnerArgv(["--port", "4001"], { ...target, schema: undefined }),
    ).toThrow(
      /hosts\/switchboard: its runner sb-runner accepts no arguments, but got: --port 4001/,
    );
  });

  it("refuses an option without its value", () => {
    expect(() =>
      checkRunnerArgv(["--port"], { ...target, schema: switchboard }),
    ).toThrow(/--port needs a value/);
  });

  it("hands a passthrough runner every argument as typed", () => {
    const argv = ["hello", "--name", "Ada", "-i", "--port=1", "--", "x"];
    expect(
      checkRunnerArgv(argv, {
        host: "cli",
        runner: "cli-runner",
        schema: { options: [], flags: [], passthrough: true },
        verb: "run",
      }),
    ).toEqual(argv);
  });

  it("accepts a retired switch with one warning and drops it", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      checkRunnerArgv(["--watch", "--port", "4001", "--disable-connect"], {
        ...target,
        schema: switchboard,
      }),
    ).toEqual(["--port", "4001"]);
    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([
      "--watch is retired and has no effect: it is no longer needed.",
      "--disable-connect is retired and has no effect: use `ph run switchboard dev` instead.",
    ]);
  });
});

describe("checkRunnerArgv with arguments only some verbs read", () => {
  const target = {
    host: "connect",
    runner: "connect-runner",
    schema: builds(connect),
  };

  it("hands the argument to a verb that reads it", () => {
    expect(
      checkRunnerArgv(["--ignore-type-errors", "--port", "1"], {
        ...target,
        verb: "build",
      }),
    ).toEqual(["--ignore-type-errors", "--port", "1"]);
  });

  it("refuses it for any other verb, naming the verbs that read it", () => {
    for (const verb of ["dev", "run", "serve"]) {
      const check = () =>
        checkRunnerArgv(["--port", "1", "--ignore-type-errors"], {
          ...target,
          verb,
        });
      expect(check).toThrow(RunnerError);
      expect(check).toThrow(
        `hosts/connect: the verb "${verb}" does not take --ignore-type-errors.`,
      );
      expect(check).toThrow(/Pass --ignore-type-errors only with build\./);
    }
  });

  it("reads an inherited name such as constructor at every verb", () => {
    const schema: RunnerArgsSchema = {
      options: [],
      flags: ["constructor", "toString", "--ignore-type-errors"],
      onlyFor: { "--ignore-type-errors": ["build"] },
    };
    for (const name of ["constructor", "toString", "__proto__"]) {
      expect(runnerReads(schema, name, "dev")).toBe(true);
    }
    expect(
      checkRunnerArgv(["constructor"], { ...target, schema, verb: "dev" }),
    ).toEqual(["constructor"]);
  });

  it("ignores onlyFor of another shape, as before the field existed, and warns once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const onlyFor of [["build", "dev"], null, { "--open": "build" }]) {
      warn.mockClear();
      const schema = { ...connect, onlyFor };
      expect(isRunnerArgsSchema(schema)).toBe(true);
      for (let i = 0; i < 2; i++) {
        expect(
          checkRunnerArgv(["--open"], { ...target, schema, verb: "dev" }),
        ).toEqual(["--open"]);
      }
      expect(warn.mock.calls).toEqual([
        [
          "connect-runner: argsSchema.onlyFor must map argument names to lists of verbs; ignored.",
        ],
      ]);
    }
  });

  it("ignores an onlyFor name the schema does not accept, and warns once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Keyed as a cmd-ts argument key, not as typed: no restriction applies.
    const schema = {
      ...connect,
      flags: [...connect.flags, "--ignore-type-errors"],
      onlyFor: { ignoreTypeErrors: ["build"], "--open": ["build"] },
    };
    for (let i = 0; i < 2; i++) {
      expect(
        checkRunnerArgv(["--ignore-type-errors"], {
          ...target,
          schema,
          verb: "dev",
        }),
      ).toEqual(["--ignore-type-errors"]);
    }
    expect(() =>
      checkRunnerArgv(["--open"], { ...target, schema, verb: "dev" }),
    ).toThrow('the verb "dev" does not take --open');
    expect(warn.mock.calls).toEqual([
      [
        "connect-runner: argsSchema.onlyFor names ignoreTypeErrors, which its options and flags do not; ignored.",
      ],
    ]);
  });

  it("says where a verb typed after the arguments goes", () => {
    const check = (argv: string[]) => () =>
      checkRunnerArgv(argv, {
        ...target,
        verb: "run",
        verbs: ["build", "dev", "run"],
      });
    expect(check(["--ignore-type-errors", "build"])).toThrow(
      "does not accept build.\n" +
        "  Hint: build is a verb: it goes right after the host name. It accepts: --port, --host, --strictPort, --open. Pass --ignore-type-errors only with build.",
    );
    // Not a verb: no such hint.
    expect(check(["true"])).toThrow(
      /does not accept true\.\n {2}Hint: It accepts: /,
    );
  });

  it("names a misplaced argument beside an unknown one", () => {
    expect(() =>
      checkRunnerArgv(["--ignore-type-errors", "--bogus"], {
        ...target,
        verb: "dev",
      }),
    ).toThrow(
      /does not accept --bogus\.\n {2}Hint: It accepts: --port, --host, --strictPort, --open\. Pass --ignore-type-errors only with build\.$/,
    );
  });

  it("leaves out of the accepted list what the verb does not read", () => {
    const check = (verb: string) => () =>
      checkRunnerArgv(["--bogus"], { ...target, verb });
    expect(check("dev")).toThrow(
      /It accepts: --port, --host, --strictPort, --open\.$/,
    );
    expect(check("build")).toThrow(
      /It accepts: --port, --host, --strictPort, --open, --ignore-type-errors\.$/,
    );
  });

  it("names every misplaced argument, and says when no verb takes one", () => {
    const schema: RunnerArgsSchema = {
      options: [],
      flags: ["--a", "--b"],
      onlyFor: { "--a": ["build", "serve"], "--b": [] },
    };
    const check = () =>
      checkRunnerArgv(["--a", "--b"], { ...target, schema, verb: "dev" });
    expect(check).toThrow(
      'hosts/connect: the verb "dev" does not take --a, --b.\n' +
        "  Hint: Pass --a only with build or serve. No verb takes --b.",
    );
  });
});

describe("splitCompoundArgv", () => {
  it("refuses arguments when no member runs the verb", () => {
    expect(splitCompoundArgv([], "desk", [])).toEqual(new Map());
    expect(() =>
      splitCompoundArgv(["--ignore-type-errors"], "desk", []),
    ).toThrow(
      "hosts/desk: no member runs this verb, so it takes no arguments, but got: --ignore-type-errors",
    );
  });

  it("says where a verb typed after the arguments goes", () => {
    expect(() =>
      splitCompoundArgv(
        ["--ignore-type-errors", "build"],
        "vetra",
        buildingMembers("run").map((m) => ({
          ...m,
          verbs: ["build", "dev", "run"],
        })),
      ),
    ).toThrow(
      /no member accepts build\.[\s\S]*\n {2}Hint: build is a verb: it goes right after the host name\. Pass --ignore-type-errors only with build\.$/,
    );
  });

  it("gives every member nothing when there are no arguments", () => {
    expect(splitCompoundArgv([], "vetra", members)).toEqual(
      new Map([
        ["vetra-switchboard", []],
        ["vetra-studio", []],
      ]),
    );
  });

  it("routes a member option to its member under the plain name", () => {
    const split = splitCompoundArgv(
      ["--switchboard-port", "4001", "--connect-port=3001"],
      "vetra",
      members,
    );
    expect(split.get("vetra-switchboard")).toEqual(["--port", "4001"]);
    expect(split.get("vetra-studio")).toEqual(["--port=3001"]);
  });

  it("forwards an argument to each member that accepts it", () => {
    const split = splitCompoundArgv(
      ["--strictPort", "--open", "--db-path", "./x"],
      "vetra",
      members,
    );
    expect(split.get("vetra-switchboard")).toEqual([
      "--strictPort",
      "--db-path",
      "./x",
    ]);
    expect(split.get("vetra-studio")).toEqual(["--strictPort", "--open"]);
  });

  it("refuses a plain option that members take under their own name", () => {
    const split = () => splitCompoundArgv(["--port", "4001"], "vetra", members);
    expect(split).toThrow(
      /hosts\/vetra: --port does not say which member it is for\./,
    );
    expect(split).toThrow(/Use --switchboard-port or --connect-port\./);
  });

  it("refuses an argument no member accepts, listing what each accepts", () => {
    const split = () =>
      splitCompoundArgv(["--open", "--interactive"], "vetra", [
        ...members,
        {
          key: "worker",
          runner: "plain-runner",
          schema: undefined,
          verb: "run",
        },
      ]);
    expect(split).toThrow(/hosts\/vetra: no member accepts --interactive\./);
    expect(split).toThrow(
      /- vetra-switchboard \(sb-runner\): --switchboard-port, --db-path, --remote-drives, --strictPort, --https/,
    );
    expect(split).toThrow(/- worker \(plain-runner\): no arguments/);
  });

  it("warns once about a retired switch and gives it to no member", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const split = splitCompoundArgv(
      ["--watch", "--disable-connect", "--watch"],
      "vetra",
      members,
    );
    expect(split.get("vetra-switchboard")).toEqual([]);
    expect(split.get("vetra-studio")).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][0])).toMatch(/^--watch is retired/);
  });

  it("refuses a member name that two members answer to", () => {
    expect(() =>
      splitCompoundArgv(["--switchboard-port", "1"], "pair", [
        { key: "a", runner: "sb-runner", schema: switchboard, verb: "run" },
        { key: "b", runner: "sb-runner", schema: switchboard, verb: "run" },
      ]),
    ).toThrow(/--switchboard-port matches the members a, b\./);
  });

  it("forwards an argument only some verbs read to each member whose verb reads it", () => {
    const split = splitCompoundArgv(
      ["--ignore-type-errors"],
      "vetra",
      buildingMembers("build"),
    );
    expect(split.get("vetra-switchboard")).toEqual(["--ignore-type-errors"]);
    expect(split.get("vetra-studio")).toEqual(["--ignore-type-errors"]);
  });

  it("refuses it when no member's verb reads it, naming each member's verb", () => {
    const split = () =>
      splitCompoundArgv(
        ["--ignore-type-errors"],
        "vetra",
        buildingMembers("dev"),
      );
    expect(split).toThrow(
      'hosts/vetra: no member reads --ignore-type-errors at the verb it runs (vetra-switchboard runs "dev", vetra-studio runs "dev").',
    );
    expect(split).toThrow(/Pass --ignore-type-errors only with build\./);
  });

  it("gives it only to the members whose verb reads it", () => {
    const [sb, studio] = buildingMembers("build");
    const split = splitCompoundArgv(["--ignore-type-errors"], "mixed", [
      sb,
      { ...studio, verb: "serve" },
    ]);
    expect(split.get("vetra-switchboard")).toEqual(["--ignore-type-errors"]);
    expect(split.get("vetra-studio")).toEqual([]);
  });

  it("gives it to a member that reads it at every verb, beside one that reads it only at build", () => {
    const [sb] = buildingMembers("dev");
    const other = {
      key: "other",
      runner: "other-runner",
      schema: { options: [], flags: ["--ignore-type-errors"] },
      verb: "dev",
    };
    const split = splitCompoundArgv(["--ignore-type-errors"], "mixed", [
      other,
      sb,
    ]);
    expect(split.get("other")).toEqual(["--ignore-type-errors"]);
    expect(split.get("vetra-switchboard")).toEqual([]);
  });

  it("refuses a member option its member's verb does not read", () => {
    const schema: RunnerArgsSchema = {
      ...switchboard,
      onlyFor: { "--port": ["dev"] },
    };
    const member = { key: "sb", runner: "sb-runner", schema, verb: "build" };
    expect(() =>
      splitCompoundArgv(["--switchboard-port", "1"], "pair", [member]),
    ).toThrow(
      'hosts/pair: no member reads --switchboard-port at the verb it runs (sb runs "build").\n' +
        "  Hint: Pass --switchboard-port only with dev.",
    );
    expect(
      splitCompoundArgv(["--switchboard-port=1"], "pair", [
        { ...member, verb: "dev" },
      ]).get("sb"),
    ).toEqual(["--port=1"]);
  });

  it("reports an unknown argument first, then every argument no member's verb reads", () => {
    const split = (argv: string[]) => () =>
      splitCompoundArgv(argv, "vetra", buildingMembers("dev"));
    expect(split(["--ignore-type-errors", "--bogus"])).toThrow(
      /no member accepts --bogus\.[\s\S]*\n {2}Hint: Pass --ignore-type-errors only with build\.$/,
    );
    const both = buildingMembers("dev").map((m) => ({
      ...m,
      schema: {
        ...m.schema,
        flags: [...m.schema.flags, "--other"],
        onlyFor: { ...m.schema.onlyFor, "--other": ["serve"] },
      },
    }));
    expect(() =>
      splitCompoundArgv(["--other", "--ignore-type-errors"], "vetra", both),
    ).toThrow(
      'hosts/vetra: no member reads --other, --ignore-type-errors at the verb it runs (vetra-switchboard runs "dev", vetra-studio runs "dev").\n' +
        "  Hint: Pass --other only with serve. Pass --ignore-type-errors only with build.",
    );
  });

  it("leaves out of each member's accepted list what its verb does not read", () => {
    const split = (verb: string) => () =>
      splitCompoundArgv(["--bogus"], "vetra", buildingMembers(verb));
    expect(split("dev")).toThrow(
      /- vetra-studio \(connect-runner\): --connect-port, --host, --strictPort, --open$/m,
    );
    expect(split("build")).toThrow(
      /- vetra-studio \(connect-runner\): --connect-port, --host, --strictPort, --open, --ignore-type-errors$/m,
    );
  });

  describe("with a foreground member", () => {
    const cli: RunnerArgsSchema = { options: [], flags: [], passthrough: true };
    const stack = [
      ...members,
      { key: "cli", runner: "cli-runner", schema: cli, verb: "run" },
    ];
    const split = (argv: string[]) =>
      Object.fromEntries(splitCompoundArgv(argv, "studio", stack, "cli"));

    it("gives the members their member-named options at the front, and the foreground the rest as typed", () => {
      expect(
        split([
          "--switchboard-port",
          "4001",
          "--connect-port=3001",
          "hello",
          "--port",
          "9",
          "--switchboard-port",
          "1",
        ]),
      ).toEqual({
        "vetra-switchboard": ["--port", "4001"],
        "vetra-studio": ["--port=3001"],
        cli: ["hello", "--port", "9", "--switchboard-port", "1"],
      });
    });

    it("hands a plain option a member also takes to the foreground", () => {
      expect(split(["--strictPort", "-i"])).toEqual({
        "vetra-switchboard": [],
        "vetra-studio": [],
        cli: ["--strictPort", "-i"],
      });
    });

    it("starts the foreground's arguments after a literal `--`", () => {
      expect(
        split(["--switchboard-port", "4001", "--", "--connect-port", "1"]),
      ).toEqual({
        "vetra-switchboard": ["--port", "4001"],
        "vetra-studio": [],
        cli: ["--connect-port", "1"],
      });
    });

    it("refuses a member option without its value", () => {
      expect(() => split(["--switchboard-port"])).toThrow(
        /hosts\/studio: --switchboard-port needs a value\./,
      );
    });

    it("checks the foreground's arguments against its runner's schema", () => {
      expect(() =>
        splitCompoundArgv(
          ["--nope"],
          "studio",
          [
            ...members,
            {
              key: "fg",
              runner: "fg-runner",
              schema: switchboard,
              verb: "run",
            },
          ],
          "fg",
        ),
      ).toThrow(/its runner fg-runner does not accept --nope/);
    });

    it("refuses a member option its member's verb does not read", () => {
      const schema: RunnerArgsSchema = {
        ...switchboard,
        onlyFor: { "--port": ["dev"] },
      };
      expect(() =>
        splitCompoundArgv(
          ["--switchboard-port", "1", "hello"],
          "studio",
          [
            { key: "sb", runner: "sb-runner", schema, verb: "run" },
            { key: "cli", runner: "cli-runner", schema: cli, verb: "run" },
          ],
          "cli",
        ),
      ).toThrow(
        'hosts/studio: no member reads --switchboard-port at the verb it runs (sb runs "run").\n' +
          "  Hint: Pass --switchboard-port only with dev.",
      );
    });
  });
});
