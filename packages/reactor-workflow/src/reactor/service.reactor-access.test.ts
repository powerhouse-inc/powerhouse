// The run user is the latest publish's signer, and a step's scope comes from
// its reactor connection. Real in-process reactor.
import {
  ReactorBuilder,
  ReactorClientBuilder,
  type IReactorClient,
  type InProcessReactorClientModule,
} from "@powerhousedao/reactor";
import {
  withSignaturePolicy,
  type DocumentModelModule,
} from "@powerhousedao/shared/document-model";
import {
  Connection,
  REACTOR_CONNECTOR_ID,
} from "@powerhousedao/workflow/document-models/connection";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testSigner } from "@powerhousedao/shared/testing";
import { CORE_PIECE_NAME, CORE_PIECE_VERSION } from "../pieces/index.js";
import { buildReactorRunScope } from "./run-scope-builder.js";
import { publishedCaller, publishRunUser } from "./run-user.js";
import { resolveRunAccess } from "./reactor-access.js";
import { RunScopedReactorClient } from "./run-scoped-client.js";
import { NO_JOURNAL } from "./reactor-session.js";

const PUBLISHER = "0xpublisher";
const OTHER = "0xother";
const REACTOR_CONNECTION = "conn-reactor";
const SECRET_CONNECTION = "conn-secret";

let module: InProcessReactorClientModule;
let publisher: IReactorClient;
let other: IReactorClient;
let unsigned: IReactorClient;

function clientOver(signer?: Awaited<ReturnType<typeof testSigner>>) {
  const builder = new ReactorClientBuilder().withReactor(
    module.reactor,
    module.eventBus,
    module.documentIndexer,
    module.documentView,
  );
  return (signer ? builder.withSigner(signer) : builder).build();
}

async function createDocument(
  client: IReactorClient,
  model: DocumentModelModule,
  id: string,
) {
  await client.create(
    withSignaturePolicy(model.utils.createDocument(), "legacy", { id }),
  );
}

async function createWorkflow(
  client: IReactorClient,
  id: string,
  reactorConnectionId: string,
) {
  await createDocument(client, Workflow as never, id);
  await client.execute(id, "main", [
    Workflow.actions.setTrigger({
      id: "trigger",
      pieceName: CORE_PIECE_NAME,
      pieceVersion: CORE_PIECE_VERSION,
      triggerName: "manual",
      reactorConnectionId,
      config: {},
    }),
    Workflow.actions.publishWorkflow({
      publishedAt: "2026-10-02T10:00:00.000Z",
    }),
    Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
  ]);
}

beforeAll(async () => {
  module = await new ReactorClientBuilder()
    .withReactorBuilder(
      new ReactorBuilder().withDocumentModelSources([
        Workflow as unknown as DocumentModelModule,
        Connection as unknown as DocumentModelModule,
      ]),
    )
    .buildModule();
  publisher = await clientOver(await testSigner(PUBLISHER));
  other = await clientOver(await testSigner(OTHER));
  unsigned = await clientOver();

  await createDocument(publisher, Connection as never, REACTOR_CONNECTION);
  await publisher.execute(REACTOR_CONNECTION, "main", [
    Connection.actions.setConnector({
      connectorId: REACTOR_CONNECTOR_ID,
      authType: "REACTOR",
    }),
    Connection.actions.setConfig({
      config: { endpoint: "local", access: "read" },
    }),
  ]);
  await createDocument(publisher, Connection as never, SECRET_CONNECTION);
  await publisher.execute(SECRET_CONNECTION, "main", [
    Connection.actions.setConnector({
      connectorId: "@acme/piece-x#x",
      authType: "SECRET_TEXT",
    }),
  ]);

  await createWorkflow(publisher, "wf-signed", REACTOR_CONNECTION);
  await createWorkflow(unsigned, "wf-unsigned", REACTOR_CONNECTION);
  // Published by the publisher, then republished by someone else.
  await createWorkflow(publisher, "wf-republished", REACTOR_CONNECTION);
  await other.execute("wf-republished", "main", [
    Workflow.actions.publishWorkflow({
      publishedAt: "2026-10-02T11:00:00.000Z",
    }),
  ]);
});

afterAll(() => {
  module.reactor.kill();
});

