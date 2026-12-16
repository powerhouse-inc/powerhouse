// @vitest-environment happy-dom

import {
  AccessTokenError,
  createPHStore,
  PHStoreProvider,
  type AccessTokenGrant,
  type AccessTokenIssued,
  type AccessTokenService,
  type PHStore,
} from "@powerhousedao/reactor-browser";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccessTokens } from "./access-tokens.js";

/* Connect's Access Tokens tab against a stand-in of the service: what it
   asks the service, and what the person sees at each step. */

const HOST = {
  base: "http://localhost:4001",
  issuer: "http://localhost:4001",
  graphqlUrl: "http://localhost:4001/graphql",
};

const SESSION = {
  id: "3f9c1a2b7d4e4f60a1b2c3d4e5f60718",
  label: "billing script",
  grant: "device",
  clientId: "connect",
  createdAt: "2026-11-27T18:00:00.000Z",
  expiresAt: "2026-12-27T18:00:00.000Z",
  lastUsedAt: null,
};

const GRANT: AccessTokenGrant = {
  host: HOST,
  deviceCode: "device-code",
  userCode: "WXYZ-BCDF",
  verificationUrl: `${HOST.issuer}/oauth/device?user_code=WXYZ-BCDF`,
  interval: 5,
  expiresAt: Date.now() + 600_000,
  nonce: "nonce",
  consent: {
    host: HOST.issuer,
    hostDid: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
    sessionDid: "did:key:zDnaeWz9yPcoAx2VsUu1QX3gCm4y6Ux3P9fQ8HHdeiL1oPtpV",
    label: "ci",
    may: "sign document changes as you; no administration",
    days: 7,
    endsAt: "2026-12-04T18:00:00.000Z",
    clientId: "connect",
    requestedFrom: "127.0.0.1",
    requestedAt: "2026-11-27T18:00:00.000Z",
    warning: "Approve only a code you started yourself in the last 10 minutes.",
    userCode: "WXYZ-BCDF",
  },
};

function service(over: Partial<AccessTokenService> = {}) {
  let sessions = [SESSION];
  const fake = {
    hosts: [HOST],
    approval: vi.fn(() => "machine" as const),
    signer: vi.fn(() => "Anonymous 0x1a2b…9f3c, this computer's pseudonym"),
    list: vi.fn(() => Promise.resolve(sessions)),
    withdraw: vi.fn((_host: unknown, id: string) => {
      sessions = sessions.filter((session) => session.id !== id);
      return Promise.resolve();
    }),
    start: vi.fn(() => Promise.resolve(GRANT)),
    approve: vi.fn(() => Promise.resolve()),
    collect: vi.fn(() =>
      Promise.resolve({
        token: "phs_0123456789abcdef0123456789abcdef_secret",
        label: "ci",
        address: "0x1a2b",
        sessionId: "s",
        expiresAt: "2026-12-04T18:00:00.000Z",
      }),
    ),
    cancel: vi.fn(() => Promise.resolve()),
    ...over,
  };
  return fake;
}

let store: PHStore;

function mount(fake: AccessTokenService) {
  store = createPHStore({ accessTokens: fake });
  render(
    <PHStoreProvider store={store}>
      <AccessTokens />
    </PHStoreProvider>,
  );
}

afterEach(() => cleanup());

