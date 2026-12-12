import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  bundleStack,
  hostsInstalls,
  readLocalPackages,
  pluginPackagesOf,
  pruneStack,
  registrySpecs,
  stackManifest,
  vendorsAfresh,
} from "../src/bundle-stack.js";
import { memberPluginFiles, memberProjectFiles } from "../src/member-files.js";
import { resolveShell, shellEnv, tauriConfigPatch } from "../src/shell.js";
import * as runner from "../src/runner.js";

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  temporary.push(dir);
  return dir;
}

/** A hosts project with a fake ph-cli and fake member runners. */
function makeProject(): string {
  const dir = tempDir("ph-desktop-proj-");
  writeFileSync(path.join(dir, "powerhouse.config.json"), "{}");
  writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "desk-lab", type: "module" }),
  );
  const phCliDir = path.join(dir, "node_modules", "@powerhousedao", "ph-cli");
  mkdirSync(path.join(phCliDir, "dist"), { recursive: true });
  writeFileSync(
    path.join(phCliDir, "package.json"),
    JSON.stringify({ name: "@powerhousedao/ph-cli", type: "module" }),
  );
  writeFileSync(path.join(phCliDir, "dist", "cli.mjs"), "// fake\n");

  const fakeDir = path.join(dir, "node_modules", "fake-runner");
  mkdirSync(fakeDir, { recursive: true });
  writeFileSync(
    path.join(fakeDir, "package.json"),
    JSON.stringify({
      name: "fake-runner",
      type: "module",
      exports: { ".": { import: "./index.js", default: "./index.js" } },
    }),
  );
  writeFileSync(
    path.join(fakeDir, "index.js"),
    `
import { appendFileSync } from "node:fs";
export const kind = "reactor";
export const hostSchema = { safeParse: (host) => ({ success: true, data: host }) };
export const argsSchema = {
  options: ["--label"],
  flags: ["--only-build"],
  onlyFor: { "--only-build": ["build"] },
};
export async function run() {}
export async function build(host, ctx) {
  const argv = ctx.argv ? { argv: ctx.argv } : {};
  appendFileSync(process.env.BUILD_SINK, JSON.stringify({ built: host.name, ...argv }) + "\\n");
}
`,
  );
  const noBuildDir = path.join(dir, "node_modules", "no-build-runner");
  mkdirSync(noBuildDir, { recursive: true });
  writeFileSync(
    path.join(noBuildDir, "package.json"),
    JSON.stringify({
      name: "no-build-runner",
      type: "module",
      exports: { ".": { import: "./index.js", default: "./index.js" } },
    }),
  );
  writeFileSync(
    path.join(noBuildDir, "index.js"),
    `export const kind = "reactor";
export const hostSchema = { safeParse: (host) => ({ success: true, data: host }) };
export async function run() {}
`,
  );

  const write = (name: string, source: string) => {
    const d = path.join(dir, "hosts", name);
    mkdirSync(d, { recursive: true });
    writeFileSync(path.join(d, "host.js"), source);
  };
  write(
    "connect",
    `export default { name: "desk-connect", runner: { module: "fake-runner", port: 6123 } };`,
  );
  write(
    "switchboard",
    `export default { name: "desk-switchboard", runner: { module: "no-build-runner", port: 7123 } };`,
  );
  write(
    "desktop",
    `export default {
      name: "desktop",
      runner: { module: "@powerhousedao/desktop/runner" },
      children: {
        "desktop-switchboard": { host: "switchboard" },
        "desktop-connect": { host: "connect" },
      },
      config: { runtimeRecord: false },
    };`,
  );
  return dir;
}

function makeShellProject(): string {
  const dir = tempDir("ph-desktop-shell-");
  mkdirSync(path.join(dir, "src-tauri"), { recursive: true });
  return dir;
}

const ctx = (dir: string, verb = "run") => ({
  projectRoot: dir,
  verb,
  env: {} as Record<string, string | undefined>,
});

describe("shell resolution", () => {
  it("fails loudly when nothing names a shell", () => {
    expect(() => resolveShell("/proj", undefined, {})).toThrow(
      /runner\.shell\.project.*PH_DESKTOP_SHELL/s,
    );
  });

  it("resolves a configured checkout and finds no exe gracefully", () => {
    const shell = makeShellProject();
    const resolved = resolveShell("/proj", { project: shell }, {});
    expect(resolved.projectDir).toBe(shell);
    expect(resolved.exe).toBeUndefined();
  });

  it("prefers a built exe when present", () => {
    const shell = makeShellProject();
    const exe = path.join(shell, "src-tauri", "target", "debug", "ph-win.exe");
    mkdirSync(path.dirname(exe), { recursive: true });
    writeFileSync(exe, "");
    expect(resolveShell("/proj", { project: shell }, {}).exe).toBe(exe);
  });

  it("honors PH_DESKTOP_SHELL when the host file names none", () => {
    const shell = makeShellProject();
    expect(
      resolveShell("/proj", undefined, { PH_DESKTOP_SHELL: shell }).projectDir,
    ).toBe(shell);
  });
});

