// @vitest-environment happy-dom

import type { IReactorClient } from "@powerhousedao/reactor";
import {
  addBackendAuthEventHandler,
  addDrivesEventHandler,
  addFullReactorClientEventHandler,
  addRenownEventHandler,
  getPHStore,
  RENOWN_INITIAL_ANONYMOUS,
  RENOWN_INITIAL_UNKNOWN,
  RenownInitialUserProvider,
  setBackendAuth,
  setFullReactorClient,
  setRenown,
  type RenownInitialAuth,
} from "@powerhousedao/reactor-browser";
import { render, screen } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  getAppDrives,
  primeRuntimeConfig,
  refreshAppDrives,
  relistAppDrives,
  useBackendAuthGate,
} from "../src/runtime/index.js";
import { BackendAuthGate } from "../src/views/backend-auth-gate.js";

const DRIVE_TYPE = "powerhouse/document-drive";

beforeAll(() => {
  window.ph = {};
  addDrivesEventHandler();
  addBackendAuthEventHandler();
  addFullReactorClientEventHandler();
  addRenownEventHandler();
});

afterEach(() => {
  setBackendAuth(undefined);
  setRenown(undefined);
  primeRuntimeConfig({ connect: {} } as never);
  window.ph = {};
});

/** A client whose drive listing has the given outcome; other types list nothing. */
function clientThat(outcome: () => Promise<unknown>): IReactorClient {
  return {
    find: vi.fn((search: { type?: string }) =>
      search.type === DRIVE_TYPE
        ? outcome()
        : Promise.resolve({ results: [], options: { cursor: "", limit: 0 } }),
    ),
  } as unknown as IReactorClient;
}

const refused401 = () =>
  Promise.reject(
    Object.assign(new Error("find could not be answered by every backend"), {
      failures: [
        { backend: "switchboard-remote", error: { response: { status: 401 } } },
      ],
    }),
  );

describe("getAppDrives with a refusing backend", () => {
  it("a remote-only client refused with 401 records the refusal and lists no drives", async () => {
    const client = clientThat(refused401);
    await expect(getAppDrives(client, client)).resolves.toEqual([]);
    expect(getPHStore()?.backendAuth).toMatchObject({
      requiresAuth: true,
      status: 401,
      backend: "switchboard",
    });
  });

  it("a remote-only client that fails for another reason still fails the boot", async () => {
    const client = clientThat(() => Promise.reject(new Error("ECONNREFUSED")));
    await expect(getAppDrives(client, client)).rejects.toThrow(/ECONNREFUSED/);
    expect(getPHStore()?.backendAuth).toBeUndefined();
  });

  it("a successful listing clears an earlier refusal", async () => {
    setBackendAuth({ requiresAuth: true, status: 401, at: "t" });
    const drive = { header: { id: "d", documentType: DRIVE_TYPE } };
    const client = clientThat(() =>
      Promise.resolve({ results: [drive], options: { cursor: "", limit: 0 } }),
    );
    await expect(getAppDrives(client, client)).resolves.toEqual([drive]);
    expect(getPHStore()?.backendAuth).toBeUndefined();
  });

  it("the boot refresh of a remote-only client refused with 401 sets no drives and records it, instead of throwing", async () => {
    const client = clientThat(refused401);
    await expect(refreshAppDrives(client, client)).resolves.toBeUndefined();
    expect(getPHStore()?.drives).toEqual([]);
    expect(getPHStore()?.backendAuth?.status).toBe(401);
  });

  it("a router whose remote refuses falls back to the local drives and records it", async () => {
    const local = clientThat(() =>
      Promise.resolve({ results: [], options: { cursor: "", limit: 0 } }),
    );
    const routed = clientThat(refused401);
    await expect(getAppDrives(routed, local)).resolves.toEqual([]);
    expect(getPHStore()?.backendAuth?.status).toBe(401);
  });
});

