import { describe, expect, it } from "vitest";
import { migrateArgs } from "./args/migrate.js";
import {
  handOffMigrateHint,
  migrateOptionsIn,
  migrateOptionsSince,
  type MigrateOption,
  projectMigrateHint,
  releaseChannel,
  sameVersionNotice,
  unsupportedMigrateOptions,
} from "./migrate-options.js";

describe("migrateOptionsIn", () => {
  it("finds the versioned options, with or without a value", () => {
    expect(
      migrateOptionsIn([
        "--document-model=todo-list",
        "--debug",
        "--dry-run",
        "--document-model",
        "ledger",
        "--dry-run",
      ]),
    ).toEqual(["--document-model", "--dry-run"]);
  });

  it("ignores the options 6.2 already took", () => {
    expect(migrateOptionsIn(["dev", "--version", "6.3.0", "--force"])).toEqual(
      [],
    );
  });

  it("ignores names an object inherits", () => {
    expect(migrateOptionsIn(["constructor", "toString"])).toEqual([]);
  });
});

describe("unsupportedMigrateOptions", () => {
  const all: MigrateOption[] = [
    "--dry-run",
    "--subgraphs",
    "--subgraph",
    "--document-models",
    "--document-model",
    "--strict-resolvers",
    "--rename-conflicting-types",
  ];

  it("refuses every 6.3 option on 6.2.3", () => {
    expect(unsupportedMigrateOptions(all, "6.2.3")).toEqual(all);
  });

  it("takes the options each 6.3 dev release had", () => {
    const sinceDev3 = [
      "--document-models",
      "--document-model",
      "--strict-resolvers",
      "--rename-conflicting-types",
    ];
    expect(unsupportedMigrateOptions(all, "6.3.0-dev.1")).toEqual(sinceDev3);
    expect(unsupportedMigrateOptions(all, "6.3.0-dev.2")).toEqual(sinceDev3);
    expect(unsupportedMigrateOptions(all, "6.3.0-dev.3")).toEqual([]);
  });

  it("takes them all on 6.3.0 and later", () => {
    expect(unsupportedMigrateOptions(all, "6.3.0")).toEqual([]);
    expect(unsupportedMigrateOptions(all, "6.4.0-next.14")).toEqual([]);
  });

  it("refuses nothing when the version is unknown", () => {
    expect(unsupportedMigrateOptions(all, "unknown")).toEqual([]);
  });
});

describe("releaseChannel", () => {
  it("names the channel of a release", () => {
    expect(releaseChannel("6.3.0-dev.22")).toBe("dev");
    expect(releaseChannel("6.4.0-next.2")).toBe("next");
    expect(releaseChannel("6.3.0")).toBe("latest");
    expect(releaseChannel("6.3.0-alpha.1")).toBeUndefined();
    expect(releaseChannel("unknown")).toBeUndefined();
  });
});

