import { ConsistencyTracker, REACTOR_SCHEMA } from "@powerhousedao/reactor";
import { defineDocumentModel, materialize, ph } from "document-model";
import { describe, expect, it, vi } from "vitest";
import { removeFolderAction, updateFolderAction } from "../src/actions.js";
import { NodeProcessor } from "../src/processors/node-processor.js";
import {
  childDocument,
  driveBackends,
  driveFixture,
  succeeded,
  sweepSettled,
} from "./utils/drive-harness.js";
import { folderPairs } from "./utils/folder-pairs.js";

const Report = materialize(
  defineDocumentModel({
    name: "Report",
    id: "test/report",
    description: "",
    author: { name: "Test" },
    extension: "report",
    version: 1,
    scopes: {
      global: {
        schema: ph.object("ReportState", {
          fields: { title: ph.String({ required: true }) },
        }),
        initialValue: { title: "Minutes" },
      },
    },
  }).version({
    modules: [],
    indexes: ({ doc, index }) => ({
      direct: index(doc.state.global.title).access({
        scope: "drive",
        require: "read",
      }),
      nested: index(doc.state.global.title).access({
        scope: "drive",
        require: "read",
        traversal: "descendants",
      }),
    }),
  }),
);

describe.each(driveBackends)(
  "Drive index membership [%s]",
  (_name, openBackend) => {
    const fixture = driveFixture(openBackend);
    function start(hiddenFolders = new Set<string>()) {
      return fixture.start((builder) =>
        builder
          .withDocumentModelSources([Report])
          .withModelIndexes({
            packageName: "test-folders",
            indexes: { folderPairs },
          })
          .withIndexPolicy({
            tenant: "tests",
            revision: "one",
            canReadFolder: (_subject, _drive, _branch, id) =>
              !hiddenFolders.has(id),
          }),
      );
    }
    it("tracks official drive nodes independently of folder disclosure and traversal", async () => {
      const hiddenFolders = new Set<string>();
      const h = await start(hiddenFolders);
      const drive = await h.drives.create({ global: { name: "Work" } });
      const driveId = drive.header.id;
      const first = await h.drives.addFolder(driveId, "First");
      const second = await h.drives.addFolder(driveId, "Second", first.id);
      const members = () =>
        h.module.database
          .selectFrom("IndexCandidateWatch as w")
          .innerJoin("IndexCandidateInput as i", "w.input", "i.id")
          .innerJoin("IndexCandidateProbe as p", "w.probe", "p.id")
          .select(["w.member", "w.observed", "w.positive", "p.revision"])
          .where("i.documentId", "=", driveId)
          .where("i.pending", "=", false)
          .where("w.positive", "=", true)
          .whereRef("p.revision", "=", "w.observed")
          .orderBy("w.member")
          .execute();
      const ids = async (folderId?: string) =>
        (await h.read.queryIndex(folderPairs, { driveId, folderId })).results
          .map((row) => row.key[0])
          .sort();
      await vi.waitFor(async () => expect(await members()).toHaveLength(2), {
        timeout: 15000,
      });
      const stored = await members();
      expect(await ids()).toEqual([first.id, second.id].sort());
      expect(await ids(first.id)).toEqual([second.id]);
      hiddenFolders.add(first.id);
      expect(await ids()).toEqual([]);
      await expect(ids(first.id)).rejects.toMatchObject({
        code: "INDEX_DENIED",
      });
      expect(await members()).toEqual(stored);
      hiddenFolders.clear();
      await h.drives.moveNode(driveId, second.id, undefined);
      expect(await ids(first.id)).toEqual([]);
      await h.drives.removeNode(driveId, first.id);
      await vi.waitFor(async () => expect(await members()).toHaveLength(1), {
        timeout: 15000,
      });
      expect(await ids()).toEqual([second.id]);
    });

    it("follows a file moved by a relationship update and does not revive removed edges", async () => {
      const h = await start();
      const drive = await h.drives.create({ global: { name: "Reports" } });
      const driveId = drive.header.id;
      const first = await h.drives.addFolder(driveId, "First");
      const second = await h.drives.addFolder(driveId, "Second", first.id);
      const file = Report.utils.createDocument();
      const id = file.header.id;
      await h.drives.addFile(driveId, file, first.id);
      const move = async (parentFolderId: string | null) => {
        const job = await h.reactor.updateRelationship(
          driveId,
          id,
          "drive/child",
          {
            kind: "file",
            documentType: file.header.documentType,
            parentFolderId,
          },
          "main",
          h.signer,
        );
        await succeeded(h.reactor, job.id);
      };
      const read = () =>
        h.read.queryIndex(folderPairs, {
          driveId,
          folderId: first.id,
          consistency: "complete",
        });
      await expect(read()).resolves.toMatchObject({
        results: [{ key: [second.id] }],
      });
      const titles = async (folderId?: string, nested = false) => {
        const plan = nested ? Report.indexes.nested : Report.indexes.direct;
        const page = await h.read.queryIndex(plan, {
          driveId,
          folderId,
          consistency: "complete",
          failOnProjectionError: true,
        });
        return page.results.map((r) => r.key[0]);
      };
      expect(await titles(first.id)).toEqual(["Minutes"]);
      expect(await titles(second.id)).toEqual([]);
      const clear = await h.reactor.updateRelationship(
        driveId,
        id,
        "drive/child",
        null,
        "main",
        h.signer,
      );
      await succeeded(h.reactor, clear.id);
      await expect(titles(first.id)).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
      await move(second.id);
      expect(await titles(first.id)).toEqual([]);
      expect(await titles(first.id, true)).toEqual(["Minutes"]);
      expect(await titles(second.id)).toEqual(["Minutes"]);
      await expect(read()).resolves.toMatchObject({
        results: [{ key: [second.id] }],
      });
      await expect(h.nodeView.getNode(driveId, id)).resolves.toMatchObject({
        parentFolder: second.id,
      });
      await move(null);
      expect(await titles(first.id, true)).toEqual([]);
      expect(await titles()).toEqual(["Minutes"]);
      await expect(read()).resolves.toMatchObject({
        results: [{ key: [second.id] }],
      });
      await expect(h.nodeView.getNode(driveId, id)).resolves.toMatchObject({
        parentFolder: null,
      });
      const removed = await h.reactor.removeRelationship(
        driveId,
        id,
        "drive/child",
        "main",
        h.signer,
      );
      await succeeded(h.reactor, removed.id);
      await move(first.id);
      expect(await titles(first.id)).toEqual([]);
      expect(await titles(undefined, true)).toEqual([]);
      expect(await h.nodeView.getNode(driveId, id)).toBeUndefined();
      await expect(read()).resolves.toMatchObject({
        results: [{ key: [second.id] }],
      });
    });

    it("keeps a file on folder edits and a folder on unlinks to a missing file", async () => {
      const h = await start();
      const drive = await h.drives.create({ global: { name: "Reports" } });
      const driveId = drive.header.id;
      const folder = await h.drives.addFolder(driveId, "First");
      const file = Report.utils.createDocument();
      const id = file.header.id;
      await h.drives.addFile(driveId, file, folder.id);
      const read = () =>
        h.read.queryIndex(Report.indexes.direct, {
          driveId,
          folderId: folder.id,
          consistency: "complete",
        });
      const expected = { results: [{ key: ["Minutes"] }] };
      await expect(read()).resolves.toMatchObject(expected);
      const stray = await h.client.executeAsync(driveId, "main", [
        updateFolderAction({ folderId: id, parentFolderId: null }),
        removeFolderAction({ folderId: id }),
      ]);
      await succeeded(h.reactor, stray.id);
      const missing = await h.reactor.removeRelationship(
        driveId,
        folder.id,
        "drive/child",
        "main",
        h.signer,
      );
      await succeeded(h.reactor, missing.id);
      await expect(h.nodeView.getNode(driveId, id)).resolves.toMatchObject({
        kind: "file",
        parentFolder: folder.id,
      });
      await expect(
        h.nodeView.getNode(driveId, folder.id),
      ).resolves.toMatchObject({ kind: "folder" });
      await expect(read()).resolves.toMatchObject(expected);
    });

    it("repairs missed file moves when an existing drive first attaches to the index source", async () => {
      const h = await start();
      const drive = await h.drives.create({ global: { name: "Reports" } });
      const driveId = drive.header.id;
      const folder = await h.drives.addFolder(driveId, "Reports");
      const file = Report.utils.createDocument();
      file.header.name = "Report";
      const id = file.header.id;
      await h.drives.addFile(driveId, file);
      const move = await h.reactor.updateRelationship(
        driveId,
        id,
        "drive/child",
        {
          kind: "file",
          documentType: file.header.documentType,
          parentFolderId: folder.id,
        },
        "main",
        h.signer,
      );
      await succeeded(h.reactor, move.id);
      await sweepSettled(h);
      const read = () =>
        h.read.queryIndex(Report.indexes.direct, {
          driveId,
          folderId: folder.id,
          consistency: "complete",
        });
      const expected = { results: [{ key: ["Minutes"] }] };
      await expect(read()).resolves.toMatchObject(expected);
      // An older processor advanced its cursor without projecting the move.
      await h.view
        .updateTable("DriveNode")
        .set({ parentFolder: null })
        .where("driveId", "=", driveId)
        .where("id", "=", id)
        .execute();
      await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      await h.module.database
        .updateTable("IndexCandidateDrive")
        .set({ schemaName: null })
        .where("id", "=", 1)
        .execute();
      const attach = () =>
        new NodeProcessor(
          h.db,
          REACTOR_SCHEMA,
          h.module.operationIndex,
          h.module.writeCache,
          new ConsistencyTracker(),
        ).init();
      await attach();
      await expect(read()).resolves.toMatchObject(expected);
      const repaired = await h.nodeView.getNode(driveId, id);
      expect(repaired).toMatchObject({
        parentFolder: folder.id,
        name: "Report",
      });
      await attach();
      expect(await h.nodeView.getNode(driveId, id)).toEqual(repaired);
      await expect(read()).resolves.toMatchObject(expected);
    });

    it("recaptures membership when a file is linked between drive reads", async () => {
      const h = await start();
      const driveId = (await h.drives.create({ global: { name: "Receipts" } }))
        .header.id;
      const folder = await h.drives.addFolder(driveId, "Receipts");
      const file = Report.utils.createDocument();
      const listAll = h.nodeView.listAll.bind(h.nodeView);
      const spy = vi
        .spyOn(h.nodeView, "listAll")
        .mockImplementationOnce(async (id) => {
          await h.drives.addFile(driveId, file, folder.id);
          return listAll(id);
        });
      try {
        await expect(
          h.read.queryIndex(Report.indexes.direct, {
            driveId,
            folderId: folder.id,
            consistency: "complete",
          }),
        ).resolves.toMatchObject({ results: [{ documentId: file.header.id }] });
      } finally {
        spy.mockRestore();
      }
    });

    it("refuses a stale drive projection, incorrect relationship metadata or a lost processor checkpoint", async () => {
      const h = await start();
      const { database } = h.module;
      const drive = await h.drives.create({ global: { name: "Reports" } });
      const driveId = drive.header.id;
      const folder = await h.drives.addFolder(driveId, "Folders");
      const file = childDocument("Private");
      await h.drives.addFile(driveId, file, folder.id);
      const read = () =>
        h.read.queryIndex(folderPairs, {
          driveId,
          consistency: "complete",
        });
      await expect(read()).resolves.toMatchObject({
        results: [{ key: [folder.id] }],
      });
      const old = await h.view
        .deleteFrom("DriveNode")
        .where("driveId", "=", driveId)
        .where("id", "=", folder.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      await h.view.insertInto("DriveNode").values(old).execute();
      const edge = await database
        .selectFrom("DocumentRelationship")
        .selectAll()
        .where("sourceId", "=", driveId)
        .where("targetId", "=", file.header.id)
        .where("relationshipType", "=", "drive/child")
        .executeTakeFirstOrThrow();
      await database
        .updateTable("DocumentRelationship")
        .set({ metadata: { kind: "file", parentFolderId: null } })
        .where("id", "=", edge.id)
        .execute();
      await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      await database
        .updateTable("DocumentRelationship")
        .set({ metadata: edge.metadata })
        .where("id", "=", edge.id)
        .execute();
      await expect(read()).resolves.toMatchObject({
        results: [{ key: [folder.id] }],
      });
      await database
        .deleteFrom("ViewState")
        .where("readModelId", "=", "reactor-drive-node-processor")
        .execute();
      await expect(read()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    });

    it("checks the processor source again if its registration changes during final folder authorization", async () => {
      const hidden = new Set<string>();
      const h = await start(hidden);
      const drive = await h.drives.create({ global: { name: "Release" } });
      const driveId = drive.header.id;
      const folder = await h.drives.addFolder(driveId, "Private");
      let checks = 0;
      const original = h.nodeView.listAll.bind(h.nodeView);
      const view = vi
        .spyOn(h.nodeView, "listAll")
        .mockImplementation(async (driveId) => {
          const rows = await original(driveId);
          if (++checks === 2) {
            await h.module.database
              .updateTable("IndexCandidateDrive")
              .set({ schemaName: null })
              .where("id", "=", 1)
              .execute();
          }
          return rows;
        });
      try {
        await expect(
          h.read.queryIndex(folderPairs, {
            driveId,
            folderId: folder.id,
          }),
        ).rejects.toMatchObject({ code: "INDEX_CAPABILITY_MISSING" });
      } finally {
        view.mockRestore();
      }
    });
  },
);
