import { sealIndexSelectorProgram } from "document-model";
import { describe, expect, it, vi } from "vitest";
import { WorkerPackageLoader } from "../../src/rpc/worker-package-loader.js";

function fakeModel(id: string, version?: number) {
  return {
    documentModel: { global: { id } },
    reducer: () => undefined,
    ...(version === undefined ? {} : { version }),
  };
}

function manifest(documentType: string, to: number) {
  return { documentType, upgrades: { [`1-${to}`]: () => undefined } };
}

type Namespace = Record<string, unknown>;

// Registry entries with no imports: the loader imports their own URL.
const nothingToRewrite = { fetchSource: () => Promise.resolve("export {};") };

function deferred() {
  let resolve!: (namespace: Namespace) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<Namespace>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A loader whose URL imports come from a table the test controls. */
function loaderOver(
  namespaces: Record<string, Namespace | (() => Promise<Namespace>)>,
  packageNames: string[] = [],
) {
  const importPackage = vi.fn((url: string) => {
    if (!(url in namespaces)) return Promise.reject(new Error(`404 ${url}`));
    const entry = namespaces[url];
    return typeof entry === "function" ? entry() : Promise.resolve(entry);
  });
  const loader = new WorkerPackageLoader({
    ...nothingToRewrite,
    cdnUrl: "https://cdn.test",
    importPackage,
    resolvePackages: () => Promise.resolve(packageNames),
  });
  return { loader, importPackage };
}

function moduleKeys(loader: WorkerPackageLoader): string[] {
  return loader.models
    .map((m) => `${m.documentModel.global.id}@${m.version ?? 1}`)
    .sort();
}

describe("WorkerPackageLoader", () => {
  it("refuses a changed selector before publishing any part of its source", async () => {
    const before = fakeModel("test/project");
    const after = fakeModel("test/project", 2);
    const program = (value: string, revision: number) =>
      sealIndexSelectorProgram({
        id: ["test/project", 1, "byRisk", "select"],
        toolchain: "test",
        revision,
        body: ["array", [["literal", value]]],
      });
    const first = program("LOW", 1);
    const { loader } = loaderOver({
      current: { documentModels: [before], indexSelectorPrograms: [first] },
      changed: {
        documentModels: [before, after],
        indexSelectorPrograms: [program("HIGHER", 1)],
      },
      valid: {
        documentModels: [before, after],
        indexSelectorPrograms: [program("HIGHER", 2)],
      },
    });
    const name = "@app/reports";
    await loader.loadSources([{ name, url: "current" }]);
    const result = await loader.reloadSources([{ name, url: "changed" }]);
    expect(result.failures).toMatchObject([{ invalidExports: true }]);
    expect(loader.models).toEqual([before]);
    expect(loader.indexPackages[0].indexSelectorPrograms).toEqual([first]);
    await loader.reloadSources([{ name, url: "valid" }]);
    expect(loader.models).toEqual([before, after]);
    const rollback = await loader.reloadSources([{ name, url: "changed" }]);
    expect(rollback.failures).toMatchObject([{ invalidExports: true }]);
    expect(loader.indexPackages[0].indexSelectorPrograms?.[0].revision).toBe(2);
    await loader.reloadSources([{ name, url: "current" }]);
    expect(loader.models).toEqual([before]);
  });
  it("restores the approved selector after a cold worker loaded the refused body", async () => {
    const program = (value: string) =>
      sealIndexSelectorProgram({
        id: ["test/project", 1, "byRisk", "select"],
        revision: 1,
        toolchain: "test",
        body: ["array", [["literal", value]]],
      });
    const first = program("LOW");
    const approved = program("HIGHER");
    const { loader } = loaderOver({
      wrong: { indexSelectorPrograms: [first] },
      fixed: { indexSelectorPrograms: [approved] },
    });
    const name = "@app/reports";
    await loader.loadSources([{ name, url: "wrong" }]);
    const rejected = new Set([first.artifactDigest]);
    loader.bindIndexRegistry(
      {
        replaceIndexPackages: vi.fn(),
        selectorRefusals: {
          has: (digest) => rejected.has(digest),
          subscribe: () => () => {},
        },
      },
      loader.indexPackages,
    );
    const result = await loader.reloadSources([{ name, url: "fixed" }]);
    expect(result.failures).toEqual([]);
    expect(loader.indexPackages[0].indexSelectorPrograms).toEqual([approved]);
    expect(
      (await loader.reloadSources([{ name, url: "wrong" }])).failures,
    ).toMatchObject([{ invalidExports: true }]);
  });

  it.each([
    "refused",
    "delayed",
    "superseded",
    "removed",
    "accepted",
    "concurrent",
  ] as const)(
    "only offers a fresh tab's repair for the refused source (%s)",
    async (timing) => {
      const program = (value: string, revision = 1) =>
        sealIndexSelectorProgram({
          id: ["test/project", 1, "byRisk", "select"],
          revision,
          toolchain: "test",
          body: ["array", [["literal", value]]],
        });
      const first = program("LOW");
      const approved = program("HIGHER");
      const newest = program("HIGHER", 2);
      const delayed = deferred();
      const { loader, importPackage } = loaderOver({
        initial: { indexSelectorPrograms: [first] },
        fixed: { indexSelectorPrograms: [approved] },
        stale: { indexSelectorPrograms: [first] },
        removed: {},
        saved: () => delayed.promise,
      });
      const name = "ph:project-package";
      await loader.loadSources([{ name, url: "initial" }]);
      const rejected = new Set<string>();
      const listeners = new Set<(digest: string) => void>();
      const reject = (digest: string) => {
        rejected.add(digest);
        for (const listener of listeners) listener(digest);
      };
      loader.bindIndexRegistry(
        {
          replaceIndexPackages: vi.fn(),
          selectorRefusals: {
            has: (digest) => rejected.has(digest),
            subscribe: (notify) => {
              listeners.add(notify);
              for (const digest of rejected) notify(digest);
              return () => {
                listeners.delete(notify);
              };
            },
          },
        },
        loader.indexPackages,
      );
      reject(program("unrelated").artifactDigest);
      await loader.offerSelectorRepair({ name, url: "stale" });
      expect(importPackage).toHaveBeenCalledTimes(1);
      if (timing === "refused") reject(first.artifactDigest);
      const save =
        timing === "concurrent"
          ? loader.reloadSources([{ name, url: "saved" }])
          : undefined;
      await loader.offerSelectorRepair({ name, url: "fixed" });
      if (timing === "accepted") {
        expect(importPackage).toHaveBeenCalledTimes(1);
        expect(loader.indexPackages[0].indexSelectorPrograms).toEqual([first]);
        return;
      }
      if (timing === "removed")
        await loader.reloadSources([{ name, url: "removed" }]);
      if (timing === "superseded")
        await loader.reloadSources([{ name, url: "missing" }]);
      reject(first.artifactDigest);
      delayed.resolve({ indexSelectorPrograms: [newest] });
      await save;
      if (timing === "delayed" || timing === "refused") {
        await vi.waitFor(() =>
          expect(loader.indexPackages[0].indexSelectorPrograms).toEqual([
            approved,
          ]),
        );
        expect(importPackage.mock.calls.flat()).toEqual(
          timing === "refused"
            ? ["initial", "stale", "fixed"]
            : ["initial", "fixed"],
        );
      } else {
        expect(importPackage).not.toHaveBeenCalledWith("fixed");
        if (timing === "concurrent")
          expect(loader.indexPackages[0].indexSelectorPrograms).toEqual([
            newest,
          ]);
      }
      expect(listeners.size).toBe(0);
    },
  );

  it("keeps a stable source slot while binding the real owner of an array-only project export", async () => {
    const model = fakeModel("test/project");
    const { loader } = loaderOver({
      dev: { documentModels: [model], indexRestrictions: [] },
      next: { documentModels: [model], project: model, indexRestrictions: [] },
    });
    const source = { name: "ph:project-package", packageName: "@app/reports" };
    await loader.loadSources([{ ...source, url: "dev" }]);
    expect(loader.models).toEqual([model]);
    expect(loader.indexPackages).toMatchObject([
      { packageName: "@app/reports" },
    ]);
    await loader.reloadSources([
      { ...source, packageName: "@app/new", url: "next" },
    ]);
    expect(loader.models).toEqual([model]);
    expect(loader.indexPackages).toMatchObject([{ packageName: "@app/new" }]);
  });

  it("applies each valid family with its restrictions even while a sibling import is pending", async () => {
    const slow = deferred();
    const { loader } = loaderOver({
      slow: () => slow.promise,
      ready: { model: fakeModel("test/now"), indexRestrictions: [] },
    });
    const observed: string[][] = [];
    loader.bindIndexRegistry({ replaceIndexPackages: vi.fn() }, [], [], {
      staticModels: [],
      onReplace: (types) =>
        observed.push([
          ...types,
          ...moduleKeys(loader),
          ...loader.indexPackages.map((p) => p.packageName),
        ]),
    });
    const batch = loader.reloadSources([
      { name: "s", url: "slow" },
      { name: "r", url: "ready" },
    ]);
    await vi.waitFor(() => expect(loader.indexPackages).toHaveLength(1));
    expect(observed).toEqual([["test/now", "test/now@1", "r"]]);
    slow.resolve({});
    await batch;
  });

  it("preserves the prior source when a reload conflicts with a bundled model", async () => {
    const { loader } = loaderOver({
      valid: { model: fakeModel("test/bundled"), indexRestrictions: [] },
      invalid: {
        model: { ...fakeModel("test/bundled"), indexes: { changed: {} } },
      },
    });
    const name = "dev";
    await loader.loadSources([{ name, url: "valid" }]);
    const replaceIndexPackages = vi.fn();
    loader.bindIndexRegistry(
      { replaceIndexPackages },
      loader.indexPackages,
      [],
      {
        staticModels: loader.models,
        onReplace: vi.fn(),
      },
    );
    const result = await loader.reloadSources([{ name, url: "invalid" }]);
    expect(result.failures).toMatchObject([{ invalidExports: true }]);
    expect(loader.indexPackages).toHaveLength(1);
    expect(replaceIndexPackages).not.toHaveBeenCalled();
  });

  it("withdraws only registry contributions, even during an upgrade and immediate reinstall", async () => {
    const name = "@app/reports";
    const first = name + "@1";
    const second = name + "@2";
    const delayed = deferred();
    const pending = vi
      .fn()
      .mockImplementationOnce(() => delayed.promise)
      .mockResolvedValue({
        model: fakeModel("test/fresh"),
        indexRestrictions: [],
      });
    const { loader } = loaderOver({
      "https://cdn.test/@app/reports@1/browser/document-models/index.js": {
        model: fakeModel("test/old"),
        indexRestrictions: [],
      },
      "https://cdn.test/@app/reports@2/browser/document-models/index.js":
        pending,
      local: { model: fakeModel("test/local") },
    });
    await loader.loadPackages([first]);
    await loader.loadSources([{ name, url: "local" }]);
    const replaceIndexPackages = vi.fn();
    const onReplace = vi.fn();
    loader.bindIndexRegistry(
      { replaceIndexPackages },
      loader.indexPackages,
      [],
      {
        staticModels: [],
        onReplace,
      },
    );
    const inProgress = loader.updatePackages([second]);
    await vi.waitFor(() => expect(pending).toHaveBeenCalledOnce());
    loader.removePackages([name]);
    expect(moduleKeys(loader)).toEqual(["test/local@1"]);
    expect(onReplace).toHaveBeenCalledWith(["test/old"]);
    expect(replaceIndexPackages).toHaveBeenCalledWith(
      [{ packageName: name, indexRestrictions: [] }],
      [],
    );
    const reinstall = loader.updatePackages([second]);
    delayed.resolve({ model: fakeModel("test/stale") });
    expect(await inProgress).toEqual({ types: [], failures: [] });
    expect(await reinstall).toEqual({ types: ["test/fresh"], failures: [] });
    expect(moduleKeys(loader)).toEqual(["test/fresh@1", "test/local@1"]);
    expect(loader.indexPackages).toHaveLength(1);
    loader.removePackages([name]);
    loader.removePackages([name]);
    expect(loader.indexPackages).toEqual([]);
  });

  it("keeps restrictions and model versions together during source reload", async () => {
    const name = "@acme/items";
    const model = fakeModel("test/item");
    const rule = {
      documentType: "test/item",
      version: 1,
      deny: [["state", "global", "privateField"]],
    };
    const { loader } = loaderOver({
      first: { item: model, indexRestrictions: [rule] },
      invalid: { item: fakeModel("test/item", 2), indexRestrictions: [{}] },
      empty: {},
    });
    await loader.loadSources([{ name, url: "first" }]);
    const expected = [{ packageName: name, indexRestrictions: [rule] }];
    expect(loader.indexPackages).toEqual(expected);
    const replaceIndexPackages = vi.fn();
    loader.bindIndexRegistry({ replaceIndexPackages }, loader.indexPackages);
    replaceIndexPackages.mockClear();
    const rejected = await loader.reloadSources([{ name, url: "invalid" }]);
    expect(rejected.failures).toMatchObject([{ invalidExports: true }]);
    expect(loader.indexPackages).toEqual(expected);
    expect(loader.models).toEqual([model]);
    expect(replaceIndexPackages).not.toHaveBeenCalled();
    await loader.reloadSources([{ name, url: "empty" }]);
    expect(replaceIndexPackages).toHaveBeenCalledWith(expected, []);
    expect(loader.indexPackages).toEqual([]);
    expect(loader.models).toEqual([]);
  });

  it("restores a shared model and manifest when its second source is removed", async () => {
    const model = fakeModel("test/item");
    const firstManifest = manifest("test/item", 2);
    const first = { item: model, upgradeManifests: [firstManifest] };
    const { loader } = loaderOver({
      first,
      other: {
        item: fakeModel("test/item"),
        upgradeManifests: [manifest("test/item", 3)],
      },
      empty: {},
    });
    await loader.loadSources([{ name: "@acme/one", url: "first" }]);
    await loader.loadSources([{ name: "@acme/two", url: "other" }]);
    await loader.reloadSources([{ name: "@acme/two", url: "empty" }]);
    expect(loader.models).toEqual([model]);
    expect(loader.upgradeManifests).toEqual([firstManifest]);
  });

  it("treats a conflicting re-export as a failed load without dropping the first plan", async () => {
    const model = fakeModel("test/item");
    const { loader } = loaderOver({
      first: { item: model },
      other: { item: { ...model, indexes: { other: {} } } },
    });
    await loader.loadSources([{ name: "@acme/one", url: "first" }]);
    await loader.loadSources([{ name: "@acme/two", url: "other" }]);
    expect(loader.loadFailures).toMatchObject([
      { name: "@acme/two", invalidExports: true },
    ]);
    expect(loader.models).toEqual([model]);
  });

  it("installs package metadata when a model is resolved on demand", async () => {
    const rule = {
      documentType: "test/on-demand",
      version: 1,
      deny: [["state", "global", "name"]],
    };
    const { loader } = loaderOver(
      {
        "https://cdn.test/@acme/discovery@3.0.0/browser/document-models/index.js":
          {
            model: fakeModel("test/on-demand"),
            indexRestrictions: [rule],
          },
      },
      ["@acme/discovery@3.0.0"],
    );
    const replaceIndexPackages = vi.fn();
    loader.bindIndexRegistry({ replaceIndexPackages }, []);
    await loader.load("test/on-demand");
    expect(replaceIndexPackages).toHaveBeenLastCalledWith(
      [],
      [{ packageName: "@acme/discovery", indexRestrictions: [rule] }],
    );
  });

  it("imports each package's document-models subpath at its version and collects models", async () => {
    const urls: string[] = [];
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example/-/cdn",
      importPackage: (url) => {
        urls.push(url);
        return Promise.resolve({
          DriveModule: fakeModel("powerhouse/document-drive"),
          notAModel: 42,
        });
      },
    });
    const models = await loader.loadPackages(["@powerhousedao/common@1.2.3"]);
    expect(urls).toEqual([
      "https://cdn.example/-/cdn/@powerhousedao/common@1.2.3/browser/document-models/index.js",
    ]);
    expect(models).toHaveLength(1);
    expect(models[0]?.documentModel.global.id).toBe(
      "powerhouse/document-drive",
    );
  });

  it("resolves loaded models by document type and rejects unknown ones", async () => {
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: () =>
        Promise.resolve({ M: fakeModel("powerhouse/document-drive") }),
      resolvePackages: () => Promise.resolve([]),
    });
    await loader.loadPackages(["pkg"]);
    const module = await loader.load("powerhouse/document-drive");
    expect(module.documentModel.global.id).toBe("powerhouse/document-drive");
    await expect(loader.load("does/not-exist")).rejects.toThrow(
      "No package found for document model: does/not-exist",
    );
  });

  it("loads an unknown type on demand via discovery", async () => {
    const urls: string[] = [];
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: (url) => {
        urls.push(url);
        return Promise.resolve({ M: fakeModel("ph/lazy") });
      },
      resolvePackages: (documentType) =>
        Promise.resolve(documentType === "ph/lazy" ? ["lazy-pkg"] : []),
    });
    const module = await loader.load("ph/lazy");
    expect(module.documentModel.global.id).toBe("ph/lazy");
    expect(urls).toEqual([
      "https://cdn.example/lazy-pkg/browser/document-models/index.js",
    ]);
  });

  it("preserves the import error as the cause when on-demand load fails", async () => {
    const importError = new Error("404");
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: () => Promise.reject(importError),
      resolvePackages: () => Promise.resolve(["broken-pkg"]),
    });
    await expect(loader.load("ph/lazy")).rejects.toMatchObject({
      message: expect.stringContaining("broken-pkg") as string,
      cause: importError,
    });
  });

  it("imports each spec only once across repeated loadPackages calls", async () => {
    const urls: string[] = [];
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: (url) => {
        urls.push(url);
        return Promise.resolve({ M: fakeModel("ok/model") });
      },
    });
    await loader.loadPackages(["pkg@1.0.0"]);
    await loader.loadPackages(["pkg@1.0.0"]);
    expect(urls).toHaveLength(1);
  });

  it("retries a previously failed spec on a later load", async () => {
    let attempt = 0;
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: () => {
        attempt += 1;
        return attempt === 1
          ? Promise.reject(new Error("404"))
          : Promise.resolve({ M: fakeModel("ok/model") });
      },
    });
    expect(await loader.loadPackages(["pkg"])).toHaveLength(0);
    const models = await loader.loadPackages(["pkg"]);
    expect(models).toHaveLength(1);
    expect(attempt).toBe(2);
  });

  it("keeps every version of a type a package exports", async () => {
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: () =>
        Promise.resolve({
          TodoV1: fakeModel("ph/todo", 1),
          TodoV2: fakeModel("ph/todo", 2),
        }),
    });

    const models = await loader.loadPackages(["todo-pkg"]);

    expect(models.map((m) => m.version).sort()).toEqual([1, 2]);
  });

  it("resolves a bare load to the highest registered version", async () => {
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: (url) =>
        Promise.resolve(
          url.includes("v1")
            ? { TodoV1: fakeModel("ph/todo", 1) }
            : { TodoV2: fakeModel("ph/todo", 2) },
        ),
    });
    await loader.loadPackages(["todo-v2", "todo-v1"]);

    const module = await loader.load("ph/todo");

    expect(module.version).toBe(2);
  });

  it("records a failed package without aborting the others", async () => {
    const loader = new WorkerPackageLoader({
      ...nothingToRewrite,
      cdnUrl: "https://cdn.example",
      importPackage: (url) =>
        url.includes("broken")
          ? Promise.reject(new Error("404"))
          : Promise.resolve({ M: fakeModel("ok/model") }),
    });
    const models = await loader.loadPackages(["broken", "ok"]);
    expect(models).toHaveLength(1);
    expect(models[0]?.documentModel.global.id).toBe("ok/model");
    expect(loader.loadFailures).toHaveLength(1);
    expect(loader.loadFailures[0]?.name).toBe("broken");
  });

  it("names each failed package by its package name", async () => {
    const { loader } = loaderOver({});
    await loader.loadPackages([
      "@scope/versioned@1.2.3",
      "plain@1.2.3",
      "unversioned",
      "@scope/unversioned",
    ]);
    await loader.loadSources([
      { name: "@scope/source", url: "https://host.test/s.js" },
      { name: "source", version: "1.0.0", url: "https://host.test/t.js" },
    ]);
    const { failures } = await loader.reloadSources([
      { name: "@scope/source", url: "https://host.test/s.js?t=2" },
    ]);

    expect(loader.loadFailures.map((failure) => failure.name)).toEqual([
      "@scope/versioned",
      "plain",
      "unversioned",
      "@scope/unversioned",
      "@scope/source",
      "source",
      "@scope/source",
    ]);
    expect(failures.map((failure) => failure.name)).toEqual(["@scope/source"]);
  });

  it("keeps a source's models and manifests when its reload fails", async () => {
    const importError = new Error("syntax error");
    const { loader } = loaderOver({
      "https://host.test/p.js?t=1": {
        P: fakeModel("test/p"),
        upgradeManifests: [manifest("test/p", 2)],
      },
      "https://host.test/p.js?t=2": () => Promise.reject(importError),
    });
    await loader.loadSources([
      { name: "p", url: "https://host.test/p.js?t=1" },
    ]);

    const result = await loader.reloadSources([
      { name: "p", url: "https://host.test/p.js?t=2" },
    ]);

    expect(result.types).toEqual([]);
    expect(result.failures).toEqual([
      { name: "p", url: "https://host.test/p.js?t=2", error: importError },
    ]);
    expect(moduleKeys(loader)).toEqual(["test/p@1"]);
    expect(loader.upgradeManifests.map((m) => m.documentType)).toEqual([
      "test/p",
    ]);
  });

  it("lets the newest of two overlapping reloads win", async () => {
    const first = deferred();
    const second = deferred();
    const { loader } = loaderOver({
      "https://host.test/p.js?t=1": { P: fakeModel("test/p") },
      "https://host.test/p.js?t=2": () => first.promise,
      "https://host.test/p.js?t=3": () => second.promise,
    });
    await loader.loadSources([
      { name: "p", url: "https://host.test/p.js?t=1" },
    ]);

    const older = loader.reloadSources([
      { name: "p", url: "https://host.test/p.js?t=2" },
    ]);
    const newer = loader.reloadSources([
      { name: "p", url: "https://host.test/p.js?t=3" },
    ]);
    second.resolve({ P2: fakeModel("test/p", 2) });
    const newerResult = await newer;
    first.resolve({
      P3: fakeModel("test/p", 3),
      Extra: fakeModel("test/extra"),
    });
    const olderResult = await older;

    expect(newerResult).toEqual({ types: ["test/p"], failures: [] });
    expect(olderResult).toEqual({ types: [], failures: [] });
    expect(moduleKeys(loader)).toEqual(["test/p@2"]);
    expect(loader.loadFailures).toEqual([]);
  });

  it("drops and reports a type a reloaded source no longer exports", async () => {
    const { loader } = loaderOver({
      "https://host.test/p.js?t=1": {
        A: fakeModel("test/a"),
        B: fakeModel("test/b"),
      },
      "https://host.test/p.js?t=2": { A: fakeModel("test/a") },
    });
    await loader.loadSources([
      { name: "p", url: "https://host.test/p.js?t=1" },
    ]);

    const { types } = await loader.reloadSources([
      { name: "p", url: "https://host.test/p.js?t=2" },
    ]);

    expect(types.sort()).toEqual(["test/a", "test/b"]);
    expect(moduleKeys(loader)).toEqual(["test/a@1"]);
  });

  it("shares one import between concurrent loads of the same package", async () => {
    const { loader, importPackage } = loaderOver(
      {
        "https://cdn.test/pkg/browser/document-models/index.js": {
          M: fakeModel("ph/lazy"),
        },
      },
      ["pkg"],
    );

    const [a, b] = await Promise.all([
      loader.load("ph/lazy"),
      loader.load("ph/lazy"),
    ]);

    expect(a.documentModel.global.id).toBe("ph/lazy");
    expect(b).toBe(a);
    expect(importPackage).toHaveBeenCalledTimes(1);
  });

  it("replaces a package's modules when its version changes", async () => {
    const { loader, importPackage } = loaderOver({
      "https://cdn.test/pkg@1.0.0/browser/document-models/index.js": {
        A: fakeModel("test/a"),
        B: fakeModel("test/b"),
      },
      "https://cdn.test/pkg@2.0.0/browser/document-models/index.js": {
        A: fakeModel("test/a", 2),
      },
    });
    await loader.loadPackages(["pkg@1.0.0"]);

    const same = await loader.updatePackages(["pkg@1.0.0", "pkg"]);
    const bumped = await loader.updatePackages(["pkg@2.0.0"]);

    expect(same).toEqual({ types: [], failures: [] });
    expect(bumped.types.sort()).toEqual(["test/a", "test/b"]);
    expect(moduleKeys(loader)).toEqual(["test/a@2"]);
    expect(importPackage).toHaveBeenCalledTimes(2);
  });

  it("reports a package added after boot with the types it brought", async () => {
    const { loader } = loaderOver({
      "https://cdn.test/late@1.0.0/browser/document-models/index.js": {
        L: fakeModel("test/late"),
      },
    });

    const result = await loader.updatePackages(["late@1.0.0", "missing"]);

    expect(result.types).toEqual(["test/late"]);
    expect(result.failures.map((failure) => failure.name)).toEqual(["missing"]);
  });

  it("fails a package whose code imports a dep the host doesn't share", async () => {
    const importPackage = vi.fn();
    const loader = new WorkerPackageLoader({
      cdnUrl: "https://cdn.test",
      importPackage,
      fetchSource: (url) =>
        Promise.resolve(
          url.endsWith("index.js")
            ? 'export * from "../chunk.js";'
            : 'import { x } from "document-model"; export const y = x;',
        ),
    });

    await loader.loadPackages(["pkg"]);

    expect(importPackage).not.toHaveBeenCalled();
    expect(String(loader.loadFailures[0]?.error)).toContain(
      'https://cdn.test/pkg/browser/chunk.js imports "document-model", which the host doesn\'t share with the worker',
    );
  });

  it("imports a source's own URL without reading its modules", async () => {
    const fetchSource = vi.fn();
    const loader = new WorkerPackageLoader({
      cdnUrl: "https://cdn.test",
      importPackage: () => Promise.resolve({ S: fakeModel("test/s") }),
      fetchSource,
    });

    await loader.loadSources([{ name: "s", url: "https://host.test/s.js" }]);

    expect(moduleKeys(loader)).toEqual(["test/s@1"]);
    expect(fetchSource).not.toHaveBeenCalled();
  });
});