describe("projectMigrateHint", () => {
  it("asks to move to 6.3 first, then repeat a conversion", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--document-models", "--dry-run"],
        runningVersion: "6.3.0-dev.22",
        args: ["--document-models", "--dry-run"],
        packageManager: "pnpm",
      }),
    ).toBe(
      [
        "This project's ph-cli is 6.2.3, which has no --document-models or --dry-run; they arrived in 6.3.",
        "Move the project to 6.3 first, then run the same command again:",
        "  ph migrate dev",
        "  ph migrate --document-models --dry-run",
      ].join("\n"),
    );
  });

  it("repeats the conversion without the version and --force, which it refuses", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--document-models", "--subgraph", "--dry-run"],
        runningVersion: "6.3.0-dev.22",
        args: [
          "dev",
          "--document-models",
          "--force",
          "-f",
          "--subgraph",
          "todo-stats",
          "-v",
          "6.3.0",
          "--version",
          "6.3.0",
          "--version=6.3.0",
          "--document-model",
          "todo-list",
          "--dry-run",
        ],
        packageManager: "pnpm",
      }).split("\n")[3],
    ).toBe(
      "  ph migrate --document-models --subgraph todo-stats --document-model todo-list --dry-run",
    );
  });

  it("moves the project to the running CLI's release", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--subgraphs"],
        runningVersion: "6.4.0-next.3",
        args: ["--subgraphs"],
        packageManager: "pnpm",
      })
        .split("\n")
        .slice(1, 3),
    ).toEqual([
      "Move the project to 6.4 first, then run the same command again:",
      "  ph migrate next",
    ]);
  });

  it("offers a preview of the move for --dry-run alone", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--dry-run"],
        runningVersion: "6.3.0-dev.22",
        args: ["dev", "--dry-run"],
        packageManager: "pnpm",
      }),
    ).toBe(
      [
        "This project's ph-cli is 6.2.3, which has no --dry-run; it arrived in 6.3.",
        "To preview the move to 6.3, run: pnpm dlx @powerhousedao/ph-cli@6.3.0-dev.22 migrate dev --dry-run",
        "To migrate: ph migrate dev",
      ].join("\n"),
    );
  });

  it("names latest from a stable CLI, and uses the project's package manager", () => {
    const hint = projectMigrateHint({
      phCliVersion: "6.2.3",
      unsupported: ["--dry-run"],
      runningVersion: "6.3.1",
      args: ["--dry-run"],
      packageManager: "npm",
    });
    expect(hint).toContain(
      "run: npx @powerhousedao/ph-cli@6.3.1 migrate latest --dry-run",
    );
    expect(hint.endsWith("\nTo migrate: ph migrate latest")).toBe(true);
  });

  it.each([
    ["yarn@berry", "npx"],
    ["yarn", "npx"],
    ["bun", "bun x"],
  ] as const)("previews a %s project with %s", (packageManager, runner) => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--dry-run"],
        runningVersion: "6.3.0-dev.22",
        args: ["--dry-run"],
        packageManager,
      }).split("\n")[1],
    ).toBe(
      `To preview the move to 6.3, run: ${runner} @powerhousedao/ph-cli@6.3.0-dev.22 migrate dev --dry-run`,
    );
  });

  it("previews the move to the running CLI's release", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--dry-run"],
        runningVersion: "6.4.0-next.3",
        args: ["--dry-run"],
        packageManager: "pnpm",
      }).split("\n")[1],
    ).toBe(
      "To preview the move to 6.4, run: pnpm dlx @powerhousedao/ph-cli@6.4.0-next.3 migrate next --dry-run",
    );
  });

  it("asks for a version when the running CLI's is unknown", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--subgraphs"],
        runningVersion: "unknown",
        args: ["--subgraphs"],
        packageManager: "pnpm",
      })
        .split("\n")
        .slice(1, 3),
    ).toEqual([
      "Move the project to 6.3 first, then run the same command again:",
      "  ph migrate <version>",
    ]);
  });

  it("previews with a placeholder when the running CLI's version is unknown", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--dry-run"],
        runningVersion: "unknown",
        args: ["--dry-run"],
        packageManager: "pnpm",
      }).split("\n")[1],
    ).toBe(
      "To preview the move to 6.3, run: pnpm dlx @powerhousedao/ph-cli@<version> migrate <version> --dry-run",
    );
  });

  it("names the release the newest missing option arrived in", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.3.0-dev.1",
        unsupported: ["--rename-conflicting-types"],
        runningVersion: "6.3.0-dev.22",
        args: ["--document-models", "--rename-conflicting-types"],
        packageManager: "pnpm",
      }).split("\n")[0],
    ).toBe(
      "This project's ph-cli is 6.3.0-dev.1, which has no --rename-conflicting-types; it arrived in 6.3.",
    );
  });
});

describe("the identity options of 6.4", () => {
  it("asks a 6.3 project to move to 6.4 first", () => {
    expect(
      projectMigrateHint({
        phCliVersion: "6.3.0",
        unsupported: unsupportedMigrateOptions(
          ["--dry-run", "--identity", "--renown-url"],
          "6.3.0",
        ),
        runningVersion: "6.4.0-next.17",
        args: ["--identity", "--renown-url", "https://renown.example"],
        packageManager: "pnpm",
      }),
    ).toBe(
      [
        "This project's ph-cli is 6.3.0, which has no --identity or --renown-url; they arrived in 6.4.",
        "Move the project to 6.4 first, then run the same command again:",
        "  ph migrate next",
        "  ph migrate --identity --renown-url https://renown.example",
      ].join("\n"),
    );
  });
});

