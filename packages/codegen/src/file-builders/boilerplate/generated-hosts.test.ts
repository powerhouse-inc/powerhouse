import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { generateHostsFiles } from "../../codegen/generate-hosts.js";
import { buildPowerhouseConfigTemplate } from "../../templates/boilerplate/powerhouse.config.json.js";
import { tsConfigTemplate } from "../../templates/boilerplate/tsconfig.json.js";
import { writeGeneratedHostsFiles } from "./generated-project-files.js";

const temporary: string[] = [];

/** Text without whitespace or trailing commas: the written host files are
 * formatted, so a snippet of the template can wrap there. */
const unwrapped = (text: string) =>
  text.replace(/,(?=\s*([}\]]|$))/g, "").replace(/\s+/g, "");

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "ph-hosts-scaffold-"));
  temporary.push(dir);
  return dir;
}

describe("writeGeneratedHostsFiles", () => {
  it("scaffolds hosts/ and the agents/ stub on a fresh project", async () => {
    const dir = makeTempProject();
    await writeGeneratedHostsFiles(dir, "my-project");

    for (const file of [
      "hosts/README.md",
      "hosts/connect/host.js",
      "hosts/switchboard/host.js",
      "hosts/dev/host.js",
      "hosts/desktop/host.js",
      "hosts/assistant/host.js",
      "hosts/cli/host.js",
      "agents/README.md",
      "agents/profiles.json",
      "agents/agent-profiles/AgentBase.md",
      "agents/skills-tpl/getting-started/00.describe-the-project.md",
      "agents/index.ts",
    ]) {
      expect(existsSync(join(dir, file)), file).toBe(true);
    }

    const connect = readFileSync(join(dir, "hosts/connect/host.js"), "utf-8");
    expect(connect).toContain(`name: "my-project-connect"`);
    expect(connect).toContain("@powerhousedao/ph-cli/runners/connect");
    // ports are REFERENCED from powerhouse.config.json, never copied:
    expect(connect).toContain("config.studio?.port");
    expect(connect).toContain(
      `import config from "../../powerhouse.config.json" with { type: "json" }`,
    );
    // generic plugin enabled, carrying the drive-chrome config pointers:
    expect(connect).toContain("@powerhousedao/connect/plugins/generic");
    expect(connect).toContain("config.connect?.drives?.allowAddDrive");
    expect(connect).toContain("config.connect?.drives?.sections");
    expect(connect).toContain("config.connect?.drives?.icons");
    expect(connect).toContain("config.connect?.home?.background");
    // a key only for what powerhouse.config.json sets (a host value is never
    // undefined, and a sparse config leaves these out)
    expect(connect).toContain(
      "...(config.connect?.drives?.allowAddDrive !== undefined",
    );
    expect(connect).not.toContain(
      "allowAddDrive: config.connect?.drives?.allowAddDrive,",
    );
    // standalone Connect: its own worker reactor + a local default drive:
    expect(connect).toContain(`backends: {`);
    expect(connect).toContain(`kind: "worker"`);
    expect(connect).toContain(`slug: "powerhouse"`);

    // dev: the generic compound over the switchboard and Connect at the dev
    // verb, with nothing of Vetra in it.
    expect(existsSync(join(dir, "hosts/vetra"))).toBe(false);
    const dev = readFileSync(join(dir, "hosts/dev/host.js"), "utf-8");
    expect(dev).toContain(`name: "dev"`);
    expect(dev).toContain(`defaultVerb: "dev"`);
    expect(dev).toContain("@powerhousedao/host-core/runners/compound");
    expect(dev).toContain('"dev-switchboard": { host: "switchboard" }');
    expect(dev).toContain(`host: "connect"`);
    expect(dev).not.toMatch(/vetra/i);
    // workflow plugins: the connect member reads the Workflows drive URL
    // from the switchboard member's outputs (an output token)
    expect(dev).toContain("@powerhousedao/connect/plugins/workflows");
    expect(unwrapped(dev)).toContain(
      unwrapped(
        `$output: { host: "switchboard", path: ["drives", "workflows", "url"] }`,
      ),
    );
    // Connect is a remote client of the switchboard member, on every drive
    // it serves, with the cookie banner off
    expect(unwrapped(dev)).toContain(
      unwrapped(
        `url: { $output: { host: "switchboard", path: ["drives", "powerhouse", "url"] } }`,
      ),
    );
    expect(dev).toContain(
      '$map: {\n            over: { $output: { host: "switchboard", path: ["drives"] } },',
    );
    expect(dev).toContain("protocol: connect.reactor.protocol");
    expect(dev).toContain(
      "app: { cookieBanner: false, ...connect.config.app }",
    );
    // no host of the scaffold names Vetra
    for (const host of readdirSync(join(dir, "hosts"))) {
      const file = join(dir, "hosts", host, "host.js");
      if (existsSync(file)) {
        expect(readFileSync(file, "utf-8"), host).not.toMatch(/vetra/i);
      }
    }
    expect(readFileSync(join(dir, "hosts/README.md"), "utf-8")).not.toMatch(
      /vetra/i,
    );

    // P2.8: single-sourced protocol — the switchboard host references the
    // SAME connect.reactor block the connect host receives via its config.
    const switchboard = readFileSync(
      join(dir, "hosts/switchboard/host.js"),
      "utf-8",
    );
    expect(switchboard).toContain("protocol: config.connect?.reactor ?? {}");
    // the switchboard owns the project drive:
    expect(switchboard).toContain(`slug: "powerhouse"`);
    expect(connect).toContain(`appId: "inc.powerhouse.connect.my-project"`);

    // the desktop host runs on the PUBLISHED generic compound; ${userData}
    // must survive as a literal placeholder (resolved by the runner, not here)
    const desktop = readFileSync(join(dir, "hosts/desktop/host.js"), "utf-8");
    expect(desktop).toContain("@powerhousedao/desktop/runner");
    // the legacy .ph names under the user's root; the read model follows the
    // same root by default — never declared on the reactor's dir
    expect(desktop).toContain('dataDir: "${userData}/.ph/reactor-storage"');
    // backend kind is required: the switchboard member's reactor is in-process
    expect(desktop).toContain(`kind: "in-process"`);
    expect(desktop).not.toMatch(/readModel:\s*\{/);
    expect(desktop).toContain(`defaultVerb: "serve"`);
    expect(desktop).toContain("cspRegistrySync: true");
    expect(unwrapped(desktop)).toContain(
      unwrapped(
        `$output: { host: "switchboard", path: ["drives", "workflows", "url"] }`,
      ),
    );
    // T4: the connect member attaches every drive the server member reports
    // (declared and plugin-created) by `$map` over its drives output
    expect(unwrapped(desktop)).toContain(
      unwrapped(
        '$map: {\n            over: { $output: { host: "switchboard", path: ["drives"] } },',
      ),
    );
    expect(unwrapped(desktop)).toContain(
      unwrapped(
        'to: { slug: { $key: true }, remote: { url: { $item: ["url"] } } },',
      ),
    );
    expect(desktop).toContain("drives: switchboard.reactor.drives");
    expect(desktop).not.toContain("serverPort");
    expect(desktop).not.toContain("serverDrives");
    expect(desktop).not.toContain("plugins: [...switchboard.runner.plugins]");
    // the switchboard side serves the runtime and its drive:
    expect(switchboard).toContain(
      "@powerhousedao/switchboard/plugins/workflows",
    );

    // P5.8: the agent rides the mastra runner, attached to the running
    // switchboard by a drive address output.
    const assistant = readFileSync(
      join(dir, "hosts/assistant/host.js"),
      "utf-8",
    );
    expect(assistant).toContain("@powerhousedao/clint/mastra-runner");
    expect(unwrapped(assistant)).toContain(
      unwrapped(
        '$output: { host: "switchboard", path: ["drives", "powerhouse", "url"] }',
      ),
    );
    expect(assistant).not.toContain('path: ["endpoints", "graphql"]');
    expect(assistant).not.toContain("remote: { host");
    expect(assistant).not.toContain("workdir");
    expect(assistant).toContain('apiKey: { $env: "OPENROUTER_API_KEY" }');
    // cli: the generic compound over switchboard + Connect, Connect as a
    // REMOTE CLIENT (lone remote backend → reactorClient "remote", no PGlite).
    const cli = readFileSync(join(dir, "hosts/cli/host.js"), "utf-8");
    expect(cli).toContain("@powerhousedao/host-core/runners/compound");
    expect(cli).not.toContain("../switchboard/host.js");
    expect(cli).toContain('import connect from "../connect/host.js"');
    // the full-statement reactor override keeps the connect host's protocol
    expect(cli).toContain("protocol: connect.reactor.protocol");
    expect(cli).not.toContain("serverDrives");
    expect(cli).not.toMatch(/startOrder: \[/);
    expect(unwrapped(cli)).toContain(
      unwrapped(
        '$map: {\n            over: { $output: { host: "switchboard", path: ["drives"] } },',
      ),
    );
    expect(unwrapped(cli)).toContain(
      unwrapped(
        'to: { slug: { $key: true }, remote: { url: { $item: ["url"] } } },',
      ),
    );
    expect(cli).toContain('"cli-switchboard": { host: "switchboard" }');
    expect(unwrapped(cli)).toContain(
      unwrapped(
        `$output: { host: "switchboard", path: ["drives", "workflows", "url"] }`,
      ),
    );
    expect(cli).toContain(`kind: "remote"`);
    expect(unwrapped(cli)).toContain(
      unwrapped(
        '$output: { host: "switchboard", path: ["drives", "powerhouse", "url"] }',
      ),
    );
    expect(cli).not.toContain('path: ["endpoints", "graphql"]');
    expect(cli).not.toContain("127.0.0.1");
    // A deployed cli exposes only Connect's port: Connect's server proxies
    // the switchboard, and the browser is told `${origin}`, not the
    // switchboard's loopback address.
    expect(unwrapped(cli)).toContain(
      unwrapped(
        'proxy: { target: { $output: { host: "switchboard", path: ["origin"] } } },',
      ),
    );
  });

  it("is preserve-on-migrate: never clobbers an existing host file", async () => {
    const dir = makeTempProject();
    await writeGeneratedHostsFiles(dir, "my-project");
    const file = join(dir, "hosts/connect/host.js");
    writeFileSync(file, "// user-owned edit\nexport default {};\n");

    await writeGeneratedHostsFiles(dir, "my-project");
    expect(readFileSync(file, "utf-8")).toContain("user-owned edit");
    // ...while still seeding files the project lacks:
    rmSync(join(dir, "hosts/dev/host.js"));
    await writeGeneratedHostsFiles(dir, "my-project");
    expect(existsSync(join(dir, "hosts/dev/host.js"))).toBe(true);
  });
});

/* --------------------------------------------- typed hosts: tsc -p hosts */

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");

/** Workspace packages the scaffold's hosts (and types.d.ts) name, with a
 * dist file each must have built: tsc reads their published `types`. */
const LINKED_PACKAGES: [string, string, string][] = [
  ["@powerhousedao/host-core", "packages/host-core", "dist/schema.d.mts"],
  ["@powerhousedao/ph-cli", "clis/ph-cli", "dist/runners/switchboard.d.mts"],
  [
    "@powerhousedao/clint",
    "packages/clint",
    "dist/runners/mastra-runner.d.mts",
  ],
  ["@powerhousedao/desktop", "packages/desktop", "dist/runner.d.mts"],
  ["@powerhousedao/connect", "apps/connect", "dist/plugin-configs.d.ts"],
  [
    "@powerhousedao/switchboard",
    "apps/switchboard",
    "dist/plugins/workflows.d.mts",
  ],
  ["@powerhousedao/shared", "packages/shared", "package.json"],
];

/** Every .d.ts / .d.mts under `dir` (none when it does not exist). */
function declarationFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf-8" })
    .filter((file) => /\.d\.m?ts$/.test(file))
    .map((file) => join(dir, file));
}

/** A scaffolded project whose node_modules link the workspace packages (as
 * an installed project would resolve them), plus the root tsconfig. */
async function makeLinkedScaffold(): Promise<string> {
  const missing = LINKED_PACKAGES.filter(
    ([, dir, built]) => !existsSync(join(REPO, dir, built)),
  ).map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `generated-hosts typing test needs built dists of: ${missing.join(", ")}. ` +
        `Build them first (pnpm --filter <pkg> build; connect: build:bundle).`,
    );
  }
  // A dist built without the referenced projects' .tsbuild outputs declares
  // its inferred schemas as `any` (scripts/build-declarations.mjs), which
  // tsc -p hosts reports only as `Omit<unknown, …>` on every runner key.
  const anySchemas = LINKED_PACKAGES.flatMap(([, pkgDir]) =>
    declarationFiles(join(REPO, pkgDir, "dist")).filter((file) =>
      /declare const \w*[sS]chema: any;/.test(readFileSync(file, "utf-8")),
    ),
  );
  if (anySchemas.length > 0) {
    throw new Error(
      `dists declare a schema as \`any\` (built without .tsbuild): ${anySchemas.join(", ")}. ` +
        `Rebuild with \`pnpm build\`, or run scripts/build-declarations.mjs before a filtered build.`,
    );
  }
  const dir = makeTempProject();
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify(
      {
        name: "my-project",
        type: "module",
        scripts: { tsc: "tsc" },
        devDependencies: Object.fromEntries(
          LINKED_PACKAGES.map(([name]) => [name, "workspace:*"]),
        ),
      },
      null,
      2,
    ),
  );
  writeFileSync(join(dir, "tsconfig.json"), tsConfigTemplate);
  writeFileSync(
    join(dir, "powerhouse.config.json"),
    await buildPowerhouseConfigTemplate({ name: "my-project" }),
  );
  for (const [name, pkgDir] of LINKED_PACKAGES) {
    const link = join(dir, "node_modules", name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(join(REPO, pkgDir), link, "junction");
  }
  await writeGeneratedHostsFiles(dir, "my-project");
  return dir;
}

