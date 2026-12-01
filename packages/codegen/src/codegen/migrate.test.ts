import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ts } from "ts-morph";
import { tsConfigTemplate } from "templates";
import { buildTsMorphProject } from "utils";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AGENTS_MD_REPLACED_NOTICE,
  CLAUDE_MD_REPLACED_NOTICE,
} from "../file-builders/boilerplate/agent-files.js";
import { generateProcessor } from "./generate.js";
import { migrate } from "./migrate.js";

const VERSION = "6.2.3-dev.73";

const temporary: string[] = [];

beforeAll(() => {
  // Defined at build time by tsdown; migrate maps over it.
  Object.assign(globalThis, { WORKSPACE_PACKAGES: [] });
});

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function write(projectDir: string, path: string, contents: string) {
  const filePath = join(projectDir, path);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, contents);
}

function read(projectDir: string, path: string) {
  return readFileSync(join(projectDir, path), "utf-8");
}

function readJsonc(projectDir: string, path: string) {
  return ts.parseConfigFileTextToJson(path, read(projectDir, path))
    .config as Record<string, unknown>;
}

const files = (projectDir: string, path: string) =>
  readdirSync(join(projectDir, path)).sort();

const processorIds = (projectDir: string) =>
  (
    JSON.parse(read(projectDir, "powerhouse.manifest.json")) as {
      processors: { id: string }[];
    }
  ).processors
    .map((p) => p.id)
    .sort();

async function makeProject() {
  const dir = mkdtempSync(join(tmpdir(), "ph-migrate-"));
  temporary.push(dir);
  write(
    dir,
    "package.json",
    JSON.stringify({ name: "migrate-test", version: "1.0.0", type: "module" }),
  );
  write(dir, "tsconfig.json", tsConfigTemplate);
  const project = buildTsMorphProject(dir);
  await generateProcessor(
    {
      processorName: "ledger-sync",
      processorType: "relationalDb",
      processorApps: ["switchboard"],
      documentTypes: ["test/ledger"],
    },
    project,
  );
  await project.save();
  return dir;
}

// processors/ folders that hold no processor, and a factory-only processor
// registered by hand, as in the UMH production ledger.
async function makeProjectWithHelpers() {
  const dir = await makeProject();
  write(dir, "processors/shared/index.ts", 'export * from "./costs.js";\n');
  write(
    dir,
    "processors/shared/costs.ts",
    "export const costOf = (n: number) => n * 2;\n",
  );
  write(
    dir,
    "processors/bridge/index.ts",
    "export function launchBridge(): () => void {\n  return () => {};\n}\n",
  );
  write(
    dir,
    "processors/poller/factory.ts",
    [
      'import type { ProcessorFactoryBuilder } from "@powerhousedao/reactor-browser";',
      "",
      "export const pollerFactoryBuilder: ProcessorFactoryBuilder = () => async () => [];",
      "",
    ].join("\n"),
  );
  const switchboard = read(dir, "processors/switchboard.ts")
    .replace(
      /^(import \{ ledgerSyncFactoryBuilder \}.*)$/m,
      '$1\nimport { pollerFactoryBuilder } from "./poller/factory.js";\nimport { costOf } from "./shared/index.js";',
    )
    .replace(
      /ledgerSyncFactoryBuilder,?\s*\]/,
      "ledgerSyncFactoryBuilder, pollerFactoryBuilder]",
    );
  expect(switchboard).toContain("./poller/factory.js");
  expect(switchboard).toContain("pollerFactoryBuilder]");
  write(dir, "processors/switchboard.ts", switchboard);
  return dir;
}