describe("index migration options", () => {
  const args = [
    "--subgraphs",
    "--dry-run",
    "--index-mappings",
    "mapping.json",
    "--expect-plan=sha256:1234",
    "--json",
  ];

  it("recognizes the first prerelease with index migration support", () => {
    const options = migrateOptionsIn(args);
    expect(unsupportedMigrateOptions(options, "6.4.0-next.19")).toEqual([
      "--index-mappings",
      "--expect-plan",
      "--json",
    ]);
    expect(unsupportedMigrateOptions(options, "6.4.0-next.20")).toEqual([]);
  });

  it("preserves the mapping, plan and dry-run through an upgrade hint", () => {
    const phCliVersion = "6.4.0-next.19";
    expect(
      projectMigrateHint({
        phCliVersion,
        unsupported: unsupportedMigrateOptions(
          migrateOptionsIn(args),
          phCliVersion,
        ),
        runningVersion: "6.4.0-next.20",
        packageManager: "pnpm",
        args: ["next", ...args, "--force"],
      })
        .split("\n")
        .at(-1),
    ).toBe("  ph migrate " + args.join(" "));
  });
});

describe("handOffMigrateHint", () => {
  it("says nothing ran and how to preview the move", () => {
    expect(
      handOffMigrateHint({
        phCliVersion: "6.2.3",
        unsupported: ["--dry-run"],
        runningVersion: "6.3.0-dev.22",
      }),
    ).toBe(
      [
        "ph-cli 6.2.3 has no --dry-run; it arrived in 6.3. Nothing was run.",
        "To preview the move to 6.3, pass the version: migrate dev --dry-run",
      ].join("\n"),
    );
  });
});

describe("sameVersionNotice", () => {
  it("says the project is already on the version", () => {
    expect(
      sameVersionNotice({
        tag: "latest",
        version: "6.2.3",
        runningVersion: "6.3.0-dev.22",
        migrating: false,
      }),
    ).toBe('"latest" is 6.2.3, the version this project is already on.');
  });

  it("says the re-run upgrades nothing and how to move on", () => {
    expect(
      sameVersionNotice({
        tag: "latest",
        version: "6.2.3",
        runningVersion: "6.3.0-dev.22",
        migrating: true,
      }),
    ).toBe(
      '"latest" is 6.2.3, the version this project is already on; this re-runs 6.2.3\'s migrate and upgrades nothing. To move to 6.3: `ph migrate dev`.',
    );
  });

  it("names latest from a stable CLI", () => {
    expect(
      sameVersionNotice({
        tag: "staging",
        version: "6.2.3-staging.0",
        runningVersion: "6.3.1",
        migrating: true,
      }),
    ).toMatch(/To move to 6\.3: `ph migrate latest`\.$/);
  });
});

describe("the table against the migrate command's options", () => {
  const usages = Object.values(migrateArgs).flatMap((arg) =>
    arg.helpTopics().map((topic) => topic.usage),
  );
  const longOption = (usage: string) => usage.match(/--[a-z-]+/)?.[0];

  it("lists every option 6.2.3's migrate lacked, each one repeated after the move", () => {
    const takenBy623 = ["--version", "--force", "--debug"];
    const options = usages
      .map(longOption)
      .filter((option) => option !== undefined && !takenBy623.includes(option));
    expect(options.sort()).toEqual(Object.keys(migrateOptionsSince).sort());
  });

  it("keeps the value of every conversion option that takes one", () => {
    const valueOptions = usages
      .filter((usage) => usage.includes("<"))
      .flatMap((usage) => longOption(usage) ?? [])
      .filter((option) => option !== "--version");
    expect(valueOptions.length).toBeGreaterThan(0);
    for (const option of valueOptions) {
      expect(
        projectMigrateHint({
          phCliVersion: "6.2.3",
          unsupported: ["--subgraphs"],
          runningVersion: "6.3.0-dev.22",
          args: [option, "value"],
          packageManager: "pnpm",
        }).split("\n")[3],
      ).toBe(`  ph migrate ${option} value`);
    }
  });
});
