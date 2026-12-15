// A dispatched action the reducer rejects reaches the caller's onErrors with
// the reducer's error, against a real reactor in-process and over the worker RPC.
import type { IReactorClient } from "@powerhousedao/reactor";
import { MessageRouter, createPortTransport } from "@powerhousedao/reactor/rpc";
import {
  addFolder,
  type DocumentDriveDocument,
} from "@powerhousedao/shared/document-drive";
import type {
  Action,
  DocumentDispatch,
  DocumentModelModule,
  PHDocument,
  RejectedAction,
} from "@powerhousedao/shared/document-model";
import { defineDocumentModel, materialize, ph } from "document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperationRejectedError } from "../src/errors.js";
import { createDispatch } from "../src/hooks/dispatch.js";
import { connectReactorClient } from "../src/rpc/connect-reactor.js";
import { ReactorHost } from "../src/rpc/reactor-host.js";
import {
  createInMemoryReactorClient,
  type InMemoryReactor,
} from "./rpc/reactor-fixture.js";

const ItemNotFound = ph.error("ItemNotFound");

// The class a legacy (`gen/`) model's reducers throw, as codegen writes it: a
// code field, `name` left as "Error", and the class name as the identity.
class ItemMissing extends Error {
  errorCode = "ITEM_MISSING";
  constructor(message = "ItemMissing") {
    super(message);
  }
}

