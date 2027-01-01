import { PGlite } from "@electric-sql/pglite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ReactorBuilder,
  ReactorClientBuilder,
  type AttachmentRef,
  type Database,
  type InProcessReactorClientModule,
  type IReadModelCoordinator,
} from "@powerhousedao/reactor";
import {
  AuthorizationPolicy,
  BaseSubgraph,
  currentHostSession,
  type CanonicalDocumentId,
  type GraphQLManager,
  type PackagePieceEntry,
} from "@powerhousedao/reactor-api";
import {
  PieceRegistry,
  type WorkflowRuntimeService,
} from "@powerhousedao/reactor-workflow";
import {
  createRelationalDb,
  type IRelationalDb,
  type IWebhookScope,
  type WebhookSpec,
} from "@powerhousedao/shared/processors";
import { IndexQueryError, type ILogger } from "document-model";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthorizationService } from "../../../packages/reactor-api/src/services/authorization.service.js";
import { ReadableDocumentsProjection } from "../../../packages/reactor-api/src/services/readable-documents.js";
import type { startSwitchboard } from "../src/server.mjs";
import { bootSwitchboard } from "./boot-helpers.js";
import {
  bindPackagePieces,
  attachmentReadPolicy,
  composeWorkflowRuntime,
  assertWorkflowPackageLoadable,
  hostPrincipalOf,
  indexQueryFor,
  isWorkflowSingletonConflict,
  retryWorkflowSingleton,
  workflowSingletonLossHandler,
  reactorAccessOf,
  type ComposedWorkflowRuntime,
} from "../src/workflow-runtime.mjs";