describe("ph migrate on processors/", { timeout: 30_000 }, () => {
  it("leaves folders that hold no processor alone", async () => {
    const dir = await makeProjectWithHelpers();

    await migrate(VERSION, dir, { skipInstall: true });

    expect(files(dir, "processors/shared")).toEqual(["costs.ts", "index.ts"]);
    expect(files(dir, "processors/bridge")).toEqual(["index.ts"]);
    expect(files(dir, "processors/poller")).toEqual(["factory.ts"]);
    expect(files(dir, "processors/ledger-sync")).toEqual([
      "factory.ts",
      "index.ts",
      "migrations.ts",
      "processor.test.ts",
      "processor.ts",
      "schema.ts",
    ]);
    for (const app of ["switchboard.ts", "connect.ts"]) {
      expect(read(dir, `processors/${app}`)).not.toMatch(
        /sharedFactoryBuilder|bridgeFactoryBuilder/,
      );
    }
    const switchboard = read(dir, "processors/switchboard.ts");
    expect(switchboard).toContain("ledgerSyncFactoryBuilder");
    expect(switchboard).toContain(
      'import { pollerFactoryBuilder } from "./poller/factory.js";',
    );
    expect(processorIds(dir)).toEqual(["ledger-sync"]);
  });

  it("keeps manifest entries of processors and drops those of other folders", async () => {
    const dir = await makeProjectWithHelpers();
    const manifestPath = join(dir, "powerhouse.manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
      processors: { id: string; name: string }[];
    };
    manifest.processors.push(
      { id: "shared", name: "shared" },
      { id: "poller", name: "poller" },
    );
    writeFileSync(manifestPath, JSON.stringify(manifest));

    await migrate(VERSION, dir, { skipInstall: true });

    expect(processorIds(dir)).toEqual(["ledger-sync", "poller"]);
  });
});

describe("ph migrate on config files", { timeout: 30_000 }, () => {
  async function makeProjectWithConfig() {
    const dir = await makeProject();
    write(
      dir,
      "tsconfig.json",
      `{
  "compilerOptions": { "strict": true },
  // the lab host has its own tsconfig
  "exclude": ["dist", "./node_modules", "hosts/lab/routes"]
}
`,
    );
    write(
      dir,
      ".oxlintrc.json",
      JSON.stringify({
        ignorePatterns: ["**/dist/**", "hosts/lab/routes/**"],
        rules: {},
      }),
    );
    write(
      dir,
      "vitest.config.ts",
      `import { configDefaults, defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    exclude: [...configDefaults.exclude, "demo/e2e/**"],
  },
  plugins: [tsconfigPaths()],
});
`,
    );
    return dir;
  }

  it("keeps the project's excludes and ignore patterns, once", async () => {
    const dir = await makeProjectWithConfig();

    await migrate(VERSION, dir, { skipInstall: true });
    await migrate(VERSION, dir, { skipInstall: true });

    const tsconfig = readJsonc(dir, "tsconfig.json");
    // The project's entries stay as written; the template's follow them.
    expect(tsconfig.exclude).toEqual([
      "dist",
      "./node_modules",
      "hosts/lab/routes",
      "vitest.config.ts",
      "main.tsx",
      "hosts/desktop/tauri-shell",
    ]);
    // The project's settings and comments stay; it gains what it lacks.
    expect(tsconfig.compilerOptions).toMatchObject({
      strict: true,
      module: "nodenext",
    });
    expect(tsconfig.include).toContain(".ph/connect-routes.gen.ts");
    expect(read(dir, "tsconfig.json")).toContain(
      "// the lab host has its own tsconfig",
    );

    const oxlint = readJsonc(dir, ".oxlintrc.json");
    const ignored = oxlint.ignorePatterns as string[];
    expect(ignored.slice(0, 2)).toEqual(["**/dist/**", "hosts/lab/routes/**"]);
    expect(ignored).toContain("**/node_modules/**");
    // What codegen writes over is left to it.
    expect(ignored).toContain("editors/editors.ts");
    expect(ignored.filter((p) => p === "**/dist/**")).toHaveLength(1);
    expect(oxlint.rules).toHaveProperty("typescript/await-thenable");

    const vitest = read(dir, "vitest.config.ts");
    expect(vitest).toContain(
      'import { configDefaults, defineConfig } from "vitest/config";',
    );
    expect(vitest).toContain('environment: "node"');
    expect(vitest).toContain(
      'exclude: [...configDefaults.exclude, "demo/e2e/**"]',
    );
    expect(vitest.match(/demo\/e2e/g)).toHaveLength(1);
    expect(vitest).toContain('provider: "v8"');
    // Vite resolves the tsconfig paths itself; the plugin warns that it does.
    expect(vitest).not.toContain("vite-tsconfig-paths");
    expect(vitest).toContain("tsconfigPaths: true");
  });

  it("drops excludes earlier templates shipped and the current one removed", async () => {
    const dir = await makeProject();
    write(
      dir,
      "tsconfig.json",
      JSON.stringify({ exclude: ["dist", "node_modules", "./.ph/", "custom"] }),
    );

    await migrate(VERSION, dir, { skipInstall: true });

    const { exclude } = readJsonc(dir, "tsconfig.json");
    expect(exclude).toContain("custom");
    expect(exclude).not.toContain(".ph");
    expect(exclude).not.toContain("./.ph/");
  });

  it("keeps the project's own vitest options outside and inside test", async () => {
    const dir = await makeProject();
    write(
      dir,
      "vitest.config.ts",
      `import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    coverage: {
      provider: "v8",
      include: ["document-models/**/src/reducers/**", "lib/**"],
      thresholds: { lines: 80, branches: 95 },
    },
  },
  // One copy of React for linked packages.
  resolve: { dedupe: ["react", "react-dom"] },
  plugins: [tsconfigPaths(), react()],
});
`,
    );
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await migrate(VERSION, dir, { skipInstall: true });
    const once = read(dir, "vitest.config.ts");
    await migrate(VERSION, dir, { skipInstall: true });

    const vitest = read(dir, "vitest.config.ts");
    expect(vitest).toBe(once);
    expect(vitest).toContain("tsconfigPaths: true");
    expect(vitest).toContain('dedupe: ["react", "react-dom"]');
    expect(vitest).toContain("// One copy of React for linked packages.");
    expect(vitest).toContain("plugins: [react()]");
    expect(vitest).toContain('import react from "@vitejs/plugin-react";');
    expect(vitest).not.toContain("vite-tsconfig-paths");
    // The project's threshold stays; the ones it lacks come from the template.
    expect(vitest).toContain("lines: 80");
    expect(vitest).toContain("functions: 95");
    expect(vitest).toContain('"lib/**"');
    expect(vitest).toContain('"document-models/**/v*/modules/**"');
    expect(vitest.match(/src\/reducers/g)).toHaveLength(1);
    expect(
      log.mock.calls.some(([line]) =>
        String(line).includes(
          "kept the project's `test.coverage.thresholds.lines: 80`",
        ),
      ),
    ).toBe(true);
    expect(
      warn.mock.calls.some(([line]) =>
        String(line).includes("vitest.config.ts"),
      ),
    ).toBe(false);
  });

  it("keeps a vitest.config.ts it can't read as it is", async () => {
    const dir = await makeProject();
    const custom = `import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.base.js";

export default mergeConfig(base, defineConfig({}));
`;
    write(dir, "vitest.config.ts", custom);

    await migrate(VERSION, dir, { skipInstall: true });

    expect(read(dir, "vitest.config.ts")).toBe(custom);
  });
});

