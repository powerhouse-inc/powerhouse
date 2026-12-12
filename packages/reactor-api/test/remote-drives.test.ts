// The remote-drive fields of the reactor subgraph (`remotes`, `addRemoteDrive`,
// `publishDrive`, `removeRemoteDrive`) on a SWITCHBOARD reactor that composes
// the gql request channel factory, syncing with a second reactor in process:
// the peer's endpoint is served by the resolver bridge behind a stubbed fetch,
// which also plays the peer's door (drive info, refusals).
import {
  ChannelScheme,
  GQL_CHANNEL_TYPE,
  GqlRequestChannelFactory,
  JobStatus,
  ReactorBuilder,
  ReactorClientBuilder,
  type InProcessReactorClientModule,
  type InProcessReactorModule,
  type IReactor,
  type ISyncManager,
  type JobInfo,
} from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import {
  setModelName,
  withSignaturePolicy,
} from "@powerhousedao/shared/document-model";
import { documentModelDocumentModelModule } from "document-model";
import type { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchRemoteDriveInfo } from "../src/graphql/reactor/resolvers.js";
import { ReactorSubgraph } from "../src/graphql/reactor/subgraph.js";
import type { SubgraphArgs } from "../src/graphql/types.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
  type IAuthorizationService,
} from "../src/services/authorization.service.js";
import { DocumentPermissionService } from "../src/services/document-permission.service.js";
import { createGetParentIdsFn } from "../src/services/get-parent-ids.js";
import type { DocumentPermissionDatabase } from "../src/utils/db.js";
import { withHalves } from "./utils/client-halves.js";
import { createResolverBridge } from "./utils/gql-resolver-bridge.js";
import { openReactorPermissionStore } from "./utils/reactor-permission-store.js";
import {
  startReactorHttpServer,
  type ReactorHttpServer,
} from "./utils/reactor-http-server.js";

const OPERATOR = "0x00000000000000000000000000000000000000aa";
const STRANGER = "0x00000000000000000000000000000000000000bb";
const PEER = "http://peer";
const MODELS = [
  driveDocumentModelModule as never,
  documentModelDocumentModelModule as never,
];

type Field = (
  parent: unknown,
  args: Record<string, unknown>,
  ctx: unknown,
) => Promise<unknown>;

type Row = {
  name: string;
  collectionId: string;
  url: string | null;
  state: string;
  lastSyncedAtUtcMs: string | null;
  peerSeenAtUtcMs: string | null;
  error: string | null;
};

function drive(id: string) {
  return withSignaturePolicy(
    driveDocumentModelModule.utils.createDocument(),
    "legacy",
    { id },
  );
}

function model(id: string) {
  return withSignaturePolicy(
    documentModelDocumentModelModule.utils.createDocument(),
    "legacy",
    { id },
  );
}

async function settled(reactor: IReactor, info: JobInfo): Promise<void> {
  await vi.waitUntil(
    async () => {
      const { status } = await reactor.getJobStatus(info.id);
      return status === JobStatus.READ_READY || status === JobStatus.FAILED;
    },
    { timeout: 10_000, interval: 10 },
  );
  const job = await reactor.getJobStatus(info.id);
  expect(job.error?.message ?? job.status).toBe(JobStatus.READ_READY);
}

/** A drive with one child document, on `module`. */
async function driveWithChild(
  module: InProcessReactorClientModule,
  driveId: string,
  childId: string,
): Promise<void> {
  const reactor = module.reactorModule!.reactor;
  await settled(reactor, await reactor.create(drive(driveId)));
  await settled(reactor, await reactor.create(model(childId)));
  await module.client.addRelationship(driveId, childId, "child");
}

async function exists(reactor: IReactor, id: string): Promise<boolean> {
  return reactor.get(id).then(
    () => true,
    () => false,
  );
}

