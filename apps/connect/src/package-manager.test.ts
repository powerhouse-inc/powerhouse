// @vitest-environment happy-dom
import workflowPkg from "@powerhousedao/workflow/package.json" with { type: "json" };
import {
  createPHStore,
  PHStoreProvider,
  useAppModuleById,
  useAppModules,
  useDocumentModelModules,
  useEditorModules,
} from "@powerhousedao/reactor-browser";
import type { DocumentModelLib } from "@powerhousedao/shared/document-model";
import { renderHook } from "@testing-library/react";
import {
  defineDocumentModel,
  materialize,
  ph,
  sealIndexSelectorProgram,
} from "document-model";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BrowserPackageManager,
  declareExternalPackagesLayer,
  LAYER_ORDER,
  sharedDepMismatchWarnings,
} from "./package-manager.js";

// Reached through a lazy `import()`, so the fake stands in for the code-split
// chunk without pulling the package's editors in here.
vi.mock("@powerhousedao/workflow", () => ({
  manifest: { name: "@powerhousedao/workflow" },
  indexes: undefined,
  indexRestrictions: undefined,
  indexSelectorPrograms: undefined,
  upgradeManifests: [],
  documentModels: [],
  editors: [],
}));

// Core's registration is tested in connect-core; this tracks what is live.
const activeRoutes = vi.hoisted(() => new Set<string>());
const routeHolds = vi.hoisted(() => ({ count: 0 }));
vi.mock("@powerhousedao/connect-core/router", () => ({
  holdConnectRoutes: () => {
    routeHolds.count++;
    return () => {
      routeHolds.count--;
    };
  },
  registerPackageRoutes: (routes: { id: string }[]) => {
    for (const route of routes) activeRoutes.add(route.id);
    return () => {
      for (const route of routes) activeRoutes.delete(route.id);
    };
  },
}));

const WORKFLOW = "@powerhousedao/workflow";
const LISTED = "@acme/listed";
const COMMON = "Common";

const HOST_VERSIONS = {
  "document-model": "1.4.0",
  "reactor-browser": "3.2.1",
  "design-system": "2.0.0",
};

describe("sharedDepMismatchWarnings", () => {
  it("returns nothing when the host has no version table or the package.json is missing", () => {
    // A dev / vendor-off host has no table to compare against, and an
    // unfetchable package.json means the check cannot run — both are
    // silent, never a warning.
    expect(
      sharedDepMismatchWarnings(
        { peerDependencies: { "reactor-browser": ">=9.0.0" } },
        null,
      ),
    ).toEqual([]);
    expect(sharedDepMismatchWarnings(null, HOST_VERSIONS)).toEqual([]);
  });

  it("flags only the shared-dep ranges the host version does not satisfy", () => {
    const warnings = sharedDepMismatchWarnings(
      {
        // "document-model" is satisfied by the host (>=1.0.0 vs 1.4.0) and
        // "left-pad" is not a shared dep — both must stay out of the output.
        peerDependencies: {
          "reactor-browser": ">=9.0.0",
          "document-model": ">=1.0.0",
        },
        dependencies: { "left-pad": "^1.0.0" },
      },
      HOST_VERSIONS,
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("reactor-browser");
    expect(warnings[0]).toContain(">=9.0.0");
    expect(warnings[0]).toContain("3.2.1");
  });
});

describe("BrowserPackageManager.init — flag-gated local packages", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function manager() {
    return new BrowserPackageManager("test", null);
  }

  it("does not register workflow with the flag off", async () => {
    const pm = manager();
    await pm.init(undefined, undefined, false);
    expect(pm.getPackageSource(WORKFLOW)).toBeNull();
  });

  it("registers the workflow package by manifest name and package.json version when the flag is on", async () => {
    const pm = manager();
    await pm.init(undefined, undefined, true);
    expect(pm.getPackageSource(WORKFLOW)).toBe("common");
    expect(pm.getPackageVersion(WORKFLOW)).toBe(workflowPkg.version);
  });

  it("registers a package the host lists, as the bundled packages module does", async () => {
    const pm = manager();
    await pm.init(undefined, undefined, false);
    expect(pm.getPackageSource(LISTED)).toBeNull();
    pm.addLocalPackage(
      LISTED,
      { manifest: { name: LISTED }, documentModels: [], editors: [] } as never,
      "1.2.3",
    );
    expect(pm.getPackageSource(LISTED)).toBe("common");
    expect(pm.getPackageVersion(LISTED)).toBe("1.2.3");
  });
});

