import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Renown, RenownMemoryStorage } from "../src/common.js";
import { CREDENTIAL_TYPES } from "../src/constants.js";
import { MemoryKeyStorage, RenownCryptoBuilder } from "../src/crypto/index.js";
import { MemoryEventEmitter } from "../src/event/memory.js";
import { fetchRenownProfile } from "../src/profile.js";
import type {
  LoginStatus,
  PowerhouseVerifiableCredential,
  RenownProfile,
  User,
} from "../src/types.js";

const TEST_BASE_URL = "https://test.renown.id";
const TEST_ACCOUNT = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
);
const TEST_ADDRESS = TEST_ACCOUNT.address;
const TEST_USER_DID = `did:pkh:eip155:1:${TEST_ADDRESS}`;

/** Resolve a `fetch` input (string | URL | Request) to its URL string. */
const requestUrl = (input: RequestInfo | URL): string =>
  typeof input === "string"
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;

async function createMockCredential(
  userDid: string,
  appDid: string,
): Promise<PowerhouseVerifiableCredential> {
  const issuanceDate = new Date().toISOString();
  const expirationDate = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000,
  ).toISOString();
  const message = {
    "@context": ["https://www.w3.org/2018/credentials/v1"],
    type: ["VerifiableCredential"],
    id: "test-credential-id",
    issuer: { id: userDid, ethereumAddress: TEST_ADDRESS },
    credentialSubject: { id: appDid, app: "test-app" },
    credentialSchema: {
      id: "https://schema.org",
      type: "JsonSchemaValidator2018",
    },
    issuanceDate,
    expirationDate,
  };
  const domain = { version: "1", chainId: 1 };
  const { EIP712Domain, ...types } = CREDENTIAL_TYPES;
  void EIP712Domain;
  const proofValue = await TEST_ACCOUNT.signTypedData({
    domain,
    types,
    primaryType: "VerifiableCredential",
    message,
  } as Parameters<typeof TEST_ACCOUNT.signTypedData>[0]);
  return {
    ...message,
    proof: {
      verificationMethod: userDid,
      ethereumAddress: TEST_ADDRESS,
      created: issuanceDate,
      proofPurpose: "assertionMethod",
      type: "EthereumEip712Signature2021",
      proofValue,
      eip712: {
        domain,
        types: CREDENTIAL_TYPES,
        primaryType: "VerifiableCredential",
      },
    },
  };
}

const MOCK_PROFILE: RenownProfile = {
  documentId: "doc-123",
  username: "testuser",
  ethAddress: TEST_ADDRESS,
  userImage: "https://example.com/avatar.png",
  createdAt: "2025-01-01T00:00:00Z",
  updatedAt: "2025-01-01T00:00:00Z",
};