describe("env wiring and config projection", () => {
  it("wires the env trio from the project", () => {
    const dir = makeProject();
    const env = shellEnv(dir, 6123, {});
    expect(env.PH_RUN_PROJECT).toBe(dir);
    expect(env.PH_RUN_CLI).toContain(path.join("ph-cli", "dist", "cli.mjs"));
    expect(env.PH_WIN_CONNECT_PORT).toBe("6123");
  });

  it("projects window + file associations into a tauri --config patch", () => {
    const patch = tauriConfigPatch({
      window: { title: "My Product", width: 1440 },
      fileAssociations: [".phd"],
    });
    expect(patch).toEqual({
      app: { windows: [{ title: "My Product", width: 1440 }] },
      bundle: {
        fileAssociations: [{ ext: ["phd"], name: "Powerhouse Document" }],
      },
    });
    expect(tauriConfigPatch(undefined)).toBeUndefined();
    expect(tauriConfigPatch({})).toBeUndefined();
  });
});

describe("build verb", () => {
  it("builds members that export build, skips the rest with a note", async () => {
    const dir = makeProject();
    const sink = path.join(dir, "build-sink.jsonl");
    process.env.BUILD_SINK = sink;
    const { loadHost } = await import("@powerhousedao/host-core");
    const host = runner.hostSchema.parse((await loadHost(dir, "desktop")).host);
    try {
      await runner.build(host, ctx(dir, "build"));
    } finally {
      delete process.env.BUILD_SINK;
    }
    const built = readFileSync(sink, "utf8").trim();
    expect(JSON.parse(built)).toEqual({ built: "desk-connect" });
  });

  it("hands each member the arguments its runner reads at build", async () => {
    const dir = makeProject();
    const sink = path.join(dir, "build-sink.jsonl");
    process.env.BUILD_SINK = sink;
    const { loadHost } = await import("@powerhousedao/host-core");
    const host = runner.hostSchema.parse((await loadHost(dir, "desktop")).host);
    try {
      await runner.build(host, {
        ...ctx(dir, "build"),
        argv: ["--label", "x", "--only-build"],
      });
      expect(JSON.parse(readFileSync(sink, "utf8").trim())).toEqual({
        built: "desk-connect",
        argv: ["--label", "x", "--only-build"],
      });
      rmSync(sink);
      await expect(
        runner.build(host, { ...ctx(dir, "build"), argv: ["--bogus"] }),
      ).rejects.toThrow(/hosts\/desktop: no member accepts --bogus\./);
      expect(existsSync(sink)).toBe(false);
    } finally {
      delete process.env.BUILD_SINK;
    }
  });

  it("refuses arguments when no member builds", async () => {
    const dir = makeProject();
    const d = path.join(dir, "hosts", "desk-nobuild");
    mkdirSync(d, { recursive: true });
    writeFileSync(
      path.join(d, "host.js"),
      `export default {
        name: "desk-nobuild",
        runner: { module: "@powerhousedao/desktop/runner" },
        children: { sb: { host: "switchboard" } },
        config: { runtimeRecord: false },
      };`,
    );
    const { loadHost } = await import("@powerhousedao/host-core");
    const host = runner.hostSchema.parse(
      (await loadHost(dir, "desk-nobuild")).host,
    );
    await expect(
      runner.build(host, {
        ...ctx(dir, "build"),
        argv: ["--ignore-type-errors"],
      }),
    ).rejects.toThrow(
      "hosts/desk-nobuild: no member runs this verb, so it takes no arguments, but got: --ignore-type-errors",
    );
  });

  it("gives each of several building members only its share", async () => {
    const dir = makeProject();
    // The switchboard member builds too, and takes other arguments.
    const sbDir = path.join(dir, "node_modules", "sb-runner");
    mkdirSync(sbDir, { recursive: true });
    writeFileSync(
      path.join(sbDir, "package.json"),
      JSON.stringify({
        name: "sb-runner",
        type: "module",
        exports: "./index.js",
      }),
    );
    writeFileSync(
      path.join(sbDir, "index.js"),
      `import { appendFileSync } from "node:fs";
export const kind = "reactor";
export const hostSchema = { safeParse: (host) => ({ success: true, data: host }) };
export const argsSchema = { options: ["--db-path"], flags: [] };
export async function run() {}
export async function build(host, ctx) {
  appendFileSync(process.env.BUILD_SINK, JSON.stringify({ built: host.name, argv: ctx.argv ?? null }) + "\\n");
}
`,
    );
    writeFileSync(
      path.join(dir, "hosts", "switchboard", "host.js"),
      `export default { name: "desk-switchboard", runner: { module: "sb-runner", port: 7123 } };`,
    );
    const sink = path.join(dir, "build-sink.jsonl");
    process.env.BUILD_SINK = sink;
    const { loadHost } = await import("@powerhousedao/host-core");
    const host = runner.hostSchema.parse((await loadHost(dir, "desktop")).host);
    try {
      await runner.build(host, {
        ...ctx(dir, "build"),
        argv: ["--db-path", "d", "--label", "x"],
      });
    } finally {
      delete process.env.BUILD_SINK;
    }
    const lines = readFileSync(sink, "utf8").trim().split("\n");
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { built: "desk-switchboard", argv: ["--db-path", "d"] },
      { built: "desk-connect", argv: ["--label", "x"] },
    ]);
  });
});

