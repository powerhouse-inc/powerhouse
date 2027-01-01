import type {
  IProcessorManager,
  IReactorClient,
  ProcessorFactory,
} from "@powerhousedao/reactor";
import type { ILogger } from "document-model";
import type http from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocketServer } from "ws";
import {
  GraphQLManager,
  type GraphQLManagerOptions,
} from "../src/graphql/graphql-manager.js";
import type { PackageManager } from "../src/packages/package-manager.js";
import { setupEventListeners } from "../src/packages/package-listeners.js";
import type { ScalarRegistry } from "../src/utils/scalar-types.js";
import type {
  IProcessorHostModule,
  Processor,
  ProcessorFactoryBuilder,
} from "../src/types.js";
import { managerClientsOf } from "./utils/client-halves.js";

const silentLogger: ILogger = {
  level: "error" as const,
  verbose: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  errorHandler: vi.fn(),
  child: () => silentLogger,
};

function makePackageManager() {
  const handlers: {
    documentModels?: (models: Record<string, unknown[]>) => void;
    scalars?: (scalars: ScalarRegistry) => void;
    processors?: (processors: Map<string, Processor>) => void;
  } = {};
  const pkgManager = {
    getDocumentModels: vi.fn(() => new Map()),
    getIndexPackages: () => [],
    onDocumentModelsChange: vi.fn(
      (handler: (models: Record<string, unknown[]>) => void) => {
        handlers.documentModels = handler;
      },
    ),
    onSubgraphsChange: vi.fn(),
    onScalarsChange: vi.fn((handler: (scalars: ScalarRegistry) => void) => {
      handlers.scalars = handler;
    }),
    onProcessorsChange: vi.fn(
      (handler: (processors: Map<string, Processor>) => void) => {
        handlers.processors = handler;
      },
    ),
  } as unknown as PackageManager;
  return { pkgManager, handlers };
}

function makeGraphQLManager(reactorClient: IReactorClient): GraphQLManager {
  return new GraphQLManager({
    path: "/",
    httpServer: {} as http.Server,
    wsServer: { setMaxListeners: vi.fn() } as unknown as WebSocketServer,
    ...managerClientsOf(reactorClient),
    logger: silentLogger,
    featureFlags: { enableDocumentModelSubgraphs: true },
  } as unknown as GraphQLManagerOptions);
}

function makeProcessorManager() {
  return {
    registerFactory: vi.fn().mockResolvedValue(undefined),
    unregisterFactory: vi.fn().mockResolvedValue(undefined),
  } as unknown as IProcessorManager & {
    registerFactory: ReturnType<typeof vi.fn>;
    unregisterFactory: ReturnType<typeof vi.fn>;
  };
}

const moduleFor = () => ({}) as IProcessorHostModule;

// unhandledRejection only fires after the microtask queue drains.
const nextMacrotask = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

