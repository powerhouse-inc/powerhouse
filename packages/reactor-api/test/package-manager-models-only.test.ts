import type {
  ProcessorFactoryBuilder,
  SubgraphClass,
} from "@powerhousedao/reactor-api";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { unwatchFile } from "node:fs";
import { mkdtemp, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BaseSubgraph } from "../src/graphql/base-subgraph.js";
import { PackageManager } from "../src/packages/package-manager.js";
import type {
  ISubscribablePackageLoader,
  PackagePieceEntry,
} from "../src/packages/types.js";

/**
 * `modelsOnly` (a switchboard's `packages.modelsOnly`): a package loaded for
 * its document models alone, as Vetra Labs loads `@powerhousedao/vetra`
 * without the codegen processor that writes code into the server's folder.
 */

const MODELS_ONLY = "@acme/vetra";
const WHOLE = "@acme/app";

function fakeModule(id: string, version = 1): DocumentModelModule {
  return {
    version,
    documentModel: { global: { id } },
    reducer: () => undefined,
    actions: {},
    utils: {},
  } as unknown as DocumentModelModule;
}

/**
 * Every package ships a model, a subgraph, a processor and a piece; the test
 * reads which the manager asked for, and fires a package's change events as a
 * hot reload would.
 */
function makeFakeLoader() {
  const models = new Map<string, DocumentModelModule[]>([
    [MODELS_ONLY, [fakeModule("acme/package")]],
    [WHOLE, [fakeModule("acme/app")]],
  ]);
  type Handler = (item: unknown) => void;
  const subscriptions = new Map<string, Handler[]>();
  const subscribe = (key: string, handler: unknown) => {
    const list = subscriptions.get(key) ?? [];
    subscriptions.set(key, list);
    list.push(handler as Handler);
    return () => {
      const at = list.indexOf(handler as Handler);
      if (at >= 0) list.splice(at, 1);
    };
  };
  const loader = {
    name: "fake-loader",
    loadDocumentModels: vi.fn((pkg: string) =>
      Promise.resolve(models.get(pkg) ?? []),
    ),
    loadUpgradeManifests: vi.fn(() => Promise.resolve([])),
    loadScalars: vi.fn(() => Promise.resolve([])),
    loadSubgraphs: vi.fn((pkg: string) =>
      Promise.resolve([
        class extends BaseSubgraph {
          override name = `${pkg}-subgraph`;
        },
      ] as SubgraphClass[]),
    ),
    loadProcessors: vi.fn(() =>
      Promise.resolve(vi.fn() as unknown as ProcessorFactoryBuilder),
    ),
    loadPieces: vi.fn((pkg: string) =>
      Promise.resolve([
        { name: `${pkg}-piece`, path: `/pieces/${pkg}` },
      ] as unknown as PackagePieceEntry[]),
    ),
    onDocumentModelsChange: (pkg: string, handler: unknown) =>
      subscribe(`${pkg}:models`, handler),
    onSubgraphsChange: (pkg: string, handler: unknown) =>
      subscribe(`${pkg}:subgraphs`, handler),
    onScalarsChange: (pkg: string, handler: unknown) =>
      subscribe(`${pkg}:scalars`, handler),
    onProcessorsChange: (pkg: string, handler: unknown) =>
      subscribe(`${pkg}:processors`, handler),
    onPiecesChange: (pkg: string, handler: unknown) =>
      subscribe(`${pkg}:pieces`, handler),
  } satisfies ISubscribablePackageLoader;

  return {
    loader,
    models,
    /** The kinds of change the manager follows for `pkg`. */
    followed(pkg: string): string[] {
      return [...subscriptions]
        .filter(([key, list]) => key.startsWith(`${pkg}:`) && list.length > 0)
        .map(([key]) => key.slice(pkg.length + 1))
        .sort();
    },
    fire(pkg: string, kind: string) {
      for (const handler of subscriptions.get(`${pkg}:${kind}`) ?? []) {
        handler(undefined);
      }
    },
  };
}

/** The packages a loader method was asked for. */
function askedFor(method: { mock: { calls: unknown[][] } }): unknown[] {
  return method.mock.calls.map(([pkg]) => pkg);
}

const ids = (models: DocumentModelModule[]) =>
  models.map((model) => model.documentModel.global.id).sort();

