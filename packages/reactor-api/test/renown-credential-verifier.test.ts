import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRenownCredentialVerifier } from "../src/services/renown-credential-verifier.js";

const mockFetchDelegationCredential = vi.fn();
const mockResolveSwitchboardEndpoint = vi.fn();
const mockVerifyDelegationProof = vi.fn();

vi.mock("@renown/sdk", () => ({
  fetchDelegationCredential: (...args: unknown[]) =>
    mockFetchDelegationCredential(...args),
  resolveSwitchboardEndpoint: (...args: unknown[]) =>
    mockResolveSwitchboardEndpoint(...args),
  verifyDelegationProof: (...args: unknown[]) =>
    mockVerifyDelegationProof(...args),
}));

describe("createRenownCredentialVerifier", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns true when a credential is found", async () => {
    mockResolveSwitchboardEndpoint.mockResolvedValue(undefined);
    mockFetchDelegationCredential.mockResolvedValue({ id: "urn:uuid:x" });
    const verify = await createRenownCredentialVerifier();
    const result = await verify({
      address: "0xabc",
      chainId: 1,
      appId: "did:key:app",
    });
    expect(result).toBe(true);
  });

  it("returns false when no credential is found", async () => {
    mockResolveSwitchboardEndpoint.mockResolvedValue(undefined);
    mockFetchDelegationCredential.mockResolvedValue(undefined);
    const verify = await createRenownCredentialVerifier();
    const result = await verify({
      address: "0xabc",
      chainId: 1,
      appId: "did:key:app",
    });
    expect(result).toBe(false);
  });

  it("passes on that Renown did not answer, rather than call it a no", async () => {
    mockResolveSwitchboardEndpoint.mockResolvedValue(undefined);
    mockFetchDelegationCredential.mockRejectedValue(new Error("unavailable"));
    const verify = await createRenownCredentialVerifier();
    await expect(
      verify({ address: "0xabc", chainId: 1, appId: "did:key:app" }),
    ).rejects.toThrow("unavailable");
  });

  it("resolves discovery once at creation, not per verify", async () => {
    mockResolveSwitchboardEndpoint.mockResolvedValue("http://sb.test/graphql");
    mockFetchDelegationCredential.mockResolvedValue(undefined);
    const verify = await createRenownCredentialVerifier({
      renownUrl: "http://renown.test",
    });

    await verify({ address: "0xabc", chainId: 1, appId: "did:key:app" });
    await verify({ address: "0xabc", chainId: 1, appId: "did:key:app" });

    // Discovery ran exactly once; every verify reuses the resolved endpoint.
    expect(mockResolveSwitchboardEndpoint).toHaveBeenCalledTimes(1);
    expect(mockFetchDelegationCredential).toHaveBeenCalledWith({
      address: "0xabc",
      chainId: 1,
      appDid: "did:key:app",
      switchboardUrl: "http://sb.test/graphql",
      baseUrl: undefined,
      discover: false,
      throwOnUnavailable: true,
    });
  });

  it("falls back to REST against renownUrl when no switchboard is found", async () => {
    mockResolveSwitchboardEndpoint.mockResolvedValue(undefined);
    mockFetchDelegationCredential.mockResolvedValue(undefined);
    const verify = await createRenownCredentialVerifier({
      renownUrl: "http://renown.test",
    });
    await verify({ address: "0xABC", chainId: 137, appId: "did:key:app" });
    expect(mockFetchDelegationCredential).toHaveBeenCalledWith({
      address: "0xABC",
      chainId: 137,
      appDid: "did:key:app",
      switchboardUrl: undefined,
      baseUrl: "http://renown.test",
      discover: false,
      throwOnUnavailable: true,
    });
  });
});

describe("createRenownCredentialVerifier, keptOnly", () => {
  const credential = { id: "urn:uuid:kept" };
  const params = { address: "0xabc", chainId: 1, appId: "did:key:app" };
  const keep = (held?: unknown) => ({
    get: vi.fn().mockReturnValue(held),
    set: vi.fn(),
    delete: vi.fn(),
  });

  beforeEach(() => vi.clearAllMocks());

  it("accepts a kept credential whose proof verifies, asking nobody", async () => {
    mockVerifyDelegationProof.mockResolvedValue(true);
    const verify = await createRenownCredentialVerifier({
      keep: keep(credential) as never,
      keptOnly: true,
    });

    await expect(verify(params)).resolves.toBe(true);
    expect(mockVerifyDelegationProof).toHaveBeenCalledWith(credential, 1);
    expect(mockResolveSwitchboardEndpoint).not.toHaveBeenCalled();
    expect(mockFetchDelegationCredential).not.toHaveBeenCalled();
  });

  it("refuses a kept credential whose proof doesn't verify", async () => {
    mockVerifyDelegationProof.mockResolvedValue(false);
    const verify = await createRenownCredentialVerifier({
      keep: keep(credential) as never,
      keptOnly: true,
    });

    await expect(verify(params)).resolves.toBe(false);
  });

  it("refuses someone with no kept credential", async () => {
    const verify = await createRenownCredentialVerifier({
      keep: keep() as never,
      keptOnly: true,
    });

    await expect(verify(params)).resolves.toBe(false);
    expect(mockVerifyDelegationProof).not.toHaveBeenCalled();
  });

  it("refuses to start with nowhere to keep credentials", async () => {
    await expect(
      createRenownCredentialVerifier({ keptOnly: true }),
    ).rejects.toThrow(/auth.offlineCredentials/);
  });
});
