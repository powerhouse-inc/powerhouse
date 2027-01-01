import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { setImmediate, setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createServer,
  build,
  type Plugin,
  type Rolldown,
  type WatchOptions,
} from "vite";
import { getConnectBaseViteConfig } from "../vite-config.js";
import { indexSelectorsPlugin } from "./index-selectors.js";
import { studioEnvPlugin } from "./studio-env.js";

let fixture: string;
let root: string;
let entry: string;
let helper: string;
let model: string;
const barrel = `export {invoice} from "./invoice/index.js";
export const indexSelectorPrograms: readonly import("document-model").IndexSelectorProgram[] = [];`;
const base = `import {meta} from "../meta.js";
import {defineDocumentModel,materialize,ph} from "document-model";
const model=defineDocumentModel({
  id:meta.id,name:"Invoice",version:meta.version,description:"",extension:"invoice",
  author:{name:"Acme",website:null},
  scopes:{global:{schema:ph.object("InvoiceState",{fields:{score:ph.Int({required:true})}}),initialValue:{score:0}}},
});
export const invoice=materialize(model.version({modules:[]`;
const source = `import {threshold} from "../threshold.js";
${base},indexes:({index,doc})=>({
risk:index.compute({revision:1,key:[ph.String()],inputs:{score:doc.state.global.score},
  select:({score})=>[score>threshold?"HIGHER":"LOW"]}),
})}));`;

beforeEach(() => {
  fixture = mkdtempSync(join(process.cwd(), ".connect-indexes-"));
  root = join(fixture, "project");
  mkdirSync(root);
  writeFileSync(
    join(root, "package.json"),
    '{"name":"studio-invoice","version":"1.0.0","type":"module"}',
  );
  writeFileSync(
    join(root, "powerhouse.config.json"),
    '{"documentModelsDir":"./document-models"}',
  );
  const models = join(root, "document-models");
  mkdirSync(join(models, "invoice"), { recursive: true });
  model = join(models, "invoice/index.ts");
  writeFileSync(
    join(models, "meta.ts"),
    'export const meta={id:"billing/invoice", version:1} as const;',
  );
  entry = join(models, "index.ts");
  helper = join(models, "threshold.ts");
  writeFileSync(entry, barrel);
  writeFileSync(model, source);
  writeFileSync(helper, "export const threshold=80;");
});
afterEach(() => rmSync(fixture, { recursive: true, force: true }));

// On busy Windows workers a single edit can take over 13s. Allow the
// discovery child its full 30s deadline there, plus time for Vite setup.
const retry = {
  timeout: process.platform === "win32" ? 30_000 : 10_000,
  interval: 65,
};
const testTimeout = (discoveries: number) =>
  10_000 + discoveries * retry.timeout;

function buildPage(watchPlugin?: Plugin) {
  // Vite maps chokidar settings to Rolldown's watcher. Poll this short-lived
  // fixture so a dropped native event cannot mask dependency registration.
  const watch = {
    skipWrite: true,
    chokidar: { usePolling: true, interval: 100 } satisfies WatchOptions,
  };
  return build({
    root,
    logLevel: "silent",
    configFile: false,
    plugins: [indexSelectorsPlugin(root), watchPlugin],
    build: {
      write: false,
      outDir: "page-output",
      watch: watchPlugin ? watch : null,
      minify: false,
      rollupOptions: {
        input: entry,
        external: ["document-model"],
        preserveEntrySignatures: "strict",
      },
    },
  });
}

function chunkCode(output: (Rolldown.OutputAsset | Rolldown.OutputChunk)[]) {
  return output
    .filter((item) => item.type === "chunk")
    .map((item) => item.code)
    .join("");
}