const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

/** `tsc -p hosts` in `dir`; diagnostics as `file(line,col): error TSxxxx`. */
function tscHosts(dir: string): { status: number | null; errors: string[] } {
  const run = spawnSync(
    process.execPath,
    [TSC, "-p", "hosts", "--pretty", "false"],
    {
      cwd: dir,
      encoding: "utf8",
    },
  );
  const errors = `${run.stdout}${run.stderr}`
    .split("\n")
    .filter((line) => /error TS\d+/.test(line));
  return { status: run.status, errors };
}

function writeFixture(dir: string, host: string, source: string): void {
  mkdirSync(join(dir, "hosts", host), { recursive: true });
  writeFileSync(join(dir, "hosts", host, "host.js"), source);
}

describe("typed hosts: ph generate hosts + tsc -p hosts", () => {
  it("scaffolds the tsc wiring, generates outputs.js, and tsc -p hosts rejects a typo, a wrong token path and a wrong plugin config", async () => {
    const dir = await makeLinkedScaffold();

    // scaffold wiring
    const pkg = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf-8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.tsc).toBe("tsc && tsc -p hosts");
    const tsconfig = readFileSync(join(dir, "hosts/tsconfig.json"), "utf-8");
    expect(tsconfig).toContain('"checkJs": true');
    expect(tsconfig).toContain('"exactOptionalPropertyTypes": true');
    const types = readFileSync(join(dir, "hosts/types.d.ts"), "utf-8");
    for (const specifier of [
      "@powerhousedao/ph-cli/runners/connect",
      "@powerhousedao/ph-cli/runners/switchboard",
      "@powerhousedao/clint/mastra-runner",
      "@powerhousedao/clint/cli-runner",
      "@powerhousedao/desktop/runner",
      "@powerhousedao/switchboard/plugins/workflows",
      "@powerhousedao/connect/plugin-configs",
    ]) {
      expect(types).toContain(`import type {} from "${specifier}";`);
    }

    // ph generate hosts
    const result = await generateHostsFiles(dir);
    expect(result.failed).toEqual([]);
    expect(result.written).toEqual(
      expect.arrayContaining([
        "hosts/switchboard/outputs.js",
        "hosts/switchboard/outputs.d.ts",
        "hosts/connect/outputs.js",
      ]),
    );
    const outputsJs = readFileSync(
      join(dir, "hosts/switchboard/outputs.js"),
      "utf-8",
    );
    // the plugin-contributed workflows drive is a known key
    expect(outputsJs).toContain("workflows:");
    expect(
      outputsJs.replace(/sha256:[0-9a-f]+/, "sha256:<hash>"),
    ).toMatchSnapshot("switchboard outputs.js");
    expect(
      readFileSync(
        join(dir, "hosts/switchboard/outputs.d.ts"),
        "utf-8",
      ).replace(/sha256:[0-9a-f]+/, "sha256:<hash>"),
    ).toMatchSnapshot("switchboard outputs.d.ts");

    // the scaffold as generated type-checks
    expect(tscHosts(dir)).toEqual({ status: 0, errors: [] });
    expect(
      readFileSync(join(dir, "powerhouse.config.d.json.ts"), "utf-8"),
    ).toContain("PowerhouseConfig");

    // every scaffold host carries the checked form, `export default
    // /** @satisfies {PHHost} */ ({...})`: TypeScript ignores a `@satisfies`
    // tag placed before `export default`
    const scaffoldHosts = [
      "connect",
      "switchboard",
      "dev",
      "desktop",
      "assistant",
      "cli",
    ];
    const originals = new Map<string, string>();
    for (const host of scaffoldHosts) {
      const file = join(dir, "hosts", host, "host.js");
      const source = readFileSync(file, "utf-8");
      originals.set(file, source);
      expect(source).toMatch(
        /^export default \/\*\* @satisfies \{PHHost\} \*\/ \(\{$/m,
      );
      expect(source).not.toMatch(/^\/\*\* @satisfies \{PHHost\} \*\/$/m);
    }

    // ...so a wrong field in any scaffold host fails `tsc -p hosts`
    for (const [file, source] of originals) {
      writeFileSync(
        file,
        source.replace(/^( {2}name: )/m, "  notAHostKey: 1,\n$1"),
      );
    }
    const broken = tscHosts(dir);
    expect(broken.status).not.toBe(0);
    for (const host of scaffoldHosts) {
      expect(
        broken.errors.some((line) => line.includes(`${host}/host.js(`)),
      ).toBe(true);
    }
    for (const [file, source] of originals) writeFileSync(file, source);
    expect(tscHosts(dir)).toEqual({ status: 0, errors: [] });

    // a typed host consuming the generated tokens checks clean...
    writeFixture(
      dir,
      "lab",
      `// @ts-check
import { outputs as switchboard } from "../switchboard/outputs.js";

/** @type {{ $output: { host: string; path: (string | number)[] } }} */
export const workflowsUrl = switchboard.drives.workflows.url;

export default /** @satisfies {PHHost} */ ({
  name: "lab",
  runner: {
    module: "@powerhousedao/ph-cli/runners/switchboard",
    port: 4001,
    plugins: ["@powerhousedao/switchboard/plugins/workflows"],
  },
  reactor: { drives: [{ slug: "lab", name: "Lab" }] },
});
`,
    );
    // ...while a typo, a wrong token path and a wrong plugin config fail.
    // The wrong path fails as a property access on the generated tree
    // (outputs.d.ts), independent of how ref() fields type tokens.
    // ...and a connect host taking the workflows drive as that token: the
    // plugin's `drive` is ref(z.url()), so the token checks clean while the
    // drive entry itself (an object, not a token) fails. Its own config's
    // token-able Connect fields (defaultDrives[].url, renown.switchboardUrl)
    // take tokens too; a plain Connect field (renown.url) does not.
    writeFixture(
      dir,
      "labconnect",
      `// @ts-check
import { outputs as switchboard } from "../switchboard/outputs.js";

export default /** @satisfies {PHHost} */ ({
  name: "labconnect",
  runner: {
    module: "@powerhousedao/ph-cli/runners/connect",
    plugins: [
      {
        module: "@powerhousedao/connect/plugins/workflows",
        config: { drive: switchboard.drives.workflows.url },
      },
    ],
  },
  config: {
    drives: {
      defaultDrives: [
        { url: switchboard.drives.workflows.url, name: "Workflows" },
        { url: { $output: { host: "switchboard", path: ["drives", "powerhouse", "url"] } } },
        { local: true, id: "scratch" },
      ],
    },
    renown: { switchboardUrl: switchboard.endpoints.graphql },
  },
});
`,
    );
    writeFixture(
      dir,
      "badconfig",
      `// @ts-check
import { outputs as switchboard } from "../switchboard/outputs.js";

export default /** @satisfies {PHHost} */ ({
  name: "badconfig",
  runner: { module: "@powerhousedao/ph-cli/runners/connect" },
  config: {
    drives: { defaultDrives: [{ url: switchboard.drives.workflows }] },
  },
});
`,
    );
    writeFixture(
      dir,
      "badrenown",
      `// @ts-check
import { outputs as switchboard } from "../switchboard/outputs.js";

export default /** @satisfies {PHHost} */ ({
  name: "badrenown",
  runner: { module: "@powerhousedao/ph-cli/runners/connect" },
  config: { renown: { url: switchboard.endpoints.graphql } },
});
`,
    );
    writeFixture(
      dir,
      "baddrive",
      `// @ts-check
import { outputs as switchboard } from "../switchboard/outputs.js";

export default /** @satisfies {PHHost} */ ({
  name: "baddrive",
  runner: {
    module: "@powerhousedao/ph-cli/runners/connect",
    plugins: [
      {
        module: "@powerhousedao/connect/plugins/workflows",
        config: { drive: switchboard.drives.workflows },
      },
    ],
  },
});
`,
    );
    writeFixture(
      dir,
      "typo",
      `// @ts-check
export default /** @satisfies {PHHost} */ ({
  name: "typo",
  runner: { module: "@powerhousedao/ph-cli/runners/switchboard" },
  reactor: { drive: [{ slug: "lab", name: "Lab" }] },
});
`,
    );
    writeFixture(
      dir,
      "badpath",
      `// @ts-check
import { outputs as switchboard } from "../switchboard/outputs.js";

export const url = switchboard.drives.workflow.url;
export default { name: "badpath", runner: { module: "x" } };
`,
    );
    writeFixture(
      dir,
      "badplugin",
      `// @ts-check
export default /** @satisfies {PHHost} */ ({
  name: "badplugin",
  runner: {
    module: "@powerhousedao/ph-cli/runners/connect",
    plugins: [
      { module: "@powerhousedao/connect/plugins/generic", config: { allowAddDrives: true } },
    ],
  },
});
`,
    );
    // $map (T4): the cli shape — every drive the switchboard serves, by a
    // $map over its `drives` output — checks clean, while a branded $item
    // in a non-string slot fails. mapbad is also the CROSS-COPY regression
    // test: its $item comes from outputs.d.ts (host-core/schema) and its
    // target type from the ph-cli runner dist, which inlines its own copy of
    // host-core's token types; the brands must still agree.
    writeFixture(
      dir,
      "mapcli",
      `// @ts-check
import connect from "../connect/host.js";
import { outputs as switchboard } from "../switchboard/outputs.js";

export default /** @satisfies {PHHost} */ ({
  name: "mapcli",
  runner: { module: "@powerhousedao/host-core/runners/compound" },
  children: {
    "cli-switchboard": { host: "switchboard" },
    "cli-connect": {
      host: "connect",
      reactor: {
        protocol: connect.reactor.protocol,
        backends: {
          sb: { kind: "remote", remote: { url: switchboard.drives.powerhouse.url } },
        },
        drives: {
          $map: {
            over: { $output: { host: "switchboard", path: ["drives"] } },
            to: { slug: { $key: true }, remote: { url: switchboard.drives.$item.url } },
          },
        },
      },
    },
  },
});
`,
    );
    writeFixture(
      dir,
      "mapbad",
      `// @ts-check
import { outputs as switchboard } from "../switchboard/outputs.js";

export default /** @satisfies {PHHost} */ ({
  name: "mapbad",
  runner: { module: "@powerhousedao/ph-cli/runners/connect" },
  reactor: {
    drives: {
      $map: {
        over: { $output: { host: "switchboard", path: ["drives"] } },
        to: { slug: { $key: true }, availableOffline: switchboard.drives.$item.url },
      },
    },
  },
});
`,
    );
    const { status, errors } = tscHosts(dir);
    expect(status).not.toBe(0);
    const byFile = (host: string) =>
      errors.filter((line) => line.startsWith(`hosts/${host}/host.js`));
    expect(byFile("lab")).toEqual([]);
    expect(byFile("labconnect")).toEqual([]);
    expect(byFile("badconfig").join("\n")).toMatch(
      /error TS2322: Type '\{ id: OutputToken<string>; url: OutputToken<string>; \}' is not assignable to type 'string \| [^']*OutputToken<string>[^']*'/,
    );
    expect(byFile("badrenown").join("\n")).toMatch(
      /error TS2322: Type 'OutputToken<string>' is not assignable to type 'string'/,
    );
    expect(byFile("baddrive").join("\n")).toMatch(
      // the target union lists the tokens that fit a string field
      /error TS2322: Type '\{ id: OutputToken<string>; url: OutputToken<string>; \}' is not assignable to type 'string \| [^']*OutputToken<string>[^']*'/,
    );
    expect(byFile("mapcli")).toEqual([]);
    expect(byFile("mapbad").join("\n")).toMatch(
      /error TS2322: [^\n]*availableOffline: ItemToken<string>/,
    );
    expect(byFile("typo").join("\n")).toMatch(/'drive' does not exist/);
    expect(byFile("badpath").join("\n")).toMatch(
      /Property 'workflow' does not exist/,
    );
    expect(byFile("badplugin").join("\n")).toMatch(/allowAddDrives/);
    expect(
      errors.filter(
        (line) =>
          !/^hosts\/(typo|badpath|badplugin|baddrive|badconfig|badrenown|mapbad)\//.test(
            line,
          ),
      ),
    ).toEqual([]);
  }, 240_000);
});

describe("generateHostsFiles error handling", () => {
  it("reports a host failing the lint and keeps going", async () => {
    const dir = makeTempProject();
    writeFileSync(join(dir, "package.json"), "{}");
    writeFixture(
      dir,
      "bad",
      `export default { name: "bad", runner: { module: "x" }, v: process.env.X };`,
    );
    writeFixture(
      dir,
      "other",
      `export default { name: "other", runner: { module: "not-installed" } };`,
    );
    const result = await generateHostsFiles(dir);
    expect(result.failed.map((f) => f.host)).toEqual(["bad"]);
    expect(result.failed[0]?.error).toMatch(/reads `process\.`/);
    expect(result.skipped.map((s) => s.host)).toEqual(["other"]);
    expect(result.skipped[0]?.reason).toMatch(/Cannot resolve/);
    expect(result.written).toContain("hosts/types.d.ts");
  });
});
