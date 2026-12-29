// A drive's workflows reach past one page of its nodes: through the real
// in-process client, with the node source Switchboard gives it.
import { PGlite } from "@electric-sql/pglite";
import {
  REACTOR_SCHEMA,
  ReactorBuilder,
  ReactorClientBuilder,
  type InProcessReactorClientModule,
} from "@powerhousedao/reactor";
import { AuthorizationPolicy, type Context } from "@powerhousedao/reactor-api";
import {
  DriveNodeView,
  NodeProcessor,
  type ReactorDriveDatabase,
} from "@powerhousedao/reactor-drive";
import * as engine from "@powerhousedao/reactor-workflow";
import type { WorkflowRuntimeService } from "@powerhousedao/reactor-workflow";
import {
  addFolder,
  driveDocumentModelModule,
} from "@powerhousedao/shared/document-drive";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import {
  createRelationalDb,
  type IRelationalDb,
} from "@powerhousedao/shared/processors";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";
import {
  MemoryKeyStorage,
  RenownCryptoBuilder,
  RenownCryptoSigner,
} from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  composeWorkflowRuntime,
  type ComposedWorkflowRuntime,
} from "../src/workflow-runtime.mjs";

const WORKFLOW_TYPE = "powerhouse/workflow";
const CALLER = {
  headers: {},
  db: {},
  user: { address: "0xabc" },
} as unknown as Context;

// The client's default page is 100 nodes, and the workflow service asks for
// 1,000. The folders put the drive's last two workflows past both.
const WORKFLOW_COUNT = 110;
const FOLDER_COUNT = 900;

const openAuthorization = {
  config: {
    admins: [],
    defaultProtection: false,
    policy: AuthorizationPolicy.OPEN,
  },
  isSupremeAdmin: () => true,
  canRead: () => Promise.resolve(true),
  canWrite: () => Promise.resolve(true),
};

const logger = {
  verbose: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  child: () => logger,
} as unknown as ILogger;

// Manual trigger, then a Delay that keeps the run WAITING.
const waitingWorkflow = () => [
  Workflow.actions.setTrigger({
    id: "t1",
    pieceName: engine.CORE_PIECE_NAME,
    pieceVersion: engine.CORE_PIECE_VERSION,
    triggerName: "manual",
    config: {},
  }),
  Workflow.actions.addStep({
    id: "wait",
    key: "wait",
    name: "wait",
    pieceName: engine.CORE_PIECE_NAME,
    pieceVersion: engine.CORE_PIECE_VERSION,
    actionName: "delay",
    config: { mode: "for", amount: 1, unit: "days" },
  }),
  Workflow.actions.addEdge({ id: "e0", from: "t1", to: "wait", port: "next" }),
];

const callableWorkflow = () => [
  Workflow.actions.setTrigger({
    id: "t1",
    pieceName: "@activepieces/piece-subflows",
    pieceVersion: "0.7.0",
    triggerName: "callableFlow",
    config: { mode: "simple", exampleData: { sampleData: {} } },
  }),
];

describe("the workflows of a drive with more than one page of nodes", () => {
  let database: Kysely<unknown>;
  let runDatabase: Kysely<unknown>;
  let module: InProcessReactorClientModule;
  let composed: ComposedWorkflowRuntime;
  let runtime: WorkflowRuntimeService;
  let drive: string;
  // The last two nodes of the drive.
  let waiting: string;
  let callable: string;
  let workflowIds: string[];

  async function addWorkflow(): Promise<string> {
    const { client } = module;
    const document = await client.read.newDocument(WORKFLOW_TYPE);
    const added = await client.write.drives.addFile(drive, document);
    await added.readable;
    return added.documentId;
  }

  async function addEnabledWorkflow(
    definition: ReturnType<typeof waitingWorkflow | typeof callableWorkflow>,
  ): Promise<string> {
    const id = await addWorkflow();
    await module.client.execute(id, "main", [
      ...definition,
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-01T00:00:00.000Z",
      }),
      Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
    ]);
    return id;
  }

  beforeAll(async () => {
    database = new Kysely<unknown>({
      dialect: new PGliteDialect(new PGlite()),
    });
    const crypto = await new RenownCryptoBuilder()
      .withKeyPairStorage(new MemoryKeyStorage())
      .build();
    module = await new ReactorClientBuilder()
      .withSigner(new RenownCryptoSigner(crypto, "switchboard"))
      .withReactorBuilder(
        new ReactorBuilder()
          .withDocumentModelSources([
            driveDocumentModelModule as unknown as DocumentModelModule,
            Workflow as unknown as DocumentModelModule,
          ])
          .withKysely(database as never)
          .withReadModelFactory(
            async ({
              operationIndex,
              writeCache,
              processorManagerConsistencyTracker,
            }) => {
              const nodes = new NodeProcessor(
                database,
                REACTOR_SCHEMA,
                operationIndex,
                writeCache,
                processorManagerConsistencyTracker,
              );
              await nodes.init();
              return nodes;
            },
          ),
      )
      .withDriveNodeSource(
        new DriveNodeView(
          database.withSchema(
            REACTOR_SCHEMA,
          ) as unknown as Kysely<ReactorDriveDatabase>,
        ),
      )
      .buildModule();

    const { client } = module;
    const created = await client.write.drives.create({
      global: { name: "Big" },
    });
    await created.readable;
    drive = created.documentId;

    workflowIds = [];
    for (let index = 0; index < WORKFLOW_COUNT; index += 1) {
      workflowIds.push(await addWorkflow());
    }
    await client.execute(
      drive,
      "main",
      Array.from({ length: FOLDER_COUNT }, (_, index) =>
        addFolder({ id: `folder-${index}`, name: `Folder ${index}` }),
      ),
    );
    waiting = await addEnabledWorkflow(waitingWorkflow());
    callable = await addEnabledWorkflow(callableWorkflow());
    workflowIds.push(waiting, callable);

    runDatabase = new Kysely<unknown>({
      dialect: new PGliteDialect(new PGlite()),
    });
    composed = await composeWorkflowRuntime({
      reactorClient: client,
      relationalDb: createRelationalDb(runDatabase) as IRelationalDb,
      attachments: {} as never,
      authorizationService: openAuthorization as never,
      logger,
      singletonLease: false,
      load: () =>
        Promise.resolve({
          ...engine,
          createWorkflowRuntime: (deps) =>
            (runtime = engine.createWorkflowRuntime(deps)),
        }),
    });
  }, 120_000);

  afterAll(async () => {
    await composed.stop();
    await module.reactor.kill().completed;
    await database.destroy();
    await runDatabase.destroy();
  });

  it("lists every one of them", async () => {
    const ids = await runtime.driveWorkflowIds(drive, CALLER);
    expect(ids).toHaveLength(workflowIds.length);
    expect(ids.toSorted()).toEqual(workflowIds.toSorted());
  });

  it("serves the runs of one past the first page", async () => {
    const fired = await runtime.fire(
      waiting,
      undefined,
      "manual",
      undefined,
      CALLER,
    );
    expect(fired.status).toBe("WAITING");

    const runs = await runtime.runs({ driveId: drive }, CALLER);
    expect(runs.map(({ row }) => row.id)).toEqual([fired.runId]);
    const waitingRuns = await runtime.waitingRuns({ driveId: drive }, CALLER);
    expect(waitingRuns.map(({ run }) => run.row.id)).toEqual([fired.runId]);
  });

  it("offers a callable one past the first page", async () => {
    const { data } = await runtime.listFlows(waiting, undefined, CALLER);
    expect(data.map(({ id }) => id)).toEqual([callable]);
  });
});
