// A rejected action over HTTP, through the Apollo gateway: a per-model sync
// mutation answers with a GraphQL error, `execute` with the document.
import {
  ReactorBuilder,
  ReactorClientBuilder,
  type InProcessReactorClientModule,
  type WriteReceipt,
} from "@powerhousedao/reactor";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { testSigner } from "@powerhousedao/shared/testing";
import { defineDocumentModel, materialize, ph } from "document-model";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openAuthorization } from "../utils/read-gate-fixture.js";
import {
  startReactorHttpServer,
  type ReactorHttpServer,
} from "../utils/reactor-http-server.js";

const ItemNotFound = ph.error("ItemNotFound");

// The class a legacy (`gen/`) model's reducers throw, as codegen writes it: a
// code field, `name` left as "Error", and the class name as the identity.
class ItemMissing extends Error {
  errorCode = "ITEM_MISSING";
  constructor(message = "ItemMissing") {
    super(message);
  }
}
// The gateway tags each error with the subgraph that raised it.
const SERVICE = ":graphql/rejection-items";

function itemsModel(): DocumentModelModule {
  const items = defineDocumentModel({
    id: "test/rejection-items",
    name: "RejectionItems",
    description: "",
    extension: "items",
    author: { name: "Powerhouse" },
    version: 1,
    scopes: {
      global: {
        schema: ph.object("RejectionItemsState", {
          fields: { count: ph.Int({ required: true }) },
        }),
        initialValue: { count: 0 },
      },
      local: { schema: null, initialValue: {} },
    },
  });
  const input = () =>
    ph.input({ fields: { id: ph.String({ required: true }) } });
  return materialize(
    items.version({
      modules: [
        items.module("items", {
          operations: ({ global }) => ({
            addItem: global({
              input: input(),
              reduce(state) {
                state.count += 1;
              },
            }),
            removeItem: global({
              input: input(),
              errors: [ItemNotFound],
              reduce(_state, { id }, { errors }) {
                throw new errors.ItemNotFound(`No item ${id}`);
              },
            }),
            loseItem: global({
              input: input(),
              reduce(_state, { id }) {
                throw new ItemMissing(`Lost item ${id}`);
              },
            }),
            breakItem: global({
              input: input(),
              reduce() {
                throw new Error("plain failure");
              },
            }),
          }),
        }),
      ],
    }),
  ) as unknown as DocumentModelModule;
}

type GraphQLError = { message: string; extensions?: Record<string, unknown> };
type Response<T> = { data?: T | null; errors?: GraphQLError[] };
type ItemsField = { state: { global: { count: number } } } | null;
type ItemsResponse = Response<{ RejectionItems: Record<string, ItemsField> }>;

let module: InProcessReactorClientModule;
let server: ReactorHttpServer;

async function post<T>(url: string, query: string, variables: object) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as Response<T>;
}

async function createItems(baseReducer: 2 | 3): Promise<string> {
  const created = await module.write.createEmpty("test/rejection-items", {
    protocolVersions: { "base-reducer": baseReducer },
  });
  const { documentId } = await created.readable;
  const stored = await module.read.get(documentId);
  expect(stored.header.protocolVersions?.["base-reducer"]).toBe(baseReducer);
  return documentId;
}

function perModel(field: string, documentId: string): Promise<ItemsResponse> {
  return post(
    server.supergraphUrl,
    `mutation($id: String!) {
      RejectionItems {
        ${field}(documentIdOrSlug: $id, input: { id: "x1" }) {
          state { global { count } }
        }
      }
    }`,
    { id: documentId },
  );
}

function rawAction(type: string) {
  return {
    id: randomUUID(),
    type,
    timestampUtcMs: new Date().toISOString(),
    input: { id: "x1" },
    scope: "global",
  };
}

beforeAll(async () => {
  module = await new ReactorClientBuilder()
    .withSigner(await testSigner())
    .withReactorBuilder(
      new ReactorBuilder().withDocumentModelSources([
        itemsModel(),
        driveDocumentModelModule as unknown as DocumentModelModule,
      ]),
    )
    .buildModule();
  server = await startReactorHttpServer(
    module,
    openAuthorization,
    undefined,
    undefined,
    {},
    true,
  );
});

afterAll(async () => {
  await server.close();
  module.reactor.kill();
});