describe("the run user", () => {
  it("is the latest publish's signer", async () => {
    const runUser = await publishRunUser(publisher, "wf-republished");
    expect(runUser?.address).toBe(OTHER);
  });

  it("binds a suspended run to the publisher at its pinned revision", async () => {
    const first = await publishedCaller(
      publisher,
      "wf-republished",
      undefined,
      3,
    );
    expect(first.runUser?.address).toBe(PUBLISHER);
    expect(
      await publishedCaller(publisher, "wf-republished", undefined, 1),
    ).toEqual({ kind: "unverified", runUser: null });
  });

  it("needs a recorded host origin and an actual unsigned publish on an open host", async () => {
    const host = { reactorClient: publisher, authEnforcement: false };
    const connections = new Set([REACTOR_CONNECTION]);
    const access = (hostInitiated: boolean, revision?: number) =>
      resolveRunAccess(host, "wf-unsigned", connections, {
        hostInitiated,
        revision,
      });
    await expect(access(true)).resolves.toEqual({
      runUser: null,
      hostInitiated: true,
    });
    await expect(access(false)).resolves.toEqual({
      runUser: null,
      hostInitiated: false,
    });
    await expect(access(true, 1)).resolves.toEqual({
      runUser: null,
      hostInitiated: false,
    });
  });

  it("is null for an unsigned publish", async () => {
    await expect(publishRunUser(publisher, "wf-unsigned")).resolves.toBeNull();
  });
});

describe("workflow write proofs", () => {
  it.each(["writer", "other app", "no app", "trusted host", "missing user"])(
    "releases only the exact writer's proof for %s",
    async (kind) => {
      const writer = (await publishRunUser(publisher, "wf-signed"))!;
      expect(writer.subject.key).toBeTruthy();
      const id = "wf-proof-" + kind.replaceAll(" ", "-");
      await createWorkflow(publisher, id, REACTOR_CONNECTION);
      const runUser =
        kind === "trusted host" || kind === "missing user"
          ? null
          : {
              address: writer.address,
              subject: {
                address: writer.address,
                ...(kind !== "no app" && {
                  key: kind === "writer" ? writer.subject.key : "another-app",
                }),
              },
            };
      const scoped = new RunScopedReactorClient(
        publisher,
        {
          runUser,
          hostInitiated: kind === "trusted host",
          requireReactor: "write",
          connection: { access: "write" },
          deadline: Date.now() + 30_000,
          journal: NO_JOURNAL,
        },
        {
          authEnforcement: false,
          hostIdentity: { address: writer.address, key: writer.subject.key! },
        },
      );
      const handle = await scoped.write.execute(id, "main", [
        Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
      ]);
      const receipt = await handle.readable;
      const original = (await publisher.getJobStatus(handle.jobId))
        .consistencyToken;
      expect(original.indexBarrier).toEqual(expect.any(String));
      const proof =
        kind === "writer" || kind === "trusted host"
          ? original.indexBarrier
          : undefined;
      expect(receipt.token.coordinates).toEqual(original.coordinates);
      expect(receipt.token.indexBarrier).toBe(proof);
      expect(
        (await scoped.read.getJobStatus(handle.jobId)).consistencyToken
          .indexBarrier,
      ).toBe(proof);
      expect((await handle.written).token.indexBarrier).toBe(proof);
    },
  );
});

describe("building a run scope", () => {
  const host = () => ({ reactorClient: publisher, authEnforcement: false });
  const runUser = { address: PUBLISHER, subject: { address: PUBLISHER } };

  it("takes access from the bound connection", async () => {
    await expect(
      buildReactorRunScope(host(), {
        reactorConnectionId: REACTOR_CONNECTION,
        requireReactor: "write",
        runUser,
      }),
    ).resolves.toEqual({
      runUser,
      requireReactor: "write",
      connection: { access: "read" },
    });
  });

  it("refuses a step with no reactor connection, or another kind", async () => {
    await expect(
      buildReactorRunScope(host(), {
        reactorConnectionId: null,
        requireReactor: "read",
        runUser,
      }),
    ).rejects.toThrow(/bind a reactor connection/);
    await expect(
      buildReactorRunScope(host(), {
        reactorConnectionId: SECRET_CONNECTION,
        requireReactor: "read",
        runUser,
      }),
    ).rejects.toThrow(/is not a reactor connection/);
  });
});
