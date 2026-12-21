// @vitest-environment happy-dom

import type { IReactorClient } from "@powerhousedao/reactor";
import {
  addBackendAuthEventHandler,
  addDrivesEventHandler,
  addFullReactorClientEventHandler,
  addLocalSignInEventHandler,
  addRenownEventHandler,
  getPHStore,
  RENOWN_INITIAL_ANONYMOUS,
  RENOWN_INITIAL_UNKNOWN,
  RenownInitialUserProvider,
  setBackendAuth,
  setFullReactorClient,
  setLocalSignIn,
  setRenown,
  type RenownInitialAuth,
} from "@powerhousedao/reactor-browser";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  addLocalSignInEventHandler();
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

  it("asks to open the server at its public URL, not to sign in, when the bearer named another name", () => {
    setBackendAuth({
      requiresAuth: true,
      status: 401,
      reason: "audience-mismatch",
      at: "t",
    });
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("public-url");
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

  it("says to open the server at its public URL, naming it, and offers no sign-in, for a wrong name", () => {
    setBackendAuth({
      requiresAuth: true,
      status: 401,
      backend: "switchboard",
      reason: "audience-mismatch",
      publicUrl: "https://sb.example.com",
      at: "t",
    });
    render(<BackendAuthGate mode="public-url" />);
    const dialog = screen.getByRole("dialog").textContent;
    expect(dialog).toContain("Open this server at its public URL");
    expect(dialog).toContain("https://sb.example.com");
    expect(dialog).toContain("PUBLIC_URL");
    expect(dialog).toContain("(switchboard)");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("names PUBLIC_URL as the address only for a backend that has one: else the address it expects, or tells the operator", () => {
    setBackendAuth({
      requiresAuth: true,
      status: 401,
      backend: "switchboard",
      reason: "audience-mismatch",
      expected: "sb.lan:4001",
      at: "t",
    });
    const { unmount } = render(<BackendAuthGate mode="public-url" />);
    let dialog = screen.getByRole("dialog").textContent;
    expect(dialog).toContain("Open this server at the address it expects");
    expect(dialog).toContain("sb.lan:4001");
    expect(dialog).not.toContain("PUBLIC_URL");
    unmount();

    setBackendAuth({
      requiresAuth: true,
      status: 401,
      backend: "switchboard",
      reason: "audience-mismatch",
      at: "t2",
    });
    render(<BackendAuthGate mode="public-url" />);
    dialog = screen.getByRole("dialog").textContent;
    expect(dialog).toContain("Open this server at its own address");
    // No name to open: what the operator does about a proxy in front.
    expect(dialog).toContain("forward the address the page asked for");
    expect(dialog).toContain("Host");
    expect(dialog).toContain("set the server's PUBLIC_URL");
    expect(screen.queryByRole("button")).toBeNull();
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

describe("the gate for a sign-in by link", () => {
  afterEach(() => setLocalSignIn(undefined));

  function Probe() {
    return <output>{String(useBackendAuthGate())}</output>;
  }

  it("says how to get a fresh link once this computer's sign-in ended", () => {
    setLocalSignIn({ status: "ended", reason: "withdrawn-here" });
    setBackendAuth({ requiresAuth: true, status: 401, at: "t" });
    render(<BackendAuthGate mode="login" />);
    expect(screen.getByRole("dialog").textContent).toContain(
      "Your sign-in to this computer's identity has ended. Run `ph dev` (or `ph vetra`) in the project again: it prints a fresh link.",
    );
  });

  it("asks the password the key is locked with, even before a refusal", async () => {
    const submit = vi.fn(() => Promise.resolve());
    setLocalSignIn({ status: "password", submit, dismiss: vi.fn() });
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("local-sign-in");

    render(<BackendAuthGate mode="local-sign-in" />);
    const input = screen.getByLabelText("Password");
    fireEvent.change(input, { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(submit).toHaveBeenCalledWith("secret"));
  });

  it("says a link was used, and lets the person go on without it", () => {
    const dismiss = vi.fn();
    setLocalSignIn({ status: "failed", reason: "used-code", dismiss });
    render(<BackendAuthGate mode="local-sign-in" />);
    expect(screen.getByRole("dialog").textContent).toContain(
      "This sign-in link was used already.",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Continue without signing in" }),
    );
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("points a Renown login on this computer to Renown", () => {
    setLocalSignIn({
      status: "failed",
      reason: "renown-login",
      label: "alice.eth",
      dismiss: vi.fn(),
    });
    render(<BackendAuthGate mode="local-sign-in" />);
    expect(screen.getByRole("dialog").textContent).toContain(
      "logged in with Renown as alice.eth",
    );
    expect(
      screen.getByRole("button", { name: "Sign in with Renown" }),
    ).toBeTruthy();
  });

  it("points a page opened without its link to the link, and lets the person go on", () => {
    const dismiss = vi.fn();
    setLocalSignIn({ status: "needs-link", dismiss });
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("local-sign-in");

    render(<BackendAuthGate mode="local-sign-in" />);
    const text = screen.getByRole("dialog").textContent;
    expect(text).toContain("Open this page by its sign-in link");
    expect(text).toContain(
      "Run `ph dev` (or `ph vetra`) in the project again: it prints a fresh link.",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Continue without signing in" }),
    );
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it("leaves an ended sign-in to the backend's answer", () => {
    setLocalSignIn({ status: "ended", reason: "expired" });
    render(<Probe />);
    expect(screen.getByRole("status").textContent).toBe("null");
  });
});
