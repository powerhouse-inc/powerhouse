import { PGlite } from "@electric-sql/pglite";
import {
  REACTOR_SCHEMA,
  ReactorBuilder,
  ReactorClientBuilder,
  type IReactorClient,
  type InProcessReactorClientModule,
} from "@powerhousedao/reactor";
import {
  DriveNodeView,
  NodeProcessor,
  reactorDriveActions as rd,
  reactorDriveDocumentModelModule,
  type ReactorDriveDatabase,
} from "@powerhousedao/reactor-drive";
import {
  deleteNode,
  driveDocumentModelModule,
  moveNode,
  updateNode,
} from "@powerhousedao/shared/document-drive";
import type {
  Action,
  PHDocument,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import { createZip } from "@powerhousedao/shared/document-model";
import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";
import { Sample } from "document-model/test/sample";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addFileWithProgress,
  extractInitialState,
  fetchDocumentOperations,
  loadFile,
} from "../src/actions/document.js";
import { DocumentModelNotFoundError } from "../src/errors.js";
import { bindPHStoreToWindow, createPHStore } from "../src/hooks/ph-store.js";
import type { PHGlobal } from "../src/types/global.js";
import { createP256Signer } from "./utils/p256-signer.js";

const LIST_TYPE = "test/list";

function listVersion(version: number) {
  const model = defineDocumentModel({
    id: LIST_TYPE,
    name: "List",
    description: "Items, and a title from version 2.",
    extension: "list",
    author: { name: "Powerhouse" },
    version,
    scopes: {
      global: {
        schema: ph.object("ListState", {
          fields: {
            items: ph.list(ph.String({ required: true }), { required: true }),
            title: ph.String(),
          },
        }),
        initialValue: { items: [], title: null },
      },
      local: { schema: null, initialValue: {} },
    },
  });
  return model.version({
    modules: [
      model.module("items", {
        operations: ({ global }) => ({
          addItem: global({
            input: ph.input({
              fields: { item: ph.String({ required: true }) },
            }),
            reduce(state, input) {
              state.items.push(input.item);
            },
          }),
        }),
      }),
    ],
  });
}

const supportedVersions = [1, 2] as const;
const upgradeManifest: UpgradeManifest<typeof supportedVersions> = {
  documentType: LIST_TYPE,
  latestVersion: 2,
  supportedVersions,
  upgrades: {
    v2: {
      toVersion: 2,
      description: "Titles the list.",
      upgradeReducer: (document) => {
        const titled = (state: unknown) => {
          const base = state as { global: object };
          return { ...base, global: { ...base.global, title: "Untitled" } };
        };
        return {
          ...document,
          state: titled(document.state),
          initialState: titled(document.initialState),
        } as unknown as typeof document;
      },
    },
  },
};

const family = materialize(
  defineDocumentModelFamily({
    versions: [listVersion(1), listVersion(2)],
    upgradeManifest,
  }),
);
const listModels = [family.at(1), family.at(2)];

const addItem = (item: string): Action =>
  (listModels[0].actions as Record<string, (input: unknown) => Action>).addItem(
    { item },
  );

function install(state: Record<string, unknown>) {
  bindPHStoreToWindow(createPHStore(state as PHGlobal));
}

const globalOf = (document: PHDocument) =>
  (document.state as unknown as { global: unknown }).global;

const storedSample = { ...Sample, definition: undefined };