function stubLogger(): ILogger & {
  info: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
} {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger as unknown as ILogger & {
    info: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
}

describe("assertWorkflowPackageLoadable", () => {
  it("passes when the package resolves", async () => {
    await expect(
      assertWorkflowPackageLoadable(() => Promise.resolve({})),
    ).resolves.toBeUndefined();
  });

  it("names the package a host would have to install when the load fails", async () => {
    const cause = new Error("Cannot find module");
    const failing = assertWorkflowPackageLoadable(() => Promise.reject(cause));
    await expect(failing).rejects.toThrow("@powerhousedao/workflow");
    await expect(failing).rejects.toMatchObject({ cause });
  });
});

// The endpoint family as the host's webhook service holds it, in memory.
function memoryWebhooks() {
  const families: WebhookSpec[] = [];
  const scope: IWebhookScope = {
    hasPublicOrigin: true,
    register: (spec) => {
      families.push(spec);
      return Promise.resolve({
        endpointFor: (key) =>
          Promise.resolve({
            token: key,
            url: `https://hooks.test/${key}`,
            createdAt: new Date().toISOString(),
          }),
        revoke: () => Promise.resolve(),
        list: () => Promise.resolve([]),
      });
    },
  };
  return { families, scope };
}

describe("composeWorkflowRuntime", () => {
  let databases: Kysely<unknown>[] = [];
  let stores: PGlite[] = [];
  let module: InProcessReactorClientModule | undefined;
  let composed: ComposedWorkflowRuntime | undefined;
  // initdb is most of a store's cost (seconds on Windows): once, then copies.
  let template: Blob | undefined;

  beforeAll(async () => {
    const pg = new PGlite();
    try {
      template = await pg.dumpDataDir("none");
    } finally {
      await pg.close();
    }
  }, 30_000);

  afterEach(async () => {
    await composed?.stop();
    await module?.reactor.kill().completed;
    for (const database of databases) await database.destroy();
    // Kysely's destroy leaves the PGlite open.
    for (const store of stores) if (!store.closed) await store.close();
    composed = undefined;
    module = undefined;
    databases = [];
    stores = [];
  });

  function pglite(): Kysely<unknown> {
    const store = new PGlite({ loadDataDir: template });
    stores.push(store);
    const database = new Kysely<unknown>({
      dialect: new PGliteDialect(store),
    });
    databases.push(database);
    return database;
  }

  async function buildReactorModule(
    coordinator?: IReadModelCoordinator,
  ): Promise<InProcessReactorClientModule> {
    const builder = new ReactorBuilder().withKysely(
      pglite() as unknown as Kysely<Database>,
    );
    if (coordinator) builder.withReadModelCoordinator(coordinator);
    module = await new ReactorClientBuilder()
      .withReactorBuilder(builder)
      .buildModule();
    return module;
  }

  // The real engine, loaded as production loads it.
  async function compose(
    clientModule: InProcessReactorClientModule,
    overrides: Partial<Parameters<typeof composeWorkflowRuntime>[0]> = {},
  ): Promise<ComposedWorkflowRuntime> {
    composed = await composeWorkflowRuntime({
      reactorClient: clientModule.client,
      clientModule,
      relationalDb: createRelationalDb(pglite()) as IRelationalDb,
      attachments: {} as never,
      authorizationService: {} as never,
      logger: stubLogger(),
      ...overrides,
    });
    return composed;
  }

  it("lets a step read a ref only through a document its user may read", async () => {
    const ref = `attachment://v1:${"a".repeat(64)}`;
    const asked: unknown[] = [];
    const policy = attachmentReadPolicy(
      {
        canReadAttachment: (request) => {
          asked.push(request);
          return Promise.resolve(
            request.documentId === "doc-b" && request.userAddress === "0xabc"
              ? {
                  kind: "allowed",
                  documentId: "doc-b" as CanonicalDocumentId,
                  ref: request.attachmentRef as AttachmentRef,
                }
              : { kind: "denied" },
          );
        },
        admitCaller: () => Promise.resolve({ kind: "admitted" }),
      },
      1,
    );
    const runUser = {
      address: "0xabc",
      subject: { address: "0xabc", key: "did:key:z1" },
    };
    expect(
      await policy({
        workflowId: "wf-1",
        ref,
        documentIds: ["doc-a", "doc-b"],
        runUser,
      }),
    ).toBe(true);
    expect(asked[1]).toEqual({
      documentId: "doc-b",
      attachmentRef: ref,
      userAddress: "0xabc",
      appKey: "did:key:z1",
    });
    // No document to read it through, another user, or not a ref: refused.
    expect(
      await policy({ workflowId: "wf-1", ref, documentIds: [], runUser }),
    ).toBe(false);
    expect(
      await policy({
        workflowId: "wf-1",
        ref,
        documentIds: ["doc-b"],
        runUser: null,
      }),
    ).toBe(false);
    expect(
      await policy({
        workflowId: "wf-1",
        ref: "not-a-ref",
        documentIds: ["doc-b"],
        runUser,
      }),
    ).toBe(false);
    expect(
      await attachmentReadPolicy(undefined)({
        workflowId: "wf-1",
        ref,
        documentIds: ["doc-b"],
        runUser,
      }),
    ).toBe(false);
  });

  it("decides a step's read for a run a host session published in that session's scope", async () => {
    const ref = `attachment://v1:${"c".repeat(64)}`;
    const session = {
      id: "a".repeat(32),
      scope: "documents:write",
      grant: "device",
    };
    // Under ADMIN_ONLY, as the access service decides: the admin reads.
    const authorization = createAuthorizationService({
      admins: ["0xabc"],
      defaultProtection: false,
      policy: AuthorizationPolicy.ADMIN_ONLY,
    });
    const policy = attachmentReadPolicy(
      {
        canReadAttachment: async (request) =>
          (await authorization.canRead(
            request.documentId as CanonicalDocumentId,
            request.userAddress,
          ))
            ? {
                kind: "allowed",
                documentId: request.documentId as CanonicalDocumentId,
                ref: request.attachmentRef as AttachmentRef,
              }
            : { kind: "denied" },
        admitCaller: () => Promise.resolve({ kind: "admitted" }),
      },
      1,
      (key) => (key === "did:key:zSession" ? session : undefined),
    );
    const read = (key: string) =>
      policy({
        workflowId: "wf-1",
        ref,
        documentIds: ["doc-a"],
        runUser: { address: "0xabc", subject: { address: "0xabc", key } },
      });
    expect(await read("did:key:zOwn")).toBe(true);
    expect(await read("did:key:zSession")).toBe(false);
  });

  it("waits for the reference index to catch up with the triggering operation", async () => {
    const ref = `attachment://v1:${"b".repeat(64)}`;
    let calls = 0;
    const policy = attachmentReadPolicy(
      {
        canReadAttachment: (request) =>
          Promise.resolve(
            ++calls < 3
              ? { kind: "denied" }
              : {
                  kind: "allowed",
                  documentId: request.documentId as CanonicalDocumentId,
                  ref: request.attachmentRef as AttachmentRef,
                },
          ),
        admitCaller: () => Promise.resolve({ kind: "admitted" }),
      },
      1,
    );
    expect(
      await policy({ workflowId: "wf-1", ref, documentIds: ["doc-a"] }),
    ).toBe(true);
    expect(calls).toBe(3);
  });

  it("serves a subgraph the GraphQL manager can construct", async () => {
    const { subgraph } = await compose(await buildReactorModule());

    expect(subgraph.prototype).toBeInstanceOf(BaseSubgraph);
  });

  it("registers the trigger read model on the reactor's coordinator", async () => {
    const clientModule = await buildReactorModule();

    const workflows = await compose(clientModule);

    expect(workflows.triggers).toEqual({ status: "available" });
    expect(
      clientModule.reactorModule!.readModelCoordinator.readModels.filter(
        ({ name }) => name === "workflow-triggers",
      ),
    ).toHaveLength(1);
  });

  it("reports the intake unavailable on a coordinator without live registration", async () => {
    const customCoordinator: IReadModelCoordinator = {
      readModels: [],
      start: vi.fn(),
      stop: vi.fn(),
      drain: vi.fn().mockResolvedValue(undefined),
      getChainDepth: vi.fn().mockReturnValue(0),
    };

    const workflows = await compose(
      await buildReactorModule(customCoordinator),
    );

    expect(workflows.triggers).toEqual({
      status: "unavailable",
      reason: "live-read-model-registration-unsupported",
    });
    expect(customCoordinator.readModels).toEqual([]);
  });

  it("reports the intake unavailable without an in-process reactor", async () => {
    const clientModule = await buildReactorModule();

    const workflows = await compose(clientModule, {
      clientModule: {} as InProcessReactorClientModule,
    });

    expect(workflows.triggers).toEqual({
      status: "unavailable",
      reason: "in-process-reactor-module-unavailable",
    });
  });

  it("arms the webhooks and the supervisor on start, and stops them once", async () => {
    const webhooks = memoryWebhooks();
    const clientModule = await buildReactorModule();
    // Intervals only, from here on: the singleton lease's heartbeat and the
    // run-retention sweep from compose, then the supervisor's tick and the
    // PENDING-run sweep.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const workflows = await compose(clientModule, {
        webhooks: webhooks.scope,
      });
      expect(vi.getTimerCount()).toBe(2);

      await workflows.start();

      expect(webhooks.families.map(({ name }) => name)).toEqual(["trigger"]);
      // The real runtime answers for it: an unknown workflow is not armed.
      await expect(
        webhooks.families[0]!.policyFor?.("wf-unknown"),
      ).resolves.toBeUndefined();
      expect(vi.getTimerCount()).toBe(4);

      await workflows.stop();
      await workflows.stop();

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the package a host would have to install when the load fails", async () => {
    const cause = new Error("Cannot find module");
    const failing = compose(await buildReactorModule(), {
      load: () => Promise.reject(cause),
    });

    await expect(failing).rejects.toThrow("@powerhousedao/reactor-workflow");
    await expect(failing).rejects.toMatchObject({ cause });
  });

  // Placement (plan agreed decision 3): the claim is taken before the runtime
  // exists and released on the way out. Distinct storage ids give the two
  // composes distinct owner names, as two hosts would have.
  function composeSecond(
    clientModule: InProcessReactorClientModule,
    relationalDb: IRelationalDb,
  ): Promise<ComposedWorkflowRuntime> {
    return composeWorkflowRuntime({
      reactorClient: clientModule.client,
      clientModule: {} as InProcessReactorClientModule,
      relationalDb,
      attachments: {} as never,
      authorizationService: {} as never,
      logger: stubLogger(),
      storageId: "/srv/slot-b",
    });
  }

  it("claims the workflow singleton and refuses a second owner until it is released", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const first = await compose(clientModule, {
      relationalDb,
      storageId: "/srv/slot-a",
    });
    expect(first.singletonOwner).toBeDefined();

    const refused = await composeSecond(clientModule, relationalDb).catch(
      (error: unknown) => error,
    );
    expect(isWorkflowSingletonConflict(refused)).toBe(true);

    await first.stop();
    const second = await composeSecond(clientModule, relationalDb);
    try {
      expect(second.singletonOwner).toBeDefined();
      expect(second.singletonOwner).not.toBe(first.singletonOwner);
    } finally {
      await second.stop();
    }
  });

  it("hands the claim back when composing fails after it", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const engine = await import("@powerhousedao/reactor-workflow");

    await expect(
      compose(clientModule, {
        relationalDb,
        storageId: "/srv/slot-a",
        load: () =>
          Promise.resolve({
            ...engine,
            createWorkflowRuntime: () => {
              throw new Error("the runtime could not be built");
            },
          }),
      }),
    ).rejects.toThrow("the runtime could not be built");

    const next = await composeSecond(clientModule, relationalDb);
    try {
      expect(next.singletonOwner).toBeDefined();
    } finally {
      await next.stop();
    }
  });

  // A rolling deploy under one stable owner name: the next pod's claim wins,
  // and this one must stop running workflows rather than become a second
  // writer. There is no re-claim; it stays down until restarted.
  it("shuts the runtime down when a newer claim takes the singleton", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const engine = await import("@powerhousedao/reactor-workflow");
    const lost = vi.fn();
    let newer:
      | Awaited<ReturnType<typeof engine.acquireWorkflowSingletonLease>>
      | undefined;
    // The lease measures its silence on performance.now().
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "performance"],
    });
    try {
      const workflows = await compose(clientModule, {
        relationalDb,
        storageId: "/srv/slot-a",
        onSingletonLost: lost,
      });
      await workflows.start();
      expect(workflows.triggers).toEqual({ status: "available" });

      // The older holder went quiet, so its own slot may take over.
      const leaseDb = await relationalDb.createNamespace<{
        workflow_singleton: { heartbeat_at: Date };
      }>("workflow_runtime");
      await leaseDb
        .updateTable("workflow_singleton")
        .set({ heartbeat_at: new Date(Date.now() - 3_600_000) })
        .execute();
      newer = await engine.acquireWorkflowSingletonLease({
        relationalDb,
        storageId: "/srv/slot-a",
        logger: stubLogger(),
      });
      expect(newer.owner).toBe(workflows.singletonOwner);

      await vi.advanceTimersByTimeAsync(engine.SINGLETON_HEARTBEAT_MS);
      await vi.waitFor(() =>
        expect(lost).toHaveBeenCalledWith({
          reason: "taken",
          heldBy: newer!.owner,
        }),
      );
      expect(lost).toHaveBeenCalledTimes(1);
      expect(workflows.triggers).toEqual({
        status: "unavailable",
        reason: "workflow-singleton-lost",
      });
      // Only the newer claim's heartbeat is left running.
      expect(vi.getTimerCount()).toBe(1);

      await workflows.start();
      expect(vi.getTimerCount()).toBe(1);

      await workflows.stop();
      expect(await newer.heartbeat()).toBe(true);
    } finally {
      await newer?.release();
      vi.useRealTimers();
    }
  });

  it("shuts the runtime down before handing the claim back when composing fails", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const engine = await import("@powerhousedao/reactor-workflow");
    const shutdowns: ReturnType<typeof vi.fn>[] = [];

    await expect(
      compose(clientModule, {
        relationalDb,
        storageId: "/srv/slot-a",
        load: () =>
          Promise.resolve({
            ...engine,
            createWorkflowRuntime: (host) => {
              const runtime = engine.createWorkflowRuntime(host);
              shutdowns.push(vi.spyOn(runtime, "shutdown"));
              return runtime;
            },
            WorkflowTriggersReadModel: class {
              constructor() {
                throw new Error("the read model could not be built");
              }
            } as never,
          }),
      }),
    ).rejects.toThrow("the read model could not be built");

    expect(shutdowns).toHaveLength(1);
    expect(shutdowns[0]).toHaveBeenCalledOnce();
    const next = await composeSecond(clientModule, relationalDb);
    await next.stop();
  });

  const triggerModels = (clientModule: InProcessReactorClientModule) =>
    clientModule.reactorModule!.readModelCoordinator.readModels.filter(
      ({ name }) => name === "workflow-triggers",
    );

  // The retry path composes again in the same process, against the same
  // coordinator: a registration the failed attempt left behind blocks it.
  it("composes again after a compose that failed past registering the trigger read model", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;

    await expect(
      compose(clientModule, {
        relationalDb,
        http: {
          baseUrl: "https://host.test/workflow",
          get: () => {
            throw new Error("the callback route could not be mounted");
          },
        } as never,
      }),
    ).rejects.toThrow("the callback route could not be mounted");
    expect(triggerModels(clientModule)).toHaveLength(0);

    const again = await compose(clientModule, { relationalDb });
    expect(again.triggers).toEqual({ status: "available" });
    expect(triggerModels(clientModule)).toHaveLength(1);
  });

  it("registers no trigger read model when the lease is lost while it initialises", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const engine = await import("@powerhousedao/reactor-workflow");
    let onLost:
      | ((loss: { reason: "unrenewable"; silentMs: number }) => void)
      | undefined;
    class LosingReadModel extends engine.WorkflowTriggersReadModel {
      override async init(): Promise<void> {
        onLost?.({ reason: "unrenewable", silentMs: 30_000 });
        await super.init();
      }
    }

    await expect(
      compose(clientModule, {
        relationalDb,
        load: () =>
          Promise.resolve({
            ...engine,
            WorkflowTriggersReadModel: LosingReadModel,
            acquireWorkflowSingletonLease: (options) => {
              onLost = options.onLost as typeof onLost;
              return engine.acquireWorkflowSingletonLease(options);
            },
          }),
      }),
    ).rejects.toMatchObject({ name: "WorkflowSingletonConflictError" });
    expect(triggerModels(clientModule)).toHaveLength(0);

    const again = await compose(clientModule, { relationalDb });
    expect(triggerModels(clientModule)).toHaveLength(1);
    await again.stop();
    expect(triggerModels(clientModule)).toHaveLength(0);
  });

  // Embedded PGlite: no other process can open the journal, so the lease must
  // not turn workflows off over a stalled renewal.
  it("lets the lease fence itself only over a journal others can open", async () => {
    const engine = await import("@powerhousedao/reactor-workflow");
    const selfFence: (boolean | undefined)[] = [];
    const exclusive: (boolean | undefined)[] = [];
    const load = () =>
      Promise.resolve({
        ...engine,
        acquireWorkflowSingletonLease: (
          options: Parameters<typeof engine.acquireWorkflowSingletonLease>[0],
        ) => {
          selfFence.push(options.selfFence);
          exclusive.push(options.exclusive);
          return engine.acquireWorkflowSingletonLease(options);
        },
      });

    for (const exclusiveJournal of [true, false]) {
      const composed = await compose(await buildReactorModule(), {
        relationalDb: createRelationalDb(pglite()) as IRelationalDb,
        exclusiveJournal,
        load,
      });
      await composed.stop();
    }

    expect(selfFence).toEqual([false, true]);
    expect(exclusive).toEqual([true, false]);
    // Two reactors and two PGlite stores: past 5s on a Windows runner
  }, 30_000);

  it("opens no journal when the lease is lost before the runtime exists", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const engine = await import("@powerhousedao/reactor-workflow");
    const createWorkflowRuntime = vi.fn(engine.createWorkflowRuntime);

    const composing = compose(clientModule, {
      relationalDb,
      load: () =>
        Promise.resolve({
          ...engine,
          createWorkflowRuntime,
          acquireWorkflowSingletonLease: async (options) => {
            const lease = await engine.acquireWorkflowSingletonLease(options);
            options.onLost?.({ reason: "taken", heldBy: "thief" });
            return lease;
          },
        }),
    });

    await expect(composing).rejects.toMatchObject({
      name: "WorkflowSingletonConflictError",
      owner: "thief",
    });
    expect(createWorkflowRuntime).not.toHaveBeenCalled();
  });

  // A rolling deploy whose slots have different owner names: the new pod is
  // refused while the old one holds the lease, and must pick workflows up
  // once the old pod releases it rather than leave nobody running them.
  it("composes a refused host once the holder releases the singleton", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const holder = await compose(clientModule, {
      relationalDb,
      storageId: "/srv/slot-a",
    });
    const onComposed = vi.fn(() => Promise.resolve());
    const retry = retryWorkflowSingleton({
      compose: () => composeSecond(clientModule, relationalDb),
      onComposed,
      logger: stubLogger(),
      intervalMs: 20,
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(onComposed).not.toHaveBeenCalled();

      await holder.stop();

      await vi.waitFor(() => expect(onComposed).toHaveBeenCalledOnce());
      const [taken] = onComposed.mock.calls[0] as unknown as [
        ComposedWorkflowRuntime,
      ];
      expect(taken.singletonOwner).not.toBe(holder.singletonOwner);
      await taken.stop();
    } finally {
      await retry.stop();
    }
  });

  // Each claim builds its own runtime, so park state seeded under an earlier
  // claim never outlives the gap in which another holder wrote.
  it("reads the parks another holder wrote when it claims again", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const engine = await import("@powerhousedao/reactor-workflow");
    const runtimes: WorkflowRuntimeService[] = [];
    const claim = (storageId: string) =>
      composeWorkflowRuntime({
        reactorClient: clientModule.client,
        clientModule: {} as InProcessReactorClientModule,
        relationalDb,
        attachments: {} as never,
        authorizationService: {} as never,
        logger: stubLogger(),
        storageId,
        load: () =>
          Promise.resolve({
            ...engine,
            createWorkflowRuntime: (host) => {
              const runtime = engine.createWorkflowRuntime(host);
              runtimes.push(runtime);
              return runtime;
            },
          }),
      });
    const parkOf = (runtime: WorkflowRuntimeService) =>
      (
        runtime as unknown as {
          parks: { get(id: string): Promise<unknown> };
        }
      ).parks.get("wf-gap");

    const first = await claim("/srv/slot-a");
    expect(await parkOf(runtimes[0]!)).toBeUndefined();
    await first.stop();

    const other = await claim("/srv/slot-b");
    await (await runtimes[1]!.store())!.parkWorkflow(
      "wf-gap",
      1,
      "parked by the other holder",
    );
    await other.stop();

    const again = await claim("/srv/slot-a");
    try {
      expect(runtimes[2]).not.toBe(runtimes[0]);
      expect(await parkOf(runtimes[2]!)).toMatchObject({
        reason: "parked by the other holder",
      });
    } finally {
      await again.stop();
    }
  });

  it("stops retrying the claim when the host stops", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;
    const holder = await compose(clientModule, {
      relationalDb,
      storageId: "/srv/slot-a",
    });
    const onComposed = vi.fn(() => Promise.resolve());
    const retry = retryWorkflowSingleton({
      compose: () => composeSecond(clientModule, relationalDb),
      onComposed,
      logger: stubLogger(),
      intervalMs: 20,
    });
    await new Promise((resolve) => setTimeout(resolve, 60));

    await retry.stop();
    await holder.stop();
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(onComposed).not.toHaveBeenCalled();
  });

  it("claims again when starting the composed runtime fails", async () => {
    const unhandled: unknown[] = [];
    const capture = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", capture);
    const runtimes = [
      { stop: vi.fn() } as unknown as ComposedWorkflowRuntime,
      { stop: vi.fn() } as unknown as ComposedWorkflowRuntime,
    ];
    const compose = vi
      .fn<() => Promise<ComposedWorkflowRuntime>>()
      .mockResolvedValueOnce(runtimes[0]!)
      .mockResolvedValueOnce(runtimes[1]!);
    const onComposed = vi
      .fn<(workflows: ComposedWorkflowRuntime) => Promise<void>>()
      .mockRejectedValueOnce(new Error("start failed"))
      .mockResolvedValueOnce(undefined);
    const logger = stubLogger();
    const retry = retryWorkflowSingleton({
      compose,
      onComposed,
      logger,
      intervalMs: 20,
    });
    try {
      await vi.waitFor(() => expect(onComposed).toHaveBeenCalledTimes(2));
      expect(onComposed).toHaveBeenLastCalledWith(runtimes[1]);
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);
      expect(logger.error).toHaveBeenCalled();
    } finally {
      await retry.stop();
      process.off("unhandledRejection", capture);
    }
  });

  it("composes without a claim only when the host opts out", async () => {
    const clientModule = await buildReactorModule();
    const relationalDb = createRelationalDb(pglite()) as IRelationalDb;

    const unclaimed = await compose(clientModule, {
      relationalDb,
      singletonLease: false,
    });
    expect(unclaimed.singletonOwner).toBeUndefined();

    // Nothing was claimed, so a host that does claim takes it at once.
    const claimed = await composeSecond(clientModule, relationalDb);
    try {
      expect(claimed.singletonOwner).toBeDefined();
    } finally {
      await claimed.stop();
    }
  });
});

