import {
  DEFAULT_DRIVE_CONTAINER_TYPES,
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
  client: {
    get(
      identifier: string,
    ): Promise<{ header: { id: string; documentType: string } }>;
  };
  jwtHandler?: JwtHandler;
  /**
   * Told when the remote refuses the bearer, as the sync channels tell it;
   * true sends the request once more, with the next bearer.
   */
  onRefused?: (...args: Parameters<SyncRefusalHandler>) => boolean | void;
  /** False when this switchboard's reactor cannot open client channels. */
  opensClientChannels?: boolean;
  fetchFn?: typeof fetch;
  /** How long the remote has to answer the drive info request. Default 10 s. */
  requestTimeoutMs?: number;
  log?: ILogger;
};

const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

/** Waits between attempts to bind a remote drive at start; the last repeats. */
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

/**
 * The remotes the start-up loop before 6.4 left: one per start, named
 * `remote-drive-<drive id>-<random uuid>`.
 */
const LEGACY_REMOTE_NAME =
  /^remote-drive-.+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A drive URL this switchboard cannot sync with; the message says why. */
export class RemoteDriveError extends Error {
  /**
   * Whether the same URL may work later: the remote did not answer, or
   * neither side held the drive yet.
   */
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { cause?: unknown; retryable?: boolean } = {},
  ) {
    super(
      message,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "RemoteDriveError";
    this.retryable = options.retryable ?? false;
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
  const shown = withoutSecrets(url);
  if (deps.opensClientChannels === false) {
    throw new RemoteDriveError(
      `This switchboard's reactor opens no client sync channels, so it cannot sync ${shown}`,
    );
  }
  let target: URL;
  let parsed: ReturnType<typeof parseDriveUrl>;
  try {
    target = new URL(url);
    parsed = parseDriveUrl(url);
  } catch (error) {
    throw new RemoteDriveError(
      "Not a drive URL: expected <reactor>/d/<drive id or slug>",
      { cause: error },
    );
  }
  if (target.username || target.password || target.search || target.hash) {
    throw new RemoteDriveError(
      `A drive URL carries no credentials, query or fragment: use ${shown}, and syncIdentity to sync as a login`,
    );
  }
  const segment = parsed.driveId;
  if (!segment) {
    throw new RemoteDriveError(`${shown} names no drive`);
  }

  const response = await requestDriveInfo(deps, url);
  let driveId: string;
  let direction: SyncedDrive["direction"];
  if (response.ok) {
    const info = await driveInfoOf(response, url);
    if (segment !== info.id && segment !== info.slug) {
      throw new RemoteDriveError(
        `${url} answered for the drive ${info.id}, not the drive "${segment}"`,
      );
    }
    driveId = info.id;
    direction = "pull";
    const local = await localDocument(deps, driveId);
    if (local?.id === driveId && isDrive(local)) {
      // Pushing a drive this switchboard holds takes its id in the URL: the
      // remote's answer to a slug does not choose what is pushed.
      if (
        segment !== driveId &&
        findRemote(deps.syncManager, driveId)?.endpoint !==
          parsed.graphqlEndpoint
      ) {
        throw new RemoteDriveError(
          `This switchboard holds the drive ${driveId} too: bind it by its id, ${url.replace(/[^/]+\/?$/, driveId)}, to sync it both ways`,
        );
      }
      direction = "both";
    }
  } else if (response.status === 404) {
    const local = await localDocument(deps, segment);
    if (local === undefined) {
      throw new RemoteDriveError(
        `Neither this switchboard nor ${parsed.graphqlEndpoint} holds the drive "${segment}"`,
        { retryable: true },
      );
    }
    if (!isDrive(local)) {
      throw new RemoteDriveError(
        `${local.id} is a ${local.documentType} document, not a drive`,
      );
    }
    if (local.id !== segment) {
      throw new RemoteDriveError(
        `"${segment}" is this switchboard's slug for the drive ${local.id}: push it as ${url.replace(/[^/]+\/?$/, local.id)}`,
      );
    }
    driveId = local.id;
    direction = "push";
  } else {
    throw new RemoteDriveError(
      `${url} answered HTTP ${response.status} to the drive info request`,
      { retryable: response.status >= 500 },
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
  const timeoutMs = deps.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const send = async () => {
    const token = await deps.jwtHandler?.(url);
    try {
      const response = await fetchFn(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { response, sentToken: token !== undefined };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new RemoteDriveError(
        timedOut
          ? `${url} did not answer within ${timeoutMs / 1000} s`
          : `Cannot reach ${url}`,
        { cause: error, retryable: true },
      );
    }
  };
  const first = await send();
  const refusal = await refusalOf(first.response);
  if (!first.sentToken || !refusal) return first.response;
  if (deps.onRefused?.(url, refusal) !== true) return first.response;
  await first.response.body?.cancel().catch(() => undefined);
  return (await send()).response;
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

async function driveInfoOf(
  response: Response,
  url: string,
): Promise<{ id: string; slug?: string }> {
  const info = (await response.json().catch(() => undefined)) as
    | { id?: unknown; slug?: unknown }
    | undefined;
  if (typeof info?.id !== "string" || info.id === "") {
    throw new RemoteDriveError(`${url} answered no drive id`);
  }
  return typeof info.slug === "string"
    ? { id: info.id, slug: info.slug }
    : { id: info.id };
}

/** The local document `identifier` names, if this switchboard holds it. */
async function localDocument(
  deps: SyncRemoteDriveDeps,
  identifier: string,
): Promise<{ id: string; documentType: string } | undefined> {
  try {
    const { header } = await deps.client.get(identifier);
    return { id: header.id, documentType: header.documentType };
  } catch {
    return undefined;
  }
}

function isDrive(document: { documentType: string }): boolean {
  return DEFAULT_DRIVE_CONTAINER_TYPES.has(document.documentType);
}

/** `url` without credentials, query or fragment, to show in messages. */
export function withoutSecrets(url: string): string {
  try {
    const shown = new URL(url);
    shown.username = "";
    shown.password = "";
    shown.search = "";
    shown.hash = "";
    return shown.toString();
  } catch {
    return "(not a URL)";
  }
}

/** Binds and unbinds of one drive on one sync manager, one at a time. */
const driveQueues = new WeakMap<ISyncManager, Map<string, Promise<unknown>>>();

function oneAtATime<T>(
  syncManager: ISyncManager,
  driveId: string,
  task: () => Promise<T>,
): Promise<T> {
  let queue = driveQueues.get(syncManager);
  if (!queue) {
    queue = new Map();
    driveQueues.set(syncManager, queue);
  }
  const byDrive = queue;
  const run = (byDrive.get(driveId) ?? Promise.resolve())
    .catch(() => undefined)
    .then(task);
  byDrive.set(driveId, run);
  void run
    .finally(() => {
      if (byDrive.get(driveId) === run) byDrive.delete(driveId);
    })
    .catch(() => undefined);
  return run;
}

/** The client remotes `syncManager` holds for a drive. */
function remotesOf(syncManager: ISyncManager, driveId: string) {
  const collectionId = DriveCollectionId.forDrive(driveId);
  return syncManager
    .list()
    .filter(
      (remote) =>
        remote.meta.channelConfig.type === CLIENT_CHANNEL_TYPE &&
        remote.meta.collectionId.equals(collectionId),
    );
}

function findRemote(
  syncManager: ISyncManager,
  driveId: string,
): { name: string; endpoint: string } | undefined {
  const remote = remotesOf(syncManager, driveId).at(0);
  return remote
    ? {
        name: remote.meta.name,
        endpoint: String(remote.meta.channelConfig.parameters.url),
      }
    : undefined;
}

function ensureRemote(
  syncManager: ISyncManager,
  driveId: string,
  endpoint: string,
): Promise<string> {
  return oneAtATime(syncManager, driveId, () =>
    addRemoteOnce(syncManager, driveId, endpoint),
  );
}

async function addRemoteOnce(
  syncManager: ISyncManager,
  driveId: string,
  endpoint: string,
): Promise<string> {
  const existing = findRemote(syncManager, driveId);
  if (existing) {
    if (existing.endpoint !== endpoint) {
      throw new RemoteDriveError(
        `The drive ${driveId} already syncs with ${existing.endpoint}, not ${endpoint}: unsync it first`,
      );
    }
    return existing.name;
  }
  const remoteName = remoteNameOf(driveId);
  try {
    await syncManager.add(remoteName, DriveCollectionId.forDrive(driveId), {
      type: CLIENT_CHANNEL_TYPE,
      parameters: { url: endpoint },
    });
  } catch (error) {
    throw new RemoteDriveError(
      `Could not open a sync channel to ${endpoint}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error, retryable: true },
    );
  }
  return remoteName;
}

/**
 * Stops syncing a drive with the reactor it was bound to: its remote is
 * removed, so it can be bound to another. False when it had none.
 */
export function unsyncRemoteDrive(
  syncManager: ISyncManager,
  driveId: string,
): Promise<boolean> {
  return oneAtATime(syncManager, driveId, async () => {
    const remotes = remotesOf(syncManager, driveId);
    for (const remote of remotes) await syncManager.remove(remote.meta.name);
    return remotes.length > 0;
  });
}

/**
 * Removes the client remotes earlier starts left under random names. They
 * synced nothing (the switchboard could not open client channels then), so
 * nothing is lost; the drives still configured are bound again by name.
 */
export async function removeLegacyRemotes(
  syncManager: ISyncManager,
): Promise<string[]> {
  const legacy = syncManager
    .list()
    .filter(
      (remote) =>
        remote.meta.channelConfig.type === CLIENT_CHANNEL_TYPE &&
        LEGACY_REMOTE_NAME.test(remote.meta.name),
    )
    .map((remote) => remote.meta.name);
  for (const name of legacy) await syncManager.remove(name);
  return legacy;
}

/**
 * {@link syncRemoteDrive} until it works or `signal` aborts, waiting longer
 * between attempts. Only failures that may pass are tried again: the remote
 * did not answer, or neither side held the drive yet (a local drive may be
 * created after the start). The first failure is logged as an error.
 */
export async function bindWhenReachable(
  deps: SyncRemoteDriveDeps,
  url: string,
  signal: AbortSignal,
  delaysMs: readonly number[] = RETRY_DELAYS_MS,
): Promise<SyncedDrive | undefined> {
  for (let attempt = 0; !signal.aborted; attempt++) {
    try {
      return await syncRemoteDrive(deps, url);
    } catch (error) {
      const retryable = !(error instanceof RemoteDriveError) || error.retryable;
      if (!retryable) {
        deps.log?.error(
          "Failed to sync remote drive @remoteDriveUrl: @error",
          withoutSecrets(url),
          error,
        );
        return undefined;
      }
      if (attempt === 0) {
        deps.log?.error(
          "Failed to sync remote drive @remoteDriveUrl, trying again in the background: @error",
          withoutSecrets(url),
          error,
        );
      } else {
        deps.log?.debug(
          "Remote drive @remoteDriveUrl still cannot sync: @error",
          withoutSecrets(url),
          error,
        );
      }
      await pause(
        delaysMs[Math.min(attempt, delaysMs.length - 1)] ?? 30_000,
        signal,
      );
    }
  }
  return undefined;
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref();
    signal.addEventListener("abort", done, { once: true });
  });
}