async function startReactor(): Promise<InProcessReactorClientModule> {
  const database = new Kysely<ReactorDriveDatabase>({
    dialect: new PGliteDialect(new PGlite()),
  });
  return new ReactorClientBuilder()
    .withDriveNodeSource(new DriveNodeView(database.withSchema(REACTOR_SCHEMA)))
    .withReactorBuilder(
      new ReactorBuilder()
        .withKysely(database as never)
        .withReadModelFactory(async (dependencies) => {
          const nodes = new NodeProcessor(
            database as never,
            REACTOR_SCHEMA,
            dependencies.operationIndex,
            dependencies.writeCache,
            dependencies.processorManagerConsistencyTracker,
          );
          await nodes.init();
          return nodes;
        })
        .withDocumentModelSources([
          driveDocumentModelModule,
          reactorDriveDocumentModelModule,
          storedSample,
          ...listModels,
        ])
        .withUpgradeManifests([upgradeManifest]),
    )
    .withSigner(await createP256Signer())
    .buildModule();
}

describe("importing a .phd file into another reactor", () => {
  let source: InProcessReactorClientModule;
  let target: InProcessReactorClientModule;
  let client: IReactorClient;
  let driveId: string;

  beforeEach(async () => {
    [source, target] = await Promise.all([startReactor(), startReactor()]);
    client = source.client;
    const drive = await target.client.createEmpty("powerhouse/document-drive");
    driveId = drive.header.id;
    install({ reactorClient: target.client, reactorClientModule: target });
  });

  afterEach(async () => {
    bindPHStoreToWindow(createPHStore());
    await Promise.all(
      [source, target].map((module) => module.reactor.kill().completed),
    );
  });

  async function create(
    documentType: string,
    baseReducer: number,
    documentModelVersion = 1,
  ): Promise<string> {
    const document = await client.createEmpty(documentType, {
      documentModelVersion,
      protocolVersions: { "base-reducer": baseReducer },
    });
    expect(document.header.protocolVersions?.["base-reducer"]).toBe(
      baseReducer,
    );
    return document.header.id;
  }

  const addItems = (id: string, ...items: string[]) =>
    client.execute(id, "main", items.map(addItem));

  async function exportFile(id: string): Promise<File> {
    const document = await client.get(id);
    const operations = await fetchDocumentOperations(client.read, document);
    const data = await createZip({
      ...document,
      operations,
      initialState: extractInitialState(operations.document),
    });
    return new File([new Uint8Array(data)], "exported.phd");
  }

  async function importFile(file: File): Promise<PHDocument> {
    const node = await addFileWithProgress(file, driveId);
    return target.client.get(node!.id);
  }

  async function roundTrip(id: string): Promise<PHDocument> {
    const imported = await importFile(await exportFile(id));
    const original = await client.get(id);
    expect(imported.header.id).toBe(id);
    expect(imported.header.name).toBe(original.header.name);
    expect(imported.header.protocolVersions).toEqual(
      original.header.protocolVersions,
    );
    expect(globalOf(imported)).toEqual(globalOf(original));
    return imported;
  }

  describe.each([2, 3])("on base-reducer %i", (baseReducer) => {
    it("keeps the folders of a reactor-drive", async () => {
      const id = await create("powerhouse/reactor-drive", baseReducer);
      const child = await create(LIST_TYPE, baseReducer);
      const folder = (folderId: string, parentFolderId: string | null = null) =>
        rd.addFolder({ folderId, parentFolderId, name: folderId });
      let time = Date.now();
      // Connect changes a folder in the `global` scope, whoever added it.
      for (const actions of [
        [rd.setDriveName({ name: "Drive" })],
        ["a", "b", "c", "d", "e", "f"].map((name) => folder(name)),
        [
          moveNode({ srcFolder: "b", targetParentFolder: "a" }),
          moveNode({ srcFolder: "c", targetParentFolder: "a" }),
          updateNode({ id: "c", name: "Renamed" }),
          { ...rd.updateFolder({ folderId: "d", name: "D" }), scope: "global" },
          deleteNode({ id: "e" }),
        ],
        [
          folder("g", "b"),
          rd.updateFolder({ folderId: "c", parentFolderId: "g" }),
          rd.removeFolder({ folderId: "f" }),
        ],
      ]) {
        await client.execute(
          id,
          "main",
          actions.map((action) => ({
            ...action,
            timestampUtcMs: new Date(++time).toISOString(),
          })),
        );
      }
      const folders = async ({ read }: InProcessReactorClientModule) =>
        (await read.drives.listNodes(id)).results
          .filter(({ kind }) => kind === "folder")
          .map((node) => [node.id, node.name, node.parentFolder])
          .sort();
      const original = await folders(source);
      expect(original).toEqual([
        ["a", "a", null],
        ["b", "b", "a"],
        ["c", "Renamed", "g"],
        ["d", "D", null],
        ["g", "g", "b"],
      ]);
      await client.addRelationship(id, child, "drive/child");

      await roundTrip(id);

      expect(await folders(target)).toEqual(original);
    });

    it("keeps the name, the edits and an undo", async () => {
      const id = await create(LIST_TYPE, baseReducer);
      await client.rename(id, "Groceries");
      await addItems(id, "milk", "eggs", "bread");
      await client.undo(id);

      const imported = await roundTrip(id);

      expect(imported.header.name).toBe("Groceries");
      expect(globalOf(imported)).toMatchObject({ items: ["milk", "eggs"] });
    });

    it("keeps two undos in a row", async () => {
      const id = await create(LIST_TYPE, baseReducer);
      await addItems(id, "milk", "eggs", "bread");
      await client.undo(id);
      await client.undo(id);

      expect(globalOf(await roundTrip(id))).toMatchObject({ items: ["milk"] });
    });

    it("keeps an edit made after two undos", async () => {
      const id = await create(LIST_TYPE, baseReducer);
      await addItems(id, "milk", "eggs", "bread");
      await client.undo(id);
      await client.undo(id);
      await addItems(id, "tea");

      expect(globalOf(await roundTrip(id))).toMatchObject({
        items: ["milk", "tea"],
      });
    });

    it("keeps undos made on both sides of a model upgrade", async () => {
      const id = await create(LIST_TYPE, baseReducer);
      await addItems(id, "milk", "eggs");
      await client.undo(id);
      await client.upgradeDocument(id, 2);
      await addItems(id, "bread", "tea", "salt");
      await client.undo(id);
      await client.undo(id);

      const imported = await roundTrip(id);

      expect(imported.state.document.version).toBe(2);
      expect(globalOf(imported)).toEqual({
        items: ["milk", "bread"],
        title: "Untitled",
      });
    });

    it("keeps an undo of an edit made before a model upgrade", async () => {
      const id = await create(LIST_TYPE, baseReducer);
      await addItems(id, "milk", "eggs");
      await client.upgradeDocument(id, 2);
      await client.undo(id);

      expect(globalOf(await roundTrip(id))).toEqual({
        items: ["milk"],
        title: "Untitled",
      });
    });

    it("imports a document whose every edit was undone", async () => {
      const id = await create(LIST_TYPE, baseReducer);
      await addItems(id, "milk");
      await client.undo(id);

      expect(globalOf(await roundTrip(id))).toMatchObject({ items: [] });
    });

    it("imports a document of a model without defineDocumentModel", async () => {
      const id = await create("test/sample", baseReducer);
      await client.execute(id, "main", [
        Sample.actions.setSampleName({ name: "Invoice" }),
        Sample.actions.setSampleDescription({ description: "first" }),
        Sample.actions.setSampleDescription({ description: "second" }),
      ]);
      await client.undo(id);

      expect(globalOf(await roundTrip(id))).toMatchObject({
        name: "Invoice",
        description: "first",
      });
    });
  });

  it("reports a document type that isn't installed", async () => {
    const id = await create(LIST_TYPE, 3);
    const file = await exportFile(id);
    const read = {
      getDocumentModelModules: () => Promise.resolve({ results: [] }),
    };
    install({ reactorClientModule: { client: { read } } });

    await expect(loadFile(file)).rejects.toSatisfy((error) =>
      DocumentModelNotFoundError.isError(error),
    );
  });
});