describe("package listeners do not leak rejections", () => {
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
  });

  it("catches a failed regeneration after a document model change", async () => {
    const failure = new Error("getDocumentModelModules failed");
    const reactorClient = {
      getDocumentModelModules: vi.fn().mockRejectedValue(failure),
    } as unknown as IReactorClient;
    const graphqlManager = makeGraphQLManager(reactorClient);
    const { pkgManager, handlers } = makePackageManager();

    setupEventListeners(
      pkgManager,
      graphqlManager,
      makeProcessorManager(),
      moduleFor,
    );
    handlers.documentModels!({});
    await nextMacrotask();

    expect(reactorClient.getDocumentModelModules).toHaveBeenCalledOnce();
    expect(unhandled).toEqual([]);
  });

  it("reports what it catches through reportError", async () => {
    const failure = new Error("getDocumentModelModules failed");
    const reactorClient = {
      getDocumentModelModules: vi.fn().mockRejectedValue(failure),
    } as unknown as IReactorClient;
    const processorManager = makeProcessorManager();
    const registerFailure = new Error("register failed");
    processorManager.registerFactory.mockRejectedValueOnce(registerFailure);
    const { pkgManager, handlers } = makePackageManager();
    const reportError = vi.fn();
    const healthyFactory: ProcessorFactory = () => Promise.resolve([]);
    const healthy = (() =>
      healthyFactory) as unknown as ProcessorFactoryBuilder;

    setupEventListeners(
      pkgManager,
      makeGraphQLManager(reactorClient),
      processorManager,
      moduleFor,
      undefined,
      { logger: silentLogger, reportError },
    );
    handlers.documentModels!({});
    handlers.processors!(new Map<string, Processor>([["pkg", [healthy]]]));
    await nextMacrotask();

    expect(reportError).toHaveBeenCalledWith(failure);
    expect(reportError).toHaveBeenCalledWith(registerFailure);
    expect(unhandled).toEqual([]);
  });

  it("reports a scalars change that leaves subgraphs stale", async () => {
    const failure = new Error("rebuild failed");
    const graphqlManager = makeGraphQLManager({} as IReactorClient);
    vi.spyOn(graphqlManager, "applyScalarRegistry").mockRejectedValue(failure);
    const { pkgManager, handlers } = makePackageManager();
    const reportError = vi.fn();

    setupEventListeners(
      pkgManager,
      graphqlManager,
      makeProcessorManager(),
      moduleFor,
      undefined,
      { logger: silentLogger, reportError },
    );
    handlers.scalars!(new Map());
    await nextMacrotask();

    expect(reportError).toHaveBeenCalledExactlyOnceWith(failure);
    expect(unhandled).toEqual([]);
  });

  it("reports a processor factory that fails for a drive", async () => {
    const processorManager = makeProcessorManager();
    const { pkgManager, handlers } = makePackageManager();
    const reportError = vi.fn();
    const failure = new Error("factory failed");
    const failingFactory: ProcessorFactory = () => Promise.reject(failure);
    const builder = (() =>
      failingFactory) as unknown as ProcessorFactoryBuilder;

    setupEventListeners(
      pkgManager,
      makeGraphQLManager({} as IReactorClient),
      processorManager,
      moduleFor,
      undefined,
      { logger: silentLogger, reportError },
    );
    handlers.processors!(new Map<string, Processor>([["pkg", [builder]]]));
    await nextMacrotask();
    const [, factory] = processorManager.registerFactory.mock.calls[0] as [
      string,
      ProcessorFactory,
    ];

    await expect(factory({ id: "drive-1" } as never)).resolves.toEqual([]);
    expect(reportError).toHaveBeenCalledExactlyOnceWith(failure);
  });

  it("registers the remaining packages when a processor factory builder throws", async () => {
    const processorManager = makeProcessorManager();
    const { pkgManager, handlers } = makePackageManager();
    const throwing = (() => {
      throw new Error("builder failed");
    }) as unknown as ProcessorFactoryBuilder;
    const healthyFactory: ProcessorFactory = () => Promise.resolve([]);
    const healthy = (() =>
      healthyFactory) as unknown as ProcessorFactoryBuilder;

    setupEventListeners(
      pkgManager,
      makeGraphQLManager({} as IReactorClient),
      processorManager,
      moduleFor,
    );
    handlers.processors!(
      new Map<string, Processor>([
        ["broken-pkg", [throwing]],
        ["healthy-pkg", [healthy]],
      ]),
    );
    await nextMacrotask();

    expect(processorManager.registerFactory).toHaveBeenCalledOnce();
    expect(processorManager.registerFactory).toHaveBeenCalledWith(
      "healthy-pkg",
      expect.any(Function),
    );
    expect(unhandled).toEqual([]);
  });

  it("registers a package's healthy builder when its sibling throws", async () => {
    const processorManager = makeProcessorManager();
    const { pkgManager, handlers } = makePackageManager();
    const throwing = (() => {
      throw new Error("builder failed");
    }) as unknown as ProcessorFactoryBuilder;
    const healthyRecord = { processor: {}, filter: {} };
    const healthyFactory: ProcessorFactory = () =>
      Promise.resolve([healthyRecord] as never);
    const healthy = (() =>
      healthyFactory) as unknown as ProcessorFactoryBuilder;

    setupEventListeners(
      pkgManager,
      makeGraphQLManager({} as IReactorClient),
      processorManager,
      moduleFor,
    );
    handlers.processors!(
      new Map<string, Processor>([["mixed-pkg", [throwing, healthy]]]),
    );
    await nextMacrotask();

    expect(processorManager.registerFactory).toHaveBeenCalledOnce();
    const [packageName, factory] = processorManager.registerFactory.mock
      .calls[0] as [string, ProcessorFactory];
    expect(packageName).toBe("mixed-pkg");
    await expect(factory({ id: "drive-1" } as never)).resolves.toEqual([
      healthyRecord,
    ]);
    expect(unhandled).toEqual([]);
  });

  it("awaits async builders, skipping the ones that reject", async () => {
    const processorManager = makeProcessorManager();
    const { pkgManager, handlers } = makePackageManager();
    const rejecting = (() =>
      Promise.reject(
        new Error("async builder failed"),
      )) as unknown as ProcessorFactoryBuilder;
    const healthyRecord = { processor: {}, filter: {} };
    const healthyFactory: ProcessorFactory = () =>
      Promise.resolve([healthyRecord] as never);
    const healthy = (() =>
      Promise.resolve(healthyFactory)) as unknown as ProcessorFactoryBuilder;

    setupEventListeners(
      pkgManager,
      makeGraphQLManager({} as IReactorClient),
      processorManager,
      moduleFor,
    );
    handlers.processors!(
      new Map<string, Processor>([["async-pkg", [rejecting, healthy]]]),
    );
    await nextMacrotask();

    expect(processorManager.registerFactory).toHaveBeenCalledOnce();
    const [packageName, factory] = processorManager.registerFactory.mock
      .calls[0] as [string, ProcessorFactory];
    expect(packageName).toBe("async-pkg");
    await expect(factory({ id: "drive-1" } as never)).resolves.toEqual([
      healthyRecord,
    ]);
    expect(unhandled).toEqual([]);
  });

  it("removes a registered factory without waiting for pending drive creation", async () => {
    const processorManager = makeProcessorManager();
    const { pkgManager, handlers } = makePackageManager();
    const creating = Promise.withResolvers<void>();
    processorManager.registerFactory.mockReturnValueOnce(creating.promise);
    setupEventListeners(
      pkgManager,
      makeGraphQLManager({} as IReactorClient),
      processorManager,
      moduleFor,
    );
    const build: ProcessorFactoryBuilder = () => () => Promise.resolve([]);
    try {
      handlers.processors!(new Map<string, Processor>([["slow", [build]]]));
      await nextMacrotask();
      expect(processorManager.registerFactory).toHaveBeenCalledOnce();
      processorManager.unregisterFactory.mockClear();
      handlers.processors!(new Map());
      await nextMacrotask();
      expect(processorManager.unregisterFactory).toHaveBeenCalledWith("slow");
      handlers.processors!(new Map<string, Processor>([["slow", [build]]]));
      await nextMacrotask();
      expect(processorManager.registerFactory).toHaveBeenCalledTimes(2);
    } finally {
      creating.resolve();
      await nextMacrotask();
    }
    expect(unhandled).toEqual([]);
  });

  it("drops the result of a builder whose package was removed before it finished", async () => {
    const processorManager = makeProcessorManager();
    const { pkgManager, handlers } = makePackageManager();
    const pending = Promise.withResolvers<ProcessorFactory>();
    const start = vi.fn(() => pending.promise);
    setupEventListeners(
      pkgManager,
      makeGraphQLManager({} as IReactorClient),
      processorManager,
      moduleFor,
    );
    handlers.processors!(new Map<string, Processor>([["slow", [start]]]));
    await nextMacrotask();
    expect(start).toHaveBeenCalledOnce();
    handlers.processors!(new Map());
    await nextMacrotask();
    pending.resolve(() => Promise.resolve([]));
    await nextMacrotask();
    expect(processorManager.registerFactory).not.toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("keeps going when the processor manager rejects", async () => {
    const processorManager = makeProcessorManager();
    processorManager.unregisterFactory.mockRejectedValue(
      new Error("unregister failed"),
    );
    processorManager.registerFactory.mockRejectedValueOnce(
      new Error("register failed"),
    );
    const { pkgManager, handlers } = makePackageManager();
    const healthyFactory: ProcessorFactory = () => Promise.resolve([]);
    const healthy = (() =>
      healthyFactory) as unknown as ProcessorFactoryBuilder;

    setupEventListeners(
      pkgManager,
      makeGraphQLManager({} as IReactorClient),
      processorManager,
      moduleFor,
    );
    handlers.processors!(
      new Map<string, Processor>([
        ["first-pkg", [healthy]],
        ["second-pkg", [healthy]],
      ]),
    );
    await nextMacrotask();

    expect(processorManager.registerFactory).toHaveBeenCalledTimes(2);
    expect(unhandled).toEqual([]);
  });
});
