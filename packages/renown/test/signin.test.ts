import { privateKeyToAccount } from "viem/accounts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Renown, RenownMemoryStorage } from "../src/common.js";
import {
  buildAndSignCredential,
  type SignCredentialTypedData,
} from "../src/credential.js";
import { MemoryKeyStorage, RenownCryptoBuilder } from "../src/crypto/index.js";
import { MemoryEventEmitter } from "../src/event/memory.js";
import { SwitchboardClient } from "../src/switchboard.js";
import { bearerAudiences } from "../src/bearer-audience.js";

/** A bearer's claims, read without verifying it. */
function claimsOf(jwt: string): { aud?: unknown; exp?: number; iat?: number } {
  return JSON.parse(
    Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8"),
  ) as { aud?: unknown; exp?: number; iat?: number };
}

const ACCOUNT = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
);
const sign: SignCredentialTypedData = (args) =>
  ACCOUNT.signTypedData(args as Parameters<typeof ACCOUNT.signTypedData>[0]);

const SB = "http://sb.test/graphql";

interface ReactorCall {
  query: string;
  variables: Record<string, unknown>;
  authorization?: string;
}

// Route reactor writes and the user existence-check; record request bodies.
function mockReactor() {
  const calls: ReactorCall[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
    const body = JSON.parse(
      (init?.body as string | undefined) ?? "{}",
    ) as ReactorCall;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ ...body, authorization: headers.Authorization });
    let data: unknown = {};
    if (body.query.includes("renown_upsertProfile")) {
      data = { renown_upsertProfile: "user-doc" };
    } else if (body.query.includes("renownUsers")) {
      data = { renownUsers: [] };
    } else if (body.query.includes("renown_issueCredential")) {
      data = { renown_issueCredential: "cred-doc" };
    } else if (body.query.includes("createEmptyDocument")) {
      data = { createEmptyDocument: { id: "doc-new" } };
    } else if (body.query.includes("mutateDocument")) {
      data = { mutateDocument: { id: body.variables.documentIdOrSlug } };
    }
    return Promise.resolve(
      new Response(JSON.stringify({ data }), { status: 200 }),
    );
  });
  return calls;
}

async function makeRenown(withSwitchboard = true, chainId?: number) {
  const crypto = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
  return new Renown(
    new RenownMemoryStorage(),
    new MemoryEventEmitter(),
    crypto,
    "test-app",
    "https://renown.test",
    undefined,
    withSwitchboard ? new SwitchboardClient(SB) : undefined,
    chainId,
  );
}