describe("the host's answer to losing the workflow singleton", () => {
  it("stays without workflows, naming the holder, when another claim took it", () => {
    const logger = stubLogger();
    const fatal = vi.fn(() => true);

    workflowSingletonLossHandler(
      logger,
      fatal,
    )({
      reason: "taken",
      heldBy: "switchboard-1",
    });

    expect(fatal).not.toHaveBeenCalled();
    const logged = vi
      .mocked(logger.error)
      .mock.calls.map(([line]) => String(line));
    expect(logged.join("\n")).toContain('Another process ("switchboard-1")');
  });

  // Nobody else runs workflows after a database blip: going down lets the
  // supervisor restart the process, which re-claims at boot.
  it("goes through the fatal shutdown when no takeover was seen", () => {
    const logger = stubLogger();
    const fatal = vi.fn(() => true);

    workflowSingletonLossHandler(
      logger,
      fatal,
    )({
      reason: "unrenewable",
      silentMs: 30_000,
    });

    expect(fatal).toHaveBeenCalledOnce();
    const [, error] = fatal.mock.calls[0] as unknown as [string, Error];
    expect(error.message).toContain("no other process was seen");
    expect(error.message).not.toContain("Another process");
  });

  it("says a restart is needed when no fatal shutdown is installed", () => {
    const logger = stubLogger();

    workflowSingletonLossHandler(
      logger,
      () => false,
    )({
      reason: "unrenewable",
      silentMs: 30_000,
    });

    const logged = vi
      .mocked(logger.error)
      .mock.calls.map(([line]) => String(line));
    expect(logged.join("\n")).toContain("until it is restarted");
    expect(logged.join("\n")).not.toContain("Another process");
  });
});

