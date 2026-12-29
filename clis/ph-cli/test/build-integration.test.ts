// `runBuild` end to end on fixture projects, every build step running.

import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isBuiltin } from "node:module";
import { delimiter, join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import {
  generatePiece,
  generatePieceAction,
  generatePieceTrigger,
} from "@powerhousedao/codegen";
import { buildTsMorphProject } from "@powerhousedao/codegen/utils";
import { packageJsonExports } from "@powerhousedao/shared/clis/constants";
import type { Manifest } from "@powerhousedao/shared/document-model";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { runBuild } from "../src/services/build.js";
import { BuildRefusal } from "../src/services/package-build/pipeline/steps.js";
import { buildPackage } from "../src/services/package-build/run-build.js";
import { standardBuildSteps } from "../src/services/package-build/steps/standard.js";
import type { BuildArgs } from "../src/types.js";
import { treeDigest } from "./staged-build-project.js";

const linkType = process.platform === "win32" ? "junction" : "dir";

const fixtures = join(import.meta.dirname, "fixtures");
const originalCwd = process.cwd();

const args = {
  outDir: "dist",
  noSharedDeps: false,
  debug: undefined,
} as BuildArgs;

const readJson = <T>(file: string): T =>
  JSON.parse(readFileSync(file, "utf8")) as T;

// Every specifier the built module still imports; a self-contained piece has
// none but node built-ins.
function bareImports(bundle: string): string[] {
  // Inlined dependencies keep JSDoc like `@type {import('./eval')}`
  const source = bundle.replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  for (const match of source.matchAll(/from\s+["']([^"']+)["']/g)) {
    found.push(match[1]);
  }
  for (const match of source.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) {
    found.push(match[1]);
  }
  // isBuiltin, not a "node:" prefix test: a bundled dependency may import a
  // builtin bare ("crypto"), which a host resolves and a piece may keep.
  return found.filter((spec) => !isBuiltin(spec));
}

function clean(fixture: string) {
  rmSync(join(fixture, "dist"), { recursive: true, force: true });
  for (const entry of readdirSync(fixture)) {
    if (entry.endsWith(".tsbuildinfo")) rmSync(join(fixture, entry));
  }
}

let warnings: string[];

// The fixtures are plain directories with no node_modules, so the build's last
// step finds no `tailwindcss` binary to run.

// Standing one on PATH keeps the run whole and still proves what ph-cli owns
// here: the entry it feeds Tailwind, and where it writes the result.
//
// The stub's work lives in a .mjs file that both entry points hand to node:
// a lone `#!/bin/sh` script is unreachable on Windows, which resolves a bare
// `tailwindcss` only through PATHEXT (.cmd among them, no extension never).
let stubDir: string;

beforeAll(() => {
  stubDir = mkdtempSync(join(tmpdir(), "ph-tailwind-stub-"));

  writeFileSync(
    join(stubDir, "tailwindcss.mjs"),
    [
      'import { readFileSync } from "node:fs";',
      "// Echoes the entry from stdin, as Tailwind would its build.",
      'process.stdout.write(readFileSync(0, "utf8"));',
      "",
    ].join("\n"),
  );

  const posix = join(stubDir, "tailwindcss");
  writeFileSync(
    posix,
    `#!/bin/sh\nexec node "$(dirname "$0")/tailwindcss.mjs" "$@"\n`,
  );
  chmodSync(posix, 0o755);

  // PATHEXT makes this the one Windows actually runs; harmless elsewhere.
  writeFileSync(
    join(stubDir, "tailwindcss.cmd"),
    '@echo off\r\nnode "%~dp0tailwindcss.mjs" %*\r\n',
  );

  process.env.PATH = `${stubDir}${delimiter}${process.env.PATH ?? ""}`;
});

afterAll(() => {
  rmSync(stubDir, { recursive: true, force: true });
});

beforeEach(() => {
  warnings = [];
  vi.spyOn(console, "warn").mockImplementation((...parts: unknown[]) => {
    const message = parts.map(String).join(" ");
    // Rolldown's timing advice depends on the machine, not on the build.
    if (!message.includes("[PLUGIN_TIMINGS]")) warnings.push(message);
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  process.chdir(originalCwd);
  vi.restoreAllMocks();
});

describe("runBuild on a piece-only package", () => {
  const fixture = join(fixtures, "piece-only-package");
  const dist = join(fixture, "dist");
  const sourceManifest = join(fixture, "powerhouse.manifest.json");

  it("builds each piece self-contained, describes it and lists it in the dist manifest", async () => {
    const manifestBefore = readFileSync(sourceManifest);
    clean(fixture);
    process.chdir(fixture);

    await runBuild(args);

    // The empty bareImports below only bites because a piece really imports a
    // package the node build externalizes; zod is in the shared external set.
    expect(
      readFileSync(
        join(fixture, "pieces", "hello", "lib", "greeting.ts"),
        "utf8",
      ),
    ).toContain('from "zod"');

    // The list, and one directory per listed piece, each holding one module.
    expect(existsSync(join(dist, "node", "pieces", "index.mjs"))).toBe(true);
    for (const dir of ["hello", "goodbye"]) {
      const pieceDir = join(dist, "node", "pieces", dir);
      expect(readdirSync(pieceDir).sort()).toEqual([
        "descriptor.json",
        "index.mjs",
        "package.json",
      ]);
      const module = readFileSync(join(pieceDir, "index.mjs"), "utf8");
      expect(bareImports(module)).toEqual([]);
    }

    // The dynamic import and the cross-piece helper were inlined, not chunked.
    const hello = readFileSync(
      join(dist, "node", "pieces", "hello", "index.mjs"),
      "utf8",
    );
    expect(hello).toContain("toUpperCase");
    expect(
      readdirSync(join(dist, "node", "pieces")).filter((f) =>
        f.endsWith(".mjs"),
      ),
    ).toEqual(["index.mjs"]);

    // The descriptor: the list's name, the package's version, the piece's metadata,
    // and none of the functions a prop or an action carries.
    type Descriptor = {
      name: string;
      version: string;
      displayName: string;
      description: string;
      actions: Record<
        string,
        {
          displayName: string;
          props: Record<string, Record<string, unknown>>;
          run?: unknown;
        }
      >;
      triggers: Record<string, unknown>;
    };
    const helloDescriptor = readJson<Descriptor>(
      join(dist, "node", "pieces", "hello", "descriptor.json"),
    );
    expect(helloDescriptor.name).toBe("@fixture/piece-hello");
    expect(helloDescriptor.version).toBe("1.2.3");
    expect(helloDescriptor.displayName).toBe("Hello");
    expect(helloDescriptor.actions.say_hello.props.who).toEqual({
      type: "SHORT_TEXT",
      displayName: "Who",
      required: true,
    });
    expect(helloDescriptor.actions.say_hello).not.toHaveProperty("run");
    expect(helloDescriptor.triggers).toEqual({});

    // The metadata() path: the piece's own method was used.
    const goodbyeDescriptor = readJson<Descriptor & { deprecated: boolean }>(
      join(dist, "node", "pieces", "goodbye", "descriptor.json"),
    );
    expect(goodbyeDescriptor.name).toBe("@fixture/piece-goodbye");
    expect(goodbyeDescriptor.version).toBe("1.2.3");
    expect(goodbyeDescriptor.displayName).toBe("Goodbye");
    expect(goodbyeDescriptor.deprecated).toBe(false);
    expect(goodbyeDescriptor.actions.say_hello.displayName).toBe("Say goodbye");

    // The package.json beside the piece: npm-bundle shape, nothing to install.
    const pkg = readJson<Record<string, unknown>>(
      join(dist, "node", "pieces", "hello", "package.json"),
    );
    expect(pkg).toEqual({
      name: "@fixture/piece-hello",
      version: "1.2.3",
      description: "Says hello.",
      type: "module",
      main: "index.mjs",
      license: "MIT",
      dependencies: {},
    });

    // The dist manifest lists what was built; the source is untouched.
    const manifest = readJson<Manifest>(join(dist, "powerhouse.manifest.json"));
    expect(manifest.pieces).toEqual([
      {
        id: "@fixture/piece-hello",
        name: "Hello",
        version: "1.2.3",
        description: "Says hello.",
        bundle: "dist/node/pieces/hello",
        descriptor: "dist/node/pieces/hello/descriptor.json",
      },
      { id: "@fixture/piece-ghost", name: "Ghost" },
      {
        id: "@fixture/piece-goodbye",
        name: "Goodbye",
        version: "1.2.3",
        description: "Says goodbye.",
        bundle: "dist/node/pieces/goodbye",
        descriptor: "dist/node/pieces/goodbye/descriptor.json",
      },
    ]);
    expect(manifest.name).toBe("@fixture/piece-only-package");
    expect(manifest.documentModels).toEqual([]);
    expect(readFileSync(sourceManifest).equals(manifestBefore)).toBe(true);

    // The boilerplate steps run here like anywhere else: a browser bundle,
    // a stylesheet at the path the step names, and the types.
    expect(existsSync(join(dist, "browser", "index.js"))).toBe(true);
    expect(
      existsSync(join(dist, "browser", "document-models", "index.js")),
    ).toBe(true);
    // The stylesheet is the package entry, in the external-packages layer.
    // What Tailwind itself emits is Tailwind's business; the stub echoes it.
    const style = readFileSync(join(dist, "style.css"), "utf8");
    expect(style).toContain("@layer external-packages{");
    expect(style).toContain('@reference "@powerhousedao/connect/theme.css";');
    expect(existsSync(join(dist, "types", "index.d.ts"))).toBe(true);
    expect(
      existsSync(join(dist, "types", "pieces", "hello", "index.d.ts")),
    ).toBe(true);

    // The two things worth a warning, and nothing else.
    expect(warnings).toEqual([
      "⚠ pieces: pieces/orphan was built but pieces/index.ts does not list it; a host will not find it",
      '⚠ manifest lists piece "@fixture/piece-ghost" but nothing built it',
    ]);
  }, 120_000);
});

describe("runBuild on a mixed package", () => {
  const fixture = join(fixtures, "mixed-package");
  const dist = join(fixture, "dist");

  it("builds browser and node modules beside the piece and adds the piece to the manifest", async () => {
    clean(fixture);
    process.chdir(fixture);

    await runBuild(args);

    expect(
      existsSync(join(dist, "browser", "document-models", "index.js")),
    ).toBe(true);
    expect(existsSync(join(dist, "browser", "index.js"))).toBe(true);
    expect(existsSync(join(dist, "node", "document-models", "index.mjs"))).toBe(
      true,
    );
    expect(existsSync(join(dist, "node", "pieces", "index.mjs"))).toBe(true);
    expect(
      existsSync(join(dist, "types", "document-models", "index.d.ts")),
    ).toBe(true);
    expect(existsSync(join(dist, "style.css"))).toBe(true);

    const pieceDir = join(dist, "node", "pieces", "wave");
    expect(readdirSync(pieceDir).sort()).toEqual([
      "descriptor.json",
      "index.mjs",
      "package.json",
    ]);
    expect(
      bareImports(readFileSync(join(pieceDir, "index.mjs"), "utf8")),
    ).toEqual([]);

    // No source entry to replace: the built piece is appended.
    const manifest = readJson<Manifest>(join(dist, "powerhouse.manifest.json"));
    expect(manifest.documentModels).toEqual([
      { id: "fixture/thing", name: "Thing" },
    ]);
    expect(manifest.pieces).toEqual([
      {
        id: "@fixture/mixed-package",
        name: "Wave",
        version: "2.0.0",
        description: "Waves.",
        bundle: "dist/node/pieces/wave",
        descriptor: "dist/node/pieces/wave/descriptor.json",
      },
    ]);
    // No cli/index.ts, so no Cli to announce.
    expect(manifest.cli).toBeUndefined();
    expect(warnings).toEqual([]);
  }, 120_000);
});

/** What a package's `./cli` export holds, as far as this test drives it. */
type BuiltCli = {
  name: string;
  run(
    argv: string[],
    options: {
      stdout: (message: string) => void;
      stderr: (message: string) => void;
      exit: (code: number) => void;
    },
  ): Promise<void>;
};

describe("runBuild on a package that exports a Cli", () => {
  const fixture = join(fixtures, "cli-package");
  const dist = join(fixture, "dist");
  const clint = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "packages",
    "clint",
  );

  beforeAll(() => {
    if (!existsSync(join(clint, "dist", "index.mjs"))) {
      throw new Error(
        "Build @powerhousedao/clint first: the fixture's Cli is defined with it.",
      );
    }
    // clint resolves from the package the way pnpm would link its peer.
    rmSync(join(fixture, "node_modules"), { recursive: true, force: true });
    mkdirSync(join(fixture, "node_modules", "@powerhousedao"), {
      recursive: true,
    });
    symlinkSync(
      clint,
      join(fixture, "node_modules", "@powerhousedao", "clint"),
      linkType,
    );
  });

  afterAll(() => {
    rmSync(join(fixture, "node_modules"), { recursive: true, force: true });
  });

  it("builds ./cli for node with clint left to the host, types it and marks the dist manifest", async () => {
    const sourceManifest = join(fixture, "powerhouse.manifest.json");
    const manifestBefore = readFileSync(sourceManifest);
    clean(fixture);
    process.chdir(fixture);

    await runBuild(args);

    // Where the export list points, and only in the node build.
    expect(packageJsonExports["./cli"]).toEqual({
      types: "./dist/types/cli/index.d.ts",
      node: "./dist/node/cli/index.mjs",
    });
    const built = join(fixture, packageJsonExports["./cli"].node);
    expect(existsSync(built)).toBe(true);
    expect(existsSync(join(fixture, packageJsonExports["./cli"].types))).toBe(
      true,
    );
    expect(existsSync(join(dist, "browser", "cli"))).toBe(false);

    // clint stays a bare import: the host's copy runs the Cli.
    const source = readFileSync(built, "utf8");
    expect(bareImports(source)).toContain("@powerhousedao/clint");
    expect(source).not.toContain("Unknown command:");

    // The dist manifest says the package ships a Cli; the source is untouched.
    const manifest = readJson<Manifest>(join(dist, "powerhouse.manifest.json"));
    expect(manifest.cli).toBe(true);
    expect(readFileSync(sourceManifest).equals(manifestBefore)).toBe(true);

    // The built export is a Cli whose commands run.
    const { cli } = (await import(pathToFileURL(built).href)) as {
      cli: BuiltCli;
    };
    expect(cli.name).toBe("fixture-cli");
    const printed: string[] = [];
    let exitCode: number | undefined;
    await cli.run(["node", "fixture-cli", "hello", "--name", "Ada"], {
      stdout: (message) => printed.push(message),
      stderr: (message) => printed.push(message),
      exit: (code) => {
        exitCode = code;
      },
    });
    expect(printed).toEqual(["Hello, Ada!"]);
    expect(exitCode).toBeUndefined();

    // tsc found the Cli's types through the linked clint, and the package
    // declares clint as a peer: no warning.
    expect(warnings).toEqual([]);
  }, 120_000);
});

// The Cli is its own pass: a host runs it from the installed package, so what
// package.json declares stays a bare import that install provides, while a
// devDependency, which no install of the package brings, is inlined like the
// project's own source.
describe("runBuild on a Cli that imports declared and dev-only packages", () => {
  let fixture: string;
  let dist: string;
  const clint = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "packages",
    "clint",
  );

  function write(file: string, content: string) {
    mkdirSync(join(fixture, file, ".."), { recursive: true });
    writeFileSync(join(fixture, file), content);
  }

  // An ESM package with a root and a ./sub export, each exporting `name`.
  function install(pkg: string, name: string, marker: string) {
    const dir = `node_modules/${pkg}`;
    write(
      `${dir}/package.json`,
      JSON.stringify({
        name: pkg,
        version: "1.0.0",
        type: "module",
        exports: {
          ".": { types: "./index.d.ts", default: "./index.js" },
          "./sub": { types: "./sub.d.ts", default: "./sub.js" },
        },
      }),
    );
    for (const [file, value] of [
      ["index", `${marker}_ROOT`],
      ["sub", `${marker}_SUB`],
    ]) {
      write(`${dir}/${file}.js`, `export const ${name} = "${value}";\n`);
      write(`${dir}/${file}.d.ts`, `export declare const ${name}: string;\n`);
    }
  }

  // Every built .mjs under dir, by path relative to it.
  function bundles(dir: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const entry of readdirSync(dir, { recursive: true })) {
      const file = String(entry);
      if (file.endsWith(".mjs")) {
        out.set(file, readFileSync(join(dir, file), "utf8"));
      }
    }
    return out;
  }

  beforeAll(() => {
    if (!existsSync(join(clint, "dist", "index.mjs"))) {
      throw new Error(
        "Build @powerhousedao/clint first: the fixture's Cli is defined with it.",
      );
    }
    fixture = mkdtempSync(join(fixtures, ".cli-deps-build-"));
    dist = join(fixture, "dist");
    cpSync(join(fixtures, "cli-package"), fixture, {
      recursive: true,
      filter: (source) =>
        !/[\\/](node_modules|dist)$|\.tsbuildinfo$/.test(source),
    });
    // A peer the Cli never imports: declared, but not one the Cli leaves out.
    write(
      "package.json",
      JSON.stringify({
        name: "@fixture/cli-package",
        version: "1.0.0",
        private: true,
        license: "MIT",
        type: "module",
        dependencies: { "declared-a": "1.0.0" },
        peerDependencies: {
          "@powerhousedao/clint": "*",
          "unused-peer": "^1.0.0",
        },
        devDependencies: { "dev-b": "1.0.0" },
      }),
    );
    install("declared-a", "declared", "DECLARED");
    install("dev-b", "dev", "DEV_ONLY");
    mkdirSync(join(fixture, "node_modules", "@powerhousedao"), {
      recursive: true,
    });
    symlinkSync(
      clint,
      join(fixture, "node_modules", "@powerhousedao", "clint"),
      linkType,
    );
    write("cli/own.ts", 'export const own = "PROJECT_SOURCE_MARKER";\n');
    write(
      "cli/index.ts",
      [
        'import { defineCli, defineCommand } from "@powerhousedao/clint";',
        'import { declared } from "declared-a";',
        'import { declared as declaredSub } from "declared-a/sub";',
        'import { dev } from "dev-b";',
        'import { z } from "zod";',
        'import { own } from "./own.js";',
        "",
        "const markers = defineCommand({",
        '  id: "markers",',
        '  description: "Print what each import gave",',
        "  inputSchema: z.object({}),",
        "  execute: () =>",
        '    Promise.resolve([declared, declaredSub, dev, own].join(" ")),',
        "});",
        "",
        "export const cli = defineCli({",
        '  name: "fixture-deps-cli",',
        '  version: "1.0.0",',
        '  description: "A Cli with every kind of import",',
        "  commands: [markers],",
        "});",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    if (fixture) rmSync(fixture, { recursive: true, force: true });
  });

  it("leaves the declared package to the install and inlines the rest", async () => {
    process.chdir(fixture);

    await runBuild(args);

    const cli = bundles(join(dist, "node", "cli"));
    expect([...cli.keys()]).toContain("index.mjs");
    const code = [...cli.values()].join("\n");
    const imported = bareImports(code);
    // The root and the subpath stay bare imports; so does clint, the host's.
    expect(imported).toEqual(
      expect.arrayContaining([
        "declared-a",
        "declared-a/sub",
        "@powerhousedao/clint",
      ]),
    );
    expect(code).not.toContain("DECLARED_ROOT");
    expect(code).not.toContain("DECLARED_SUB");
    // The devDependency and the project's own module are inlined.
    expect(imported).not.toContain("dev-b");
    expect(code).toContain("DEV_ONLY_ROOT");
    expect(code).toContain("PROJECT_SOURCE_MARKER");

    // The node build no longer takes the Cli: nothing outside node/cli has it.
    for (const [file, built] of bundles(join(dist, "node"))) {
      if (file.startsWith(`cli${sep}`)) continue;
      expect(built, file).not.toContain("PROJECT_SOURCE_MARKER");
    }

    // One line counts what the Cli leaves to the install, declared-a and
    // clint: the unused peer is declared, but the Cli imports nothing of it.
    const logged = vi
      .mocked(console.log)
      .mock.calls.map((parts) => parts.map(String).join(" "));
    expect(logged).toContain(
      "cli: 2 declared packages stay external, installed with the package",
    );
    expect(readJson<Manifest>(join(dist, "powerhouse.manifest.json")).cli).toBe(
      true,
    );

    // The built Cli runs, its bare imports resolved from node_modules.
    const { cli: built } = (await import(
      pathToFileURL(join(dist, "node", "cli", "index.mjs")).href
    )) as { cli: BuiltCli };
    const printed: string[] = [];
    await built.run(["node", "fixture-deps-cli", "markers"], {
      stdout: (message) => printed.push(message),
      stderr: (message) => printed.push(message),
      exit: () => {},
    });
    expect(printed).toEqual([
      "DECLARED_ROOT DECLARED_SUB DEV_ONLY_ROOT PROJECT_SOURCE_MARKER",
    ]);
    expect(warnings).toEqual([]);
  }, 120_000);
});

// clint stays external to every Cli build, so a package that does not declare
// it publishes a Cli importing a package nobody promised to install.
describe("runBuild on a Cli whose package does not declare clint", () => {
  let fixture: string;
  const clint = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "packages",
    "clint",
  );
  const missingPeer =
    "a package with a Cli declares `@powerhousedao/clint` as a peer: run `ph migrate`, or add it";

  beforeAll(() => {
    if (!existsSync(join(clint, "dist", "index.mjs"))) {
      throw new Error(
        "Build @powerhousedao/clint first: the fixture's Cli is defined with it.",
      );
    }
    fixture = mkdtempSync(join(fixtures, ".cli-no-clint-build-"));
    cpSync(join(fixtures, "cli-package"), fixture, {
      recursive: true,
      filter: (source) =>
        !/[\\/](node_modules|dist)$|\.tsbuildinfo$/.test(source),
    });
    // clint only as the dev pin every project gets, which no install of the
    // package brings.
    writeFileSync(
      join(fixture, "package.json"),
      JSON.stringify({
        name: "@fixture/cli-package",
        version: "1.0.0",
        private: true,
        license: "MIT",
        type: "module",
        devDependencies: { "@powerhousedao/clint": "*" },
      }),
    );
    mkdirSync(join(fixture, "node_modules", "@powerhousedao"), {
      recursive: true,
    });
    symlinkSync(
      clint,
      join(fixture, "node_modules", "@powerhousedao", "clint"),
      linkType,
    );
  });

  afterAll(() => {
    if (fixture) rmSync(fixture, { recursive: true, force: true });
  });

  it("warns, and still builds the Cli", async () => {
    process.chdir(fixture);

    await runBuild(args);

    expect(warnings).toEqual([`⚠ ${missingPeer}`]);
    expect(existsSync(join(fixture, "dist", "node", "cli", "index.mjs"))).toBe(
      true,
    );
  }, 120_000);

  it("refuses under --release, leaving the previous output", async () => {
    process.chdir(fixture);
    const before = treeDigest(fixture, ["dist"]);
    // Without the release steps that record the package's files and check
    // its definitions in a worker: only the Cli pass's answer is under test.
    const steps = standardBuildSteps.filter(
      ({ id }) => id !== "release-start" && id !== "definitions",
    );

    const built = buildPackage({ ...args, release: true }, { steps });

    await expect(built).rejects.toThrow(new BuildRefusal(`✘ ${missingPeer}`));
    expect(warnings).toEqual([]);
    expect(treeDigest(fixture, ["dist"])).toEqual(before);
  }, 120_000);
});

// The common case, and the one this work must leave alone: no pieces/ at all,
// so nothing the piece pass does may show up in the output or the manifest.
describe("runBuild on a package with no pieces", () => {
  const source = join(fixtures, "classic-package");
  const fixture = mkdtempSync(join(fixtures, ".classic-build-"));
  const dist = join(fixture, "dist");
  const sourceManifest = join(fixture, "powerhouse.manifest.json");

  beforeAll(() => {
    cpSync(source, fixture, { recursive: true });
  });

  afterAll(() => {
    rmSync(fixture, { recursive: true, force: true });
  });

  it("builds browser, node, types and the stylesheet, and copies the manifest", async () => {
    clean(fixture);
    const templateBefore = treeDigest(source, ["."]);
    process.chdir(fixture);

    await runBuild(args);

    expect(treeDigest(source, ["."])).toEqual(templateBefore);
    expect(existsSync(join(dist, "browser", "index.js"))).toBe(true);
    expect(
      existsSync(join(dist, "browser", "document-models", "index.js")),
    ).toBe(true);
    expect(existsSync(join(dist, "browser", "editors", "index.js"))).toBe(true);
    expect(existsSync(join(dist, "node", "index.mjs"))).toBe(true);
    expect(existsSync(join(dist, "types", "index.d.ts"))).toBe(true);
    expect(existsSync(join(dist, "style.css"))).toBe(true);

    // No piece or Cli directory, and the manifest copy is the source byte for byte.
    expect(existsSync(join(dist, "node", "pieces"))).toBe(false);
    expect(existsSync(join(dist, "node", "cli"))).toBe(false);
    expect(existsSync(join(dist, "node", "scalars"))).toBe(false);
    expect(existsSync(join(dist, "browser", "scalars"))).toBe(false);
    expect(
      readFileSync(join(dist, "powerhouse.manifest.json")).equals(
        readFileSync(sourceManifest),
      ),
    ).toBe(true);
    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json")),
    ).not.toHaveProperty("pieces");
    expect(warnings).toEqual([]);
  }, 120_000);

  it("emits the types again after dist is deleted", async () => {
    clean(fixture);
    process.chdir(fixture);
    await runBuild(args);
    // Like the ph init tsconfig, the fixture is incremental; its build info stays.
    rmSync(dist, { recursive: true, force: true });

    await runBuild(args);

    expect(existsSync(join(dist, "types", "index.d.ts"))).toBe(true);
  }, 240_000);
});