describe("Renown.signIn", () => {
  afterEach(() => vi.restoreAllMocks());

  it("signs a credential, issues it, and authenticates without a redirect", async () => {
    const calls = mockReactor();
    const renown = await makeRenown();

    const user = await renown.signIn({
      address: ACCOUNT.address,
      chainId: 1,
      signTypedData: sign,
      username: "alice",
    });

    expect(user.address).toBe(ACCOUNT.address);
    expect(user.did).toBe(`did:pkh:eip155:1:${ACCOUNT.address.toLowerCase()}`);
    expect(user.credential).toBeDefined();
    expect(renown.status).toBe("authorized");
    expect(renown.user?.address).toBe(ACCOUNT.address);

    // Credential issued via the self-authenticating mutation; the profile is
    // then written through renown_upsertProfile with the login token.
    expect(calls.some((c) => c.query.includes("renown_issueCredential"))).toBe(
      true,
    );
    // The profile write runs in the background after sign-in resolves.
    const profileWrite = await vi.waitFor(() => {
      const call = calls.find((c) => c.query.includes("renown_upsertProfile"));
      if (!call) throw new Error("profile write not sent yet");
      return call;
    });
    expect(profileWrite.variables).toEqual({
      address: ACCOUNT.address,
      username: "alice",
    });
    expect(profileWrite.authorization).toMatch(/^Bearer /);
    // It names Renown's switchboard, as a bearer to any host does (F3g).
    expect(claimsOf(profileWrite.authorization!.slice(7)).aud).toBe("sb.test");
    // Nothing is written through the generic document mutations.
    expect(
      calls.some(
        (c) =>
          c.query.includes("createEmptyDocument") ||
          c.query.includes("mutateDocument"),
      ),
    ).toBe(false);
  });

  it("resolves without waiting for the profile write", async () => {
    mockReactor();
    const fetchMock = vi.mocked(globalThis.fetch);
    const route = fetchMock.getMockImplementation()!;
    // The profile write never settles; sign-in must not hang on it.
    fetchMock.mockImplementation((input, init) =>
      ((init?.body as string | undefined) ?? "").includes(
        "renown_upsertProfile",
      )
        ? new Promise<Response>(() => undefined)
        : route(input, init),
    );
    const renown = await makeRenown();

    const user = await renown.signIn({
      address: ACCOUNT.address,
      chainId: 1,
      signTypedData: sign,
      username: "alice",
    });

    expect(user.address).toBe(ACCOUNT.address);
    expect(renown.status).toBe("authorized");
    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, init]) =>
          ((init?.body as string | undefined) ?? "").includes(
            "renown_upsertProfile",
          ),
        ),
      ).toBe(true),
    );
  });

  it("names Renown's switchboard in the profile write's bearer, and goes without aud after a pre-F3g host's refusal", async () => {
    mockReactor();
    const fetchMock = vi.mocked(globalThis.fetch);
    const route = fetchMock.getMockImplementation()!;
    const auds: unknown[] = [];
    // A pre-F3g switchboard: did-jwt without an audience refuses any `aud`,
    // with a 401 that names no reason.
    fetchMock.mockImplementation((input, init) => {
      if (
        !((init?.body as string | undefined) ?? "").includes(
          "renown_upsertProfile",
        )
      ) {
        return route(input, init);
      }
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const bearer = headers.Authorization ?? "";
      const { aud } = claimsOf(bearer.replace(/^Bearer /, ""));
      auds.push(aud);
      return aud === undefined
        ? route(input, init)
        : Promise.resolve(
            Response.json({ error: "Verification failed" }, { status: 401 }),
          );
    });
    const renown = await makeRenown();
    try {
      await renown.signIn({
        address: ACCOUNT.address,
        chainId: 1,
        signTypedData: sign,
        username: "alice",
      });
      await vi.waitFor(() => expect(auds).toHaveLength(2));
      expect(auds).toEqual(["sb.test", undefined]);
    } finally {
      bearerAudiences.clear();
    }
  });

  it("throws when no switchboard endpoint is configured", async () => {
    const renown = await makeRenown(false);
    await expect(
      renown.signIn({
        address: ACCOUNT.address,
        chainId: 1,
        signTypedData: sign,
      }),
    ).rejects.toThrow(/switchboard/i);
    expect(renown.status).not.toBe("authorized");
  });

  // The chain id lands in the issuer DID, so accepting any chain would let one
  // wallet hold several identities.
  it("rejects a session from a chain it does not issue on", async () => {
    const calls = mockReactor();
    const renown = await makeRenown();

    await expect(
      renown.signIn({
        address: ACCOUNT.address,
        chainId: 137,
        signTypedData: sign,
      }),
    ).rejects.toThrow(/chain 137.*chain 1/);
    expect(renown.status).not.toBe("authorized");
    // Rejected before anything was written.
    expect(calls).toEqual([]);
  });

  it("issues on a configured non-default chain", async () => {
    mockReactor();
    const renown = await makeRenown(true, 137);
    expect(renown.chainId).toBe(137);

    const user = await renown.signIn({
      address: ACCOUNT.address,
      chainId: 137,
      signTypedData: sign,
    });

    expect(user.did).toBe(
      `did:pkh:eip155:137:${ACCOUNT.address.toLowerCase()}`,
    );
    await expect(
      renown.signIn({
        address: ACCOUNT.address,
        chainId: 1,
        signTypedData: sign,
      }),
    ).rejects.toThrow(/chain 1.*chain 137/);
  });
});

describe("Renown.adoptCredential", () => {
  afterEach(() => vi.restoreAllMocks());

  const credentialFor = (appId: string) =>
    buildAndSignCredential({
      signTypedData: sign,
      address: ACCOUNT.address,
      chainId: 1,
      app: "test-app",
      appId,
    });

  it("signs in from a credential in hand, asking nobody", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const renown = await makeRenown(false);

    const user = await renown.adoptCredential(await credentialFor(renown.did));

    expect(user.did).toBe(`did:pkh:eip155:1:${ACCOUNT.address.toLowerCase()}`);
    expect(user.local).toBeUndefined();
    expect(renown.status).toBe("authorized");
    expect(renown.user?.address).toBe(ACCOUNT.address);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never checks a local session against a Renown", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const renown = await makeRenown(false);

    const user = await renown.adoptCredential(await credentialFor(renown.did), {
      local: true,
    });

    expect(user.local).toBe(true);
    expect(renown.user?.local).toBe(true);
    await expect(renown.revalidate()).resolves.toBe(true);
    await expect(renown.refreshProfile()).resolves.toBe(false);
    expect(renown.user?.address).toBe(ACCOUNT.address);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses a credential for another key", async () => {
    const renown = await makeRenown(false);

    await expect(
      renown.adoptCredential(await credentialFor("did:key:someone-else")),
    ).rejects.toThrow("Invalid credential");

    expect(renown.user).toBeUndefined();
    expect(renown.status).toBe("not-authorized");
  });
});