describe("useBackendAuthGate", () => {
  function Probe() {
    return <output>{String(useBackendAuthGate())}</output>;
  }

  it("keeps a refusal recorded before the root mounted, under StrictMode's double mount", () => {
    setBackendAuth({ requiresAuth: true, status: 401, at: "t" });
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    expect(screen.getByRole("status").textContent).toBe("login");
    expect(getPHStore()?.backendAuth?.status).toBe(401);
  });

  it("answers null without a refusal", () => {
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("null");
  });

  describe("on a site that requires sign-in (connect.app.requireSignIn)", () => {
    const SIGNED_IN: RenownInitialAuth = {
      state: "authenticated",
      user: {
        address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        chainId: 1,
        networkId: "eip155",
        did: "did:pkh:eip155:1:0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      } as never,
    };
    const requireSignIn = (on: boolean) =>
      primeRuntimeConfig({ connect: { app: { requireSignIn: on } } } as never);
    const gateAs = (initialAuth: RenownInitialAuth, extra?: ReactNode) => {
      render(
        <RenownInitialUserProvider initialAuth={initialAuth}>
          <Probe />
          {extra}
        </RenownInitialUserProvider>,
      );
      return screen.getByRole("status").textContent;
    };

    it("asks a visitor who is not signed in to sign in", () => {
      requireSignIn(true);
      expect(gateAs(RENOWN_INITIAL_ANONYMOUS)).toBe("required");
    });

    it("waits while Renown restores a session, so a reload does not flash the gate", () => {
      requireSignIn(true);
      setRenown(null);
      expect(gateAs(RENOWN_INITIAL_UNKNOWN)).toBe("null");
    });

    it("lets a signed-in user through", () => {
      requireSignIn(true);
      expect(gateAs(SIGNED_IN)).toBe("null");
    });

    it("keeps a backend refusal's own gate", () => {
      requireSignIn(true);
      setBackendAuth({ requiresAuth: true, status: 401, at: "t" });
      expect(gateAs(RENOWN_INITIAL_ANONYMOUS)).toBe("login");
    });

    it("changes nothing with the setting off", () => {
      requireSignIn(false);
      expect(gateAs(RENOWN_INITIAL_ANONYMOUS)).toBe("null");
    });
  });
});

describe("relistAppDrives", () => {
  afterEach(() => setFullReactorClient(undefined));

  it("does nothing before boot set a client", async () => {
    await expect(relistAppDrives()).resolves.toBeUndefined();
    expect(getPHStore()?.drives).toBeUndefined();
  });

  it("lists through the store's client and records what it answers", async () => {
    const client = clientThat(refused401);
    setFullReactorClient(client);
    await relistAppDrives();
    expect(getPHStore()?.drives).toEqual([]);
    expect(getPHStore()?.backendAuth?.status).toBe(401);
  });
});

describe("BackendAuthGate", () => {
  it("offers a Renown sign-in for an anonymous caller", () => {
    setBackendAuth({
      requiresAuth: true,
      status: 401,
      backend: "switchboard",
      at: "t",
    });
    render(<BackendAuthGate mode="login" />);
    const dialog = screen.getByRole("dialog").textContent;
    expect(dialog).toContain("Sign in to continue");
    expect(dialog).toContain("(switchboard)");
    expect(
      screen.getByRole("button", { name: /sign in with renown/i }),
    ).toBeTruthy();
  });

  it("tells a visitor the app is for signed-in users and offers a Renown sign-in", () => {
    render(<BackendAuthGate mode="required" />);
    const dialog = screen.getByRole("dialog").textContent;
    expect(dialog).toContain("Sign in to continue");
    expect(dialog).toContain("This app is for signed-in users.");
    expect(dialog).not.toContain("This server");
    expect(
      screen.getByRole("button", { name: /sign in with renown/i }),
    ).toBeTruthy();
  });

  it("tells a signed-in caller the account is not allowed and offers to switch", () => {
    render(<BackendAuthGate mode="unauthorized" />);
    expect(screen.getByRole("dialog").textContent).toContain(
      "not allowed here",
    );
    expect(
      screen.getByRole("button", { name: /switch account/i }),
    ).toBeTruthy();
  });
});