describe("a package loaded for its document models only", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("registers its document models and nothing else, beside a package loaded whole", async () => {
    const fake = makeFakeLoader();
    const manager = new PackageManager([fake.loader], {
      packages: [WHOLE],
      modelsOnly: [MODELS_ONLY],
    });

    const result = await manager.init();

    expect(ids(result.documentModels)).toEqual(
      expect.arrayContaining(["acme/app", "acme/package"]),
    );
    expect(manager.getDocumentModels().has(MODELS_ONLY)).toBe(true);
    expect(manager.hasPackage(MODELS_ONLY)).toBe(true);
    expect(askedFor(fake.loader.loadScalars)).toContain(MODELS_ONLY);
    expect(askedFor(fake.loader.loadUpgradeManifests)).toContain(MODELS_ONLY);

    for (const map of [result.subgraphs, result.processors, result.pieces]) {
      expect(map.has(MODELS_ONLY)).toBe(false);
      expect(map.has(WHOLE)).toBe(true);
    }
    for (const method of [
      fake.loader.loadSubgraphs,
      fake.loader.loadProcessors,
      fake.loader.loadPieces,
    ]) {
      expect(askedFor(method)).toEqual([WHOLE]);
    }
    expect(manager.getPieces().has(MODELS_ONLY)).toBe(false);
  });

  it("loads a package that both lists name for its models only", async () => {
    const fake = makeFakeLoader();
    const manager = new PackageManager([fake.loader], {
      packages: [MODELS_ONLY, WHOLE],
      modelsOnly: [MODELS_ONLY],
    });

    const result = await manager.init();

    expect(askedFor(fake.loader.loadDocumentModels)).toEqual([
      MODELS_ONLY,
      WHOLE,
    ]);
    expect(askedFor(fake.loader.loadProcessors)).toEqual([WHOLE]);
    expect(result.processors.has(MODELS_ONLY)).toBe(false);
  });

  it("keeps it that way on a reload: only its models and scalars are followed", async () => {
    vi.useFakeTimers();
    const fake = makeFakeLoader();
    const manager = new PackageManager([fake.loader], {
      packages: [WHOLE],
      modelsOnly: [MODELS_ONLY],
    });
    const models: Record<string, DocumentModelModule[]>[] = [];
    manager.onDocumentModelsChange((change) => models.push(change));
    const processors: Map<string, ProcessorFactoryBuilder[]>[] = [];
    manager.onProcessorsChange((change) => processors.push(change));
    await manager.init();

    expect(fake.followed(MODELS_ONLY)).toEqual(["models", "scalars"]);
    expect(fake.followed(WHOLE)).toEqual([
      "models",
      "pieces",
      "processors",
      "scalars",
      "subgraphs",
    ]);

    // A new version of its model arrives: the models reload, nothing else.
    fake.models.set(MODELS_ONLY, [
      fakeModule("acme/package"),
      fakeModule("acme/package", 2),
    ]);
    fake.fire(MODELS_ONLY, "models");
    fake.fire(MODELS_ONLY, "processors");
    await vi.runAllTimersAsync();

    expect(models.at(-1)?.[MODELS_ONLY]?.map((model) => model.version)).toEqual(
      [1, 2],
    );
    expect(processors.at(-1)?.has(MODELS_ONLY)).toBe(false);
    for (const method of [
      fake.loader.loadSubgraphs,
      fake.loader.loadProcessors,
      fake.loader.loadPieces,
    ]) {
      expect(askedFor(method)).not.toContain(MODELS_ONLY);
    }
  });

  it("keeps it that way when the config file reloads the packages", async () => {
    const dir = await mkdtemp(join(tmpdir(), "package-manager-models-only-"));
    const configFile = join(dir, "powerhouse.config.json");
    const writeConfig = async (secondsAhead: number) => {
      const staged = `${configFile}.next`;
      await writeFile(
        staged,
        JSON.stringify({ packages: [{ packageName: WHOLE }] }),
      );
      const mtime = new Date(Date.now() + secondsAhead * 1000);
      await utimes(staged, mtime, mtime);
      await rename(staged, configFile);
    };
    try {
      await writeConfig(0);
      const fake = makeFakeLoader();
      const manager = new PackageManager([fake.loader], {
        configFile,
        modelsOnly: [MODELS_ONLY],
      });
      let loads = 0;
      manager.onPiecesChange(() => {
        loads += 1;
      });

      await manager.init();
      await writeConfig(10);
      await vi.waitFor(() => expect(loads).toBe(2), { timeout: 5000 });

      expect(
        askedFor(fake.loader.loadDocumentModels).filter(
          (pkg) => pkg === MODELS_ONLY,
        ),
      ).toHaveLength(2);
      for (const method of [
        fake.loader.loadSubgraphs,
        fake.loader.loadProcessors,
        fake.loader.loadPieces,
      ]) {
        expect(askedFor(method)).toEqual([WHOLE, WHOLE]);
      }
    } finally {
      unwatchFile(configFile);
      await rm(dir, { recursive: true, force: true });
    }
  });
});