describe("ph migrate on agent files", { timeout: 30_000 }, () => {
  async function warningsOf(run: () => Promise<unknown>) {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await run();
      return warn.mock.calls.map(([message]) => String(message));
    } finally {
      warn.mockRestore();
    }
  }

  it("says when it replaced an AGENTS.md and a CLAUDE.md of the format before", async () => {
    const dir = await makeProject();
    write(dir, "AGENTS.md", "# Guidance\n\nMy own notes.\n");
    write(dir, "CLAUDE.md", "# Assistant\n\nMore notes.\n");
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
        { cwd: dir, stdio: "ignore" },
      );
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", "init");
    const warnings = await warningsOf(() =>
      migrate(VERSION, dir, { skipInstall: true }),
    );
    expect(warnings).toContain(AGENTS_MD_REPLACED_NOTICE);
    expect(warnings).toContain(CLAUDE_MD_REPLACED_NOTICE);
    expect(read(dir, "AGENTS.md")).not.toContain("My own notes.");
  });

  it("leaves every skill folder as it is, even one with uncommitted changes", async () => {
    const dir = await makeProject();
    const skillMd = (name: string, source?: string) =>
      `---\nname: ${name}\ndescription: Does ${name}.\n${source ? `metadata:\n  powerhouse-source: "${source}"\n` : ""}---\n\nSteps.\n`;
    const skills: [string, string | undefined][] = [
      ["powerhouse-editors", "@powerhousedao/codegen"],
      ["customize-connect", "@powerhousedao/connect"],
      ["my-own", undefined],
    ];
    for (const root of [".agents/skills", ".claude/skills"]) {
      for (const [name, source] of skills) {
        write(dir, `${root}/${name}/SKILL.md`, skillMd(name, source));
      }
    }
    write(
      dir,
      ".agents/powerhouse-managed.json",
      JSON.stringify({
        files: ["AGENTS.md", "CLAUDE.md"],
        skills: ["powerhouse-editors", "customize-connect"],
      }),
    );
    // An installed package that ships a skill.
    const packageJson = JSON.parse(read(dir, "package.json")) as object;
    write(
      dir,
      "package.json",
      JSON.stringify({
        ...packageJson,
        devDependencies: { "@acme/widgets": "1.0.0" },
      }),
    );
    write(
      dir,
      "node_modules/@acme/widgets/package.json",
      JSON.stringify({ name: "@acme/widgets", version: "1.0.0" }),
    );
    write(
      dir,
      "node_modules/@acme/widgets/skills/widgets/SKILL.md",
      skillMd("widgets", "@acme/widgets"),
    );
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args],
        { cwd: dir, stdio: "ignore" },
      );
    git("init", "-q");
    write(dir, ".gitignore", "node_modules\n");
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", "init");
    const edited = skillMd(
      "customize-connect",
      "@powerhousedao/connect",
    ).concat("My edits.\n");
    write(dir, ".claude/skills/customize-connect/SKILL.md", edited);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    let printed: string[];
    try {
      await migrate(VERSION, dir, { skipInstall: true });
      printed = log.mock.calls.map(([message]) => String(message));
    } finally {
      log.mockRestore();
    }

    expect(printed.filter((line) => line.includes("skills/"))).toEqual([]);
    for (const root of [".agents/skills", ".claude/skills"]) {
      expect(files(dir, root)).toEqual([
        "customize-connect",
        "my-own",
        "powerhouse-editors",
      ]);
    }
    expect(read(dir, ".claude/skills/customize-connect/SKILL.md")).toBe(edited);
    expect(read(dir, ".agents/skills/powerhouse-editors/SKILL.md")).toBe(
      skillMd("powerhouse-editors", "@powerhousedao/codegen"),
    );
    expect(
      JSON.parse(read(dir, ".agents/powerhouse-managed.json")) as object,
    ).toEqual({ files: ["AGENTS.md", "CLAUDE.md"] });
  });

  it("says nothing of the kind when the files are current", async () => {
    const dir = await makeProject();
    await migrate(VERSION, dir, { skipInstall: true });
    const warnings = await warningsOf(() =>
      migrate(VERSION, dir, { skipInstall: true }),
    );
    expect(warnings).not.toContain(AGENTS_MD_REPLACED_NOTICE);
    expect(warnings).not.toContain(CLAUDE_MD_REPLACED_NOTICE);
  });
});