describe("BrowserPackageManager.init — packages stored from an earlier visit", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  /** What an earlier visit left in the browser: each package by its spec. */
  function storedFromEarlierVisit(specs: [name: string, spec: string][]) {
    window.localStorage.setItem(
      "test:PH_PACKAGES",
      JSON.stringify(
        specs.map(([name, spec]) => [
          name,
          {
            name,
            importUrl: null,
            stylesheetUrl: null,
            version: spec.slice(name.length + 1),
            spec,
          },
        ]),
      ),
    );
  }

  it("leaves a package the deployment configures to the configured version, never the stored one", async () => {
    storedFromEarlierVisit([
      ["@acme/notes", "@acme/notes@1.0.0"],
      ["@acme/extra", "@acme/extra@0.1.0"],
    ]);
    const pm = new BrowserPackageManager("test", null);
    const added = vi
      .spyOn(pm, "addPackage")
      .mockResolvedValue({ type: "success", package: {} as never });
    await pm.init(undefined, undefined, false, true, ["@acme/notes@2.0.0"]);
    const specs = added.mock.calls.map(([spec]) => spec);
    // The configured version is installed right after init; the stored one
    // would only be fetched to be replaced (or refused, if it predates this
    // Connect's rules).
    expect(specs).not.toContain("@acme/notes@1.0.0");
    // A package the person added themselves comes back as they left it.
    expect(specs).toContain("@acme/extra@0.1.0");
  });
});

describe("BrowserPackageManager.init — the generic chrome's editors", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  // What core's views read: the store's package manager, through reactor-browser's hooks.
  async function modulesFor(genericChrome: boolean) {
    const pm = new BrowserPackageManager("test", null);
    await pm.init(undefined, undefined, false, genericChrome);
    const store = createPHStore();
    store.vetraPackageManager = pm;
    const { result } = renderHook(
      () => ({
        app: useAppModuleById("GenericDriveExplorer"),
        apps: useAppModules(),
        editors: useEditorModules(),
        models: useDocumentModelModules(),
      }),
      {
        wrapper: ({ children }) =>
          createElement(PHStoreProvider, { store, children }),
      },
    );
    return { pm, ...result.current };
  }

  it("registers common's drive explorer and editors with the generic chrome", async () => {
    const { app, editors, pm } = await modulesFor(true);
    expect(app?.config.id).toBe("GenericDriveExplorer");
    expect(editors?.map((e) => e.config.id)).toContain(
      "document-model-editor-v2",
    );
    expect(pm.getPackageSource(COMMON)).toBe("common");
  });

  it("registers common's document models only without it", async () => {
    const { app, apps, editors, models, pm } = await modulesFor(false);
    expect(app).toBeUndefined();
    expect(apps).toEqual([]);
    expect(editors).toEqual([]);
    expect(models?.map((m) => m.documentModel.global.id)).toContain(
      "powerhouse/document-drive",
    );
    expect(pm.getPackageSource(COMMON)).toBe("common");
  });
});

