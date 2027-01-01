import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { ts } from "ts-morph";
import { afterEach, describe, expect, it } from "vitest";
import { projectPathDefaults } from "../utils/project-paths.js";
import {
  migrateCompilerOptions,
  migrateTsconfigFiles,
} from "./migrate-tsconfig.js";

// Appends the glob star, so path patterns read as `glob("lib/")`.
const glob = (prefix: string): string => `${prefix}*`;

describe("migrateCompilerOptions", () => {
  it("turns baseUrl into explicit paths", () => {
    const options: Record<string, unknown> = {
      baseUrl: "src",
      paths: {
        [glob("@lib/")]: [glob("lib/")],
        [glob("~/")]: [glob("./app/")],
      },
    };
    expect(migrateCompilerOptions(options)).toBe(true);
    expect(options).toEqual({
      paths: {
        [glob("@lib/")]: [glob("./src/lib/")],
        [glob("~/")]: [glob("./src/app/")],
        [glob("")]: [glob("./src/")],
      },
    });
  });

  it("maps baseUrl '.' without paths to a catch-all", () => {
    const options: Record<string, unknown> = { baseUrl: "." };
    migrateCompilerOptions(options);
    expect(options).toEqual({ paths: { [glob("")]: [glob("./")] } });
  });

  it("keeps configDir targets independent of the base and of the checkout", () => {
    const options = {
      baseUrl: "${configDir}/src",
      paths: {
        "rates/*": ["lib/*", "${configDir}/fallback/*", "../../shared/*"],
        "windows/*": ["D:/sdk/*"],
      },
    };
    expect(migrateCompilerOptions(options)).toBe(true);
    expect(options).toEqual({
      paths: {
        "rates/*": [
          "${configDir}/src/lib/*",
          "${configDir}/fallback/*",
          "${configDir}/../shared/*",
        ],
        "windows/*": ["D:/sdk/*"],
        "*": ["${configDir}/src/*"],
      },
    });
    expect(migrateCompilerOptions(options)).toBe(false);
  });

  it("normalizes Windows separators without joining absolute drives to the base", () => {
    const options = {
      baseUrl: ".\\src",
      paths: {
        "rates/*": ["lib\\*", "D:\\sdk\\*", "${configDir}\\fallback\\*"],
        "*": ["..\\fallback\\*"],
      },
    };
    migrateCompilerOptions(options);
    expect(options).toEqual({
      paths: {
        "rates/*": ["./src/lib/*", "D:/sdk/*", "${configDir}/fallback/*"],
        "*": ["./fallback/*"],
      },
    });
  });

  it("drops removed options and false-only flags", () => {
    const options: Record<string, unknown> = {
      downlevelIteration: true,
      outFile: "out.js",
      importsNotUsedAsValues: "error",
      esModuleInterop: false,
      allowSyntheticDefaultImports: true,
      strict: true,
    };
    migrateCompilerOptions(options);
    expect(options).toEqual({
      allowSyntheticDefaultImports: true,
      strict: true,
    });
  });

  it("replaces removed module, target and moduleResolution values", () => {
    const bundled: Record<string, unknown> = {
      module: "umd",
      target: "ES5",
      moduleResolution: "node",
    };
    migrateCompilerOptions(bundled);
    expect(bundled).toEqual({
      module: "esnext",
      target: "es2015",
      moduleResolution: "bundler",
    });

    const node: Record<string, unknown> = {
      module: "NodeNext",
      moduleResolution: "node10",
    };
    migrateCompilerOptions(node);
    expect(node).toEqual({ module: "NodeNext" });
  });

  it("leaves a TypeScript 7 config untouched", () => {
    const options = {
      module: "nodenext",
      target: "esnext",
      strict: true,
      paths: { [glob("editors/")]: [glob("./editors/") + "/index.ts"] },
    };
    const before = structuredClone(options);
    expect(migrateCompilerOptions(options)).toBe(false);
    expect(options).toEqual(before);
  });
});