const itemsDefinition = defineDocumentModel({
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
const itemsModel = materialize(
  itemsDefinition.version({
    modules: [
      itemsDefinition.module("items", {
        operations: ({ global }) => ({
          removeItem: global({
            input: ph.input({ fields: { id: ph.String({ required: true }) } }),
            errors: [ItemNotFound],
            reduce(_state, { id }, { errors }) {
              throw new errors.ItemNotFound(`No item ${id}`);
            },
          }),
          loseItem: global({
            input: ph.input({ fields: { id: ph.String({ required: true }) } }),
            reduce(_state, { id }) {
              throw new ItemMissing(`Lost item ${id}`);
            },
          }),
        }),
      }),
    ],
  }),
);

type Mode = {
  client: IReactorClient;
  dispose: () => Promise<void>;
};

async function inProcess(): Promise<Mode> {
  return createInMemoryReactorClient([
    itemsModel as unknown as DocumentModelModule,
  ]);
}

async function overWorkerRpc(): Promise<Mode> {
  const reactor: InMemoryReactor = await createInMemoryReactorClient([
    itemsModel as unknown as DocumentModelModule,
  ]);
  const host = new ReactorHost({
    build: () => Promise.resolve(reactor.client),
  });
  const channel = new MessageChannel();
  const disconnect = host.connect(createPortTransport(channel.port1));
  const router = new MessageRouter();
  router.attach(createPortTransport(channel.port2));
  const client = connectReactorClient(router, {
    version: { appBuildId: "b1", rpcProtocolVersion: 1, models: [] },
    construct: {},
  });
  return {
    client,
    dispose: async () => {
      disconnect();
      channel.port1.close();
      channel.port2.close();
      await reactor.dispose();
    },
  };
}

type Outcome = { errors?: Error[]; result?: PHDocument };

function dispatchTo(
  document: PHDocument,
  actions: Action | Action[],
): Promise<Outcome> {
  return new Promise((resolve) => {
    const outcome: Outcome = {};
    createDispatch(() => document)(
      actions,
      (errors) => {
        outcome.errors = errors;
      },
      (result) => {
        outcome.result = result;
        resolve(outcome);
      },
    );
  });
}

describe.each([
  ["in-process", inProcess],
  ["worker", overWorkerRpc],
])("a dispatch the reducer rejects (%s)", (_mode, start) => {
  let mode: Mode;
  let drive: PHDocument;

  beforeEach(async () => {
    mode = await start();
    vi.stubGlobal("window", { ph: { reactorClient: mode.client } });
    drive = await mode.client.createEmpty("powerhouse/document-drive");
    await mode.client.execute(drive.header.id, "main", [
      addFolder({ id: "f1", name: "A" }),
    ]);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await mode.dispose();
  });

  it("reports the reducer's error to onErrors", async () => {
    const current = await mode.client.get(drive.header.id);
    const action = addFolder({ id: "f1", name: "B" });

    const { errors } = await dispatchTo(current, action);

    expect(errors).toHaveLength(1);
    const [error] = errors!;
    expect(OperationRejectedError.isError(error)).toBe(true);
    expect(error).toMatchObject({
      message: "Node with id f1 already exists!",
      kind: "reducer-error",
      documentId: drive.header.id,
      actionId: action.id,
      actionType: "ADD_FOLDER",
      scope: "global",
    });
  });

  it("reports only the rejected action of a batch, from a stale document", async () => {
    const applied = addFolder({ id: "f2", name: "B" });
    const rejected = addFolder({ id: "f1", name: "C" });

    const { errors, result } = await dispatchTo(drive, [applied, rejected]);

    expect(
      errors?.map((error) => (error as OperationRejectedError).actionId),
    ).toEqual([rejected.id]);
    const nodes = (result as DocumentDriveDocument).state.global.nodes;
    expect(nodes.map((node) => node.id).sort()).toEqual(["f1", "f2"]);
  });

  it("runs onErrors, then onSuccess with the document, on a rejection", async () => {
    const current = await mode.client.get(drive.header.id);
    const calls: string[] = [];

    const result = await new Promise<PHDocument>((resolve) => {
      createDispatch(() => current)(
        addFolder({ id: "f1", name: "B" }),
        () => calls.push("onErrors"),
        (document) => {
          calls.push("onSuccess");
          resolve(document);
        },
      );
    });

    expect(calls).toEqual(["onErrors", "onSuccess"]);
    expect(result.header.id).toBe(drive.header.id);
  });

  it("tells onSuccess which actions were rejected", async () => {
    const rejectedBy = (actions: Action[]) =>
      new Promise<RejectedAction[]>((resolve) => {
        createDispatch(() => drive)(actions, undefined, (_, outcome) =>
          resolve(outcome.rejected),
        );
      });
    const rejected = addFolder({ id: "f1", name: "F" });

    const rejection = await rejectedBy([
      addFolder({ id: "f4", name: "E" }),
      rejected,
    ]);
    // An editor's `dispatch: DocumentDispatch` gets the same outcome.
    const dispatch: DocumentDispatch = createDispatch<PHDocument, Action>(
      () => drive,
    );
    const success = await new Promise<RejectedAction[]>((resolve) => {
      dispatch(addFolder({ id: "f5", name: "G" }), undefined, (_, outcome) =>
        resolve(outcome.rejected),
      );
    });

    expect(rejection.map((error) => error.actionId)).toEqual([rejected.id]);
    expect(rejection[0]).toMatchObject({
      kind: "reducer-error",
      message: "Node with id f1 already exists!",
    });
    expect(success).toEqual([]);
  });

  it.each([
    [2, true],
    [3, false],
  ] as const)(
    "names the declared error only on base-reducer 2 (base-reducer %i)",
    async (baseReducer, carried) => {
      const created = await mode.client.write.createEmpty(
        "test/rejection-items",
        { protocolVersions: { "base-reducer": baseReducer } },
      );
      const document = await created.document();
      expect(document.header.protocolVersions?.["base-reducer"]).toBe(
        baseReducer,
      );
      const action = itemsModel.actions.removeItem({ id: "x1" });

      const rejected = await new Promise<{
        errors?: Error[];
        rejected: RejectedAction[];
      }>((resolve) => {
        let errors: Error[] | undefined;
        createDispatch(() => document)(
          action,
          (reported) => {
            errors = reported;
          },
          (_, outcome) => resolve({ errors, rejected: outcome.rejected }),
        );
      });

      expect(rejected.errors).toEqual(rejected.rejected);
      expect(rejected.rejected).toHaveLength(1);
      const [rejection] = rejected.rejected;
      expect(OperationRejectedError.isError(rejection)).toBe(true);
      expect(rejection).toMatchObject({
        message: "No item x1",
        kind: "reducer-error",
        documentId: document.header.id,
        actionId: action.id,
        actionType: "REMOVE_ITEM",
        scope: "global",
        index: 0,
      });
      expect(ItemNotFound.is(rejection)).toBe(carried);
      if (carried) {
        expect(rejection).toMatchObject({
          errorName: "ItemNotFound",
          errorCode: "ITEM_NOT_FOUND",
        });
      } else {
        expect(rejection).not.toHaveProperty("errorName");
        expect(rejection).not.toHaveProperty("errorCode");
      }
    },
  );

  it("names a legacy generated error class by its class name and code on base-reducer 2", async () => {
    const created = await mode.client.write.createEmpty(
      "test/rejection-items",
      { protocolVersions: { "base-reducer": 2 } },
    );
    const document = await created.document();
    const action = itemsModel.actions.loseItem({ id: "x1" });

    const { errors } = await dispatchTo(document, action);

    expect(errors).toHaveLength(1);
    const [rejection] = errors!;
    expect(OperationRejectedError.isError(rejection)).toBe(true);
    expect(rejection).toMatchObject({
      message: "Lost item x1",
      kind: "reducer-error",
      actionId: action.id,
      actionType: "LOSE_ITEM",
      errorName: "ItemMissing",
      errorCode: "ITEM_MISSING",
    });
    expect(
      ph.error("ItemMissing", { code: "ITEM_MISSING" }).is(rejection),
    ).toBe(true);
  });

  it("does not call onErrors when every action applies", async () => {
    const current = await mode.client.get(drive.header.id);

    const { errors } = await dispatchTo(
      current,
      addFolder({ id: "f3", name: "D" }),
    );

    expect(errors).toBeUndefined();
  });
});