describe("the host's reactor access", () => {
  const signer = { app: { key: "did:key:zHost" }, user: { address: "0xhost" } };
  const moduleWith = (flags?: Record<string, boolean>) =>
    ({
      signer,
      reactorModule: flags ? { featureFlags: flags } : undefined,
    }) as unknown as InProcessReactorClientModule;

  it("grants the host by key under auth conditions, else by address", () => {
    const byKey = reactorAccessOf(
      moduleWith({ authEnforcement: true, authConditions: true }),
    );
    expect(byKey).toEqual({
      authEnforcement: true,
      authConditions: true,
      identity: { address: "0xhost", key: "did:key:zHost" },
    });
    expect(hostPrincipalOf(byKey)).toEqual({
      match: { eq: [{ attr: "subject.key" }, { lit: "did:key:zHost" }] },
    });

    const byAddress = reactorAccessOf(
      moduleWith({ authEnforcement: false, authConditions: false }),
    );
    expect(byAddress.authEnforcement).toBe(false);
    expect(hostPrincipalOf(byAddress)).toEqual({ address: "0xhost" });
  });

  it("reads unknown flags as enforced and a keyless signer as no identity", () => {
    const access = reactorAccessOf({
      signer: {},
      reactorModule: undefined,
    } as unknown as InProcessReactorClientModule);
    expect(access).toEqual({
      authEnforcement: true,
      authConditions: false,
      identity: null,
    });
    expect(hostPrincipalOf(access)).toBeUndefined();
  });
});