describe("Renown login flow", () => {
  let renown: Renown;
  let appDid: string;

  beforeEach(async () => {
    const keyStorage = new MemoryKeyStorage();
    const crypto = await new RenownCryptoBuilder()
      .withKeyPairStorage(keyStorage)
      .build();
    appDid = crypto.did;

    renown = new Renown(
      new RenownMemoryStorage(),
      new MemoryEventEmitter(),
      crypto,
      "test-app",
      TEST_BASE_URL,
      fetchRenownProfile,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockFetch(options: {
    credential?: PowerhouseVerifiableCredential | null;
    profile?: RenownProfile | null;
    credentialStatus?: number;
    profileStatus?: number;
  }) {
    const {
      credential,
      profile = MOCK_PROFILE,
      credentialStatus = 200,
      profileStatus = 200,
    } = options;

    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = requestUrl(input);

      if (url.includes("/api/auth/credential")) {
        if (credentialStatus !== 200 || credential === null) {
          return Promise.resolve(
            new Response(null, { status: credentialStatus || 404 }),
          );
        }
        return Promise.resolve(Response.json({ credential }));
      }

      if (url.includes("/api/profile")) {
        if (profileStatus !== 200 || profile === null) {
          return Promise.resolve(
            new Response(null, { status: profileStatus || 404 }),
          );
        }
        return Promise.resolve(Response.json({ profile }));
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
  }

  describe("successful login", () => {
    it("should authenticate user and transition through status states", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      const statuses: LoginStatus[] = [];
      renown.on("status", (status) => statuses.push(status));

      expect(renown.status).toBe("initial");

      const user = await renown.login(TEST_USER_DID);

      expect(user.did).toBe(TEST_USER_DID);
      expect(user.address).toBe(TEST_ADDRESS);
      expect(user.networkId).toBe("eip155");
      expect(user.chainId).toBe(1);
      expect(user.credential).toStrictEqual(credential);
      expect(renown.status).toBe("authorized");
      expect(statuses).toEqual(["checking", "authorized"]);
    });

    it("should emit user event on login", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      const users: (User | undefined)[] = [];
      renown.on("user", (user) => users.push(user));

      await renown.login(TEST_USER_DID);

      expect(users).toHaveLength(1);
      expect(users[0]?.did).toBe(TEST_USER_DID);
    });

    it("should persist user in storage", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      await renown.login(TEST_USER_DID);

      expect(renown.user).toBeDefined();
      expect(renown.user?.did).toBe(TEST_USER_DID);
    });

    it("should call credential API with correct parameters", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      await renown.login(TEST_USER_DID);

      expect(globalThis.fetch).toHaveBeenCalledWith(
        expect.objectContaining({
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          href: expect.stringContaining("/api/auth/credential"),
        }),
        expect.objectContaining({ method: "GET" }),
      );

      const fetchCall = vi.mocked(globalThis.fetch).mock.calls[0];
      const url = fetchCall[0] as URL;
      const params = new URL(url.toString()).searchParams;
      expect(params.get("address")).toBe(TEST_ADDRESS);
      expect(params.get("chainId")).toBe("1");
      expect(params.get("connectId")).toBe(appDid);
    });
  });

  describe("profile fetching", () => {
    it("should enrich user with profile data in the background", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      await renown.login(TEST_USER_DID);

      // Wait for background profile fetch
      await vi.waitFor(() => {
        expect(renown.user?.profile).toBeDefined();
      });

      expect(renown.user?.profile?.documentId).toBe("doc-123");
      expect(renown.user?.profile?.username).toBe("testuser");
      expect(renown.user?.ens?.name).toBe("testuser");
      expect(renown.user?.ens?.avatarUrl).toBe(
        "https://example.com/avatar.png",
      );
    });

    it("should emit a second user event after profile fetch", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      const users: (User | undefined)[] = [];
      renown.on("user", (user) => users.push(user));

      await renown.login(TEST_USER_DID);

      await vi.waitFor(() => {
        expect(users).toHaveLength(2);
      });

      // First emission: user without profile
      expect(users[0]?.profile).toBeUndefined();
      // Second emission: user with profile
      expect(users[1]?.profile?.documentId).toBe("doc-123");
    });

    it("should call profile API with correct parameters", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      await renown.login(TEST_USER_DID);

      await vi.waitFor(() => {
        expect(renown.user?.profile).toBeDefined();
      });

      const profileCall = vi
        .mocked(globalThis.fetch)
        .mock.calls.find((call) =>
          requestUrl(call[0]).includes("/api/profile"),
        );
      expect(profileCall).toBeDefined();
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const body = JSON.parse((profileCall![1] as RequestInit).body as string);
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      expect(body.ethAddress).toBe(TEST_ADDRESS);
    });

    it("should handle profile fetch failure gracefully", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential, profileStatus: 500 });

      const user = await renown.login(TEST_USER_DID);

      // Login should succeed even if profile fails
      expect(user.did).toBe(TEST_USER_DID);
      expect(renown.status).toBe("authorized");

      // Give time for background fetch to complete
      await new Promise((r) => setTimeout(r, 50));

      // Profile should remain undefined
      expect(renown.user?.profile).toBeUndefined();
    });

    it("should not update user if they logged out before profile returns", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);

      // Make profile fetch slow
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = requestUrl(input);
        if (url.includes("/api/auth/credential")) {
          return Response.json({ credential });
        }
        if (url.includes("/api/profile")) {
          await new Promise((r) => setTimeout(r, 100));
          return Response.json({ profile: MOCK_PROFILE });
        }
        return new Response(null, { status: 404 });
      });

      await renown.login(TEST_USER_DID);
      await renown.logout();

      // Wait for slow profile fetch to resolve
      await new Promise((r) => setTimeout(r, 200));

      // User should remain undefined after logout
      expect(renown.user).toBeUndefined();
    });
  });

  describe("login errors", () => {
    it("should throw when credential is not found", async () => {
      mockFetch({ credential: null, credentialStatus: 404 });

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow(
        "Failed to get credential: 404",
      );
      expect(renown.status).toBe("not-authorized");
      expect(renown.user).toBeUndefined();
    });

    it("should throw when credential issuer does not match userDid", async () => {
      const credential = await createMockCredential(
        "did:pkh:eip155:1:0xDEADBEEF",
        appDid,
      );
      mockFetch({ credential });

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow(
        "Invalid credential",
      );
      expect(renown.status).toBe("not-authorized");
    });

    it("should throw when credential subject does not match app DID", async () => {
      const credential = await createMockCredential(
        TEST_USER_DID,
        "did:key:wrong",
      );
      mockFetch({ credential });

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow(
        "Invalid credential",
      );
      expect(renown.status).toBe("not-authorized");
    });

    it("should throw when proof domain chainId does not match the DID", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      credential.proof.eip712.domain.chainId = 5;
      mockFetch({ credential });

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow(
        "Invalid credential signature",
      );
      expect(renown.status).toBe("not-authorized");
    });

    it("should throw when proof signature is invalid", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      credential.proof.proofValue = "0xtest";
      mockFetch({ credential });

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow(
        "Invalid credential signature",
      );
      expect(renown.status).toBe("not-authorized");
    });

    it("should throw for invalid DID format", async () => {
      await expect(renown.login("invalid-did")).rejects.toThrow(
        "Invalid pkh did",
      );
      expect(renown.status).toBe("not-authorized");
    });

    it("should emit status and user events on failure", async () => {
      mockFetch({ credential: null, credentialStatus: 404 });

      const statuses: LoginStatus[] = [];
      const users: (User | undefined)[] = [];
      renown.on("status", (s) => statuses.push(s));
      renown.on("user", (u) => users.push(u));

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow();

      expect(statuses).toEqual(["checking", "not-authorized"]);
      expect(users).toEqual([undefined]);
    });
  });

  describe("deployed credential API compatibility", () => {
    // The deployed Renown credential API mis-unwraps the stored EIP-712
    // domain JSON and returns proof.eip712 with undefined domain/types.
    // The domain is canonical (version "1", the DID's chainId), so login
    // must reconstruct it instead of failing with a TypeError.
    function stripEip712Domain(credential: PowerhouseVerifiableCredential) {
      credential.proof.eip712 = {
        domain: undefined,
        types: undefined,
        primaryType: "VerifiableCredential",
      } as unknown as PowerhouseVerifiableCredential["proof"]["eip712"];
    }

    it("should login when the API omits the eip712 domain from the proof", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      stripEip712Domain(credential);
      mockFetch({ credential });

      const user = await renown.login(TEST_USER_DID);

      expect(user.did).toBe(TEST_USER_DID);
      expect(user.address).toBe(TEST_ADDRESS);
      expect(user.credential?.proof.eip712.domain).toEqual({
        version: "1",
        chainId: 1,
      });
      expect(renown.status).toBe("authorized");
    });

    it("should reject a tampered signature when the eip712 domain is missing", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      stripEip712Domain(credential);
      credential.proof.proofValue = "0xtest";
      mockFetch({ credential });

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow(
        "Invalid credential signature",
      );
      expect(renown.status).toBe("not-authorized");
    });

    it("should reject a credential signed by another account when the eip712 domain is missing", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      const otherAccount = privateKeyToAccount(
        "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
      );
      const { proof: _proof, ...message } = credential;
      const { EIP712Domain, ...types } = CREDENTIAL_TYPES;
      void EIP712Domain;
      credential.proof.proofValue = await otherAccount.signTypedData({
        domain: { version: "1", chainId: 1 },
        types,
        primaryType: "VerifiableCredential",
        message,
      } as Parameters<typeof otherAccount.signTypedData>[0]);
      stripEip712Domain(credential);
      mockFetch({ credential });

      await expect(renown.login(TEST_USER_DID)).rejects.toThrow(
        "Invalid credential signature",
      );
      expect(renown.status).toBe("not-authorized");
    });
  });

  describe("logout", () => {
    it("should clear user and set status to not-authorized", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      await renown.login(TEST_USER_DID);
      expect(renown.user).toBeDefined();
      expect(renown.status).toBe("authorized");

      await renown.logout();

      expect(renown.user).toBeUndefined();
      expect(renown.status).toBe("initial");
    });

    it("should emit user and status events on logout", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      await renown.login(TEST_USER_DID);

      const statuses: LoginStatus[] = [];
      const users: (User | undefined)[] = [];
      renown.on("status", (s) => statuses.push(s));
      renown.on("user", (u) => users.push(u));

      await renown.logout();

      expect(statuses).toEqual(["initial"]);
      expect(users).toEqual([undefined]);
    });

    it("records the Renown that issued the login with the user, and forgets both together", async () => {
      const storage = new RenownMemoryStorage();
      const keyed = new Renown(
        storage,
        new MemoryEventEmitter(),
        await new RenownCryptoBuilder()
          .withKeyPairStorage(new MemoryKeyStorage())
          .build(),
        "test-app",
        TEST_BASE_URL,
        fetchRenownProfile,
      );
      const credential = await createMockCredential(TEST_USER_DID, keyed.did);
      mockFetch({ credential });

      await keyed.login(TEST_USER_DID);
      expect(storage.get("renownUrl")).toBe(TEST_BASE_URL);
      expect(storage.get("version")).toBe(2);

      await keyed.logout();
      expect(storage.get("user")).toBeUndefined();
      expect(storage.get("renownUrl")).toBeUndefined();
      expect(storage.get("version")).toBeUndefined();
    });

    it("keeps a login whose Renown is not recorded when asked to, and records the Renown that holds it", async () => {
      const crypto = await new RenownCryptoBuilder()
        .withKeyPairStorage(new MemoryKeyStorage())
        .build();
      const make = (storage: RenownMemoryStorage) =>
        new Renown(
          storage,
          new MemoryEventEmitter(),
          crypto,
          "test-app",
          TEST_BASE_URL,
          fetchRenownProfile,
        );
      const loggedIn = make(new RenownMemoryStorage());
      const credential = await createMockCredential(
        TEST_USER_DID,
        loggedIn.did,
      );
      mockFetch({ credential });
      await loggedIn.login(TEST_USER_DID);
      // A login from before the Renown was recorded: the user alone.
      const storage = new RenownMemoryStorage();
      storage.set("user", loggedIn.user);
      const renown = make(storage);

      // "Not held" is an answer (a 404 is an error, which keeps any login).
      vi.spyOn(globalThis, "fetch").mockImplementation(() =>
        Promise.resolve(Response.json({ credential: null })),
      );
      expect(await renown.revalidate({ keepUnheld: true })).toBe(false);
      expect(storage.get("user")).toBeDefined();
      expect(storage.get("renownUrl")).toBeUndefined();

      mockFetch({ credential });
      expect(await renown.revalidate({ keepUnheld: true })).toBe(true);
      expect(storage.get("renownUrl")).toBe(TEST_BASE_URL);
    });
  });

  describe("event subscriptions", () => {
    it("should return unsubscribe function from on()", async () => {
      const credential = await createMockCredential(TEST_USER_DID, appDid);
      mockFetch({ credential });

      const statuses: LoginStatus[] = [];
      const unsubscribe = renown.on("status", (s) => statuses.push(s));

      await renown.login(TEST_USER_DID);
      expect(statuses).toEqual(["checking", "authorized"]);

      unsubscribe();

      await renown.logout();
      // Should not receive the "not-authorized" event after unsubscribe
      expect(statuses).toEqual(["checking", "authorized"]);
    });
  });
});