describe("bundle-stack staging", () => {
  it("stages hosts, config, dist and the manifest (vendor off)", () => {
    const dir = makeProject();
    mkdirSync(path.join(dir, "dist"), { recursive: true });
    writeFileSync(path.join(dir, "dist", "index.js"), "export {};");
    const connectBuild = path.join(".ph", "connect-build", "dist");
    mkdirSync(path.join(dir, connectBuild), { recursive: true });
    writeFileSync(path.join(dir, connectBuild, "index.html"), "<html></html>");
    const shell = makeShellProject();

    const result = bundleStack({
      projectRoot: dir,
      shellProjectDir: shell,
      vendor: false,
      connectPort: 6123,
      logger: () => undefined,
    });

    expect(result.vendored).toBe(false);
    // shell.json carries the probe/window port for the no-env packaged path.
    expect(
      JSON.parse(
        readFileSync(path.join(result.stackDir, "shell.json"), "utf8"),
      ),
    ).toEqual({ connectPort: 6123 });
    // The staged desktop host must run on the generic compound: inside the
    // package the shell IS the window — no nested shell runner.
    const stagedHost = readFileSync(
      path.join(result.stackDir, "hosts", "desktop", "host.js"),
      "utf8",
    );
    expect(stagedHost).not.toContain("@powerhousedao/desktop/runner");
    expect(stagedHost).toContain("@powerhousedao/host-core/runners/compound");
    expect(
      existsSync(path.join(result.stackDir, "hosts", "desktop", "host.js")),
    ).toBe(true);
    expect(
      existsSync(path.join(result.stackDir, "powerhouse.config.json")),
    ).toBe(true);
    expect(existsSync(path.join(result.stackDir, "dist", "index.js"))).toBe(
      true,
    );
    expect(
      existsSync(path.join(result.stackDir, connectBuild, "index.html")),
    ).toBe(true);
    const manifest = JSON.parse(
      readFileSync(path.join(result.stackDir, "package.json"), "utf8"),
    ) as { name: string; dependencies: Record<string, string> };
    expect(manifest.name).toBe("desk-lab");
    expect(manifest.dependencies["@powerhousedao/ph-run"]).toBe("dev");
    expect(manifest.dependencies).not.toHaveProperty("@powerhousedao/ph-cli");
  });

  it("leaves out a build of Connect in dist, which nothing serves", () => {
    const dir = makeProject();
    mkdirSync(path.join(dir, "dist", "assets"), { recursive: true });
    mkdirSync(path.join(dir, "dist", "browser"), { recursive: true });
    mkdirSync(path.join(dir, "dist", "node"), { recursive: true });
    writeFileSync(path.join(dir, "dist", "assets", "app.js"), "");
    writeFileSync(path.join(dir, "dist", "browser", "index.js"), "");
    writeFileSync(path.join(dir, "dist", "node", "index.mjs"), "");
    const { stackDir } = bundleStack({
      projectRoot: dir,
      shellProjectDir: tempDir("ph-desktop-shell-"),
      vendor: false,
      logger: () => undefined,
    });
    expect(existsSync(path.join(stackDir, "dist", "node", "index.mjs"))).toBe(
      true,
    );
    expect(existsSync(path.join(stackDir, "dist", "assets"))).toBe(false);
    expect(existsSync(path.join(stackDir, "dist", "browser"))).toBe(false);
  });
});

describe("bundle-stack project dependencies", () => {
  /**
   * A project whose piece resolves `loader` at run time. `loader` names
   * `engine` as a peer; `editor-lib` serves its editors, and the stack
   * provides `document-model`.
   */
  function projectWithLoader(withPiece: boolean): string {
    const dir = makeProject();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "desk-lab",
        type: "module",
        dependencies: {
          "document-model": "^6.0.0",
          "editor-lib": "^4.0.0",
          engine: "1.2.3",
          loader: "catalog:",
        },
      }),
    );
    const loader = path.join(dir, "node_modules", "loader");
    mkdirSync(loader, { recursive: true });
    writeFileSync(
      path.join(loader, "package.json"),
      JSON.stringify({
        name: "loader",
        version: "2.0.0",
        peerDependencies: { engine: "1", "document-model": "6" },
      }),
    );
    const built = path.join(dir, "dist", "node", withPiece ? "pieces/x" : "");
    mkdirSync(built, { recursive: true });
    writeFileSync(
      path.join(built, "index.mjs"),
      'import "document-model";\nexport const load = () => require.resolve("loader/pdf");',
    );
    return dir;
  }

  const dependenciesOf = (stackDir: string) =>
    (
      JSON.parse(readFileSync(path.join(stackDir, "package.json"), "utf8")) as {
        dependencies: Record<string, string>;
      }
    ).dependencies;

  it("installs what the project's pieces load, at the versions it has", () => {
    const { stackDir } = bundleStack({
      projectRoot: projectWithLoader(true),
      shellProjectDir: makeShellProject(),
      vendor: false,
      logger: () => undefined,
    });
    expect(dependenciesOf(stackDir)).toEqual({
      engine: "1.2.3",
      loader: "2.0.0",
      "@powerhousedao/ph-run": "dev",
    });
  });

  it("installs them beside local packages too", () => {
    const packs = tempDir("ph-desktop-packs-");
    const run = packTarball(packs, "run.tgz", "@powerhousedao/ph-run");
    const { stackDir } = bundleStack({
      projectRoot: projectWithLoader(true),
      shellProjectDir: makeShellProject(),
      vendor: false,
      localPackagesDir: packs,
      logger: () => undefined,
    });
    expect(dependenciesOf(stackDir)).toMatchObject({
      engine: "1.2.3",
      loader: "2.0.0",
      "@powerhousedao/ph-run": `file:${run}`,
    });
  });

  it("installs none of them for a project without pieces", () => {
    const { stackDir } = bundleStack({
      projectRoot: projectWithLoader(false),
      shellProjectDir: makeShellProject(),
      vendor: false,
      logger: () => undefined,
    });
    expect(dependenciesOf(stackDir)).toEqual({
      "@powerhousedao/ph-run": "dev",
    });
  });
});

