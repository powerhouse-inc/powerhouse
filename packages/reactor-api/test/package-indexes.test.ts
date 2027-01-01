import {
  DocumentModelRegistry,
  type ModelIndexPackage,
} from "@powerhousedao/reactor";
import {
  defineDocumentModel,
  defineIndex,
  materialize,
  ph,
  sealIndexSelectorProgram,
} from "document-model";
import { getCodegenStatusRegistry } from "@powerhousedao/shared/processors";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createServer } from "vite";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  startViteServer,
  VitePackageLoader,
} from "../src/packages/vite-loader.mjs";
import { extractDocumentModelEntry } from "../src/packages/document-model-detection.js";
import { HttpPackageLoader } from "../src/packages/http-loader.js";
import {
  PackageManager,
  getUniqueDocumentModels,
} from "../src/packages/package-manager.js";
import { setupEventListeners } from "../src/packages/package-listeners.js";
import type {
  DocumentModelEntry,
  IPackageLoader,
  ISubscribablePackageLoader,
  PackageManagerResult,
} from "../src/packages/types.js";
import { makeHarness } from "./utils/graphql-manager-harness.js";

const model = defineDocumentModel({
  name: "Ticket",
  id: "test/ticket",
  version: 1,
  description: "",
  extension: "ticket",
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("TicketState", {
        fields: {
          title: ph.String({ required: true }),
          notes: ph.String({ required: true }),
        },
      }),
      initialValue: { title: "", notes: "" },
    },
  },
});
const Ticket = materialize(
  model.version({
    modules: [],
    indexes: ({ doc, index }) => ({ byTitle: index(doc.state.global.title) }),
  }),
);
const owner = "@test/tickets";
const restrictions = (column: string): ModelIndexPackage => ({
  packageName: owner,
  indexRestrictions: [
    {
      documentType: "test/ticket",
      version: 1,
      deny: [["state", "global", column]],
    },
  ],
});

function selectors(
  toolchain: string,
  value = true,
  revision = 1,
): DocumentModelEntry {
  return extractDocumentModelEntry(owner, {
    Ticket,
    indexSelectorPrograms: [
      sealIndexSelectorProgram({
        id: ["test/ticket", 1, "risk", "select"],
        revision,
        toolchain,
        body: ["array", [["literal", value]]],
      }),
    ],
  });
}

function loader(
  loadDocumentModelEntry: (pkg: string) => Promise<DocumentModelEntry>,
): IPackageLoader {
  return {
    name: "tickets",
    loadDocumentModelEntry,
    loadDocumentModels: () => {
      throw new Error("A package entry must be evaluated once.");
    },
    loadSubgraphs: () => Promise.resolve([]),
    loadProcessors: () => Promise.resolve(null),
    loadPieces: () => Promise.resolve([]),
  };
}

function listen(
  manager: PackageManager,
  registry: DocumentModelRegistry,
  initial: PackageManagerResult,
  unregisterFactory = (_name: string) => Promise.resolve(),
) {
  const { manager: graphql } = makeHarness();
  vi.spyOn(graphql, "regenerateDocumentModelSubgraphs").mockResolvedValue(
    undefined,
  );
  vi.spyOn(graphql, "applyPackageSubgraphs").mockResolvedValue(undefined);
  setupEventListeners(
    manager,
    graphql,
    {
      registerFactory: () =>
        Promise.reject(new Error("Unexpected registration")),
      unregisterFactory,
    },
    () => {
      throw new Error("Unexpected processor");
    },
    registry,
    { initial },
  );
  return async () => {
    manager.dispose();
    await graphql.shutdown();
  };
}

const byTitle = defineIndex({
  name: "list",
  sources: { ticket: Ticket },
  query: ({ db }) => db.selectFrom("ticket").select("ticket.title"),
  key: ["title"],
});
const byNotes = defineIndex({
  name: "list",
  sources: { ticket: Ticket },
  query: ({ db }) => db.selectFrom("ticket").select("ticket.notes"),
  key: ["notes"],
});

