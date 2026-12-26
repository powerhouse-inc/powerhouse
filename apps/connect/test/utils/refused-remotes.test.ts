// @vitest-environment happy-dom
import type { ISyncManager } from "@powerhousedao/reactor";
import type { IRenown, User } from "@renown/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryRefusedRemotes } from "../../src/utils/refused-remotes.js";

type State = { state: string; requiresAuth: boolean; pushBlocked?: boolean };

const REFUSED: State = { state: "error", requiresAuth: true };
const FAILED: State = { state: "error", requiresAuth: false };
const HEALTHY: State = { state: "connected", requiresAuth: false };
const HOLDING_EDITS: State = { ...HEALTHY, pushBlocked: true };

const person = (address: string) => ({ address }) as User;

describe("retryRefusedRemotes", () => {
  const triggerPull = vi.fn();
  let emitUser: (user: User | undefined) => void;
  let visibility: DocumentVisibilityState;
  let stop: () => void;

  const start = (states: Record<string, State>, user?: User) => {
    const syncManager = {
      list: () =>
        Object.entries(states).map(([name, state]) => ({
          meta: { name },
          channel: { getConnectionState: () => state },
        })),
      triggerPull,
    } as unknown as ISyncManager;
    const renown = {
      user,
      on: (_event: "user", listener: typeof emitUser) => {
        emitUser = listener;
        return () => {
          emitUser = () => {};
        };
      },
    } as unknown as Pick<IRenown, "on" | "user">;
    stop = retryRefusedRemotes(renown, () => syncManager);
  };

  const show = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event("visibilitychange"));
  };

  beforeEach(() => {
    triggerPull.mockClear();
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(
      () => visibility,
    );
  });

  afterEach(() => {
    stop();
    vi.restoreAllMocks();
  });

  it("pulls only the refused remotes when someone signs in", () => {
    start({ refused: REFUSED, failed: FAILED, healthy: HEALTHY });
    emitUser(person("0xabc"));
    expect(triggerPull.mock.calls).toEqual([["refused"]]);
  });

  it("pulls again when another account signs in", () => {
    start({ refused: REFUSED }, person("0xabc"));
    emitUser(person("0xdef"));
    expect(triggerPull).toHaveBeenCalledTimes(1);
  });

  it("does nothing when only the profile of the same account changes", () => {
    start({ refused: REFUSED }, person("0xabc"));
    emitUser(person("0xabc"));
    expect(triggerPull).not.toHaveBeenCalled();
  });

  it("does nothing on sign-out, and pulls when the same account returns", () => {
    start({ refused: REFUSED }, person("0xabc"));
    emitUser(undefined);
    expect(triggerPull).not.toHaveBeenCalled();
    emitUser(person("0xabc"));
    expect(triggerPull).toHaveBeenCalledTimes(1);
  });

  it("pulls when the tab comes back, not when it goes", () => {
    start({ refused: REFUSED });
    show("hidden");
    expect(triggerPull).not.toHaveBeenCalled();
    show("visible");
    expect(triggerPull.mock.calls).toEqual([["refused"]]);
  });

  it("also retries a remote that still reads but could not send edits", () => {
    start({ holding: HOLDING_EDITS, healthy: HEALTHY });
    emitUser(person("0xabc"));
    show("visible");
    expect(triggerPull.mock.calls).toEqual([["holding"], ["holding"]]);
  });

  it("stops listening when told to", () => {
    start({ refused: REFUSED });
    stop();
    emitUser(person("0xabc"));
    show("visible");
    expect(triggerPull).not.toHaveBeenCalled();
  });
});