describe("Connect's Access Tokens tab", () => {
  it("lists the person's tokens at the switchboard", async () => {
    const fake = service();
    mount(fake);
    expect(await screen.findByText("billing script")).toBeTruthy();
    expect(fake.list).toHaveBeenCalledWith(HOST);
    expect(screen.getByText("(1)")).toBeTruthy();
  });

  it("makes a token: the form, the switchboard's consent, approval in place, the token once", async () => {
    const fake = service();
    mount(fake);
    await screen.findByText("billing script");
    fireEvent.click(screen.getByRole("button", { name: /New token/ }));
    // The label leaves room for the switchboard's name, " · localhost:4001":
    // the whole is at most 64 characters.
    expect((screen.getByLabelText("Label") as HTMLInputElement).maxLength).toBe(
      47,
    );
    fireEvent.change(screen.getByLabelText("Label"), {
      target: { value: "ci" },
    });
    fireEvent.change(screen.getByLabelText("Days"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    const consent = await screen.findByRole("region", {
      name: "Approve this token?",
    });
    expect(fake.start).toHaveBeenCalledWith(HOST, { label: "ci", days: 7 });
    expect(consent.textContent).toContain("this computer's pseudonym");
    expect(consent.textContent).toContain(GRANT.consent.warning);
    fireEvent.click(within(consent).getByRole("button", { name: "Approve" }));
    expect((await screen.findByTestId("access-token-value")).textContent).toBe(
      "phs_0123456789abcdef0123456789abcdef_secret",
    );
    expect(fake.approve).toHaveBeenCalledWith(GRANT, {});
    // Collected after the approval in place, until it comes or the code ends.
    expect(fake.collect).toHaveBeenCalledWith(
      GRANT,
      expect.objectContaining({ wait: true }),
    );
    expect(screen.getByText(/curl -X POST/).textContent).toContain(
      HOST.graphqlUrl,
    );
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByTestId("access-token-value")).toBeNull();
    // Nothing left to drop: the grant was used.
    expect(fake.cancel).not.toHaveBeenCalled();
  });

  it("asks the key's password when the server says it is locked, and drops a grant left unapproved", async () => {
    const fake = service({
      approve: vi.fn((_grant: AccessTokenGrant, o?: { password?: string }) =>
        o?.password === "pw"
          ? Promise.resolve()
          : Promise.reject(
              new AccessTokenError(
                "This computer's identity is locked: enter its password to approve.",
                "password-required",
              ),
            ),
      ),
    });
    mount(fake);
    await screen.findByText("billing script");
    fireEvent.click(screen.getByRole("button", { name: /New token/ }));
    fireEvent.change(screen.getByLabelText("Label"), {
      target: { value: "ci" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(
      await screen.findByText(/identity is locked: enter its password/),
    ).toBeTruthy();
    fireEvent.change(
      screen.getByLabelText("Password of this computer's identity"),
      { target: { value: "pw" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByTestId("access-token-value")).toBeTruthy();
    expect(fake.approve).toHaveBeenLastCalledWith(GRANT, { password: "pw" });

    // Another, left at its consent: Cancel drops it.
    // The list is read again once a token is issued.
    await vi.waitFor(() => expect(fake.list).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: /New token/ }));
    fireEvent.change(await screen.findByLabelText("Label"), {
      target: { value: "other" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("region", { name: "Approve this token?" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(fake.cancel).toHaveBeenCalledWith(GRANT);
  });

  it("sends a Renown login to the switchboard's page and waits there for its approval", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    let approved: () => void = () => {};
    const fake = service({
      approval: vi.fn(() => "renown" as const),
      collect: vi.fn(
        () =>
          new Promise<AccessTokenIssued>((resolve) => {
            approved = () =>
              resolve({
                token: "phs_from_renown",
                label: "ci",
                address: "0x1a2b",
                sessionId: "s",
                expiresAt: "2026-12-04T18:00:00.000Z",
              });
          }),
      ),
    });
    mount(fake);
    await screen.findByText("billing script");
    fireEvent.click(screen.getByRole("button", { name: /New token/ }));
    fireEvent.change(screen.getByLabelText("Label"), {
      target: { value: "ci" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Approve with Renown" }),
    );
    expect(opened).toHaveBeenCalledWith(
      GRANT.verificationUrl,
      "_blank",
      "noopener,noreferrer",
    );
    expect(fake.approve).not.toHaveBeenCalled();
    expect(screen.getByText(/Approve on the switchboard's page/)).toBeTruthy();
    expect(fake.collect).toHaveBeenCalledWith(
      GRANT,
      expect.objectContaining({ wait: true }),
    );
    act(() => approved());
    expect((await screen.findByTestId("access-token-value")).textContent).toBe(
      "phs_from_renown",
    );
    opened.mockRestore();
  });

  it("loses no token: a failed collect after the approval offers Collect, and an approval answered already collects", async () => {
    let failing = true;
    const token = {
      token: "phs_0123456789abcdef0123456789abcdef_secret",
      label: "ci",
      address: "0x1a2b",
      sessionId: "s",
      expiresAt: "2026-12-04T18:00:00.000Z",
    };
    const fake = service({
      collect: vi.fn(() =>
        failing
          ? Promise.reject(
              new AccessTokenError(
                "http://localhost:4001 cannot be reached: Failed to fetch",
                "unreachable",
              ),
            )
          : Promise.resolve(token),
      ),
    });
    mount(fake);
    await screen.findByText("billing script");
    fireEvent.click(screen.getByRole("button", { name: /New token/ }));
    fireEvent.change(screen.getByLabelText("Label"), {
      target: { value: "ci" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    const collecting = await screen.findByRole("region", {
      name: "Collecting the token",
    });
    expect(
      await within(collecting).findByText(/cannot be reached/),
    ).toBeTruthy();
    // Not approved again: collected again, with the same grant.
    failing = false;
    fireEvent.click(
      within(collecting).getByRole("button", { name: "Collect" }),
    );
    expect((await screen.findByTestId("access-token-value")).textContent).toBe(
      token.token,
    );
    expect(fake.approve).toHaveBeenCalledTimes(1);
    expect(fake.collect).toHaveBeenCalledTimes(2);
    expect(fake.collect).toHaveBeenLastCalledWith(
      GRANT,
      expect.objectContaining({ wait: true }),
    );
    cleanup();

    // An approval whose answer got lost: Approve again collects instead.
    const answered = service({
      approve: vi.fn(() =>
        Promise.reject(
          new AccessTokenError(
            "The token was approved already: collect it.",
            "already-approved",
          ),
        ),
      ),
    });
    mount(answered);
    await screen.findByText("billing script");
    fireEvent.click(screen.getByRole("button", { name: /New token/ }));
    fireEvent.change(screen.getByLabelText("Label"), {
      target: { value: "ci" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByTestId("access-token-value")).toBeTruthy();
    expect(answered.collect).toHaveBeenCalledWith(
      GRANT,
      expect.objectContaining({ wait: true }),
    );
  });

  it("withdraws a token after asking, and lists again", async () => {
    const fake = service();
    mount(fake);
    await screen.findByText("billing script");
    fireEvent.click(
      screen.getByRole("button", { name: "Withdraw billing script" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw" }));
    await vi.waitFor(() =>
      expect(
        screen.getByText(/No access tokens on this switchboard yet/),
      ).toBeTruthy(),
    );
    expect(fake.withdraw).toHaveBeenCalledWith(HOST, SESSION.id);
  });

  it("says why the list failed, and that one must sign in first", async () => {
    mount(
      service({
        list: vi.fn(() =>
          Promise.reject(
            new AccessTokenError(
              "Sign in to see and make access tokens.",
              "signed-out",
            ),
          ),
        ),
      }),
    );
    expect(
      await screen.findByText(/Sign in to see the tokens you made/),
    ).toBeTruthy();
    cleanup();
    mount(
      service({
        list: vi.fn(() =>
          Promise.reject(new AccessTokenError("it cannot be reached")),
        ),
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "it cannot be reached",
    );
  });
});
