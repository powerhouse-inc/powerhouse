import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { reportsOnly } from "./check.ts";
import { checkCli, repoCli } from "./checks/cli.ts";
import { DOCS_DIR, readPage, REPO_DIR, repoDocs } from "./pages.ts";
import {
  commandSections,
  envReads,
  findGaps,
  globSources,
  repoSections,
} from "./sections.ts";
import { workspacePackages } from "./workspace.ts";

const sections = repoSections();
const packageDirs = [...workspacePackages().values()].map((dir) =>
  relative(REPO_DIR, dir),
);
const globs = Object.entries(sections.sections).flatMap(([name, section]) =>
  section.sources.map((glob) => ({ name, glob })),
);

describe("sections.json", () => {
  it("has one entry per docs-next section", () => {
    const folders = readdirSync(DOCS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
      .map((entry) => entry.name)
      .sort();
    expect(Object.keys(sections.sections).sort()).toEqual(folders);
  });

  it.each(globs)("$name: $glob matches source files", ({ glob }) => {
    expect(globSources(glob)).not.toEqual([]);
  });

  // Coverage follows the code, so on next/** it waits with the other name checks.
  it.skipIf(reportsOnly("names"))(
    "maps or excludes every workspace package",
    () => {
      const files = globs.flatMap(({ glob }) => globSources(glob));
      const unmapped = packageDirs.filter(
        (dir) =>
          !(dir in sections.excluded) &&
          !files.some((file) => file.startsWith(`${dir}/`)),
      );
      expect(
        unmapped,
        "Add these packages to a section's sources in verify/sections.json, or to `excluded` with a reason",
      ).toEqual([]);
    },
  );

  it("excludes only workspace packages", () => {
    const packages = new Set(packageDirs);
    expect(
      Object.keys(sections.excluded).filter((dir) => !packages.has(dir)),
    ).toEqual([]);
  });

  it.skipIf(reportsOnly("names"))("puts every command in a section", () => {
    const missing = repoCli().lists.flatMap((list) =>
      list.commands
        .filter(
          (command) =>
            commandSections(sections, list.cli, command.path).length === 0,
        )
        .map((command) => `${list.cli} ${command.path}`),
    );
    expect(missing).toEqual([]);
  });

  it("names only commands that exist", () => {
    const keys = repoCli().lists.flatMap((list) =>
      list.commands.map((command) => `${list.cli} ${command.path}`),
    );
    const stale = Object.entries(sections.sections).flatMap(([name, section]) =>
      section.commands
        .filter(
          (prefix) =>
            !keys.some((key) => key === prefix || key.startsWith(`${prefix} `)),
        )
        .map((prefix) => `${name}: ${prefix}`),
    );
    expect(stale).toEqual([]);
  });
});

describe("commandSections", () => {
  it("puts a command in the sections with its longest prefix", () => {
    const fake = {
      ...sections,
      sections: {
        start: {
          sources: [],
          commands: ["ph-cli generate", "ph-cli generate hosts"],
        },
        editors: { sources: [], commands: ["ph-cli generate editor"] },
        both: { sources: [], commands: ["ph-cli generate editor"] },
      },
    };
    expect(commandSections(fake, "ph-cli", "generate editor")).toEqual([
      "editors",
      "both",
    ]);
    expect(commandSections(fake, "ph-cli", "generate hosts")).toEqual([
      "start",
    ]);
    expect(commandSections(fake, "ph-cli", "generate")).toEqual(["start"]);
    expect(commandSections(fake, "ph-cli", "connect")).toEqual([]);
  });

  it("gives each generate kind of the repository one section", () => {
    const kinds = repoCli()
      .lists.flatMap((list) =>
        list.commands.map((command) => `${list.cli} ${command.path}`),
      )
      .filter((key) => key.startsWith("ph-cli generate "));
    expect(kinds.length).toBeGreaterThan(5);
    const placed = kinds.map((key) => [
      key,
      commandSections(sections, "ph-cli", key.slice("ph-cli ".length)),
    ]);
    expect(placed.filter(([, where]) => where.length !== 1)).toEqual([]);
    expect(commandSections(sections, "ph-cli", "generate editor")).toEqual([
      "04-editors",
    ]);
  });
});

describe("workspacePackages", () => {
  it("lists the packages pnpm-workspace.yaml names, nested folders included", () => {
    const packages = workspacePackages();
    expect(packages.get("@powerhousedao/analytics-engine-core")).toBe(
      join(REPO_DIR, "packages", "analytics-engine", "core"),
    );
    expect(packages.get("@powerhousedao/reactor")).toBe(
      join(REPO_DIR, "packages", "reactor"),
    );
    expect(packageDirs).not.toContain(join("packages", "switchboard-gui"));
    expect(packageDirs).not.toContain(join("apps", "academy"));
  });
});

describe("envReads", () => {
  it("finds process.env, env parameters and named env helpers", () => {
    const text = [
      "const a = process.env.PH_A;",
      'const b = process.env["PH_B"] ?? env.PH_C;',
      'const d = readPortEnv("PH_D");',
      "const e = env.lowercase;",
    ].join("\n");
    expect(envReads(text)).toEqual([
      { name: "PH_A", line: 1 },
      { name: "PH_B", line: 2 },
      { name: "PH_C", line: 2 },
      { name: "PH_D", line: 3 },
    ]);
  });
});

describe("findGaps", () => {
  const docs = repoDocs();
  const page = docs.pages[0];
  const cli = {
    lists: [
      {
        cli: "ph-cli",
        commands: [
          {
            path: "named",
            aliases: [],
            arguments: [],
            options: [{ name: "--port", value: "<n>" }],
            flags: [{ name: "--open" }, { name: "--debug" }],
            forwardsUnknownFlags: false,
          },
          {
            path: "unnamed",
            aliases: [],
            arguments: [],
            options: [],
            flags: [],
            forwardsUnknownFlags: false,
          },
        ],
      },
    ],
  };
  const fake = {
    sections: {
      one: { sources: [], commands: ["ph-cli named", "ph-cli unnamed"] },
    },
    excluded: {},
    ignoredEnv: {},
    ignoredFlags: { "--debug": "everywhere" },
  };
  const claims = [
    {
      page: page.path,
      line: 1,
      kind: "command" as const,
      text: "ph named",
      resolution: "ph-cli named",
    },
    {
      page: page.path,
      line: 1,
      kind: "flag" as const,
      text: "--port",
      resolution: "ph-cli named --port",
    },
  ];

  it("lists unnamed commands and the unnamed flags of named ones", () => {
    expect(findGaps(docs, claims, cli, fake)).toEqual([
      {
        kind: "command",
        name: "ph unnamed",
        command: "ph-cli unnamed",
        sections: ["one"],
      },
      {
        kind: "flag",
        name: "--open",
        command: "ph-cli named",
        sections: ["one"],
      },
    ]);
  });

  it("counts a host shortcut such as ph desktop dev as naming ph run", () => {
    const page = readPage(
      "11-hosts/01-page.md",
      "---\ntitle: Page\ndescription: A page.\n---\n\n# Page\n\n```bash\nph desktop dev\n```\n",
    );
    const only = {
      root: "",
      pages: [page],
      files: [page.path],
      references: [],
    };
    const gaps = findGaps(only, checkCli(only).claims, repoCli(), {
      ...sections,
      sections: {},
    });
    expect(gaps.map(({ name }) => name)).not.toContain("ph run");
    expect(gaps.map(({ name }) => name)).toContain("ph migrate");
  });

  it("lists the environment variables the sources read and no page names", () => {
    const source = "clis/ph-cli/src/utils/precompress.ts";
    const sources = {
      ...fake,
      sections: { one: { sources: [source], commands: [] } },
    };
    const empty = { ...docs, index: undefined, pages: [] };
    const gap = findGaps(empty, [], { lists: [] }, sources).find(
      (found) => found.name === "PH_CONNECT_PRECOMPRESS",
    );
    expect(gap).toMatchObject({ kind: "env", sections: ["one"] });
    expect(gap?.readAt?.[0]).toMatch(`${source}:`);
    const naming = {
      ...empty,
      pages: [{ ...page, text: "PH_CONNECT_PRECOMPRESS" }],
    };
    expect(
      findGaps(naming, [], { lists: [] }, sources).map((found) => found.name),
    ).not.toContain("PH_CONNECT_PRECOMPRESS");
  });
});
