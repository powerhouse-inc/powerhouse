import {
  DriveCollectionId,
  GQL_CHANNEL_TYPE,
  KyselySyncCursorStorage,
  KyselySyncRemoteStorage,
  REACTOR_SCHEMA,
  type ISyncInspector,
  type ISyncManager,
  type StorageDatabase,
} from "@powerhousedao/reactor";
import type { ILogger } from "document-model";
import { sql, type Kysely } from "kysely";

/** `remote-drive-<driveId>-<uuid>`: what each boot named a `--remote-drive` remote before 6.4. */
const LEGACY_REMOTE_DRIVE_NAME =
  /^remote-drive-(.+)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A stored remote, as far as telling a legacy one apart needs. */
export type RemoteShape = {
  name: string;
  /** The drive collection's key. */
  collectionId: string;
  channelType: string;
};

/**
 * Whether a remote is one that a boot before 6.4 added for `--remote-drive`: a
 * `gql` remote named `remote-drive-<driveId>-<uuid>` that syncs that drive's
 * main branch. Each boot added one more. On a switchboard they were response
 * channels that nobody polled, so none of them ever synced anything; through
 * the `gql` request factory now composed they would come back as live channels,
 * each dialling a URL the operator may no longer pass. A remote named
 * `remote-drive-<driveId>` (or `-2`, `-3`) never matches, and nor does one for
 * a drive whose id itself ends in a uuid, since its collection is that whole id.
 */
export function isLegacyRemoteDrive(remote: RemoteShape): boolean {
  if (remote.channelType !== GQL_CHANNEL_TYPE) return false;
  const driveId = LEGACY_REMOTE_DRIVE_NAME.exec(remote.name)?.[1];
  return (
    driveId !== undefined &&
    remote.collectionId === DriveCollectionId.forDrive(driveId).key
  );
}

/**
 * Deletes the legacy `--remote-drive` remotes (see {@link isLegacyRemoteDrive})
 * from a reactor store before the reactor is built on it: the build starts
 * sync, and sync's startup turns every stored record into a channel, so this
 * is the last point at which they are removed without being dialled once. Runs
 * before the build's migrations, so it reads only columns the first sync
 * migration made, and a store without the sync tables (a new one) is left
 * alone. The record's delete takes its holds and dead letters with it; its
 * cursors go by name, as `ISyncManager.remove` deletes them. Such a remote
 * never received an operation, so it has no received markers. Returns the
 * names deleted.
 */
export async function removeLegacyRemoteDriveRecords(
  db: Kysely<unknown>,
  logger: ILogger,
): Promise<string[]> {
  const found = await sql<{ table_name: string }>`
    select table_name from information_schema.tables
    where table_schema = ${REACTOR_SCHEMA} and table_name = 'sync_remotes'
  `.execute(db);
  if (found.rows.length === 0) return [];

  const store = db.withSchema(
    REACTOR_SCHEMA,
  ) as unknown as Kysely<StorageDatabase>;
  const rows = await store
    .selectFrom("sync_remotes")
    .select(["name", "collection_id", "channel_type"])
    .execute();
  const legacy = rows
    .filter((row) =>
      isLegacyRemoteDrive({
        name: row.name,
        collectionId: row.collection_id,
        channelType: row.channel_type,
      }),
    )
    .map((row) => row.name);

  const remotes = new KyselySyncRemoteStorage(store);
  const cursors = new KyselySyncCursorStorage(store);
  for (const name of legacy) {
    await remotes.remove(name);
    await cursors.remove(name);
    logger.info(
      "Removed remote @name, which an earlier boot added for --remote-drive",
      name,
    );
  }
  return legacy;
}

/**
 * The same clean-up on a reactor whose sync has already started (a
 * caller-provided one, or a store the clean-up above could not read): each
 * legacy remote, connected or not, is removed through the sync manager, which
 * stops its channel. Returns the names removed.
 */
export async function removeLegacyRemoteDrives(
  syncManager: ISyncManager,
  inspector: ISyncInspector | undefined,
  logger: ILogger,
): Promise<string[]> {
  const candidates: RemoteShape[] = syncManager.list().map((remote) => ({
    name: remote.meta.name,
    collectionId: remote.meta.collectionId.key,
    channelType: remote.meta.channelConfig.type,
  }));
  for (const inspection of inspector ? await inspector.inspectRemotes() : []) {
    const unconnected = inspection.unconnected;
    if (!unconnected) continue;
    candidates.push({
      name: inspection.remoteName,
      collectionId: unconnected.collectionId,
      channelType: unconnected.channelType,
    });
  }

  const removed: string[] = [];
  for (const remote of candidates.filter(isLegacyRemoteDrive)) {
    try {
      await syncManager.remove(remote.name);
      removed.push(remote.name);
      logger.info(
        "Removed remote @name, which an earlier boot added for --remote-drive",
        remote.name,
      );
    } catch (error) {
      logger.warn("Could not remove remote @name: @error", remote.name, error);
    }
  }
  return removed;
}