describe("a piece's index query through the host", () => {
  const signer = {
    app: { key: "did:key:zHost" },
    user: { address: "0xhost", chainId: 5, networkId: "eip155" },
  };
  const request = {
    subgraph: "key-index",
    query: "{ keyIndex { find { key } } }",
    variables: { k: ["a"] },
  };
  const manager = () => ({
    executeSubgraph: vi.fn().mockResolvedValue({ data: { keyIndex: {} } }),
  });
  const sentUser = (m: ReturnType<typeof manager>) =>
    (m.executeSubgraph.mock.calls[0] as [string, { user?: unknown }])[1].user;

  it("asks as the run user on the host's chain, with the user's key", async () => {
    const m = manager();
    const query = indexQueryFor(m, {
      signer,
    } as unknown as InProcessReactorClientModule);
    const result = await query(request, {
      address: "0xrun",
      subject: { address: "0xrun", key: "did:key:zRun" },
    });
    expect(result).toEqual({ data: { keyIndex: {} } });
    expect(m.executeSubgraph).toHaveBeenCalledWith("key-index", {
      query: request.query,
      variables: request.variables,
      indexRoute: "workflow",
      user: {
        address: "0xrun",
        chainId: 5,
        networkId: "eip155",
        appKey: "did:key:zRun",
      },
    });
  });

  const scope = { hostInitiated: true, maxPageSize: 7 };
  const off = {
    signer,
    reactorModule: { featureFlags: { authEnforcement: false } },
  } as unknown as InProcessReactorClientModule;
  const keyless = { address: "0xrun", subject: { address: "0xrun" } };
  const denied = {
    data: null,
    errors: [
      {
        message: new IndexQueryError("INDEX_DENIED").message,
        extensions: { code: "INDEX_DENIED", repair: "stop", retryable: false },
      },
    ],
  };

  it("uses the recorded host caller or an admitted anonymous caller only with enforcement off", async () => {
    const m = manager();
    await indexQueryFor(m, off)(request, null, undefined, scope);
    expect(sentUser(m)).toEqual({
      address: "0xhost",
      chainId: 5,
      networkId: "eip155",
      appKey: "did:key:zHost",
    });

    const anonymous = manager();
    await indexQueryFor(anonymous, {
      reactorModule: off.reactorModule,
      signer: { app: { key: "did:key:zHost" }, user: {} },
    } as unknown as InProcessReactorClientModule)(
      request,
      null,
      undefined,
      scope,
    );
    expect(sentUser(anonymous)).toBeUndefined();
  });

  it("does not replace a missing run key, and forwards only the host's step bounds", async () => {
    const m = manager();
    const controller = new AbortController();
    const forged = {
      ...request,
      user: signer.user,
      indexRoute: "typed",
      maxPageSize: 9999,
      hostInitiated: true,
    };
    await indexQueryFor(m, off)(forged, keyless, controller.signal, {
      ...scope,
      hostInitiated: false,
    });
    expect(sentUser(m)).toEqual({
      address: "0xrun",
      chainId: 5,
      networkId: "eip155",
    });
    expect(sentUser(m)).not.toHaveProperty("appKey");
    expect(m.executeSubgraph).toHaveBeenCalledWith(request.subgraph, {
      query: request.query,
      variables: request.variables,
      signal: controller.signal,
      user: sentUser(m),
      indexRoute: "workflow",
      indexMaxPageSize: 7,
    });
  });

  it.each([undefined, true, false])(
    "rejects missing or conflicting caller evidence before lookup, enforcement=%s",
    async (authEnforcement) => {
      const m = manager();
      const query = indexQueryFor(m, {
        signer,
        reactorModule: { featureFlags: { authEnforcement } },
      } as unknown as InProcessReactorClientModule);
      expect(await query(request, null)).toEqual(denied);
      expect(
        await query(request, { ...keyless, address: "0xdifferent" }),
      ).toEqual(denied);
      if (authEnforcement !== false)
        expect(await query(request, null, undefined, scope)).toEqual(denied);
      expect(m.executeSubgraph).not.toHaveBeenCalled();
    },
  );

  it("preserves safe errors, execution paths and relative order, and strips provider detail", async () => {
    const m = manager();
    const failed = new IndexQueryError("INDEX_INCOMPLETE");
    const paths = [
      ["a", "messages", 2, "key"],
      ["b", "messages", 0],
    ];
    m.executeSubgraph.mockResolvedValue({
      data: null,
      errors: [
        {
          message: "ordinary",
          extensions: { code: "OTHER", detail: "sensitive" },
        },
        ...paths.map((path) => ({
          message: "sql",
          path,
          extensions: { ...failed.toJSON(), driver: "sensitive" },
        })),
        {
          message: "sql",
          extensions: {
            ...new IndexQueryError("INDEX_INVALID_QUERY").toJSON(),
          },
        },
      ],
    });
    const result = await indexQueryFor(m, off)(request, keyless);
    expect(result).toEqual({
      data: null,
      errors: [
        { message: "ordinary" },
        ...paths.map((path) => ({
          message: failed.message,
          path,
          extensions: {
            code: failed.code,
            repair: failed.repair,
            retryable: false,
          },
        })),
        {
          message: new IndexQueryError("INDEX_INVALID_QUERY").message,
          extensions: {
            code: "INDEX_INVALID_QUERY",
            repair: "inspectSignature",
            retryable: false,
          },
        },
      ],
    });
  });

  it("keeps typed errors when an adapter throws its response, without leaking its cause", async () => {
    const m = manager();
    const query = indexQueryFor(m, off);
    const problem = new IndexQueryError("INDEX_INCOMPLETE");
    const errors = [
      ["a", "messages", 3],
      ["b", "messages", 4],
    ].map((path) => ({
      path,
      message: "private",
      extensions: { ...problem.toJSON(), detail: "secret" },
    }));
    m.executeSubgraph.mockRejectedValueOnce(
      Object.assign(new Error("driver detail"), { errors }),
    );
    const failed = await query(request, keyless);
    expect(failed).toMatchObject({
      data: null,
      errors: errors.map(({ path }) => ({
        path,
        message: problem.message,
        extensions: {
          code: "INDEX_INCOMPLETE",
          repair: "checkFailure",
          retryable: false,
        },
      })),
    });
    expect(JSON.stringify(failed)).not.toMatch(/private|secret|driver detail/);
    m.executeSubgraph.mockRejectedValueOnce({
      extensions: { code: "UNAUTHENTICATED" },
    });
    expect(await query(request, keyless)).toEqual(denied);
    m.executeSubgraph.mockRejectedValueOnce({ code: "INDEX_TIMEOUT" });
    expect(await query(request, keyless)).toMatchObject({
      errors: [{ extensions: { code: "INDEX_UNAVAILABLE", retryable: false } }],
    });
  });

  it.each([
    {},
    { data: null },
    { data: [] },
    {
      data: {},
      errors: [
        {
          message: "provider detail",
          extensions: { code: "INDEX_TIMEOUT", retryable: false },
        },
      ],
    },
  ])(
    "turns malformed answers into a closed transport failure",
    async (answer) => {
      const m = manager();
      m.executeSubgraph.mockResolvedValue(answer);
      expect(await indexQueryFor(m, off)(request, keyless)).toMatchObject({
        data: null,
        errors: [
          {
            extensions: {
              code: "INDEX_UNAVAILABLE",
              retryable: false,
              repair: "stop",
            },
          },
        ],
      });
    },
  );

  it("keeps a valid empty result distinct from deadline expiry during execution", async () => {
    const m = manager();
    const controller = new AbortController();
    const data = { mail: { version: "1", messages: [] } };
    const query = indexQueryFor(m, off);
    m.executeSubgraph.mockResolvedValueOnce({ data });
    expect(await query(request, keyless)).toEqual({ data });
    m.executeSubgraph.mockImplementationOnce(() => {
      controller.abort();
      return Promise.resolve({ data });
    });
    expect(await query(request, keyless, controller.signal)).toMatchObject({
      data: null,
      errors: [
        {
          extensions: {
            code: "INDEX_TIMEOUT",
            repair: "retryRead",
            retryable: true,
          },
        },
      ],
    });
  });

  describe("a caller the policy gives no rows", () => {
    const adminOnly = (admins: string[]) => ({
      config: {
        admins,
        defaultProtection: false,
        policy: AuthorizationPolicy.ADMIN_ONLY,
      },
      isSupremeAdmin: (address?: string) =>
        address !== undefined && admins.includes(address),
    });
    const runUser = {
      address: "0xrun",
      subject: { address: "0xrun", key: "did:key:zRun" },
    };
    const module = { signer } as unknown as InProcessReactorClientModule;

    it("refuses a granter who is no longer an admin, rather than answer nothing", async () => {
      const m = manager();
      const result = await indexQueryFor(
        m,
        module,
        adminOnly(["0xother"]),
      )(request, runUser);
      expect(m.executeSubgraph).not.toHaveBeenCalled();
      expect(result.data).toBeNull();
      expect(result).toEqual(denied);
    });

    it("refuses a run with nobody behind it", async () => {
      const m = manager();
      const anonymous = {
        signer: { app: { key: "did:key:zHost" }, user: {} },
      } as unknown as InProcessReactorClientModule;
      const result = await indexQueryFor(
        m,
        anonymous,
        adminOnly(["0xother"]),
      )(request, null);
      expect(m.executeSubgraph).not.toHaveBeenCalled();
      expect(result).toEqual(denied);
    });

    // The real filter an index answers with, over the rows of a store.
    it("finds an existing document for a delegated run, and refuses once the granter left", async () => {
      const admins = ["0xrun"];
      const config = {
        admins,
        defaultProtection: false,
        policy: AuthorizationPolicy.ADMIN_ONLY,
      };
      const readable = new ReadableDocumentsProjection({
        config,
      } as unknown as ConstructorParameters<
        typeof ReadableDocumentsProjection
      >[0]);
      const executeSubgraph = vi.fn(
        (
          _name: string,
          { user }: { user?: { address: string } },
        ): Promise<{ data: Record<string, unknown> }> => {
          const seen = readable.filterFor(user?.address).kind === "all";
          return Promise.resolve({
            data: {
              keyIndex: {
                find: seen ? [{ key: "gmail:1", documentId: "d1" }] : [],
              },
            },
          });
        },
      );
      const delegated = {
        address: "0xrun",
        subject: { address: "0xrun", key: "did:key:zDelegate" },
      };
      const query = indexQueryFor({ executeSubgraph }, module, {
        config,
        isSupremeAdmin: (address?: string) =>
          address !== undefined && admins.includes(address),
      });

      expect(await query(request, delegated)).toEqual({
        data: { keyIndex: { find: [{ key: "gmail:1", documentId: "d1" }] } },
      });

      // Removed from ADMINS: an empty answer here would duplicate everything.
      admins.length = 0;
      admins.push("0xother");
      const refused = await query(request, delegated);
      expect(refused.data).toBeNull();
      expect(refused.errors).toHaveLength(1);
      expect(executeSubgraph).toHaveBeenCalledOnce();
    });

    it("lets an admin read", async () => {
      const m = manager();
      await indexQueryFor(m, module, adminOnly(["0xrun"]))(request, runUser);
      expect(m.executeSubgraph).toHaveBeenCalledOnce();
    });

    // An admin's host session signs a workflow's publish: its runs act as
    // that session, which administers nothing, not as the admin.
    const SESSION = {
      id: "3f9c1a2b".padEnd(32, "0"),
      scope: "documents:write",
      grant: "device",
    };
    const sessionOfKey = (key: string) =>
      key === "did:key:zSession" ? SESSION : undefined;
    const sessionRun = {
      address: "0xrun",
      subject: { address: "0xrun", key: "did:key:zSession" },
    };

    it("refuses an admin-only index read to a run an admin's host session published", async () => {
      const m = manager();
      const authorization = createAuthorizationService({
        admins: ["0xrun"],
        defaultProtection: false,
        policy: AuthorizationPolicy.ADMIN_ONLY,
      });
      const result = await indexQueryFor(
        m,
        module,
        authorization,
        sessionOfKey,
      )(request, sessionRun);
      expect(m.executeSubgraph).not.toHaveBeenCalled();
      expect(result).toEqual(denied);
      // The admin's own runs still read.
      await indexQueryFor(
        m,
        module,
        authorization,
        sessionOfKey,
      )(request, runUser);
      expect(m.executeSubgraph).toHaveBeenCalledOnce();
    });

    it("asks as the session, in its scope, where the policy lets the index decide", async () => {
      const inScope: unknown[] = [];
      const executeSubgraph = vi.fn(() => {
        inScope.push(currentHostSession()?.hostSession.id);
        return Promise.resolve({ data: {} });
      });
      await indexQueryFor(
        { executeSubgraph },
        module,
        {
          ...adminOnly([]),
          config: {
            admins: ["0xrun"],
            defaultProtection: false,
            policy: AuthorizationPolicy.OPEN,
          },
        },
        sessionOfKey,
      )(request, sessionRun);
      expect(inScope).toEqual([SESSION.id]);
      expect(
        (
          executeSubgraph.mock.calls[0] as unknown as [
            string,
            { user: unknown },
          ]
        )[1].user,
      ).toMatchObject({
        address: "0xrun",
        appKey: "did:key:zSession",
        via: "host-session",
        hostSession: SESSION,
      });
    });

    it.each([
      AuthorizationPolicy.OPEN,
      AuthorizationPolicy.DOCUMENT_PERMISSIONS,
    ])("leaves %s to the index's own filter", async (policy) => {
      const m = manager();
      await indexQueryFor(m, module, {
        ...adminOnly([]),
        config: { admins: [], defaultProtection: false, policy },
      })(request, runUser);
      expect(m.executeSubgraph).toHaveBeenCalledOnce();
    });
  });

  it("hands the subgraph's errors back as messages", async () => {
    const m = {
      executeSubgraph: vi.fn().mockResolvedValue({
        data: null,
        errors: [{ message: "nope", extensions: { code: "X" } }],
      }),
    };
    const result = await indexQueryFor(m, undefined)(request, keyless);
    expect(result).toEqual({ data: null, errors: [{ message: "nope" }] });
  });
});

