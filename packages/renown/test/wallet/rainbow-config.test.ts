import { afterEach, describe, expect, it, vi } from "vitest";
import { base, mainnet, polygon } from "wagmi/chains";
import { buildWagmiConfig } from "../../src/wallet/rainbow/config.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildWagmiConfig connectors", () => {
  it("offers browser wallets and Safe, nothing else", () => {
    const config = buildWagmiConfig({});
    expect(config.connectors.map((connector) => connector.id)).toEqual([
      "injected",
      "safe",
    ]);
  });

  it("adds no WalletConnect connector, even with a project id", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const config = buildWagmiConfig({ walletConnectProjectId: "test" });
    expect(config.connectors.map((connector) => connector.id)).toEqual([
      "injected",
      "safe",
    ]);
  });

  it("says once that a WalletConnect project id is no longer used", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    buildWagmiConfig({ walletConnectProjectId: "test" });
    expect(
      warn.mock.calls.filter(([message]) =>
        String(message).includes("walletConnectProjectId"),
      ),
    ).toHaveLength(1);
  });

  it("adds each wallet that announces itself (EIP-6963), such as Frame", async () => {
    vi.stubGlobal("window", new EventTarget());
    try {
      const config = buildWagmiConfig({});
      // WagmiProvider hydrates on mount; wagmi ignores announcements before.
      // `persist` is the zustand middleware's, not in wagmi's public type.
      const store = config._internal.store as unknown as {
        persist: { rehydrate(): Promise<void> };
      };
      await store.persist.rehydrate();
      window.dispatchEvent(
        new CustomEvent("eip6963:announceProvider", {
          detail: Object.freeze({
            info: {
              uuid: "9a7c2b0e-0000-4000-8000-000000000001",
              name: "Frame",
              icon: "data:image/svg+xml;base64,ZnI=",
              rdns: "sh.frame",
            },
            provider: { request: () => Promise.resolve(null) },
          }),
        }),
      );
      expect(
        config.connectors.map((connector) => [connector.id, connector.name]),
      ).toContainEqual(["sh.frame", "Frame"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("buildWagmiConfig chains", () => {
  // The narrow default is a bundle-size decision, so pin it.
  it("defaults to Ethereum mainnet alone", () => {
    const config = buildWagmiConfig({});
    expect(config.chains.map((chain) => chain.id)).toEqual([mainnet.id]);
  });

  it("uses the chains it is given, in order", () => {
    const config = buildWagmiConfig({ chains: [polygon, mainnet, base] });
    expect(config.chains.map((chain) => chain.id)).toEqual([
      polygon.id,
      mainnet.id,
      base.id,
    ]);
  });

  it("builds one transport per configured chain", () => {
    const config = buildWagmiConfig({ chains: [mainnet, polygon] });
    expect(Object.keys(config._internal.transports).map(Number)).toEqual([
      mainnet.id,
      polygon.id,
    ]);
  });
});
