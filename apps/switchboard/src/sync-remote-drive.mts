import {
  DriveCollectionId,
  parseDriveUrl,
  type ISyncManager,
  type JwtHandler,
  type SyncRefusal,
  type SyncRefusalHandler,
} from "@powerhousedao/reactor";
import type { ILogger } from "document-model";

/** The channel type a switchboard opens to another reactor. */
const CLIENT_CHANNEL_TYPE = "gql";

/** A drive this switchboard syncs with a remote reactor. */
export type SyncedDrive = {
  driveId: string;
  /**
   * Who held the drive when the remote was set up: `pull` only the remote,
   * `push` only this switchboard, `both` each. The channel syncs both ways
   * whichever it was.
   */
  direction: "pull" | "push" | "both";
  remoteName: string;
};

/** A remote this switchboard opened to another reactor. */
export type SyncRemote = { name: string; driveId: string; url: string };

export type SyncRemoteDriveDeps = {
  syncManager: ISyncManager;
  client: { get(identifier: string): Promise<{ header: { id: string } }> };
  jwtHandler?: JwtHandler;
  /** Told when the remote refuses the bearer, as the sync channels tell it. */
  onRefused?: SyncRefusalHandler;
  fetchFn?: typeof fetch;
  log?: ILogger;
};

/** A drive URL this switchboard cannot sync with; the message says why. */
export class RemoteDriveError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RemoteDriveError";
  }
}

/** The stable name of the one remote a drive syncs through. */
export function remoteNameOf(driveId: string): string {
  return `remote-drive-${driveId}`;
}

/** The client remotes `syncManager` holds, one per synced drive. */
export function listSyncRemotes(syncManager: ISyncManager): SyncRemote[] {
  return syncManager
    .list()
    .filter((remote) => remote.meta.channelConfig.type === CLIENT_CHANNEL_TYPE)
    .map(({ meta }) => ({
      name: meta.name,
      driveId: meta.collectionId.driveId,
      url: String(meta.channelConfig.parameters.url),
    }));
}

/**
 * Syncs the drive at `url` (`<reactor>/d/<drive id or slug>`) with the
 * reactor serving it, through one remote named after the drive.
 *
 * Who holds the drive decides how it starts. The remote answers its drive
 * info: this switchboard pulls it (and pushes too, if it holds the drive as
 * well). The remote answers 404 and this switchboard holds the drive: it
 * pushes it, which needs the drive's id in the URL, not a slug. Neither
 * holds it: a {@link RemoteDriveError}.
 *
 * A remote that already syncs the drive with the same reactor is kept, so
 * the same URL at every boot leaves one remote.
 */
export async function syncRemoteDrive(
  deps: SyncRemoteDriveDeps,
  url: string,
): Promise<SyncedDrive> {
  let parsed: ReturnType<typeof parseDriveUrl>;
  try {
    parsed = parseDriveUrl(url);
  } catch (error) {
    throw new RemoteDriveError(`"${url}" is not a drive URL`, {
      cause: error,
    });
  }
  const segment = parsed.driveId;
  if (!segment) {
    throw new RemoteDriveError(`"${url}" names no drive`);
  }

  const response = await requestDriveInfo(deps, url);
  let driveId: string;
  let direction: SyncedDrive["direction"];
  if (response.ok) {
    driveId = await driveIdOf(response, url);
    direction =
      (await localDriveId(deps, driveId)) === driveId ? "both" : "pull";
  } else if (response.status === 404) {
    const local = await localDriveId(deps, segment);
    if (local === undefined) {
      throw new RemoteDriveError(
        `Neither this switchboard nor ${parsed.graphqlEndpoint} holds the drive "${segment}"`,
      );
    }
    if (local !== segment) {
      throw new RemoteDriveError(
        `"${segment}" is this switchboard's slug for the drive ${local}: push it as ${url.replace(/[^/]+\/?$/, local)}`,
      );
    }
    driveId = local;
    direction = "push";
  } else {
    throw new RemoteDriveError(
      `${url} answered HTTP ${response.status} to the drive info request`,
    );
  }

  const remoteName = await ensureRemote(
    deps.syncManager,
    driveId,
    parsed.graphqlEndpoint,
  );
  deps.log?.info(
    "Syncing drive @driveId with @endpoint (@direction)",
    driveId,
    parsed.graphqlEndpoint,
    direction,
  );
  return { driveId, direction, remoteName };
}

/**
 * `GET <url>` with a bearer for it. A refused bearer is reported, and the
 * request goes once more with a fresh one: a pre-F3g remote's next bearer
 * names no host.
 */
async function requestDriveInfo(
  deps: SyncRemoteDriveDeps,
  url: string,
): Promise<Response> {
  const fetchFn = deps.fetchFn ?? fetch;
  const send = async () => {
    const token = await deps.jwtHandler?.(url);
    try {
      const response = await fetchFn(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      return { response, sentToken: token !== undefined };
    } catch (error) {
      throw new RemoteDriveError(`Cannot reach ${url}`, { cause: error });
    }
  };
  const first = await send();
  const refusal = await refusalOf(first.response);
  if (!first.sentToken || !refusal) return first.response;
  deps.onRefused?.(url, refusal);
  return refusal.status === 401 ? (await send()).response : first.response;
}

/** A 401 or 403, with the reason its body names. */
async function refusalOf(response: Response): Promise<SyncRefusal | undefined> {
  if (response.status !== 401 && response.status !== 403) return undefined;
  const body = (await response
    .clone()
    .json()
    .catch(() => undefined)) as { reason?: unknown } | undefined;
  return typeof body?.reason === "string"
    ? { status: response.status, reason: body.reason }
    : { status: response.status };
}

async function driveIdOf(response: Response, url: string): Promise<string> {
  const info = (await response.json().catch(() => undefined)) as
    | { id?: unknown }
    | undefined;
  if (typeof info?.id !== "string" || info.id === "") {
    throw new RemoteDriveError(`${url} answered no drive id`);
  }
  return info.id;
}

/** The id of the local document `identifier` names, if this switchboard holds it. */
async function localDriveId(
  deps: SyncRemoteDriveDeps,
  identifier: string,
): Promise<string | undefined> {
  try {
    return (await deps.client.get(identifier)).header.id;
  } catch {
    return undefined;
  }
}

async function ensureRemote(
  syncManager: ISyncManager,
  driveId: string,
  endpoint: string,
): Promise<string> {
  const collectionId = DriveCollectionId.forDrive(driveId);
  const existing = syncManager
    .list()
    .find(
      (remote) =>
        remote.meta.channelConfig.type === CLIENT_CHANNEL_TYPE &&
        remote.meta.collectionId.equals(collectionId),
    );
  if (existing) {
    const existingUrl = String(existing.meta.channelConfig.parameters.url);
    if (existingUrl !== endpoint) {
      throw new RemoteDriveError(
        `The drive ${driveId} already syncs with ${existingUrl}, not ${endpoint}`,
      );
    }
    return existing.meta.name;
  }
  const remoteName = remoteNameOf(driveId);
  await syncManager.add(remoteName, collectionId, {
    type: CLIENT_CHANNEL_TYPE,
    parameters: { url: endpoint },
  });
  return remoteName;
}
