import type { ISyncManager } from "@powerhousedao/reactor";
import type { IRenown } from "@renown/sdk";

/**
 * Retries every remote that refused the caller, or that could not take their
 * edits, as soon as the answer may have changed: someone signed in, or the tab
 * is looked at again. The remotes retry on their own too, but up to five
 * minutes apart.
 *
 * Subscribe after the reactor is built: its worker must hear of the new
 * identity before the pull that uses it.
 *
 * @returns A function that stops it
 */
export function retryRefusedRemotes(
  renown: Pick<IRenown, "on" | "user">,
  getSyncManager: () => ISyncManager | undefined,
): () => void {
  const retry = () => {
    const syncManager = getSyncManager();
    for (const remote of syncManager?.list() ?? []) {
      const { state, requiresAuth, pushBlocked } =
        remote.channel.getConnectionState();
      if (pushBlocked || (state === "error" && requiresAuth)) {
        syncManager?.triggerPull(remote.meta.name);
      }
    }
  };

  let address = renown.user?.address;
  const unsubscribe = renown.on("user", (user) => {
    const changed = user?.address !== address;
    address = user?.address;
    if (changed && user) retry();
  });

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") retry();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