describe("remote drives on a switchboard reactor", () => {
  let host: InProcessReactorClientModule;
  let peer: InProcessReactorModule;
  let subgraph: ReactorSubgraph;
  /** The bearer the host's sync identity presents; `refused` is refused at the peer's door. */
  let bearer: string | undefined;
  let requests: {
    url: string;
    method: string;
    auth: string | null;
    redirect?: RequestRedirect;
    signal?: AbortSignal | null;
  }[];
  /** By the drive segment of a drive-info read: what the peer answers instead. */
  let driveInfo: Map<string, Record<string, unknown>>;

  const operator = () =>
    withHalves(
      { user: { address: OPERATOR }, headers: {}, db: {} },
      host.client,
    );

  function field(type: "Query" | "Mutation", name: string): Field {
    return (
      subgraph.resolvers as unknown as Record<string, Record<string, Field>>
    )[type][name];
  }

  const remotes = (ctx: unknown = operator()) =>
    field("Query", "remotes")(undefined, {}, ctx) as Promise<Row[]>;
  const publishDrive = (url: string, ctx: unknown = operator()) =>
    field("Mutation", "publishDrive")(undefined, { url }, ctx) as Promise<Row>;
  const addRemoteDrive = (url: string, ctx: unknown = operator()) =>
    field("Mutation", "addRemoteDrive")(
      undefined,
      { url },
      ctx,
    ) as Promise<Row>;
  const removeRemoteDrive = (name: string, ctx: unknown = operator()) =>
    field("Mutation", "removeRemoteDrive")(
      undefined,
      { name },
      ctx,
    ) as Promise<boolean>;

  async function rowOf(name: string): Promise<Row | undefined> {
    return (await remotes()).find((row) => row.name === name);
  }

  beforeEach(async () => {
    bearer = "good";
    requests = [];
    driveInfo = new Map();

    peer = await new ReactorBuilder()
      .withChannelScheme(ChannelScheme.SWITCHBOARD)
      .withDocumentModelSources(MODELS)
      .buildModule();

    host = await new ReactorClientBuilder()
      .withReactorBuilder(
        new ReactorBuilder()
          .withChannelScheme(ChannelScheme.SWITCHBOARD)
          .withAdditionalChannelFactory(
            GQL_CHANNEL_TYPE,
            ({ logger, jwtHandler, queue, onRefused }) =>
              new GqlRequestChannelFactory(
                logger,
                jwtHandler,
                queue,
                onRefused,
              ),
          )
          .withJwtHandler(() => Promise.resolve(bearer))
          .withDocumentModelSources(MODELS),
      )
      .withCreateSignaturePolicy("legacy")
      .buildModule();

    const registry = new Map<string, ISyncManager>([
      ["peer", peer.syncModule!.syncManager],
    ]);
    const bridge = createResolverBridge(registry, { log: false });
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const method = init?.method ?? "GET";
        const auth = new Headers(init?.headers).get("authorization");
        requests.push({
          url,
          method,
          auth,
          redirect: init?.redirect,
          signal: init?.signal,
        });
        const { hostname, pathname } = new URL(url);
        if (hostname !== "peer") throw new TypeError("fetch failed");
        if (auth === "Bearer refused") {
          return Response.json({ reason: "not-registered" }, { status: 401 });
        }
        if (method === "GET") {
          const id = pathname.split("/").pop() ?? "";
          const answer = driveInfo.get(id);
          if (answer) return Response.json(answer);
          if (!(await exists(peer.reactor, id))) {
            return Response.json({ error: "Drive not found" }, { status: 404 });
          }
          return Response.json({
            id,
            slug: id,
            name: id,
            meta: {},
            graphqlEndpoint: `${PEER}/graphql/r`,
          });
        }
        return bridge(input, init);
      },
    );

    const hostSync = host.reactorModule!.syncModule!;
    subgraph = new ReactorSubgraph({
      reactorClient: host.client,
      authorizationService: {
        config: { admins: [OPERATOR] },
        isOperator: (address?: string) => address === OPERATOR,
        isSupremeAdmin: (address?: string) => address === OPERATOR,
      } as unknown as IAuthorizationService,
      relationalDb: {},
      analyticsStore: {},
      graphqlManager: {},
      syncManager: hostSync.syncManager,
      remoteSync: {
        inspector: hostSync.syncInspector,
        jwtHandler: () => Promise.resolve(bearer),
      },
    } as unknown as SubgraphArgs);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await host.reactorModule!.syncModule!.syncManager.shutdown().completed;
    await peer.syncModule!.syncManager.shutdown().completed;
    await host.reactorModule!.reactor.kill().completed;
    await peer.reactor.kill().completed;
  });

  it("publishes a drive with its documents to a peer that lacks it, and syncs both ways", async () => {
    await driveWithChild(host, "pub", "pub-child");

    const published = await publishDrive(`${PEER}/d/pub`);

    expect(published).toMatchObject({
      name: "remote-drive-pub",
      url: `${PEER}/graphql/r`,
    });
    expect(["connecting", "live"]).toContain(published.state);
    await vi.waitFor(
      async () => {
        expect(await exists(peer.reactor, "pub")).toBe(true);
        expect(await exists(peer.reactor, "pub-child")).toBe(true);
      },
      { timeout: 15_000 },
    );
    await vi.waitFor(
      async () => {
        const row = await rowOf("remote-drive-pub");
        expect(row?.state).toBe("live");
        expect(row?.lastSyncedAtUtcMs).not.toBeNull();
        expect(row?.peerSeenAtUtcMs).not.toBeNull();
        expect(row).toMatchObject({ deadLetters: 0 });
      },
      { timeout: 15_000 },
    );

    // An operation on the peer comes back to the host.
    await settled(
      peer.reactor,
      await peer.reactor.execute("pub-child", "main", [
        setModelName({ name: "renamed on the peer" }),
      ]),
    );
    await vi.waitFor(
      async () => {
        const child = await host.client.get("pub-child");
        expect(
          (child.state as unknown as { global: { name: string } }).global.name,
        ).toBe("renamed on the peer");
      },
      { timeout: 15_000 },
    );

    // Publishing again adds nothing.
    expect((await publishDrive(`${PEER}/d/pub`)).name).toBe("remote-drive-pub");
    expect((await remotes()).map((row) => row.name)).toEqual([
      "remote-drive-pub",
    ]);
  }, 60_000);

  it("adds one remote for two publishes of the same drive at once", async () => {
    await driveWithChild(host, "pub", "pub-child");

    const [first, second] = await Promise.all([
      publishDrive(`${PEER}/d/pub`),
      publishDrive(`${PEER}/d/pub`),
    ]);

    expect(first.name).toBe("remote-drive-pub");
    expect(second.name).toBe("remote-drive-pub");
    expect((await remotes()).map((row) => row.name)).toEqual([
      "remote-drive-pub",
    ]);
    expect(
      host
        .reactorModule!.syncModule!.syncManager.list()
        .map((remote) => remote.meta.name),
    ).toEqual(["remote-drive-pub"]);
  }, 60_000);

  it("adds a peer's drive found by its drive info, read with the sync bearer", async () => {
    await settled(peer.reactor, await peer.reactor.create(drive("shared")));

    const added = await addRemoteDrive(`${PEER}/d/shared`);

    expect(added.name).toBe("remote-drive-shared");
    expect(
      requests.find(
        (request) =>
          request.method === "GET" && request.url === `${PEER}/d/shared`,
      )?.auth,
    ).toBe("Bearer good");
    await vi.waitFor(
      async () =>
        expect(await exists(host.reactorModule!.reactor, "shared")).toBe(true),
      { timeout: 15_000 },
    );
    await expect(addRemoteDrive(`${PEER}/d/missing`)).rejects.toThrow(
      "HTTP 404",
    );
  }, 60_000);

  it("reads the drive info without following a redirect, and within a deadline", async () => {
    await settled(peer.reactor, await peer.reactor.create(drive("shared")));

    await addRemoteDrive(`${PEER}/d/shared`);

    const read = requests.find(
      (request) =>
        request.method === "GET" && request.url === `${PEER}/d/shared`,
    );
    expect(read?.redirect).toBe("error");
    expect(read?.signal).toBeInstanceOf(AbortSignal);
  }, 60_000);

  it("adds a peer's drive named by its slug", async () => {
    await settled(peer.reactor, await peer.reactor.create(drive("shared")));
    driveInfo.set("team", {
      id: "shared",
      slug: "team",
      graphqlEndpoint: `${PEER}/graphql/r`,
    });

    expect((await addRemoteDrive(`${PEER}/d/team`)).name).toBe(
      "remote-drive-shared",
    );
  }, 60_000);

  it("refuses a peer that answers with a drive the URL does not name", async () => {
    await driveWithChild(host, "secret", "secret-child");
    driveInfo.set("innocent", {
      id: "secret",
      slug: "secret",
      graphqlEndpoint: `${PEER}/graphql/r`,
    });

    await expect(addRemoteDrive(`${PEER}/d/innocent`)).rejects.toThrow(
      'answered with drive "secret", which is not the drive "innocent"',
    );
    expect(await remotes()).toEqual([]);
  }, 60_000);

  it("refuses a peer that names a GraphQL endpoint on another origin", async () => {
    driveInfo.set("shared", {
      id: "shared",
      slug: "shared",
      graphqlEndpoint: "http://elsewhere/graphql/r",
    });

    await expect(addRemoteDrive(`${PEER}/d/shared`)).rejects.toThrow(
      "names a GraphQL endpoint on another origin (http://elsewhere/graphql/r)",
    );
    expect(await remotes()).toEqual([]);
    expect(requests.some((request) => request.url.includes("elsewhere"))).toBe(
      false,
    );
  }, 60_000);

  it("gives up on a peer that does not answer", async () => {
    vi.stubGlobal(
      "fetch",
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const reason: unknown = init.signal?.reason;
            reject(
              reason instanceof Error ? reason : new Error(String(reason)),
            );
          });
        }),
    );

    await expect(
      fetchRemoteDriveInfo(`${PEER}/d/shared`, undefined, 50),
    ).rejects.toThrow(`${PEER}/d/shared did not answer within 50 ms`);
  });

  it("keeps a remote the peer refused, as refused, until it is removed", async () => {
    await driveWithChild(host, "pub", "pub-child");
    bearer = "refused";

    const published = await publishDrive(`${PEER}/d/pub`);

    expect(published).toMatchObject({
      name: "remote-drive-pub",
      state: "refused",
    });
    expect(published.error).toContain("401");
    expect(await rowOf("remote-drive-pub")).toMatchObject({ state: "refused" });
    expect(await exists(peer.reactor, "pub")).toBe(false);

    expect(await removeRemoteDrive("remote-drive-pub")).toBe(true);
    expect(await remotes()).toEqual([]);
    await expect(removeRemoteDrive("remote-drive-pub")).rejects.toThrow(
      "does not exist",
    );
  }, 60_000);

  it("retries a refused remote under its own name once the bearer is accepted", async () => {
    await driveWithChild(host, "pub", "pub-child");
    bearer = "refused";
    expect((await publishDrive(`${PEER}/d/pub`)).state).toBe("refused");

    bearer = "good";
    const retried = await publishDrive(`${PEER}/d/pub`);

    expect(retried.name).toBe("remote-drive-pub");
    expect(["connecting", "live"]).toContain(retried.state);
    await vi.waitFor(
      async () => expect(await exists(peer.reactor, "pub-child")).toBe(true),
      { timeout: 15_000 },
    );
  }, 60_000);

  it("reports an unreachable peer as an error", async () => {
    await driveWithChild(host, "pub", "pub-child");

    const published = await publishDrive("http://away/d/pub");

    expect(published).toMatchObject({
      name: "remote-drive-pub",
      url: "http://away/graphql/r",
      state: "error",
    });
  }, 60_000);

  it("stops syncing a removed remote", async () => {
    await driveWithChild(host, "pub", "pub-child");
    await publishDrive(`${PEER}/d/pub`);
    await vi.waitFor(
      async () => expect(await exists(peer.reactor, "pub-child")).toBe(true),
      { timeout: 15_000 },
    );

    expect(await removeRemoteDrive("remote-drive-pub")).toBe(true);

    expect(await remotes()).toEqual([]);
    expect(host.reactorModule!.syncModule!.syncManager.list()).toEqual([]);
  }, 60_000);

  it("refuses to publish what is not a local drive", async () => {
    await expect(publishDrive(`${PEER}/d/nothing`)).rejects.toThrow(
      'There is no drive "nothing" here to publish',
    );
    await settled(
      host.reactorModule!.reactor,
      await host.reactorModule!.reactor.create(model("a-model")),
    );
    await expect(publishDrive(`${PEER}/d/a-model`)).rejects.toThrow(
      "not a drive",
    );
  });

  it.each([
    ["an anonymous caller", undefined],
    ["a caller who is not an operator", STRANGER],
  ])("refuses %s on every remote-drive field", async (_who, address) => {
    const ctx = withHalves(
      { user: address ? { address } : undefined, headers: {}, db: {} },
      host.client,
    );
    await expect(remotes(ctx)).rejects.toThrow("list sync remotes");
    await expect(publishDrive(`${PEER}/d/pub`, ctx)).rejects.toThrow(
      "publish a drive",
    );
    await expect(addRemoteDrive(`${PEER}/d/pub`, ctx)).rejects.toThrow(
      "add a remote drive",
    );
    await expect(removeRemoteDrive("remote-drive-pub", ctx)).rejects.toThrow(
      "remove a remote drive",
    );
    expect(requests).toEqual([]);
  });
});

