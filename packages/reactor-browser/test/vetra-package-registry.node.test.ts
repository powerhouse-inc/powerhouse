import { DocumentModelRegistry } from "@powerhousedao/reactor";
import {
  defineDocumentModel,
  materialize,
  sealIndexSelectorProgram,
  ph,
  type DocumentModelLib,
} from "document-model";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  collectVetraModels,
  setVetraPackageManager,
} from "../src/hooks/vetra-packages.js";
import type { IPackageManager, IPackagesListener } from "../src/types/vetra.js";

const DOC_TYPE = "test/upgrade-repro";

const note = defineDocumentModel({
  id: "test/note",
  name: "Note",
  description: "",
  extension: "note",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("NoteState", {
        fields: {
          title: ph.String({ required: true }),
          body: ph.String({ required: true }),
        },
      }),
      initialValue: { title: "", body: "" },
    },
  },
});

function notes(field: "title" | "body"): DocumentModelLib {
  const model = materialize(
    note.version({
      modules: [],
      indexes: ({ doc, index }) => ({
        byText: index(doc.state.global[field]),
      }),
    }),
  );
  return {
    ...fakePackage([model]),
    manifest: { name: "@app/notes" } as DocumentModelLib["manifest"],
    indexRestrictions: [
      {
        documentType: "test/note",
        version: 1,
        deny: [["state", "global", field === "body" ? "title" : "body"]],
      },
    ],
  };
}

function fakeModule(version: number) {
  return {
    version,
    documentModel: { global: { id: DOC_TYPE } },
    reducer: () => undefined,
    actions: {},
    utils: {},
  } as unknown as DocumentModelLib["documentModels"][number];
}

function fakeManifest(latestVersion: number) {
  const upgrades: Record<string, unknown> = {};
  for (let v = 2; v <= latestVersion; v++) {
    upgrades[`v${v}`] = {
      toVersion: v,
      upgradeReducer: (document: unknown) => document,
      description: "",
    };
  }
  return {
    documentType: DOC_TYPE,
    latestVersion,
    supportedVersions: Array.from({ length: latestVersion }, (_, i) => i + 1),
    upgrades,
  } as unknown as NonNullable<DocumentModelLib["upgradeManifests"]>[number];
}

function fakePackage(
  modules: DocumentModelLib<any>["documentModels"],
  manifests: ReturnType<typeof fakeManifest>[] = [],
): DocumentModelLib {
  return {
    documentModels: modules,
    editors: [],
    upgradeManifests: manifests,
  } as unknown as DocumentModelLib;
}

function fakePackageManager(initial: DocumentModelLib[]): IPackageManager & {
  emit: (packages: DocumentModelLib[]) => void;
} {
  const listeners = new Set<IPackagesListener>();
  const manager = {
    registryUrl: null,
    packages: initial,
    addPackage: () => {
      throw new Error("not implemented");
    },
    addPackages: () => [],
    removePackage: () => undefined,
    updateLocalPackage: () => undefined,
    subscribe: (handler: IPackagesListener) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    getPackageSource: () => null,
    getPackageVersion: () => undefined,
    getRegistryPackages: () => [],
    addLocalPackage: () => undefined,
    load: () => {
      throw new Error("not implemented");
    },
    emit(packages: DocumentModelLib[]) {
      manager.packages = packages;
      for (const listener of listeners) {
        listener({ packages });
      }
    },
  };
  return manager as unknown as IPackageManager & {
    emit: (packages: DocumentModelLib[]) => void;
  };
}

/**
 * Reproduces the Vetra studio "release v2" flow at the registry level.
 *
 * In `ph dev --watch` (main-thread reactor, the default), the studio entry
 * hot-swaps the local package via updateLocalPackage on vite HMR — no page
 * reload. setVetraPackageManager's subscription then re-registers the
 * package's modules into the live reactor registry. When the regenerated
 * package contains [v1, v2] of a model whose v1 is already registered, the
 * duplicate-recovery in updateReactorClientDocumentModels unregisters ALL
 * versions of the duplicated type (unregisterModules is type-scoped) and
 * re-registers only the duplicates — silently dropping the new v2 module.
 *
 * The reactor registry then disagrees with the package manager: the UI
 * (useDocumentModelModules reads the package manager) offers the upgrade,
 * but reactorClient.upgradeDocument resolves the latest version from the
 * registry, sees v1, and silently no-ops. The upgrade-confirmation modal's
 * preview (registry.getLatestVersion) renders null for the same reason.
 */