// `ph build` reads project routes only from hosts/connect/routes/.
describe("runBuild on a package with a top-level routes folder", () => {
  const fixture = join(fixtures, "legacy-routes-package");

  afterAll(() => {
    rmSync(fixture, { recursive: true, force: true });
  });

  it("does not mount it as Connect routes", async () => {
    rmSync(fixture, { recursive: true, force: true });
    cpSync(join(fixtures, "classic-package"), fixture, { recursive: true });
    clean(fixture);
    mkdirSync(join(fixture, "routes"));
    writeFileSync(join(fixture, "routes", "hello.tsx"), "export {};\n");
    process.chdir(fixture);

    await runBuild(args);

    expect(existsSync(join(fixture, ".ph", "connect-routes.gen.ts"))).toBe(
      false,
    );
  }, 120_000);
});

// Routes in hosts/connect/routes are offered to other Connects, but its own
// layout and overrides of Connect's routes, which only its own host uses.
describe("runBuild on a package that offers routes", () => {
  const fixture = join(fixtures, "routes-package");
  const routes = join(fixture, "hosts", "connect", "routes");
  const route = (file: string, id: string, source = "") => {
    mkdirSync(join(routes, file, ".."), { recursive: true });
    writeFileSync(
      join(routes, file),
      `import { createFileRoute } from "@tanstack/react-router";\n${source}export const Route = createFileRoute("${id}")({});\n`,
    );
  };
  const setUp = () => {
    rmSync(fixture, { recursive: true, force: true });
    cpSync(join(fixtures, "classic-package"), fixture, { recursive: true });
    clean(fixture);
    route("_app.tsx", "/_app");
    route("_app/index.tsx", "/_app/");
    route("_app/reports.tsx", "/_app/reports");
    // As a generated project's root module exports it, for Connect to read.
    writeFileSync(
      join(fixture, "index.ts"),
      `${readFileSync(join(fixture, "index.ts"), "utf8")}import manifestJson from "./powerhouse.manifest.json" with { type: "json" };\nexport const manifest = manifestJson;\n`,
    );
    process.chdir(fixture);
  };

  afterAll(() => {
    rmSync(fixture, { recursive: true, force: true });
  });

  it("builds them as ./connect-routes and flags the manifest, not the source", async () => {
    setUp();
    const source = readFileSync(join(fixture, "powerhouse.manifest.json"));

    await runBuild({ ...args, ignoreTypeErrors: true });

    const built = readFileSync(
      join(fixture, "dist", "browser", "connect-routes.js"),
      "utf8",
    );
    expect(built).toContain('id: "/_app/reports"');
    expect(built).not.toContain('id: "/_app/"');
    expect(
      readJson<Manifest>(join(fixture, "dist", "powerhouse.manifest.json"))
        .connectRoutes,
    ).toBe(true);
    expect(
      readFileSync(join(fixture, "dist", "browser", "index.js"), "utf8"),
    ).toMatch(/connectRoutes:\s*true/);
    expect(
      readFileSync(join(fixture, "powerhouse.manifest.json")).equals(source),
    ).toBe(true);
  }, 120_000);

  it("builds a module the routes and the package both import once", async () => {
    setUp();
    const marker = "ph-shared-state-marker";
    writeFileSync(
      join(fixture, "shared-state.ts"),
      `export const state = new Map<string, unknown>([["${marker}", 0]]);\n`,
    );
    writeFileSync(
      join(fixture, "index.ts"),
      `${readFileSync(join(fixture, "index.ts"), "utf8")}export { state } from "./shared-state.js";\n`,
    );
    route(
      "_app/shared.tsx",
      "/_app/shared",
      'import { state } from "../../../../shared-state.js";\nstate.set("route", 1);\n',
    );

    await runBuild({ ...args, ignoreTypeErrors: true });

    const browser = join(fixture, "dist", "browser");
    const withMarker = readdirSync(browser, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith(".js"))
      .filter((file) =>
        readFileSync(join(browser, file), "utf8").includes(marker),
      );
    expect(withMarker).toHaveLength(1);
    expect(withMarker[0]).not.toMatch(/^(index|connect-routes)\.js$/);
  }, 120_000);

  it("fails on an offered route that imports Connect", async () => {
    setUp();
    route(
      "_app/bad.tsx",
      "/_app/bad",
      'import "@powerhousedao/connect/layout";\n',
    );

    await expect(runBuild({ ...args, ignoreTypeErrors: true })).rejects.toThrow(
      /bad\.tsx imports "@powerhousedao\/connect\/layout"/,
    );
  }, 120_000);
});

