import { getCodegenStatusRegistry } from "@powerhousedao/shared/processors";
import EventEmitter from "node:events";
import {
  mkdtemp,
  mkdir,
  realpath,
  symlink,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import type { ViteDevServer } from "vite";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { PackageManager } from "../src/packages/package-manager.js";
import { VitePackageLoader } from "../src/packages/vite-loader.mjs";

function fakeVite() {
  const watcher = new EventEmitter();
  const vite = {
    config: { resolve: { alias: [] } },
    environments: {
      ssr: {
        moduleGraph: { getModuleById: () => undefined, onFileChange: vi.fn() },
        pluginContainer: {
          resolveId: (specifier: string) =>
            Promise.resolve({ id: specifier, external: false }),
        },
      },
    },
    ssrLoadModule: () => Promise.resolve({}),
    watcher,
  } as unknown as ViteDevServer;
  return { vite, watcher };
}

// The graph represents files Vite has actually read. Give them a disk
// baseline before advancing the watcher clock to simulate later edits.
async function modelProject(...helpers: string[]) {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), "vite-models-")));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  for (const name of ["document-models/index.ts", ...helpers]) {
    const file = resolve(root, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "export {};");
  }
  vi.useFakeTimers({ now: Date.now() + 1000 });
  return root;
}

const PKG_A = resolve("/acme/pkg-a");
const PKG_B = resolve("/acme/pkg-b");

