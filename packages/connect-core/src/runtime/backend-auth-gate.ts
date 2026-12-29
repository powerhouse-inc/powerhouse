import {
  setBackendAuth,
  useBackendAuth,
  useLocalSignIn,
  useRenownAuthAsync,
  useUser,
} from "@powerhousedao/reactor-browser";
import { logger } from "document-model";
import { useEffect, useRef } from "react";
import { getConnectRegistry } from "../registry.js";
import { relistDrives } from "./drive-relist.js";

/**
 * What the gate shows: nothing, a sign-in, a "not allowed" notice, what
 * sign-in by link needs of the person (a password, a refused link), or that
 * the page reached its backend under a name the backend does not answer
 * bearers for (`public-url`: open it at its public URL), or a sign-in the
 * site requires before anything (`required`: `connect.app.requireSignIn`).
 */
export type BackendAuthGateMode =
  | "login"
  | "unauthorized"
  | "local-sign-in"
  | "public-url"
  | "required"
  | null;

type RequireSignInConfig = { connect?: { app?: { requireSignIn?: boolean } } };

/**
 * The site's `connect.app.requireSignIn`; no config loaded (a test, an
 * embedding) is off. Read from the registry, where runtime-config.ts keeps the
 * loaded config: importing that module here would close an import cycle
 * through the plugin UI and the core views.
 */
function siteRequiresSignIn(): boolean {
  try {
    const config = getConnectRegistry().runtimeConfig?.getCached() as
      | RequireSignInConfig
      | undefined;
    return config?.connect?.app?.requireSignIn === true;
  } catch {
    return false;
  }
}

/**
 * The gate decision for the app's backend: "login" when the backend refused
 * an anonymous caller, "unauthorized" when it refused a signed-in one.
 *
 * A change of identity after the refusal (a sign-in landing, a sign-out)
 * clears it and lists the drives again as the new caller; a refusal that
 * stands is recorded afresh by that listing. The caller a refusal was seen
 * for is kept in a ref rather than an effect cleanup: StrictMode runs
 * cleanups on its simulated unmount at mount, which cleared a refusal
 * recorded during boot before the root ever rendered the gate.
 */
export function useBackendAuthGate(): BackendAuthGateMode {
  const refusal = useBackendAuth();
  const localSignIn = useLocalSignIn();
  const user = useUser();
  // "unauthenticated" only once Renown has settled: while it restores a
  // session ("resolving") the gate would flash on every reload.
  const { state: authState } = useRenownAuthAsync();
  const address = user?.address;
  const refusedAt = refusal?.at;
  const refusedAs = useRef<{ at: string; address: string | undefined }>(
    undefined,
  );
  useEffect(() => {
    if (!refusedAt) {
      refusedAs.current = undefined;
      return;
    }
    const seen = refusedAs.current;
    if (seen?.at !== refusedAt) {
      refusedAs.current = { at: refusedAt, address };
      return;
    }
    if (seen.address === address) return;
    refusedAs.current = undefined;
    setBackendAuth(undefined);
    relistDrives().catch((error: unknown) => {
      logger.warn(
        "Could not list the drives again after the identity changed: @error",
        error,
      );
    });
  }, [address, refusedAt]);
  // The person opened a sign-in link: its password, or why it was refused.
  if (localSignIn && localSignIn.status !== "ended") return "local-sign-in";
  if (!refusal) {
    return siteRequiresSignIn() && authState === "unauthenticated"
      ? "required"
      : null;
  }
  // The bearer named the host this page reached, which is not one of the
  // backend's names (F3g): signing in again mints the same bearer.
  if (refusal.reason === "audience-mismatch") return "public-url";
  // A 403 for a signed-in user is final until they switch account; a 401 for
  // a signed-in user means the token did not reach the backend yet (a stale
  // boot), which signing in again also fixes.
  return address ? "unauthorized" : "login";
}