// Nothing under pieces/<dir>, so nothing is bundled; the built list is still
// there, and what it declares is still the build's to check.
describe("runBuild on a package that only lists a piece", () => {
  const fixture = join(fixtures, "listed-only-package");

  it("fails, naming the piece the list declares and nothing built", async () => {
    clean(fixture);
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      'pieces: "@fixture/piece-gone" declares dist/node/pieces/gone/index.mjs, which is missing',
    );
  }, 120_000);
});

// `ph generate piece` and `ph build`, joined: the templates have to survive
// the piece bundler and the type checker, not just read well.
describe("runBuild on a generated piece", () => {
  const generated = join(fixtures, "generated-piece-package");
  const dist = join(generated, "dist");
  const framework = join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "packages",
    "pieces-framework",
  );

  beforeAll(async () => {
    if (!existsSync(join(framework, "dist"))) {
      throw new Error(
        "Build @powerhousedao/pieces-framework first: a generated piece bundles it.",
      );
    }
    rmSync(generated, { recursive: true, force: true });
    // A package that ships a document model, like the one a piece is usually
    // added to; its pieces are the generator's to write.
    cpSync(join(fixtures, "mixed-package"), generated, { recursive: true });
    rmSync(join(generated, "pieces"), { recursive: true, force: true });
    clean(generated);
    // The framework resolves from the project the way pnpm would link it.
    mkdirSync(join(generated, "node_modules", "@powerhousedao"), {
      recursive: true,
    });
    symlinkSync(
      framework,
      join(generated, "node_modules", "@powerhousedao", "pieces-framework"),
      linkType,
    );

    // One piece per auth kind, each with the parts `ph generate` adds to it.
    const project = buildTsMorphProject(generated);
    await generatePiece(
      { pieceName: "acme-crm", description: "Connect to Acme CRM." },
      project,
    );
    await generatePieceAction(
      { pieceDir: "acme-crm", actionName: "get-record" },
      project,
    );
    await generatePieceTrigger(
      { pieceDir: "acme-crm", triggerName: "new-record" },
      project,
    );
    await generatePieceTrigger(
      {
        pieceDir: "acme-crm",
        triggerName: "record-updated",
        strategy: "webhook",
      },
      project,
    );
    await generatePiece({ pieceName: "status-page", auth: "secret" }, project);
    await generatePieceAction(
      { pieceDir: "status-page", actionName: "create-incident" },
      project,
    );
    await generatePieceTrigger(
      {
        pieceDir: "status-page",
        triggerName: "incident-opened",
        strategy: "webhook",
      },
      project,
    );
    await generatePiece({ pieceName: "open-data", auth: "none" }, project);
    await generatePieceAction(
      { pieceDir: "open-data", actionName: "list-datasets" },
      project,
    );
    await generatePieceAction(
      {
        pieceDir: "open-data",
        actionName: "archive-dataset",
        requireReactor: "write",
      },
      project,
    );
    await generatePieceTrigger(
      { pieceDir: "open-data", triggerName: "new-dataset" },
      project,
    );
    await generatePieceTrigger(
      {
        pieceDir: "open-data",
        triggerName: "dataset-published",
        strategy: "webhook",
      },
      project,
    );
    await project.save();
    process.chdir(originalCwd);
  }, 120_000);

  afterAll(() => {
    rmSync(generated, { recursive: true, force: true });
  });

  const pieces = [
    {
      slug: "acme-crm",
      displayName: "Acme Crm",
      description: "Connect to Acme CRM.",
      actions: ["get-record"],
      triggers: ["new-record", "record-updated"],
    },
    {
      slug: "status-page",
      displayName: "Status Page",
      description: "Connect to Status Page.",
      actions: ["create-incident"],
      triggers: ["incident-opened"],
    },
    {
      slug: "open-data",
      displayName: "Open Data",
      description: "Connect to Open Data.",
      actions: ["archive-dataset", "list-datasets"],
      triggers: ["dataset-published", "new-dataset"],
    },
  ];

  it("bundles each self-contained, describes it and lists it in the dist manifest", async () => {
    process.chdir(generated);

    await runBuild(args);

    type Descriptor = {
      name: string;
      version: string;
      displayName: string;
      description: string;
      actions: Record<string, { displayName: string; requireReactor?: string }>;
      triggers: Record<string, { displayName: string }>;
    };
    for (const piece of pieces) {
      const id = `@fixture/piece-${piece.slug}`;
      const pieceDir = join(dist, "node", "pieces", piece.slug);
      expect(readdirSync(pieceDir).sort()).toEqual([
        "descriptor.json",
        "index.mjs",
        "package.json",
      ]);
      // The framework and everything under it was inlined, as a piece running
      // in a worker with no node_modules beside it needs.
      expect(
        bareImports(readFileSync(join(pieceDir, "index.mjs"), "utf8")),
      ).toEqual([]);

      const descriptor = readJson<Descriptor>(
        join(pieceDir, "descriptor.json"),
      );
      expect(descriptor.name).toBe(id);
      expect(descriptor.version).toBe("2.0.0");
      expect(descriptor.displayName).toBe(piece.displayName);
      expect(Object.keys(descriptor.actions).sort()).toEqual(piece.actions);
      expect(Object.keys(descriptor.triggers).sort()).toEqual(piece.triggers);
      // The declaration survives the bundler and the describe step.
      for (const [name, action] of Object.entries(descriptor.actions)) {
        expect(action.requireReactor).toBe(
          name === "archive-dataset" ? "write" : undefined,
        );
      }

      expect(
        readJson<Record<string, unknown>>(join(pieceDir, "package.json")),
      ).toEqual({
        name: id,
        version: "2.0.0",
        description: piece.description,
        type: "module",
        main: "index.mjs",
        license: "MIT",
        dependencies: {},
      });
      expect(
        existsSync(join(dist, "types", "pieces", piece.slug, "index.d.ts")),
      ).toBe(true);
    }

    // The source manifest carries the id and the display name codegen wrote;
    // the rest of each entry is what the build learned by loading the piece.
    const manifest = readJson<Manifest>(join(dist, "powerhouse.manifest.json"));
    expect(manifest.pieces).toEqual(
      pieces.map((piece) => ({
        id: `@fixture/piece-${piece.slug}`,
        name: piece.displayName,
        version: "2.0.0",
        description: piece.description,
        bundle: `dist/node/pieces/${piece.slug}`,
        descriptor: `dist/node/pieces/${piece.slug}/descriptor.json`,
      })),
    );

    // No warning means tsc had nothing to say about the generated sources,
    // and every listed piece was built.
    expect(warnings).toEqual([]);
  }, 180_000);
});