describe(
  "ph migrate on a project's dependency pins",
  { timeout: 30_000 },
  () => {
    // Transitive pins (see constants): overridden in every project that
    // neither lists nor pins them itself, at the version, and never added as
    // devDependencies.
    const SOLANA = {
      "@solana/kit": "5.5.1",
      "@solana-program/system": "0.10.0",
      "@solana-program/token": "0.9.0",
    };

    async function migrated(packageJson: Record<string, unknown>) {
      const dir = await makeProject();
      write(
        dir,
        "package.json",
        JSON.stringify({
          name: "migrate-test",
          version: "1.0.0",
          type: "module",
          ...packageJson,
        }),
      );
      await migrate(VERSION, dir, { skipInstall: true });
      const once = read(dir, "package.json");
      await migrate(VERSION, dir, { skipInstall: true });
      expect(read(dir, "package.json"), "a second run changes nothing").toBe(
        once,
      );
      return JSON.parse(once) as {
        devDependencies: Record<string, string>;
        resolutions?: Record<string, string>;
        overrides?: Record<string, unknown>;
      };
    }

    it("pins date-fns, rolldown, vite and the Solana programs in every package manager's field", async () => {
      const result = await migrated({
        devDependencies: { "date-fns": "^4.1.0" },
        resolutions: {
          "**/date-fns": "4.3.0",
          "**/rolldown": "1.0.2",
          "**/vite": "8.0.14",
          "left-pad": "1.3.0",
        },
      });
      expect(result.devDependencies).toMatchObject({
        "date-fns": "4.3.0",
        rolldown: "1.0.2",
        vite: "8.0.14",
      });
      for (const name of Object.keys(SOLANA)) {
        expect(result.devDependencies).not.toHaveProperty(name);
      }
      expect(result.resolutions).toEqual({
        "date-fns": "4.3.0",
        "left-pad": "1.3.0",
        rolldown: "1.0.2",
        vite: "8.0.14",
        ...SOLANA,
      });
      expect(result.overrides).toEqual({
        "date-fns": "$date-fns",
        rolldown: "$rolldown",
        vite: "$vite",
        ...SOLANA,
      });
    });

    it("leaves a package alone when the project's range does not include the pin", async () => {
      const result = await migrated({
        devDependencies: { "date-fns": "^2.30.0" },
      });
      expect(result.devDependencies["date-fns"]).toBe("^2.30.0");
      expect(result.resolutions).toEqual({
        rolldown: "1.0.2",
        vite: "8.0.14",
        ...SOLANA,
      });
      expect(result.overrides).toEqual({
        rolldown: "$rolldown",
        vite: "$vite",
        ...SOLANA,
      });
    });

    it("keeps vite's range when the project overrides vite itself", async () => {
      const result = await migrated({
        devDependencies: { vite: "^8.0.10" },
        overrides: { vite: "^8.0.10" },
      });
      expect(result.devDependencies.vite).toBe("^8.0.10");
      expect(result.overrides).toEqual({
        vite: "^8.0.10",
        "date-fns": "$date-fns",
        rolldown: "$rolldown",
        ...SOLANA,
      });
    });

    it("pins vite after replacing a spec it does not keep, in one run", async () => {
      const result = await migrated({ devDependencies: { vite: "latest" } });
      expect(result.devDependencies.vite).toBe("8.0.14");
      expect(result.overrides).toMatchObject({ vite: "$vite" });
    });

    it("keeps a value the project set under a **/ key, as a bare key", async () => {
      const result = await migrated({
        devDependencies: { "date-fns": "^4.1.0" },
        resolutions: { "**/date-fns": "4.2.0" },
      });
      expect(result.devDependencies["date-fns"]).toBe("^4.1.0");
      expect(result.resolutions).toEqual({
        "date-fns": "4.2.0",
        rolldown: "1.0.2",
        vite: "8.0.14",
        ...SOLANA,
      });
      expect(result.overrides).toEqual({
        rolldown: "$rolldown",
        vite: "$vite",
        ...SOLANA,
      });
    });

    it("leaves a Solana pin to a project that lists the package itself", async () => {
      const result = await migrated({
        devDependencies: { "@solana/kit": "^5.4.0" },
      });
      expect(result.devDependencies["@solana/kit"]).toBe("^5.4.0");
      expect(result.overrides).not.toHaveProperty("@solana/kit");
      expect(result.resolutions).not.toHaveProperty("@solana/kit");
      expect(result.overrides).toMatchObject({
        "@solana-program/system": "0.10.0",
        "@solana-program/token": "0.9.0",
      });
    });

    it("adds no pins to a project with workspaces and drops the **/ keys", async () => {
      const result = await migrated({
        workspaces: ["packages/*"],
        resolutions: { "**/date-fns": "4.3.0", "left-pad": "1.3.0" },
      });
      expect(result.devDependencies).not.toHaveProperty("date-fns");
      expect(result.resolutions).toEqual({ "left-pad": "1.3.0" });
      expect(result).not.toHaveProperty("overrides");
    });

    it("leaves a package the project links, overrides or resolves itself alone", async () => {
      const overrides = {
        "rolldown@>=1": "1.2.0",
        vite: { ".": "$vite", picomatch: "4.0.2" },
      };
      const result = await migrated({
        devDependencies: { "date-fns": "link:../date-fns" },
        overrides,
        resolutions: { "**/date-fns": "4.3.0" },
      });
      expect(result.devDependencies["date-fns"]).toBe("link:../date-fns");
      expect(result.devDependencies).not.toHaveProperty("rolldown");
      // Only the pins it leaves to the scaffold are added.
      expect(result.overrides).toEqual({ ...overrides, ...SOLANA });
      expect(result.resolutions).toEqual(SOLANA);
    });
  },
);
