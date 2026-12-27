import {
  DocumentModelRegistry,
  DriveCollectionId,
  EventBus,
  GqlRequestChannelFactory,
  GqlResponseChannelFactory,
  InMemoryQueue,
  JobStatus,
  NullDocumentModelResolver,
  ReactorBuilder,
  SyncBuilder,
  type IChannel,
  type IChannelFactory,
  type InProcessReactorModule,
  type ISyncManager,
} from "@powerhousedao/reactor";
import {
  driveDocumentModelModule,
  setDriveName,
} from "@powerhousedao/shared/document-drive";
import {
  withSignaturePolicy,
  type DocumentModelModule,
} from "@powerhousedao/shared/document-model";
import { ConsoleLogger } from "document-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createResolverBridge } from "./utils/gql-resolver-bridge.js";

const logger = new ConsoleLogger(["idle-remote"]);
const IDLE_MS = 400;

async function reactor(sync: SyncBuilder): Promise<InProcessReactorModule> {
  const models = new DocumentModelRegistry();
  models.registerModules(
    driveDocumentModelModule as unknown as DocumentModelModule,
  );
  const eventBus = new EventBus();
  const queue = new InMemoryQueue(
    eventBus,
    new NullDocumentModelResolver(models),
  );
  const factory: IChannelFactory = {
    instance(...args): IChannel {
      const [id, name, config, cursors] = args;
      return config.type === "polling"
        ? new GqlResponseChannelFactory(logger).instance(
            id,
            name,
            config,
            cursors,
          )
        : new GqlRequestChannelFactory(logger, undefined, queue).instance(
            ...args,
          );
    },
  };
  return new ReactorBuilder()
    .withEventBus(eventBus)
    .withQueue(queue)
    .withDocumentModelSources([
      driveDocumentModelModule as unknown as DocumentModelModule,
    ])
    .withSync(sync.withChannelFactory(factory))
    .buildModule();
}

/** A browser tab: while frozen, none of its requests leave it. */
function freezable(fetchFn: typeof fetch) {
  let thaw: (() => void) | undefined;
  let frozen: Promise<void> | undefined;
  return {
    fetchFn: (async (...args: Parameters<typeof fetch>) => {
      await frozen;
      return fetchFn(...args);
    }) as typeof fetch,
    freeze() {
      frozen = new Promise((resolve) => (thaw = resolve));
    },
    thaw() {
      frozen = undefined;
      thaw?.();
    },
  };
}

