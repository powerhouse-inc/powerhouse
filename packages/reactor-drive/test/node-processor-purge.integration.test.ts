import type { Kysely } from "kysely";
import { describe, expect, it } from "vitest";
import { addFolderAction } from "../src/actions.js";
import type { ReactorDriveDatabase } from "../src/schema/tables.js";
import {
  childDocument,
  driveBackends,
  driveFixture,
  succeeded,
  sweepSettled,
  type DriveHarness,
} from "./utils/drive-harness.js";

async function nodesOf(view: Kysely<ReactorDriveDatabase>, id: string) {
  return view
    .selectFrom("DriveNode")
    .selectAll()
    .where((eb) => eb.or([eb("id", "=", id), eb("driveId", "=", id)]))
    .execute();
}

async function nameOf(view: Kysely<ReactorDriveDatabase>, docId: string) {
  return view
    .selectFrom("DocumentName")
    .select("name")
    .where("docId", "=", docId)
    .executeTakeFirst();
}

describe.each(driveBackends)(
  "NodeProcessor purge [%s]",
  (_name, openBackend) => {
    const { start } = driveFixture(openBackend);
    /** A drive with a folder holding a file, deleted with both deletions lost. */
    async function deletedDriveWithRows(h: DriveHarness) {
      const drive = await h.drives.create({ global: { name: "Doomed" } });
      const driveId = drive.header.id;
      const folder = await h.drives.addFolder(driveId, "Private");
      const file = childDocument("Secret");
      await h.drives.addFile(driveId, file, folder.id);
      const fileId = file.header.id;

      for (const id of [fileId, driveId]) {
        const lost = h.bus.dropWriteReadyFor(id);
        await h.reactor.deleteDocument(id, h.signer);
        await lost;
      }

      expect(await nodesOf(h.view, driveId)).toHaveLength(2);
      expect(await nameOf(h.view, fileId)).toEqual({ name: "Secret" });
      return { driveId, fileId };
    }

    async function purge(h: DriveHarness, ids: string[]): Promise<string[]> {
      const infos = await h.module.documentPurgeService.enqueuePurge(
        ids,
        "request-1",
      );
      return infos.map((info) => info.id);
    }

    it("erases a purged drive's rows when the marker arrives live", async () => {
      const h = await start();
      const { driveId, fileId } = await deletedDriveWithRows(h);

      for (const jobId of await purge(h, [driveId, fileId])) {
        await succeeded(h.reactor, jobId);
      }

      expect(await nodesOf(h.view, driveId)).toHaveLength(0);
      expect(await nodesOf(h.view, fileId)).toHaveLength(0);
      expect(await nameOf(h.view, fileId)).toBeUndefined();
      expect(await nameOf(h.view, driveId)).toBeUndefined();
    });

    it("erases a purged drive's rows when the marker arrives only by sweep", async () => {
      const h = await start();
      const { driveId, fileId } = await deletedDriveWithRows(h);

      const lost = [h.bus.dropMarkerFor(driveId), h.bus.dropMarkerFor(fileId)];
      await purge(h, [driveId, fileId]);
      await Promise.all(lost);
      expect(await nodesOf(h.view, driveId)).toHaveLength(2);

      await sweepSettled(h);

      expect(await nodesOf(h.view, driveId)).toHaveLength(0);
      expect(await nodesOf(h.view, fileId)).toHaveLength(0);
      expect(await nameOf(h.view, fileId)).toBeUndefined();
    });

    it("re-inserts no purged child on a suffix replay of its drive", async () => {
      const h = await start();
      const drive = await h.drives.create({ global: { name: "Kept" } });
      const driveId = drive.header.id;

      const late = h.bus.dropWriteReadyFor(driveId);
      await h.client.executeAsync(driveId, "main", [
        addFolderAction({
          folderId: "late-folder",
          parentFolderId: null,
          name: "Late",
        }),
      ]);
      await late;

      const file = childDocument("Secret");
      await h.drives.addFile(driveId, file);
      const fileId = file.header.id;
      expect(await nodesOf(h.view, fileId)).toHaveLength(1);

      await succeeded(
        h.reactor,
        (await h.reactor.deleteDocument(fileId, h.signer)).id,
      );
      const [purgeJob] = await purge(h, [fileId]);
      await succeeded(h.reactor, purgeJob!);
      const driveLog = await h.module.operationIndex.get(driveId);
      const types = driveLog.results.map((entry) => entry.action.type);
      expect(types).toContain("ADD_RELATIONSHIP");
      expect(types).not.toContain("REMOVE_RELATIONSHIP");

      await sweepSettled(h);

      const ids = (await nodesOf(h.view, driveId)).map((row) => row.id);
      expect(ids).toEqual(["late-folder"]);
      expect(await nodesOf(h.view, fileId)).toHaveLength(0);
      expect(await nameOf(h.view, fileId)).toBeUndefined();
    });
  },
);
