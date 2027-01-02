import type {
  DocumentChangeEvent,
  IReactorReadClient,
} from "@powerhousedao/reactor";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import {
  invalidateDriveNodes,
  takeLocalDriveWrite,
} from "./hooks/drive-nodes.js";
import { setDrives } from "./hooks/drives.js";
import { getPHStore } from "./hooks/ph-store.js";
import { DOCUMENT_CHANGE_TYPE } from "./reactor-interop.js";
import { getDrive, getDrives, listDriveIds } from "./utils/drives.js";

export type ReactorDefaultDrivesConfig = {
  defaultDrivesUrl?: string[];
};

export type RefreshReactorDataConfig = {
  debounceDelayMs?: number;
  immediateThresholdMs?: number;
};

const DEFAULT_DEBOUNCE_DELAY_MS = 200;
const DEFAULT_IMMEDIATE_THRESHOLD_MS = 1000;

async function _refreshReactorData(reactor: IReactorReadClient) {
  const drives = await getDrives(reactor);

  setDrives(drives);
}

async function _refreshReactorDataClient(
  reactor: IReactorReadClient | undefined,
) {
  if (!reactor) return;

  setDrives(await getDrives(reactor));
}

function createDebouncedRefreshReactorData(
  debounceDelayMs = DEFAULT_DEBOUNCE_DELAY_MS,
  immediateThresholdMs = DEFAULT_IMMEDIATE_THRESHOLD_MS,
) {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let lastRefreshTime = 0;

  return (reactor: IReactorReadClient, immediate = false) => {
    const now = Date.now();
    const timeSinceLastRefresh = now - lastRefreshTime;

    if (timeout !== null) {
      clearTimeout(timeout);
    }

    if (immediate || timeSinceLastRefresh >= immediateThresholdMs) {
      lastRefreshTime = now;
      return _refreshReactorData(reactor);
    }

    return new Promise<void>((resolve) => {
      timeout = setTimeout(() => {
        lastRefreshTime = Date.now();
        void _refreshReactorData(reactor).then(resolve);
      }, debounceDelayMs);
    });
  };
}

function createDebouncedRefreshReactorDataClient(
  debounceDelayMs = DEFAULT_DEBOUNCE_DELAY_MS,
  immediateThresholdMs = DEFAULT_IMMEDIATE_THRESHOLD_MS,
) {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let lastRefreshTime = 0;

  return (reactor: IReactorReadClient | undefined, immediate = false) => {
    const now = Date.now();
    const timeSinceLastRefresh = now - lastRefreshTime;

    if (timeout !== null) {
      clearTimeout(timeout);
    }

    if (immediate || timeSinceLastRefresh >= immediateThresholdMs) {
      lastRefreshTime = now;
      return _refreshReactorDataClient(reactor);
    }

    return new Promise<void>((resolve) => {
      timeout = setTimeout(() => {
        lastRefreshTime = Date.now();
        void _refreshReactorDataClient(reactor).then(resolve);
      }, debounceDelayMs);
    });
  };
}

export const refreshReactorData = createDebouncedRefreshReactorData();
export const refreshReactorDataClient =
  createDebouncedRefreshReactorDataClient();

/** How often one drive is re-read while it keeps changing (a drive being filled). */
const DEFAULT_DRIVE_REFRESH_MIN_INTERVAL_MS = 10_000;

/**
 * The wait before a failed refresh runs again; it doubles up to the longest.
 * The first wait lets a short gap pass before the next request: a Switchboard
 * backend that fails three requests in a row sends nothing for 30 s.
 */
const DEFAULT_DRIVE_REFRESH_RETRY_MS = 5_000;
const DEFAULT_DRIVE_REFRESH_MAX_RETRY_MS = 30_000;

function currentDrives(): DocumentDriveDocument[] | undefined {
  return getPHStore()?.drives;
}

/**
 * Re-reads one drive and replaces it in the drives store. Only that drive
 * crosses the wire: the list used to be re-fetched whole on any drive change,
 * every drive's node tree included, which on a large mail drive was ten
 * megabytes per change. Without a store (before init) the whole list loads.
 * A read that failed rejects and leaves the drive as it is held.
 */
export async function refreshDrive(
  reactor: IReactorReadClient,
  driveId: string,
): Promise<void> {
  if (!currentDrives()) return _refreshReactorDataClient(reactor);
  const fresh = await getDrive(reactor, driveId);
  // Read after the wait: another refresh may have changed the list meanwhile.
  const drives = currentDrives() ?? [];
  if (!fresh) {
    setDrives(drives.filter((d) => d.header.id !== driveId));
    return;
  }
  const at = drives.findIndex((d) => d.header.id === driveId);
  setDrives(
    at < 0 ? [...drives, fresh] : drives.map((d, i) => (i === at ? fresh : d)),
  );
}