describe("a per-model sync mutation", () => {
  it.each([2, 3] as const)(
    "returns the document when the action applies (base-reducer %i)",
    async (baseReducer) => {
      const documentId = await createItems(baseReducer);

      const response = await perModel("addItem", documentId);

      expect(response.errors).toBeUndefined();
      expect(response.data?.RejectionItems.addItem?.state.global.count).toBe(1);
    },
  );

  it("answers a declared error with its code and name on base-reducer 2", async () => {
    const documentId = await createItems(2);

    const response = await perModel("removeItem", documentId);

    expect(response.errors).toHaveLength(1);
    const [error] = response.errors!;
    expect(error.message).toBe("No item x1");
    expect(error.extensions).toEqual({
      code: "ITEM_NOT_FOUND",
      errorName: "ItemNotFound",
      serviceName: SERVICE,
    });
    expect(ItemNotFound.is(error)).toBe(true);
    expect(response.data).toBeNull();
  });

  it("answers a legacy generated error class with its code and class name on base-reducer 2", async () => {
    const documentId = await createItems(2);

    const response = await perModel("loseItem", documentId);

    expect(response.errors).toHaveLength(1);
    const [error] = response.errors!;
    expect(error.message).toBe("Lost item x1");
    expect(error.extensions).toEqual({
      code: "ITEM_MISSING",
      errorName: "ItemMissing",
      serviceName: SERVICE,
    });
    expect(ph.error("ItemMissing", { code: "ITEM_MISSING" }).is(error)).toBe(
      true,
    );
    expect(response.data).toBeNull();
  });

  it.each([2, 3] as const)(
    "answers a plain Error with OPERATION_REJECTED (base-reducer %i)",
    async (baseReducer) => {
      const documentId = await createItems(baseReducer);

      const response = await perModel("breakItem", documentId);

      expect(response.errors).toHaveLength(1);
      expect(response.errors![0].message).toBe("plain failure");
      expect(response.errors![0].extensions).toEqual({
        code: "OPERATION_REJECTED",
        serviceName: SERVICE,
      });
      expect(response.data).toBeNull();
    },
  );

  // Base-reducer 3 records only the message, so the job result carries no
  // name or code (PH-30). When it does, this answers as on base-reducer 2.
  it("answers a declared error with OPERATION_REJECTED on base-reducer 3, before PH-30", async () => {
    const documentId = await createItems(3);

    const response = await perModel("removeItem", documentId);

    expect(response.errors).toHaveLength(1);
    const [error] = response.errors!;
    expect(error.message).toBe("No item x1");
    expect(error.extensions).toEqual({
      code: "OPERATION_REJECTED",
      serviceName: SERVICE,
    });
    expect(ItemNotFound.is(error)).toBe(false);
    expect(response.data).toBeNull();
  });
});

// A local write the decision model refuses fails its job; a `denied` outcome
// comes only from a write decided where it lands (a backdated or synced
// operation), which a per-model mutation never submits. So the receipt of the
// one write is rewritten to the denial a positioned write reports.
describe("a per-model sync mutation whose receipt reports a denial", () => {
  it.each([2, 3] as const)(
    "answers FORBIDDEN with the reason (base-reducer %i)",
    async (baseReducer) => {
      const documentId = await createItems(baseReducer);
      const write = module.write;
      const execute = write.execute.bind(write);
      const deny = (receipt: WriteReceipt): WriteReceipt => ({
        ...receipt,
        job: {
          ...receipt.job,
          result: receipt.job.result && {
            allApplied: false,
            actions: receipt.job.result.actions.map(
              ({ actionId, scope, index }) => ({
                actionId,
                scope,
                index,
                kind: "denied" as const,
                reason: "Not a member",
              }),
            ),
          },
        },
      });
      let denied = 0;
      write.execute = async (...args) => {
        const handle = await execute(...args);
        denied += 1;
        return {
          ...handle,
          written: handle.written.then(deny),
          readable: handle.readable.then(deny),
        };
      };
      let response: ItemsResponse;
      try {
        response = await perModel("addItem", documentId);
      } finally {
        write.execute = execute;
      }

      expect(denied).toBe(1);
      expect(response.errors).toHaveLength(1);
      expect(response.errors![0].message).toBe("Not a member");
      expect(response.errors![0].extensions).toEqual({
        code: "FORBIDDEN",
        serviceName: SERVICE,
      });
      expect(response.data).toBeNull();
    },
  );
});

describe("the reactor subgraph's writes on a rejected action", () => {
  it("execute and mutateDocument return the document, executeBatch the outcome with its name and code (base-reducer 2)", async () => {
    const documentId = await createItems(2);

    const executed = await post<{
      execute: { state: { global: { count: number } } };
    }>(
      server.url,
      `mutation($id: String!, $actions: [ActionInput!]!) {
        execute(documentIdOrSlug: $id, actions: $actions) { state }
      }`,
      { id: documentId, actions: [rawAction("REMOVE_ITEM")] },
    );
    const mutated = await post<{
      mutateDocument: { state: { global: { count: number } } };
    }>(
      server.url,
      `mutation($id: String!, $actions: [JSONObject!]!) {
        mutateDocument(documentIdentifier: $id, actions: $actions) { state }
      }`,
      { id: documentId, actions: [rawAction("REMOVE_ITEM")] },
    );
    const batch = await post<{
      executeBatch: {
        jobs: { job: { status: string; result: { actions: unknown[] } } }[];
      };
    }>(
      server.url,
      `mutation($jobs: [ExecutionJobInput!]!) {
        executeBatch(jobs: $jobs) { jobs { key job { status result } } }
      }`,
      {
        jobs: [
          {
            key: "a",
            documentIdOrSlug: documentId,
            scope: "global",
            branch: "main",
            actions: [rawAction("REMOVE_ITEM")],
            dependsOn: [],
          },
        ],
      },
    );

    expect(executed.errors).toBeUndefined();
    expect(executed.data?.execute.state.global.count).toBe(0);
    expect(mutated.errors).toBeUndefined();
    expect(mutated.data?.mutateDocument.state.global.count).toBe(0);
    expect(batch.errors).toBeUndefined();
    const [{ job }] = batch.data!.executeBatch.jobs;
    expect(job.status).toBe("READ_READY");
    expect(job.result.actions).toEqual([
      expect.objectContaining({
        kind: "reducer-error",
        message: "No item x1",
        name: "ItemNotFound",
        code: "ITEM_NOT_FOUND",
      }),
    ]);
    expect(ItemNotFound.is(job.result.actions[0])).toBe(true);
  });
});