function checkStamps(chunks: string) {
  const digest = chunks.match(
    /programDigest["']?:\s*["'`](sha256:[a-f0-9]+)/,
  )?.[1];
  expect(digest).toBeDefined();
  expect(chunks).toContain("markModelIndexSelector");
  expect(chunks.split(digest!)).toHaveLength(3);
  return digest;
}

it(
  "stamps the page declaration and its program together without changing the project",
  async () => {
    const result = await buildPage();
    if (!("output" in result)) throw new Error("Expected one build result");
    checkStamps(chunkCode(result.output));
    expect(readFileSync(entry, "utf8")).toEqual(barrel);
    expect(readFileSync(model, "utf8")).toEqual(source);
  },
  testTimeout(1),
);

it(
  "updates both stamps on a watched build when a helper changes",
  async () => {
    let output = "";
    const watcher = await buildPage({
      name: "capture-stamps",
      generateBundle(_, bundle) {
        output = chunkCode(Object.values(bundle));
      },
    });
    if (!("on" in watcher)) throw new Error("Expected a build watcher");
    const builds: string[] = [];
    let error: Error | undefined;
    watcher.on("event", (event) => {
      if (event.code === "ERROR") error = event.error;
      if (event.code === "END") builds.push(output);
    });
    const nextBuild = () =>
      vi.waitUntil(() => {
        if (error) throw error;
        return builds.shift();
      }, retry);
    try {
      const old = checkStamps(await nextBuild());
      writeFileSync(helper, "export const threshold=93;");
      expect(checkStamps(await nextBuild())).not.toBe(old);
    } finally {
      await watcher.close();
    }
  },
  testTimeout(2),
);

async function studio(
  extraPlugin?: Plugin,
  project = root,
  invoiceModule = "/document-models/invoice/index.ts",
) {
  const config = getConnectBaseViteConfig({
    mode: "development",
    dirname: root,
  });
  const server = await createServer({
    root: project,
    logLevel: "silent",
    configFile: false,
    plugins: [studioEnvPlugin(), indexSelectorsPlugin(project), extraPlugin],
    resolve: { tsconfigPaths: true },
    server: { middlewareMode: true, ws: false, watch: config.server?.watch },
    optimizeDeps: { noDiscovery: true },
  });
  const load = async () => {
    const [models, invoice] = await Promise.all([
      server.transformRequest("/document-models/index.ts"),
      server.transformRequest(invoiceModule),
    ]);
    expect(models).toBeDefined();
    expect(invoice).toBeDefined();
    const digest = models?.code.match(/sha256:[a-f0-9]{64}/)?.[0];
    if (digest) expect(invoice?.code).toContain(digest);
    else expect(invoice?.code).not.toContain("markModelIndexSelector");
    return digest;
  };
  return { load, server, close: () => server.close() };
}

it.each([".env", ".env.local", "both", "linked root"])(
  "restarts once and reloads both stamps after saving %s",
  async (file) => {
    writeFileSync(join(root, ".env"), "VITE_STUDIO_RESTART=before\n");
    const boots: unknown[] = [];
    const project = file === "linked root" ? join(fixture, "linked") : root;
    if (project !== root) symlinkSync(root, project, "junction");
    const { load, server, close } = await studio(
      {
        name: "observe-studio-restarts",
        configureServer(instance) {
          boots.push(instance.config.env.VITE_STUDIO_RESTART);
        },
      },
      project,
    );
    try {
      const before = server.environments.client;
      const old = await load();
      expect(old).toBeDefined();
      if (file === "both" || file === "linked root") {
        writeFileSync(join(root, ".env"), "VITE_STUDIO_RESTART=overridden\n");
        writeFileSync(join(root, ".env.local"), "VITE_STUDIO_RESTART=after\n");
      } else {
        writeFileSync(join(root, file), "VITE_STUDIO_RESTART=after\n");
      }
      await vi.waitFor(() => {
        expect(server.environments.client).not.toBe(before);
        expect(server.config.env.VITE_STUDIO_RESTART).toBe("after");
      }, retry);
      expect(await load()).toBe(old);
      writeFileSync(helper, "export const threshold=93;");
      const updated = await vi.waitFor(async () => {
        const next = await load();
        expect(next).toBeDefined();
        expect(next).not.toBe(old);
        return next;
      }, retry);
      server.environments.client.moduleGraph.invalidateAll();
      expect(await load()).toBe(updated);
      expect(boots).toEqual(["before", "after"]);
    } finally {
      await close();
    }
  },
  testTimeout(3),
);

it.each(["close", "restart"] as const)(
  "shares discovery across simultaneous hot updates and waits for it to stop on Studio %s",
  async (action) => {
    const started = Promise.withResolvers<AbortSignal>();
    const finished = Promise.withResolvers<void>();
    vi.doMock("@powerhousedao/codegen/index-selectors");
    const { prepareLiveIndexSelectorSources } =
      await import("@powerhousedao/codegen/index-selectors");
    const prepared = {
      files: new Map<string, string>(),
      dependencies: new Set([helper]),
    };
    const discover = vi
      .mocked(prepareLiveIndexSelectorSources)
      .mockResolvedValue(prepared)
      .mockResolvedValueOnce(prepared)
      .mockImplementationOnce(async (_root, signal) => {
        if (!signal) throw new Error("Missing cancellation signal");
        started.resolve(signal);
        await finished.promise;
        throw new Error("Discovery stopped");
      });
    let warm = false;
    const { load, server, close } = await studio({
      name: "warm-replacement",
      async configureServer(instance) {
        if (warm)
          await instance.environments.client.pluginContainer.load(entry);
      },
    });
    try {
      await load();
      for (const file of [entry, helper]) server.watcher.emit("change", file);
      const signal = await started.promise;
      warm = true;
      const closing = server[action]();
      await vi.waitFor(() => expect(signal.aborted).toBe(true), retry);
      expect(await Promise.race([closing, setImmediate("waiting")])).toBe(
        "waiting",
      );
      finished.resolve();
      await closing;
      expect(discover).toHaveBeenCalledTimes(action === "restart" ? 3 : 2);
      if (action === "restart") {
        await load();
        expect(discover).toHaveBeenCalledTimes(3);
        const replacement = discover.mock.calls[2][1];
        expect(replacement?.aborted).toBe(false);
        await close();
        expect(replacement?.aborted).toBe(true);
      }
    } finally {
      finished.resolve();
      vi.doUnmock("@powerhousedao/codegen/index-selectors");
      await close();
    }
  },
  testTimeout(1),
);

it.each(["local", "linked"])(
  "reloads both stamps when a %s helper changes",
  async (sourceKind) => {
    if (sourceKind === "linked") {
      const path = join(root, "workspace-rule");
      mkdirSync(path);
      helper = join(path, "index.js");
      writeFileSync(
        join(path, "package.json"),
        '{"name":"rule","version":"1.0.0","type":"module","exports":"./index.js"}',
      );
      writeFileSync(helper, "export const threshold=80;");
      mkdirSync(join(root, "node_modules"));
      symlinkSync(path, join(root, "node_modules/rule"), "junction");
      writeFileSync(model, source.replace("../threshold.js", "rule"));
    }
    const { load, close } = await studio();
    try {
      const old = await load();
      expect(old).toBeDefined();
      writeFileSync(helper, "export const threshold=90;");
      await vi.waitFor(async () => {
        const next = await load();
        expect(next).toBeDefined();
        expect(next).not.toBe(old);
      }, retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it(
  "keeps helper edits live when an overlapping polling server closes",
  async () => {
    const open = () =>
      studio({
        name: "poll-helper",
        config: () => ({
          server: { watch: { usePolling: true, interval: 100 } },
        }),
      });
    const prior = await open();
    let active: Awaited<ReturnType<typeof open>> | undefined;
    try {
      active = await open();
      const { load } = active;
      const before = await load();
      expect(before).toBeDefined();
      expect(await prior.load()).toBe(before);
      for (const { server } of [prior, active])
        await vi.waitFor(() => {
          expect(server.watcher.getWatched()[dirname(helper)]).toContain(
            basename(helper),
          );
        }, retry);
      await prior.close();
      writeFileSync(helper, "export const threshold=91;");
      await vi.waitFor(async () => {
        const next = await load();
        expect(next).toBeDefined();
        expect(next).not.toBe(before);
      }, retry);
    } finally {
      await prior.close();
      await active?.close();
    }
  },
  testTimeout(3),
);

function delayedWatcher(): Plugin {
  return {
    name: "delayed-file-events",
    config: () => ({
      server: { watch: { usePolling: true, interval: 120_000 } },
    }),
  };
}

function useCustomModelsDir() {
  const custom = join(root, "models");
  mkdirSync(custom);
  for (const name of ["invoice", "meta.ts", "threshold.ts"])
    renameSync(join(root, "document-models", name), join(custom, name));
  model = join(custom, "invoice/index.ts");
  helper = join(custom, "threshold.ts");
  writeFileSync(
    join(root, "powerhouse.config.json"),
    '{"documentModelsDir":"./models"}',
  );
  writeFileSync(entry, barrel.replace("./invoice/", "../models/invoice/"));
  return "/models/invoice/index.ts";
}

it.each(["normal", "slow"])(
  "adds the first selector and removes the last with a %s Studio watcher",
  async (watcher) => {
    const plainBarrel = barrel.split("\n")[0];
    const plainModel = base + "}));";
    writeFileSync(entry, plainBarrel);
    writeFileSync(model, plainModel);
    const { load, close } = await studio(
      watcher === "normal" ? undefined : delayedWatcher(),
    );
    try {
      expect(await load()).toBeUndefined();
      writeFileSync(model, source);
      writeFileSync(entry, barrel);
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
      writeFileSync(model, plainModel);
      writeFileSync(entry, plainBarrel);
      await vi.waitFor(async () => expect(await load()).toBeUndefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it.each([
  "restored",
  "initially plain",
  "custom directory",
  "re-export",
  "delayed watcher",
])(
  "binds the first selector with an unchanged barrel (%s)",
  async (scenario) => {
    let module = "/document-models/invoice/index.ts";
    if (scenario === "custom directory") module = useCustomModelsDir();
    if (scenario === "re-export") {
      writeFileSync(model, 'export {invoice} from "./declaration.js";');
      model = join(dirname(model), "declaration.ts");
      writeFileSync(model, source);
      module = "/document-models/invoice/declaration.ts";
    }
    const plain = base + "}));";
    if (scenario === "initially plain") writeFileSync(model, plain);
    const { load, close } = await studio(
      scenario === "delayed watcher" ? delayedWatcher() : undefined,
      root,
      module,
    );
    try {
      const before = await load();
      if (scenario === "initially plain") expect(before).toBeUndefined();
      else {
        expect(before).toBeDefined();
        writeFileSync(model, plain);
        await vi.waitFor(
          async () => expect(await load()).toBeUndefined(),
          retry,
        );
      }
      writeFileSync(
        model,
        source
          .replace("revision:1", "revision:2")
          .replace("score>threshold", "score>=threshold"),
      );
      await vi.waitFor(async () => {
        const current = await load();
        expect(current).toBeDefined();
        expect(current).not.toBe(before);
      }, retry);
    } finally {
      await close();
    }
  },
  testTimeout(3),
);

it(
  "matches the on-disk project case on a case-insensitive volume",
  async ({ skip }) => {
    const project = join(fixture, "PROJECT");
    if (!existsSync(project)) return skip("Volume is case-sensitive");
    const { load, close } = await studio(undefined, project);
    try {
      expect(await load()).toBeDefined();
    } finally {
      await close();
    }
  },
  testTimeout(1),
);

it.each(["/badge.svg", "../module.wasm?init"])(
  "binds a selector beside Vite import %s",
  async (specifier) => {
    mkdirSync(join(root, "public"));
    writeFileSync(join(root, "public/badge.svg"), "<svg/>");
    writeFileSync(
      join(root, "document-models/module.wasm"),
      new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]),
    );
    writeFileSync(model, `import "${specifier}";\n${source}`);
    const { load, close } = await studio();
    try {
      expect(await load()).toBeDefined();
    } finally {
      await close();
    }
  },
  testTimeout(1),
);

it(
  "picks up an edit after the first model read and before the discovery child exits",
  async () => {
    // The runner waits for child shutdown before accepting its discovery reply.
    writeFileSync(
      model,
      [
        base + "}));",
        'import {writeFileSync} from "node:fs";',
        `process.once("exit",()=>writeFileSync(${JSON.stringify(model)},${JSON.stringify(source)}));`,
      ].join("\n"),
    );
    const { load, close } = await studio(delayedWatcher());
    try {
      await load();
      expect(readFileSync(model, "utf8")).toBe(source);
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it.each(["file", "directory", "delayed"])(
  "restores a deleted model without requiring a barrel edit (%s)",
  async (scenario) => {
    const { load, server, close } = await studio(
      scenario === "delayed" ? delayedWatcher() : undefined,
    );
    try {
      const before = await load();
      expect(before).toBeDefined();
      if (scenario === "directory") rmSync(dirname(model), { recursive: true });
      else rmSync(model);
      await vi.waitFor(async () => {
        const result =
          await server.environments.client.pluginContainer.load(entry);
        expect(JSON.stringify(result)).not.toContain(before!);
      }, retry);
      mkdirSync(dirname(model), { recursive: true });
      writeFileSync(
        model,
        source
          .replace("revision:1", "revision:2")
          .replace("score>threshold", "score>=threshold"),
      );
      await vi.waitFor(async () => {
        const after = await load();
        expect(after).toBeDefined();
        expect(after).not.toBe(before);
      }, retry);
    } finally {
      await close();
    }
  },
  testTimeout(3),
);

it.each(["file", "directory", "custom directory"])(
  "binds a model missing at Studio startup without a barrel edit (%s)",
  async (scenario) => {
    const custom = scenario === "custom directory";
    const module = custom ? useCustomModelsDir() : undefined;
    if (scenario === "file") rmSync(model);
    else rmSync(dirname(model), { recursive: true });
    const { server, load, close } = await studio(
      custom ? delayedWatcher() : undefined,
      root,
      module,
    );
    try {
      // Go through Vite's resolver so it also sees the failed import.
      await expect(
        server.transformRequest("/document-models/index.ts"),
      ).rejects.toThrow(/invoice\/index/);
      mkdirSync(dirname(model), { recursive: true });
      writeFileSync(model, source);
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it.each(["alias", "imports", "folder first", "relative"])(
  "restores a missing import in an unloaded directory with delayed events (%s)",
  async (scenario) => {
    const target = join(root, "shared/helpers/rates.ts");
    const request =
      scenario === "alias"
        ? "@/shared/helpers/rates"
        : scenario === "imports"
          ? "#rate"
          : "../../shared/helpers/rates.js";
    if (scenario === "alias")
      writeFileSync(
        join(root, "tsconfig.json"),
        JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }),
      );
    if (scenario === "imports")
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({
          name: "studio-invoice",
          version: "1.0.0",
          type: "module",
          imports: { "#rate": "./shared/helpers/rates.ts" },
        }),
      );
    if (scenario !== "folder first")
      mkdirSync(dirname(target), { recursive: true });
    writeFileSync(model, `import "${request}";\n${source}`);
    const { load, close } = await studio(delayedWatcher());
    try {
      await expect(load()).rejects.toThrow(/PH-IMPORT-FAILED/);
      if (scenario === "folder first") {
        mkdirSync(dirname(target), { recursive: true });
        await delay(2400);
      }
      writeFileSync(target, "export const rate=12;");
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(3),
);

it.each([
  { parent: "", file: "tsconfig.json", missing: false },
  { parent: "./base.json", file: "base.json", missing: false },
  { parent: "./base.json", file: "base.json", missing: true },
  { parent: "./base", file: "base.json", missing: true },
  { parent: "./base", file: "base", missing: true },
  {
    parent: "@acme/missing-base",
    file: "node_modules/@acme/missing-base/tsconfig.json",
    missing: true,
  },
  {
    parent: "@acme/config/paths.json",
    file: "node_modules/@acme/config/paths.json",
    missing: true,
  },
  {
    parent: "@acme/tsconfig/base.json",
    file: "node_modules/@acme/tsconfig/base.json",
    missing: false,
  },
  {
    parent: "@acme/tsconfig/linked.json",
    file: "configs/linked.json",
    missing: false,
  },
])(
  "picks up a tsconfig repair with delayed events ($file, extends '$parent', missing $missing)",
  async ({ parent, file, missing }) => {
    if (parent)
      writeFileSync(
        join(root, "tsconfig.json"),
        JSON.stringify({ extends: parent }),
      );
    const config = join(root, file);
    if (!missing && parent.startsWith("@acme/")) {
      const installed = join(root, "node_modules/@acme/tsconfig");
      mkdirSync(dirname(installed), { recursive: true });
      mkdirSync(dirname(config), { recursive: true });
      if (dirname(config) !== installed)
        symlinkSync(dirname(config), installed, "junction");
      writeFileSync(
        join(installed, "package.json"),
        '{"name":"@acme/tsconfig","version":"1.0.0"}',
      );
    }
    if (!missing) writeFileSync(config, '{"compilerOptions":{}}');
    writeFileSync(model, 'import "rates/list";\n' + source);
    const { server, load, close } = await studio(delayedWatcher());
    try {
      const before = server.environments.client;
      await expect(load()).rejects.toThrow(
        missing ? /Tsconfig not found/ : /PH-IMPORT-FAILED/,
      );
      if (missing && parent.startsWith("@acme/")) {
        mkdirSync(dirname(config), { recursive: true });
        writeFileSync(
          join(dirname(config), "package.json"),
          JSON.stringify({
            name: parent.split("/").slice(0, 2).join("/"),
            version: "1.0.0",
          }),
        );
      }
      writeFileSync(
        config,
        JSON.stringify({
          compilerOptions: {
            paths: {
              "rates/list": [
                join(root, "document-models/meta.ts").replaceAll("\\", "/"),
              ],
            },
          },
        }),
      );
      await vi.waitFor(
        () => expect(server.environments.client === before).toBe(false),
        retry,
      );
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it(
  "picks up an edit to a model whose failed child exited without a reply",
  async () => {
    writeFileSync(model, "process.exit(2);\n" + source);
    const { load, close } = await studio(delayedWatcher());
    try {
      await expect(load()).rejects.toThrow(/discovery exited/);
      writeFileSync(model, source);
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it(
  "does not miss a missing import restored by an exiting discovery",
  async () => {
    const target = join(root, "document-models/added.ts");
    writeFileSync(
      model,
      [
        'import {writeFileSync,existsSync} from "node:fs";',
        `process.once("exit",()=>{const f=${JSON.stringify(target)};if(!existsSync(f))writeFileSync(f,"export const x=43");});`,
        'await import("../added.js");',
        source,
      ].join("\n"),
    );
    const { load, close } = await studio(delayedWatcher());
    try {
      await expect(load()).rejects.toThrow(/PH-IMPORT-FAILED/);
      expect(existsSync(target)).toBe(true);
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it.each([
  ["nonportable", "default"],
  ["syntax", "default"],
  ["missing", "default"],
  ["nonportable", "custom"],
  ["syntax", "custom"],
  ["missing", "custom"],
])(
  "detects a repaired helper with delayed file events (%s, %s directory)",
  async (issue, directory) => {
    const module =
      directory === "custom"
        ? useCustomModelsDir()
        : "/document-models/invoice/index.ts";
    if (issue === "missing") rmSync(helper);
    else
      writeFileSync(
        helper,
        issue === "syntax"
          ? "export const threshold=;"
          : "export const threshold=Date.now();",
      );
    const { load, server, close } = await studio(
      delayedWatcher(),
      root,
      module,
    );
    try {
      const problem =
        issue === "nonportable" ? /PH-DM-INDEX-SELECTOR/ : /PH-IMPORT-FAILED/;
      await expect(load()).rejects.toThrow(problem);
      // Don't let Vite cache an unstamped model while the barrel is broken.
      await expect(server.transformRequest(module)).rejects.toThrow(problem);
      writeFileSync(helper, "export const threshold=52;");
      await vi.waitFor(async () => expect(await load()).toBeDefined(), retry);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it(
  "ignores unrelated edits and shares overlapping repair events across Studio environments",
  async () => {
    const log = join(fixture, "discoveries");
    const editor = join(root, "editor.ts");
    writeFileSync(editor, "export {};");
    writeFileSync(
      model,
      'import {appendFileSync} from "node:fs";\n' +
        `appendFileSync(${JSON.stringify(log)},"x");\n` +
        source,
    );
    writeFileSync(helper, "export const threshold=Date.now();");
    const edits: string[] = [];
    const { server, load, close } = await studio({
      ...delayedWatcher(),
      hotUpdate(ctx) {
        if (this.environment.name === "ssr") edits.push(basename(ctx.file));
      },
    });
    try {
      await expect(load()).rejects.toThrow(/PH-DM-INDEX-SELECTOR/);
      server.watcher.emit("change", editor);
      await vi.waitFor(() => expect(edits).toContain("editor.ts"), retry);
      expect(readFileSync(log, "utf8")).toBe("x");
      writeFileSync(helper, "export const threshold=52;");
      for (const file of [helper, editor]) server.watcher.emit("change", file);
      await vi.waitFor(() => expect(edits).toContain("threshold.ts"), retry);
      expect(await load()).toBeDefined();
      expect(readFileSync(log, "utf8")).toBe("xx");
    } finally {
      await close();
    }
  },
  testTimeout(3),
);

it(
  "recovers after an invalid edit without caching old selector output",
  async () => {
    const { load, close } = await studio();
    try {
      const previous = await load();
      expect(previous).toBeDefined();
      writeFileSync(helper, "export const threshold=Date.now();");
      await vi.waitFor(async () => {
        await expect(load()).rejects.toThrow(/PH-DM-INDEX-SELECTOR/);
      }, retry);
      writeFileSync(helper, "export const threshold=61;");
      await vi.waitFor(async () => {
        const next = await load();
        expect(next).toBeDefined();
        expect(next).not.toBe(previous);
      }, retry);
    } finally {
      await close();
    }
  },
  testTimeout(3),
);

it(
  "never pairs a fresh barrel with an unstamped declaration during the first build",
  async () => {
    writeFileSync(entry, barrel.split("\n")[0]);
    const { load, server, close } = await studio();
    try {
      expect(await load()).toBeUndefined();
      const graph = server.environments.client.moduleGraph;
      const models = await graph.getModuleByUrl("/document-models/index.ts");
      expect(models?.transformResult).toBeTruthy();
      // The first transform can finish before Vite has discovered the barrel.
      await vi.waitFor(() => {
        expect(server.watcher.getWatched()[dirname(entry)]).toContain(
          basename(entry),
        );
      }, retry);
      writeFileSync(entry, barrel);
      await vi.waitFor(() => expect(models?.transformResult).toBeNull(), retry);
      expect(await load()).toBeDefined();
    } finally {
      await close();
    }
  },
  testTimeout(1),
);

it(
  "keeps unrelated Studio modules loadable during a broken edit",
  async () => {
    writeFileSync(join(root, "other.ts"), "export const title = 'unrelated';");
    writeFileSync(helper, "export const threshold=Date.now();");
    const { load, server, close } = await studio();
    try {
      await expect(load()).rejects.toThrow(/PH-DM-INDEX-SELECTOR/);
      const other = await server.transformRequest("/other.ts");
      expect(other?.code).toContain("unrelated");
    } finally {
      await close();
    }
  },
  testTimeout(1),
);

it(
  "binds the same program when a helper forwards index.compute",
  async () => {
    const direct = await buildPage();
    if (!("output" in direct)) throw new Error("Expected one build result");
    const expected = checkStamps(chunkCode(direct.output));
    const forwarded = source
      .replace(
        "risk:index.compute(",
        "risk:((compute:typeof index.compute)=>compute(",
      )
      .replace("}),\n})}));", "}))(index.compute),\n})}));");
    expect(forwarded).toContain("))(index.compute)");
    writeFileSync(model, forwarded);
    const { load, close } = await studio();
    try {
      expect(await load()).toBe(expected);
      expect(readFileSync(model, "utf8")).toBe(forwarded);
    } finally {
      await close();
    }
  },
  testTimeout(2),
);

it(
  "refuses a discovered selector with no statically resolvable function",
  async () => {
    writeFileSync(
      model,
      source.replace(
        'select:({score})=>[score>threshold?"HIGHER":"LOW"]',
        'select:(({score}:{score:number})=>[score>threshold?"HIGHER":"LOW"] as const).bind(null)',
      ),
    );
    const { load, close } = await studio();
    try {
      await expect(load()).rejects.toThrow(
        /PH-DM-INDEX-REFERENCE: .*could not be statically resolved/,
      );
    } finally {
      await close();
    }
  },
  testTimeout(1),
);