describe("BrowserPackageManager — the development warning for the project's legacy document models", () => {
  const TODO_WARNING =
    "Warning: This project has legacy document models (acme/todo). " +
    "6.4 removes support for them. " +
    "Run `ph migrate --document-models` to convert them, " +
    "or write document models with defineDocumentModel (`ph generate document-model --name <name>`).";
  let warnings: string[];

  beforeEach(() => {
    window.localStorage.clear();
    warnings = [];
    vi.spyOn(console, "warn").mockImplementation((...parts: unknown[]) => {
      warnings.push(parts.map(String).join(" "));
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const legacyModel = (id: string) => ({ documentModel: { global: { id } } });

  function modelWithDefinition() {
    const model = defineDocumentModel({
      id: "acme/note",
      name: "Note",
      description: "",
      extension: "note",
      version: 1,
      author: { name: "Powerhouse" },
      scopes: {
        global: {
          schema: ph.object("NoteState", {
            fields: { title: ph.String({ required: true }) },
          }),
          initialValue: { title: "" },
        },
        local: { schema: null, initialValue: {} },
      },
    });
    return materialize(model.version({ modules: [] }));
  }

  const project = (documentModels: unknown[]) =>
    ({
      manifest: { name: "todo-project" },
      documentModels,
      editors: [],
    }) as unknown as DocumentModelLib;

  it("never announces an old project version with a newly installed index catalog", async () => {
    const pm = new BrowserPackageManager("test", null);
    const pending = Promise.withResolvers<Response>();
    vi.spyOn(globalThis, "fetch").mockReturnValueOnce(pending.promise);
    const initial = {
      ...project([modelWithDefinition()]),
      indexRestrictions: [],
    };
    const seen: Array<string | undefined> = [];
    pm.subscribe(() => seen.push(pm.getPackageVersion("todo-project")));
    pm.updateLocalPackage(initial, "1.0.0");
    pm.updateLocalPackage(initial);
    pm.updateLocalPackage(initial, "3.0.0");
    pending.resolve(Response.json({ version: "2.0.0" }));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(seen).toEqual(["1.0.0", undefined, "3.0.0"]);
    expect(pm.getPackageVersion("todo-project")).toBe("3.0.0");
  });

  it("keeps the installed selector when a local update reuses its revision for different code", () => {
    const pm = new BrowserPackageManager("test", null);
    const selector = (value: string, revision: number) =>
      sealIndexSelectorProgram({
        id: ["acme/note", 1, "byRisk", "select"],
        toolchain: "test",
        revision,
        body: ["array", [["literal", value]]],
      });
    const initial = {
      ...project([modelWithDefinition()]),
      indexSelectorPrograms: [selector("LOW", 1)],
    };
    pm.updateLocalPackage(initial, "1.0.0");
    const updated = vi.fn();
    pm.subscribe(updated);
    expect(() =>
      pm.updateLocalPackage(
        { ...initial, indexSelectorPrograms: [selector("HIGHER", 1)] },
        "2.0.0",
      ),
    ).toThrow(/revision/);
    expect(pm.localPackage).toBe(initial);
    expect(pm.getPackageVersion("todo-project")).toBe("1.0.0");
    expect(updated).not.toHaveBeenCalled();
    pm.updateLocalPackage(
      { ...initial, indexSelectorPrograms: [selector("HIGHER", 2)] },
      "2.0.0",
    );
    expect(pm.getPackageVersion("todo-project")).toBe("2.0.0");
    expect(updated).toHaveBeenCalledOnce();
    expect(() =>
      pm.updateLocalPackage(
        { ...initial, indexSelectorPrograms: [selector("HIGHER", 1)] },
        "3.0.0",
      ),
    ).toThrow(/revision/);
    expect(pm.getPackageVersion("todo-project")).toBe("2.0.0");
    expect(updated).toHaveBeenCalledOnce();
    pm.updateLocalPackage(initial, "1.0.0");
    expect(pm.localPackage).toBe(initial);
    expect(updated).toHaveBeenCalledTimes(2);
  });

  function localSelectors(...values: string[]) {
    return {
      ...project([modelWithDefinition()]),
      indexSelectorPrograms: values.map((value, i) =>
        sealIndexSelectorProgram({
          id: ["acme/note", 1, `byRisk${i}`, "select"],
          toolchain: "test",
          revision: 1,
          body: ["array", [["literal", value]]],
        }),
      ),
    };
  }

  it("requires confirmation of every conflicting selector in the pending project", () => {
    const pm = new BrowserPackageManager("test", null);
    const initial = localSelectors("wrong", "stale");
    const repair = localSelectors("low", "higher");
    const saved = localSelectors("low", "current");
    pm.updateLocalPackage(initial, "1");
    const notify = vi.fn();
    pm.subscribe(notify);
    expect(() => pm.updateLocalPackage(repair, "2")).toThrow(/revision/);
    expect(() => pm.updateLocalPackage(saved, "3")).toThrow(/revision/);
    const [first, second] = saved.indexSelectorPrograms;
    pm.onIndexSelectorApproval(
      localSelectors("no", "no", "unrelated").indexSelectorPrograms[2]
        .artifactDigest,
    );
    pm.onIndexSelectorApproval(first.artifactDigest);
    expect(pm.localPackage).toBe(initial);
    expect(notify).not.toHaveBeenCalled();
    pm.onIndexSelectorApproval(second.artifactDigest);
    pm.onIndexSelectorApproval(second.artifactDigest);
    expect(pm.localPackage).toBe(saved);
    expect(notify).toHaveBeenCalledOnce();
    expect(() => pm.updateLocalPackage(initial)).toThrow(/revision/);
    expect(pm.localPackage).toBe(saved);
  });

  it("can save an exact correction after its approval and ignores an approval after removal", () => {
    const pm = new BrowserPackageManager("test", null);
    const wrong = localSelectors("wrong");
    const approved = localSelectors("approved");
    pm.updateLocalPackage(wrong, "1");
    pm.onIndexSelectorApproval(
      approved.indexSelectorPrograms[0].artifactDigest,
    );
    expect(() => pm.updateLocalPackage(localSelectors("another"), "2")).toThrow(
      /revision/,
    );
    pm.updateLocalPackage(approved, "3");
    expect(pm.localPackage).toBe(approved);
    const stale = new BrowserPackageManager("test", null);
    stale.updateLocalPackage(wrong, "1");
    expect(() => stale.updateLocalPackage(approved, "2")).toThrow(/revision/);
    stale.removePackage("Local");
    stale.onIndexSelectorApproval(
      approved.indexSelectorPrograms[0].artifactDigest,
    );
    expect(stale.localPackage).toBeUndefined();
  });

  it.each([false, true])(
    "retries only the last project save when both store refusals arrive (reversed %s)",
    (reverse) => {
      const pm = new BrowserPackageManager("test", null);
      const wrong = localSelectors("bad", "old");
      const superseded = localSelectors("first", "second");
      const repair = localSelectors("low", "higher");
      pm.updateLocalPackage(wrong, "1.0.0");
      const updated = vi.fn();
      pm.subscribe(updated);
      expect(() => pm.updateLocalPackage(superseded, "1.0.1")).toThrow(
        /revision/,
      );
      expect(() => pm.updateLocalPackage(repair, "1.0.2")).toThrow(/revision/);
      pm.onIndexSelectorRefusal(
        superseded.indexSelectorPrograms[0].artifactDigest,
      );
      const order = wrong.indexSelectorPrograms.slice();
      if (reverse) order.reverse();
      pm.onIndexSelectorRefusal(order[0].artifactDigest);
      expect(updated).not.toHaveBeenCalled();
      expect(pm.localPackage).toBe(wrong);
      pm.onIndexSelectorRefusal(order[1].artifactDigest);
      pm.onIndexSelectorRefusal(order[1].artifactDigest);
      expect(pm.localPackage).toBe(repair);
      expect(updated).toHaveBeenCalledOnce();
      expect(pm.getPackageVersion("todo-project")).toBe("1.0.2");
      expect(() => pm.updateLocalPackage(wrong, "2.0.0")).toThrow(/revision/);
    },
  );

  it.each(["removal", "save", "invalid save", "rejected repair"])(
    "discards a pending selector repair on %s",
    (reason) => {
      const pm = new BrowserPackageManager("test", null);
      const wrong = localSelectors("bad");
      const repair = localSelectors("low");
      pm.updateLocalPackage(wrong, "1.0.0");
      expect(() => pm.updateLocalPackage(repair, "1.0.1")).toThrow(/revision/);
      if (reason === "removal") pm.removePackage("Local");
      if (reason === "save") pm.updateLocalPackage(wrong, "1.0.2");
      if (reason === "invalid save")
        expect(() =>
          pm.updateLocalPackage({
            ...repair,
            indexRestrictions: [null],
          } as unknown as DocumentModelLib),
        ).toThrow();
      if (reason === "rejected repair")
        pm.onIndexSelectorRefusal(
          repair.indexSelectorPrograms[0].artifactDigest,
        );
      const current = pm.localPackage;
      const updated = vi.fn();
      pm.subscribe(updated);
      pm.onIndexSelectorRefusal(wrong.indexSelectorPrograms[0].artifactDigest);
      expect(pm.localPackage).toBe(current);
      expect(updated).not.toHaveBeenCalled();
    },
  );

  it.each(["rollback", "reinstall", "unchanged sibling"])(
    "applies the latest save after a late selector refusal during %s",
    (action) => {
      const pm = new BrowserPackageManager("test", null);
      const wrong = localSelectors("bad", "unchanged");
      const repair = localSelectors("low", "unchanged");
      pm.updateLocalPackage(wrong, "1.0.0");
      if (action === "reinstall") pm.removePackage("Local");
      if (action === "rollback")
        pm.updateLocalPackage(
          {
            ...project([modelWithDefinition()]),
            indexSelectorPrograms: [
              sealIndexSelectorProgram({
                id: ["acme/note", 1, "byRisk0", "select"],
                toolchain: "test",
                revision: 2,
                body: ["array", [["literal", "other"]]],
              }),
            ],
          },
          "2.0.0",
        );
      expect(() => pm.updateLocalPackage(repair, "1.0.1")).toThrow(/revision/);
      const updated = vi.fn();
      pm.subscribe(updated);
      if (action === "unchanged sibling") {
        pm.onIndexSelectorRefusal(
          wrong.indexSelectorPrograms[1].artifactDigest,
        );
        expect(updated).not.toHaveBeenCalled();
      }
      pm.onIndexSelectorRefusal(wrong.indexSelectorPrograms[0].artifactDigest);
      expect(pm.localPackage).toBe(repair);
      expect(pm.getPackageVersion("todo-project")).toBe("1.0.1");
      expect(updated).toHaveBeenCalledOnce();
    },
  );

  it("explains a cold store refusal and lets the approved selector replace the rejected body", ({
    onTestFinished,
  }) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => {
      log.mockRestore();
    });
    const pm = new BrowserPackageManager("test", null);
    const source = (answer: string) => ({
      ...project([modelWithDefinition()]),
      indexSelectorPrograms: [
        sealIndexSelectorProgram({
          id: ["acme/note", 1, "byRisk", "select"],
          toolchain: "test",
          revision: 1,
          body: ["array", [["literal", answer]]],
        }),
      ],
    });
    const wrong = source("LOW");
    const fixed = source("HIGHER");
    pm.updateLocalPackage(wrong, "1.0.0");
    pm.onIndexSelectorRefusal(wrong.indexSelectorPrograms[0].artifactDigest);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("acme/note@1.byRisk at revision 1"),
    );
    pm.updateLocalPackage(fixed, "2.0.0");
    expect(pm.localPackage).toBe(fixed);
    expect(() => pm.updateLocalPackage(wrong, "3.0.0")).toThrow(/revision/);
    expect(pm.localPackage).toBe(fixed);
  });

  it("rejects an invalid index update before changing the project or notifying subscribers", () => {
    const pm = new BrowserPackageManager("test", null);
    const valid = {
      ...project([modelWithDefinition()]),
      indexRestrictions: [],
    };
    pm.updateLocalPackage(valid, "1.0.0");
    const updated = vi.fn();
    pm.subscribe(updated);
    const invalid = {
      ...valid,
      indexRestrictions: [{}],
    } as unknown as DocumentModelLib;
    expect(() => pm.updateLocalPackage(invalid, "2.0.0")).toThrow();
    expect(pm.localPackage).toBe(valid);
    expect(pm.packages).toEqual([valid]);
    expect(pm.getPackageVersion("todo-project")).toBe("1.0.0");
    expect(updated).not.toHaveBeenCalled();
    const broken = {
      ...project([modelWithDefinition()]),
      upgradeManifests: [{ upgrades: {} }],
    } as unknown as DocumentModelLib;
    expect(() => pm.updateLocalPackage(broken, "2.0.0")).toThrow(
      /documentType/,
    );
    expect(pm.localPackage).toBe(valid);
    expect(pm.getPackageVersion("todo-project")).toBe("1.0.0");
    expect(updated).not.toHaveBeenCalled();
    const fixed = {
      ...project([modelWithDefinition()]),
      indexRestrictions: [],
    };
    pm.updateLocalPackage(fixed, "2.0.0");
    expect(pm.localPackage).toBe(fixed);
  });

  it("keeps a failed local install out of the registry and the local name set", () => {
    const pm = new BrowserPackageManager("test", null);
    const invalid = {
      ...project([]),
      indexes: { broken: null },
    } as unknown as DocumentModelLib;
    expect(() => pm.addLocalPackage("@test/failed", invalid)).toThrow();
    expect(pm.packages).toEqual([]);
    expect(pm.getPackageSource("@test/failed")).toBeNull();
  });

  it("warns once per page load, naming only the legacy document models", async () => {
    const pm = new BrowserPackageManager("test", null);
    await pm.init(
      project([legacyModel("acme/todo"), modelWithDefinition()]),
      "1.0.0",
      false,
      false,
    );
    expect(warnings).toEqual([TODO_WARNING]);

    pm.updateLocalPackage(project([legacyModel("acme/todo")]), "1.0.0");
    pm.updateLocalPackage(
      project([legacyModel("acme/todo"), legacyModel("acme/invoice")]),
      "1.0.0",
    );
    expect(warnings).toEqual([TODO_WARNING]);
  });

  it("warns when the first legacy document model arrives with a rebuild", () => {
    const pm = new BrowserPackageManager("test", null);
    pm.updateLocalPackage(project([modelWithDefinition()]), "1.0.0");
    expect(warnings).toEqual([]);
    pm.updateLocalPackage(project([legacyModel("acme/todo")]), "1.0.0");
    expect(warnings).toEqual([TODO_WARNING]);
  });

  it("is silent in a production build", () => {
    vi.stubEnv("PROD", true);
    const pm = new BrowserPackageManager("test", null);
    pm.updateLocalPackage(project([legacyModel("acme/todo")]), "1.0.0");
    expect(warnings).toEqual([]);
  });

  it("is silent for the packages that are not the project", async () => {
    const pm = new BrowserPackageManager("test", null);
    await pm.init(undefined, undefined, false, false);
    pm.addLocalPackage("@acme/installed", project([legacyModel("acme/todo")]));
    expect(warnings).toEqual([]);
  });

  it("registers a project it cannot read as it did without the warning", () => {
    const pm = new BrowserPackageManager("test", null);
    const noModels = {
      manifest: { name: "todo-project" },
      editors: [],
    } as unknown as DocumentModelLib;
    const noDocumentModel = project([{}]);
    expect(() => pm.updateLocalPackage(noModels, "1.0.0")).not.toThrow();
    expect(() => pm.updateLocalPackage(noDocumentModel, "1.0.0")).not.toThrow();
    expect(pm.localPackage).toBe(noDocumentModel);
    expect(warnings).toEqual([]);
  });
});

describe("declareExternalPackagesLayer", () => {
  it("declares the layer before any stylesheet, once", () => {
    // Stands in for the project's stylesheet, already in <head>.
    document.head.innerHTML = '<meta name="project-stylesheet" />';
    declareExternalPackagesLayer();
    declareExternalPackagesLayer();
    const first = document.head.firstElementChild;
    expect(first?.tagName).toBe("STYLE");
    expect(first?.textContent).toBe(LAYER_ORDER);
    expect(document.head.querySelectorAll("style")).toHaveLength(1);
  });
});

describe("a package's offered routes", () => {
  const NAME = "@acme/reports";
  const pkg = (connectRoutes: boolean) =>
    ({
      manifest: { name: NAME, connectRoutes },
      documentModels: [],
      editors: [],
    }) as never;
  const routes = (id: string) => () =>
    Promise.resolve({ connectRoutes: [{ id, parentId: "/_app" }] as never });

  beforeEach(() => {
    activeRoutes.clear();
  });

  it("registers them, replaces them on a reinstall and drops them on removal", async () => {
    const pm = new BrowserPackageManager("routes", null);
    pm.addLocalPackage(NAME, pkg(true), "1.0.0", routes("/_app/v1"));
    // Unknown paths wait while they load.
    expect(routeHolds.count).toBe(1);
    await vi.waitFor(() => expect([...activeRoutes]).toEqual(["/_app/v1"]));
    await vi.waitFor(() => expect(routeHolds.count).toBe(0));

    pm.addLocalPackage(NAME, pkg(true), "2.0.0", routes("/_app/v2"));
    await vi.waitFor(() => expect([...activeRoutes]).toEqual(["/_app/v2"]));

    pm.removePackage(NAME);
    expect([...activeRoutes]).toEqual([]);
  });

  it("loads none for a package whose manifest offers none", () => {
    const load = vi.fn(routes("/_app/v1"));
    const pm = new BrowserPackageManager("routes", null);
    pm.addLocalPackage(NAME, pkg(false), "1.0.0", load);
    expect(load).not.toHaveBeenCalled();
  });

  it("drops routes still loading when the package is replaced", async () => {
    let finish = () => {};
    const slow = () =>
      new Promise<{ connectRoutes: never }>((resolve) => {
        finish = () =>
          resolve({
            connectRoutes: [{ id: "/_app/v1", parentId: "/_app" }] as never,
          });
      });
    const pm = new BrowserPackageManager("routes", null);
    pm.addLocalPackage(NAME, pkg(true), "1.0.0", slow);
    pm.addLocalPackage(NAME, pkg(true), "2.0.0", routes("/_app/v2"));
    finish();
    await vi.waitFor(() => expect([...activeRoutes]).toEqual(["/_app/v2"]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect([...activeRoutes]).toEqual(["/_app/v2"]);
  });
});
