import { sortDrives, useDriveOrder } from "../launcher/drive-order.js";
import {
  setSelectedDrive,
  useConnectionStates,
  useDrives,
  useSelectedDriveId,
  useSync,
  useUser,
  type ConnectionStateSnapshot,
} from "@powerhousedao/reactor-browser";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

/** Return code for the auth gate decision:
 * - `"login"`  : anonymous user, the selected drive's channel rejected with `requiresAuth`.
 * - `"unauthorized"` : signed in, but the selected drive's channel was rejected — they hold no permission on it.
 * - `null`   : no auth barrier on the selected drive, carry on. */
export type AuthGate = "login" | "unauthorized" | null;

/** A remote, reduced to the two fields the gate decision needs. */
export type AuthGateRemote = {
  readonly name: string;
  readonly driveId: string;
};

export type AuthGateSelection = {
  readonly selectedDriveId: string | undefined;
  readonly remotes: readonly AuthGateRemote[];
};

/**
 * Refusals in a row before a drive is gated. One can pass by itself, such as a
 * token that expired in a suspended tab, and the channel asks again with a
 * fresh token: the third refusal comes about three seconds after the first.
 */
export const REFUSALS_BEFORE_GATE = 3;

/** What each remote had refused by the time the current user signed in. */
export type SignInBaseline = {
  readonly atUtcMs: number;
  readonly refusals: ReadonlyMap<string, number>;
};

function isRefused(
  name: string,
  snapshot: ConnectionStateSnapshot | undefined,
  baseline: SignInBaseline | undefined,
): boolean {
  if (snapshot?.state !== "error" || !snapshot.requiresAuth) return false;
  if (snapshot.authRefusalCount === undefined) return true;
  // A success since then started the count over, so nothing is left to deduct.
  const before =
    baseline && snapshot.lastSuccessUtcMs <= baseline.atUtcMs
      ? (baseline.refusals.get(name) ?? 0)
      : 0;
  return snapshot.authRefusalCount - before >= REFUSALS_BEFORE_GATE;
}

/**
 * Decides the gate for the drive the user selected, and only that drive. A
 * refusal on any other drive must not hide the rest of Connect.
 *
 * Connection states are keyed by remote name, which is a random uuid, so the
 * caller supplies the remote -> drive mapping.
 */
export function computeAuthGate(
  isAuthenticated: boolean,
  connectionStates: ReadonlyMap<string, ConnectionStateSnapshot>,
  selection: AuthGateSelection,
  baseline?: SignInBaseline,
): AuthGate {
  const { selectedDriveId, remotes } = selection;
  if (!selectedDriveId) return null;

  const refused = remotes.some(
    (remote) =>
      remote.driveId === selectedDriveId &&
      isRefused(remote.name, connectionStates.get(remote.name), baseline),
  );
  if (!refused) return null;
  return isAuthenticated ? "unauthorized" : "login";
}

// Drives dismissed from the auth gate. Deliberately in memory and session
// scoped: the reactor keeps a refused drive's storage record, so a reload while
// signed in must bring the drive back rather than fight that recovery.
const hiddenDriveIds = new Set<string>();
let hiddenDriveIdsSnapshot: readonly string[] = [];
const hiddenDriveListeners = new Set<() => void>();

function publishHiddenDrives(): void {
  hiddenDriveIdsSnapshot = [...hiddenDriveIds];
  for (const listener of [...hiddenDriveListeners]) {
    listener();
  }
}

function subscribeHiddenDrives(listener: () => void): () => void {
  hiddenDriveListeners.add(listener);
  return () => {
    hiddenDriveListeners.delete(listener);
  };
}

function getHiddenDriveIds(): readonly string[] {
  return hiddenDriveIdsSnapshot;
}

/** Hides a drive from Connect's drive lists until the page reloads. */
export function hideDriveForSession(driveId: string): void {
  if (hiddenDriveIds.has(driveId)) return;
  hiddenDriveIds.add(driveId);
  publishHiddenDrives();
}

/** Restores every drive hidden this session. */
export function clearHiddenDrives(): void {
  if (hiddenDriveIds.size === 0) return;
  hiddenDriveIds.clear();
  publishHiddenDrives();
}

export function useHiddenDriveIds(): readonly string[] {
  return useSyncExternalStore(
    subscribeHiddenDrives,
    getHiddenDriveIds,
    getHiddenDriveIds,
  );
}

/** `useDrives()` in the person's order, minus the drives dismissed from the
 * auth gate this session. */
export function useVisibleDrives(): DocumentDriveDocument[] | undefined {
  const drives = useDrives();
  const hidden = useHiddenDriveIds();
  const order = useDriveOrder();
  return useMemo(() => {
    if (!drives) return drives;
    const shown =
      hidden.length === 0
        ? drives
        : drives.filter((drive) => !hidden.includes(drive.header.id));
    return sortDrives(shown, order);
  }, [drives, hidden, order]);
}

/**
 * Taken when someone signs in while the hook is mounted: the refusals so far
 * were not theirs. Signing out takes none, so a refused drive asks for a login
 * at once.
 */
function useSignInBaseline(
  address: string | undefined,
  connectionStates: ReadonlyMap<string, ConnectionStateSnapshot>,
): SignInBaseline | undefined {
  const [signIn, setSignIn] = useState<{
    address: string | undefined;
    baseline?: SignInBaseline;
  }>({ address });
  if (signIn.address === address) return signIn.baseline;

  const baseline = address
    ? {
        atUtcMs: Date.now(),
        refusals: new Map(
          [...connectionStates].map(([name, snapshot]) => [
            name,
            snapshot.authRefusalCount ?? 0,
          ]),
        ),
      }
    : undefined;
  setSignIn({ address, baseline });
  return baseline;
}

/** Live wrapper over {@link computeAuthGate}, plus the dismiss action. */
export function useDriveAuthGate(): { gate: AuthGate; dismiss: () => void } {
  const user = useUser();
  const connectionStates = useConnectionStates();
  const syncManager = useSync();
  const selectedDriveId = useSelectedDriveId();

  // Remote names are random uuids; `meta.collectionId.driveId` is the only link
  // from a connection state back to the drive it belongs to. Recomputed
  // alongside `connectionStates`, which also refreshes as remotes come and go.
  const remotes = useMemo<AuthGateRemote[]>(
    () =>
      (syncManager?.list() ?? []).map((remote) => ({
        name: remote.meta.name,
        driveId: remote.meta.collectionId.driveId,
      })),
    [syncManager, connectionStates],
  );

  // A change of identity changes who the drive would be fetched as, so give the
  // dismissed drives another chance instead of waiting for a reload.
  const address = user?.address;
  useEffect(() => {
    clearHiddenDrives();
  }, [address]);

  const dismiss = useCallback(() => {
    if (selectedDriveId) {
      hideDriveForSession(selectedDriveId);
    }
    setSelectedDrive(undefined);
  }, [selectedDriveId]);

  const baseline = useSignInBaseline(address, connectionStates);
  const gate = computeAuthGate(
    Boolean(user),
    connectionStates,
    { selectedDriveId, remotes },
    baseline,
  );
  return { gate, dismiss };
}