// Subgraphs and switchboard processors only run on a host: the browser build
// leaves them out, and the processor factory's switchboard branch is empty.
describe("runBuild on a package with subgraphs and switchboard processors", () => {
  const fixture = join(fixtures, "node-only-package");
  const dist = join(fixture, "dist");

  function write(file: string, content: string) {
    mkdirSync(join(fixture, file, ".."), { recursive: true });
    writeFileSync(join(fixture, file), content);
  }

  // Every built .js/.mjs under dir, joined.
  function code(dir: string): string {
    return readdirSync(dir, { recursive: true })
      .map(String)
      .filter((file) => /\.m?js$/.test(file))
      .map((file) => readFileSync(join(dir, file), "utf8"))
      .join("\n");
  }

  beforeAll(() => {
    rmSync(fixture, { recursive: true, force: true });
    cpSync(join(fixtures, "classic-package"), fixture, { recursive: true });
    clean(fixture);
    const tsconfig = readJson<{ include: string[] }>(
      join(fixture, "tsconfig.json"),
    );
    tsconfig.include.push("subgraphs/**/*", "processors/**/*");
    write("tsconfig.json", JSON.stringify(tsconfig));
    write("subgraphs/index.ts", 'export * as Demo from "./demo/index.js";\n');
    write("scalars/index.ts", 'export const Iban = { name: "Iban" };\n');
    write(
      "subgraphs/demo/index.ts",
      'export const resolve = () => "SUBGRAPH_MARKER";\n',
    );
    write(
      "processors/index.ts",
      'export { processorFactory } from "./factory.js";\n',
    );
    // The generated factory's shape.
    write(
      "processors/factory.ts",
      [
        "export const processorFactory = async (processorApp: string) => {",
        "  const { processorFactoryBuilders } =",
        '    processorApp === "connect"',
        '      ? await import("./connect.js")',
        '      : await import("./switchboard.js");',
        "  return processorFactoryBuilders;",
        "};",
        "",
      ].join("\n"),
    );
    write(
      "processors/connect.ts",
      'export const processorFactoryBuilders: string[] = ["CONNECT_PROCESSOR_MARKER"];\n',
    );
    write(
      "processors/switchboard.ts",
      'import { marker } from "./read-model/index.js";\n\nexport const processorFactoryBuilders: string[] = [marker];\n',
    );
    write(
      "processors/read-model/index.ts",
      'export const marker = "SWITCHBOARD_PROCESSOR_MARKER";\n',
    );
    write(
      "index.ts",
      [
        'export { documentModels } from "./document-models/index.js";',
        'export { editors } from "./editors/index.js";',
        'export { processorFactory } from "./processors/index.js";',
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(fixture, { recursive: true, force: true });
  });

  it("builds them for node only, and Connect's processors and scalars for both", async () => {
    process.chdir(fixture);

    await runBuild(args);

    const browser = code(join(dist, "browser"));
    expect(existsSync(join(dist, "browser", "subgraphs"))).toBe(false);
    expect(browser).not.toContain("SUBGRAPH_MARKER");
    expect(browser).not.toContain("SWITCHBOARD_PROCESSOR_MARKER");
    expect(browser).toContain("CONNECT_PROCESSOR_MARKER");
    expect(existsSync(join(dist, "browser", "scalars", "index.js"))).toBe(true);

    const node = code(join(dist, "node"));
    expect(existsSync(join(dist, "node", "subgraphs", "index.mjs"))).toBe(true);
    expect(existsSync(join(dist, "node", "scalars", "index.mjs"))).toBe(true);
    expect(
      existsSync(join(dist, "node", "processors", "read-model", "index.mjs")),
    ).toBe(true);
    for (const marker of [
      "SUBGRAPH_MARKER",
      "SWITCHBOARD_PROCESSOR_MARKER",
      "CONNECT_PROCESSOR_MARKER",
    ]) {
      expect(node).toContain(marker);
    }

    // The browser factory still answers a switchboard host, with nothing.
    const { processorFactory } = (await import(
      pathToFileURL(join(dist, "browser", "processors", "index.js")).href
    )) as { processorFactory: (app: string) => Promise<string[]> };
    expect(await processorFactory("switchboard")).toEqual([]);
    expect(await processorFactory("connect")).toEqual([
      "CONNECT_PROCESSOR_MARKER",
    ]);
  }, 120_000);
});

// A piece importing a package that loads a binary: that package stays a bare
// import the host installs, and a pure-JS one beside it is still inlined.
describe("runBuild on a piece with a native dependency", () => {
  const fixture = join(fixtures, "native-piece-package");
  const dist = join(fixture, "dist");

  function install(name: string, version: string, js: string, dts: string) {
    const dir = join(fixture, "node_modules", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name, version, main: "index.js", types: "index.d.ts" }),
    );
    writeFileSync(join(dir, "index.js"), js);
    writeFileSync(join(dir, "index.d.ts"), dts);
  }

  beforeAll(() => {
    rmSync(fixture, { recursive: true, force: true });
    cpSync(join(fixtures, "piece-only-package"), fixture, { recursive: true });
    for (const dir of ["goodbye", "orphan"]) {
      rmSync(join(fixture, "pieces", dir), { recursive: true, force: true });
    }
    clean(fixture);
    writeFileSync(
      join(fixture, "powerhouse.manifest.json"),
      JSON.stringify({
        name: "@fixture/piece-only-package",
        documentModels: [],
        editors: [],
        processors: [],
        subgraphs: [],
      }),
    );
    writeFileSync(
      join(fixture, "pieces", "index.ts"),
      [
        "export const pieces = [",
        '  { name: "@fixture/piece-hello", entry: "dist/node/pieces/hello/index.mjs" },',
        '  { name: "@fixture/piece-native", entry: "dist/node/pieces/native/index.mjs" },',
        "];",
        "export default pieces;",
        "",
      ].join("\n"),
    );

    // Loads its binary only when called, so describing the piece still works.
    install(
      "native-a",
      "3.1.4",
      'exports.load = () => require("./build/Release/native_a.node");\n',
      "export declare function load(): unknown;\n",
    );
    const release = join(
      fixture,
      "node_modules",
      "native-a",
      "build",
      "Release",
    );
    mkdirSync(release, { recursive: true });
    writeFileSync(join(release, "native_a.node"), "not really a binary");
    install(
      "pure-b",
      "0.0.1",
      'exports.marker = "pure-b-was-inlined";\n',
      "export declare const marker: string;\n",
    );

    mkdirSync(join(fixture, "pieces", "native"), { recursive: true });
    writeFileSync(
      join(fixture, "pieces", "native", "index.ts"),
      [
        'import { load } from "native-a";',
        'import { marker } from "pure-b";',
        "",
        "export const native = {",
        '  displayName: "Native",',
        '  logoUrl: "data:,",',
        '  description: "Loads a binary.",',
        '  authors: ["fixture"],',
        '  categories: ["CORE"],',
        "  auth: undefined,",
        '  minimumSupportedRelease: "0.30.0",',
        "  actions() {",
        "    return {",
        "      probe: {",
        '        name: "probe",',
        '        displayName: "Probe",',
        '        description: "",',
        "        requireAuth: false,",
        "        props: {},",
        "        run: () => Promise.resolve([marker, load()]),",
        "      },",
        "    };",
        "  },",
        "  triggers() {",
        "    return {};",
        "  },",
        "};",
        "",
      ].join("\n"),
    );
  });

  afterAll(() => {
    rmSync(fixture, { recursive: true, force: true });
  });

  it("keeps the native package external and declares it at its installed version", async () => {
    process.chdir(fixture);

    await runBuild(args);

    const pieceDir = join(dist, "node", "pieces", "native");
    const bundle = readFileSync(join(pieceDir, "index.mjs"), "utf8");
    // Minified: `from"native-a"`, with no space for bareImports to match.
    const imported = [...bundle.matchAll(/from\s*["']([^"']+)["']/g)].map(
      (match) => match[1],
    );
    expect(imported.filter((spec) => !isBuiltin(spec))).toEqual(["native-a"]);
    expect(bundle).toContain("pure-b-was-inlined");
    expect(bundle).not.toContain("native_a.node");

    expect(
      readJson<Record<string, unknown>>(join(pieceDir, "package.json")),
    ).toEqual({
      name: "@fixture/piece-native",
      version: "1.2.3",
      description: "Loads a binary.",
      type: "module",
      main: "index.mjs",
      license: "MIT",
      dependencies: { "native-a": "3.1.4" },
    });
    // Another piece in the same package declares nothing of it.
    expect(
      readJson<{ dependencies: unknown }>(
        join(dist, "node", "pieces", "hello", "package.json"),
      ).dependencies,
    ).toEqual({});
    expect(warnings).toEqual([]);
  }, 120_000);
});