describe("Vite index packages", () => {
  async function project(source: string, { silent = false } = {}) {
    const root = await realpath(await mkdtemp(join(tmpdir(), "vite-index-")));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        name: owner,
        type: "module",
        imports: { "#lib/*": "./lib/*.ts" },
      }),
    );
    await writeFile(
      join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { paths: { "@lib/*": ["./lib/*"] } } }),
    );
    await mkdir(join(root, "document-models"));
    await mkdir(join(root, "indexes"));
    await mkdir(join(root, "processors"));
    await writeFile(
      join(root, "processors/index.ts"),
      "export function processorFactory() {return 1;}",
    );
    const file = join(root, "indexes/index.ts");
    const save = (plan: typeof byTitle | typeof byNotes) =>
      writeFile(file, "export const list = " + JSON.stringify(plan));
    await save(byTitle);
    await writeFile(join(root, "document-models/index.ts"), source);
    // unwatch(root) can still deliver events on Windows. Null creates
    // Vite's EventEmitter without starting a native file watcher.
    const vite = silent
      ? await createServer({
          root,
          configFile: false,
          appType: "custom",
          server: { middlewareMode: true, hmr: false, ws: false, watch: null },
          resolve: { alias: { [owner]: root }, tsconfigPaths: true },
          optimizeDeps: { noDiscovery: true, entries: [], include: [] },
        })
      : await startViteServer(root);
    onTestFinished(() => vite.close());
    const loader = VitePackageLoader.build(vite);
    return { root, loader, save, file, vite };
  }

  it("loads a namespace re-export and preserves the declared plan", async () => {
    const { loader } = await project(
      'export * as indexes from "../indexes/index.js";',
    );
    const entry = await loader.loadDocumentModelEntry(owner);
    expect(entry.indexPackage?.indexes?.list.planDigest).toBe(
      byTitle.planDigest,
    );
  }, 30000);

  it.each(["", '[Symbol.toStringTag]: "Module",'])(
    "rejects a getter in an ordinary export map even with a module tag %s",
    async (tag) => {
      const { loader } = await project(
        "export const indexes = {" +
          tag +
          'get list(){ throw new Error("unreachable"); }};',
      );
      await expect(loader.loadDocumentModelEntry(owner)).rejects.toThrow(
        tag ? "must not have symbol keys" : "must be a data property",
      );
    },
    30000,
  );

  it("replaces the path and package name together after one edit", async () => {
    const { root, loader, save } = await project(
      'import {list} from "../indexes/index.js"; export const indexes = {list};',
    );
    const reportError = vi.fn();
    const manager = new PackageManager([loader], {
      modelsOnly: [root, owner],
      reportError,
    });
    onTestFinished(() => manager.dispose());
    await manager.init();
    const registry = new DocumentModelRegistry();
    let prior: ModelIndexPackage[] = [];
    manager.bindIndexPackages((next) => {
      registry.replaceIndexPackages(prior, next);
      prior = next;
    });
    const digests = () =>
      manager.getIndexPackages().map((pkg) => pkg.indexes?.list.planDigest);
    expect(digests()).toEqual([byTitle.planDigest, byTitle.planDigest]);
    await save(byNotes);
    await vi.waitFor(
      () => expect(digests()).toEqual([byNotes.planDigest, byNotes.planDigest]),
      {
        timeout: 8000,
      },
    );
    expect(reportError).not.toHaveBeenCalled();
  }, 30000);

  it("reads one snapshot for a path and its alias even if an edit arrives during initial discovery", async () => {
    const { root, loader, file, save, vite } = await project(
      'export * as indexes from "../indexes/index.js";',
    );
    const original = loader.loadDocumentModelEntry.bind(loader);
    vi.spyOn(loader, "loadDocumentModelEntry").mockImplementationOnce(
      async (id) => {
        const entry = await original(id);
        const changed = vi.fn<(path: string) => void>();
        vite.watcher.on("change", changed);
        try {
          await save(byNotes);
          await vi.waitFor(
            () =>
              expect(
                changed.mock.calls.some(([path]) => resolve(path) === file),
              ).toBe(true),
            { timeout: 6000 },
          );
        } finally {
          vite.watcher.off("change", changed);
        }
        return entry;
      },
    );
    const manager = new PackageManager([loader], { modelsOnly: [root, owner] });
    onTestFinished(() => manager.dispose());
    const installed = await manager.init();
    const snapshots = installed.indexPackages.map(
      (p) => p.indexes?.list.planDigest,
    );
    expect(snapshots).toEqual([byTitle.planDigest, byTitle.planDigest]);
    const registry = new DocumentModelRegistry();
    registry.registerIndexPackages(...installed.indexPackages);
    const dispose = listen(manager, registry, installed);
    onTestFinished(dispose);
    await vi.waitFor(
      () =>
        expect(
          registry.getIndexPackages()[0]?.indexes?.list.planDigest,
        ).toEqual(byNotes.planDigest),
      { timeout: 8000 },
    );
    expect(
      manager.getIndexPackages().map((p) => p.indexes?.list.planDigest),
    ).toEqual([byNotes.planDigest, byNotes.planDigest]);
  }, 30000);

  it("reloads changed source after removal and a later recreation", async () => {
    const { root, loader, file, save } = await project(
      'export {indexes} from "./delegated.js";',
    );
    await writeFile(
      join(root, "document-models/delegated.ts"),
      'import {list} from "../indexes/index.js"; export const indexes = {list};',
    );
    const manager = new PackageManager([loader], { modelsOnly: [root] });
    onTestFinished(() => manager.dispose());
    await manager.init();
    const digest = () =>
      manager.getIndexPackages()[0]?.indexes?.list.planDigest;
    expect(digest()).toBe(byTitle.planDigest);
    const registry = getCodegenStatusRegistry();
    const failure = () =>
      registry
        .loadFailures()
        .find(
          (item) => item.package === root && item.kind === "document models",
        );
    onTestFinished(() => registry.reportLoad(root, "document models"));
    await rm(file);
    await vi.waitFor(() => expect(failure()).toBeDefined(), { timeout: 8000 });
    expect(digest()).toBe(byTitle.planDigest);
    await save(byNotes);
    await vi.waitFor(() => expect(digest()).toBe(byNotes.planDigest), {
      timeout: 8000,
    });
    expect(failure()).toBeUndefined();
  }, 30000);

  it("recovers a deleted index source when the creation event is lost", async () => {
    const { root, vite, loader, file, save } = await project(
      'export * as indexes from "../indexes/index.js";',
      { silent: true },
    );
    const manager = new PackageManager([loader], { modelsOnly: [root] });
    onTestFinished(() => manager.dispose());
    await manager.init();
    const digest = () =>
      manager.getIndexPackages()[0]?.indexes?.list.planDigest;
    const registry = getCodegenStatusRegistry();
    const failed = () =>
      registry
        .loadFailures()
        .some(
          (item) => item.package === root && item.kind === "document models",
        );
    onTestFinished(() => registry.reportLoad(root, "document models"));
    // Deliver only the removal, independent of platform event coalescing.
    expect(vite.config.server.watch).toBeNull();
    await rm(file);
    vite.watcher.emit("unlink", file);
    await vi.waitFor(() => expect(failed()).toBe(true), { timeout: 8000 });
    expect(digest()).toBe(byTitle.planDigest);
    await save(byNotes);
    await vi.waitFor(() => expect(digest()).toBe(byNotes.planDigest), {
      timeout: 8000,
    });
    expect(failed()).toBe(false);
  }, 30000);

  it("detects the first entry even if the watcher misses its parent directory", async () => {
    const { root, vite, loader } = await project("export {};", {
      silent: true,
    });
    const file = join(root, "scalars", "index.ts");
    expect(await loader.loadScalars(owner)).toEqual([]);
    expect(vite.config.server.watch).toBeNull();
    const changed = vi.fn();
    onTestFinished(loader.onScalarsChange(owner, changed));
    await mkdir(join(root, "scalars"));
    await writeFile(file, "export {};");
    await vi.waitFor(() => expect(changed).toHaveBeenCalledWith([]), {
      timeout: 4000,
    });
  }, 30000);

  it("recovers silent edits and entry replacement from the local module graph", async () => {
    const { root, vite, loader, save } = await project(
      'export * as indexes from "../indexes/index.js";',
      { silent: true },
    );
    const { indexPackage } = await loader.loadDocumentModelEntry(owner);
    expect(indexPackage?.indexes?.list.planDigest).toBe(byTitle.planDigest);
    const first = await loader.loadProcessors(owner);
    expect(first).toBeTypeOf("function");
    const models = vi.fn();
    const processors = vi.fn();
    onTestFinished(loader.onDocumentModelsChange(owner, models));
    onTestFinished(loader.onProcessorsChange(owner, processors));
    expect(vite.config.server.watch).toBeNull();
    const file = join(root, "processors/index.ts");
    await rm(file);
    await save(byNotes);
    await vi.waitFor(
      () => {
        expect(processors).toHaveBeenLastCalledWith(null);
        expect(models).toHaveBeenCalled();
      },
      { timeout: 8000 },
    );
    expect(
      (await loader.loadDocumentModelEntry(owner)).indexPackage?.indexes?.list
        .planDigest,
    ).toBe(byNotes.planDigest);
    await writeFile(file, "export function processorFactory() {return 2;}");
    await vi.waitFor(
      () => expect(processors).toHaveBeenLastCalledWith(expect.any(Function)),
      { timeout: 8000 },
    );
    expect(await loader.loadProcessors(owner)).not.toBe(first);
  }, 30000);

  it("invalidates the spelling Vite used on a case-insensitive volume", async ({
    skip,
  }) => {
    const { root, loader, save } = await project(
      'export * as indexes from "../Indexes/index.js";',
    );
    if (
      !(await realpath(join(root, "Indexes/index.ts")).catch(() => undefined))
    )
      return skip();
    const manager = new PackageManager([loader], { modelsOnly: [root] });
    onTestFinished(() => manager.dispose());
    await manager.init();
    const digest = () =>
      manager.getIndexPackages()[0]?.indexes?.list.planDigest;
    expect(digest()).toBe(byTitle.planDigest);
    await save(byNotes);
    await vi.waitFor(() => expect(digest()).toBe(byNotes.planDigest), {
      timeout: 8000,
    });
  }, 15000);

  it("reconciles a save during the first load before listeners are attached", async () => {
    const { vite, loader, save } = await project(
      'export * as indexes from "../indexes/index.js";',
      { silent: true },
    );
    const load = vite.ssrLoadModule.bind(vite);
    vi.spyOn(vite, "ssrLoadModule").mockImplementationOnce(async (...args) => {
      const namespace = await load(...args);
      await save(byNotes);
      return namespace;
    });
    const first = await loader.loadDocumentModelEntry(owner);
    expect(first.indexPackage?.indexes?.list.planDigest).toBe(
      byTitle.planDigest,
    );
    const changed = vi.fn();
    onTestFinished(loader.onDocumentModelsChange(owner, changed));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce(), {
      timeout: 5000,
    });
    const next = await loader.loadDocumentModelEntry(owner);
    expect(next.indexPackage?.indexes?.list.planDigest).toBe(
      byNotes.planDigest,
    );
  }, 15000);

  it("reloads a processor invalidated by Vite before the first subscription", async () => {
    const { vite, loader, root, file, save } = await project("export {};");
    await writeFile(
      join(root, "processors/index.ts"),
      'import { list } from "../indexes/index.js"; export const processorFactory = Object.assign(() => [], { planDigest: list.planDigest });',
    );
    const load = vite.ssrLoadModule.bind(vite);
    vi.spyOn(vite, "ssrLoadModule").mockImplementationOnce(async (...args) => {
      const namespace = await load(...args);
      await save(byNotes);
      // Deliver the native invalidation before the loader records this graph.
      vite.environments.ssr.moduleGraph.onFileChange(
        file.replaceAll("\\", "/"),
      );
      return namespace;
    });
    expect(await loader.loadProcessors(owner)).toHaveProperty(
      "planDigest",
      byTitle.planDigest,
    );
    const changed = vi.fn();
    onTestFinished(loader.onProcessorsChange(owner, changed));
    await vi.waitFor(
      () =>
        expect(changed.mock.lastCall?.[0]).toHaveProperty(
          "planDigest",
          byNotes.planDigest,
        ),
      { timeout: 6000 },
    );
  }, 15000);

  it("observes a syntax repair before a failed entry load returns", async () => {
    const { root, vite, loader } = await project("export {};", {
      silent: true,
    });
    const file = join(root, "processors/index.ts");
    await writeFile(file, "export const processorFactory = ;");
    const load = vite.ssrLoadModule.bind(vite);
    vi.spyOn(vite, "ssrLoadModule").mockImplementationOnce(async (...args) => {
      try {
        return await load(...args);
      } catch (error) {
        await writeFile(file, "export const processorFactory = () => [];");
        throw error;
      }
    });
    await expect(loader.loadProcessors(owner)).rejects.toThrow(
      "Failed to load",
    );
    const changed = vi.fn();
    onTestFinished(loader.onProcessorsChange(owner, changed));
    await vi.waitFor(
      () => expect(changed.mock.lastCall?.[0]).toBeTypeOf("function"),
      { timeout: 6000 },
    );
  }, 15000);

  it("stops reconciling after a middleware server with watch disabled closes", async () => {
    const { vite, loader, save } = await project(
      'export * as indexes from "../indexes/index.js";',
      { silent: true },
    );
    await loader.loadDocumentModelEntry(owner);
    const changed = vi.fn();
    onTestFinished(loader.onDocumentModelsChange(owner, changed));
    const emit = vi.spyOn(vite.watcher, "emit");
    await vite.close();
    emit.mockClear();
    await save(byNotes);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(emit).not.toHaveBeenCalledWith("change", expect.any(String));
    expect(changed).not.toHaveBeenCalled();
  }, 15000);

  it.each(
    [false, true].flatMap((silent) =>
      ["../lib/plans.js", "@lib/plans", "#lib/plans"].map((specifier) => ({
        silent,
        specifier,
      })),
    ),
  )(
    "follows a failed import through $specifier and its next edit (silent $silent)",
    async ({ silent, specifier }) => {
      const { root, loader } = await project(
        'export * as indexes from "../indexes/index.js";',
        { silent },
      );
      const manager = new PackageManager([loader], { modelsOnly: [root] });
      onTestFinished(() => manager.dispose());
      await manager.init();
      const registry = getCodegenStatusRegistry();
      onTestFinished(() => registry.reportLoad(root, "document models"));
      const failed = () =>
        registry
          .loadFailures()
          .some(
            (item) => item.package === root && item.kind === "document models",
          );
      const digest = () =>
        manager.getIndexPackages()[0]?.indexes?.list.planDigest;
      expect(digest()).toBe(byTitle.planDigest);
      await writeFile(
        join(root, "document-models/index.ts"),
        `export * as indexes from "${specifier}";`,
      );
      await vi.waitFor(() => expect(failed()).toBe(true), { timeout: 8000 });
      expect(digest()).toBe(byTitle.planDigest);
      await mkdir(join(root, "lib"));
      await writeFile(
        join(root, "lib/plans.ts"),
        "export const list = " + JSON.stringify(byNotes),
      );
      await vi.waitFor(() => expect(digest()).toBe(byNotes.planDigest), {
        timeout: 8000,
      });
      expect(failed()).toBe(false);
      await writeFile(
        join(root, "lib/plans.ts"),
        "export const list = " + JSON.stringify(byTitle),
      );
      await vi.waitFor(() => expect(digest()).toBe(byTitle.planDigest), {
        timeout: 8000,
      });
    },
    30000,
  );

  it.each(["missing", "broken"])(
    "observes the first repair of a %s nested import without native events",
    async (mode) => {
      const { root, loader } = await project(
        'export * as indexes from "../lib/first.js";',
        { silent: true },
      );
      await mkdir(join(root, "lib"));
      await writeFile(
        join(root, "lib/first.ts"),
        'export { list } from "./plans.js";',
      );
      const plan = join(root, "lib/plans.ts");
      if (mode === "broken") await writeFile(plan, "export const list = {");
      await expect(loader.loadDocumentModelEntry(owner)).rejects.toThrow(
        "Failed to load",
      );
      const changed = vi.fn();
      onTestFinished(loader.onDocumentModelsChange(owner, changed));
      onTestFinished(() =>
        getCodegenStatusRegistry().reportLoad(owner, "document models"),
      );
      await writeFile(plan, "export const list = " + JSON.stringify(byNotes));
      await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce(), {
        timeout: 5000,
      });
      const entry = await loader.loadDocumentModelEntry(owner);
      expect(entry.indexPackage?.indexes?.list.planDigest).toBe(
        byNotes.planDigest,
      );
    },
    20000,
  );

  it.each([
    ["self", owner + "/lib/plans.js", "plans.ts"],
    ["root", "/lib/plans.js", "plans.ts"],
    ["directory", "../lib/plans", "plans/index.ts"],
  ])(
    "finds a missing %s import",
    async (_kind, source, file) => {
      const { root, loader } = await project(
        "export * as indexes from " + JSON.stringify(source) + ";",
        { silent: true },
      );
      await expect(loader.loadDocumentModelEntry(owner)).rejects.toThrow(
        "Failed to load",
      );
      const changed = vi.fn();
      onTestFinished(loader.onDocumentModelsChange(owner, changed));
      onTestFinished(() =>
        getCodegenStatusRegistry().reportLoad(owner, "document models"),
      );
      const plan = join(root, "lib", file);
      await mkdir(dirname(plan), { recursive: true });
      await writeFile(plan, "export const list = " + JSON.stringify(byNotes));
      await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce(), {
        timeout: 5000,
      });
      expect(
        (await loader.loadDocumentModelEntry(owner)).indexPackage?.indexes?.list
          .planDigest,
      ).toBe(byNotes.planDigest);
    },
    20000,
  );

  it("continues watching imports after the last subscriber is replaced", async () => {
    const { root, loader } = await project(
      'export * as indexes from "../lib/plans.js";',
      { silent: true },
    );
    await mkdir(join(root, "lib"));
    const plan = join(root, "lib/plans.ts");
    await writeFile(plan, "export const list = " + JSON.stringify(byTitle));
    const previous = vi.fn();
    const stop = loader.onDocumentModelsChange(owner, previous);
    await loader.loadDocumentModelEntry(owner);
    stop();
    const next = vi.fn();
    onTestFinished(loader.onDocumentModelsChange(owner, next));
    await writeFile(plan, "export const list = " + JSON.stringify(byNotes));
    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce(), {
      timeout: 5000,
    });
    expect(previous).not.toHaveBeenCalled();
    const entry = await loader.loadDocumentModelEntry(owner);
    expect(entry.indexPackage?.indexes?.list.planDigest).toBe(
      byNotes.planDigest,
    );
  }, 20000);

  it("replaces a processor through the package alias after an observed delete", async () => {
    const { root, loader } = await project("export {};");
    const file = join(root, "processors/index.ts");
    const first = await loader.loadProcessors(owner);
    expect(first).toBeTypeOf("function");
    const changed = vi.fn();
    onTestFinished(loader.onProcessorsChange(owner, changed));
    await rm(file);
    await vi.waitFor(() => expect(changed).toHaveBeenLastCalledWith(null), {
      timeout: 8000,
    });
    await writeFile(file, "export function processorFactory() {return 2;}");
    await vi.waitFor(
      () => expect(changed).toHaveBeenLastCalledWith(expect.any(Function)),
      {
        timeout: 8000,
      },
    );
    const next = await loader.loadProcessors(owner);
    expect(next).not.toBe(first);
    expect(changed).toHaveBeenLastCalledWith(next);
  }, 30000);
});