describe("migrateTsconfigFiles", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("names the build configuration with invalid path mappings and leaves both files alone", () => {
    dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
    const project = dir;
    const main = join(project, "tsconfig.json");
    const build = join(project, "tsconfig.build.json");
    const original = '{"compilerOptions":{"target":"es5"}}';
    const broken =
      '{"compilerOptions":{"baseUrl":"src","paths":{"lib":false}}}';
    writeFileSync(main, original);
    writeFileSync(build, broken);
    expect(() => migrateTsconfigFiles(project)).toThrow(
      /tsconfig\.build\.json.*paths/,
    );
    expect(readFileSync(main, "utf8")).toBe(original);
    expect(readFileSync(build, "utf8")).toBe(broken);
  });

  it.each([true, false])(
    "keeps targets with an inherited baseUrl (parent named first %s)",
    (first) => {
      dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
      const base = first ? "tsconfig.base.json" : "tsconfig.z.json";
      writeFileSync(
        join(dir, base),
        JSON.stringify({ compilerOptions: { baseUrl: "src" } }),
      );
      writeFileSync(
        join(dir, "tsconfig.json"),
        JSON.stringify({
          extends: "./" + base,
          compilerOptions: { paths: { "rates/*": ["lib/*"] } },
        }),
      );
      expect(migrateTsconfigFiles(dir)).toEqual([base, "tsconfig.json"].sort());
      expect(
        JSON.parse(readFileSync(join(dir, "tsconfig.json"), "utf8")),
      ).toMatchObject({
        compilerOptions: {
          paths: { "rates/*": ["./src/lib/*"], "*": ["./src/*"] },
        },
      });
      expect(migrateTsconfigFiles(dir)).toEqual([]);
    },
  );

  it("keeps inherited mappings while removing an own baseUrl", () => {
    dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
    writeFileSync(
      join(dir, "base.json"),
      JSON.stringify({ compilerOptions: { paths: { "rates/*": ["lib/*"] } } }),
    );
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        extends: "./base.json",
        compilerOptions: { baseUrl: "src" },
      }),
    );
    expect(migrateTsconfigFiles(dir)).toEqual(["tsconfig.json"]);
    expect(
      JSON.parse(readFileSync(join(dir, "tsconfig.json"), "utf8")),
    ).toMatchObject({
      compilerOptions: {
        paths: { "rates/*": ["./src/lib/*"], "*": ["./src/*"] },
      },
    });
    expect(migrateTsconfigFiles(dir)).toEqual([]);
  });

  it("keeps scaffold aliases local when a base is on a different Windows drive", () => {
    dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
    const drive = dir.toUpperCase().startsWith("D:") ? "E:" : "D:";
    writeFileSync(
      join(dir, "base.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: drive + "/SDK",
          paths: { sdk: [drive + "/SDK/runtime.ts"] },
        },
      }),
    );
    const file = join(dir, "tsconfig.json");
    const child = '{"extends":"./base.json"}';
    writeFileSync(file, child);
    const template =
      '{"compilerOptions":{"paths":{"editors":["./editors/index.ts"]}}}';
    expect(JSON.parse(projectPathDefaults(file, template, child)!)).toEqual({
      compilerOptions: {
        paths: {
          sdk: [drive + "/SDK/runtime.ts"],
          editors: ["${configDir}/editors/index.ts"],
        },
      },
    });
  });

  it("only repairs nested paths whose base the root migration removes", () => {
    dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { baseUrl: "src" } }),
    );
    const tools = join(dir, "tools");
    mkdirSync(tools);
    writeFileSync(join(tools, "base.json"), '{"extends":"../tsconfig.json"}');
    const child = {
      extends: "./base.json",
      compilerOptions: {
        target: "es5",
        paths: { "rates/*": ["lib/*", "${configDir}/local/*"] },
      },
    };
    const file = join(tools, "tsconfig.json");
    writeFileSync(
      file,
      JSON.stringify(child, null, 2)
        .replace('"target":', '// tool settings\n    "target":')
        .replace('"lib/*"', '/* inherited base */ "lib/*"'),
    );
    const unchanged = {
      "tsconfig.independent.json": { compilerOptions: { baseUrl: "local" } },
      "tsconfig.own.json": {
        ...child,
        compilerOptions: { ...child.compilerOptions, baseUrl: "other" },
      },
      "tsconfig.inherits.json": {
        extends: "./base.json",
        compilerOptions: { target: "es5" },
      },
      "tsconfig.anchored.json": {
        extends: "./base.json",
        compilerOptions: { paths: { "*": ["${configDir}/local/*"] } },
      },
    };
    for (const [name, config] of Object.entries(unchanged))
      writeFileSync(join(tools, name), JSON.stringify(config));
    const excluded = ["dist", "node_modules", ".git", ".ph"];
    const skipped = JSON.stringify({ ...child, extends: "../tsconfig.json" });
    for (const folder of excluded) {
      mkdirSync(join(dir, folder));
      writeFileSync(join(dir, folder, "tsconfig.json"), skipped);
    }
    symlinkSync(join(dir, "dist"), join(dir, "linked"), "junction");

    expect(migrateTsconfigFiles(dir).sort()).toEqual([
      "tools/tsconfig.json",
      "tsconfig.json",
    ]);
    const updated = readFileSync(file, "utf8");
    expect(updated).toContain("// tool settings");
    expect(updated).toContain("/* inherited base */");
    expect(ts.parseConfigFileTextToJson(file, updated).config).toEqual({
      extends: "./base.json",
      compilerOptions: {
        target: "es5",
        paths: {
          "rates/*": ["../src/lib/*", "${configDir}/local/*"],
          "*": ["../src/*"],
        },
      },
    });
    for (const [name, config] of Object.entries(unchanged))
      expect(readFileSync(join(tools, name), "utf8")).toBe(
        JSON.stringify(config),
      );
    for (const folder of excluded)
      expect(readFileSync(join(dir, folder, "tsconfig.json"), "utf8")).toBe(
        skipped,
      );
    expect(migrateTsconfigFiles(dir)).toEqual([]);
  });

  it("repairs paths and a base inherited separately, leaving a grandchild untouched", () => {
    dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
    const pkg = join(dir, "node_modules/@acme/options");
    const tools = join(dir, "tools");
    mkdirSync(pkg, { recursive: true });
    mkdirSync(join(tools, "nested"), { recursive: true });
    writeFileSync(
      join(pkg, "package.json"),
      JSON.stringify({ name: "@acme/options", tsconfig: "./aliases.json" }),
    );
    const aliases = JSON.stringify({
      compilerOptions: {
        paths: { "rates/*": ["lib/*", "${configDir}/local/*"] },
      },
    });
    writeFileSync(join(pkg, "aliases.json"), aliases);
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { baseUrl: "src" } }),
    );
    const child = join(tools, "tsconfig.json");
    writeFileSync(
      child,
      JSON.stringify({ extends: ["../tsconfig.json", "@acme/options"] }),
    );
    const grandchild = join(tools, "nested/tsconfig.json");
    const contents =
      '{// inherits the tools aliases\n"extends":"../tsconfig.json"}';
    writeFileSync(grandchild, contents);
    expect(migrateTsconfigFiles(dir)).toEqual([
      "tools/tsconfig.json",
      "tsconfig.json",
    ]);
    expect(JSON.parse(readFileSync(child, "utf8"))).toMatchObject({
      compilerOptions: {
        paths: {
          "rates/*": ["../src/lib/*", "${configDir}/local/*"],
          "*": ["../src/*"],
        },
      },
    });
    expect(readFileSync(grandchild, "utf8")).toBe(contents);
    expect(readFileSync(join(pkg, "aliases.json"), "utf8")).toBe(aliases);
    expect(migrateTsconfigFiles(dir)).toEqual([]);
  });

  it("keeps a nested base override from rebasing its inherited aliases twice", () => {
    dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
    const paths = { "rates/*": ["lib/*"] };
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: { baseUrl: "${configDir}/src", paths },
      }),
    );
    mkdirSync(join(dir, "tools"));
    const file = join(dir, "tools/tsconfig.json");
    const child = {
      extends: "../tsconfig.json",
      compilerOptions: { baseUrl: "local" },
    };
    writeFileSync(file, JSON.stringify(child));
    expect(migrateTsconfigFiles(dir)).toEqual([
      "tools/tsconfig.json",
      "tsconfig.json",
    ]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      ...child,
      compilerOptions: { baseUrl: "local", paths },
    });
    expect(migrateTsconfigFiles(dir)).toEqual([]);
  });

  it("rewrites only the root tsconfig files that need it", () => {
    dir = mkdtempSync(join(tmpdir(), "migrate-tsconfig-"));
    const clean = `{\n  // kept\n  "compilerOptions": { "strict": true }\n}\n`;
    writeFileSync(join(dir, "tsconfig.json"), clean);
    writeFileSync(
      join(dir, "tsconfig.node.json"),
      `{\n  // lost on rewrite\n  "compilerOptions": { "baseUrl": ".", "downlevelIteration": true },\n  "include": ["vite.config.ts"]\n}\n`,
    );
    writeFileSync(join(dir, "other.json"), `{ "baseUrl": "." }`);

    expect(migrateTsconfigFiles(dir)).toEqual(["tsconfig.node.json"]);
    expect(readFileSync(join(dir, "tsconfig.json"), "utf8")).toBe(clean);
    expect(
      JSON.parse(readFileSync(join(dir, "tsconfig.node.json"), "utf8")),
    ).toEqual({
      compilerOptions: { paths: { [glob("")]: [glob("./")] } },
      include: ["vite.config.ts"],
    });
    expect(readFileSync(join(dir, "other.json"), "utf8")).toBe(
      `{ "baseUrl": "." }`,
    );
  });
});