describe("a client the server has not heard from for a while", () => {
  const modules: InProcessReactorModule[] = [];

  afterEach(() => {
    for (const module of modules.splice(0)) module.reactor.kill();
  });

  async function setup(sync: SyncBuilder) {
    const server = await reactor(sync);
    const client = await reactor(new SyncBuilder());
    modules.push(server, client);
    const tab = freezable(
      createResolverBridge(
        new Map([["switchboard", server.syncModule!.syncManager]]),
        { log: false },
      ),
    );
    const drive = withSignaturePolicy(
      driveDocumentModelModule.utils.createDocument({
        global: { name: "start", icon: null, nodes: [] },
      }),
      "legacy",
    );
    const driveId = drive.header.id;
    const run = async (
      module: InProcessReactorModule,
      start: Promise<{ id: string }>,
    ) => {
      const { id } = await start;
      await vi.waitFor(
        async () => {
          const { status, error } = await module.reactor.getJobStatus(id);
          if (status === JobStatus.FAILED) throw new Error(error?.message);
          expect(status).toBe(JobStatus.READ_READY);
        },
        { timeout: 10_000 },
      );
    };
    await run(server, server.reactor.create(drive));
    const remote = await client.syncModule!.syncManager.add(
      "switchboard",
      DriveCollectionId.forDrive(driveId),
      {
        type: "gql",
        parameters: {
          url: "http://switchboard/graphql",
          pollIntervalMs: 50,
          retryBaseDelayMs: 50,
          fetchFn: tab.fetchFn,
        },
      },
      { documentId: [], scope: [], branch: "main" },
    );
    const rename = (module: InProcessReactorModule, name: string) =>
      run(
        module,
        module.reactor.execute(driveId, "main", [setDriveName({ name })]),
      );
    /** The names each side applied, in order. */
    const names = async (module: InProcessReactorModule) => {
      const scopes = await module.reactor.getOperations(driveId, {
        branch: "main",
      });
      // A merge stores reordered operations again; their skip retires the rows
      // before them. What is left is what counts, so a repeat would show.
      const effective: string[] = [];
      for (const op of [...(scopes.global?.results ?? [])].sort(
        (x, y) => x.index - y.index,
      )) {
        effective.length = Math.min(effective.length, op.index - op.skip);
        effective[op.index] = (op.action.input as { name: string }).name;
      }
      return effective.filter((name) => name !== undefined);
    };
    const reads = await vi.waitFor(
      async () => {
        expect((await client.reactor.get(driveId)).header.id).toBe(driveId);
        return vi.spyOn(server.operationIndex, "find");
      },
      { timeout: 10_000 },
    );
    return { server, client, tab, remote, driveId, rename, names, reads };
  }

  it("catches up by itself after a freeze, its own unsent changes included", async () => {
    const t = await setup(new SyncBuilder().withIdleRemoteWindowMs(IDLE_MS));
    const { server, client } = t;
    await t.rename(server, "before");
    await vi.waitFor(async () =>
      expect(await t.names(client)).toEqual(["before"]),
    );

    t.tab.freeze();
    await new Promise((resolve) => setTimeout(resolve, IDLE_MS * 2));
    t.reads.mockClear();
    await t.rename(server, "server-1");
    await t.rename(server, "server-2");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(t.reads).not.toHaveBeenCalled();
    await t.rename(client, "client-1");

    t.tab.thaw();
    await vi.waitFor(
      async () => {
        const [onServer, onClient] = [
          await t.names(server),
          await t.names(client),
        ];
        expect([...onServer].sort()).toEqual([
          "before",
          "client-1",
          "server-1",
          "server-2",
        ]);
        expect(onClient).toEqual(onServer);
        const state = async (module: InProcessReactorModule) => {
          const drive = await module.reactor.get(t.driveId);
          return (drive.state as unknown as { global: { name: string } })
            .global;
        };
        expect((await state(client)).name).toBe((await state(server)).name);
      },
      { timeout: 15_000, interval: 100 },
    );

    // And it goes on live.
    await t.rename(server, "after");
    await vi.waitFor(async () =>
      expect((await t.names(client)).at(-1)).toBe("after"),
    );
  });

  it("registers again after its connection was removed, and loses nothing", async () => {
    const t = await setup(
      new SyncBuilder()
        .withIdleRemoteWindowMs(IDLE_MS)
        .withUnusedRemoteRetentionMs(IDLE_MS * 2),
    );
    const { server, client } = t;
    const syncManager = server.syncModule!.syncManager as ISyncManager & {
      removeUnusedRemotes(): Promise<string[]>;
    };
    await t.rename(server, "before");
    await vi.waitFor(async () =>
      expect(await t.names(client)).toEqual(["before"]),
    );

    t.tab.freeze();
    await t.rename(client, "client-1");
    await new Promise((resolve) => setTimeout(resolve, IDLE_MS * 3));
    expect(await syncManager.removeUnusedRemotes()).toHaveLength(1);
    expect(syncManager.list()).toEqual([]);
    await t.rename(server, "server-1");

    t.tab.thaw();
    await vi.waitFor(
      async () => {
        const wanted = ["before", "client-1", "server-1"];
        const onServer = await t.names(server);
        expect([...onServer].sort()).toEqual(wanted);
        expect(await t.names(client)).toEqual(onServer);
      },
      { timeout: 15_000, interval: 100 },
    );
    expect(syncManager.list().map((remote) => remote.meta.id)).toEqual([
      t.remote.meta.id,
    ]);
    expect(
      client.syncModule!.syncManager.getByName("switchboard").channel.deadLetter
        .items,
    ).toEqual([]);
  });
});