describe("package index discovery", () => {
  it("checks duplicate model index exports before choosing the module", () => {
    const copy = { ...Ticket, indexes: structuredClone(Ticket.indexes) };
    expect(getUniqueDocumentModels([Ticket], [copy])).toEqual([copy]);
    expect(() =>
      getUniqueDocumentModels([Ticket], [{ ...Ticket, indexes: {} }]),
    ).toThrow("Conflicting indexes");
  });

  it("uses one package name for HTTP versions and keeps restriction-only entries", async () => {
    const http = new HttpPackageLoader({
      registryUrl: "https://registry.example/",
    });
    const entry = restrictions("title");
    vi.spyOn(http, "importDocumentModels").mockResolvedValue({
      module: { indexRestrictions: entry.indexRestrictions, Ticket },
    });
    const installed = await http.loadDocumentModelEntry(owner + "@1.2.0");
    expect(installed.documentModels).toEqual([Ticket]);
    expect(installed.indexPackage).toEqual(entry);
    expect(Object.isFrozen(installed.indexPackage?.indexRestrictions)).toBe(
      true,
    );
  });

  it("refuses malformed named exports without silently falling through", async () => {
    const next = vi.fn(() => Promise.resolve({ documentModels: [] }));
    const manager = new PackageManager(
      [
        loader(() =>
          Promise.resolve(
            extractDocumentModelEntry(owner, {
              indexes: { byTitle: Ticket.indexes.byTitle },
            }),
          ),
        ),
        loader(next),
      ],
      { modelsOnly: [owner] },
    );
    await expect(manager.init()).rejects.toThrow("PH-DM-INDEX-EXPORT");
    expect(next).not.toHaveBeenCalled();
  });

  it("replaces and removes a package without models through the normal listener", async () => {
    let entry: DocumentModelEntry = {
      documentModels: [],
      indexPackage: restrictions("title"),
    };
    const manager = new PackageManager([loader(() => Promise.resolve(entry))], {
      modelsOnly: [owner],
    });
    const first = await manager.init();
    const registry = new DocumentModelRegistry();
    registry.registerIndexPackages(...first.indexPackages);
    expect(registry.getIndexPackages()).toEqual([entry.indexPackage]);
    const changes: (readonly ModelIndexPackage[])[] = [];
    registry.onCatalogChanged(() => {
      const current = registry.getIndexPackages();
      const last = changes.at(-1);
      if (
        !last ||
        last.length !== current.length ||
        last.some((pkg, i) => pkg !== current[i])
      )
        changes.push(current);
    });
    const close = listen(manager, registry, first);
    try {
      entry = { documentModels: [], indexPackage: restrictions("notes") };
      await manager.init();
      await manager.init();
      expect(changes).toEqual([[entry.indexPackage]]);
      registry.unregisterIndexPackages(owner);
      await manager.init();
      expect(registry.getIndexPackages()).toEqual([entry.indexPackage]);
      manager.removePackage(owner);
      expect(registry.getIndexPackages()).toEqual([]);
    } finally {
      await close();
    }
  });

  it("retains a checked selector revision during startup even before registry binding", async () => {
    let selected = selectors("compiler");
    const manager = new PackageManager(
      [loader(() => Promise.resolve(selected))],
      {
        modelsOnly: [owner],
      },
    );
    try {
      const initial = await manager.init();
      selected = selectors("compiler", false);
      await expect(manager.init()).rejects.toMatchObject({
        code: "PH-DM-INDEX-REVISION",
        path: ["test/ticket", 1, "risk", "select", 1],
      });
      expect(manager.getIndexPackages()).toEqual(initial.indexPackages);
      selected = selectors("compiler", false, 2);
      await manager.init();
      const newer = selected.indexPackage;
      selected = selectors("compiler", false, 1);
      await expect(manager.init()).rejects.toMatchObject({
        code: "PH-DM-INDEX-REVISION",
      });
      expect(manager.getIndexPackages()).toEqual([newer]);
      selected = selectors("compiler");
      await manager.init();
      expect(manager.getIndexPackages()).toEqual(initial.indexPackages);
    } finally {
      manager.dispose();
    }
  });

  it("keeps the installed digest and other contributions when two aliases conflict, then accepts a revert", async () => {
    const good = extractDocumentModelEntry(owner, {
      Ticket,
      indexes: { list: byTitle },
    });
    const conflict = extractDocumentModelEntry(owner, {
      Ticket,
      indexes: { list: byNotes },
    });
    let selected = good;
    const manager = new PackageManager(
      [loader((pkg) => Promise.resolve(pkg === "a" ? selected : good))],
      { modelsOnly: ["a", "b"] },
    );
    const initial = await manager.init();
    const registry = new DocumentModelRegistry();
    const other = restrictions("unrelated");
    registry.registerIndexPackages(...initial.indexPackages, other);
    registry.registerModules(...initial.documentModels);
    const close = listen(manager, registry, initial);
    try {
      const before = registry.getIndexPackages();
      expect(before).toEqual([good.indexPackage, other]);
      const changed = vi.fn();
      registry.onCatalogChanged(changed);
      selected = conflict;
      await expect(manager.init()).rejects.toThrow(
        "Different plans claim one index identity",
      );
      expect(changed).not.toHaveBeenCalled();
      expect(registry.getIndexPackages()).toEqual(before);
      expect(manager.getIndexPackages()).toEqual(initial.indexPackages);
      expect(registry.getAllModules()).toEqual(initial.documentModels);
      selected = good;
      await manager.init();
      expect(registry.getIndexPackages()).toEqual(before);
      manager.removePackage("a");
      expect(registry.getIndexPackages()).toEqual(before);
      manager.removePackage("b");
      expect(registry.getIndexPackages()).toEqual([other]);
    } finally {
      await close();
    }
  });

  it.each(["before", "after"])(
    "stops a boot processor when its package is removed %s listener setup",
    async (timing) => {
      const source = loader(() => Promise.resolve({ documentModels: [] }));
      const manager = new PackageManager(
        [
          {
            ...source,
            loadProcessors: () =>
              Promise.resolve(() => () => Promise.resolve([])),
          },
        ],
        { packages: [owner] },
      );
      const initial = await manager.init();
      expect(initial.processors.get(owner)).toHaveLength(1);
      if (timing === "before") manager.removePackage(owner);
      const unregister = vi.fn().mockResolvedValue(undefined);
      const close = listen(
        manager,
        new DocumentModelRegistry(),
        initial,
        unregister,
      );
      try {
        if (timing === "after") manager.removePackage(owner);
        await vi.waitFor(() => expect(unregister).toHaveBeenCalledWith(owner));
        expect(unregister).toHaveBeenCalledOnce();
      } finally {
        await close();
      }
    },
  );

  it.each([
    ["model", "edit"],
    ["package", "edit"],
    ["selector", "edit"],
    ["model", "removal"],
    ["package", "removal"],
    ["selector", "removal"],
  ])(
    "converges when aliases of a %s index agree after %s",
    async (kind, action) => {
      vi.useFakeTimers();
      const newer = materialize(
        model.version({
          modules: [],
          indexes: ({ doc, index }) => ({
            byTitle: index(doc.state.global.notes),
          }),
        }),
      );
      const entry = (updated: boolean) =>
        kind === "selector"
          ? selectors(updated ? "compiler-2" : "compiler-1")
          : kind === "package"
            ? extractDocumentModelEntry(owner, {
                Ticket,
                indexes: { list: updated ? byNotes : byTitle },
              })
            : extractDocumentModelEntry(owner, {
                Ticket: updated ? newer : Ticket,
              });
      const handlers = new Map<string, () => void>();
      const updated = new Set<string>();
      const source: ISubscribablePackageLoader = {
        ...loader((pkg) =>
          Promise.resolve(
            pkg === "independent"
              ? {
                  documentModels: [],
                  indexPackage: restrictions(
                    updated.has(pkg) ? "notes" : "title",
                  ),
                }
              : entry(updated.has(pkg)),
          ),
        ),
        onDocumentModelsChange(pkg, change) {
          handlers.set(pkg, () => change([]));
          return () => handlers.delete(pkg);
        },
      };
      const manager = new PackageManager([source], {
        modelsOnly: ["a", "b", "independent"],
      });
      const initial = await manager.init();
      const registry = new DocumentModelRegistry();
      registry.registerIndexPackages(...initial.indexPackages);
      registry.registerModules(...initial.documentModels);
      const close = listen(manager, registry, initial);
      const edit = async (pkg: string) => {
        updated.add(pkg);
        handlers.get(pkg)!();
        await vi.runAllTimersAsync();
      };
      try {
        await edit("a");
        expect(manager.getIndexPackages()).toEqual(initial.indexPackages);
        expect(manager.getDocumentModels().get("a")).toEqual([Ticket]);
        await edit("independent");
        expect(manager.getIndexPackages()).toContainEqual(
          restrictions("notes"),
        );
        if (action === "removal") {
          manager.removePackage("b");
          await vi.runAllTimersAsync();
          expect(manager.getDocumentModels().has("b")).toBe(false);
        } else {
          await edit("b");
        }
        if (kind !== "model") {
          expect(registry.getIndexPackages()).toContainEqual(
            entry(true).indexPackage,
          );
          expect(registry.getIndexPackages()).not.toContainEqual(
            entry(false).indexPackage,
          );
        } else {
          expect(manager.getDocumentModels().get("a")).toEqual([newer]);
          if (action === "edit")
            expect(manager.getDocumentModels().get("b")).toEqual([newer]);
          expect(registry.getAllModules()).toContain(newer);
        }
      } finally {
        await close();
        vi.useRealTimers();
      }
    },
  );

  it("reconciles changes during startup against the snapshot the host actually registered", async () => {
    let entry = extractDocumentModelEntry(owner, {
      Ticket,
      indexes: { list: byTitle },
    });
    const manager = new PackageManager([loader(() => Promise.resolve(entry))], {
      modelsOnly: [owner],
    });
    const initial = await manager.init();
    const registry = new DocumentModelRegistry();
    registry.registerIndexPackages(...initial.indexPackages);
    registry.registerModules(...initial.documentModels);

    entry = extractDocumentModelEntry(owner, { indexes: { list: byNotes } });
    await manager.init();
    const close = listen(manager, registry, initial);
    try {
      expect(registry.getAllModules()).not.toContain(Ticket);
      expect(registry.getIndexPackages()).toEqual([entry.indexPackage]);
      await manager.init();
      expect(registry.getIndexPackages()).toEqual([entry.indexPackage]);
    } finally {
      await close();
    }
  });

  it.each(["reload", "remove"])(
    "keeps the newest models and plans across an overlapping %s",
    async (action) => {
      vi.useFakeTimers();
      const old = getUniqueDocumentModels([Ticket])[0];
      const latest = { ...old };
      const second = { ...old };
      const handlers = new Map<string, () => void>();
      const manifests = Promise.withResolvers<void>();
      const loading = Promise.withResolvers<void>();
      let updated = false;
      const source: ISubscribablePackageLoader = {
        ...loader((pkg) =>
          Promise.resolve({
            documentModels: [updated ? (pkg === "a" ? latest : second) : old],
            ...(updated && pkg === "b"
              ? { indexPackage: restrictions("notes") }
              : {}),
          }),
        ),
        onDocumentModelsChange(pkg, refresh) {
          handlers.set(pkg, () => refresh([]));
          return () => handlers.delete(pkg);
        },
        async loadUpgradeManifests(pkg) {
          if (updated && pkg === "a") {
            loading.resolve();
            await manifests.promise;
          }
          return [];
        },
      };
      const manager = new PackageManager([source], { packages: ["a", "b"] });
      try {
        await manager.init();
        updated = true;
        handlers.get("a")!();
        handlers.get("b")!();
        await vi.advanceTimersByTimeAsync(1000);
        await loading.promise;
        if (action === "remove") manager.removePackage("b");
        manifests.resolve();
        await vi.runAllTimersAsync();
        expect(manager.getDocumentModels().get("a")?.[0]).toBe(latest);
        expect(manager.getDocumentModels().get("b")?.[0]).toBe(
          action === "remove" ? undefined : second,
        );
        expect(manager.getIndexPackages()).toEqual(
          action === "remove" ? [] : [restrictions("notes")],
        );
      } finally {
        manifests.resolve();
        manager.dispose();
        vi.useRealTimers();
      }
    },
  );
});