// Subgraphs and processors importing a package that loads a binary: it stays a
// bare import, the dist manifest lists it, and the browser build refuses it.
describe("runBuild on a package whose node code has a native dependency", () => {
  const fixture = join(fixtures, "native-node-package");
  const dist = join(fixture, "dist");
  const NATIVE_A = { "native-a": "file:./vendor/native-a" };
  const WASM_A = { "wasm-a": "file:./vendor/wasm-a" };
  // A folder beside the project, as a monorepo shares one.
  const outside = join(fixtures, "native-node-shared");

  function write(file: string, content: string) {
    mkdirSync(join(fixture, file, ".."), { recursive: true });
    writeFileSync(join(fixture, file), content);
  }

  // A fresh copy of the classic package, with native-a installed from a
  // file: dependency, as the package manager would install a real one.
  function setUp(packageJson: Record<string, unknown>) {
    rmSync(fixture, { recursive: true, force: true });
    cpSync(join(fixtures, "classic-package"), fixture, { recursive: true });
    clean(fixture);
    write(
      "package.json",
      JSON.stringify({
        name: "@fixture/classic-package",
        version: "4.1.0",
        private: true,
        license: "MIT",
        type: "module",
        ...packageJson,
      }),
    );
    const tsconfig = readJson<{ include: string[] }>(
      join(fixture, "tsconfig.json"),
    );
    tsconfig.include.push("subgraphs/**/*", "processors/**/*");
    write("tsconfig.json", JSON.stringify(tsconfig));

    write(
      "vendor/native-a/package.json",
      JSON.stringify({
        name: "native-a",
        version: "3.1.4",
        main: "index.js",
        types: "index.d.ts",
      }),
    );
    write(
      "vendor/native-a/index.js",
      'exports.load = () => require("./build/Release/native_a.node");\n',
    );
    write(
      "vendor/native-a/index.d.ts",
      "export declare function load(): unknown;\n",
    );
    write("vendor/native-a/build/Release/native_a.node", "not really a binary");
    // Its caller passes the module in, so only the file's presence tells.
    write(
      "vendor/wasm-a/package.json",
      JSON.stringify({
        name: "wasm-a",
        version: "0.2.0",
        main: "index.js",
        types: "index.d.ts",
      }),
    );
    write(
      "vendor/wasm-a/index.js",
      "exports.init = (bytes) => WebAssembly.compile(bytes);\n",
    );
    write(
      "vendor/wasm-a/index.d.ts",
      "export declare function init(bytes: Uint8Array): unknown;\n",
    );
    write("vendor/wasm-a/wasm_a_bg.wasm", "not really a module");
    // Copied, as a package manager installs a file: dependency.
    const deps = {
      ...(packageJson.dependencies as Record<string, string> | undefined),
      ...(packageJson.devDependencies as Record<string, string> | undefined),
    };
    for (const [name, spec] of Object.entries(deps)) {
      if (!spec.startsWith("file:")) continue;
      cpSync(
        join(fixture, spec.slice(5)),
        join(fixture, "node_modules", name),
        {
          recursive: true,
        },
      );
    }

    write(
      "subgraphs/index.ts",
      'export * as Native from "./native/index.js";\n',
    );
    write(
      "subgraphs/native/index.ts",
      'import { load } from "native-a";\n\nexport const resolve = () => load();\n',
    );
    // The generated shape: Connect loads the root index, which reaches the
    // switchboard processors only through a dynamic import.
    write(
      "processors/index.ts",
      'export { processorFactory } from "./factory.js";\n',
    );
    write(
      "processors/factory.ts",
      [
        "export const processorFactory = async (app: string) =>",
        '  app === "connect" ? [] : (await import("./switchboard.js")).processors;',
        "",
      ].join("\n"),
    );
    write(
      "processors/switchboard.ts",
      'import { load } from "native-a";\n\nexport const processors = [load];\n',
    );
    write(
      "index.ts",
      [
        'export { documentModels } from "./document-models/index.js";',
        'export { editors } from "./editors/index.js";',
        'export { processorFactory } from "./processors/index.js";',
        "",
      ].join("\n"),
    );
  }

  // Every built .mjs/.js under dir, by path relative to it.
  function bundles(dir: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const entry of readdirSync(dir, { recursive: true })) {
      const file = String(entry);
      if (/\.m?js$/.test(file)) {
        out.set(file, readFileSync(join(dir, file), "utf8"));
      }
    }
    return out;
  }

  afterAll(() => {
    rmSync(fixture, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("keeps it external and lists it in the dist manifest at its installed version", async () => {
    setUp({ dependencies: NATIVE_A });
    process.chdir(fixture);

    await runBuild(args);

    // The subgraph and the switchboard processors import it on node; the
    // browser build has neither.
    for (const [platform, files] of [
      ["node", 2],
      ["browser", 0],
    ] as const) {
      const built = bundles(join(dist, platform));
      const importing = [...built]
        .filter(([, code]) => /from\s*["']native-a["']/.test(code))
        .map(([file]) => file);
      expect(importing.length, platform).toBeGreaterThanOrEqual(files);
      if (files === 0) expect(importing, platform).toEqual([]);
      for (const code of built.values()) {
        expect(code).not.toContain("native_a.node");
      }
    }
    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4" });
    // The source manifest is left as it was.
    expect(
      readJson<Manifest>(join(fixture, "powerhouse.manifest.json")),
    ).not.toHaveProperty("externalDependencies");
    expect(warnings).toEqual([]);
  }, 120_000);

  it("keeps a WebAssembly package external for switchboard processors and bundles it for editors", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "processors/switchboard.ts",
      'import { load } from "native-a";\nimport { init } from "wasm-a";\n\nexport const processors = [load, init];\n',
    );
    write(
      "editors/index.ts",
      'import { init } from "wasm-a";\n\nexport const editors: unknown[] = [init];\n',
    );
    process.chdir(fixture);

    await runBuild(args);

    const importsWasmA = (code: string) => /from\s*["']wasm-a["']/.test(code);
    const inlinesWasmA = (code: string) => code.includes("WebAssembly.compile");
    const node = bundles(join(dist, "node"));
    const nodeProcessors = [...node]
      .filter(([file]) => !file.startsWith("editors"))
      .map(([, code]) => code);
    expect(nodeProcessors.some(importsWasmA)).toBe(true);
    expect(nodeProcessors.some(inlinesWasmA)).toBe(false);
    // Only the editors reach it in the browser build, and they bundle it.
    const browser = [...bundles(join(dist, "browser")).values()];
    expect(browser.some(importsWasmA)).toBe(false);
    expect(browser.some(inlinesWasmA)).toBe(true);
    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4", "wasm-a": "0.2.0" });
  }, 120_000);

  it("leaves out a WebAssembly package only an editor imports", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "editors/index.ts",
      'import { init } from "wasm-a";\n\nexport const editors: unknown[] = [init];\n',
    );
    process.chdir(fixture);

    await runBuild(args);

    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4" });
  }, 120_000);

  it("fails when a document model imports a WebAssembly package", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "document-models/index.ts",
      'import { init } from "wasm-a";\n\nexport const documentModels = [{ id: "fixture/widget", name: "Widget", init }];\n',
    );
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /document-models\/index\.ts imports wasm-a, which needs the WebAssembly module \S*wasm_a_bg\.wasm\. Document models and scalars run in Connect and on every host/,
    );
  }, 120_000);

  it("fails when a scalar imports a WebAssembly package", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "scalars/index.ts",
      'import { init } from "wasm-a";\n\nexport const Iban = { name: "Iban", init };\n',
    );
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /scalars\/index\.ts imports wasm-a, which needs the WebAssembly module \S*wasm_a_bg\.wasm\. Document models and scalars run in Connect and on every host/,
    );
  }, 120_000);

  it("fails when the native package is only a devDependency", async () => {
    setUp({ devDependencies: NATIVE_A });
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /must be listed in package\.json "dependencies"[\s\S]*native-a \(imported by (subgraphs\/native\/index|processors\/switchboard)\.ts\)/,
    );
  }, 120_000);

  it("fails the browser build when an editor imports it", async () => {
    setUp({ dependencies: NATIVE_A });
    write(
      "editors/index.ts",
      'import { load } from "native-a";\n\nexport const editors: unknown[] = [load];\n',
    );
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /editors\/index\.ts imports native-a, which needs the native addon node_modules\/\S*native_a\.node\. Native code cannot run in the browser/,
    );
    expect(existsSync(join(dist, "node"))).toBe(false);
  }, 120_000);

  // The bundler and the tracer report a symlinked folder by its real path.
  function moveBehindLink(dir: string, realDir: string) {
    renameSync(join(fixture, dir), join(fixture, realDir));
    symlinkSync(join(fixture, realDir), join(fixture, dir), linkType);
  }

  // Its imports still resolve from the project's node_modules.
  function moveOutBehindLink(dir: string) {
    rmSync(outside, { recursive: true, force: true });
    renameSync(join(fixture, dir), outside);
    symlinkSync(outside, join(fixture, dir), linkType);
    symlinkSync(
      join(fixture, "node_modules"),
      join(outside, "node_modules"),
      linkType,
    );
  }

  it("fails when a document model in a symlinked document-models folder imports a WebAssembly package", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "document-models/index.ts",
      'import { init } from "wasm-a";\n\nexport const documentModels = [{ id: "fixture/widget", name: "Widget", init }];\n',
    );
    moveBehindLink("document-models", "models-src");
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /models-src\/index\.ts imports wasm-a, which needs the WebAssembly module \S*wasm_a_bg\.wasm\. Document models and scalars run in Connect and on every host/,
    );
  }, 120_000);

  it("fails when a document model in a symlinked folder inside document-models imports a WebAssembly package", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "document-models/widget/index.ts",
      'import { init } from "wasm-a";\n\nexport const widget = { init };\n',
    );
    write(
      "document-models/index.ts",
      'import { widget } from "./widget/index.js";\n\nexport const documentModels = [{ id: "fixture/widget", name: "Widget", widget }];\n',
    );
    moveBehindLink("document-models/widget", "shared-widget");
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /shared-widget\/index\.ts imports wasm-a, which needs the WebAssembly module \S*wasm_a_bg\.wasm\. Document models and scalars run in Connect and on every host/,
    );
  }, 120_000);

  it("fails when a document model that the editors folder links to imports a WebAssembly package", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "document-models/index.ts",
      'import { init } from "wasm-a";\n\nexport const documentModels = [{ id: "fixture/widget", name: "Widget", init }];\nexport const editors: unknown[] = [];\n',
    );
    rmSync(join(fixture, "editors"), { recursive: true });
    symlinkSync(
      join(fixture, "document-models"),
      join(fixture, "editors"),
      linkType,
    );
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /document-models\/index\.ts imports wasm-a, which needs the WebAssembly module \S*wasm_a_bg\.wasm\. Document models and scalars run in Connect and on every host/,
    );
  }, 120_000);

  it("fails when a document model imports a WebAssembly package through a link to document-models", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "document-models/index.ts",
      'import { init } from "wasm-a";\n\nexport const documentModels = [{ id: "fixture/widget", name: "Widget", init }];\n',
    );
    symlinkSync(
      join(fixture, "document-models"),
      join(fixture, "models-alias"),
      linkType,
    );
    write(
      "index.ts",
      [
        'export { documentModels } from "./models-alias/index.js";',
        'export { editors } from "./editors/index.js";',
        'export { processorFactory } from "./processors/index.js";',
        "",
      ].join("\n"),
    );
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /document-models\/index\.ts imports wasm-a, which needs the WebAssembly module \S*wasm_a_bg\.wasm\. Document models and scalars run in Connect and on every host/,
    );
  }, 120_000);

  it("fails when a document model imports an editors file that imports a WebAssembly package, through a link", async () => {
    setUp({ dependencies: { ...NATIVE_A, ...WASM_A } });
    write(
      "editors/shared/index.ts",
      'import { init } from "wasm-a";\n\nexport const shared = init;\n',
    );
    write(
      "document-models/index.ts",
      'import { shared } from "./shared/index.js";\n\nexport const documentModels = [{ id: "fixture/widget", name: "Widget", shared }];\n',
    );
    symlinkSync(
      join(fixture, "editors", "shared"),
      join(fixture, "document-models", "shared"),
      linkType,
    );
    process.chdir(fixture);

    await expect(runBuild(args)).rejects.toThrow(
      /editors\/shared\/index\.ts imports wasm-a, which needs the WebAssembly module \S*wasm_a_bg\.wasm\. Document models and scalars run in Connect and on every host/,
    );
  }, 120_000);

  it("builds when only a subgraph imports a native package from a folder document-models links to as well", async () => {
    setUp({ dependencies: NATIVE_A });
    write(
      "shared-src/server.ts",
      'import { load } from "native-a";\n\nexport const server = load;\n',
    );
    write("shared-src/label.ts", 'export const label = "widget";\n');
    write(
      "document-models/index.ts",
      'import { label } from "./shared/label.js";\n\nexport const documentModels = [{ id: "fixture/widget", name: label }];\n',
    );
    write(
      "subgraphs/native/index.ts",
      'import { server } from "../shared/server.js";\n\nexport const resolve = () => server();\n',
    );
    write("processors/switchboard.ts", "export const processors = [];\n");
    for (const at of ["document-models/shared", "subgraphs/shared"]) {
      symlinkSync(join(fixture, "shared-src"), join(fixture, at), linkType);
    }
    process.chdir(fixture);

    await runBuild(args);

    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4" });
  }, 120_000);

  it("keeps a native package external that a subgraph reaches through the folder editors links to", async () => {
    setUp({ dependencies: NATIVE_A });
    write("editors/index.ts", "export const editors: unknown[] = [];\n");
    write(
      "editors/server.ts",
      'import { load } from "native-a";\n\nexport const server = load;\n',
    );
    write("processors/switchboard.ts", "export const processors = [];\n");
    moveOutBehindLink("editors");
    symlinkSync(outside, join(fixture, "subgraphs", "shared"), linkType);
    write(
      "subgraphs/native/index.ts",
      'import { server } from "../shared/server.js";\n\nexport const resolve = () => server();\n',
    );
    process.chdir(fixture);

    await runBuild(args);

    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4" });
  }, 120_000);

  it("keeps a native package external that a subgraph imports from the folder editors links to by its own path", async () => {
    setUp({ dependencies: NATIVE_A });
    write("editors/index.ts", "export const editors: unknown[] = [];\n");
    write(
      "editors/server.ts",
      'import { load } from "native-a";\n\nexport const server = load;\n',
    );
    write("processors/switchboard.ts", "export const processors = [];\n");
    moveOutBehindLink("editors");
    write(
      "subgraphs/native/index.ts",
      'import { server } from "../../../native-node-shared/server.js";\n\nexport const resolve = () => server();\n',
    );
    process.chdir(fixture);

    // tsc refuses a file outside the project, so only with this flag.
    await runBuild({ ...args, ignoreTypeErrors: true });

    for (const code of bundles(join(dist, "node")).values()) {
      expect(code).not.toContain("native_a.node");
    }
    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4" });
  }, 120_000);

  it("keeps a native package external that project code a node_modules link leads to imports", async () => {
    setUp({ dependencies: NATIVE_A });
    write(
      "shared/util/server.ts",
      'import { load } from "native-a";\n\nexport const server = load;\n',
    );
    write(
      "subgraphs/native/index.ts",
      'import { server } from "../../shared/util/server.js";\n\nexport const resolve = () => server();\n',
    );
    write("processors/switchboard.ts", "export const processors = [];\n");
    symlinkSync(
      join(fixture, "shared"),
      join(fixture, "subgraphs", "node_modules"),
      linkType,
    );
    process.chdir(fixture);

    await runBuild(args);

    for (const code of bundles(join(dist, "node")).values()) {
      expect(code).not.toContain("native_a.node");
    }
    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4" });
  }, 120_000);

  it("keeps a native package in a symlinked node_modules folder external", async () => {
    setUp({ dependencies: NATIVE_A });
    moveBehindLink("node_modules", "deps");
    process.chdir(fixture);

    await runBuild(args);

    for (const code of bundles(join(dist, "node")).values()) {
      expect(code).not.toContain("native_a.node");
    }
    expect(
      readJson<Manifest>(join(dist, "powerhouse.manifest.json"))
        .externalDependencies,
    ).toEqual({ "native-a": "3.1.4" });
    expect(warnings).toEqual([]);
  }, 120_000);
});