// The GraphQL manager rides on the boot result without being on its public
// type, and the subgraph registers late: poll rather than race it.
async function pollWorkflowSubgraph(
  switchboard: Awaited<ReturnType<typeof startSwitchboard>>,
): Promise<{ name: string } | undefined> {
  const { graphqlManager } = (
    switchboard as unknown as {
      api: { graphqlManager: GraphQLManager };
    }
  ).api;
  for (let attempt = 0; attempt < 100; attempt++) {
    const subgraph = graphqlManager.getSubgraphByName("workflow-runtime");
    if (subgraph) return subgraph;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return undefined;
}

describe("booting Switchboard with workflows on", () => {
  it("arms the intake and registers the workflow document models", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "switchboard-workflows-"));
    const previousReactorDb = process.env.PH_REACTOR_DATABASE_URL;
    process.env.PH_REACTOR_DATABASE_URL = join(tempRoot, "reactor-storage");
    let switchboard: Awaited<ReturnType<typeof startSwitchboard>> | undefined;

    try {
      switchboard = await bootSwitchboard(
        {
          server: { port: 0 },
          storage: { readModel: { url: join(tempRoot, "read-model") } },
          features: { workflows: true, mcp: false },
          packages: { disableLocal: true },
          identity: { keypairPath: join(tempRoot, "identity.json") },
        },
        { logger: stubLogger() },
      );

      expect(switchboard.workflowTriggers).toEqual({ status: "available" });
      const { results } = await switchboard.reactor.getDocumentModelModules();
      expect(
        results.map(({ documentModel }) => documentModel.global.id),
      ).toContain("powerhouse/workflow");
      // With no worker pool or projection worker, workflows alone resolve them.
      expect(
        switchboard.modelManifest().map((entry) => entry.documentType),
      ).toEqual(
        expect.arrayContaining([
          "powerhouse/workflow",
          "powerhouse/connection",
        ]),
      );
      // The subgraph is registered late, so the schema it joins arrives after
      // the boot resolves; poll rather than race it.
      await expect(pollWorkflowSubgraph(switchboard)).resolves.toMatchObject({
        name: "workflow-runtime",
      });
      // The boot type does not publish `api`; the facts sink lives on it.
      const { api } = switchboard as unknown as {
        api: { inspection?: { inspector: { info(): Promise<unknown> } } };
      };
      await expect(api.inspection?.inspector.info()).resolves.toMatchObject({
        workflows: true,
      });

      await switchboard.shutdown();
      switchboard = undefined;
    } finally {
      await switchboard?.shutdown();
      if (previousReactorDb === undefined) {
        delete process.env.PH_REACTOR_DATABASE_URL;
      } else {
        process.env.PH_REACTOR_DATABASE_URL = previousReactorDb;
      }
      await rm(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("bindPackagePieces", () => {
  // The manager's shape, no more of it than the binding uses.
  function stubSource(initial: Map<string, PackagePieceEntry[]>) {
    const handlers: ((pieces: Map<string, PackagePieceEntry[]>) => void)[] = [];
    return {
      getPieces: () => initial,
      onPiecesChange(
        handler: (pieces: Map<string, PackagePieceEntry[]>) => void,
      ) {
        handlers.push(handler);
      },
      emit(pieces: Map<string, PackagePieceEntry[]>) {
        for (const handler of handlers) handler(pieces);
      },
    };
  }

  const entry = (name: string, version: string): PackagePieceEntry => ({
    name,
    version,
    bundleDir: `/pkg/dist/node/pieces/${name}`,
  });

  it("fills the registry from what the manager already loaded", () => {
    const registry = new PieceRegistry();
    const source = stubSource(
      new Map([
        ["@acme/pack", [entry("@acme/piece-a", "1.0.0")]],
        ["/srv/project", [entry("@acme/piece-b", "2.0.0")]],
      ]),
    );

    bindPackagePieces(registry, source);

    expect(registry.versions()).toEqual({
      "@acme/piece-a": "1.0.0",
      "@acme/piece-b": "2.0.0",
    });
  });

  it("refills on every change, so a rebuilt package needs no restart", () => {
    const registry = new PieceRegistry();
    const source = stubSource(new Map());

    bindPackagePieces(registry, source);
    expect(registry.entries()).toEqual([]);

    source.emit(new Map([["/srv/project", [entry("@acme/piece-b", "2.0.0")]]]));
    expect(registry.versions()).toEqual({ "@acme/piece-b": "2.0.0" });

    // And a package that stops shipping one loses it.
    source.emit(new Map());
    expect(registry.entries()).toEqual([]);
  });

  it("gives a piece two packages ship to the first by package name, whatever the load order", () => {
    const registry = new PieceRegistry();
    const source = stubSource(
      new Map([
        ["@zeta/pack", [entry("@acme/piece-a", "9.0.0")]],
        ["@alpha/pack", [entry("@acme/piece-a", "1.0.0")]],
      ]),
    );

    bindPackagePieces(registry, source);

    expect(registry.versions()).toEqual({ "@acme/piece-a": "1.0.0" });
  });
});
