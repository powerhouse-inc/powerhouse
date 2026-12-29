import type * as RenownNode from "@renown/sdk/node";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * `ph login` asks Renown's console to sign the label `ph`, so the login's
 * credential reads "ph for <person>" and not Renown's unlabelled `renown-app`.
 * Renown and the browser are stubbed: the test reads what the login asked.
 */

const state = vi.hoisted(() => ({
  browserLogin: vi.fn(),
}));

vi.mock("@renown/sdk/node", async (importOriginal) => ({
  ...(await importOriginal<typeof RenownNode>()),
  browserLogin: state.browserLogin,
}));
vi.mock("../src/services/auth.js", () => ({
  getRenown: vi.fn().mockResolvedValue({ did: "did:key:zCli" }),
}));
vi.mock("../src/services/identity.js", () => ({
  projectLoginNotice: () => undefined,
  otherLoginsLine: () => undefined,
}));

afterEach(() => {
  vi.restoreAllMocks();
  state.browserLogin.mockReset();
});

describe("ph login", () => {
  it("asks the console to sign the label ph", async () => {
    state.browserLogin.mockResolvedValue({
      user: { address: "0xabc", did: "did:pkh:eip155:1:0xabc" },
      cliDid: "did:key:zCli",
    });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation(() => undefined as never);
    const { login, PH_LOGIN_LABEL } = await import("../src/commands/login.js");

    await login.handler({
      renownUrl: "https://renown.test",
    } as Parameters<typeof login.handler>[0]);

    expect(PH_LOGIN_LABEL).toBe("ph");
    expect(state.browserLogin).toHaveBeenCalledWith(
      { did: "did:key:zCli" },
      expect.objectContaining({
        renownUrl: "https://renown.test",
        label: "ph",
      }),
    );
    expect(exit).toHaveBeenCalledWith(0);
  });
});