describe("vetra package manager registry sync across a v2 release", () => {
  let registry: DocumentModelRegistry;

  beforeEach(() => {
    registry = new DocumentModelRegistry();
    (globalThis as { window?: unknown }).window = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true,
      ph: {
        reactorClientModule: {
          reactorModule: {
            documentModelRegistry: registry,
          },
        },
      },
    };
  });

  it("reports a missing managed registry handoff instead of silently serving stale plans", () => {
    const client = window.ph!.reactorClientModule;
    delete window.ph!.reactorClientModule;
    const original = notes("title");
    const edited = notes("body");
    const manager = fakePackageManager([original]);
    const packages = setVetraPackageManager(manager);
    const boot = packages.snapshot;
    registry.registerModules(...boot.models);
    registry.registerIndexPackages(...boot.indexes);

    window.ph!.reactorClientModule = client;
    manager.emit([original]); // The package version became available.
    expect(() => manager.emit([edited])).toThrow(
      /bindRegistry.*rebuild Connect/i,
    );
    expect(registry.getModule("test/note")).toBe(original.documentModels[0]);
    expect(registry.getIndexPackages()).toEqual(boot.indexes);
    expect(packages.snapshot).toBe(boot);
    packages.bindRegistry(registry, boot);
    manager.emit([edited]);
    expect(registry.getModule("test/note")).toBe(edited.documentModels[0]);
  });

  it("requires the actual boot snapshot even when managed exports disappeared before publication", () => {
    const client = window.ph!.reactorClientModule;
    delete window.ph!.reactorClientModule;
    const manager = fakePackageManager([
      { ...notes("title"), documentModels: [] },
    ]);
    const packages = setVetraPackageManager(manager);
    const boot = packages.snapshot;
    registry.registerIndexPackages(...boot.indexes);
    manager.emit([]);
    window.ph!.reactorClientModule = client;
    expect(() => manager.emit([fakePackage([fakeModule(1)])])).toThrow(
      /bindRegistry/,
    );
    packages.bindRegistry(registry, boot);
    expect(registry.getIndexPackages()).toEqual([]);
  });

  it("keeps legacy packages live when the registry is published after setup", () => {
    const client = window.ph!.reactorClientModule;
    delete window.ph!.reactorClientModule;
    const original = fakePackage([fakeModule(1)]);
    const manager = fakePackageManager([original]);
    setVetraPackageManager(manager);
    registry.registerModules(...original.documentModels);
    window.ph!.reactorClientModule = client;
    const edited = fakePackage(
      [fakeModule(1), fakeModule(2)],
      [fakeManifest(2)],
    );
    manager.emit([edited]);
    expect(registry.getModule(DOC_TYPE, 1)).toBe(edited.documentModels[0]);
    expect(registry.getModule(DOC_TYPE, 2)).toBe(edited.documentModels[1]);
    manager.emit([]);
    expect(registry.getAllModules()).toEqual([]);
  });

  it("leaves the previous host untouched during a deferred or remote-only boot", () => {
    const previous = notes("title");
    const oldManager = fakePackageManager([previous]);
    setVetraPackageManager(oldManager);
    const manager = fakePackageManager([notes("body")]);
    const packages = setVetraPackageManager(manager, { deferRegistry: true });
    const boot = packages.snapshot;
    const replacement = new DocumentModelRegistry();
    replacement.registerModules(...boot.models);
    replacement.registerIndexPackages(...boot.indexes);
    manager.emit([]);
    oldManager.emit([]);
    expect(registry.getModule("test/note")).toBe(previous.documentModels[0]);
    expect(registry.getIndexPackages()).toEqual(
      collectVetraModels([previous]).indexes,
    );
    packages.bindRegistry(replacement, boot);
    expect(replacement.getAllModules()).toEqual([]);
    expect(replacement.getIndexPackages()).toEqual([]);
  });

  it.each(["refusal", "approval"])(
    "uses the store %s on a cold load, forwards it once and releases the old subscription",
    (decision) => {
      const source = (value: string) => ({
        ...notes("title"),
        indexSelectorPrograms: [
          sealIndexSelectorProgram({
            id: ["test/note", 1, "byRisk", "select"],
            toolchain: "test",
            revision: 1,
            body: ["array", [["literal", value]]],
          }),
        ],
      });
      const cold = source("LOW");
      const approved = source("HIGHER");
      const manager = fakePackageManager([cold]);
      const notify = vi.fn();
      manager.onIndexSelectorRefusal = notify;
      manager.onIndexSelectorApproval = notify;
      const packages = setVetraPackageManager(manager, { deferRegistry: true });
      const boot = packages.snapshot;
      registry.registerIndexPackages(...boot.indexes);
      registry.registerModules(...boot.models);
      const digest = (decision === "refusal" ? cold : approved)
        .indexSelectorPrograms[0].artifactDigest;
      const announce = () =>
        decision === "refusal"
          ? registry.recordSelectorRefusal(digest)
          : registry.recordSelectorApproval(digest);
      announce();
      packages.bindRegistry(registry, boot);
      announce();
      expect(notify).toHaveBeenCalledExactlyOnceWith(digest);
      manager.emit([approved]);
      expect(registry.getIndexPackages()).toEqual(
        collectVetraModels([approved]).indexes,
      );
      expect(() => manager.emit([cold])).toThrow(/revision/);
      packages.dispose();
      registry.recordSelectorRefusal("after disposal");
      registry.recordSelectorApproval("after disposal");
      expect(notify).toHaveBeenCalledOnce();
    },
  );

  it("catches up a rebuild during boot, then accepts edits, rollback and removal", () => {
    const client = window.ph!.reactorClientModule;
    delete window.ph!.reactorClientModule;
    const original = notes("title");
    const edited = notes("body");
    const manager = fakePackageManager([original]);
    const packages = setVetraPackageManager(manager);
    const boot = packages.snapshot;
    registry.registerIndexPackages(...boot.indexes);
    registry.registerModules(...boot.models);
    manager.emit([edited]);
    packages.bindRegistry(registry, boot);
    expect(registry.getModule("test/note")).toBe(edited.documentModels[0]);
    expect(registry.getIndexPackages()).toEqual(
      collectVetraModels([edited]).indexes,
    );

    window.ph!.reactorClientModule = client;
    const rebuilt = notes("body");
    manager.emit([rebuilt]);
    expect(registry.getModule("test/note")).toBe(rebuilt.documentModels[0]);
    expect(() => manager.emit([rebuilt, original])).toThrow(
      /Conflicting indexes/,
    );
    expect(registry.getModule("test/note")).toBe(rebuilt.documentModels[0]);
    expect(registry.getIndexPackages()).toEqual(
      collectVetraModels([rebuilt]).indexes,
    );
    manager.emit([original]);
    expect(registry.getModule("test/note")).toBe(original.documentModels[0]);
    expect(registry.getIndexPackages()).toEqual(boot.indexes);
    manager.emit([]);
    expect(registry.getAllModules()).toEqual([]);
    expect(registry.getIndexPackages()).toEqual([]);
  });

  it("tracks late installs and whole family updates while the worker starts", () => {
    delete window.ph!.reactorClientModule;
    const original = notes("title");
    const manager = fakePackageManager([original]);
    const packages = setVetraPackageManager(manager);
    const boot = packages.snapshot;
    registry.registerIndexPackages(...boot.indexes);
    registry.registerModules(...boot.models);
    packages.bindRegistry(registry, boot);

    const versions = () =>
      fakePackage([fakeModule(1), fakeModule(2)], [fakeManifest(2)]);
    manager.emit([original, versions()]);
    expect(registry.getModule("test/note")).toBe(original.documentModels[0]);
    expect(registry.getSupportedVersions(DOC_TYPE)).toEqual([1, 2]);
    const updated = versions();
    manager.emit([updated]);
    expect(registry.getModule(DOC_TYPE, 1)).toBe(updated.documentModels[0]);
    expect(registry.getModule(DOC_TYPE, 2)).toBe(updated.documentModels[1]);
    expect(registry.getUpgradeManifest(DOC_TYPE)).toBe(
      updated.upgradeManifests![0],
    );
    expect(registry.getIndexPackages()).toEqual([]);
    expect(() => registry.getModule("test/note")).toThrow();
  });

  it("retires packages removed while booting, including their upgrade manifests", () => {
    delete window.ph!.reactorClientModule;
    const manager = fakePackageManager([
      notes("title"),
      fakePackage([fakeModule(1), fakeModule(2)], [fakeManifest(2)]),
    ]);
    const packages = setVetraPackageManager(manager);
    const boot = packages.snapshot;
    manager.emit([]);
    registry.registerIndexPackages(...boot.indexes);
    registry.registerModules(...boot.models);
    registry.registerUpgradeManifests(...boot.upgradeManifests);
    packages.bindRegistry(registry, boot);
    expect(registry.getAllModules()).toEqual([]);
    expect(registry.getIndexPackages()).toEqual([]);
    expect(() => registry.getUpgradeManifest(DOC_TYPE)).toThrow();
  });

  it("detaches failed or superseded boots and refuses a late registry binding", () => {
    delete window.ph!.reactorClientModule;
    const manager = fakePackageManager([notes("title")]);
    const failed = setVetraPackageManager(manager);
    const boot = failed.snapshot;
    registry.registerModules(...boot.models);
    registry.registerIndexPackages(...boot.indexes);
    failed.bindRegistry(registry, boot);
    failed.dispose();
    manager.emit([]);
    expect(registry.getAllModules()).toEqual(boot.models);

    const stale = setVetraPackageManager(manager);
    const replacement = setVetraPackageManager(fakePackageManager([]));
    expect(stale.signal.aborted).toBe(true);
    expect(() => stale.bindRegistry(registry, boot)).toThrow();
    replacement.bindRegistry(registry, boot);
    expect(registry.getAllModules()).toEqual([]);
    expect(registry.getIndexPackages()).toEqual([]);
  });

  it("retains the registry's independent model if an incoming package conflicts", () => {
    const installed = notes("title");
    registry.registerModules(...installed.documentModels);
    const manager = fakePackageManager([]);
    setVetraPackageManager(manager);
    expect(() => manager.emit([notes("body")])).toThrow(/Conflicting indexes/);
    manager.emit([fakePackage([fakeModule(1)])]);
    expect(registry.getModule("test/note")).toBe(installed.documentModels[0]);
    expect(registry.getIndexPackages()).toEqual([]);
    expect(registry.getSupportedVersions(DOC_TYPE)).toEqual([1]);
  });

  it("skips an invalid legacy manifest even beside an indexed package", () => {
    const invalid = { ...fakeManifest(2), documentType: "" };
    const report = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const legacy = fakePackage(
      [fakeModule(1), fakeModule(2)],
      [invalid, fakeManifest(2)],
    );
    const indexed = {
      ...fakePackage([]),
      manifest: { name: "@app/reports" } as DocumentModelLib["manifest"],
      indexRestrictions: [],
    };
    try {
      const manager = fakePackageManager([legacy, indexed]);
      setVetraPackageManager(manager);
      expect(registry.getSupportedVersions(DOC_TYPE)).toEqual([1, 2]);
      expect(registry.getUpgradeManifest(DOC_TYPE).latestVersion).toBe(2);
      expect(report).toHaveBeenCalledWith(
        "Failed to register upgrade manifest:",
        expect.any(Error),
      );
      expect(() =>
        manager.emit([{ ...indexed, upgradeManifests: [invalid] }]),
      ).toThrow(/documentType/);
      expect(() =>
        manager.emit([
          {
            ...fakePackage([]),
            manifest: indexed.manifest,
            upgradeManifests: [invalid],
          },
        ]),
      ).toThrow(/documentType/);
      expect(registry.getSupportedVersions(DOC_TYPE)).toEqual([1, 2]);
      expect(registry.getIndexPackages()).toHaveLength(1);
    } finally {
      report.mockRestore();
    }
  });

  it("installs and replaces package restrictions with no models, including removal", () => {
    const packageOnly = (field: string): DocumentModelLib => ({
      ...fakePackage([]),
      manifest: { name: "@acme/reports" } as DocumentModelLib["manifest"],
      indexRestrictions: [
        {
          documentType: DOC_TYPE,
          version: 1,
          deny: [["state", "global", field]],
        },
      ],
    });
    const manager = fakePackageManager([packageOnly("a")]);
    setVetraPackageManager(manager);
    expect(registry.getIndexPackages()).toEqual([
      {
        packageName: "@acme/reports",
        indexRestrictions: packageOnly("a").indexRestrictions,
      },
    ]);
    manager.emit([packageOnly("b")]);
    expect(registry.getIndexPackages()).toEqual([
      {
        packageName: "@acme/reports",
        indexRestrictions: packageOnly("b").indexRestrictions,
      },
    ]);
    manager.emit([]);
    expect(registry.getIndexPackages()).toEqual([]);
  });

  it("keeps its previous subscription if a new manager supplies malformed exports", () => {
    const manager = fakePackageManager([fakePackage([fakeModule(1)])]);
    setVetraPackageManager(manager);
    const invalid = fakePackageManager([
      { ...fakePackage([]), indexRestrictions: [] },
    ]);
    expect(() => setVetraPackageManager(invalid)).toThrow();
    manager.emit([]);
    expect(registry.getAllModules()).toEqual([]);
  });

  it("withdraws the previous manager's plans, versions and upgrade manifest on the same registry", () => {
    const manager = fakePackageManager([
      {
        ...fakePackage([fakeModule(1), fakeModule(2)], [fakeManifest(2)]),
        manifest: { name: "@app/reports" } as DocumentModelLib["manifest"],
        indexRestrictions: [],
      },
    ]);
    setVetraPackageManager(manager);
    expect(registry.getIndexPackages()).toHaveLength(1);
    setVetraPackageManager(fakePackageManager([]));
    expect(registry.getIndexPackages()).toEqual([]);
    expect(registry.getAllModules()).toEqual([]);
    expect(() => registry.getUpgradeManifest(DOC_TYPE)).toThrow();
    manager.emit([fakePackage([fakeModule(1)])]);
    expect(registry.getAllModules()).toEqual([]);
  });

  it("keeps versions outside the manager when an owned model is reloaded or removed", () => {
    const installed = fakeModule(1);
    registry.registerModules(installed);
    const manager = fakePackageManager([fakePackage([fakeModule(2)])]);
    setVetraPackageManager(manager);
    manager.emit([fakePackage([fakeModule(2)])]);
    expect(registry.getModule(DOC_TYPE, 1)).toBe(installed);
    manager.emit([]);
    expect(registry.getAllModules()).toEqual([installed]);
  });

  it("keeps the new v2 module when the local package regenerates with [v1, v2]", () => {
    // Boot: the project has only v1 (fresh model, first codegen).
    const packageManager = fakePackageManager([fakePackage([fakeModule(1)])]);
    setVetraPackageManager(packageManager);
    expect(registry.getSupportedVersions(DOC_TYPE)).toEqual([1]);

    // Release v2: codegen regenerates the package; vite HMR swaps it in
    // place. The regenerated barrel exports BOTH versions plus the upgrade
    // manifest (see test/versioned-documents/document-models).
    (
      packageManager as unknown as {
        emit: (packages: DocumentModelLib[]) => void;
      }
    ).emit([fakePackage([fakeModule(1), fakeModule(2)], [fakeManifest(2)])]);

    // The manifest is swapped in correctly...
    expect(registry.getUpgradeManifest(DOC_TYPE).latestVersion).toBe(2);
    // ...but the v2 module must also survive the re-registration. Today it
    // is dropped: registerModules succeeds for v2, then the duplicate
    // recovery for v1 unregisters the whole type and re-registers only v1.
    expect(registry.getSupportedVersions(DOC_TYPE)).toEqual([1, 2]);
    expect(registry.getLatestVersion(DOC_TYPE)).toBe(2);
  });

  it("keeps v2 across repeated regenerations (every HMR update drops it again)", () => {
    const packageManager = fakePackageManager([fakePackage([fakeModule(1)])]);
    setVetraPackageManager(packageManager);

    const emit = (
      packageManager as unknown as {
        emit: (packages: DocumentModelLib[]) => void;
      }
    ).emit.bind(packageManager);

    // The release flow regenerates more than once (release action, then the
    // pending schema edit); each update carries [v1, v2]. v2 can never
    // survive: any batch containing both a duplicate (v1) and a new version
    // (v2) of the same type purges the new version.
    emit([fakePackage([fakeModule(1), fakeModule(2)], [fakeManifest(2)])]);
    emit([fakePackage([fakeModule(1), fakeModule(2)], [fakeManifest(2)])]);

    expect(registry.getSupportedVersions(DOC_TYPE)).toEqual([1, 2]);
  });
});