describe("what the hosts' plugin files load", () => {
  /** A server plugin given by path that loads a native binding through a
   * helper beside it, and the stack's own zod. */
  function projectWithPluginFile(): string {
    const dir = makeProject();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "desk-lab",
        type: "module",
        dependencies: { keychain: "^2.1.0", "other-lib": "1.0.0", zod: "4" },
        devDependencies: { "dev-tool": "1.0.0" },
      }),
    );
    installIn(dir, "keychain", { version: "2.1.2" });
    const plugins = path.join(dir, "hosts", "desktop", "plugins");
    mkdirSync(path.join(plugins, "lib"), { recursive: true });
    writeFileSync(
      path.join(plugins, "bootstrap.js"),
      'import { z } from "zod";\nimport { secrets } from "./lib/secrets.js";\nexport default () => ({ name: "bootstrap" });',
    );
    writeFileSync(
      path.join(plugins, "lib", "secrets.js"),
      'import "dev-tool";\nexport const secrets = () => import("keychain");',
    );
    return dir;
  }

  /** A package in `dir`'s node_modules. */
  function installIn(dir: string, name: string, manifest: object = {}): void {
    const at = path.join(dir, "node_modules", name);
    mkdirSync(at, { recursive: true });
    writeFileSync(
      path.join(at, "package.json"),
      JSON.stringify({ name, ...manifest }),
    );
  }

  /** Stages without vendoring, over a tree that holds `tree` when given. */
  const stage = (
    projectRoot: string,
    pluginFiles?: string[],
    tree?: string[],
  ) => {
    const lines: string[] = [];
    const shellProjectDir = makeShellProject();
    const stackDir = path.join(shellProjectDir, "dist-stack");
    for (const name of tree ?? []) installIn(stackDir, name);
    if (tree)
      mkdirSync(path.join(stackDir, "node_modules"), { recursive: true });
    const result = bundleStack({
      projectRoot,
      shellProjectDir,
      vendor: false,
      pluginFiles,
      logger: (line) => lines.push(line),
    });
    const { dependencies } = JSON.parse(
      readFileSync(path.join(result.stackDir, "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    return { ...result, dependencies, lines };
  };

  it("are what they and the files they import load, with the manifest as it was", () => {
    const staged = stage(projectWithPluginFile(), [
      "./hosts/desktop/plugins/bootstrap.js",
    ]);
    expect(staged.hostsLoad).toEqual(["keychain"]);
    expect(staged.lines).toContain("  the hosts' plugin files load keychain");
    expect(staged.dependencies).toEqual({ "@powerhousedao/ph-run": "dev" });
  });

  it("are left alone when the hosts give no plugin file", () => {
    const staged = stage(projectWithPluginFile());
    expect(staged.hostsLoad).toEqual([]);
    expect(staged.lines.join("\n")).not.toContain("plugin file");
    expect(staged.dependencies).toEqual({ "@powerhousedao/ph-run": "dev" });
  });

  it("include a devDependency, which the stack lacks unless ph-run brings it", () => {
    const plugin = ["./hosts/desktop/plugins/bootstrap.js"];
    const warning = (lines: string[]) =>
      lines.filter((line) => line.includes("devDependencies"));
    expect(warning(stage(projectWithPluginFile(), plugin, []).lines)).toEqual([
      "  dev-tool: a hosts plugin file loads it, but the project lists it in devDependencies, so the stack won't carry it",
    ]);
    expect(
      warning(stage(projectWithPluginFile(), plugin, ["dev-tool"]).lines),
    ).toEqual([]);
  });

  it("are found by the build, from a wrapper's plugins", async () => {
    const dir = projectWithPluginFile();
    const shell = makeShellProject();
    writeFileSync(
      path.join(dir, "hosts", "desktop", "host.js"),
      `export default {
        name: "desktop",
        runner: {
          module: "@powerhousedao/desktop/runner",
          shell: { project: ${JSON.stringify(shell)} },
          vendorStack: false,
        },
        children: {
          "desktop-switchboard": {
            host: "switchboard",
            runner: { plugins: ["./hosts/desktop/plugins/bootstrap.js"] },
          },
          "desktop-connect": { host: "connect" },
        },
        config: { runtimeRecord: false },
      };`,
    );
    process.env.BUILD_SINK = path.join(dir, "build-sink.jsonl");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { loadHost } = await import("@powerhousedao/host-core");
    const host = runner.hostSchema.parse((await loadHost(dir, "desktop")).host);
    try {
      await runner.build(host, ctx(dir, "build"));
      expect(log.mock.calls.flat()).toContain(
        "  the hosts' plugin files load keychain",
      );
    } finally {
      delete process.env.BUILD_SINK;
      log.mockRestore();
    }
  });

  // A fake npm on PATH records each install and fails on broken-lib.
  it.skipIf(process.platform === "win32")(
    "are installed one at a time beside ph-run, a failure only said",
    () => {
      const project = projectWithPluginFile();
      const manifest = JSON.parse(
        readFileSync(path.join(project, "package.json"), "utf8"),
      ) as { dependencies: Record<string, string> };
      manifest.dependencies["broken-lib"] = "1.0.0";
      writeFileSync(
        path.join(project, "package.json"),
        JSON.stringify(manifest),
      );
      writeFileSync(
        path.join(project, "hosts", "desktop", "plugins", "lib", "broken.js"),
        'export const broken = () => import("broken-lib");',
      );
      const bin = tempDir("ph-desktop-npm-");
      const calls = path.join(bin, "calls.txt");
      writeFileSync(
        path.join(bin, "npm"),
        `#!/bin/sh
echo "$@" >> "${calls}"
for arg in "$@"; do
  case "$arg" in broken-lib@*) echo "npm error code E404" >&2; exit 1 ;; esac
done
for arg in "$@"; do
  case "$arg" in install|--*) ;; *)
    mkdir -p "node_modules/\${arg%@*}"
    echo "{}" > "node_modules/\${arg%@*}/package.json" ;;
  esac
done
`,
        { mode: 0o755 },
      );
      const lines: string[] = [];
      const pathBefore = process.env.PATH;
      process.env.PATH = `${bin}${path.delimiter}${pathBefore}`;
      let stackDir: string;
      try {
        ({ stackDir } = bundleStack({
          projectRoot: project,
          shellProjectDir: makeShellProject(),
          pluginFiles: [
            "./hosts/desktop/plugins/bootstrap.js",
            "./hosts/desktop/plugins/lib/broken.js",
          ],
          logger: (line) => lines.push(line),
        }));
      } finally {
        process.env.PATH = pathBefore;
      }
      const flags =
        "--install-strategy=hoisted --omit=dev --no-audit --no-fund";
      const first = "@powerhousedao/ph-run@dev @powerhousedao/host-core@dev";
      expect(readFileSync(calls, "utf8").trim().split("\n")).toEqual([
        `install ${first} ${flags}`,
        `install ${first} broken-lib@1.0.0 ${flags}`,
        `install ${first} keychain@2.1.2 ${flags}`,
      ]);
      expect(existsSync(path.join(stackDir, "node_modules", "keychain"))).toBe(
        true,
      );
      expect(lines).toContain(
        "  broken-lib@1.0.0: npm couldn't add it beside ph-run, so a plugin file that loads it will fail (1):\nnpm error code E404\n",
      );
    },
  );

  describe("what a stack installs for them", () => {
    it("is what ph-run's tree lacks, at the installed versions, with declared peers", () => {
      const project = makeProject();
      installIn(project, "keychain", {
        version: "2.1.2",
        peerDependencies: { "keychain-engine": "1", zod: "4" },
      });
      installIn(project, "keychain-engine", { version: "1.0.3" });
      installIn(project, "fastify", { version: "5.2.0" });
      const stack = tempDir("ph-desktop-stack-");
      installIn(stack, "fastify", { version: "5.8.5" });
      expect(
        hostsInstalls(project, stack, ["keychain", "fastify", "undeclared"], {
          keychain: "^2.1.0",
          "keychain-engine": "catalog:",
          fastify: "5.2.0",
          zod: "4",
        }),
      ).toEqual({
        specs: ["keychain@2.1.2", "keychain-engine@1.0.3"],
        skipped: [],
      });
    });

    it("leaves out what doesn't come from the registry", () => {
      const project = makeProject();
      const declared = {
        "ws-lib": "workspace:*",
        "linked-lib": "link:../linked",
        "file-lib": "file:../file-lib",
        "alias-lib": "npm:other@1.0.0",
        "git-lib": "github:acme/git-lib#abc",
        "short-lib": "acme/short-lib",
        "tag-lib": "latest",
      };
      for (const name of Object.keys(declared)) {
        installIn(project, name, { version: "1.0.0" });
      }
      installIn(project, "odd-lib", { version: '1.0.0"; touch pwned; "' });
      expect(
        hostsInstalls(
          project,
          tempDir("ph-desktop-stack-"),
          [...Object.keys(declared), "odd-lib"],
          { ...declared, "odd-lib": "1.0.0" },
        ),
      ).toEqual({
        specs: ["tag-lib@1.0.0"],
        skipped: [
          "alias-lib",
          "file-lib",
          "git-lib",
          "linked-lib",
          "odd-lib",
          "short-lib",
          "ws-lib",
        ],
      });
    });
  });
});

describe("the files a stack's hosts name", () => {
  it("are the drive icons a server member declares, not URLs or Connect's", async () => {
    const dir = makeProject();
    writeFileSync(
      path.join(dir, "hosts", "switchboard", "host.js"),
      `export default {
        name: "desk-switchboard",
        runner: { module: "no-build-runner", port: 7123 },
        reactor: { drives: [
          { slug: "books", icon: "./icons/books.png" },
          { slug: "web", icon: "https://example.com/web.png" },
          { slug: "plain" },
        ] },
      };`,
    );
    writeFileSync(
      path.join(dir, "hosts", "desktop", "host.js"),
      `export default {
        name: "desktop",
        runner: { module: "@powerhousedao/desktop/runner" },
        children: {
          "desktop-switchboard": {
            host: "switchboard",
            reactor: { drives: [{ slug: "own", icon: "./icons/own.png" }] },
          },
          "desktop-connect": { host: "connect" },
        },
        config: { runtimeRecord: false },
      };`,
    );
    const { loadHost } = await import("@powerhousedao/host-core");
    const host = runner.hostSchema.parse((await loadHost(dir, "desktop")).host);
    expect(await memberProjectFiles(host, dir)).toEqual([
      "./icons/books.png",
      "./icons/own.png",
    ]);
  });

  it("include the plugin files the server members load, as wrapped", async () => {
    const dir = makeProject();
    writeFileSync(
      path.join(dir, "hosts", "switchboard", "host.js"),
      `export default {
        name: "desk-switchboard",
        runner: {
          module: "no-build-runner",
          port: 7123,
          plugins: ["./hosts/switchboard/plugins/replaced.js"],
        },
      };`,
    );
    writeFileSync(
      path.join(dir, "hosts", "connect", "host.js"),
      `export default {
        name: "desk-connect",
        runner: {
          module: "@powerhousedao/ph-cli/runners/connect",
          plugins: ["./hosts/connect/plugins/compiled.js"],
        },
      };`,
    );
    writeFileSync(
      path.join(dir, "hosts", "desktop", "host.js"),
      `export default {
        name: "desktop",
        runner: { module: "@powerhousedao/desktop/runner" },
        children: {
          "desktop-switchboard": {
            host: "switchboard",
            runner: {
              plugins: [
                "some-plugin-package",
                "./hosts/desktop/plugins/bootstrap.js",
                { module: "./hosts/desktop/plugins/off.js", enabled: false },
              ],
            },
          },
          "desktop-connect": { host: "connect" },
        },
        config: { runtimeRecord: false },
      };`,
    );
    const { loadHost } = await import("@powerhousedao/host-core");
    const host = runner.hostSchema.parse((await loadHost(dir, "desktop")).host);
    expect(await memberPluginFiles(host, dir)).toEqual([
      "./hosts/desktop/plugins/bootstrap.js",
    ]);
  });

  it("are staged at their project paths, and nothing from outside the project", () => {
    const parent = tempDir("ph-desktop-files-");
    const projectRoot = path.join(parent, "project");
    mkdirSync(path.join(projectRoot, "icons"), { recursive: true });
    writeFileSync(path.join(projectRoot, "package.json"), "{}");
    writeFileSync(path.join(projectRoot, "icons", "books.png"), "png");
    writeFileSync(path.join(parent, "outside.png"), "png");
    const { stackDir } = bundleStack({
      projectRoot,
      shellProjectDir: path.join(parent, "shell"),
      vendor: false,
      projectFiles: ["./icons/books.png", "../outside.png", "./icons/gone.png"],
      logger: () => undefined,
    });
    expect(
      readFileSync(path.join(stackDir, "icons", "books.png"), "utf8"),
    ).toBe("png");
    expect(existsSync(path.join(stackDir, "icons", "gone.png"))).toBe(false);
    expect(existsSync(path.join(parent, "shell", "outside.png"))).toBe(false);
  });
});

describe("the versions a stack vendors", () => {
  function projectWith(installed: Record<string, string>): string {
    const dir = tempDir("ph-desktop-versions-");
    for (const [pkg, version] of Object.entries(installed)) {
      const at = path.join(dir, "node_modules", pkg);
      mkdirSync(at, { recursive: true });
      writeFileSync(
        path.join(at, "package.json"),
        JSON.stringify({ name: pkg, version }),
      );
    }
    return dir;
  }

  it("are the ones the project has installed, not what a tag points at", () => {
    const projectRoot = projectWith({
      "@powerhousedao/ph-cli": "6.2.3-dev.90",
      "@powerhousedao/host-core": "6.2.3-dev.90",
      "plain-plugin": "2.0.0",
    });
    expect(
      registrySpecs({
        projectRoot,
        plugins: ["plain-plugin", "@powerhousedao/portle"],
      }),
    ).toEqual([
      "@powerhousedao/ph-run@6.2.3-dev.90",
      "@powerhousedao/host-core@6.2.3-dev.90",
      "plain-plugin@2.0.0",
      // not installed: ph-cli's version, as the monorepo releases together
      "@powerhousedao/portle@6.2.3-dev.90",
    ]);
  });

  it("are all the one the host names, and dev with nothing to go on", () => {
    const projectRoot = projectWith({
      "@powerhousedao/ph-cli": "6.2.3-dev.90",
    });
    expect(
      registrySpecs({ projectRoot, phCliVersion: "6.2.3-dev.91" }),
    ).toEqual([
      "@powerhousedao/ph-run@6.2.3-dev.91",
      "@powerhousedao/host-core@6.2.3-dev.91",
    ]);
    expect(registrySpecs({ projectRoot: projectWith({}) })).toEqual([
      "@powerhousedao/ph-run@dev",
      "@powerhousedao/host-core@dev",
    ]);
  });
});

/** A `pnpm pack`-shaped tarball: package/package.json inside. */
function packTarball(
  dir: string,
  file: string,
  name: string,
  manifest: object = {},
): string {
  const src = tempDir("ph-desktop-pkg-");
  mkdirSync(path.join(src, "package"));
  writeFileSync(
    path.join(src, "package", "package.json"),
    JSON.stringify({ name, version: "1.0.0-dev.1", ...manifest }),
  );
  const tarball = path.join(dir, file);
  const r = spawnSync("tar", ["-czf", file, "-C", src, "package"], {
    cwd: dir,
  });
  expect(r.status).toBe(0);
  return tarball;
}

describe("the package a stack is", () => {
  it("keeps the project's version and exports, which its pieces and models need", () => {
    const parent = tempDir("ph-desktop-identity-");
    const projectRoot = path.join(parent, "project");
    mkdirSync(projectRoot);
    const exports = { "./document-models": { node: "./dist/models.mjs" } };
    writeFileSync(
      path.join(projectRoot, "package.json"),
      JSON.stringify({ name: "lab", version: "1.2.3", exports }),
    );
    const { stackDir } = bundleStack({
      projectRoot,
      shellProjectDir: path.join(parent, "shell"),
      vendor: false,
      logger: () => undefined,
    });
    expect(
      JSON.parse(readFileSync(path.join(stackDir, "package.json"), "utf8")),
    ).toMatchObject({ name: "lab", version: "1.2.3", exports });
  });
});

describe("the OAuth clients a stack ships", () => {
  function stagedFrom(clients: Record<string, string>) {
    const parent = tempDir("ph-desktop-oauth-");
    const projectRoot = path.join(parent, "project");
    mkdirSync(projectRoot);
    writeFileSync(path.join(projectRoot, "package.json"), "{}");
    writeFileSync(path.join(parent, "desktop.json"), "the desktop client");
    writeFileSync(path.join(parent, "web.json"), "the web client");
    writeFileSync(
      path.join(projectRoot, "powerhouse.config.json"),
      JSON.stringify({
        keep: "this",
        workflows: { oauthApps: [{ id: "google", clients }] },
      }),
    );
    const logs: string[] = [];
    const { stackDir } = bundleStack({
      projectRoot,
      shellProjectDir: path.join(parent, "shell"),
      vendor: false,
      logger: (message) => logs.push(message),
    });
    const config = JSON.parse(
      readFileSync(path.join(stackDir, "powerhouse.config.json"), "utf8"),
    ) as {
      keep: string;
      workflows: { oauthApps: { clients: Record<string, string> }[] };
    };
    return { config, logs, stackDir };
  }

  it("moves the desktop client inside the stack, and leaves the web one out", () => {
    const { config, stackDir } = stagedFrom({
      desktop: "../desktop.json",
      web: "../web.json",
    });
    expect(config.keep).toBe("this");
    expect(config.workflows.oauthApps[0].clients).toEqual({
      desktop: "./oauth/desktop.json",
    });
    expect(
      readFileSync(path.join(stackDir, "oauth/desktop.json"), "utf8"),
    ).toBe("the desktop client");
    expect(existsSync(path.join(stackDir, "oauth/web.json"))).toBe(false);
  });

  it("says so when the desktop client isn't there", () => {
    const { config, logs } = stagedFrom({ desktop: "../missing.json" });
    expect(config.workflows.oauthApps[0].clients).toEqual({});
    expect(logs.join(" ")).toContain("no desktop client");
  });
});

describe("the AI demo key a stack ships", () => {
  function stagedFrom(demoKeyFile: string) {
    const parent = tempDir("ph-desktop-demo-");
    const projectRoot = path.join(parent, "project");
    mkdirSync(projectRoot);
    writeFileSync(path.join(projectRoot, "package.json"), "{}");
    writeFileSync(path.join(parent, "demo-key.txt"), "the demo key");
    writeFileSync(
      path.join(projectRoot, "powerhouse.config.json"),
      JSON.stringify({ ai: { demoKeyFile } }),
    );
    const logs: string[] = [];
    const { stackDir } = bundleStack({
      projectRoot,
      shellProjectDir: path.join(parent, "shell"),
      vendor: false,
      logger: (message) => logs.push(message),
    });
    const config = JSON.parse(
      readFileSync(path.join(stackDir, "powerhouse.config.json"), "utf8"),
    ) as { ai: { demoKeyFile?: string } };
    return { config, logs, stackDir };
  }

  it("moves it inside the stack", () => {
    const { config, stackDir } = stagedFrom("../demo-key.txt");
    expect(config.ai.demoKeyFile).toBe("./ai/demo-key.txt");
    expect(readFileSync(path.join(stackDir, "ai/demo-key.txt"), "utf8")).toBe(
      "the demo key",
    );
  });

  it("ships none when the file isn't there, as on a build with no secrets", () => {
    const { config, logs, stackDir } = stagedFrom("../missing.txt");
    expect(config.ai.demoKeyFile).toBeUndefined();
    expect(existsSync(path.join(stackDir, "ai"))).toBe(false);
    expect(logs.join(" ")).toContain("no AI demo key");
  });
});

describe("what a stack leaves out", () => {
  function stackWith(files: string[]): string {
    const dir = tempDir("ph-desktop-prune-");
    for (const file of files) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), "x");
    }
    return dir;
  }

  it("removes what nothing reads at runtime, and folders that leaves empty", () => {
    const dir = stackWith([
      "node_modules/a/index.d.ts",
      "node_modules/a/index.d.mts",
      "node_modules/a/index.js.map",
      "node_modules/a/index.test.js",
      "node_modules/a/README.md",
      "node_modules/a/CHANGELOG.md",
      "node_modules/a/__tests__/deep/case.js",
      "node_modules/a/types/only.d.ts",
      "dist/types/thing.d.ts",
      "hosts/connect/page.test.tsx",
    ]);

    expect(pruneStack(dir)).toBe(10);
    expect(existsSync(path.join(dir, "node_modules/a/types"))).toBe(false);
    expect(existsSync(path.join(dir, "dist/types"))).toBe(false);
  });

  it("keeps code, licences, and the project's own notes", () => {
    const kept = [
      "node_modules/a/index.js",
      "node_modules/a/LICENSE",
      "node_modules/a/LICENSE.md",
      "node_modules/a/package.json",
      "node_modules/a/map.js",
      "node_modules/a/pglite.wasm",
      "node_modules/a/test/fixture.js",
      "agents/README.md",
    ];
    const dir = stackWith(kept);

    expect(pruneStack(dir)).toBe(0);
    for (const file of kept)
      expect(existsSync(path.join(dir, file))).toBe(true);
  });
});