describe("VitePackageLoader change listeners", () => {
  const unhandled: unknown[] = [];
  const capture = (reason: unknown) => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled.length = 0;
    process.on("unhandledRejection", capture);
  });

  afterEach(() => {
    process.off("unhandledRejection", capture);
    vi.useRealTimers();
  });

  it("recognizes an edit at the physical target of a linked project", async () => {
    const base = await mkdtemp(resolve(tmpdir(), "vite-project-"));
    const target = resolve(base, "author");
    const link = resolve(base, "link");
    try {
      await mkdir(target);
      await symlink(target, link, "junction");
      const { vite, watcher } = fakeVite();
      const loader = VitePackageLoader.build(vite);
      expect(loader.watchRoot(link)).toBe(loader.watchRoot(target));
      vi.useFakeTimers();
      const changed = vi.fn();
      const stop = loader.onDocumentModelsChange(link, changed);
      watcher.emit("change", resolve(target, "indexes/index.ts"));
      await vi.advanceTimersByTimeAsync(500);
      expect(changed).toHaveBeenCalledOnce();
      stop();
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it("invalidates every spelling of a shared file and releases old spellings", async () => {
    const root = await realpath(
      await mkdtemp(resolve(tmpdir(), "vite-links-")),
    );
    try {
      const { vite, watcher } = fakeVite();
      const folder = resolve(root, "shared");
      const file = resolve(folder, "plan.ts");
      await mkdir(folder);
      await writeFile(file, "export {}");
      const aliases = [resolve(root, "first"), resolve(root, "second")];
      for (const alias of aliases) await symlink(folder, alias, "junction");
      const links = aliases.map((base) =>
        resolve(base, "plan.ts").replaceAll("\\", "/"),
      );
      const importedModules = new Set(
        links.map((file) => ({ file, importedModules: new Set() })),
      );
      const graph = vite.environments.ssr.moduleGraph;
      Object.assign(graph, {
        getModuleById: () => ({
          file: resolve(root, "document-models/index.ts"),
          importedModules,
        }),
      });
      const loader = VitePackageLoader.build(vite);
      await loader.loadDocumentModelEntry(root);
      vi.useFakeTimers();
      const changed = vi.fn();
      const stop = loader.onDocumentModelsChange(root, changed);
      try {
        watcher.emit("change", file);
        for (const path of links)
          expect(graph.onFileChange).toHaveBeenCalledWith(path);
        await vi.advanceTimersByTimeAsync(150);
        expect(changed).toHaveBeenCalledOnce();
        importedModules.clear();
        await loader.loadDocumentModelEntry(root);
        vi.mocked(graph.onFileChange).mockClear();
        watcher.emit("change", file);
        await vi.advanceTimersByTimeAsync(150);
        expect(graph.onFileChange).not.toHaveBeenCalled();
        expect(changed).toHaveBeenCalledOnce();
      } finally {
        stop();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps retrying other unresolved aliases when one resolver is slow", async () => {
    const pkg = await modelProject();
    const { vite } = fakeVite();
    const ssr = vite.environments.ssr;
    const labels = Array.from({ length: 6 }, (_, n) => "#plans/" + n);
    const importedModules = new Set(
      labels.map((url) => ({ url, file: "", importedModules: new Set() })),
    );
    const file = resolve(pkg, "document-models/index.ts");
    Object.assign(ssr.moduleGraph, {
      getModuleById: () => ({ file, importedModules }),
    });
    const slow = Promise.withResolvers<null>();
    const lookups: string[] = [];
    vi.spyOn(ssr.pluginContainer, "resolveId").mockImplementation(
      async (specifier) => {
        if (!specifier.startsWith("#")) return { id: file };
        lookups.push(specifier);
        if (specifier === labels[0]) return slow.promise;
        return null;
      },
    );
    vi.spyOn(vite, "ssrLoadModule").mockRejectedValue(
      new Error("Unresolved aliases"),
    );
    const loader = VitePackageLoader.build(vite);
    const stop = loader.onDocumentModelsChange(pkg, vi.fn());
    try {
      await expect(loader.loadDocumentModelEntry(pkg)).rejects.toThrow(
        "Unresolved aliases",
      );
      await vi.advanceTimersByTimeAsync(500);
      expect(lookups).toHaveLength(4);
      await vi.advanceTimersByTimeAsync(1000);
      expect([...new Set(lookups)]).toEqual(labels);
      expect(lookups.filter((key) => key === labels[0])).toHaveLength(1);
    } finally {
      stop();
      slow.resolve(null);
    }
  });

  it("stops reconciling after Vite closes its watcher before the subscriber disposes", async () => {
    vi.useFakeTimers();
    const { vite, watcher } = fakeVite();
    const file = resolve(PKG_A, "document-models/index.ts");
    Object.assign(vite.environments.ssr.moduleGraph, {
      getModuleById: () => ({ file, importedModules: new Set() }),
    });
    const loader = VitePackageLoader.build(vite);
    await loader.loadDocumentModelEntry(PKG_A);
    const timers = vi.getTimerCount();
    const stop = loader.onDocumentModelsChange(PKG_A, vi.fn());
    try {
      expect(vi.getTimerCount()).toBe(timers + 1);
      const reload = vi.spyOn(vite, "ssrLoadModule");
      watcher.emit("change", file);
      watcher.removeAllListeners();
      await vi.advanceTimersByTimeAsync(500);
      expect(reload).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(timers);
    } finally {
      stop();
    }
  });

  it("notices a silent edit past the first two batches in a shared import graph", async () => {
    const root = await realpath(await mkdtemp(resolve(tmpdir(), "vite-many-")));
    const { vite } = fakeVite();
    const leaf = resolve(root, "helper.ts");
    const files = Array.from({ length: 128 }, (_, i) => ({
      file: resolve(root, "lib", i + ".ts"),
      importedModules: new Set(),
    }));
    files.push({ file: leaf, importedModules: new Set() });
    Object.assign(vite.environments.ssr.moduleGraph, {
      getModuleById: (id: string) => ({
        file: resolve(id, "index.ts"),
        importedModules: new Set(files),
      }),
    });
    const loader = VitePackageLoader.build(vite);
    const models = vi.fn(),
      processors = vi.fn();
    const stop = loader.onDocumentModelsChange(root, models);
    const stopProcessors = loader.onProcessorsChange(root, processors);
    try {
      for (const dir of ["lib", "document-models", "processors"])
        await mkdir(resolve(root, dir));
      await Promise.all([
        writeFile(resolve(root, "document-models/index.ts"), "export {};"),
        writeFile(resolve(root, "processors/index.ts"), "export {};"),
        ...files.map(({ file }) => writeFile(file, "export const v=1;")),
      ]);
      // Avoid classifying files created in the same clock tick as the
      // beginning of the load as a concurrent save.
      const created = Date.now();
      await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(created));
      await loader.loadDocumentModelEntry(root);
      await loader.loadProcessors(root);
      await writeFile(leaf, "export {};");
      await vi.waitFor(
        () => {
          expect(
            vite.environments.ssr.moduleGraph.onFileChange,
          ).toHaveBeenCalledWith(leaf.replaceAll("\\", "/"));
          expect(models).toHaveBeenCalledOnce();
          expect(processors).toHaveBeenCalledOnce();
        },
        { timeout: 8000 },
      );
    } finally {
      stopProcessors();
      stop();
      await rm(root, { recursive: true, force: true });
    }
  }, 15000);

  it("tracks imported helpers through cycles and stops watching them after an import is removed", async () => {
    const pkg = await modelProject("lib/index.ts", "lib/cols.ts");
    const { vite, watcher } = fakeVite();
    const helper = resolve(pkg, "lib/cols.ts");
    const leaf = { file: helper, importedModules: new Set<unknown>() };
    const barrel = {
      file: resolve(pkg, "lib/index.ts"),
      importedModules: new Set([leaf]),
    };
    leaf.importedModules.add(barrel);
    const entry = {
      file: resolve(pkg, "document-models/index.ts"),
      importedModules: new Set([barrel]),
    };
    Object.assign(vite.environments.ssr.moduleGraph, {
      getModuleById: () => entry,
    });
    const loader = VitePackageLoader.build(vite);
    const changed = vi.fn();
    const stop = loader.onDocumentModelsChange(pkg, changed);
    await loader.loadDocumentModelEntry(pkg);
    watcher.emit("change", resolve(pkg, "lib/other.ts"));
    await vi.advanceTimersByTimeAsync(500);
    expect(changed).not.toHaveBeenCalled();
    entry.importedModules.clear();
    watcher.emit("change", helper);
    await vi.advanceTimersByTimeAsync(500);
    expect(changed).toHaveBeenCalledOnce();
    watcher.emit("change", helper);
    await vi.advanceTimersByTimeAsync(500);
    expect(changed).toHaveBeenCalledOnce();
    stop();
  });

  it.each(["repair", "dispose"])(
    "continues checking a missing import during a failed reload until %s",
    async (action) => {
      const pkg = await modelProject("helper.ts");
      const helper = resolve(pkg, "helper.ts");
      const { vite, watcher } = fakeVite();
      const entry = {
        file: resolve(pkg, "document-models/index.ts"),
        importedModules: new Set([
          { file: helper, importedModules: new Set() },
        ]),
      };
      Object.assign(vite.environments.ssr.moduleGraph, {
        getModuleById: () => entry,
      });
      const loader = VitePackageLoader.build(vite);
      const changed = vi.fn();
      const stop = loader.onDocumentModelsChange(pkg, changed);
      try {
        await loader.loadDocumentModelEntry(pkg);
        expect(vi.getTimerCount()).toBe(1);
        const load = vi
          .spyOn(vite, "ssrLoadModule")
          .mockRejectedValueOnce(new Error("Missing helper"));
        await rm(helper);
        watcher.emit("unlink", helper);
        await vi.advanceTimersByTimeAsync(3000);
        expect(load).toHaveBeenCalledOnce();
        expect(changed).not.toHaveBeenCalled();
        if (action === "dispose") stop();
        await writeFile(helper, "export const title = 2");
        if (action === "repair") {
          await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce(), {
            timeout: 3000,
          });
          stop();
        }
        await vi.advanceTimersByTimeAsync(3000);
        expect(changed).toHaveBeenCalledTimes(action === "repair" ? 1 : 0);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        stop();
        getCodegenStatusRegistry().reportLoad(pkg, "document models");
      }
    },
  );

  it("watches the last working graph and only the most recent failed attempt", async () => {
    const pkg = await modelProject("helpers/original.ts");
    const { vite, watcher } = fakeVite();
    const entry = resolve(pkg, "document-models/index.ts");
    const original = resolve(pkg, "helpers/original.ts");
    let file = original;
    Object.assign(vite.environments.ssr.moduleGraph, {
      getModuleById: () => ({
        file: entry,
        importedModules: new Set([{ file, importedModules: new Set() }]),
      }),
    });
    const load = vi.spyOn(vite, "ssrLoadModule");
    const loader = VitePackageLoader.build(vite);
    const changed = vi.fn();
    const stop = loader.onDocumentModelsChange(pkg, changed);
    try {
      await loader.loadDocumentModelEntry(pkg);
      for (const next of ["obsolete", "latest"]) {
        file = "../helpers/" + next + ".js";
        load.mockRejectedValueOnce(new Error("Missing helper"));
        await expect(loader.loadDocumentModelEntry(pkg)).rejects.toThrow(
          "Missing helper",
        );
      }
      load.mockClear();
      watcher.emit("add", resolve(pkg, "helpers/obsolete.ts"));
      await vi.advanceTimersByTimeAsync(150);
      expect(load).not.toHaveBeenCalled();
      file = resolve(pkg, "helpers/latest.ts");
      load.mockRejectedValueOnce(new Error("Missing helper"));
      watcher.emit("change", original);
      await vi.advanceTimersByTimeAsync(150);
      expect(load).toHaveBeenCalledOnce();
      expect(changed).not.toHaveBeenCalled();
      await writeFile(file, "export {};");
      watcher.emit("add", file);
      await vi.advanceTimersByTimeAsync(150);
      expect(changed).toHaveBeenCalledOnce();
      watcher.emit("change", original);
      await vi.advanceTimersByTimeAsync(150);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      stop();
      getCodegenStatusRegistry().reportLoad(pkg, "document models");
    }
  });

  it("reports both packages when they change within 500 ms", async () => {
    vi.useFakeTimers();
    const { vite, watcher } = fakeVite();
    const loader = VitePackageLoader.build(vite);
    const onA = vi.fn();
    const onB = vi.fn();
    loader.onDocumentModelsChange(PKG_A, onA);
    loader.onDocumentModelsChange(PKG_B, onB);

    watcher.emit("change", resolve(PKG_A, "document-models/a/index.ts"));
    await vi.advanceTimersByTimeAsync(100);
    watcher.emit("change", resolve(PKG_B, "document-models/b/index.ts"));
    await vi.advanceTimersByTimeAsync(5000);

    expect(onA).toHaveBeenCalledExactlyOnceWith([]);
    expect(onB).toHaveBeenCalledExactlyOnceWith([]);
  });

  it.each([
    "indexes/list.ts",
    "document-models/a/index.ts",
    "scalars/index.ts",
  ])(
    "refreshes models and subgraphs together for a change to %s",
    async (file) => {
      vi.useFakeTimers();
      const { vite, watcher } = fakeVite();
      const loader = VitePackageLoader.build(vite);
      const models = vi.fn();
      const subgraphs = vi.fn();
      const unsubscribeModels = loader.onDocumentModelsChange(PKG_A, models);
      const unsubscribeSubgraphs = loader.onSubgraphsChange(PKG_A, subgraphs);

      watcher.emit("change", resolve(PKG_A, file).replaceAll("\\", "/"));
      await vi.advanceTimersByTimeAsync(1000);
      expect(models).toHaveBeenCalledOnce();
      expect(subgraphs).toHaveBeenCalledOnce();
      unsubscribeModels();
      unsubscribeSubgraphs();
    },
  );

  it.each(["first load", "reload"])(
    "preserves a disk event during the %s",
    async (timing) => {
      vi.useFakeTimers();
      const { vite, watcher } = fakeVite();
      const loader = VitePackageLoader.build(vite);
      const manager = new PackageManager([loader], { modelsOnly: [PKG_A] });
      const changed = vi.fn();
      manager.onDocumentModelsChange(changed);
      const path = resolve(PKG_A, "document-models/a/index.ts");
      try {
        if (timing === "reload") await manager.init();
        const load = loader.loadDocumentModelEntry.bind(loader);
        vi.spyOn(loader, "loadDocumentModelEntry").mockImplementationOnce(
          async (identifier) => {
            const captured = await load(identifier);
            watcher.emit("change", path);
            return captured;
          },
        );
        changed.mockClear();
        await manager.init();
        await vi.runAllTimersAsync();
        expect(changed).toHaveBeenCalledTimes(2);
      } finally {
        manager.dispose();
      }
      expect(watcher.listenerCount("change")).toBe(0);
    },
  );

  it("loads once for a burst of file events", async () => {
    vi.useFakeTimers();
    const { vite, watcher } = fakeVite();
    const ssrLoadModule = vi.spyOn(vite, "ssrLoadModule");
    const loader = VitePackageLoader.build(vite);
    const handler = vi.fn();
    loader.onSubgraphsChange(PKG_A, handler);

    for (const file of ["a.ts", "b.ts", "c.ts", "d.ts"]) {
      watcher.emit("change", resolve(PKG_A, "subgraphs", file));
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.advanceTimersByTimeAsync(1000);

    expect(ssrLoadModule).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledOnce();
  });

  it("adds one watcher listener per event however many subscribe", async () => {
    const { vite, watcher } = fakeVite();
    const warnings: Error[] = [];
    const onWarning = (warning: Error) => warnings.push(warning);
    process.on("warning", onWarning);
    try {
      const loader = VitePackageLoader.build(vite);
      const unsubscribes = [PKG_A, PKG_B].flatMap((pkg) => [
        loader.onDocumentModelsChange(pkg, vi.fn()),
        loader.onSubgraphsChange(pkg, vi.fn()),
        loader.onScalarsChange(pkg, vi.fn()),
        loader.onProcessorsChange(pkg, vi.fn()),
        loader.onPiecesChange(pkg, vi.fn()),
        loader.onDocumentModelsChange(pkg, vi.fn()),
      ]);

      const counts = () =>
        ["change", "add", "unlink"].map((event) =>
          watcher.listenerCount(event),
        );
      expect(counts()).toEqual([1, 1, 1]);
      unsubscribes.slice(1).forEach((unsubscribe) => unsubscribe());
      expect(counts()).toEqual([1, 1, 1]);
      unsubscribes[0]();
      unsubscribes[0]();
      expect(counts()).toEqual([0, 0, 0]);
      await new Promise<void>((done) => setImmediate(done));
      expect(warnings).toEqual([]);
    } finally {
      process.off("warning", onWarning);
    }
  });

  it("reports a failed reload through reportError", async () => {
    const { vite, watcher } = fakeVite();
    const reportError = vi.fn();
    const loader = VitePackageLoader.build(vite, { reportError });
    const failure = new Error("handler failed");
    loader.onSubgraphsChange(PKG_A, () => {
      throw failure;
    });

    watcher.emit("change", resolve(PKG_A, "subgraphs", "index.ts"));

    await vi.waitFor(() =>
      expect(reportError).toHaveBeenCalledExactlyOnceWith(failure),
    );
  });

  // The load already said why; the last good set stays until a load succeeds.
  it("skips the handler and reports nothing when a module fails to load", async () => {
    const { vite, watcher } = fakeVite();
    vite.ssrLoadModule = () => Promise.reject(new Error("Transform failed"));
    const reportError = vi.fn();
    const loader = VitePackageLoader.build(vite, { reportError });
    const handler = vi.fn();
    for (const subscribe of [
      loader.onDocumentModelsChange,
      loader.onSubgraphsChange,
      loader.onProcessorsChange,
      loader.onPiecesChange,
    ]) {
      subscribe.call(loader, PKG_A, handler, { debounce: 0 });
    }
    const ssrLoadModule = vi.spyOn(vite, "ssrLoadModule");

    for (const dir of [
      "document-models",
      "subgraphs",
      "processors",
      "pieces",
    ]) {
      watcher.emit("change", resolve(PKG_A, dir, "index.ts"));
    }
    await vi.waitFor(() => expect(ssrLoadModule).toHaveBeenCalledTimes(4));
    await new Promise<void>((done) => setTimeout(done, 10));

    expect(handler).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("contains a handler that throws", async () => {
    const { vite, watcher } = fakeVite();
    const loader = VitePackageLoader.build(vite);
    const handler = vi.fn(() => {
      throw new Error("handler failed");
    });
    loader.onSubgraphsChange(PKG_A, handler);
    loader.onProcessorsChange(PKG_A, handler);
    loader.onPiecesChange(PKG_A, handler);
    loader.onDocumentModelsChange(PKG_A, handler);

    for (const dir of [
      "subgraphs",
      "processors",
      "pieces",
      "document-models",
    ]) {
      watcher.emit("change", resolve(PKG_A, dir, "index.ts"));
    }
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(4));
    await new Promise<void>((done) => setImmediate(done));

    expect(unhandled).toEqual([]);
  });
});