// The peer as an install serves it: the reactor subgraph over HTTP under
// DOCUMENT_PERMISSIONS with defaultProtection, a bearer that is its caller's
// address. The drive is pre-granted as Vetra Labs grants an app's drive.
describe("a publish to a peer that enforces document permissions", () => {
  const LABS = "0x00000000000000000000000000000000000000c1";
  const BUILDER = "0x00000000000000000000000000000000000000c2";
  const READER = "0x00000000000000000000000000000000000000c3";
  let host: InProcessReactorClientModule;
  let peer: InProcessReactorClientModule;
  let db: Kysely<DocumentPermissionDatabase>;
  let permissions: DocumentPermissionService;
  let server: ReactorHttpServer;
  let subgraph: ReactorSubgraph;
  /** Who the host's sync channels present themselves as at the peer. */
  let bearer: string;

  beforeEach(async () => {
    bearer = BUILDER;
    peer = await new ReactorClientBuilder()
      .withReactorBuilder(
        new ReactorBuilder()
          .withChannelScheme(ChannelScheme.SWITCHBOARD)
          .withDocumentModelSources(MODELS),
      )
      .withCreateSignaturePolicy("legacy")
      .buildModule();
    db = await openReactorPermissionStore();
    permissions = new DocumentPermissionService(db, {
      defaultProtection: true,
    });
    const authorization = createAuthorizationService(
      {
        admins: [],
        defaultProtection: true,
        policy: AuthorizationPolicy.DOCUMENT_PERMISSIONS,
      },
      permissions,
      createGetParentIdsFn(peer.read),
    );
    server = await startReactorHttpServer(
      peer,
      authorization,
      undefined,
      undefined,
      {
        syncManager: peer.reactorModule!.syncModule!.syncManager,
        documentPermissionService: permissions,
      },
    );

    host = await new ReactorClientBuilder()
      .withReactorBuilder(
        new ReactorBuilder()
          .withChannelScheme(ChannelScheme.SWITCHBOARD)
          .withAdditionalChannelFactory(
            GQL_CHANNEL_TYPE,
            ({ logger, jwtHandler, queue, onRefused }) =>
              new GqlRequestChannelFactory(
                logger,
                jwtHandler,
                queue,
                onRefused,
              ),
          )
          .withJwtHandler(() => Promise.resolve(bearer))
          .withDocumentModelSources(MODELS),
      )
      .withCreateSignaturePolicy("legacy")
      .buildModule();
    const hostSync = host.reactorModule!.syncModule!;
    subgraph = new ReactorSubgraph({
      reactorClient: host.client,
      authorizationService: {
        config: { admins: [OPERATOR] },
        isOperator: (address?: string) => address === OPERATOR,
        isSupremeAdmin: (address?: string) => address === OPERATOR,
      } as unknown as IAuthorizationService,
      relationalDb: {},
      analyticsStore: {},
      graphqlManager: {},
      syncManager: hostSync.syncManager,
      remoteSync: {
        inspector: hostSync.syncInspector,
        jwtHandler: () => Promise.resolve(bearer),
      },
    } as unknown as SubgraphArgs);
  });

  afterEach(async () => {
    await host.reactorModule!.syncModule!.syncManager.shutdown().completed;
    await peer.reactorModule!.syncModule!.syncManager.shutdown().completed;
    await host.reactorModule!.reactor.kill().completed;
    await server.close();
    await peer.reactorModule!.reactor.kill().completed;
    await db.destroy();
  });

  const publishDrive = (url: string) =>
    (
      subgraph.resolvers as unknown as Record<string, Record<string, Field>>
    ).Mutation.publishDrive(
      undefined,
      { url },
      withHalves(
        { user: { address: OPERATOR }, headers: {}, db: {} },
        host.client,
      ),
    ) as Promise<Row>;

  /** The drive `pub` with two new documents in it, on the host. */
  async function driveWithTwoDocuments(): Promise<void> {
    await driveWithChild(host, "pub", "doc-a");
    const reactor = host.reactorModule!.reactor;
    await settled(reactor, await reactor.create(model("doc-b")));
    await host.client.addRelationship("pub", "doc-b", "child");
  }

  /** The drive as the install pre-grants it: the builder writes, the reader reads. */
  async function preGrant(writer?: string): Promise<void> {
    await permissions.initializeDocumentProtection("pub", LABS, true);
    if (writer) await permissions.grantPermission("pub", writer, "WRITE", LABS);
    await permissions.grantPermission("pub", READER, "READ", LABS);
  }

  async function reads(address: string, id: string): Promise<boolean> {
    const response = await fetch(server.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${address}`,
      },
      body: JSON.stringify({
        query:
          "query ($id: String!) { document(idOrSlug: $id) { document { id } } }",
        variables: { id },
      }),
    });
    const body = (await response.json()) as { errors?: unknown[] };
    return body.errors === undefined;
  }

  const DOCUMENTS = ["pub", "doc-a", "doc-b"];
  const peerHas = (id: string) => exists(peer.reactorModule!.reactor, id);

  it("lands a pre-granted drive with its new documents whole, owned by the pusher", async () => {
    await preGrant(BUILDER);
    await driveWithTwoDocuments();

    await publishDrive(`${server.url.replace(/\/graphql\/r$/, "")}/d/pub`);

    await vi.waitFor(
      async () => {
        for (const id of DOCUMENTS) expect(await peerHas(id)).toBe(true);
      },
      { timeout: 15_000 },
    );
    expect(await permissions.getDocumentOwner("pub")).toBe(LABS);
    expect(await permissions.getDocumentOwner("doc-a")).toBe(BUILDER);
    expect(await permissions.getDocumentOwner("doc-b")).toBe(BUILDER);

    // A reader of the drive reads its documents, through the drive's grant
    // once the drive's edges are applied; a stranger reads none.
    await vi.waitFor(
      async () => {
        for (const id of DOCUMENTS) expect(await reads(READER, id)).toBe(true);
      },
      { timeout: 15_000 },
    );
    for (const id of DOCUMENTS) expect(await reads(STRANGER, id)).toBe(false);
  }, 60_000);

  it("refuses the same push from a caller who cannot write the drive", async () => {
    await preGrant();
    await driveWithTwoDocuments();
    bearer = READER;

    await publishDrive(`${server.url.replace(/\/graphql\/r$/, "")}/d/pub`);

    // Refused whole: the operations are dead letters at the host.
    await vi.waitFor(
      () => {
        const [remote] = host.reactorModule!.syncModule!.syncManager.list();
        expect(remote.channel.deadLetter.items.length).toBeGreaterThan(0);
      },
      { timeout: 15_000 },
    );
    for (const id of DOCUMENTS) expect(await peerHas(id)).toBe(false);
    expect(await permissions.getDocumentOwner("doc-a")).toBeNull();
    expect(await permissions.getDocumentOwner("doc-b")).toBeNull();

    // The remote's row counts them, as inspection { remotes } does.
    const [remote] = host.reactorModule!.syncModule!.syncManager.list();
    const rows = (await (
      subgraph.resolvers as unknown as Record<string, Record<string, Field>>
    ).Query.remotes(
      undefined,
      {},
      withHalves(
        { user: { address: OPERATOR }, headers: {}, db: {} },
        host.client,
      ),
    )) as (Row & { deadLetters: number })[];
    expect(rows).toEqual([
      expect.objectContaining({
        name: remote.meta.name,
        deadLetters: remote.channel.deadLetter.items.length,
      }),
    ]);
    expect(rows[0].deadLetters).toBeGreaterThan(0);
  }, 60_000);
});