describe("the plugins a stack ships", () => {
  it("names the package of each plugin that resolves in Node", () => {
    const connectBuiltIn = "@powerhousedao/connect/plugins/workflows";
    const packages = pluginPackagesOf(
      [
        "@powerhousedao/portle/switchboard",
        { module: "@powerhousedao/switchboard/plugins/ai", config: {} },
        { module: "off-plugin", enabled: false },
        "plain-plugin/entry",
        "./local-plugin.js",
        connectBuiltIn,
      ],
      "hosts/x/host.js",
      (specifier) => specifier !== connectBuiltIn,
    );
    expect(packages).toEqual([
      "@powerhousedao/portle",
      "@powerhousedao/switchboard",
      "plain-plugin",
    ]);
  });

  it("depends on them, from a tarball when there is one", () => {
    const manifest = stackManifest({
      name: "lab",
      version: "6.0.0",
      local: { "@powerhousedao/portle": "file:/p/portle.tgz" },
      plugins: ["@powerhousedao/portle", "plain-plugin"],
    });
    expect(manifest.dependencies).toMatchObject({
      "@powerhousedao/portle": "file:/p/portle.tgz",
      "plain-plugin": "6.0.0",
    });
  });
});

describe("bundle-stack local packages", () => {
  it("names each tarball by the package inside it", () => {
    const dir = tempDir("ph-desktop-packs-");
    const cli = packTarball(
      dir,
      "powerhousedao-ph-cli-1.tgz",
      "@powerhousedao/ph-cli",
    );
    const dm = packTarball(dir, "document-model-1.tgz", "document-model");
    writeFileSync(path.join(dir, "notes.txt"), "not a tarball");
    expect(readLocalPackages(dir)).toEqual({
      "@powerhousedao/ph-cli": `file:${cli}`,
      "document-model": `file:${dm}`,
    });
    expect(() => readLocalPackages(tempDir("ph-desktop-empty-"))).toThrow(
      /no package tarballs/,
    );
    packTarball(dir, "powerhousedao-ph-cli-0.tgz", "@powerhousedao/ph-cli");
    expect(() => readLocalPackages(dir)).toThrow(
      /two tarballs for @powerhousedao\/ph-cli/,
    );
  });

  it("overrides every local package and names the same spec directly", () => {
    const local = {
      "@powerhousedao/ph-run": "file:/p/ph-run.tgz",
      "@powerhousedao/host-core": "file:/p/host-core.tgz",
      "@powerhousedao/shared": "file:/p/shared.tgz",
    };
    expect(stackManifest({ name: "lab", version: "dev", local })).toEqual({
      name: "lab",
      private: true,
      type: "module",
      dependencies: {
        "@powerhousedao/ph-run": "file:/p/ph-run.tgz",
        "@powerhousedao/host-core": "file:/p/host-core.tgz",
      },
      overrides: local,
    });
    // what the directory lacks comes from the registry (or phCliSpec)
    const partial = stackManifest({
      name: "lab",
      version: "6.0.0",
      phCliSpec: "/p/run.tgz",
      local: { "@powerhousedao/shared": "file:/p/shared.tgz" },
    });
    expect(partial.dependencies).toEqual({
      "@powerhousedao/ph-run": "/p/run.tgz",
      "@powerhousedao/host-core": "6.0.0",
    });
    expect(stackManifest({ name: "lab", version: "dev" })).not.toHaveProperty(
      "overrides",
    );
  });

  it("vendors afresh over a local or a folded tree, and only then", () => {
    const plain = tempDir("ph-desktop-tree-");
    mkdirSync(path.join(plain, "node_modules", "left-pad"), {
      recursive: true,
    });
    writeFileSync(
      path.join(plain, "package-lock.json"),
      '{"packages":{"node_modules/left-pad":{"resolved":"https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz"}}}',
    );
    expect(vendorsAfresh(plain, false)).toBe(false);
    expect(vendorsAfresh(plain, true)).toBe(true);

    const fromLocal = tempDir("ph-desktop-tree-");
    writeFileSync(
      path.join(fromLocal, "package-lock.json"),
      '{"packages":{"node_modules/a":{"resolved": "file:../a.tgz"}}}',
    );
    expect(vendorsAfresh(fromLocal, false)).toBe(true);

    // what bundle-backend leaves: chunks under .stack, stubs for the rest
    const folded = tempDir("ph-desktop-tree-");
    mkdirSync(path.join(folded, "node_modules", ".stack"), { recursive: true });
    expect(vendorsAfresh(folded, false)).toBe(true);
  });

  it("stages the local manifest even with vendoring off", () => {
    const dir = makeProject();
    const packs = tempDir("ph-desktop-packs-");
    const cli = packTarball(packs, "cli.tgz", "@powerhousedao/ph-cli");
    const result = bundleStack({
      projectRoot: dir,
      shellProjectDir: makeShellProject(),
      vendor: false,
      localPackagesDir: packs,
      logger: () => undefined,
    });
    const manifest = JSON.parse(
      readFileSync(path.join(result.stackDir, "package.json"), "utf8"),
    ) as { overrides: Record<string, string> };
    expect(manifest.overrides).toEqual({
      "@powerhousedao/ph-cli": `file:${cli}`,
    });
  });
});