/**
 * Brings the drives store in line with which drives exist: ids come from a
 * headers-only listing, a drive not held yet is loaded on its own, and a drive
 * no longer listed is dropped. Drives already held are kept as they are.
 * When a new drive could not be read, the others are stored and the failure
 * is thrown, so that the caller can refresh again.
 */
export async function refreshDriveMembership(
  reactor: IReactorReadClient,
): Promise<void> {
  const drives = currentDrives();
  if (!drives) return _refreshReactorDataClient(reactor);
  const ids = await listDriveIds(reactor);
  const known = new Set(drives.map((d) => d.header.id));
  const added = await Promise.allSettled(
    ids.filter((id) => !known.has(id)).map((id) => getDrive(reactor, id)),
  );
  // Read after the waits: another refresh may have changed the list meanwhile.
  const held = new Map(
    (currentDrives() ?? []).map((d) => [d.header.id, d] as const),
  );
  for (const result of added) {
    if (result.status === "fulfilled" && result.value) {
      held.set(result.value.header.id, result.value);
    }
  }
  setDrives(
    ids
      .map((id) => held.get(id))
      .filter((d): d is DocumentDriveDocument => d !== undefined),
  );
  const failed = added.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
}

export type DriveChangeHandlerOptions = {
  /** The least time between two re-reads of the same drive; default 10 s. */
  minIntervalMs?: number;
  /** The wait before a failed refresh runs again; default 5 s. */
  retryMs?: number;
  /** The longest that wait grows to while the refresh keeps failing; default 30 s. */
  maxRetryMs?: number;
  /** Called once for a refresh that failed, not again for its retries. */
  onError?: (error: unknown) => void;
};

/** The membership's key among the drive ids; no drive has this id. */
const MEMBERSHIP = "";

/**
 * Routes a drive-type document change to the smallest refresh: an update
 * re-reads that one drive and invalidates its node cache, at most once per
 * `minIntervalMs` while it keeps changing (at once after a write from this
 * tab, see `markLocalDriveWrite`); a creation or deletion refreshes the
 * membership and loads only what is new. A refresh that failed (no network,
 * a server that is away) runs again until the reactor answers, so the change
 * shows without a reload.
 */
export function createDriveChangeHandler(
  reactor: IReactorReadClient,
  options: DriveChangeHandlerOptions = {},
): (event: DocumentChangeEvent) => void {
  const minIntervalMs =
    options.minIntervalMs ?? DEFAULT_DRIVE_REFRESH_MIN_INTERVAL_MS;
  const retryMs = options.retryMs ?? DEFAULT_DRIVE_REFRESH_RETRY_MS;
  const maxRetryMs = options.maxRetryMs ?? DEFAULT_DRIVE_REFRESH_MAX_RETRY_MS;
  const onError = options.onError ?? (() => undefined);
  const lastAt = new Map<string, number>();
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const failures = new Map<string, number>();

  const unschedule = (key: string) => {
    const timer = pending.get(key);
    if (timer !== undefined) clearTimeout(timer);
    pending.delete(key);
  };
  const retry = (key: string, refresh: () => void, error: unknown) => {
    const failed = failures.get(key) ?? 0;
    failures.set(key, failed + 1);
    if (failed === 0) onError(error);
    // A refresh already scheduled for this key is the retry.
    if (pending.has(key)) return;
    pending.set(
      key,
      setTimeout(refresh, Math.min(retryMs * 2 ** failed, maxRetryMs)),
    );
  };

  const run = (driveId: string) => {
    lastAt.set(driveId, Date.now());
    unschedule(driveId);
    refreshDrive(reactor, driveId)
      .then(() => {
        failures.delete(driveId);
        invalidateDriveNodes(driveId);
      })
      .catch((error: unknown) => retry(driveId, () => run(driveId), error));
  };
  const runMembership = () => {
    unschedule(MEMBERSHIP);
    refreshDriveMembership(reactor)
      .then(() => failures.delete(MEMBERSHIP))
      .catch((error: unknown) => retry(MEMBERSHIP, runMembership, error));
  };
  const schedule = (driveId: string) => {
    if (takeLocalDriveWrite(driveId)) {
      run(driveId);
      return;
    }
    if (pending.has(driveId)) return;
    const wait = (lastAt.get(driveId) ?? 0) + minIntervalMs - Date.now();
    if (wait <= 0) {
      run(driveId);
      return;
    }
    pending.set(
      driveId,
      setTimeout(() => run(driveId), wait),
    );
  };

  return (event) => {
    if (event.type === DOCUMENT_CHANGE_TYPE.Updated) {
      for (const document of event.documents) schedule(document.header.id);
      return;
    }
    runMembership();
  };
}
